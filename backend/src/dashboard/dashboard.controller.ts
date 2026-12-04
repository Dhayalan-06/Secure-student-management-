import { Controller, Get, Req, UseGuards } from '@nestjs/common';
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
  summary(@Req() req: any) {
    return this.dashboard.summary(req.user);
  }

  @Get('me')
  @Roles(UserRole.STUDENT)
  me(@Req() req: any) {
    return this.dashboard.me(req.user);
  }
}
