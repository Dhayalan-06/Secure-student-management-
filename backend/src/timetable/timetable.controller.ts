import { BadRequestException, Body, Controller, Get, Header, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { SaveTimetableDto } from './dto/save-timetable.dto';
import { TimetableService } from './timetable.service';

@Controller('timetable')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TimetableController {
  constructor(private readonly timetable: TimetableService) {}

  private requiredInt(value: string | undefined, label: string) {
    if (!value || !/^[1-9]\d*$/.test(value)) throw new BadRequestException(`${label} must be a positive integer`);
    return Number(value);
  }

  @Get('departments')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  departments(@Req() req: any) {
    return this.timetable.departments(req.user);
  }

  @Get('mine')
  @Roles(UserRole.STUDENT)
  @Header('Cache-Control', 'no-store')
  mine(@Req() req: any, @Query('weekStart') weekStart?: string) {
    return this.timetable.mine(req.user, weekStart);
  }

  @Get()
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  @Header('Cache-Control', 'no-store')
  find(
    @Req() req: any,
    @Query('academicSession') academicSession: string,
    @Query('departmentId') departmentId: string,
    @Query('semester') semester: string,
    @Query('weekStart') weekStart?: string,
  ) {
    return this.timetable.find(req.user, academicSession, this.requiredInt(departmentId, 'departmentId'), this.requiredInt(semester, 'semester'), weekStart);
  }

  @Put('day')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  saveDay(@Req() req: any, @Body() body: { academicSession: string; departmentId: number; semester: number; date: string; slots: unknown }) {
    return this.timetable.saveClassDay(req.user, body);
  }

  @Put()
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  save(@Req() req: any, @Body() dto: SaveTimetableDto) {
    return this.timetable.save(req.user, dto);
  }

  @Post('shuffle')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  shuffle(@Req() req: any, @Body() body: { academicSession: string; departmentId: number; semester: number }) {
    return this.timetable.shuffle(req.user, body);
  }
}
