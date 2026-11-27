import { BadRequestException, Body, Controller, Get, Header, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { UpdateImportedMarkDto } from './dto/update-imported-mark.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { CreateSubjectDto } from './dto/create-subject.dto';
import { SaveMarkDto } from './dto/save-mark.dto';
import { PublishResultDto } from './dto/publish-result.dto';
import { ConfigureCourseDto } from './dto/configure-course.dto';
import { AddDepartmentSubjectDto } from './dto/add-department-subject.dto';
import { ResultsService } from './results.service';
import { RegistrationNumberDto } from '../students/dto/registration-number.dto';

@Controller('results')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ResultsController {
  constructor(private readonly results: ResultsService) {}

  private optionalPositiveInt(value?: string): number | undefined {
    if (value === undefined) return undefined;
    if (!/^[1-9]\d*$/.test(value)) throw new BadRequestException('Expected a positive integer');
    const number = Number(value);
    if (!Number.isSafeInteger(number)) throw new BadRequestException('Expected a positive integer');
    return number;
  }

  @Patch('imported-marks/:id')
  @Roles(UserRole.ADMIN)
  updateImported(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateImportedMarkDto) {
    return this.results.updateImported(id, dto);
  }

  @Post('lookup')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles(UserRole.STUDENT, UserRole.ADMIN, UserRole.STAFF)
  lookup(@Req() req: any, @Body() dto: RegistrationNumberDto) {
    return this.results.lookup(req.user, dto.registrationNumber);
  }

  @Get('subjects')
  listSubjects(@Query('semester') semester?: string, @Query('departmentId') departmentId?: string) {
    return this.results.listSubjects(this.optionalPositiveInt(semester), this.optionalPositiveInt(departmentId));
  }

  @Get('imported-internal')
  @Roles(UserRole.ADMIN)
  importedInternal(@Query('studentId', ParseIntPipe) studentId: number, @Query('semester', ParseIntPipe) semester: number) {
    return this.results.importedInternal(studentId, semester);
  }

  @Post('subjects')
  @Roles(UserRole.ADMIN)
  createSubject(@Body() dto: CreateSubjectDto) {
    return this.results.createSubject(dto);
  }

  @Get('departments')
  @Roles(UserRole.ADMIN)
  departments() { return this.results.departments(); }

  @Post('courses')
  @Roles(UserRole.ADMIN)
  configureCourse(@Body() dto: ConfigureCourseDto) { return this.results.configureCourse(dto); }

  @Post('department-subjects')
  @Roles(UserRole.ADMIN)
  addDepartmentSubject(@Body() dto: AddDepartmentSubjectDto) { return this.results.addDepartmentSubject(dto); }

  @Get('marks')
  @Roles(UserRole.ADMIN)
  listMarks(
    @Req() req: any,
    @Query('semester') semester?: string,
    @Query('studentId') studentId?: string,
  ) {
    return this.results.listMarks(req.user, this.optionalPositiveInt(semester), this.optionalPositiveInt(studentId));
  }

  @Get('statuses')
  @Roles(UserRole.ADMIN)
  statuses(@Query('semester') semester?: string, @Query('studentIds') studentIds?: string) {
    const ids = studentIds?.split(',').map(value => this.optionalPositiveInt(value));
    if (ids && ids.length > 100) throw new BadRequestException('Select at most 100 students');
    return this.results.statuses(this.optionalPositiveInt(semester), ids);
  }

  @Post('marks')
  @Roles(UserRole.ADMIN)
  saveMark(@Req() req: any, @Body() dto: SaveMarkDto) {
    return this.results.saveMark(req.user, dto);
  }

  @Post('publish')
  @Roles(UserRole.ADMIN)
  publish(@Body() dto: PublishResultDto) {
    return this.results.publish(dto.studentId, dto.semester);
  }
}
