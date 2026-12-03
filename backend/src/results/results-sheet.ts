export type SubjectResult = 'PASS' | 'RA' | 'PENDING';

/** One subject on a semester marksheet or the consolidated memo. */
export interface MarksheetRow {
  subjectCode: string;
  subjectName: string;
  /** Internal assessment mark and its maximum; null when the record has none. */
  internal: number | null;
  maxInternal: number | null;
  /** End-semester exam mark and its maximum (80 for published marks, 100 for imported sheets). */
  external: number | null;
  maxExternal: number | null;
  /** Weighted mark out of 100 — the value the grade is computed from. */
  total: number | null;
  grade: string | null;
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
export const RESULT_LEGEND = 'O 90-100 · A+ 80-89 · A 70-79 · B+ 60-69 · B 50-59 · C 40-49 · Fail below 40 (weighted marks out of 100). '
  + 'PASS = cleared · RA = re-appearance required · PENDING = marks not yet graded.';
export const RESULT_DISCLAIMER = 'The results shown here are provisional and are published for the immediate information of the '
  + 'candidate. XYZ University is not responsible for any inadvertent error in this statement. The final mark sheets issued '
  + 'by the University alone shall be treated as authentic.';
