import { BadRequestException, Body, Controller, Get, Header, Put, Query, Req, UseGuards } from '@nestjs/common';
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
  @Roles(UserRole.ADMIN)
  departments() {
    return this.timetable.departments();
  }

  @Get('mine')
  @Roles(UserRole.STUDENT)
  @Header('Cache-Control', 'no-store')
  mine(@Req() req: any) {
    return this.timetable.mine(req.user);
  }

  @Get()
  @Roles(UserRole.ADMIN)
  @Header('Cache-Control', 'no-store')
  find(
    @Query('academicSession') academicSession: string,
    @Query('departmentId') departmentId: string,
    @Query('semester') semester: string,
  ) {
    return this.timetable.find(academicSession, this.requiredInt(departmentId, 'departmentId'), this.requiredInt(semester, 'semester'));
  }

  @Put()
  @Roles(UserRole.ADMIN)
  save(@Req() req: any, @Body() dto: SaveTimetableDto) {
    return this.timetable.save(req.user, dto);
  }
}
