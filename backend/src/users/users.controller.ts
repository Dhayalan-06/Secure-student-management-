import {
  Body, Controller, Get, Param, ParseIntPipe,
  Patch, Post, Req, UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from './user.entity';
import { UsersAdminService } from './users-admin.service';

@Controller('users')
export class UsersController {
  constructor(private readonly admin: UsersAdminService) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  list(@Req() req: any) { return this.admin.listStaff(req.user); }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  create(@Req() req: any, @Body() body: { email: string; role: string; departmentId?: number }) {
    return this.admin.createAccount(req.user, body);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: any,
    @Body() body: { isActive?: boolean; role?: string; departmentId?: number },
  ) {
    return this.admin.updateAccount(id, req.user, body);
  }

  @Post(':id/reset-password')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  resetPassword(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.admin.issueResetToken(id, req.user);
  }

  /** Public: use a one-time reset token to set a new password */
  @Post('set-password')
  setPassword(@Body() body: { token: string; newPassword: string }) {
    return this.admin.setPassword(body.token, body.newPassword);
  }
}
