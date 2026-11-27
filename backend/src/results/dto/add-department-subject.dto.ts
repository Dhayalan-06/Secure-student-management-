import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class AddDepartmentSubjectDto {
  @Type(() => Number) @IsInt() @Min(1) departmentId: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(8) semester: number;
  @IsString() @IsNotEmpty() @MinLength(2) @MaxLength(120) name: string;
  @IsString() @IsNotEmpty() @MinLength(2) @MaxLength(12) @Matches(/^[A-Za-z0-9._-]+$/) code: string;
}
