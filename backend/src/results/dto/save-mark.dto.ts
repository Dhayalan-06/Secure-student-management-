import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Min } from 'class-validator';

export class SaveMarkDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  studentId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  subjectId: number;

  /** Upper limit is the subject's max_internal (40 by default), checked in ResultsService. */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  internalMark: number;

  /** Upper limit is the subject's max_semester (100 by default), checked in ResultsService. */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  semesterMark: number;

  /** Absent for the end-semester exam: graded UA (re-appearance), kept out of the GPA. */
  @IsOptional()
  @IsBoolean()
  isAbsent?: boolean;
}
