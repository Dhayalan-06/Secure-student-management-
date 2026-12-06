import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { FacultyService } from './faculty.service';

@Controller('faculty')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FacultyController {
  constructor(private readonly faculty: FacultyService) {}

  // ── Assignments ──────────────────────────────────────────────────────────

  @Get('assignments')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY)
  listAssignments(@Req() req: any, @Query('departmentId') departmentId?: string) {
    const deptId = departmentId ? Number(departmentId) : undefined;
    return this.faculty.listAssignments(req.user, deptId);
  }

  @Post('assignments')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  createAssignment(@Req() req: any, @Body() body: { userId: number; subjectId: number; section?: string }) {
    return this.faculty.createAssignment(req.user, body);
  }

  @Delete('assignments/:id')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  removeAssignment(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.faculty.removeAssignment(req.user, id);
  }

  // ── Attendance ───────────────────────────────────────────────────────────

  @Get('attendance')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.FACULTY)
  listAttendance(@Req() req: any, @Query('date') date?: string) {
    return this.faculty.listAttendance(req.user, date);
  }

  @Post('attendance')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.FACULTY)
  markAttendance(@Req() req: any, @Body() body: { userId: number; date: string; status: string; notes?: string }) {
    return this.faculty.markAttendance(req.user, body);
  }

  // ── Substitution requests ────────────────────────────────────────────────

  @Get('substitutions')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.FACULTY)
  listSubstitutions(@Req() req: any) {
    return this.faculty.listSubstitutions(req.user);
  }

  @Post('substitutions')
  @Roles(UserRole.FACULTY)
  createSubstitution(@Req() req: any, @Body() body: { subjectId: number; classDate: string; reason?: string; substituteId?: number }) {
    return this.faculty.createSubstitution(req.user, body);
  }

  @Post('substitutions/:id/approve')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  approveSubstitution(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.faculty.approveSubstitution(req.user, id, 'approve');
  }

  @Post('substitutions/:id/reject')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  rejectSubstitution(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.faculty.approveSubstitution(req.user, id, 'reject');
  }
}
