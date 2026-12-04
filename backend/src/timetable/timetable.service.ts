import {
  BadRequestException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomInt } from 'crypto';
import { UserRole } from '../users/user.entity';
import { assertDeptAccess } from '../common/utils/dept-scope';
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

function mondayDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('weekStart must be a Monday date');
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value || date.getUTCDay() !== 1) {
    throw new BadRequestException('weekStart must be a Monday date');
  }
  return date;
}

function dateKey(date: Date) { return date.toISOString().slice(0, 10); }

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
    throw new ServiceUnavailableException('Timetable storage is not set up on this server yet (apply the timetable SQL files in backend/sql).');
  }
  throw error;
}

/** A reproducible week for a given seed. Saved weeks never change on refresh. */
export function generateStudentDays(subjects: { name: string }[], seed: number): TimetableDays {
  if (!subjects.length) return emptyDays();
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let n = state;
    n = Math.imul(n ^ (n >>> 15), n | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
  const days = emptyDays();
  const counts = subjects.map(() => 0);
  const periodCounts = Array.from({ length: PERIODS }, () => subjects.map(() => 0));
  for (let d = 0; d < DAYS.length; d++) {
    const free = new Set<number>();
    if (d === 5) {
      for (let p = 4; p < PERIODS; p++) free.add(p);
    } else {
      free.add(1 + Math.floor(random() * (PERIODS - 2)));
    }
    let previous = -1;
    const today = subjects.map(() => 0);
    for (let p = 0; p < PERIODS; p++) {
      if (free.has(p)) continue;
      const candidates = subjects.map((_, i) => i).filter((i) => i !== previous);
      const pool = candidates.length ? candidates : subjects.map((_, i) => i);
      const least = Math.min(...counts);
      // Vary both the day's order and which subject occupies each period. The
      // count penalties still keep the total teaching load reasonably balanced.
      let best = pool[0];
      let bestScore = -Infinity;
      for (const i of pool) {
        const twoAgo = p >= 2 && days[d][p - 2]?.subject === subjects[i].name ? 1 : 0;
        const score = random() * 4
          - (counts[i] - least) * 1.1
          - today[i] * 0.65
          - periodCounts[p][i] * 1.25
          - twoAgo * 1.1;
        if (score > bestScore) { best = i; bestScore = score; }
      }
      const index = best;
      days[d][p] = { subject: subjects[index].name, teacher: '', type: /\b(lab|practical|workshop)\b/i.test(subjects[index].name) ? 'lab' : 'theory' };
      counts[index]++;
      today[index]++;
      periodCounts[p][index]++;
      previous = index;
    }
  }
  return days;
}

@Injectable()
export class TimetableService {
  constructor(private readonly dataSource: DataSource) {}

  departments(user: any) {
    return user.role === UserRole.DEPARTMENT_HEAD
      ? this.dataSource.query('SELECT id, name FROM departments WHERE id = $1', [user.departmentId])
      : this.dataSource.query('SELECT id, name FROM departments ORDER BY name');
  }

  private subjects(departmentId: number, semester: number) {
    return this.dataSource.query(
      `SELECT id, code, name FROM subjects
       WHERE semester = $1 AND (department_id = $2 OR department_id IS NULL)
       ORDER BY name, code, id`,
      [semester, departmentId],
    ) as Promise<{ id: number; code: string; name: string }[]>;
  }

  students(user: any, departmentId: number, semester: number) {
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, departmentId);
    }
    return this.dataSource.query(
      `SELECT id, name, registration_number AS "registrationNumber"
       FROM students WHERE department_id = $1 AND current_semester = $2 ORDER BY name, id`,
      [departmentId, semester],
    );
  }

  private async studentById(id: number) {
    const [student] = await this.dataSource.query(
      `SELECT st.id, st.department_id AS "departmentId", d.name AS "departmentName", st.current_semester AS "semester"
       FROM students st JOIN departments d ON d.id = st.department_id WHERE st.id = $1`,
      [id],
    );
    if (!student) throw new NotFoundException('Student not found');
    return student;
  }

  async student(user: any, id: number, weekStart?: string) {
    const s = await this.studentById(id);
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, s.departmentId);
    }
    return this.studentSchedule(s, weekStart);
  }

  async saveStudentDay(user: any, id: number, date: string, slots: unknown) {
    const day = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(day.getTime()) || dateKey(day) !== date || day.getUTCDay() === 0) {
      throw new BadRequestException('date must be a Monday to Saturday date');
    }
    const student = await this.studentById(id);
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, student.departmentId);
    }
    const normalized = normalizeDays([slots, ...emptyDays().slice(1)])[0];
    const academicSession = currentAcademicSession();
    await this.dataSource.query(
      `INSERT INTO student_timetable_overrides (student_id, academic_session, semester, class_date, slots)
       VALUES ($1, $2, $3, $4::date, $5::jsonb)
       ON CONFLICT (student_id, academic_session, semester, class_date)
       DO UPDATE SET slots = EXCLUDED.slots, updated_at = NOW()`,
      [id, academicSession, Number(student.semester), date, JSON.stringify(normalized)],
    ).catch(storageError);
    day.setUTCDate(day.getUTCDate() - (day.getUTCDay() - 1));
    return this.studentSchedule(student, dateKey(day));
  }

  async saveStudent(user: any, id: number, days: unknown) {
    const student = await this.studentById(id);
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, student.departmentId);
    }
    const normalized = normalizeDays(days);
    const academicSession = currentAcademicSession();
    const semester = Number(student.semester);
    const [row] = await this.dataSource.query(
      `INSERT INTO student_timetables (student_id, academic_session, semester, days)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (student_id, academic_session, semester)
       DO UPDATE SET days = EXCLUDED.days, updated_at = NOW()
       RETURNING updated_at AS "updatedAt"`,
      [id, academicSession, semester, JSON.stringify(normalized)],
    ).catch(storageError);
    return { status: 'ready', departmentName: student.departmentName, semester, academicSession, updatedAt: row.updatedAt, days: normalized };
  }

  private async department(departmentId: number) {
    const [department] = await this.dataSource.query('SELECT id, name FROM departments WHERE id = $1', [departmentId]);
    if (!department) throw new NotFoundException('Department not found');
    return department;
  }

  private async classDays(
    row: { days: unknown }, departmentId: number, semester: number, academicSession: string, weekStart?: string,
  ): Promise<TimetableDays> {
    const days = parseDays(row.days);
    if (!weekStart) return days;
    const monday = mondayDate(weekStart);
    const overrides: { classDate: string; slots: unknown }[] = await this.dataSource.query(
      `SELECT class_date::text AS "classDate", slots FROM class_timetable_overrides
       WHERE department_id = $1 AND academic_session = $2 AND semester = $3
         AND class_date BETWEEN $4::date AND ($4::date + 5)`,
      [departmentId, academicSession, semester, weekStart],
    ).catch(storageError);
    for (const override of overrides) {
      const index = Math.round((new Date(`${override.classDate}T00:00:00Z`).getTime() - monday.getTime()) / 86400000);
      if (index >= 0 && index < DAYS.length) {
        days[index] = normalizeDays([override.slots, ...emptyDays().slice(1)])[0];
      }
    }
    return days;
  }

  /** Admin/dept_head view of one scope. An unsaved scope returns an empty week with saved: false. */
  async find(user: any, academicSession: string, departmentId: number, semester: number, weekStart?: string) {
    if (!isAcademicSession(academicSession)) throw new BadRequestException('academicSession must look like 2026-27');
    if (!Number.isInteger(semester) || semester < 1 || semester > 8) throw new BadRequestException('semester must be between 1 and 8');
    if (weekStart) mondayDate(weekStart);
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, departmentId);
    }
    const department = await this.department(departmentId);
    const subjects = await this.subjects(departmentId, semester);
    const [row] = await this.dataSource.query(
      `SELECT days, updated_at AS "updatedAt"
       FROM class_timetables
       WHERE academic_session = $1 AND department_id = $2 AND semester = $3`,
      [academicSession, departmentId, semester],
    ).catch(storageError);
    const sessionSeed = Number(academicSession.slice(0, 4));
    const suggestedDays = generateStudentDays(subjects, (departmentId * 2654435761 + semester * 97 + sessionSeed) >>> 0);
    return {
      academicSession, departmentId: department.id, departmentName: department.name, semester,
      saved: Boolean(row),
      updatedAt: row?.updatedAt ?? null,
      subjects,
      suggestedDays,
      days: row ? await this.classDays(row, departmentId, semester, academicSession, weekStart) : suggestedDays,
    };
  }

  async saveClassDay(user: { id: number; role?: string; departmentId?: number }, dto: {
    academicSession: string; departmentId: number; semester: number; date: string; slots: unknown;
  }) {
    if (!isAcademicSession(dto.academicSession)) throw new BadRequestException('Invalid academic session');
    if (!Number.isInteger(dto.departmentId) || dto.departmentId < 1) throw new BadRequestException('Invalid department');
    if (!Number.isInteger(dto.semester) || dto.semester < 1 || dto.semester > 8) throw new BadRequestException('Invalid semester');
    if (user.role === UserRole.DEPARTMENT_HEAD) assertDeptAccess(user, dto.departmentId);
    const day = new Date(`${dto.date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.date) || Number.isNaN(day.getTime()) || dateKey(day) !== dto.date || day.getUTCDay() === 0) {
      throw new BadRequestException('date must be a Monday to Saturday date');
    }
    const dateSession = currentAcademicSession(new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
    if (dateSession !== dto.academicSession) throw new BadRequestException('Selected date is outside the academic session');
    const slots = normalizeDays([dto.slots, ...emptyDays().slice(1)])[0];
    const [base] = await this.dataSource.query(
      `SELECT id FROM class_timetables WHERE academic_session = $1 AND department_id = $2 AND semester = $3`,
      [dto.academicSession, dto.departmentId, dto.semester],
    ).catch(storageError);
    if (!base) {
      const subjects = await this.subjects(dto.departmentId, dto.semester);
      if (!subjects.length) throw new BadRequestException('Add subjects for this department and semester before editing');
      const sessionSeed = Number(dto.academicSession.slice(0, 4));
      const days = generateStudentDays(subjects, (dto.departmentId * 2654435761 + dto.semester * 97 + sessionSeed) >>> 0);
      await this.dataSource.query(
        `INSERT INTO class_timetables (academic_session, department_id, semester, days, updated_by)
         VALUES ($1, $2, $3, $4::jsonb, $5)
         ON CONFLICT (academic_session, department_id, semester) DO NOTHING`,
        [dto.academicSession, dto.departmentId, dto.semester, JSON.stringify(days), user.id],
      ).catch(storageError);
    }
    await this.dataSource.query(
      `INSERT INTO class_timetable_overrides (department_id, academic_session, semester, class_date, slots, updated_by)
       VALUES ($1, $2, $3, $4::date, $5::jsonb, $6)
       ON CONFLICT (department_id, academic_session, semester, class_date)
       DO UPDATE SET slots = EXCLUDED.slots, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [dto.departmentId, dto.academicSession, dto.semester, dto.date, JSON.stringify(slots), user.id],
    ).catch(storageError);
    day.setUTCDate(day.getUTCDate() - (day.getUTCDay() - 1));
    return this.find(user, dto.academicSession, dto.departmentId, dto.semester, dateKey(day));
  }

  /** Replaces the whole week for one scope in a single upsert. */
  async save(user: { id: number; role?: string; departmentId?: number }, dto: SaveTimetableDto) {
    if (!isAcademicSession(dto.academicSession)) throw new BadRequestException('academicSession must look like 2026-27');
    if ((user as any).role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, dto.departmentId);
    }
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

  /** Explicitly replace a shared week; never reshuffle an existing timetable on read. */
  async shuffle(user: { id: number; role?: string; departmentId?: number }, scope: {
    academicSession: string; departmentId: number; semester: number;
  }) {
    if (!isAcademicSession(scope.academicSession)) throw new BadRequestException('Invalid academic session');
    if (!Number.isInteger(scope.departmentId) || scope.departmentId < 1) throw new BadRequestException('Invalid department');
    if (!Number.isInteger(scope.semester) || scope.semester < 1 || scope.semester > 8) throw new BadRequestException('Invalid semester');
    if (user.role === UserRole.DEPARTMENT_HEAD) assertDeptAccess(user, scope.departmentId);
    const subjects = await this.subjects(scope.departmentId, scope.semester);
    if (!subjects.length) throw new BadRequestException('Add subjects for this department and semester before shuffling');
    const days = generateStudentDays(subjects, randomInt(0, 0x100000000));
    return this.save(user, { ...scope, days });
  }

  /** Students see the shared timetable for their linked department and current semester. */
  async mine(user: { id: number }, weekStart?: string) {
    const [student] = await this.dataSource.query(
      `SELECT st.id, st.department_id AS "departmentId", d.name AS "departmentName", st.current_semester AS "semester"
       FROM students st JOIN departments d ON d.id = st.department_id WHERE st.user_id = $1`,
      [user.id],
    );
    if (!student) throw new NotFoundException('No student profile is linked to this account.');
    const semester = Number(student.semester);
    const scope = { departmentName: student.departmentName, semester };
    const academicSession = currentAcademicSession();
    let [row] = await this.dataSource.query(
      `SELECT days, updated_at AS "updatedAt" FROM class_timetables
       WHERE department_id = $1 AND semester = $2 AND academic_session = $3`,
      [student.departmentId, semester, academicSession],
    ).catch(storageError);
    if (!row) {
      const subjects = await this.subjects(student.departmentId, semester);
      if (!subjects.length) return { status: 'unavailable', ...scope };
      const sessionSeed = Number(academicSession.slice(0, 4));
      const days = generateStudentDays(subjects, (Number(student.departmentId) * 2654435761 + semester * 97 + sessionSeed) >>> 0);
      const [created] = await this.dataSource.query(
        `INSERT INTO class_timetables (academic_session, department_id, semester, days)
         VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (academic_session, department_id, semester) DO NOTHING
         RETURNING days, updated_at AS "updatedAt"`,
        [academicSession, student.departmentId, semester, JSON.stringify(days)],
      ).catch(storageError);
      [row] = created ? [created] : await this.dataSource.query(
        `SELECT days, updated_at AS "updatedAt" FROM class_timetables
         WHERE department_id = $1 AND semester = $2 AND academic_session = $3`,
        [student.departmentId, semester, academicSession],
      ).catch(storageError);
    }
    return {
      status: 'ready', ...scope, academicSession, updatedAt: row.updatedAt,
      days: await this.classDays(row, student.departmentId, semester, academicSession, weekStart),
    };
  }

  private async studentSchedule(student: any, weekStart?: string) {
    const semester = Number(student.semester);
    const scope = { departmentName: student.departmentName, semester };
    const academicSession = currentAcademicSession();
    let [row] = await this.dataSource.query(
      `SELECT academic_session AS "academicSession", updated_at AS "updatedAt", days
       FROM student_timetables
       WHERE student_id = $1 AND semester = $2 AND academic_session = $3`,
      [student.id, semester, academicSession],
    ).catch(storageError);
    if (!row) {
      const subjects = await this.subjects(student.departmentId, semester);
      if (!subjects.length) return { status: 'unavailable', ...scope };
      const sessionSeed = Number(academicSession.slice(0, 4));
      const days = generateStudentDays(subjects, (Number(student.id) * 2654435761 + semester * 97 + sessionSeed) >>> 0);
      const [saved] = await this.dataSource.query(
        `INSERT INTO student_timetables (student_id, academic_session, semester, days)
         VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (student_id, academic_session, semester) DO NOTHING
         RETURNING academic_session AS "academicSession", updated_at AS "updatedAt", days`,
        [student.id, academicSession, semester, JSON.stringify(days)],
      ).catch(storageError);
      [row] = saved ? [saved] : await this.dataSource.query(
        `SELECT academic_session AS "academicSession", updated_at AS "updatedAt", days
         FROM student_timetables WHERE student_id = $1 AND semester = $2 AND academic_session = $3`,
        [student.id, semester, academicSession],
      ).catch(storageError);
    }
    const days = parseDays(row.days);
    if (weekStart) {
      mondayDate(weekStart);
      const overrides: { classDate: string; slots: unknown }[] = await this.dataSource.query(
        `SELECT class_date::text AS "classDate", slots
         FROM student_timetable_overrides
         WHERE student_id = $1 AND academic_session = $2 AND semester = $3
           AND class_date BETWEEN $4::date AND ($4::date + 5)`,
        [student.id, academicSession, semester, weekStart],
      ).catch(storageError);
      const monday = mondayDate(weekStart);
      for (const override of overrides) {
        const index = Math.round((new Date(`${override.classDate}T00:00:00Z`).getTime() - monday.getTime()) / 86400000);
        if (index >= 0 && index < DAYS.length) {
          days[index] = normalizeDays([override.slots, ...emptyDays().slice(1)])[0];
        }
      }
    }
    return {
      status: 'ready', ...scope,
      academicSession: row.academicSession,
      updatedAt: row.updatedAt,
      days,
    };
  }
}
