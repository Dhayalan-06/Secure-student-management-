import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { CreateFeeDto } from './dto/create-fee.dto';
import { UpdateFeeStatusDto } from './dto/update-fee-status.dto';
import { FeesService } from './fees.service';

@Controller('fees')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FeesController {
  constructor(private readonly fees: FeesService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.STUDENT)
  list(@Req() request: any, @Query() query: any) {
    return this.fees.list(request.user, query);
  }

  @Get('totals')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD, UserRole.STAFF, UserRole.STUDENT)
  totals(@Req() request: any) {
    return this.fees.totals(request.user);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  create(@Body() dto: CreateFeeDto, @Req() req: any) {
    return this.fees.create(dto, req.user);
  }

  @Patch(':id/status')
  @Roles(UserRole.ADMIN, UserRole.DEPARTMENT_HEAD)
  updateStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateFeeStatusDto,
    @Req() req: any,
  ) {
    return this.fees.updateStatus(id, dto.status, req.user);
  }
}
