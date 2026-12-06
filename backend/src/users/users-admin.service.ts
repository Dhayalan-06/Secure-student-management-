import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { randomBytes, createHash } from 'crypto';
import { UserRole } from './user.entity';

/** Roles an administrator may create or manage here. Admin and student accounts are never managed through this API. */
const MANAGED_ROLES: string[] = [UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY];
const TOKEN_TTL_MS = 72 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 72; // bcrypt ignores everything after 72 bytes

type AccountBody = { email?: string; role?: string; departmentId?: number };
type UpdateBody = { isActive?: boolean; role?: string; departmentId?: number };

const hashToken = (raw: string) => createHash('sha256').update(raw).digest('hex');

/** Teaching roles a department head may appoint inside their own department. */
const HEAD_MANAGED_ROLES: string[] = [UserRole.STAFF, UserRole.FACULTY];

/** The signed-in user (req.user). A bare id is treated as the administrator, as before. */
type Actor = number | { id: number; role: string; departmentId?: number | null };

function actorOf(actor: Actor) {
  return typeof actor === 'number' ? { id: actor, role: UserRole.ADMIN as string, departmentId: null } : actor;
}

/** Department heads manage only staff/faculty of their own department (department taken from the database record). */
function headDepartment(actor: { role: string; departmentId?: number | null }): number | null {
  if (actor.role !== UserRole.DEPARTMENT_HEAD) return null;
  if (!actor.departmentId) throw new ForbiddenException('No department assignment found');
  return Number(actor.departmentId);
}

@Injectable()
export class UsersAdminService {
  constructor(private readonly dataSource: DataSource) {}

  async listStaff(actor: Actor = 0) {
    const scope = headDepartment(actorOf(actor));
    return this.dataSource.query(
      `SELECT u.id, u.email, u.role, u.is_active AS "isActive", u.created_at AS "createdAt",
              uda.department_id AS "departmentId", d.name AS "departmentName",
              EXISTS (SELECT 1 FROM password_reset_tokens t
                      WHERE t.user_id = u.id AND NOT t.used AND t.expires_at > NOW()) AS "setupPending"
       FROM users u
       LEFT JOIN user_department_assignments uda ON uda.user_id = u.id
       LEFT JOIN departments d ON d.id = uda.department_id
       WHERE u.role <> 'student'
         AND ($1::int IS NULL OR (u.role = ANY($2::text[]) AND uda.department_id = $1::int))
       ORDER BY u.role, u.email`,
      [scope, HEAD_MANAGED_ROLES],
    );
  }

  async createAccount(actorInput: Actor, body: AccountBody) {
    const actor = actorOf(actorInput);
    const actorId = actor.id;
    const scope = headDepartment(actor);
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!EMAIL_PATTERN.test(email)) throw new BadRequestException('A valid email is required');
    if (!body.role || !MANAGED_ROLES.includes(body.role)) {
      throw new BadRequestException('role must be department_head, staff or faculty');
    }
    if (scope !== null && !HEAD_MANAGED_ROLES.includes(body.role)) {
      throw new ForbiddenException('Department heads can only add staff or faculty');
    }
    // A head always appoints into their own department, whatever the browser sent.
    const departmentId = scope ?? this.requireDepartmentId(body.departmentId);

    // Nobody knows this password: the account becomes usable only through the one-time setup token.
    const placeholderHash = await bcrypt.hash(randomBytes(32).toString('hex'), 12);

