/**
 * College attendance policy. Attendance is counted only from class periods that were
 * actually marked (present ÷ marked × 100), never from working days.
 */
export interface AcademicSettings {
  minimumAttendance: number;
  condonationMinimum: number;
  enforceAttendance: boolean;
  enforceFees: boolean;
  enforceResults: boolean;
}

export const DEFAULT_SETTINGS: AcademicSettings = {
  minimumAttendance: 75,
  condonationMinimum: 60,
  enforceAttendance: true,
  enforceFees: true,
  enforceResults: true,
};

/**
 * eligible     — at or above the minimum (default 75%)
 * condonation  — between the condonation minimum (60%) and the minimum: eligible only with an
 *                approved medical certificate
 * condoned     — in the condonation zone with an approved medical certificate
 * shortage     — below the condonation minimum: not eligible
 * no-classes   — nothing has been marked yet
 */
export type AttendanceStanding = 'eligible' | 'condonation' | 'condoned' | 'shortage' | 'no-classes';

/** present ÷ marked × 100 to one decimal; null when no class has been marked (no divide-by-zero). */
export function percentageOf(present: number, total: number): number | null {
  if (!total) return null;
  return Math.round((1000 * present) / total) / 10;
}

export function standingFor(percentage: number | null, settings: AcademicSettings = DEFAULT_SETTINGS, condoned = false): AttendanceStanding {
  if (percentage === null) return 'no-classes';
  if (percentage >= settings.minimumAttendance) return 'eligible';
  if (percentage >= settings.condonationMinimum) return condoned ? 'condoned' : 'condonation';
  return 'shortage';
}

/**
 * How many more classes, attended in a row, bring the percentage up to the minimum:
 * needed = ceil((minimum × total − 100 × present) ÷ (100 − minimum)).
 * It assumes the student attends every future class; 0 when already at or above the minimum.
 */
export function classesNeeded(present: number, total: number, minimum: number): number {
  if (minimum >= 100) return present === total ? 0 : Number.POSITIVE_INFINITY;
  const needed = Math.ceil((minimum * total - 100 * present) / (100 - minimum));
  return Math.max(0, needed);
}

/** Whether an attendance standing passes the hall-ticket attendance rule. */
export function standingAllowsHallTicket(standing: AttendanceStanding): boolean {
  return standing === 'eligible' || standing === 'condoned' || standing === 'no-classes';
}
