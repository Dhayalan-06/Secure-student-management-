import { IsBoolean, IsNumber, IsOptional, Max, Min } from 'class-validator';

export class UpdateAcademicSettingsDto {
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100)
  minimumAttendance?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  condonationMinimum?: number;

  @IsOptional()
  @IsBoolean()
  enforceAttendance?: boolean;

  @IsOptional()
  @IsBoolean()
  enforceFees?: boolean;

  @IsOptional()
  @IsBoolean()
  enforceResults?: boolean;
}