    return this.dataSource.transaction(async (manager) => {
      await this.assertDepartmentExists(manager, departmentId);
      const [existing] = await manager.query('SELECT id FROM users WHERE LOWER(email) = $1', [email]);
      if (existing) throw new ConflictException('Email already registered');

      const [user] = await manager.query(
        `INSERT INTO users (email, password_hash, role, is_active) VALUES ($1, $2, $3, true)
         RETURNING id, email, role, is_active AS "isActive", created_at AS "createdAt"`,
        [email, placeholderHash, body.role],
      );
      await this.assign(manager, user.id, departmentId);
      const issued = await this.issueToken(manager, user.id, actorId, 'setup');
      await this.audit(manager, actorId, user.id, 'account_created', { role: body.role, departmentId });
      // The raw token is returned once so the administrator can hand it over securely; only its hash is stored.
      return { ...user, departmentId, setupToken: issued.token, resetToken: issued.token, tokenExpiresAt: issued.expiresAt };
    });
  }

  async updateAccount(id: number, actorInput: Actor, body: UpdateBody) {
    const actor = actorOf(actorInput);
    const actorId = actor.id;
    const scope = headDepartment(actor);
    if (id === actorId) {
      throw new ForbiddenException('You cannot change your own account here');
    }
    if (scope !== null && (body.role !== undefined || body.departmentId !== undefined)) {
      throw new ForbiddenException('Department heads can only activate or deactivate staff accounts');
    }
    if (body.isActive !== undefined && typeof body.isActive !== 'boolean') {
      throw new BadRequestException('isActive must be true or false');
    }
    if (body.role === UserRole.ADMIN) throw new ForbiddenException('Cannot escalate role to admin');
    if (body.role !== undefined && !MANAGED_ROLES.includes(body.role)) {
      throw new BadRequestException('role must be department_head, staff or faculty');
    }
    const departmentId = body.departmentId === undefined ? undefined : this.requireDepartmentId(body.departmentId);

    return this.dataSource.transaction(async (manager) => {
      const [user] = await manager.query(
        `SELECT u.id, u.role, u.is_active AS "isActive", uda.department_id AS "departmentId"
         FROM users u LEFT JOIN user_department_assignments uda ON uda.user_id = u.id
         WHERE u.id = $1 FOR UPDATE OF u`,
        [id],
      );
      if (!user) throw new NotFoundException('User not found');
      if (user.role === UserRole.ADMIN) throw new ForbiddenException('Cannot modify an admin account');
      if (user.role === UserRole.STUDENT) {
        throw new BadRequestException('Student accounts are managed from the student register');
      }
      if (scope !== null && (!HEAD_MANAGED_ROLES.includes(user.role) || Number(user.departmentId) !== scope)) {
        throw new ForbiddenException('You can only manage staff of your own department');
      }
      if (departmentId !== undefined) await this.assertDepartmentExists(manager, departmentId);

      const updates: string[] = [];
      const params: any[] = [];
      if (body.isActive !== undefined) {
        params.push(body.isActive);
        updates.push(`is_active = $${params.length}`);
      }
      if (body.role !== undefined) {
        params.push(body.role);
        updates.push(`role = $${params.length}`);
      }
      if (updates.length) {
        params.push(id);
        try {
          await manager.query(`UPDATE users SET ${updates.join(', ')} WHERE id = $${params.length}`, params);
        } catch (error: any) {
          if (error?.code === '23514') throw new BadRequestException('A user with a student profile cannot become a department head');
          throw error;
        }
      }
      if (departmentId !== undefined) await this.assign(manager, id, departmentId);

      if (body.isActive !== undefined && body.isActive !== user.isActive) {
        await this.audit(manager, actorId, id, body.isActive ? 'account_reactivated' : 'account_disabled', {});
      }
      if (body.role !== undefined && body.role !== user.role) {
        await this.audit(manager, actorId, id, 'role_changed', { from: user.role, to: body.role });
      }
      if (departmentId !== undefined && departmentId !== user.departmentId) {
        await this.audit(manager, actorId, id, 'department_changed', { from: user.departmentId, to: departmentId });
      }

      const [updated] = await manager.query(
        `SELECT u.id, u.email, u.role, u.is_active AS "isActive", uda.department_id AS "departmentId"
         FROM users u LEFT JOIN user_department_assignments uda ON uda.user_id = u.id
         WHERE u.id = $1`,
        [id],
      );
      if (MANAGED_ROLES.includes(updated.role) && updated.departmentId == null) {
        throw new BadRequestException('A department assignment is required for this role');
      }
      return updated;
    });
  }

  async issueResetToken(userId: number, actorInput: Actor) {
    const actor = actorOf(actorInput);
    const actorId = actor.id;
    const scope = headDepartment(actor);
    return this.dataSource.transaction(async (manager) => {
      const [user] = await manager.query(
        `SELECT u.id, u.role, uda.department_id AS "departmentId"
         FROM users u LEFT JOIN user_department_assignments uda ON uda.user_id = u.id WHERE u.id = $1`,
        [userId],
      );
      if (!user) throw new NotFoundException('User not found');
      if (user.role === UserRole.ADMIN) {
        throw new ForbiddenException('The administrator password is managed through the server configuration');
      }
      if (scope !== null && (!HEAD_MANAGED_ROLES.includes(user.role) || Number(user.departmentId) !== scope)) {
        throw new ForbiddenException('You can only manage staff of your own department');
      }
      const issued = await this.issueToken(manager, userId, actorId, 'reset');
      await this.audit(manager, actorId, userId, 'reset_token_issued', {});
      return { resetToken: issued.token, tokenExpiresAt: issued.expiresAt };
    });
  }

  async setPassword(token: string, newPassword: string) {
    if (typeof token !== 'string' || !token || typeof newPassword !== 'string') {
      throw new BadRequestException('token and newPassword are required');
    }
    if (newPassword.length < MIN_PASSWORD || newPassword.length > MAX_PASSWORD) {
      throw new BadRequestException(`newPassword must be ${MIN_PASSWORD}-${MAX_PASSWORD} characters`);
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);

    return this.dataSource.transaction(async (manager) => {
      // Atomic single-use: only one concurrent request can flip used=false -> true.
      // TypeORM returns [rows, affectedCount] for UPDATE ... RETURNING on PostgreSQL.
      const [consumed] = await manager.query(
        `UPDATE password_reset_tokens SET used = true, used_at = NOW()
         WHERE token_hash = $1 AND used = false AND expires_at > NOW()
         RETURNING user_id AS "userId"`,
        [hashToken(token)],
      );
      const row = consumed?.[0];
      if (!row) throw new BadRequestException('Invalid or expired reset token');

      const [user] = await manager.query('SELECT is_active AS "isActive" FROM users WHERE id = $1', [row.userId]);
      if (!user?.isActive) throw new ForbiddenException('Account is disabled');

      await manager.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, row.userId]);
      // A fresh password invalidates every other outstanding token for the account.
      await manager.query(
        `UPDATE password_reset_tokens SET used = true, used_at = NOW() WHERE user_id = $1 AND used = false`,
        [row.userId],
      );
      await this.audit(manager, row.userId, row.userId, 'password_set', {});
      return { message: 'Password updated successfully' };
    });
  }

  private requireDepartmentId(value: unknown): number {
    const id = Number(value);
    if (value === null || value === undefined || value === '' || !Number.isInteger(id) || id <= 0) {
      throw new BadRequestException('A valid departmentId is required');
    }
    return id;
  }

  private async assertDepartmentExists(manager: EntityManager, departmentId: number) {
    const [dept] = await manager.query('SELECT id FROM departments WHERE id = $1', [departmentId]);
    if (!dept) throw new BadRequestException('Department not found');
  }

  private assign(manager: EntityManager, userId: number, departmentId: number) {
    return manager.query(
      `INSERT INTO user_department_assignments (user_id, department_id) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET department_id = EXCLUDED.department_id`,
      [userId, departmentId],
    );
  }

  private audit(manager: EntityManager, actorId: number, targetId: number, action: string, details: object) {
    return manager.query(
      'INSERT INTO account_audit_log (actor_id, target_user_id, action, details) VALUES ($1, $2, $3, $4::jsonb)',
      [actorId, targetId, action, JSON.stringify(details)],
    );
  }

  /** Issues a new token and retires earlier unused ones, so only the newest link works. */
  private async issueToken(manager: EntityManager, userId: number, actorId: number, purpose: 'setup' | 'reset') {
    await manager.query(
      'UPDATE password_reset_tokens SET used = true, used_at = NOW() WHERE user_id = $1 AND used = false',
      [userId],
    );
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
    await manager.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, purpose, created_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, hashToken(token), expiresAt, purpose, actorId],
    );
    return { token, expiresAt };
  }
}
