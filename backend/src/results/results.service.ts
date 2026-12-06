import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { assertDeptAccess, departmentListQuery } from '../common/utils/dept-scope';
import { returnedRows } from '../common/utils/returned-rows';
import { isTeaching, loadSubjectFor } from '../common/utils/subject-access';
import { CreateSubjectDto } from './dto/create-subject.dto';
import { SaveMarkDto } from './dto/save-mark.dto';
import { UpdateImportedMarkDto } from './dto/update-imported-mark.dto';
import { ConfigureCourseDto } from './dto/configure-course.dto';
import { AddDepartmentSubjectDto } from './dto/add-department-subject.dto';
import {
  ConsolidatedMemo, MarksheetRow, OverallTotals, REQUIRED_CMM_SEMESTERS, RESULT_DISCLAIMER, RESULT_LEGEND, ResultSheets,
  SemesterSheet, SheetTotals,
} from './results-sheet';
import {
  ABSENT_GRADE, bandFor, R2021_SCALE, cumulativeGpa, isFailGrade, PASS_MARK, semesterGpa, SubjectGradeRow,
} from './grading';
import { gradeFor } from './grading';

export { gradeFor };

const MARK_COLUMNS = `st.id AS "studentId", st.name AS "studentName",
  sub.id AS "subjectId", sub.name AS "subjectName", sub.code AS "subjectCode", sub.semester,
  sub.max_internal AS "maxInternal", sub.max_semester AS "maxSemester",
  sm.internal_mark AS "internalMark", sm.semester_mark AS "semesterMark",
  sub.credits AS "credits", sm.is_absent AS "isAbsent",
  sm.published AS "published", sm.published_at AS "publishedAt"`;

export function conductFor(percentage: number): string {
  if (percentage >= 90) return 'Passed With Distinction';
  if (percentage >= 80) return 'Excellent';
  if (percentage >= 70) return 'Great';
  if (percentage >= 60) return 'Good';
  if (percentage >= PASS_MARK) return 'Satisfactory';
  return 'FAIL';
}

/**
 * Weighted mark out of 100: internal carries 40 and the end-semester exam 60, scaled from
 * each subject's own maximums (40 / 80 gives the familiar internal + external × 0.75).
 */
export function weightedTotal(internalMark: number, semesterMark: number, maxInternal = 40, maxSemester = 80): number {
  const internal = Number(maxInternal) > 0 ? (Number(internalMark) * 40) / Number(maxInternal) : 0;
  const external = Number(maxSemester) > 0 ? (Number(semesterMark) * 60) / Number(maxSemester) : 0;
  return internal + external;
}

/** The rows the GPA helpers need, from graded marksheet rows (pending rows are not graded yet). */
export function gradeRows(rows: MarksheetRow[]): SubjectGradeRow[] {
  return rows.filter(row => row.total !== null && row.gradePoint !== null).map(row => ({
    credit: row.credits,
    gradePoint: Number(row.gradePoint),
    isPassed: row.result === 'PASS',
    isAbsent: row.grade === ABSENT_GRADE,
  }));
}

export function weightedScore(row: any): number | null {
  if (row.subjectId != null) return Number(row.total);
  if (row.score == null || String(row.score).trim() === '') return null;
  const value = Number(row.score);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return row.internalMark == null ? value : (Number(row.internalMark) * 10 + value * 6) / 10;
}

