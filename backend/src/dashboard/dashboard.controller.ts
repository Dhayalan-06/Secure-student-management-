import { BadRequestException, Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { DashboardService } from './dashboard.service';

/** Read-only summaries for the Overview and My profile dashboards. */
@Controller('dashboard')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  @Roles(UserRole.ADMIN, UserRole.STAFF, UserRole.DEPARTMENT_HEAD)
  summary(@Req() req: any, @Query('departmentId') departmentId?: string) {
    // Untrusted: the service only lets it narrow an admin view and rejects other departments with 403.
    let requested: number | null = null;
    if (departmentId !== undefined && departmentId !== '') {
      requested = Number(departmentId);
      if (!Number.isInteger(requested) || requested <= 0) throw new BadRequestException('departmentId must be a positive integer');
    }
    return this.dashboard.summary(req.user, requested);
  }

  @Get('me')
  @Roles(UserRole.STUDENT)
  me(@Req() req: any) {
    return this.dashboard.me(req.user);
  }
}
