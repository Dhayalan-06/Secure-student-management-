import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { CreateSubjectDto } from './dto/create-subject.dto';
import { SaveMarkDto } from './dto/save-mark.dto';
import { UpdateImportedMarkDto } from './dto/update-imported-mark.dto';
import { ConfigureCourseDto } from './dto/configure-course.dto';
import { AddDepartmentSubjectDto } from './dto/add-department-subject.dto';
import {
  ConsolidatedMemo, MarksheetRow, OverallTotals, REQUIRED_CMM_SEMESTERS, RESULT_DISCLAIMER, RESULT_LEGEND, ResultSheets,
  SemesterSheet, SheetTotals,
} from './results-sheet';

const MARK_COLUMNS = `st.id AS "studentId", st.name AS "studentName",
  sub.id AS "subjectId", sub.name AS "subjectName", sub.code AS "subjectCode", sub.semester,
  sub.max_internal AS "maxInternal", sub.max_semester AS "maxSemester",
  sm.internal_mark AS "internalMark", sm.semester_mark AS "semesterMark",
  sm.published AS "published", sm.published_at AS "publishedAt"`;

/**
 * Read-only conduct label computed from the UNROUNDED percentage. Separate from
 * the existing letter grade (gradeFor / withGrade). Exact boundaries: 90 ->
 * Passed With Distinction, 80 -> Excellent, 70 -> Great, 60 -> Good, 40 ->
 * Satisfactory, below 40 -> FAIL. 39.99 is FAIL, 40.00 is Satisfactory.
 */
export function conductFor(percentage: number): string {
  if (percentage >= 90) return 'Passed With Distinction';
  if (percentage >= 80) return 'Excellent';
  if (percentage >= 70) return 'Great';
  if (percentage >= 60) return 'Good';
  if (percentage >= 40) return 'Satisfactory';
  return 'FAIL';
}

export function gradeFor(percentage: number): string {
  if (percentage >= 90) return 'O';
  if (percentage >= 80) return 'A+';
  if (percentage >= 70) return 'A';
  if (percentage >= 60) return 'B+';
  if (percentage >= 50) return 'B';
  return percentage >= 40 ? 'C' : 'Fail';
}

// Weighted mark out of 100, identical to the detailed marksheet: modern rows carry the
// service-computed total; imported rows store an exam score out of 100 plus an optional
// internal (internal + 60% of the exam). Integer arithmetic keeps grade boundaries exact.
export function weightedScore(row: any): number | null {
  if (row.subjectId != null) return Number(row.total);
  if (row.score == null || String(row.score).trim() === '') return null;
  const value = Number(row.score);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return row.internalMark == null ? value : (Number(row.internalMark) * 10 + value * 6) / 10;
}

// Totals use hundredths so a percentage that is exactly on a grade boundary stays on it.
export function totalsFor(rows: MarksheetRow[]): SheetTotals {
  const graded = rows.filter(row => row.total !== null);
  const hundredths = graded.reduce((sum, row) => sum + Math.round(Number(row.total) * 100), 0);
  const percentage = graded.length ? hundredths / graded.length / 100 : null;
  const reappear = rows.filter(row => row.result === 'RA').length;
  const pending = rows.filter(row => row.result === 'PENDING').length;
  return {
    subjects: rows.length,
    passed: rows.filter(row => row.result === 'PASS').length,
    reappear,
    pending,
    marks: hundredths / 100,
    maxMarks: graded.length * 100,
    // Shown truncated, never rounded up: 39.995 must not print as 40.00 beside a Fail.
    percentage: percentage === null ? null : Math.floor(hundredths / graded.length + 1e-9) / 100,
    grade: percentage === null ? null : gradeFor(percentage),
    result: reappear ? 'RA' : pending ? 'PENDING' : 'PASS',
  };
}

const BRANCH_NAMES: Record<string, string> = {
  CSE: 'Computer Science and Engineering',
  IT: 'Information Technology',
  CIVIL: 'Civil Engineering',
  EEE: 'Electrical and Electronics Engineering',
  ECE: 'Electronics and Communication Engineering',
  MECH: 'Mechanical Engineering',
};

