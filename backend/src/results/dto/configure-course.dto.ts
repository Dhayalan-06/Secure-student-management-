import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class ConfigureCourseDto {
  @Type(() => Number) @IsInt() @Min(1) departmentId: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(8) semester: number;
}
