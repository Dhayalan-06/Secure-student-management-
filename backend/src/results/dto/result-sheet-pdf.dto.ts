import { Type } from 'class-transformer';
import { IsIn, IsInt, Max, Min, ValidateIf } from 'class-validator';
import { RegistrationNumberDto } from '../../students/dto/registration-number.dto';

export class ResultSheetPdfDto extends RegistrationNumberDto {
  @IsIn(['semester', 'cmm'], { message: 'kind must be "semester" or "cmm"' })
  kind: 'semester' | 'cmm';

  // Required for a semester marksheet; ignored for the consolidated memo.
  @ValidateIf((dto: ResultSheetPdfDto) => dto.kind === 'semester')
  @Type(() => Number)
  @IsInt() @Min(1) @Max(8)
  semester?: number;
}
