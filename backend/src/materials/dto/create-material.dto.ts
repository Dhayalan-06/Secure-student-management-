import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Min } from 'class-validator';

export class CreateMaterialDto {
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  subjectId: number;

  @IsIn(['note', 'pyq', 'model'])
  materialType: 'note' | 'pyq' | 'model';

  @IsString()
  @Length(2, 200)
  title: string;

  @IsOptional()
  @IsString()
  @Length(1, 120)
  paperLabel?: string;
}
