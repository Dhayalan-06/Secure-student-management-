import {
  BadRequestException, Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SaveTimetableDto } from './dto/save-timetable.dto';

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const PERIODS = 8;
const MAX_TEXT = 120;

export interface TimetableSlot { subject: string; teacher: string; type: 'theory' | 'lab' }
/** days[d][p] is Monday-first, period-first; null = free period. */
export type TimetableDays = (TimetableSlot | null)[][];

export function emptyDays(): TimetableDays {
  return DAYS.map(() => Array.from({ length: PERIODS }, () => null));
}

/** Academic years start in June, so December 2026 belongs to 2026-27. */
export function currentAcademicSession(now = new Date()): string {
  const start = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function isAcademicSession(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  return Boolean(match) && (Number(match![1]) + 1) % 100 === Number(match![2]);
}

/** Validates the submitted week and returns it trimmed, or explains the first problem found. */
export function normalizeDays(days: unknown): TimetableDays {
  if (!Array.isArray(days) || days.length !== DAYS.length) {
    throw new BadRequestException(`Send all ${DAYS.length} days (Monday to Saturday).`);
  }
  return days.map((periods, d) => {
    if (!Array.isArray(periods) || periods.length !== PERIODS) {
      throw new BadRequestException(`${DAYS[d]} must list all ${PERIODS} periods.`);
    }
    return periods.map((slot: any, p) => {
      if (slot === null || slot === undefined) return null;
      const where = `${DAYS[d]}, period ${p + 1}`;
      if (typeof slot !== 'object' || Array.isArray(slot)) throw new BadRequestException(`${where}: invalid entry.`);
      const subject = typeof slot.subject === 'string' ? slot.subject.trim() : '';
      const teacher = typeof slot.teacher === 'string' ? slot.teacher.trim() : '';
      if (slot.teacher != null && typeof slot.teacher !== 'string') throw new BadRequestException(`${where}: teacher must be text.`);
      if (!subject) throw new BadRequestException(`${where}: enter a subject or clear the period.`);
      if (subject.length > MAX_TEXT || teacher.length > MAX_TEXT) {
        throw new BadRequestException(`${where}: subject and teacher must be ${MAX_TEXT} characters or fewer.`);
      }
      const type = slot.type ?? 'theory';
      if (type !== 'theory' && type !== 'lab') throw new BadRequestException(`${where}: type must be theory or lab.`);
      return { subject, teacher, type };
    });
  });
}

/** Reconstructs TimetableDays from a stored JSONB value (may be [] for unsaved). */
function parseDays(raw: unknown): TimetableDays {
  if (!Array.isArray(raw) || raw.length !== DAYS.length) return emptyDays();
  return (raw as any[][]).map((periods) => {
    if (!Array.isArray(periods) || periods.length !== PERIODS) return Array.from({ length: PERIODS }, () => null);
    return periods.map((slot) => {
      if (!slot || typeof slot !== 'object') return null;
      return { subject: String(slot.subject ?? ''), teacher: String(slot.teacher ?? ''), type: slot.type === 'lab' ? 'lab' : 'theory' };
    });
  });
}

function storageError(error: any): never {
  if (error?.code === '42P01') {
    throw new ServiceUnavailableException('Class timetable storage is not set up on this server yet (apply backend/sql/class-timetable.sql).');
  }
  throw error;
}

@Injectable()
export class TimetableService {
  constructor(private readonly dataSource: DataSource) {}

  departments() {
    return this.dataSource.query('SELECT id, name FROM departments ORDER BY name');
  }

  private async department(departmentId: number) {
    const [department] = await this.dataSource.query('SELECT id, name FROM departments WHERE id = $1', [departmentId]);
    if (!department) throw new NotFoundException('Department not found');
    return department;
  }

  /** Admin view of one scope. An unsaved scope returns an empty week with saved: false. */
  async find(academicSession: string, departmentId: number, semester: number) {
    if (!isAcademicSession(academicSession)) throw new BadRequestException('academicSession must look like 2026-27');
    if (!Number.isInteger(semester) || semester < 1 || semester > 8) throw new BadRequestException('semester must be between 1 and 8');
    const department = await this.department(departmentId);
    const [row] = await this.dataSource.query(
      `SELECT days, updated_at AS "updatedAt"
       FROM class_timetables
       WHERE academic_session = $1 AND department_id = $2 AND semester = $3`,
      [academicSession, departmentId, semester],
    ).catch(storageError);
    return {
      academicSession, departmentId: department.id, departmentName: department.name, semester,
      saved: Boolean(row),
      updatedAt: row?.updatedAt ?? null,
      days: row ? parseDays(row.days) : emptyDays(),
    };
  }

  /** Replaces the whole week for one scope in a single upsert. */
  async save(user: { id: number }, dto: SaveTimetableDto) {
    if (!isAcademicSession(dto.academicSession)) throw new BadRequestException('academicSession must look like 2026-27');
    const days = normalizeDays(dto.days);
    const department = await this.department(dto.departmentId);
    const [result] = await this.dataSource.query(
      `INSERT INTO class_timetables (academic_session, department_id, semester, days, updated_by)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       ON CONFLICT (academic_session, department_id, semester)
       DO UPDATE SET days = EXCLUDED.days, updated_by = EXCLUDED.updated_by, updated_at = NOW()
       RETURNING updated_at AS "updatedAt"`,
      [dto.academicSession, dto.departmentId, dto.semester, JSON.stringify(days), user.id],
    ).catch(storageError);
    return {
      academicSession: dto.academicSession, departmentId: department.id, departmentName: department.name,
      semester: dto.semester, saved: true, updatedAt: result.updatedAt, days,
    };
  }

  /**
   * A student's own timetable. Department and semester come from the student record linked
   * to the signed-in account — never from the request — so a student cannot read another class.
   * Uses the latest saved timetable up to the current academic session.
   */
  async mine(user: { id: number }) {
    const [student] = await this.dataSource.query(
      `SELECT st.department_id AS "departmentId", d.name AS "departmentName", st.current_semester AS "semester"
       FROM students st JOIN departments d ON d.id = st.department_id WHERE st.user_id = $1`,
      [user.id],
    );
    if (!student) throw new NotFoundException('No student profile is linked to this account.');
    const scope = { departmentName: student.departmentName, semester: Number(student.semester) };
    const [row] = await this.dataSource.query(
      `SELECT academic_session AS "academicSession", updated_at AS "updatedAt", days
       FROM class_timetables
       WHERE department_id = $1 AND semester = $2 AND academic_session <= $3
         AND days != '[]'::jsonb
       ORDER BY academic_session DESC LIMIT 1`,
      [student.departmentId, scope.semester, currentAcademicSession()],
    ).catch(storageError);
    if (!row) return { status: 'unavailable', ...scope };
    return {
      status: 'ready', ...scope,
      academicSession: row.academicSession,
      updatedAt: row.updatedAt,
      days: parseDays(row.days),
    };
  }
}