function branchName(department: string | null | undefined): string {
  if (!department) return '—';
  const full = BRANCH_NAMES[department.trim().toUpperCase()];
  return full ? `${full} (${department})` : department;
}

function displayCode(row: any): string {
  const code = String(row.subjectCode ?? '');
  return row.subjectId == null ? code : code.replace(/^(?:IMP-D\d+-S\d+-|D\d+S\d+-)/, '');
}

// Aggregate across every subject of every semester; CGPA follows the app's percentage / 10 rule.
function overallFor(semesters: SemesterSheet[]): OverallTotals {
  const overall = totalsFor(semesters.flatMap(sheet => sheet.rows));
  return { ...overall, cgpa: overall.percentage === null ? null : Math.floor(overall.percentage * 10 + 1e-6) / 100 };
}

function sheetRow(row: any): MarksheetRow {
  const total = weightedScore(row);
  const grade = total === null ? null : gradeFor(total);
  const modern = row.subjectId != null;
  const score = row.score == null || String(row.score).trim() === '' ? null : Number(row.score);
  return {
    subjectCode: displayCode(row),
    // The merge stored historical catalogue subjects as "Name (DEPT)" under IMP- codes.
    subjectName: /^IMP-/.test(String(row.subjectCode ?? ''))
      ? String(row.subjectName ?? '').replace(/\s+\([^()]+\)$/, '')
      : String(row.subjectName ?? ''),
    internal: row.internalMark == null ? null : Number(row.internalMark),
    maxInternal: row.internalMark == null ? null : Number(row.maxInternal ?? 40),
    external: modern ? Number(row.semesterMark) : score !== null && Number.isFinite(score) ? score : null,
    maxExternal: modern ? Number(row.maxSemester ?? 80) : 100,
    total: total === null ? null : Number(total.toFixed(2)),
    grade,
    result: grade === null ? 'PENDING' : grade === 'Fail' ? 'RA' : 'PASS',
  };
}

@Injectable()
export class ResultsService {
  constructor(private readonly dataSource: DataSource) {}

  async lookup(user: { id: number; role: UserRole }, registrationNumber: string) {
    const isStudent = user.role === UserRole.STUDENT;
    const params = isStudent ? [registrationNumber, user.id] : [registrationNumber];
    const studentFilter = `st.registration_number = $1 ${isStudent ? 'AND st.user_id = $2' : ''}`;
    const importedRows = () => this.dataSource.query(
      `SELECT st.id AS "studentId", st.name AS "studentName", st.department_id AS "departmentId", true AS imported,
              sm.id AS "markId", sm.sem_no AS semester, sm.course_code AS "subjectCode",
              sm.course_name AS "subjectName", sm.marks AS score, sm.imported_internal_mark AS "internalMark"
       FROM students st LEFT JOIN student_marks sm ON sm.reg_no = st.registration_number
       WHERE ${studentFilter} ORDER BY sm.sem_no, sm.course_code, sm.id`, params);
    const rows = await this.dataSource.query(
      `SELECT ${MARK_COLUMNS}, st.department_id AS "departmentId"
       FROM students st
       LEFT JOIN semester_marks sm ON sm.student_id = st.id
       LEFT JOIN subjects sub ON sub.id = sm.subject_id
       WHERE ${studentFilter}
       ORDER BY sub.semester, sub.name`,
      params,
    ).catch(async (error) => {
      if (!['42703', '42P01'].includes(error.code)) throw error;
      // Imported marksheets store one score per course, keyed by registration number.
      return importedRows();
    });
    if (!rows.length) throw new NotFoundException('No matching student record was found.');
    const student = {
      id: rows[0].studentId, name: rows[0].studentName,
      departmentId: rows[0].departmentId, registrationNumber,
    };
    const modern = rows.filter(row => row.subjectId != null && (!isStudent || row.published));
    const releasedTerms = new Set(modern.filter(row => row.published).map(row => Number(row.semester)));
    const historical = rows[0].imported ? rows : await importedRows().catch(error => {
      if (['42P01', '42703'].includes(error.code)) return [];
      throw error;
    });
    // A newly published semester replaces that semester's imported sheet only.
    const imported = historical.filter(row => row.markId != null && !releasedTerms.has(Number(row.semester)))
      .map(({ markId, semester, subjectCode, subjectName, score, internalMark }) =>
        ({ markId, semester, subjectCode, subjectName, score, internalMark, imported: true }));
    const marks = [...modern.map(row => this.withGrade(row)), ...imported];
    return { student, ...(imported.length && !modern.length ? { format: 'imported' } : {}), marks };
  }

