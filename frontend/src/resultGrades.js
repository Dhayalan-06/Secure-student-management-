// Mirror of backend/src/results/grading.ts (Anna University R2021). The server stays the
// source of truth: these helpers only label rows that the API has already graded.
export const PASS_MARK = 50;
export const ABSENT_GRADE = 'UA';

export const GRADE_SCALE = [
  { grade: 'O', minPercentage: 91, gradePoint: 10 },
  { grade: 'A+', minPercentage: 81, gradePoint: 9 },
  { grade: 'A', minPercentage: 71, gradePoint: 8 },
  { grade: 'B+', minPercentage: 61, gradePoint: 7 },
  { grade: 'B', minPercentage: 56, gradePoint: 6 },
  { grade: 'C', minPercentage: 50, gradePoint: 5 },
  { grade: 'U', minPercentage: 0, gradePoint: 0 },
];

export function gradeFor(percentage) {
  return (GRADE_SCALE.find((band) => percentage >= band.minPercentage) ?? GRADE_SCALE[GRADE_SCALE.length - 1]).grade;
}

export function gradePointFor(percentage) {
  return (GRADE_SCALE.find((band) => percentage >= band.minPercentage) ?? GRADE_SCALE[GRADE_SCALE.length - 1]).gradePoint;
}

export function isFailGrade(grade) {
  return grade === 'U' || grade === ABSENT_GRADE || grade === 'Fail';
}

export function conductFor(percentage) {
  if (percentage >= 90) return 'Passed With Distinction';
  if (percentage >= 80) return 'Excellent';
  if (percentage >= 70) return 'Great';
  if (percentage >= 60) return 'Good';
  if (percentage >= PASS_MARK) return 'Satisfactory';
  return 'FAIL';
}

/**
 * Credit-weighted GPA of cleared subjects: Σ(credits × grade point) ÷ Σ credits.
 * Arrear (U) and absent (UA) subjects stay out until they are cleared. Returns null with no credits.
 * @param {{ credits?: number, gradePoint?: number | null, grade?: string | null }[]} rows
 */
export function sgpaOf(rows) {
  const cleared = rows.filter((row) => row.gradePoint != null && !isFailGrade(row.grade));
  const credits = cleared.reduce((sum, row) => sum + Number(row.credits ?? 3), 0);
  if (!credits) return null;
  const points = cleared.reduce((sum, row) => sum + Number(row.credits ?? 3) * Number(row.gradePoint), 0);
  return Number((points / credits).toFixed(2));
}
