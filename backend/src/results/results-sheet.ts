export type SubjectResult = 'PASS' | 'RA' | 'PENDING';

/** One subject on a semester marksheet or the consolidated memo. */
export interface MarksheetRow {
  subjectCode: string;
  subjectName: string;
  /** Internal assessment mark and its maximum; null when the record has none. */
  internal: number | null;
  maxInternal: number | null;
  /** End-semester exam mark and its maximum (100 for both published marks and imported sheets). */
  external: number | null;
  maxExternal: number | null;
  /** Weighted mark out of 100 — the value the grade is computed from. */
  total: number | null;
  grade: string | null;
  /** Grade point on the official 10-point scale; null while ungraded. */
  gradePoint: number | null;
  /** Subject credits (weight in the SGPA / CGPA). */
  credits: number;
  result: SubjectResult;
}

export interface SheetTotals {
  subjects: number;
  passed: number;
  reappear: number;
  pending: number;
  /** Sum of graded weighted marks and its maximum (graded subjects × 100). */
  marks: number;
  maxMarks: number;
  percentage: number | null;
  grade: string | null;
  result: SubjectResult;
  /** Credit-weighted grade point average of the cleared subjects; arrears stay out until cleared. */
  sgpa: number | null;
  /** Credits earned (cleared subjects only). */
  credits: number;
  hasArrears: boolean;
}

export interface SemesterSheet {
  semester: number;
  /** 'published' = marks entered and released in this system; 'imported' = historical sheet. */
  source: 'published' | 'imported';
  rows: MarksheetRow[];
  totals: SheetTotals;
}

export interface SheetStudent { id: number; name: string; registrationNumber: string; branch: string }

/** What a viewer may open: only released semesters, and whether a CMM can be generated. */
export interface ResultSheets {
  student: SheetStudent;
  semesters: SemesterSheet[];
  releasedSemesters: number[];
  cumulative: { cgpa: number | null; credits: number; hasArrears: boolean };
  cmm: { available: boolean; requiredSemesters: number[]; missingSemesters: number[]; overall: OverallTotals | null };
  generatedAt: string;
  legend: string;
  disclaimer: string;
}

export type OverallTotals = SheetTotals & { cgpa: number | null };

export interface ConsolidatedMemo {
  student: SheetStudent;
  semesters: SemesterSheet[];
  overall: OverallTotals;
  generatedAt: string;
  legend: string;
  disclaimer: string;
}

export const REQUIRED_CMM_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

// Plain ASCII ranges: the built-in PDF fonts cannot draw "≥".
export const RESULT_LEGEND = 'O 91-100 (10) · A+ 81-90 (9) · A 71-80 (8) · B+ 61-70 (7) · B 56-60 (6) · C 50-55 (5) · U below 50 (0) · UA absent (0) '
  + '(weighted marks out of 100, Anna University R2021). PASS = cleared · RA = re-appearance required · PENDING = marks not yet graded. '
  + 'SGPA/CGPA = sum(credits x grade points) / sum(credits) of cleared subjects.';
export const RESULT_DISCLAIMER = 'The results shown here are provisional and are published for the immediate information of the '
  + 'candidate. XYZ University is not responsible for any inadvertent error in this statement. The final mark sheets issued '
  + 'by the University alone shall be treated as authentic.';
