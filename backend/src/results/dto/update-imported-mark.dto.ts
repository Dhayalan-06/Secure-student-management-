import { IsInt, Max, Min, ValidateIf } from 'class-validator';

export class UpdateImportedMarkDto {
  @IsInt() @Min(0) @Max(100) score: number;
  @ValidateIf((_object, value) => value !== null)
  @IsInt() @Min(0) @Max(100) internalMark: number | null;
}
