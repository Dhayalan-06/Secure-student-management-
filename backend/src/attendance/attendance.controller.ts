import {
  BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Req, Res,
  StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { extname } from 'path';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { readStoredFile, uploadStorage } from '../common/storage/file-storage';
import { AttendanceService } from './attendance.service';
import { AcademicSettingsService } from './academic-settings.service';
import { CondonationService } from './condonation.service';
import { MarkAttendanceDto } from './dto/mark-attendance.dto';
import { UpdateAcademicSettingsDto } from './dto/update-settings.dto';
import { CreateCondonationDto, ReviewCondonationDto } from './dto/condonation.dto';

const MARKERS = [UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY];
const CERTIFICATE_TYPES: Record<string, string> = {
  'application/pdf': 'application/pdf', 'image/jpeg': 'image/jpeg', 'image/png': 'image/png',
};

function certificateFilter(_req: any, file: Express.Multer.File, cb: (error: Error | null, accept: boolean) => void) {
  cb(null, Boolean(CERTIFICATE_TYPES[file.mimetype]));
}

function optionalInt(value: string | undefined, label: string, min = 1, max = Number.MAX_SAFE_INTEGER): number | undefined {
  if (value === undefined || value === '') return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw new BadRequestException(`${label} must be a whole number between ${min} and ${max}`);
  return number;
}

@Controller('attendance')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly settings: AcademicSettingsService,
    private readonly condonations: CondonationService,
  ) {}

  @Get('settings')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY, UserRole.STUDENT)
  getSettings() {
    return this.settings.get();
  }

  @Patch('settings')
  @Roles(UserRole.ADMIN)
  updateSettings(@Req() req: any, @Body() dto: UpdateAcademicSettingsDto) {
    return this.settings.update(req.user, dto);
  }

  @Get('subjects')
  @Roles(...MARKERS)
  subjects(@Req() req: any, @Query('departmentId') departmentId?: string, @Query('semester') semester?: string) {
    return this.attendance.markableSubjects(req.user, optionalInt(departmentId, 'departmentId'), optionalInt(semester, 'semester', 1, 8));
  }

  @Get('roster')
  @Roles(...MARKERS)
  roster(@Req() req: any, @Query('subjectId') subjectId: string, @Query('date') date: string, @Query('period') period: string) {
    const id = optionalInt(subjectId, 'subjectId');
    const periodNo = optionalInt(period, 'period', 1, 8);
    if (!id || !periodNo || !date) throw new BadRequestException('subjectId, date and period are required');
    return this.attendance.roster(req.user, id, date, periodNo);
  }

  @Post('mark')
  @Roles(...MARKERS)
  mark(@Req() req: any, @Body() dto: MarkAttendanceDto) {
    return this.attendance.mark(req.user, dto);
  }

  @Get('sessions')
  @Roles(...MARKERS)
  sessions(@Req() req: any, @Query('subjectId') subjectId: string) {
    const id = optionalInt(subjectId, 'subjectId');
    if (!id) throw new BadRequestException('subjectId is required');
    return this.attendance.sessions(req.user, id);
  }

  @Get('report')
  @Roles(...MARKERS)
  report(@Req() req: any, @Query('subjectId') subjectId?: string, @Query('departmentId') departmentId?: string, @Query('semester') semester?: string) {
    return this.attendance.report(req.user, {
      subjectId: optionalInt(subjectId, 'subjectId'),
      departmentId: optionalInt(departmentId, 'departmentId'),
      semester: optionalInt(semester, 'semester', 1, 8),
    });
  }

  @Get('me')
  @Roles(UserRole.STUDENT)
  mine(@Req() req: any, @Query('semester') semester?: string) {
    return this.attendance.mine(req.user, optionalInt(semester, 'semester', 1, 8));
  }

  @Get('condonations/mine')
  @Roles(UserRole.STUDENT)
  myCondonations(@Req() req: any) {
    return this.condonations.mine(req.user);
  }

  @Post('condonations')
  @Roles(UserRole.STUDENT)
  @UseInterceptors(FileInterceptor('file', { storage: uploadStorage, limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: certificateFilter }))
  submitCondonation(@Req() req: any, @Body() dto: CreateCondonationDto, @UploadedFile() file?: Express.Multer.File) {
    return this.condonations.submit(req.user, dto, file);
  }

  @Get('condonations')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  listCondonations(@Req() req: any, @Query('status') status?: string) {
    return this.condonations.list(req.user, status);
  }

  @Patch('condonations/:id')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  reviewCondonation(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: ReviewCondonationDto) {
    return this.condonations.review(req.user, id, dto);
  }

  @Get('condonations/:id/file')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STUDENT)
  async condonationFile(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response) {
    const row = await this.condonations.fileFor(req.user, id);
    const extension = extname(row.filePath).toLowerCase();
    const type = extension === '.png' ? 'image/png' : extension === '.jpg' || extension === '.jpeg' ? 'image/jpeg' : 'application/pdf';
    res.set({
      'Content-Type': type,
      'Content-Disposition': `inline; filename="medical-certificate-${id}${extension || '.pdf'}"`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(await readStoredFile(row.filePath));
  }
}
