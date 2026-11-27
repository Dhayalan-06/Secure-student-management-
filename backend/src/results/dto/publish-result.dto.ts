import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class PublishResultDto {
  @Type(() => Number)
  @IsInt() @Min(1)
  studentId: number;

  @Type(() => Number)
  @IsInt() @Min(1) @Max(8)
  semester: number;
}
