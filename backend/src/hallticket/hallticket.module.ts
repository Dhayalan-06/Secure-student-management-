import { Module } from '@nestjs/common';
import { HallticketController } from './hallticket.controller';
import { HallticketService } from './hallticket.service';
import { AttendanceModule } from '../attendance/attendance.module';

@Module({
  imports: [AttendanceModule],
  controllers: [HallticketController],
  providers: [HallticketService],
})
export class HallticketModule {}
