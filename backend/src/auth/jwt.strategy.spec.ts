import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { JwtStrategy } from './jwt.strategy';

function strategy(rows: Record<string, any[]>) {
  const query = jest.fn(async (sql: string) => (/FROM users/.test(sql) ? rows.users : rows.uda) ?? []);
  return { query, strategy: new JwtStrategy({ get: () => 'secret' } as unknown as ConfigService, { query } as unknown as DataSource) };
}

describe('JwtStrategy revalidation', () => {
  it('rejects a token whose account was deleted or disabled', async () => {
    await expect(strategy({ users: [] }).strategy.validate({ sub: 1, email: 'a', role: 'admin' })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(strategy({ users: [{ id: 1, email: 'a', role: 'department_head', isActive: false }] }).strategy
      .validate({ sub: 1, email: 'a', role: 'department_head' })).rejects.toThrow('Account is disabled');
  });

  it('uses the role and department stored in the database, not the token claims', async () => {
    const { strategy: s } = strategy({
      users: [{ id: 9, email: 'h@x', role: 'staff', isActive: true }],
      uda: [{ departmentId: 4 }],
    });
    const user = await s.validate({ sub: 9, email: 'h@x', role: 'admin', ...{ departmentId: 99 } } as any);
    expect(user).toEqual({ id: 9, email: 'h@x', role: 'staff', departmentId: 4 });
  });
});
