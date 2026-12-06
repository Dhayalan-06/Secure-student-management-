import { BadRequestException, Body, Controller, Get, Header, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req, Res, StreamableFile, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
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
import { ResultSheetPdfDto } from './dto/result-sheet-pdf.dto';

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
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  updateImported(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateImportedMarkDto, @Req() req: any) {
    return this.results.updateImported(id, dto, req.user);
  }

  @Post('lookup')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles(UserRole.STUDENT, UserRole.ADMIN, UserRole.STAFF, UserRole.DEPARTMENT_HEAD)
  lookup(@Req() req: any, @Body() dto: RegistrationNumberDto) {
    return this.results.lookup(req.user, dto.registrationNumber);
  }

  @Post('sheets')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles(UserRole.STUDENT, UserRole.ADMIN, UserRole.STAFF, UserRole.DEPARTMENT_HEAD)
  sheets(@Req() req: any, @Body() dto: RegistrationNumberDto) {
    return this.results.sheets(req.user, dto.registrationNumber);
  }

  @Post('sheets/pdf')
  @HttpCode(200)
  @Roles(UserRole.STUDENT, UserRole.ADMIN, UserRole.STAFF, UserRole.DEPARTMENT_HEAD)
  async sheetPdf(
    @Req() req: any,
    @Body() dto: ResultSheetPdfDto,
    @Query('mode') mode: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { student, label, buffer } = await this.results.sheetPdf(req.user, dto.registrationNumber, dto.kind, dto.semester);
    const safeName = student.name.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_') || 'Student';
    res.set({
      'Content-Type': 'application/pdf',
      'Cache-Control': 'no-store',
      'Content-Disposition': `${mode === 'download' ? 'attachment' : 'inline'}; filename="${safeName}_${label}_XYZ_University.pdf"`,
    });
    return new StreamableFile(buffer);
  }

  @Get('subjects')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY, UserRole.STUDENT)
  listSubjects(@Query('semester') semester?: string, @Query('departmentId') departmentId?: string) {
    return this.results.listSubjects(this.optionalPositiveInt(semester), this.optionalPositiveInt(departmentId));
  }

  @Patch('subjects/:id/credits')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  updateSubjectCredits(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('credits') credits: unknown) {
    return this.results.updateSubjectCredits(req.user, id, Number(credits));
  }

  @Get('imported-internal')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  importedInternal(@Query('studentId', ParseIntPipe) studentId: number, @Query('semester', ParseIntPipe) semester: number, @Req() req: any) {
    return this.results.importedInternal(studentId, semester, req.user);
  }

  @Post('subjects')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  createSubject(@Body() dto: CreateSubjectDto, @Req() req: any) {
    return this.results.createSubject(dto, req.user);
  }

  @Get('departments')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  departments(@Req() req: any) { return this.results.departments(req.user); }

  @Post('courses')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  configureCourse(@Body() dto: ConfigureCourseDto, @Req() req: any) { return this.results.configureCourse(dto, req.user); }

  @Post('department-subjects')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  addDepartmentSubject(@Body() dto: AddDepartmentSubjectDto, @Req() req: any) { return this.results.addDepartmentSubject(dto, req.user); }

  @Get('marks')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  listMarks(
    @Req() req: any,
    @Query('semester') semester?: string,
    @Query('studentId') studentId?: string,
  ) {
    return this.results.listMarks(req.user, this.optionalPositiveInt(semester), this.optionalPositiveInt(studentId));
  }

  @Get('statuses')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  statuses(@Req() req: any, @Query('semester') semester?: string, @Query('studentIds') studentIds?: string) {
    const ids = studentIds?.split(',').map(value => this.optionalPositiveInt(value));
    if (ids && ids.length > 100) throw new BadRequestException('Select at most 100 students');
    return this.results.statuses(req.user, this.optionalPositiveInt(semester), ids);
  }

  @Get('subject-marks/:subjectId')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY)
  subjectMarksheet(@Req() req: any, @Param('subjectId', ParseIntPipe) subjectId: number) {
    return this.results.subjectMarksheet(req.user, subjectId);
  }

  @Get('grade-scale')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY, UserRole.STUDENT)
  gradeScale() {
    return this.results.gradeScale();
  }

  @Post('recompute-cgpa')
  @Roles(UserRole.ADMIN)
  recomputeAllCgpa() {
    return this.results.recomputeAllCgpa();
  }

  @Post('marks')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY)
  saveMark(@Req() req: any, @Body() dto: SaveMarkDto) {
    return this.results.saveMark(req.user, dto);
  }

  @Post('publish')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  publish(@Req() req: any, @Body() dto: PublishResultDto) {
    return this.results.publish(dto.studentId, dto.semester, req.user);
  }
}
