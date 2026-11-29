import { IsInt, IsString, Length, Max, Min } from 'class-validator';

export class CreateExamSessionDto {
  @IsString()
  @Length(2, 150)
  name: string;

  @IsInt()
  @Min(1)
  departmentId: number;

  @IsInt()
  @Min(1)
  @Max(8)
  semester: number;
}
