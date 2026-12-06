import {
  BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req, Res,
  StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { hallTicketImageFilter, readStoredFile, uploadStorage } from '../common/storage/file-storage';
import { HallticketService } from './hallticket.service';
import { CreateExamSessionDto } from './dto/create-exam-session.dto';
import { IssueTicketDto } from './dto/issue-ticket.dto';

const HEAD_AND_ADMIN = [UserRole.ADMIN, UserRole.DEPARTMENT_HEAD];

@Controller('hallticket')
@UseGuards(JwtAuthGuard, RolesGuard)
export class HallticketController {
  constructor(private readonly hallticket: HallticketService) {}

  private requiredInt(value: string | undefined, label: string) {
    const n = Number(value);
    if (!value || !Number.isInteger(n) || n < 1) throw new BadRequestException(`${label} must be a positive integer`);
    return n;
  }

  @Get('departments')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  departments(@Req() req: any) {
    return this.hallticket.departments(req.user);
  }

  @Get('students')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  students(@Req() req: any, @Query('departmentId') departmentId: string, @Query('semester') semester: string, @Query('search') search?: string) {
    return this.hallticket.studentsFor(
      req.user,
      this.requiredInt(departmentId, 'departmentId'),
      this.requiredInt(semester, 'semester'),
      search,
    );
  }

  @Get('sessions')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  listSessions(@Req() req: any) {
    return this.hallticket.listSessions(req.user);
  }

  @Post('sessions')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  createSession(@Req() req: any, @Body() dto: CreateExamSessionDto) {
    return this.hallticket.createSession(req.user, dto);
  }

  @Get('sessions/:id/subjects')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  listSessionSubjects(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.hallticket.listSessionSubjects(id, req.user);
  }

  @Get('template')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  templateStatus() {
    return this.hallticket.templateStatus();
  }

  @Post('template')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  @UseInterceptors(FileInterceptor('file', {
    storage: uploadStorage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: hallTicketImageFilter,
  }))
  uploadTemplate(@Req() req: any, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('A JPEG or PNG template image is required');
    return this.hallticket.uploadTemplate(req.user, file);
  }

  @Get('preview')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  async preview(
    @Req() req: any,
    @Query('sessionId') sessionId: string,
    @Query('studentId') studentId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const buffer = await this.hallticket.preview(
      req.user,
      this.requiredInt(sessionId, 'sessionId'),
      this.requiredInt(studentId, 'studentId'),
    );
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="preview.pdf"' });
    return new StreamableFile(buffer);
  }

  @Post('issue')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  issue(@Req() req: any, @Body() dto: IssueTicketDto) {
    return this.hallticket.issue(req.user, dto.sessionId, dto.studentId);
  }

  @Post('batch-issue')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  batchIssue(@Req() req: any, @Body() body: { departmentId: number; semester: number; studentIds: number[] }) {
    const departmentId = Number(body?.departmentId);
    const semester = Number(body?.semester);
    if (!Number.isInteger(departmentId) || departmentId < 1) throw new BadRequestException('departmentId must be a positive integer');
    if (!Number.isInteger(semester) || semester < 1 || semester > 8) throw new BadRequestException('semester must be between 1 and 8');
    const studentIds = (Array.isArray(body?.studentIds) ? body.studentIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    return this.hallticket.batchIssue(req.user, departmentId, semester, studentIds);
  }

  @Get('eligibility/:studentId')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  eligibility(@Req() req: any, @Param('studentId', ParseIntPipe) studentId: number) {
    return this.hallticket.eligibilityFor(req.user, studentId);
  }

  @Get('mine')
  @Roles(UserRole.STUDENT)
  mine(@Req() req: any) {
    return this.hallticket.myTicket(req.user);
  }

  @Get(':id/file')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STUDENT)
  async file(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Query('mode') mode: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ticket = await this.hallticket.getTicketFileFor(req.user, id);
    const safeName = (ticket.studentName ?? ticket.registrationNumber ?? 'Student')
      .replace(/[^\w\s\-]/g, '')
      .replace(/\s+/g, '_')
      .trim();
    const filename = `${safeName}_Hallticket_XYZ_University.pdf`;
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${mode === 'download' ? 'attachment' : 'inline'}; filename="${filename}"`,
    });
    return new StreamableFile(await readStoredFile(ticket.filePath));
  }
}
