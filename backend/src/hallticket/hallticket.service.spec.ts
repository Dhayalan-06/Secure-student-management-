import { ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { HallticketService } from './hallticket.service';

jest.mock('./hallticket-pdf', () => ({ renderHallTicketPdf: jest.fn() }));

describe('HallticketService file access', () => {
  const ticket = {
    id: 8,
    filePath: 'ticket.pdf',
    studentId: 12,
    studentUserId: 34,
    studentName: 'Student A',
    semester: 3,
  };
  const student = { id: 34, role: UserRole.STUDENT };

  function serviceWithResult(published: boolean) {
    const query = jest.fn()
      .mockResolvedValueOnce([ticket])
      .mockResolvedValueOnce(published ? [{ '?column?': 1 }] : []);
    return { service: new HallticketService({ query } as unknown as DataSource), query };
  }

  it('blocks an owned ticket until the previous semester result is published', async () => {
    const { service, query } = serviceWithResult(false);
    await expect(service.getTicketFileFor(student, ticket.id)).rejects.toThrow(ForbiddenException);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('published = TRUE'), [12, 2]);
  });

  it('allows the owner once the previous semester result is published', async () => {
    const { service } = serviceWithResult(true);
    await expect(service.getTicketFileFor(student, ticket.id)).resolves.toMatchObject(ticket);
  });

  it('does not let another student access the file', async () => {
    const { service, query } = serviceWithResult(true);
    await expect(service.getTicketFileFor({ id: 35, role: UserRole.STUDENT }, ticket.id))
      .rejects.toThrow(ForbiddenException);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
