import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { ResultsController } from './results.controller';
import { ResultsService, totalsFor } from './results.service';
import { renderConsolidatedMemoPdf, renderSemesterMarksheetPdf } from './results-pdf';

// PDFKit's font stack is ESM-only under Jest; real renders are exercised against the database separately.
jest.mock('./results-pdf', () => ({
  renderSemesterMarksheetPdf: jest.fn(async () => Buffer.from('%PDF-1.3 semester')),
  renderConsolidatedMemoPdf: jest.fn(async () => Buffer.from('%PDF-1.3 cmm')),
}));

describe('Semester marksheets and the Consolidated Marks Memo', () => {
  const query = jest.fn();
  const results = new ResultsService({ query } as unknown as DataSource);
  const admin = { id: 1, role: UserRole.ADMIN };
  const student = { id: 12, role: UserRole.STUDENT };
  const base = { studentId: 6, studentName: 'Example Student', departmentId: 3 };

  beforeEach(() => query.mockReset());

  // lookup() reads modern marks first, then the imported sheets; sheets() then reads the branch.
  function stub(modern: any[], imported: any[], branch = 'EEE') {
    query
      .mockResolvedValueOnce(modern.length ? modern : [{ ...base, subjectId: null }])
      .mockResolvedValueOnce(imported)
      .mockResolvedValueOnce([{ branch }]);
  }
  // Two imported subjects per semester; 30 internal + 70 exam Ã— 0.6 = 72 (A) and a plain 85 (A+).
  const importedTerms = (semesters: number[]) => semesters.flatMap(semester => [
    { markId: semester * 10 + 1, semester, subjectCode: `MA${semester}01`, subjectName: `Maths ${semester}`, score: 70, internalMark: 30 },
    { markId: semester * 10 + 2, semester, subjectCode: `PH${semester}02`, subjectName: `Physics ${semester}`, score: 85, internalMark: null },
  ]);

  it('offers the CMM for a student with all 8 imported semesters and lists them 1 â†’ 8', async () => {
    stub([], importedTerms([8, 3, 1, 2, 5, 4, 7, 6]));
    const sheets = await results.sheets(admin, '820321205001');
    expect(sheets.releasedSemesters).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(sheets.cmm).toMatchObject({ available: true, requiredSemesters: [1, 2, 3, 4, 5, 6, 7, 8], missingSemesters: [] });
    // R2021: 72 is A (8 points), 85 is A+ (9); equal 3-credit subjects give a CGPA of 8.5, not percentage ÷ 10.
    expect(sheets.cmm.overall).toMatchObject({ subjects: 16, percentage: 78.5, cgpa: 8.5, grade: 'A', result: 'PASS' });
    expect(sheets.student.branch).toBe('Electrical and Electronics Engineering (EEE)');
    expect(sheets.semesters[0]).toMatchObject({
      semester: 1, source: 'imported',
      rows: [
        { subjectCode: 'MA101', internal: 30, maxInternal: 40, external: 70, maxExternal: 100, total: 72, grade: 'A', gradePoint: 8, credits: 3, result: 'PASS' },
        { subjectCode: 'PH102', internal: null, maxInternal: null, external: 85, maxExternal: 100, total: 85, grade: 'A+', gradePoint: 9, credits: 3, result: 'PASS' },
      ],
      totals: { subjects: 2, passed: 2, reappear: 0, marks: 157, maxMarks: 200, percentage: 78.5, grade: 'A', result: 'PASS',
        sgpa: 8.5, credits: 6, hasArrears: false },
    });

    stub([], importedTerms([1, 2, 3, 4, 5, 6, 7, 8]));
    const memo = await results.consolidatedMemo(admin, '820321205001');
    expect(memo.semesters.map(sheet => sheet.semester)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(memo.overall).toMatchObject({ subjects: 16, passed: 16, marks: 1256, maxMarks: 1600, percentage: 78.5, cgpa: 8.5, credits: 48, grade: 'A' });
  });

  it('withholds the CMM for a 6-semester student but still serves each released semester', async () => {
    stub([], importedTerms([1, 2, 3, 4, 5, 6]));
    const sheets = await results.sheets(admin, '820322205001');
    expect(sheets.releasedSemesters).toEqual([1, 2, 3, 4, 5, 6]);
    expect(sheets.cmm).toMatchObject({ available: false, missingSemesters: [7, 8], overall: null });

    stub([], importedTerms([1, 2, 3, 4, 5, 6]));
    await expect(results.consolidatedMemo(admin, '820322205001')).rejects.toThrow(BadRequestException);
    stub([], importedTerms([1, 2, 3, 4, 5, 6]));
    await expect(results.sheetPdf(admin, '820322205001', 'cmm')).rejects.toThrow('Missing: semester 7, 8');
    expect(renderConsolidatedMemoPdf).not.toHaveBeenCalled();

    stub([], importedTerms([1, 2, 3, 4, 5, 6]));
    const pdf = await results.sheetPdf(admin, '820322205001', 'semester', 6);
    expect(pdf.label).toBe('Semester_6');
    expect(renderSemesterMarksheetPdf).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ semester: 6 }));
    stub([], importedTerms([1, 2, 3, 4, 5, 6]));
    await expect(results.sheetPdf(admin, '820322205001', 'semester', 7)).rejects.toThrow(NotFoundException);
  });

  it('decides availability from released records, not students.current_semester', async () => {
    stub([], importedTerms([1, 2, 3, 4, 5, 6, 7, 8]));
    await results.sheets(admin, '820321205001');
    for (const [sql] of query.mock.calls) expect(sql).not.toMatch(/current_semester/);
  });

  it('uses a newly published semester in place of its imported sheet and leaves drafts out, even for admins', async () => {
    stub(
      [
        { ...base, subjectId: 9, subjectCode: 'IMP-D3-S8-EE3801', subjectName: 'Project Work (EEE)', semester: 8,
          internalMark: 0, semesterMark: 72, maxInternal: 40, maxSemester: 80, published: true },
        // A correction returned semester 7 to draft: it is no longer released.
        { ...base, subjectId: 10, subjectCode: 'D3S7-EE3701', subjectName: 'Draft', semester: 7,
          internalMark: 40, semesterMark: 80, maxInternal: 40, maxSemester: 80, published: false },
      ],
      importedTerms([1, 2, 3, 4, 5, 6, 8]),
    );
    const sheets = await results.sheets(admin, '820321205001');
    expect(sheets.releasedSemesters).toEqual([1, 2, 3, 4, 5, 6, 8]);
    expect(sheets.cmm).toMatchObject({ available: false, missingSemesters: [7] });
    const eighth = sheets.semesters.find(sheet => sheet.semester === 8)!;
    // A legitimate zero internal survives: 0 + 72 × 0.75 = 54, grade C (5 points) under R2021.
    expect(eighth).toMatchObject({ source: 'published', rows: [
      { subjectCode: 'EE3801', subjectName: 'Project Work', internal: 0, maxInternal: 40, external: 72, maxExternal: 80, total: 54, grade: 'C', gradePoint: 5 },
    ] });
  });

  it('applies the grade cut-offs exactly at a boundary and just below it', async () => {
    stub(
      [
        // Out of 100 external: 20 + 50 × 0.6 = 50 and 20 + 49 × 0.6 = 49.4.
        { ...base, subjectId: 1, subjectCode: 'A', subjectName: 'At 50', semester: 1, internalMark: 20, semesterMark: 50, published: true },
        { ...base, subjectId: 2, subjectCode: 'B', subjectName: 'At 49.4', semester: 1, internalMark: 20, semesterMark: 49, published: true },
      ],
      [
        { markId: 1, semester: 2, subjectCode: 'C', subjectName: 'At 91', score: 100, internalMark: 31 },
        { markId: 2, semester: 2, subjectCode: 'D', subjectName: 'At 90.4', score: 99, internalMark: 31 },
        { markId: 3, semester: 2, subjectCode: 'E', subjectName: 'Ungraded', score: null, internalMark: null },
      ],
    );
    const sheets = await results.sheets(admin, 'R-1');
    expect(sheets.semesters[0].rows.map(row => [row.total, row.grade, row.result]))
      .toEqual([[50, 'C', 'PASS'], [49.4, 'U', 'RA']]);
    // The arrear stays out of the SGPA: only the cleared C (5 points) counts.
    expect(sheets.semesters[0].totals).toMatchObject({ result: 'RA', reappear: 1, sgpa: 5, credits: 3, hasArrears: true });
    expect(sheets.semesters[1].rows.map(row => [row.total, row.grade, row.result]))
      .toEqual([[91, 'O', 'PASS'], [90.4, 'A+', 'PASS'], [null, null, 'PENDING']]);
    expect(sheets.semesters[1].totals).toMatchObject({ subjects: 3, pending: 1, maxMarks: 200, result: 'PENDING' });
  });

  it('keeps an aggregate that lands exactly on the pass mark of 50 at grade C', () => {
    const row = (total: number) => ({ subjectCode: 'X', subjectName: 'X', internal: null, maxInternal: null,
      external: null, maxExternal: null, total, grade: null, gradePoint: null, credits: 3, result: 'PASS' as const });
    expect(totalsFor([row(49.5), row(50.5)])).toMatchObject({ percentage: 50, grade: 'C' });
    expect(totalsFor([row(49.5), row(50.49)])).toMatchObject({ percentage: 49.99, grade: 'U' });
  });

  it('scopes a student to their own record, so another number is not found', async () => {
    query.mockResolvedValue([]);
    await expect(results.sheets(student, 'SOMEONE-ELSE')).rejects.toThrow(NotFoundException);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('st.user_id = $2'), ['SOMEONE-ELSE', 12]);
    await expect(results.sheetPdf(student, 'SOMEONE-ELSE', 'cmm')).rejects.toThrow(NotFoundException);
  });

  it('hides a draft semester from the student who owns it', async () => {
    query
      .mockResolvedValueOnce([{ ...base, subjectId: 4, subjectCode: 'X', subjectName: 'Draft', semester: 1,
        internalMark: 20, semesterMark: 60, published: false }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ branch: 'EEE' }]);
    const sheets = await results.sheets(student, 'R-1');
    expect(sheets.semesters).toEqual([]);
    expect(sheets.cmm.available).toBe(false);
  });

  it('exposes both endpoints to students, staff and admins', () => {
    const roles = [UserRole.STUDENT, UserRole.ADMIN, UserRole.STAFF, UserRole.DEPARTMENT_HEAD];
    expect(Reflect.getMetadata(ROLES_KEY, ResultsController.prototype.sheets)).toEqual(roles);
    expect(Reflect.getMetadata(ROLES_KEY, ResultsController.prototype.sheetPdf)).toEqual(roles);
  });
});
