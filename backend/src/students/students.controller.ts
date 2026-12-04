import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { StudentsService } from './students.service';
import { CreateStudentDto } from './dto/create-student.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';

@Controller('students')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StudentsController {
  constructor(private service: StudentsService) {}

  @Get()
  list(@Req() req: any, @Query() query: any) { return this.service.list(req.user, query); }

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
