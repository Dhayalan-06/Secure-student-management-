import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { createHash } from 'crypto';
import { DataSource } from 'typeorm';
import { UsersAdminService } from './users-admin.service';

type Handler = (sql: string, params: any[]) => any[] | undefined;

function build(handler: Handler) {
  const calls: { sql: string; params: any[] }[] = [];
  const query = jest.fn(async (sql: string, params: any[] = []) => {
    calls.push({ sql, params });
    return handler(sql, params) ?? [];
  });
  const manager = { query };
  const dataSource = { query, transaction: async (fn: any) => fn(manager) } as unknown as DataSource;
  return { calls, service: new UsersAdminService(dataSource) };
}

const createHandler: Handler = (sql) => {
  if (/SELECT id FROM departments/.test(sql)) return [{ id: 1 }];
  if (/INSERT INTO users/.test(sql)) return [{ id: 50, email: 'head@civil.test', role: 'department_head', isActive: true }];
  return undefined;
};

describe('UsersAdminService.createAccount', () => {
  it('creates a head with a department assignment and stores only the token hash', async () => {
    const { calls, service } = build(createHandler);
    const account: any = await service.createAccount(1, { email: ' Head@Civil.test ', role: 'department_head', departmentId: 1 });

    expect(account.setupToken).toMatch(/^[0-9a-f]{64}$/);
    const insertToken = calls.find(({ sql }) => /INSERT INTO password_reset_tokens/.test(sql))!;
    expect(insertToken.params[1]).toBe(createHash('sha256').update(account.setupToken).digest('hex'));
    expect(JSON.stringify(calls.map((c) => c.params))).not.toContain(account.setupToken);
    expect(insertToken.params[2].getTime()).toBeGreaterThan(Date.now() + 60 * 60 * 1000);
    expect(calls.some(({ sql }) => /INSERT INTO user_department_assignments/.test(sql))).toBe(true);
    expect(calls.find(({ sql }) => /INSERT INTO users/.test(sql))!.params[0]).toBe('head@civil.test');
    // The stored password is a bcrypt hash of a random placeholder, never the token.
    expect(calls.find(({ sql }) => /INSERT INTO users/.test(sql))!.params[1]).toMatch(/^\$2[aby]\$12\$/);
  });

  it.each([
    [{ email: 'x@y.test', role: 'admin', departmentId: 1 }],
    [{ email: 'x@y.test', role: 'student', departmentId: 1 }],
    [{ email: 'not-an-email', role: 'department_head', departmentId: 1 }],
    [{ email: 'x@y.test', role: 'department_head' }],
    [{ email: 'x@y.test', role: 'department_head', departmentId: -3 }],
  ])('rejects invalid input %j', async (body) => {
    await expect(build(createHandler).service.createAccount(1, body as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an unknown department and a duplicate email', async () => {
    await expect(build(() => undefined).service.createAccount(1, { email: 'a@b.test', role: 'staff', departmentId: 9 }))
      .rejects.toBeInstanceOf(BadRequestException);
    const dup = build((sql) => (/SELECT id FROM departments/.test(sql) ? [{ id: 1 }] : /LOWER\(email\)/.test(sql) ? [{ id: 3 }] : undefined));
    await expect(dup.service.createAccount(1, { email: 'a@b.test', role: 'staff', departmentId: 1 })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('UsersAdminService.setPassword', () => {
  it('consumes the token atomically, sets a bcrypt hash and retires other tokens', async () => {
    const { calls, service } = build((sql) => {
      if (/UPDATE password_reset_tokens SET used = true, used_at = NOW\(\)\s+WHERE token_hash/.test(sql)) return [[{ userId: 50 }], 1] as any;
      if (/SELECT is_active/.test(sql)) return [{ isActive: true }];
      return undefined;
    });
    await service.setPassword('raw-token', 'CorrectHorse9');
    const consume = calls[0];
    expect(consume.sql).toMatch(/used = false AND expires_at > NOW\(\)/);
    expect(consume.params).toEqual([createHash('sha256').update('raw-token').digest('hex')]);
    const setHash = calls.find(({ sql }) => /UPDATE users SET password_hash/.test(sql))!;
    expect(setHash.params[0]).toMatch(/^\$2[aby]\$12\$/);
    expect(JSON.stringify(calls.map((c) => c.params))).not.toContain('CorrectHorse9');
  });

  it('rejects used, expired or unknown tokens', async () => {
    await expect(build(() => [[], 0] as any).service.setPassword('stale', 'CorrectHorse9')).rejects.toThrow('Invalid or expired reset token');
  });

  it('rejects a disabled account and does not change the password', async () => {
    const { calls, service } = build((sql) => {
      if (/UPDATE password_reset_tokens/.test(sql)) return [[{ userId: 50 }], 1] as any;
      if (/SELECT is_active/.test(sql)) return [{ isActive: false }];
      return undefined;
    });
    await expect(service.setPassword('t', 'CorrectHorse9')).rejects.toBeInstanceOf(ForbiddenException);
    expect(calls.some(({ sql }) => /UPDATE users SET password_hash/.test(sql))).toBe(false);
  });

  it('enforces password length limits', async () => {
    const { service } = build(() => []);
    await expect(service.setPassword('t', 'short')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setPassword('t', 'x'.repeat(73))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setPassword('', 'CorrectHorse9')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('UsersAdminService.updateAccount', () => {
  const row = (role: string) => (sql: string) => (/FOR UPDATE/.test(sql) ? [{ id: 60, role, isActive: true, departmentId: 1 }] : undefined);

  it('never lets an account change its own role, status or department', async () => {
    await expect(build(() => []).service.updateAccount(5, 5, { departmentId: 2 })).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('blocks promotion to admin and edits to admin or student accounts', async () => {
    await expect(build(row('staff')).service.updateAccount(60, 1, { role: 'admin' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(build(row('admin')).service.updateAccount(60, 1, { isActive: false })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(build(row('student')).service.updateAccount(60, 1, { isActive: false })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('disables, reactivates and moves departments with an audit trail', async () => {
    const { calls, service } = build((sql) => {
      if (/FOR UPDATE/.test(sql)) return [{ id: 60, role: 'department_head', isActive: true, departmentId: 1 }];
      if (/SELECT id FROM departments/.test(sql)) return [{ id: 2 }];
      if (/SELECT u\.id, u\.email/.test(sql)) return [{ id: 60, role: 'department_head', isActive: false, departmentId: 2 }];
      return undefined;
    });
    await service.updateAccount(60, 1, { isActive: false, departmentId: 2 });
    const actions = calls.filter(({ sql }) => /INSERT INTO account_audit_log/.test(sql)).map(({ params }) => params[2]);
    expect(actions).toEqual(['account_disabled', 'department_changed']);
  });
});

describe('UsersAdminService.issueResetToken', () => {
  it('refuses to reset the administrator password and retires older tokens otherwise', async () => {
    await expect(build(() => [{ id: 1, role: 'admin' }]).service.issueResetToken(1, 2)).rejects.toBeInstanceOf(ForbiddenException);
    const { calls, service } = build((sql) => (/SELECT u.id, u.role, uda.department_id/.test(sql) ? [{ id: 60, role: 'staff', departmentId: 1 }] : undefined));
    const out = await service.issueResetToken(60, 1);
    expect(out.resetToken).toMatch(/^[0-9a-f]{64}$/);
    expect(calls.some(({ sql }) => /SET used = true, used_at = NOW\(\) WHERE user_id/.test(sql))).toBe(true);
  });
});

describe('Department heads manage staff of their own department only', () => {
  const head = { id: 7, role: 'department_head', departmentId: 3 };

  it('lists only staff and faculty of the head\'s department', async () => {
    const { calls, service } = build(() => []);
    await service.listStaff(head);
    expect(calls[0].params).toEqual([3, ['staff', 'faculty']]);
    await service.listStaff({ id: 1, role: 'admin' });
    expect(calls[1].params).toEqual([null, ['staff', 'faculty']]);
  });

  it('creates staff in the head\'s own department, ignoring the department the browser sent', async () => {
    const { calls, service } = build((sql) => {
      if (/SELECT id FROM departments/.test(sql)) return [{ id: 3 }];
      if (/INSERT INTO users/.test(sql)) return [{ id: 51, email: 'staff@it.test', role: 'staff', isActive: true }];
      return undefined;
    });
    const account: any = await service.createAccount(head, { email: 'staff@it.test', role: 'staff', departmentId: 5 });
    expect(account.departmentId).toBe(3);
    expect(calls.find(({ sql }) => /INSERT INTO user_department_assignments/.test(sql))!.params).toEqual([51, 3]);
  });

  it('refuses to let a head appoint another head', async () => {
    await expect(build(createHandler).service.createAccount(head, { email: 'x@y.test', role: 'department_head', departmentId: 3 }))
      .rejects.toThrow('Department heads can only add staff or faculty');
  });

  it('refuses changes to staff of another department, and role or department moves', async () => {
    const other = build((sql) => (/FOR UPDATE|uda.department_id AS/.test(sql) ? [{ id: 60, role: 'staff', isActive: true, departmentId: 4 }] : undefined));
    await expect(other.service.updateAccount(60, head, { isActive: false })).rejects.toThrow('own department');
    await expect(other.service.issueResetToken(60, head)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(build(() => []).service.updateAccount(60, head, { role: 'faculty' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(build(() => []).service.updateAccount(60, head, { departmentId: 4 })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets a head deactivate staff of their own department', async () => {
    const { service } = build((sql) => {
      if (/FOR UPDATE/.test(sql)) return [{ id: 60, role: 'staff', isActive: true, departmentId: 3 }];
      if (/SELECT u\.id, u\.email/.test(sql)) return [{ id: 60, role: 'staff', isActive: false, departmentId: 3 }];
      return undefined;
    });
    await expect(service.updateAccount(60, head, { isActive: false })).resolves.toMatchObject({ isActive: false });
  });
});
