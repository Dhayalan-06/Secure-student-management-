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
    expect(admin.marks).toMatchObject([{ total: 72.5, conduct: 'Great' }]);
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
      published: semester === 1, internalMark: 39, semesterMark: 78 }));
    query.mockResolvedValueOnce(modern).mockResolvedValueOnce(legacy);
    const report = await service.lookup({ id: 7, role: UserRole.STUDENT }, 'A-1');
    expect(report.marks).toMatchObject([{ semester: 1, total: 97.5 }, { semester: 2, imported: true, score: 70 }]);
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

  it('restricts mark changes and publication endpoints to admin', async () => {
    await expect(service.saveMark({ role: UserRole.STAFF }, {} as any)).rejects.toThrow(ForbiddenException);
    expect(Reflect.getMetadata(ROLES_KEY, ResultsController.prototype.publish)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
    expect(Reflect.getMetadata(ROLES_KEY, ResultsController.prototype.saveMark)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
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

  it('publishes the selected student and semester', async () => {
    query.mockResolvedValueOnce([{ id: 3 }]).mockResolvedValueOnce([{ id: 6 }]);
    await expect(service.publish(3, 2)).resolves.toMatchObject({ studentId: 3, semester: 2, published: true });
    expect(query.mock.calls[1][1]).toEqual([3, 2]);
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
    expect(report.marks[0]).toMatchObject({ total: 100, percentage: 100, cgpa: 10,
      grade: 'O', conduct: 'Passed With Distinction' });
  });

  it('rejects internal marks above 40 before changing stored marks', async () => {
    query.mockResolvedValueOnce([{ id: 1, semester: 1, departmentId: 2 }])
      .mockResolvedValueOnce([{ id: 3, departmentId: 2 }]);
    await expect(service.saveMark({ role: UserRole.ADMIN }, {
      studentId: 3, subjectId: 1, internalMark: 41, semesterMark: 80,
    })).rejects.toThrow(BadRequestException);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('rejects external marks above 80 before changing stored marks', async () => {
    query.mockResolvedValueOnce([{ id: 1, semester: 1, departmentId: 2 }])
      .mockResolvedValueOnce([{ id: 3, departmentId: 2 }]);
    await expect(service.saveMark({ role: UserRole.ADMIN }, {
      studentId: 3, subjectId: 1, internalMark: 40, semesterMark: 81,
    })).rejects.toThrow(BadRequestException);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it.each([[90, 'Passed With Distinction'], [80, 'Excellent'], [70, 'Great'],
    [60, 'Good'], [40, 'Satisfactory'], [39.99, 'FAIL']])
  ('uses the exact conduct boundary %s', (percentage, expected) => {
    expect(conductFor(percentage)).toBe(expected);
  });
});
