import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, Max, Min } from 'class-validator';

export class PromoteSemesterDto {
  /** Admin only; ignored-for-scope and checked against the account for department heads. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  departmentId?: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(8)
  semester: number;

  /** Optional subset of the class; omit to promote everyone in the semester. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @Type(() => Number)
  @IsInt({ each: true })
  studentIds?: number[];
}
