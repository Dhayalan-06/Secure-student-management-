import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { randomBytes, createHash } from 'crypto';
import { UserRole } from './user.entity';

const STAFF_ROLES: string[] = [UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY];

@Injectable()
export class UsersAdminService {
  constructor(private readonly dataSource: DataSource) {}

  async listStaff() {
    return this.dataSource.query(
      `SELECT u.id, u.email, u.role, u.is_active AS "isActive", u.created_at AS "createdAt",
              uda.department_id AS "departmentId", d.name AS "departmentName"
       FROM users u
       LEFT JOIN user_department_assignments uda ON uda.user_id = u.id
       LEFT JOIN departments d ON d.id = uda.department_id
       WHERE u.role <> 'student'
       ORDER BY u.role, u.email`,
    );
  }

  async createAccount(body: { email: string; role: string; departmentId?: number }) {
    if (!body.email || !STAFF_ROLES.includes(body.role)) {
      throw new BadRequestException('email and a valid non-student role are required');
    }
    const email = body.email.trim().toLowerCase();
    const [existing] = await this.dataSource.query(
      'SELECT id FROM users WHERE LOWER(email) = $1',
      [email],
    );
    if (existing) throw new ConflictException('Email already registered');

    const tempPassword = randomBytes(32).toString('hex');
    const passwordHash = await bcrypt.hash(tempPassword, 12);

    const [user] = await this.dataSource.query(
      `INSERT INTO users (email, password_hash, role, is_active) VALUES ($1, $2, $3, true)
       RETURNING id, email, role, is_active AS "isActive"`,
      [email, passwordHash, body.role],
    );

    if (body.departmentId && body.role !== UserRole.FACULTY) {
      await this.dataSource.query(
        `INSERT INTO user_department_assignments (user_id, department_id) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET department_id = EXCLUDED.department_id`,
        [user.id, body.departmentId],
      );
      user.departmentId = body.departmentId;
    }

    const resetToken = await this._issueToken(user.id);
    // resetToken returned to admin so they can share it securely out-of-band
    return { ...user, resetToken };
  }

  async updateAccount(
    id: number,
    adminId: number,
    body: { isActive?: boolean; role?: string; departmentId?: number },
  ) {
    const [user] = await this.dataSource.query('SELECT id, role FROM users WHERE id = $1', [id]);
    if (!user) throw new NotFoundException('User not found');
    if (user.role === UserRole.ADMIN && id !== adminId) {
      throw new ForbiddenException('Cannot modify another admin account');
    }
    if (body.role === UserRole.ADMIN) {
      throw new ForbiddenException('Cannot escalate role to admin');
    }
    if (body.role !== undefined && !Object.values(UserRole).includes(body.role as UserRole)) {
      throw new BadRequestException('Invalid role');
    }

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
      await this.dataSource.query(
        `UPDATE users SET ${updates.join(', ')} WHERE id = $${params.length}`,
        params,
      );
    }

    if (body.departmentId !== undefined) {
      await this.dataSource.query(
        `INSERT INTO user_department_assignments (user_id, department_id) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET department_id = EXCLUDED.department_id`,
        [id, body.departmentId],
      );
    }

    const [updated] = await this.dataSource.query(
      `SELECT u.id, u.email, u.role, u.is_active AS "isActive",
              uda.department_id AS "departmentId"
       FROM users u LEFT JOIN user_department_assignments uda ON uda.user_id = u.id
       WHERE u.id = $1`,
      [id],
    );
    return updated;
  }

  async issueResetToken(userId: number) {
    const [user] = await this.dataSource.query('SELECT id FROM users WHERE id = $1', [userId]);
    if (!user) throw new NotFoundException('User not found');
    return { resetToken: await this._issueToken(userId) };
  }

  async setPassword(token: string, newPassword: string) {
    if (!token || !newPassword || newPassword.length < 8) {
      throw new BadRequestException('token and newPassword (min 8 chars) are required');
    }
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const [row] = await this.dataSource.query(
      `SELECT id, user_id AS "userId" FROM password_reset_tokens
       WHERE token_hash = $1 AND used = false AND expires_at > NOW()`,
      [tokenHash],
    );
    if (!row) throw new BadRequestException('Invalid or expired reset token');
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.dataSource.query(
      'UPDATE users SET password_hash = $1 WHERE id = $2',
      [passwordHash, row.userId],
    );
    await this.dataSource.query(
      'UPDATE password_reset_tokens SET used = true WHERE id = $1',
      [row.id],
    );
    return { message: 'Password updated successfully' };
  }

  private async _issueToken(userId: number): Promise<string> {
    const raw = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    await this.dataSource.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
      [userId, tokenHash, expiresAt],
    );
    return raw;
  }
}
