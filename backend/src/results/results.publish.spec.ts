import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { ResultsController } from './results.controller';
import { conductFor, ResultsService } from './results.service';

describe('Result publication', () => {
  const query = jest.fn();
  const service = new ResultsService({ query } as unknown as DataSource);

  beforeEach(() => query.mockReset());

  it('keeps unpublished marks out of student lookup but allows admin review', async () => {
    const rows = [{ studentId: 3, studentName: 'A', subjectId: 1, semester: 1,
      internalMark: 20, semesterMark: 70, maxInternal: 20, maxSemester: 80, published: false }];
    query.mockResolvedValue(rows);
    const student = await service.lookup({ id: 7, role: UserRole.STUDENT }, 'A-1');
    const admin = await service.lookup({ id: 1, role: UserRole.ADMIN }, 'A-1');
    expect(student.marks).toEqual([]);
    // 20 / 20 internal → 40, 70 / 80 exam → 52.5: 92.5 is grade O.
    expect(admin.marks).toMatchObject([{ total: 92.5, grade: 'O', gradePoint: 10, conduct: 'Passed With Distinction' }]);
    expect(query.mock.calls[0][1]).toEqual(['A-1', 7]);
  });

  it('keeps an existing imported marksheet readable when no new marks exist', async () => {
    query.mockResolvedValueOnce([{ studentId: 3, studentName: 'A', subjectId: null }])
      .mockResolvedValueOnce([{ studentId: 3, studentName: 'A', imported: true,
        markId: 8, semester: 1, subjectCode: 'M101', subjectName: 'Math', score: 75 }]);
    const report = await service.lookup({ id: 7, role: UserRole.STUDENT }, 'A-1');
    expect(report).toMatchObject({ format: 'imported', marks: [{ score: 75 }] });
    expect(query.mock.calls[1][1]).toEqual(['A-1', 7]);
  });

  it('replaces an imported semester only when its new marks are released', async () => {
    const legacy = [1, 2].map(semester => ({ studentId: 3, semester, markId: semester, score: 70 }));
    const modern = [1, 2].map(semester => ({ studentId: 3, subjectId: semester, semester,
      published: semester === 1, internalMark: 39, semesterMark: 98 }));
    query.mockResolvedValueOnce(modern).mockResolvedValueOnce(legacy);
    const report = await service.lookup({ id: 7, role: UserRole.STUDENT }, 'A-1');
    // 39 + 98 × 0.6 = 97.8 (subjects default to an external maximum of 100).
    expect(report.marks).toMatchObject([{ semester: 1, total: 97.8 }, { semester: 2, imported: true, score: 70 }]);
  });

  it('includes imported releases and drafts in the status for the listed students', async () => {
    query.mockResolvedValueOnce([{ studentId: 3, semester: 1, published: false },
      { studentId: 3, semester: 2, published: false }])
      .mockResolvedValueOnce([{ studentId: 3, semester: 1, published: true, imported: true }]);
    expect(await service.statuses(undefined, undefined, [3])).toEqual([
      { studentId: 3, semester: 1, published: true, imported: true },
      { studentId: 3, semester: 2, published: false },
    ]);
    expect(query.mock.calls.map(call => call[1])).toEqual([[null, [3]], [null, [3]]]);
  });

  it('lets staff enter marks only for assigned subjects and keeps publishing with admin and heads', async () => {
    await expect(service.saveMark({ role: UserRole.STUDENT }, {} as any)).rejects.toThrow('Insufficient role');
    // Staff of department 2 with no faculty_assignments row for subject 1.
    query.mockResolvedValueOnce([{ id: 1, semester: 1, departmentId: 2, maxInternal: 40, maxSemester: 80 }])
      .mockResolvedValueOnce([]);
    await expect(service.saveMark({ id: 9, role: UserRole.STAFF, departmentId: 2 }, {
      studentId: 3, subjectId: 1, internalMark: 30, semesterMark: 60,
    })).rejects.toThrow('not assigned');
    expect(query.mock.calls[1][1]).toEqual([9, 1]);
    // A staff member from another department is refused before the assignment is even checked.
    query.mockReset();
    query.mockResolvedValueOnce([{ id: 1, semester: 1, departmentId: 2, maxInternal: 40, maxSemester: 80 }]);
    await expect(service.saveMark({ id: 9, role: UserRole.STAFF, departmentId: 4 }, {
      studentId: 3, subjectId: 1, internalMark: 30, semesterMark: 60,
    })).rejects.toThrow(ForbiddenException);
    expect(Reflect.getMetadata(ROLES_KEY, ResultsController.prototype.publish)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
    expect(Reflect.getMetadata(ROLES_KEY, ResultsController.prototype.saveMark))
      .toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY]);
    expect(Reflect.getMetadata(ROLES_KEY, ResultsController.prototype.createSubject)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
    expect(Reflect.getMetadata(ROLES_KEY, ResultsController.prototype.configureCourse)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
    expect(Reflect.getMetadata(ROLES_KEY, ResultsController.prototype.addDepartmentSubject)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
  });

  it('derives course name and code from the department record', async () => {
    query.mockResolvedValueOnce([{ id: 7, name: 'Computer Science' }])
      .mockResolvedValueOnce([{ id: 5, name: 'Computer Science', code: 'DEPT-7-SEM-1' }]);
    await expect(service.configureCourse({ departmentId: 7, semester: 1 }))
      .resolves.toMatchObject({ departmentId: 7, courseName: 'Computer Science' });
    expect(query.mock.calls[1][1]).toEqual([1, 'Computer Science', 'DEPT-7-SEM-1', 7]);
  });

  it('requires marks before publishing', async () => {
    query.mockResolvedValueOnce([{ id: 3 }]).mockResolvedValueOnce([]);
    await expect(service.publish(3, 1)).rejects.toThrow(BadRequestException);
  });

  it('reads the PostgreSQL driver answer [rows, count] to UPDATE ... RETURNING', async () => {
    query.mockResolvedValue([]);
    query.mockResolvedValueOnce([{ id: 3 }]).mockResolvedValueOnce([[], 0]);
    await expect(service.publish(3, 1)).rejects.toThrow('Enter marks before publishing this semester');
    query.mockResolvedValueOnce([{ id: 3 }]).mockResolvedValueOnce([[{ id: 6 }, { id: 7 }, { id: 8 }], 3]);
    await expect(service.publish(3, 2)).resolves.toMatchObject({ count: 3 });
  });

  it('publishes the selected student and semester', async () => {
    query.mockResolvedValue([]);
    query.mockResolvedValueOnce([{ id: 3 }]).mockResolvedValueOnce([{ id: 6 }]);
    await expect(service.publish(3, 2)).resolves.toMatchObject({ studentId: 3, semester: 2, published: true });
    expect(query.mock.calls[1][1]).toEqual([3, 2]);
  });

  it('stores a credit-weighted CGPA, keeps arrears out and lets a published semester replace its imported sheet', async () => {
    query.mockResolvedValueOnce([
      // Semester 2, published: 4 credits at O (10) and a 3-credit arrear (U) that is excluded.
      { subjectId: 1, semester: 2, credits: 4, maxInternal: 40, maxSemester: 80, internalMark: 40, semesterMark: 80, isAbsent: false },
      { subjectId: 2, semester: 2, credits: 3, maxInternal: 40, maxSemester: 80, internalMark: 10, semesterMark: 20, isAbsent: false },
    ]).mockResolvedValueOnce([
      // Imported semester 1: 72 (A, 8) for 3 credits and 85 (A+, 9) for 2 credits.
      { semester: 1, score: 70, internalMark: 30, credits: 3 },
      { semester: 1, score: 85, internalMark: null, credits: 2 },
      // Imported semester 2 is replaced by the published semester above.
      { semester: 2, score: 10, internalMark: null, credits: 10 },
    ]).mockResolvedValueOnce([]);
    // (4×10 + 3×8 + 2×9) ÷ (4 + 3 + 2) = 82 ÷ 9 = 9.11
    await expect(service.recomputeCgpa(3)).resolves.toBe(9.11);
    expect(query.mock.calls[2]).toEqual(['UPDATE students SET cgpa = $2 WHERE id = $1', [3, 9.11]]);
  });

  it('returns a corrected semester to draft before saving its mark', async () => {
    query.mockResolvedValueOnce([{ id: 5, semester: 2, maxInternal: 20, maxSemester: 80 }])
      .mockResolvedValueOnce([{ id: 3 }]).mockResolvedValueOnce([])
      .mockResolvedValueOnce([]).mockResolvedValueOnce([{
        studentId: 3, subjectId: 5, internalMark: 10, semesterMark: 60,
        maxInternal: 20, maxSemester: 80, published: false,
      }]);
    await service.saveMark({ role: UserRole.ADMIN }, {
      studentId: 3, subjectId: 5, internalMark: 10, semesterMark: 60,
    });
    expect(query.mock.calls[2][0]).toContain('published = FALSE');
    expect(query.mock.calls[2][1]).toEqual([3, 2]);
  });

  it('weights 40 internal and 80 external marks into a percentage and CGPA', async () => {
    query.mockResolvedValue([{ studentId: 3, studentName: 'A', subjectId: 1, semester: 1,
      internalMark: 40, semesterMark: 80, maxInternal: 40, maxSemester: 80, published: true }]);
    const report = await service.lookup({ id: 1, role: UserRole.ADMIN }, 'A-1');
    expect(report.marks[0]).toMatchObject({ total: 100, percentage: 100, gradePoint: 10,
      grade: 'O', result: 'PASS', conduct: 'Passed With Distinction' });
  });

  it('rejects internal marks above 40 before changing stored marks', async () => {
    query.mockResolvedValueOnce([{ id: 1, semester: 1, departmentId: 2 }])
      .mockResolvedValueOnce([{ id: 3, departmentId: 2 }]);
    await expect(service.saveMark({ role: UserRole.ADMIN }, {
      studentId: 3, subjectId: 1, internalMark: 41, semesterMark: 80,
    })).rejects.toThrow(BadRequestException);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('rejects external marks above 100 before changing stored marks', async () => {
    query.mockResolvedValueOnce([{ id: 1, semester: 1, departmentId: 2 }])
      .mockResolvedValueOnce([{ id: 3, departmentId: 2 }]);
    await expect(service.saveMark({ role: UserRole.ADMIN }, {
      studentId: 3, subjectId: 1, internalMark: 40, semesterMark: 101,
    })).rejects.toThrow('External mark cannot exceed 100');
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('accepts an external mark of 100 on a subject out of 100', async () => {
    query.mockResolvedValueOnce([{ id: 1, semester: 1, departmentId: 2, maxInternal: 40, maxSemester: 100 }])
      .mockResolvedValueOnce([{ id: 3, departmentId: 2 }])
      .mockResolvedValue([{ studentId: 3, subjectId: 1, internalMark: 40, semesterMark: 100,
        maxInternal: 40, maxSemester: 100, published: false }]);
    await expect(service.saveMark({ role: UserRole.ADMIN }, {
      studentId: 3, subjectId: 1, internalMark: 40, semesterMark: 100,
    })).resolves.toMatchObject({ total: 100, grade: 'O' });
  });

  it.each([
    [40, 100, 100, 'O'],
    [30, 70, 72, 'A'],
    [20, 50, 50, 'C'],
    [0, 100, 60, 'B'],
  ])('counts internal %s/40 in full and 60%% of external %s/100: total %s, grade %s', async (internalMark, semesterMark, total, grade) => {
    query.mockResolvedValue([{ studentId: 3, studentName: 'A', subjectId: 1, semester: 1, credits: 3,
      internalMark, semesterMark, maxInternal: 40, maxSemester: 100, published: true }]);
    const report = await service.lookup({ id: 1, role: UserRole.ADMIN }, 'A-1');
    expect(report.marks[0]).toMatchObject({ total, grade, result: 'PASS' });
  });

  it('fails a subject one weighted mark under the pass mark', async () => {
    query.mockResolvedValue([{ studentId: 3, studentName: 'A', subjectId: 1, semester: 1, credits: 3,
      internalMark: 19, semesterMark: 50, maxInternal: 40, maxSemester: 100, published: true }]);
    const report = await service.lookup({ id: 1, role: UserRole.ADMIN }, 'A-1');
    expect(report.marks[0]).toMatchObject({ total: 49, grade: 'U', result: 'RA' });
  });

  it('rejects marks above the subject maximum, whatever it is', async () => {
    query.mockResolvedValueOnce([{ id: 1, semester: 1, departmentId: 2, maxInternal: 25, maxSemester: 75 }])
      .mockResolvedValueOnce([{ id: 3, departmentId: 2 }]);
    await expect(service.saveMark({ role: UserRole.ADMIN }, {
      studentId: 3, subjectId: 1, internalMark: 25, semesterMark: 76,
    })).rejects.toThrow('External mark cannot exceed 75');
  });

  it('grades an absent student UA with no grade points', async () => {
    query.mockResolvedValue([{ studentId: 3, studentName: 'A', subjectId: 1, semester: 1, credits: 3,
      internalMark: 35, semesterMark: 0, maxInternal: 40, maxSemester: 80, isAbsent: true, published: true }]);
    const report = await service.lookup({ id: 1, role: UserRole.ADMIN }, 'A-1');
    expect(report.marks[0]).toMatchObject({ grade: 'UA', gradePoint: 0, result: 'RA', conduct: 'FAIL' });
  });

  it.each([[90, 'Passed With Distinction'], [80, 'Excellent'], [70, 'Great'],
    [60, 'Good'], [50, 'Satisfactory'], [49.99, 'FAIL']])
  ('uses the exact conduct boundary %s', (percentage, expected) => {
    expect(conductFor(percentage)).toBe(expected);
  });
});
