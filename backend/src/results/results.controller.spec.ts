import { BadRequestException } from '@nestjs/common';
import { ResultsController } from './results.controller';
import { ResultsService } from './results.service';
import { UserRole } from '../users/user.entity';

describe('ResultsController optional filters', () => {
  const listMarks = jest.fn().mockResolvedValue([]);
  const listSubjects = jest.fn().mockResolvedValue([]);
  const controller = new ResultsController({ listMarks, listSubjects } as unknown as ResultsService);
  const req = { user: { id: 1, role: UserRole.ADMIN } };

  beforeEach(() => jest.clearAllMocks());

  it('accepts a missing student filter while listing semester marks', async () => {
    await controller.listMarks(req, '1');
    expect(listMarks).toHaveBeenCalledWith(req.user, 1, undefined);
  });

  it('accepts no filter while listing subjects', async () => {
    await controller.listSubjects();
    expect(listSubjects).toHaveBeenCalledWith(undefined, undefined);
  });

  it('rejects invalid filter values', () => {
    expect(() => controller.listMarks(req, '1', 'abc')).toThrow(BadRequestException);
    expect(() => controller.listSubjects('0')).toThrow(BadRequestException);
  });
});
