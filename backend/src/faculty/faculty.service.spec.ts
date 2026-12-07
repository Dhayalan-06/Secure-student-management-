import { ForbiddenException } from '@nestjs/common';
import { FacultyService } from './faculty.service';
import { UserRole } from '../users/user.entity';

describe('FacultyService.approveSubstitution', () => {
  const pendingRequest = { id: 7, status: 'pending', departmentId: 2 };
  const updatedRow = { id: 7, status: 'approved', approvedBy: 31 };

  function serviceWith(query: jest.Mock) {
    return new FacultyService({ query } as any);
  }

  it('returns the updated row, not the [rows, count] pair from UPDATE … RETURNING', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([pendingRequest])
      .mockResolvedValueOnce([[updatedRow], 1])
      .mockResolvedValueOnce([]);
    const head = { id: 31, role: UserRole.DEPARTMENT_HEAD, departmentId: 2 };

    await expect(serviceWith(query).approveSubstitution(head, 7, 'approve')).resolves.toEqual(updatedRow);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('denies a department head from another department and changes nothing', async () => {
    const query = jest.fn().mockResolvedValueOnce([pendingRequest]);
    const otherHead = { id: 40, role: UserRole.DEPARTMENT_HEAD, departmentId: 1 };

    await expect(serviceWith(query).approveSubstitution(otherHead, 7, 'reject')).rejects.toBeInstanceOf(ForbiddenException);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
