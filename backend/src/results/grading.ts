/**
 * Official grading rules (Anna University R2021) and the credit-weighted GPA helpers.
 * The same chart is stored in the grade_scale table; ResultsService reads the table and
 * falls back to R2021_SCALE when the table is missing.
 */
export interface GradeBand {
  grade: string;
  minPercentage: number;
  gradePoint: number;
  isPass: boolean;
}

/** Highest band first. A weighted mark of 90.5 is A+ (O starts at 91). */
export const R2021_SCALE: GradeBand[] = [
  { grade: 'O', minPercentage: 91, gradePoint: 10, isPass: true },
  { grade: 'A+', minPercentage: 81, gradePoint: 9, isPass: true },
  { grade: 'A', minPercentage: 71, gradePoint: 8, isPass: true },
  { grade: 'B+', minPercentage: 61, gradePoint: 7, isPass: true },
  { grade: 'B', minPercentage: 56, gradePoint: 6, isPass: true },
  { grade: 'C', minPercentage: 50, gradePoint: 5, isPass: true },
  { grade: 'U', minPercentage: 0, gradePoint: 0, isPass: false },
];

export const PASS_MARK = 50;
/** Grade given to a subject the student was absent for: re-appearance, no grade points. */
export const ABSENT_GRADE = 'UA';

export function normaliseScale(rows: any[] | null | undefined): GradeBand[] {
  const scale = (rows ?? [])
    .map((row) => ({
      grade: String(row.grade),
      minPercentage: Number(row.minPercentage ?? row.min_percentage),
      gradePoint: Number(row.gradePoint ?? row.grade_point),
      isPass: Boolean(row.isPass ?? row.is_pass),
    }))
    .filter((band) => band.grade && Number.isFinite(band.minPercentage) && Number.isFinite(band.gradePoint))
    .sort((a, b) => b.minPercentage - a.minPercentage);
  return scale.length && scale[scale.length - 1].minPercentage === 0 ? scale : R2021_SCALE;
}

export function bandFor(percentage: number, scale: GradeBand[] = R2021_SCALE): GradeBand {
  return scale.find((band) => percentage >= band.minPercentage) ?? scale[scale.length - 1];
}

export function gradeFor(percentage: number, scale: GradeBand[] = R2021_SCALE): string {
  return bandFor(percentage, scale).grade;
}

export function isFailGrade(grade: string | null | undefined, scale: GradeBand[] = R2021_SCALE): boolean {
  if (!grade) return false;
  if (grade === ABSENT_GRADE) return true;
  const band = scale.find((item) => item.grade === grade);
  return band ? !band.isPass : false;
}

export interface SubjectGradeRow {
  credit: number;
  gradePoint: number;
  isPassed?: boolean;
  isAbsent?: boolean;
}

/** Σ(credit × grade point) ÷ Σ credit over the rows given, rounded to 2 places; null with no credits. */
export function calculateGpa(rows: SubjectGradeRow[]): number | null {
  const totalCredits = rows.reduce((sum, row) => sum + Number(row.credit), 0);
  if (totalCredits === 0) return null;
  const weightedPoints = rows.reduce((sum, row) => sum + Number(row.credit) * Number(row.gradePoint), 0);
  return Number((weightedPoints / totalCredits).toFixed(2));
}

/** Arrear and absent subjects stay out of the GPA until they are cleared. */
export function gpaEligible(rows: SubjectGradeRow[]): SubjectGradeRow[] {
  return rows.filter((row) => row.isPassed !== false && !row.isAbsent);
}

export interface SemesterGpa {
  sgpa: number | null;
  /** Credits of the cleared subjects: the weight this semester carries in the CGPA. */
  credits: number;
  hasArrears: boolean;
}

/** SGPA: only the selected semester's subject rows. */
export function semesterGpa(rows: SubjectGradeRow[]): SemesterGpa {
  const cleared = gpaEligible(rows);
  return {
    sgpa: calculateGpa(cleared),
    credits: cleared.reduce((sum, row) => sum + Number(row.credit), 0),
    hasArrears: rows.length !== cleared.length,
  };
}

/**
 * CGPA = Σ(semester SGPA × semester credits) ÷ Σ semester credits — never a plain
 * average of SGPAs. SGPAs are recomputed unrounded so the result matches the
 * subject-level weighted average exactly.
 */
export function cumulativeGpa(semesters: SubjectGradeRow[][]): number | null {
  const parts = semesters.map((rows) => gpaEligible(rows)).filter((rows) => rows.length);
  const credits = parts.reduce((sum, rows) => sum + rows.reduce((s, row) => s + Number(row.credit), 0), 0);
  if (credits === 0) return null;
  const weighted = parts.reduce((sum, rows) => {
    const semCredits = rows.reduce((s, row) => s + Number(row.credit), 0);
    const sgpa = rows.reduce((s, row) => s + Number(row.credit) * Number(row.gradePoint), 0) / semCredits;
    return sum + sgpa * semCredits;
  }, 0);
  return Number((weighted / credits).toFixed(2));
}
