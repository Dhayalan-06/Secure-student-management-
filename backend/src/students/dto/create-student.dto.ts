import { IsEmail, IsInt, IsNumber, IsString, Max, Min, MinLength, MaxLength, Matches, ValidateIf } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { RegistrationNumberDto } from './registration-number.dto';
export class CreateStudentDto extends PartialType(RegistrationNumberDto) {
  @IsString() @MinLength(2) name: string;
  @IsEmail() email: string;
  @IsString() @MinLength(2) @MaxLength(100) @Matches(/\S/) department: string;
  @IsInt() @Min(16) @Max(100) age: number;
  @ValidateIf((_student, value) => value !== undefined)
  @IsNumber() @Min(0) @Max(10) cgpa?: number;
  @ValidateIf((_student, value) => value !== undefined)
  @IsInt() @Min(1) @Max(8) currentSemester?: number;
}
