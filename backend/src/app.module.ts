import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { StudentsModule } from './students/students.module';
import { User } from './users/user.entity';
import { Student } from './students/student.entity';
import { Department } from './departments/department.entity';
import { FeeTransaction } from './fees/fee-transaction.entity';
import { FeesModule } from './fees/fees.module';
import { ResultsModule } from './results/results.module';
import { MaterialsModule } from './materials/materials.module';
import { HallticketModule } from './hallticket/hallticket.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { TimetableModule } from './timetable/timetable.module';

@Module({
  imports: [
    ConfigModule.forRoot({ 
      isGlobal: true,
      envFilePath:'.env',
      
     }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get('DB_HOST', 'localhost'),
        port: Number(config.get('DB_PORT', 5432)),
        username: config.get('DB_USERNAME', 'postgres'),
        password: config.get('DB_PASSWORD'),
        database: config.get('DB_DATABASE', 'postgres'),
        // Supabase's pooler presents a certificate signed by Supabase's own CA,
        // which Node does not trust by default. The connection is still encrypted.
        ssl: config.get('DB_SSL') === 'true' ? { rejectUnauthorized: false } : false,
        entities: [User, Student, Department, FeeTransaction],
        synchronize: false,
      }),
    }),
    UsersModule,
    AuthModule,
    StudentsModule,
    FeesModule,
    ResultsModule,
    MaterialsModule,
    HallticketModule,
    DashboardModule,
    TimetableModule,
  ],
})
export class AppModule {}