  /**
   * Released semester marksheets and CMM availability. lookup() already limits a student to
   * their own record and to published rows; drafts are dropped here for every role so the
   * printable documents only ever carry released results. Availability comes from the actual
   * released records — never from students.current_semester.
   */
  async sheets(user: { id: number; role: UserRole }, registrationNumber: string): Promise<ResultSheets> {
    const report = await this.lookup(user, registrationNumber);
    const [profile] = await this.dataSource.query(
      'SELECT d.name AS branch FROM students st LEFT JOIN departments d ON d.id = st.department_id WHERE st.id = $1',
      [report.student.id],
    );
    const bySemester = new Map<number, any[]>();
    for (const row of report.marks as any[]) {
      if (row.published === false) continue;
      const semester = Number(row.semester);
      if (!Number.isInteger(semester) || semester < 1 || semester > 8) continue;
      bySemester.set(semester, [...(bySemester.get(semester) ?? []), row]);
    }
    const semesters: SemesterSheet[] = [...bySemester.keys()].sort((a, b) => a - b).map((semester) => {
      const source = bySemester.get(semester)!;
      const rows = source.map(sheetRow).sort((a, b) => a.subjectCode.localeCompare(b.subjectCode));
      return {
        semester,
        source: source.some(row => row.subjectId != null) ? 'published' : 'imported',
        rows,
        totals: totalsFor(rows),
      };
    });
    const releasedSemesters = semesters.map(sheet => sheet.semester);
    const missingSemesters = REQUIRED_CMM_SEMESTERS.filter(n => !releasedSemesters.includes(n));
    return {
      student: {
        id: report.student.id,
        name: report.student.name,
        registrationNumber: report.student.registrationNumber,
        branch: branchName(profile?.branch),
      },
      semesters,
      releasedSemesters,
      cmm: {
        available: missingSemesters.length === 0,
        requiredSemesters: REQUIRED_CMM_SEMESTERS,
        missingSemesters,
        overall: missingSemesters.length ? null : overallFor(semesters),
      },
      generatedAt: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }),
      legend: RESULT_LEGEND,
      disclaimer: RESULT_DISCLAIMER,
    };
  }

  /** The consolidated memo, refused unless every required semester has released results. */
  async consolidatedMemo(user: { id: number; role: UserRole }, registrationNumber: string): Promise<ConsolidatedMemo> {
    const sheets = await this.sheets(user, registrationNumber);
    if (!sheets.cmm.available) {
      throw new BadRequestException(
        `A Consolidated Marks Memo needs released results for all 8 semesters. Missing: semester ${sheets.cmm.missingSemesters.join(', ')}.`,
      );
    }
    const semesters = REQUIRED_CMM_SEMESTERS.map(n => sheets.semesters.find(sheet => sheet.semester === n)!);
    return {
      student: sheets.student,
      semesters,
      overall: overallFor(semesters),
      generatedAt: sheets.generatedAt,
      legend: sheets.legend,
      disclaimer: sheets.disclaimer,
    };
  }

  async sheetPdf(user: { id: number; role: UserRole }, registrationNumber: string, kind: 'semester' | 'cmm', semester?: number) {
    // PDFKit is loaded on demand so marks endpoints (and their tests) never pull in its ESM font stack.
    if (kind === 'cmm') {
      const memo = await this.consolidatedMemo(user, registrationNumber);
      const { renderConsolidatedMemoPdf } = await import('./results-pdf');
      return { student: memo.student, label: 'CMM', buffer: await renderConsolidatedMemoPdf(memo) };
    }
    const sheets = await this.sheets(user, registrationNumber);
    const sheet = sheets.semesters.find(item => item.semester === semester);
    if (!sheet) throw new NotFoundException(`No released results were found for semester ${semester}.`);
    const { renderSemesterMarksheetPdf } = await import('./results-pdf');
    return { student: sheets.student, label: `Semester_${semester}`, buffer: await renderSemesterMarksheetPdf(sheets, sheet) };
  }

  async updateImported(id: number, dto: UpdateImportedMarkDto) {
    const rows = await this.dataSource.query(
      `WITH saved AS (
         UPDATE public.student_marks SET marks = $2, imported_internal_mark = $3
         WHERE id = $1 RETURNING marks AS score, imported_internal_mark AS "internalMark"
       ) SELECT * FROM saved`, [id, dto.score, dto.internalMark]);
    if (!rows.length) throw new NotFoundException('Mark record not found.');
    return rows[0];
  }

  async listSubjects(semester?: number, departmentId?: number) {
    if (semester !== undefined && (semester < 1 || semester > 8)) {
      throw new BadRequestException('Semester must be between 1 and 8');
    }
    const params: number[] = [];
    const filters: string[] = [];
    if (semester) {
      params.push(semester);
      filters.push(`semester = $${params.length}`);
    }
    if (departmentId) { params.push(departmentId); filters.push(`department_id = $${params.length}`); }
    return this.dataSource.query(
      `SELECT id, semester, name, code, department_id AS "departmentId",
         max_internal AS "maxInternal", max_semester AS "maxSemester"
       FROM subjects ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''} ORDER BY semester, name`,
      params,
    );
  }

  async importedInternal(studentId: number, semester: number) {
    return this.dataSource.query(
      `SELECT s.id AS "subjectId", m.imported_internal_mark AS "internalMark"
       FROM students st JOIN student_marks m ON m.reg_no = st.registration_number
       JOIN subjects s ON s.code = 'IMP-D' || st.department_id || '-S' || m.sem_no || '-' || m.course_code
       WHERE st.id = $1 AND m.sem_no = $2 AND m.imported_internal_mark IS NOT NULL`,
      [studentId, semester],
    ).catch((error) => {
      if (['42P01', '42703'].includes(error.code)) return [];
      throw error;
    });
  }

  async createSubject(dto: CreateSubjectDto) {
    const name = dto.name.trim();
    // A subject is uniquely identified by its semester + name. Return the existing row
    // instead of inserting a duplicate when one already exists (code may have been
    // changed or mistyped). Otherwise upsert by code.
    const [existing] = await this.dataSource.query(
      `SELECT id, semester, name, code, max_internal AS "maxInternal", max_semester AS "maxSemester"
       FROM subjects WHERE semester = $1 AND name = $2`,
      [dto.semester, name],
    );
    if (existing) return existing;
    const [subject] = await this.dataSource.query(
      `INSERT INTO subjects (semester, name, code, max_internal, max_semester)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (code) DO UPDATE SET
         semester = EXCLUDED.semester,
         name = EXCLUDED.name,
         max_internal = EXCLUDED.max_internal,
         max_semester = EXCLUDED.max_semester
       RETURNING id, semester, name, code, max_internal AS "maxInternal", max_semester AS "maxSemester"`,
      [dto.semester, name, dto.code.trim().toUpperCase(), dto.maxInternal, dto.maxSemester],
    );
    return subject;
  }

  async departments() {
    return this.dataSource.query('SELECT id, name FROM departments ORDER BY name');
  }

  async configureCourse(dto: ConfigureCourseDto) {
    const [department] = await this.dataSource.query('SELECT id, name FROM departments WHERE id = $1', [dto.departmentId]);
    if (!department) throw new NotFoundException('Department not found');
    const code = `DEPT-${department.id}-SEM-${dto.semester}`;
    const [course] = await this.dataSource.query(
      `INSERT INTO subjects (semester, name, code, department_id, max_internal, max_semester)
       VALUES ($1, $2, $3, $4, 40, 80)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name,
         max_internal = EXCLUDED.max_internal, max_semester = EXCLUDED.max_semester
       RETURNING id, semester, name, code, max_internal AS "maxInternal", max_semester AS "maxSemester"`,
      [dto.semester, department.name, code, dto.departmentId],
    );
    return { ...course, departmentId: department.id, courseName: department.name };
  }

  async addDepartmentSubject(dto: AddDepartmentSubjectDto) {
    const [department] = await this.dataSource.query('SELECT id FROM departments WHERE id = $1', [dto.departmentId]);
    if (!department) throw new NotFoundException('Department not found');
    const code = `D${dto.departmentId}S${dto.semester}-${dto.code.trim().toUpperCase()}`;
    const [subject] = await this.dataSource.query(
      `INSERT INTO subjects (semester, name, code, department_id, max_internal, max_semester)
       VALUES ($1, $2, $3, $4, 40, 80)
       ON CONFLICT (code) DO NOTHING
       RETURNING id, semester, name, code, department_id AS "departmentId",
         max_internal AS "maxInternal", max_semester AS "maxSemester"`,
      [dto.semester, dto.name.trim(), code, dto.departmentId],
    );
    if (!subject) throw new BadRequestException('This subject code already exists for the department and semester');
    return subject;
  }

  async listMarks(user: any, semester?: number, studentId?: number) {
    if (user.role !== UserRole.ADMIN) throw new ForbiddenException('Only administrators can view draft marks');
    if (semester !== undefined && (semester < 1 || semester > 8)) {
      throw new BadRequestException('Semester must be between 1 and 8');
    }
    const isStudent = user.role === UserRole.STUDENT;
    const values: any[] = [];
    const where: string[] = [];
    if (semester) {
      values.push(semester);
      where.push(`sub.semester = $${values.length}`);
    }
    if (isStudent) {
      values.push(user.id);
      where.push(`st.user_id = $${values.length}`);
    } else if (studentId) {
      values.push(studentId);
      where.push(`st.id = $${values.length}`);
    }
    const rows = await this.dataSource.query(
      `SELECT ${MARK_COLUMNS}
       FROM semester_marks sm
       JOIN students st ON st.id = sm.student_id
       JOIN subjects sub ON sub.id = sm.subject_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY sub.semester, sub.name`,
      values,
    );
    return rows.map((row) => this.withGrade(row));
  }

  async statuses(semester?: number, studentIds?: number[]) {
    if (semester !== undefined && (semester < 1 || semester > 8)) {
      throw new BadRequestException('Semester must be between 1 and 8');
    }
    const params = [semester ?? null, studentIds ?? null];
    const current = await this.dataSource.query(
      `SELECT sm.student_id AS "studentId", sub.semester, BOOL_OR(sm.published) AS published
       FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
       WHERE ($1::int IS NULL OR sub.semester = $1) AND ($2::int[] IS NULL OR sm.student_id = ANY($2))
       GROUP BY sm.student_id, sub.semester`, params,
    ).catch(error => { if (error.code === '42P01') return []; throw error; });
    const legacy = await this.dataSource.query(
      `SELECT st.id AS "studentId", sm.sem_no AS semester, TRUE AS published, TRUE AS imported FROM students st
       JOIN student_marks sm ON sm.reg_no = st.registration_number
       WHERE ($1::int IS NULL OR sm.sem_no = $1) AND ($2::int[] IS NULL OR st.id = ANY($2))
       GROUP BY st.id, sm.sem_no`, params,
    ).catch(error => { if (error.code === '42P01') return []; throw error; });
    const byTerm = new Map<string, { studentId: number; semester: number; published: boolean }>();
    for (const row of [...current, ...legacy]) byTerm.set(`${row.studentId}:${row.semester}`, row);
    return [...byTerm.values()];
  }

  async saveMark(user: any, dto: SaveMarkDto) {
    if (user.role !== UserRole.ADMIN) throw new ForbiddenException('Only administrators can enter marks');
    const [subject] = await this.dataSource.query(
      'SELECT id, semester, department_id AS "departmentId", max_internal AS "maxInternal", max_semester AS "maxSemester" FROM subjects WHERE id = $1',
      [dto.subjectId],
    );
    if (!subject) throw new NotFoundException('Subject not found');
    const [student] = await this.dataSource.query('SELECT id, department_id AS "departmentId" FROM students WHERE id = $1', [dto.studentId]);
    if (!student) throw new NotFoundException('Student not found');
    if (subject.departmentId != null && Number(subject.departmentId) !== Number(student.departmentId)) {
      throw new BadRequestException('Subject does not belong to this student’s department');
    }
    if (dto.internalMark > 40) {
      throw new BadRequestException('Internal mark cannot exceed 40');
    }
    if (dto.semesterMark > 80) {
      throw new BadRequestException('External mark cannot exceed 80');
    }
    // A correction returns the entire semester to draft before its new score is saved.
    await this.dataSource.query(
      `UPDATE semester_marks sm SET published = FALSE, published_at = NULL
       FROM subjects sub WHERE sm.subject_id = sub.id AND sm.student_id = $1 AND sub.semester = $2`,
      [dto.studentId, subject.semester],
    );
    await this.dataSource.query(
      `INSERT INTO semester_marks (student_id, subject_id, internal_mark, semester_mark)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (student_id, subject_id) DO UPDATE SET
         internal_mark = EXCLUDED.internal_mark,
         semester_mark = EXCLUDED.semester_mark,
         updated_at = NOW()`,
      [dto.studentId, dto.subjectId, dto.internalMark, dto.semesterMark],
    );
    const [row] = await this.dataSource.query(
      `SELECT ${MARK_COLUMNS}
       FROM semester_marks sm
       JOIN students st ON st.id = sm.student_id
       JOIN subjects sub ON sub.id = sm.subject_id
       WHERE sm.student_id = $1 AND sm.subject_id = $2`,
      [dto.studentId, dto.subjectId],
    );
    return this.withGrade(row);
  }

  async publish(studentId: number, semester: number) {
    const [student] = await this.dataSource.query('SELECT id FROM students WHERE id = $1', [studentId]);
    if (!student) throw new NotFoundException('Student not found');
    const rows = await this.dataSource.query(
      `UPDATE semester_marks sm SET published = TRUE, published_at = NOW()
       FROM subjects sub WHERE sm.subject_id = sub.id AND sm.student_id = $1 AND sub.semester = $2
       RETURNING sm.id`, [studentId, semester],
    );
    if (!rows.length) throw new BadRequestException('Enter marks before publishing this semester');
    await this.dataSource.query(
      `UPDATE students SET cgpa = (
         SELECT ROUND(AVG(sm.internal_mark::numeric + sm.semester_mark::numeric * 0.75) / 10, 2)
         FROM semester_marks sm WHERE sm.student_id = $1 AND sm.published = TRUE
       ) WHERE id = $1`, [studentId],
    );
    return { studentId, semester, published: true, count: rows.length };
  }

  private withGrade(row: any) {
    const internalMark = Number(row.internalMark);
    const semesterMark = Number(row.semesterMark);
    const total = internalMark + semesterMark * 0.75;
    const percentage = total;
    const grade = gradeFor(percentage);
    return { ...row, internalMark, semesterMark, total: Number(total.toFixed(2)), percentage: Number(percentage.toFixed(2)), cgpa: Number((percentage / 10).toFixed(2)), grade, conduct: conductFor(percentage) };
  }
}
