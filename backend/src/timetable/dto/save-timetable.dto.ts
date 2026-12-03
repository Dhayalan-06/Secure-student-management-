import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, Matches, Max, Min } from 'class-validator';

export class SaveTimetableDto {
  @Matches(/^\d{4}-\d{2}$/, { message: 'academicSession must look like 2026-27' })
  academicSession: string;

  @Type(() => Number) @IsInt() @Min(1)
  departmentId: number;

  @Type(() => Number) @IsInt() @Min(1) @Max(8)
  semester: number;

  // Six days × eight periods; each period is null or { subject, teacher, type }.
  // The nested shape is checked in TimetableService.normalizeDays with per-period messages.
  @IsArray() @ArrayMinSize(6) @ArrayMaxSize(6)
  days: unknown[];
}
