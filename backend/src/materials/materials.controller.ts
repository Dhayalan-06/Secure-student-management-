import {
  BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post,
  Query, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { pdfOnlyFilter, readStoredFile, uploadStorage } from '../common/storage/file-storage';
import { MaterialsService } from './materials.service';
import { CreateMaterialDto } from './dto/create-material.dto';
import { UpdateMaterialDto } from './dto/update-material.dto';

const MAX_FILE_SIZE = 25 * 1024 * 1024;

@Controller('materials')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MaterialsController {
  constructor(private readonly materials: MaterialsService) {}

  private optionalInt(value?: string) {
    if (value === undefined || value === '') return undefined;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1) throw new BadRequestException('Expected a positive integer');
    return n;
  }

  @Get('departments')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF)
  departments(@Req() req: any) {
    return this.materials.departments(req.user);
  }

  @Get('subjects')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY, UserRole.STUDENT)
  subjects(@Req() req: any, @Query('departmentId') departmentId?: string, @Query('semester') semester?: string) {
    return this.materials.subjectsFor(req.user, this.optionalInt(departmentId), this.optionalInt(semester));
  }

  @Get()
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY, UserRole.STUDENT)
  list(@Req() req: any, @Query('subjectId') subjectId: string, @Query('materialType') materialType?: string) {
    return this.materials.list(req.user, this.optionalInt(subjectId), materialType);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  @UseInterceptors(FileInterceptor('file', {
    storage: uploadStorage,
    limits: { fileSize: MAX_FILE_SIZE },
    fileFilter: pdfOnlyFilter,
  }))
  create(@Req() req: any, @Body() dto: CreateMaterialDto, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('A PDF file is required');
    return this.materials.create(req.user, dto, file);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  @UseInterceptors(FileInterceptor('file', {
    storage: uploadStorage,
    limits: { fileSize: MAX_FILE_SIZE },
    fileFilter: pdfOnlyFilter,
  }))
  update(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateMaterialDto, @UploadedFile() file?: Express.Multer.File) {
    return this.materials.update(req.user, id, dto, file);
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  remove(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.materials.remove(req.user, id);
  }

  @Get(':id/file')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.FACULTY, UserRole.STUDENT)
  async file(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Query('mode') mode: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const material = await this.materials.getFileFor(req.user, id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${mode === 'download' ? 'attachment' : 'inline'}; filename="${encodeURIComponent(material.originalFilename)}"`,
    });
    return new StreamableFile(await readStoredFile(material.filePath));
  }
}
