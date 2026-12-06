import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, Matches, Max, Min, ValidateNested } from 'class-validator';

export class AttendanceRecordDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  studentId: number;

  @IsIn(['present', 'absent'])
  status: 'present' | 'absent';
}

export class MarkAttendanceDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  subjectId: number;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'attendanceDate must be YYYY-MM-DD' })
  attendanceDate: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(8)
  periodNo: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => AttendanceRecordDto)
  records: AttendanceRecordDto[];
}
