import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '../users/user.entity';
import { fakeDataSource } from '../common/testing/fake-data-source';
import { CondonationService } from './condonation.service';

jest.mock('../common/storage/file-storage', () => ({
  saveUpload: jest.fn().mockResolvedValue('uploads/condonations/x.pdf'),
  removeStoredFile: jest.fn(),
}));

const admin = { id: 1, role: UserRole.ADMIN, departmentId: null };
const itHead = { id: 2, role: UserRole.DEPARTMENT_HEAD, departmentId: 10 };
const cseHead = { id: 3, role: UserRole.DEPARTMENT_HEAD, departmentId: 20 };
const student = { id: 50, role: UserRole.STUDENT };
const file = { originalname: 'cert.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF') } as Express.Multer.File;
const body = { reason: 'Hospitalised with fever', fromDate: '2026-11-01', toDate: '2026-11-05' };

describe('CondonationService', () => {
  it('stores a certificate for the student\'s own current semester', async () => {
    const fake = fakeDataSource([
      [/FROM students WHERE user_id = \$1/, [{ id: 101, departmentId: 10, currentSemester: 3 }]],
      [/INSERT INTO attendance_condonations/, [{ id: 9, status: 'pending', semester: 3 }]],
    ]);
    await expect(new CondonationService(fake.dataSource).submit(student, body, file)).resolves.toMatchObject({ id: 9, status: 'pending' });
    expect(fake.ran(/INSERT INTO attendance_condonations/)[0].params.slice(0, 2)).toEqual([101, 3]);
  });

  it('requires a file, a sensible date range and only one open request per semester', async () => {
    const fake = fakeDataSource([
      [/FROM students WHERE user_id = \$1/, [{ id: 101, departmentId: 10, currentSemester: 3 }]],
      [/status IN \('pending', 'approved'\)/, [{ id: 4, status: 'pending' }]],
    ]);
    const service = new CondonationService(fake.dataSource);
    await expect(service.submit(student, body)).rejects.toThrow(/Attach/);
    await expect(service.submit(student, { ...body, fromDate: '2026-11-09' }, file)).rejects.toThrow(/start date/);
    await expect(service.submit(student, body, file)).rejects.toThrow(/waiting for review/);
    await expect(service.submit(itHead, body, file)).rejects.toThrow(ForbiddenException);
  });

  it('lets the head of the student\'s department review, and nobody twice', async () => {
    const pending = fakeDataSource([
      [/SELECT c.id, c.status, st.department_id/, [{ id: 9, status: 'pending', departmentId: 10 }]],
      [/UPDATE attendance_condonations/, [[{ id: 9, status: 'approved' }], 1]],
    ]);
    const service = new CondonationService(pending.dataSource);
    await expect(service.review(cseHead, 9, { status: 'approved' })).rejects.toThrow(ForbiddenException);
    await expect(service.review(itHead, 9, { status: 'approved', note: ' ok ' })).resolves.toEqual({ id: 9, status: 'approved' });
    expect(pending.ran(/UPDATE attendance_condonations/)[0].params).toEqual([9, 'approved', 'ok', 2]);

    const done = fakeDataSource([[/SELECT c.id, c.status, st.department_id/, [{ id: 9, status: 'approved', departmentId: 10 }]]]);
    await expect(new CondonationService(done.dataSource).review(admin, 9, { status: 'rejected' })).rejects.toThrow(BadRequestException);
  });

  it('scopes the review list to the head\'s department', async () => {
    const fake = fakeDataSource([]);
    await new CondonationService(fake.dataSource).list(itHead, 'pending');
    expect(fake.calls[0].sql).toMatch(/st.department_id = \$1/);
    expect(fake.calls[0].params).toEqual([10, 'pending']);
    await expect(new CondonationService(fake.dataSource).list({ id: 4, role: UserRole.STAFF, departmentId: 10 })).rejects.toThrow(ForbiddenException);
  });

  it('shows a certificate only to its student, their department head and the admin', async () => {
    const fake = fakeDataSource([[/FROM attendance_condonations c JOIN students st/, [{ filePath: 'x.pdf', studentUserId: 50, departmentId: 10 }]]]);
    const service = new CondonationService(fake.dataSource);
    await expect(service.fileFor(student, 9)).resolves.toMatchObject({ filePath: 'x.pdf' });
    await expect(service.fileFor({ id: 51, role: UserRole.STUDENT }, 9)).rejects.toThrow(ForbiddenException);
    await expect(service.fileFor(cseHead, 9)).rejects.toThrow(ForbiddenException);
    await expect(service.fileFor(itHead, 9)).resolves.toBeTruthy();
    await expect(service.fileFor(admin, 9)).resolves.toBeTruthy();
  });
});
