import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { StudentsService } from './students.service';
import { CreateStudentDto } from './dto/create-student.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { SemesterPromotionService } from './semester-promotion.service';
import { PromoteSemesterDto } from './dto/promote-semester.dto';

@Controller('students')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StudentsController {
  constructor(private service: StudentsService, private promotion: SemesterPromotionService) {}

  @Get()
  list(@Req() req: any, @Query() query: any) { return this.service.list(req.user, query); }

  // Declared before ':id' so "promotion" is not parsed as a student id.
  @Get('promotion')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  promotionPreview(@Req() req: any, @Query('departmentId') departmentId?: string, @Query('semester') semester?: string) {
    const department = departmentId ? Number(departmentId) : undefined;
    if (department !== undefined && (!Number.isInteger(department) || department < 1)) throw new BadRequestException('departmentId must be a positive integer');
    return this.promotion.preview(req.user, department, Number(semester));
  }

  @Post('promotion')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  promote(@Req() req: any, @Body() dto: PromoteSemesterDto) { return this.promotion.promote(req.user, dto); }

  @Get(':id')
  getOne(@Param('id', ParseIntPipe) id: number, @Req() req: any) { return this.service.getOne(id, req.user); }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  create(@Body() dto: CreateStudentDto, @Req() req: any) { return this.service.create(dto, req.user); }

  @Patch(':id')
  @Roles(UserRole.ADMIN, UserRole.STAFF, UserRole.DEPARTMENT_HEAD)
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateStudentDto, @Req() req: any) {
    return this.service.update(id, dto, req.user);
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: any) { return this.service.remove(id, req.user); }
}
