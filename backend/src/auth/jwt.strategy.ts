import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { DataSource } from 'typeorm';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_SECRET'),
    });
  }

  async validate(payload: { sub: number; email: string; role: string }) {
    if (!payload?.sub) throw new UnauthorizedException();
    const [user] = await this.dataSource.query(
      'SELECT id, email, role, is_active AS "isActive" FROM users WHERE id = $1',
      [payload.sub],
    );
    if (!user) throw new UnauthorizedException('Account not found');
    if (!user.isActive) throw new UnauthorizedException('Account is disabled');
    const [deptRow] = await this.dataSource.query(
      'SELECT department_id AS "departmentId" FROM user_department_assignments WHERE user_id = $1 LIMIT 1',
      [user.id],
    );
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      departmentId: deptRow?.departmentId ?? null,
    };
  }
}
