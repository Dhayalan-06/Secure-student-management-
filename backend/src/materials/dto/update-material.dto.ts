import { IsOptional, IsString, Length } from 'class-validator';

export class UpdateMaterialDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(1, 120)
  paperLabel?: string;
}