export function totalsFor(rows: MarksheetRow[]): SheetTotals {
  const graded = rows.filter(row => row.total !== null);
  const hundredths = graded.reduce((sum, row) => sum + Math.round(Number(row.total) * 100), 0);
  const percentage = graded.length ? hundredths / graded.length / 100 : null;
  const reappear = rows.filter(row => row.result === 'RA').length;
  const pending = rows.filter(row => row.result === 'PENDING').length;
  const gpa = semesterGpa(gradeRows(rows));
  return {
    subjects: rows.length,
    passed: rows.filter(row => row.result === 'PASS').length,
    reappear,
    pending,
    marks: hundredths / 100,
    maxMarks: graded.length * 100,
    percentage: percentage === null ? null : Math.floor(hundredths / graded.length + 1e-9) / 100,
    grade: percentage === null ? null : gradeFor(percentage),
    result: reappear ? 'RA' : pending ? 'PENDING' : 'PASS',
    sgpa: gpa.sgpa,
    credits: gpa.credits,
    hasArrears: gpa.hasArrears,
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
  if (!department) return 'â€”';
  const full = BRANCH_NAMES[department.trim().toUpperCase()];
  return full ? `${full} (${department})` : department;
}

function displayCode(row: any): string {
  const code = String(row.subjectCode ?? '');
  return row.subjectId == null ? code : code.replace(/^(?:IMP-D\d+-S\d+-|D\d+S\d+-)/, '');
}

function overallFor(semesters: SemesterSheet[]): OverallTotals {
  const overall = totalsFor(semesters.flatMap(sheet => sheet.rows));
  // CGPA = Σ(semester SGPA × semester credits) ÷ Σ semester credits, never an average of SGPAs.
  return { ...overall, sgpa: null, cgpa: cumulativeGpa(semesters.map(sheet => gradeRows(sheet.rows))) };
}

export function sheetRow(row: any): MarksheetRow {
  const total = weightedScore(row);
  const absent = row.subjectId != null && row.isAbsent === true;
  const band = total === null ? null : bandFor(total);
  const grade = absent ? ABSENT_GRADE : band?.grade ?? null;
  const modern = row.subjectId != null;
  const score = row.score == null || String(row.score).trim() === '' ? null : Number(row.score);
  return {
    subjectCode: displayCode(row),
    subjectName: /^IMP-/.test(String(row.subjectCode ?? ''))
      ? String(row.subjectName ?? '').replace(/\s+\([^()]+\)$/, '')
      : String(row.subjectName ?? ''),
    internal: row.internalMark == null ? null : Number(row.internalMark),
    maxInternal: row.internalMark == null ? null : Number(row.maxInternal ?? 40),
    external: modern ? Number(row.semesterMark) : score !== null && Number.isFinite(score) ? score : null,
    maxExternal: modern ? Number(row.maxSemester ?? 80) : 100,
    total: total === null ? null : Number(total.toFixed(2)),
    grade,
    gradePoint: absent ? 0 : band?.gradePoint ?? null,
    credits: Number(row.credits ?? 3),
    result: grade === null ? 'PENDING' : isFailGrade(grade) ? 'RA' : 'PASS',
  };
}

function isAdminOrHead(user: any): boolean {
  return user.role === UserRole.ADMIN || user.role === UserRole.DEPARTMENT_HEAD;
}

@Injectable()
export class ResultsService {
  constructor(private readonly dataSource: DataSource) {}

  async lookup(user: { id: number; role: UserRole; departmentId?: number }, registrationNumber: string) {
    const isStudent = user.role === UserRole.STUDENT;
    const params = isStudent ? [registrationNumber, user.id] : [registrationNumber];
    const studentFilter = `st.registration_number = $1 ${isStudent ? 'AND st.user_id = $2' : ''}`;
    const importedRows = () => this.dataSource.query(
      `SELECT st.id AS "studentId", st.name AS "studentName", st.department_id AS "departmentId", true AS imported,
              sm.id AS "markId", sm.sem_no AS semester, sm.course_code AS "subjectCode",
              sm.course_name AS "subjectName", sm.marks AS score, sm.imported_internal_mark AS "internalMark",
              COALESCE(cat.credits, 3) AS credits
       FROM students st LEFT JOIN student_marks sm ON sm.reg_no = st.registration_number
       LEFT JOIN subjects cat ON cat.code = 'IMP-D' || st.department_id || '-S' || sm.sem_no || '-' || sm.course_code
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
      return importedRows();
    });
    if (!rows.length) throw new NotFoundException('No matching student record was found.');

    // Dept head: scope check â€” the looked-up student must be in their department
    if (user?.role === UserRole.DEPARTMENT_HEAD || user?.role === UserRole.STAFF) {
      assertDeptAccess(user, rows[0].departmentId);
    }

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
    const imported = historical.filter(row => row.markId != null && !releasedTerms.has(Number(row.semester)))
      .map(({ markId, semester, subjectCode, subjectName, score, internalMark, credits }) =>
        ({ markId, semester, subjectCode, subjectName, score, internalMark, credits: Number(credits ?? 3), imported: true }));
    const marks = [...modern.map(row => this.withGrade(row)), ...imported];
    return { student, ...(imported.length && !modern.length ? { format: 'imported' } : {}), marks };
  }

  async sheets(user: { id: number; role: UserRole; departmentId?: number }, registrationNumber: string): Promise<ResultSheets> {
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
    const graded = semesters.map(sheet => gradeRows(sheet.rows));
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
      // CGPA to date over every released semester (the CMM still needs all 8).
      cumulative: {
        cgpa: cumulativeGpa(graded),
        credits: semesters.reduce((sum, sheet) => sum + sheet.totals.credits, 0),
        hasArrears: semesters.some(sheet => sheet.totals.hasArrears),
      },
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

  async consolidatedMemo(user: { id: number; role: UserRole; departmentId?: number }, registrationNumber: string): Promise<ConsolidatedMemo> {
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

  async sheetPdf(user: { id: number; role: UserRole; departmentId?: number }, registrationNumber: string, kind: 'semester' | 'cmm', semester?: number) {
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

  async updateImported(id: number, dto: UpdateImportedMarkDto, user?: any) {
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
         max_internal AS "maxInternal", max_semester AS "maxSemester", credits::float AS credits
       FROM subjects ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''} ORDER BY semester, name`,
      params,
    );
  }

  /** Credits are editable by admin (any subject) and department heads (own department). */
  async updateSubjectCredits(user: any, subjectId: number, credits: number) {
    if (!isAdminOrHead(user)) throw new ForbiddenException('Insufficient role');
    if (!Number.isFinite(credits) || credits <= 0 || credits > 20 || Math.round(credits * 2) !== credits * 2) {
      throw new BadRequestException('Credits must be between 0.5 and 20, in steps of 0.5');
    }
    const subject = await loadSubjectFor(this.dataSource, user, subjectId);
    const [row] = returnedRows(await this.dataSource.query(
      'UPDATE subjects SET credits = $2 WHERE id = $1 RETURNING id, credits::float AS credits', [subject.id, credits],
    ));
    return row;
  }

  async importedInternal(studentId: number, semester: number, user?: any) {
    if (user && user.role === UserRole.DEPARTMENT_HEAD) {
      const [student] = await this.dataSource.query(
        'SELECT department_id AS "departmentId" FROM students WHERE id = $1', [studentId],
      );
      if (student) assertDeptAccess(user, student.departmentId);
    }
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

  async createSubject(dto: CreateSubjectDto, user?: any) {
    if (user && user.role === UserRole.DEPARTMENT_HEAD && (dto as any).departmentId) {
      assertDeptAccess(user, (dto as any).departmentId);
    }
    const name = dto.name.trim();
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

  /** The official chart stored in grade_scale (falls back to the built-in R2021 chart). */
  async gradeScale() {
    const rows = await this.dataSource.query(
      `SELECT grade, min_percentage AS "minPercentage", grade_point AS "gradePoint", is_pass AS "isPass", description
       FROM grade_scale ORDER BY min_percentage DESC`,
    ).catch((error: any) => { if (error.code === '42P01') return []; throw error; });
    return rows.length ? rows.map((row: any) => ({ ...row, minPercentage: Number(row.minPercentage), gradePoint: Number(row.gradePoint) }))
      : R2021_SCALE;
  }

  async departments(user?: any) {
    return this.dataSource.query(...departmentListQuery(user));
  }

  async configureCourse(dto: ConfigureCourseDto, user?: any) {
    if (user && user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, dto.departmentId);
    }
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

  async addDepartmentSubject(dto: AddDepartmentSubjectDto, user?: any) {
    if (user && user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, dto.departmentId);
    }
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
    if (!isAdminOrHead(user)) throw new ForbiddenException('Insufficient role to view marks');
    if (semester !== undefined && (semester < 1 || semester > 8)) {
      throw new BadRequestException('Semester must be between 1 and 8');
    }
    const values: any[] = [];
    const where: string[] = [];
    if (semester) {
      values.push(semester);
      where.push(`sub.semester = $${values.length}`);
    }
    if (studentId) {
      values.push(studentId);
      where.push(`st.id = $${values.length}`);
    }
    // Dept head: restrict to their department
    if (user?.role === UserRole.DEPARTMENT_HEAD) {
      if (!user.departmentId) throw new ForbiddenException('No department assignment found');
      values.push(user.departmentId);
      where.push(`st.department_id = $${values.length}`);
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

  async statuses(user: any, semester?: number, studentIds?: number[]) {
    if (semester !== undefined && (semester < 1 || semester > 8)) {
      throw new BadRequestException('Semester must be between 1 and 8');
    }

    // Build dept filter for dept heads
    let deptFilter = '';
    const baseParams: any[] = [semester ?? null, studentIds ?? null];
    if (user?.role === UserRole.DEPARTMENT_HEAD) {
      if (!user.departmentId) throw new ForbiddenException('No department assignment found');
      deptFilter = `AND st.department_id = ${user.departmentId}`;
    }

    const current = await this.dataSource.query(
      `SELECT sm.student_id AS "studentId", sub.semester, BOOL_OR(sm.published) AS published
       FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
       JOIN students st ON st.id = sm.student_id
       WHERE ($1::int IS NULL OR sub.semester = $1) AND ($2::int[] IS NULL OR sm.student_id = ANY($2)) ${deptFilter}
       GROUP BY sm.student_id, sub.semester`, baseParams,
    ).catch(error => { if (error.code === '42P01') return []; throw error; });
    const legacy = await this.dataSource.query(
      `SELECT st.id AS "studentId", sm.sem_no AS semester, TRUE AS published, TRUE AS imported FROM students st
       JOIN student_marks sm ON sm.reg_no = st.registration_number
       WHERE ($1::int IS NULL OR sm.sem_no = $1) AND ($2::int[] IS NULL OR st.id = ANY($2)) ${deptFilter}
       GROUP BY st.id, sm.sem_no`, baseParams,
    ).catch(error => { if (error.code === '42P01') return []; throw error; });
    const byTerm = new Map<string, { studentId: number; semester: number; published: boolean }>();
    for (const row of [...current, ...legacy]) byTerm.set(`${row.studentId}:${row.semester}`, row);
    return [...byTerm.values()];
  }

  /** Marks entry sheet for one subject: the class roster (subject department + semester) with any saved marks. */
  async subjectMarksheet(user: any, subjectId: number) {
    const subject = await loadSubjectFor(this.dataSource, user, subjectId);
    const rows = await this.dataSource.query(
      `SELECT st.id AS "studentId", st.name AS "studentName", st.registration_number AS "registrationNumber",
              sm.internal_mark AS "internalMark", sm.semester_mark AS "semesterMark", sm.is_absent AS "isAbsent",
              sm.published, sm.updated_at AS "updatedAt"
       FROM students st
       LEFT JOIN semester_marks sm ON sm.student_id = st.id AND sm.subject_id = $1
       WHERE st.department_id = $2 AND (st.current_semester = $3 OR sm.id IS NOT NULL)
       ORDER BY st.registration_number NULLS LAST, st.name`,
      [subject.id, subject.departmentId, subject.semester],
    );
    return {
      subject,
      students: rows.map((row: any) => row.internalMark == null ? { ...row, mark: null } : {
        ...row, mark: this.withGrade({ ...row, maxInternal: subject.maxInternal, maxSemester: subject.maxSemester, credits: subject.credits }),
      }),
    };
  }

  async saveMark(user: any, dto: SaveMarkDto) {
    const teaching = isTeaching(user);
    if (!isAdminOrHead(user) && !teaching) throw new ForbiddenException('Insufficient role to enter marks');
    if (teaching) await loadSubjectFor(this.dataSource, user, dto.subjectId);
    const [subject] = await this.dataSource.query(
      'SELECT id, semester, department_id AS "departmentId", max_internal AS "maxInternal", max_semester AS "maxSemester" FROM subjects WHERE id = $1',
      [dto.subjectId],
    );
    if (!subject) throw new NotFoundException('Subject not found');
    const [student] = await this.dataSource.query('SELECT id, department_id AS "departmentId" FROM students WHERE id = $1', [dto.studentId]);
    if (!student) throw new NotFoundException('Student not found');

    // Dept head: verify both student and subject belong to their department
    if (user?.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, student.departmentId);
      if (subject.departmentId != null) assertDeptAccess(user, subject.departmentId);
    }

    if (subject.departmentId != null && Number(subject.departmentId) !== Number(student.departmentId)) {
      throw new BadRequestException('Subject does not belong to this studentâ€™s department');
    }
    if (teaching) assertDeptAccess(user, student.departmentId);
    const maxInternal = Number(subject.maxInternal ?? 40);
    const maxSemester = Number(subject.maxSemester ?? 80);
    if (dto.internalMark > maxInternal) throw new BadRequestException(`Internal mark cannot exceed ${maxInternal}`);
    if (dto.semesterMark > maxSemester) throw new BadRequestException(`External mark cannot exceed ${maxSemester}`);
    if (teaching) {
      // Staff enter marks; once a semester is published only the department head or admin may change it.
      const [published] = await this.dataSource.query(
        `SELECT 1 FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
         WHERE sm.student_id = $1 AND sub.semester = $2 AND sm.published = TRUE LIMIT 1`,
        [dto.studentId, subject.semester],
      );
      if (published) throw new ForbiddenException('These results are published. Ask the department head to correct them.');
    }
    await this.dataSource.query(
      `UPDATE semester_marks sm SET published = FALSE, published_at = NULL
       FROM subjects sub WHERE sm.subject_id = sub.id AND sm.student_id = $1 AND sub.semester = $2`,
      [dto.studentId, subject.semester],
    );
    await this.dataSource.query(
      `INSERT INTO semester_marks (student_id, subject_id, internal_mark, semester_mark, is_absent, entered_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (student_id, subject_id) DO UPDATE SET
         internal_mark = EXCLUDED.internal_mark,
         semester_mark = EXCLUDED.semester_mark,
         is_absent = EXCLUDED.is_absent,
         entered_by = EXCLUDED.entered_by,
         updated_at = NOW()`,
      [dto.studentId, dto.subjectId, dto.internalMark, dto.semesterMark, dto.isAbsent === true, user?.id ?? null],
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

  async publish(studentId: number, semester: number, user?: any) {
    if (user && !isAdminOrHead(user)) throw new ForbiddenException('Insufficient role to publish results');
    if (user && user.role === UserRole.DEPARTMENT_HEAD) {
      const [student] = await this.dataSource.query(
        'SELECT department_id AS "departmentId" FROM students WHERE id = $1', [studentId],
      );
      if (student) assertDeptAccess(user, student.departmentId);
    }
    const [student] = await this.dataSource.query('SELECT id FROM students WHERE id = $1', [studentId]);
    if (!student) throw new NotFoundException('Student not found');
    const rows = returnedRows(await this.dataSource.query(
      `UPDATE semester_marks sm SET published = TRUE, published_at = NOW()
       FROM subjects sub WHERE sm.subject_id = sub.id AND sm.student_id = $1 AND sub.semester = $2
       RETURNING sm.id`, [studentId, semester],
    ));
    if (!rows.length) throw new BadRequestException('Enter marks before publishing this semester');
    const cgpa = await this.recomputeCgpa(studentId);
    return { studentId, semester, published: true, count: rows.length, cgpa };
  }

  /**
   * Stores the credit-weighted CGPA on the student profile: every released semester counts
   * (a published semester replaces its imported sheet), and arrears stay out until cleared.
   */
  async recomputeCgpa(studentId: number): Promise<number | null> {
    const modern = (await this.dataSource.query(
      `SELECT sub.id AS "subjectId", sub.semester, sub.credits, sub.max_internal AS "maxInternal", sub.max_semester AS "maxSemester",
              sm.internal_mark AS "internalMark", sm.semester_mark AS "semesterMark", sm.is_absent AS "isAbsent"
       FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
       WHERE sm.student_id = $1 AND sm.published = TRUE`, [studentId],
    )) ?? [];
    const legacy = (await this.dataSource.query(
      `SELECT m.sem_no AS semester, m.marks AS score, m.imported_internal_mark AS "internalMark", COALESCE(cat.credits, 3) AS credits
       FROM students st JOIN student_marks m ON m.reg_no = st.registration_number
       LEFT JOIN subjects cat ON cat.code = 'IMP-D' || st.department_id || '-S' || m.sem_no || '-' || m.course_code
       WHERE st.id = $1`, [studentId],
    ).catch((error: any) => { if (['42P01', '42703'].includes(error.code)) return []; throw error; })) ?? [];
    const released = new Set(modern.map((row: any) => Number(row.semester)));
    const bySemester = new Map<number, MarksheetRow[]>();
    const add = (semester: number, row: MarksheetRow) => bySemester.set(semester, [...(bySemester.get(semester) ?? []), row]);
    for (const row of modern) {
      add(Number(row.semester), sheetRow({ ...row, total: weightedTotal(row.internalMark, row.semesterMark, row.maxInternal, row.maxSemester) }));
    }
    for (const row of legacy) if (!released.has(Number(row.semester))) add(Number(row.semester), sheetRow({ ...row, subjectId: null }));
    const cgpa = cumulativeGpa([...bySemester.values()].map(gradeRows));
    await this.dataSource.query('UPDATE students SET cgpa = $2 WHERE id = $1', [studentId, cgpa]);
    return cgpa;
  }

  /** One-off maintenance: recompute every stored CGPA with the credit-weighted formula. */
  async recomputeAllCgpa() {
    const students = await this.dataSource.query('SELECT id FROM students ORDER BY id');
    let updated = 0;
    for (const { id } of students) { await this.recomputeCgpa(Number(id)); updated += 1; }
    return { updated };
  }

  private withGrade(row: any) {
    const internalMark = Number(row.internalMark);
    const semesterMark = Number(row.semesterMark);
    const total = weightedTotal(internalMark, semesterMark, row.maxInternal ?? 40, row.maxSemester ?? 80);
    const percentage = total;
    const isAbsent = row.isAbsent === true;
    const band = bandFor(percentage);
    const grade = isAbsent ? ABSENT_GRADE : band.grade;
    return {
      ...row, internalMark, semesterMark, isAbsent, credits: Number(row.credits ?? 3),
      total: Number(total.toFixed(2)), percentage: Number(percentage.toFixed(2)),
      grade, gradePoint: isAbsent ? 0 : band.gradePoint,
      result: isFailGrade(grade) ? 'RA' : 'PASS',
      conduct: isAbsent ? 'FAIL' : conductFor(percentage),
    };
  }
}
