import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  bandFor, calculateGpa, cumulativeGpa, gradeFor, isFailGrade, normaliseScale, PASS_MARK, R2021_SCALE, semesterGpa,
} from './grading';

describe('Anna University R2021 grading', () => {
  it.each([
    [100, 'O', 10], [91, 'O', 10], [90.99, 'A+', 9], [81, 'A+', 9], [80.5, 'A', 8], [71, 'A', 8],
    [70, 'B+', 7], [61, 'B+', 7], [60, 'B', 6], [56, 'B', 6], [55.9, 'C', 5], [50, 'C', 5], [49.99, 'U', 0], [0, 'U', 0],
  ])('grades %s as %s (%s points)', (percentage, grade, point) => {
    expect(bandFor(percentage)).toMatchObject({ grade, gradePoint: point });
    expect(gradeFor(percentage)).toBe(grade);
  });

  it('passes at 50 and treats U and UA as re-appearance', () => {
    expect(PASS_MARK).toBe(50);
    expect(isFailGrade('U')).toBe(true);
    expect(isFailGrade('UA')).toBe(true);
    expect(isFailGrade('C')).toBe(false);
    expect(isFailGrade(null)).toBe(false);
  });

  it('matches the chart seeded into the grade_scale table', () => {
    const sql = readFileSync(join(__dirname, '..', '..', 'sql', 'academic-rules.sql'), 'utf8');
    const seeded = [...sql.matchAll(/\('([A-Z+]+)', (\d+), (\d+), (TRUE|FALSE), '[^']+'\)/g)]
      .map(([, grade, min, point, pass]) => ({ grade, minPercentage: Number(min), gradePoint: Number(point), isPass: pass === 'TRUE' }));
    expect(seeded).toEqual(R2021_SCALE);
  });

  it('reads a stored chart and falls back to R2021 when it is unusable', () => {
    expect(normaliseScale([{ grade: 'P', min_percentage: '40', grade_point: 5, is_pass: true },
      { grade: 'F', min_percentage: '0', grade_point: 0, is_pass: false }]).map(band => band.grade)).toEqual(['P', 'F']);
    expect(normaliseScale([])).toBe(R2021_SCALE);
    expect(normaliseScale([{ grade: 'P', min_percentage: 40, grade_point: 5, is_pass: true }])).toBe(R2021_SCALE);
  });
});

describe('Credit-weighted SGPA and CGPA', () => {
  it('weights each subject by its credits', () => {
    // (4×10 + 3×8 + 1×5) ÷ 8 = 69 ÷ 8 = 8.625 → 8.63
    expect(calculateGpa([{ credit: 4, gradePoint: 10 }, { credit: 3, gradePoint: 8 }, { credit: 1, gradePoint: 5 }])).toBe(8.63);
    expect(calculateGpa([])).toBeNull();
  });

  it('keeps arrears and absences out of the SGPA until cleared', () => {
    expect(semesterGpa([
      { credit: 4, gradePoint: 9, isPassed: true },
      { credit: 3, gradePoint: 0, isPassed: false },
      { credit: 2, gradePoint: 0, isPassed: false, isAbsent: true },
    ])).toEqual({ sgpa: 9, credits: 4, hasArrears: true });
    expect(semesterGpa([{ credit: 3, gradePoint: 0, isPassed: false }])).toEqual({ sgpa: null, credits: 0, hasArrears: true });
  });

  it('computes CGPA from semester SGPAs weighted by semester credits, not a plain average', () => {
    const semester1 = [{ credit: 20, gradePoint: 9 }];
    const semester2 = [{ credit: 10, gradePoint: 6 }];
    // Plain average of SGPAs would be 7.5; weighted: (9×20 + 6×10) ÷ 30 = 8.
    expect(cumulativeGpa([semester1, semester2])).toBe(8);
    expect(cumulativeGpa([[{ credit: 3, gradePoint: 0, isPassed: false }]])).toBeNull();
  });
});
