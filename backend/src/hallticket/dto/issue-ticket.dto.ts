import { IsInt, Min } from 'class-validator';

export class IssueTicketDto {
  @IsInt()
  @Min(1)
  sessionId: number;

  @IsInt()
  @Min(1)
  studentId: number;
}
