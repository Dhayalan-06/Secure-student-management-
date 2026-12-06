import { Module } from '@nestjs/common';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { AcademicSettingsService } from './academic-settings.service';
import { CondonationService } from './condonation.service';

@Module({
  controllers: [AttendanceController],
  providers: [AttendanceService, AcademicSettingsService, CondonationService],
  exports: [AttendanceService, AcademicSettingsService],
})
export class AttendanceModule {}
