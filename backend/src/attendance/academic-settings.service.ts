import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { AcademicSettings, DEFAULT_SETTINGS } from './attendance-policy';
import { UpdateAcademicSettingsDto } from './dto/update-settings.dto';

const SELECT_SETTINGS = `SELECT minimum_attendance AS "minimumAttendance", condonation_minimum AS "condonationMinimum",
  enforce_attendance AS "enforceAttendance", enforce_fees AS "enforceFees", enforce_results AS "enforceResults",
  updated_at AS "updatedAt" FROM academic_settings WHERE singleton`;

function normalise(row: any): AcademicSettings & { updatedAt?: string } {
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    minimumAttendance: Number(row.minimumAttendance),
    condonationMinimum: Number(row.condonationMinimum),
    enforceAttendance: Boolean(row.enforceAttendance),
    enforceFees: Boolean(row.enforceFees),
    enforceResults: Boolean(row.enforceResults),
    updatedAt: row.updatedAt,
  };
}

/** Institution-wide rules: minimum attendance, condonation zone and the hall-ticket rule switches. */
@Injectable()
export class AcademicSettingsService {
  constructor(private readonly dataSource: DataSource) {}

  async get(): Promise<AcademicSettings> {
    const [row] = await this.dataSource.query(SELECT_SETTINGS).catch((error: any) => {
      if (error.code === '42P01') return [];
      throw error;
    });
    return normalise(row);
  }

  async update(user: any, dto: UpdateAcademicSettingsDto) {
    if (user?.role !== UserRole.ADMIN) throw new ForbiddenException('Only the administrator can change college rules');
    const current = await this.get();
    const next = { ...current, ...Object.fromEntries(Object.entries(dto).filter(([, value]) => value !== undefined)) };
    if (next.condonationMinimum > next.minimumAttendance) {
      throw new BadRequestException('The condonation minimum cannot be higher than the minimum attendance');
    }
    const [row] = await this.dataSource.query(
      `INSERT INTO academic_settings (singleton, minimum_attendance, condonation_minimum, enforce_attendance, enforce_fees, enforce_results, updated_by, updated_at)
       VALUES (TRUE, $1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (singleton) DO UPDATE SET
         minimum_attendance = EXCLUDED.minimum_attendance, condonation_minimum = EXCLUDED.condonation_minimum,
         enforce_attendance = EXCLUDED.enforce_attendance, enforce_fees = EXCLUDED.enforce_fees,
         enforce_results = EXCLUDED.enforce_results, updated_by = EXCLUDED.updated_by, updated_at = NOW()
       RETURNING minimum_attendance AS "minimumAttendance", condonation_minimum AS "condonationMinimum",
         enforce_attendance AS "enforceAttendance", enforce_fees AS "enforceFees", enforce_results AS "enforceResults",
         updated_at AS "updatedAt"`,
      [next.minimumAttendance, next.condonationMinimum, next.enforceAttendance, next.enforceFees, next.enforceResults, user.id],
    );
    return normalise(row);
  }
}
