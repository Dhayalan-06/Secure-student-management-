import {
  ForbiddenException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Student } from './student.entity';
import { User } from '../users/user.entity';
import { CreateStudentDto } from './dto/create-student.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import { UserRole } from '../users/user.entity';
import { Department } from '../departments/department.entity';
import { FeeTransaction } from '../fees/fee-transaction.entity';
import { assertDeptAccess } from '../common/utils/dept-scope';

@Injectable()
export class StudentsService {
  constructor(
    @InjectRepository(Student)
    private readonly repo: Repository<Student>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
  ) {}

  async list(user: any, query: any) {
    if (user.role === UserRole.STUDENT) {
      const profile = await this.repo
        .createQueryBuilder('student')
        .where('LOWER(student.email) = LOWER(:email)', { email: user.email })
        .andWhere('student.user_id IS NULL')
        .getOne();
      if (profile) {
        profile.user = await this.users.findOneBy({ id: user.id });
        await this.repo.save(profile);
      }
    }
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 8));
    const qb = this.repo
      .createQueryBuilder('student')
      .leftJoinAndSelect('student.user', 'user')
      .leftJoinAndSelect('student.department', 'department');

    if (user.role === UserRole.STUDENT) {
      qb.andWhere('user.id = :userId', { userId: user.id });
    } else if (
      user.role === UserRole.DEPARTMENT_HEAD ||
      user.role === UserRole.STAFF ||
      user.role === UserRole.FACULTY
    ) {
      if (!user.departmentId) throw new ForbiddenException('No department assignment found for this account');
      qb.andWhere('department.id = :deptId', { deptId: user.departmentId });
    }

    if (query.search) {
      qb.andWhere(
        `(LOWER(student.name) LIKE LOWER(:search)
          OR LOWER(student.email) LIKE LOWER(:search)
          OR LOWER(student.registrationNumber) LIKE LOWER(:search)
          OR LOWER(department.name) LIKE LOWER(:search))`,
        { search: `%${String(query.search).trim()}%` },
      );
    }
    if (query.cgpa_min !== undefined && query.cgpa_min !== '') {
      const min = Number(query.cgpa_min);
      if (Number.isFinite(min)) qb.andWhere('student.cgpa >= :min', { min });
    }
    qb.orderBy('student.id', 'ASC');
    const [rows, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return {
      data: rows.map((s) => this.publicStudent(s)),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getOne(id: number, user: any) {
    const student = await this.repo.findOne({
      where: { id },
      relations: { user: true, department: true },
    });
    if (!student) throw new NotFoundException('Student not found');
    if (user.role === UserRole.STUDENT && student.user?.id !== user.id) {
      throw new ForbiddenException('You can only view your own profile');
    }
    if (user.role === UserRole.DEPARTMENT_HEAD || user.role === UserRole.STAFF || user.role === UserRole.FACULTY) {
      assertDeptAccess(user, student.department?.id);
    }
    return this.publicStudent(student);
  }

  async create(dto: CreateStudentDto, user?: any) {
    return this.dataSource.transaction(async (manager) => {
      const students = manager.getRepository(Student);
      const users = manager.getRepository(User);
      const account = await users
        .createQueryBuilder('user')
        .leftJoinAndSelect('user.studentProfile', 'studentProfile')
        .where('LOWER(user.email) = LOWER(:email)', { email: dto.email })
        .getOne();
      const department = await this.findOrCreateDepartment(manager, dto.department);

      // Dept head can only create students in their own department
      if (user && (user.role === UserRole.DEPARTMENT_HEAD)) {
        assertDeptAccess(user, department.id);
      }

      const student = students.create({
        ...dto,
        department,
        ...(account && !account.studentProfile ? { user: account } : {}),
      });
      const savedStudent = await this.saveProfile(students, student);
      return this.publicStudent(savedStudent);
    });
  }

  async update(id: number, dto: UpdateStudentDto, user: any) {
    if (dto.registrationNumber !== undefined && user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only administrators can change registration numbers.');
    }
    return this.dataSource.transaction(async (manager) => {
      const students = manager.getRepository(Student);
      const student = await students.findOne({
        where: { id },
        relations: { user: true, department: true },
      });
      if (!student) throw new NotFoundException('Student not found');

      // Dept head/staff can only update students in their own department
      if (user.role === UserRole.DEPARTMENT_HEAD || user.role === UserRole.STAFF) {
        assertDeptAccess(user, student.department?.id);
      }

      if (user.role === UserRole.STAFF && 'email' in dto) {
        delete (dto as any).email;
      }
      const { department: departmentName, ...studentFields } = dto;
      if (departmentName) {
        const newDept = await this.findOrCreateDepartment(manager, departmentName);
        // Prevent dept head from moving a student to another department
        if (user.role === UserRole.DEPARTMENT_HEAD) {
          assertDeptAccess(user, newDept.id);
        }
        student.department = newDept;
      }
      Object.assign(student, studentFields);
      const updatedStudent = await this.saveProfile(students, student);
      return this.publicStudent(updatedStudent);
    });
  }

  async remove(id: number, user?: any) {
    const student = await this.repo.findOne({
      where: { id },
      relations: { department: true },
    });
    if (!student) throw new NotFoundException('Student not found');

    if (user && (user.role === UserRole.DEPARTMENT_HEAD)) {
      assertDeptAccess(user, student.department?.id);
    }

    const feeCount = await this.dataSource.getRepository(FeeTransaction).count({
      where: { student: { id } },
    });
    if (feeCount > 0) throw new ConflictException('Cannot delete a student with fee records');
    await this.repo.remove(student);
    return { message: 'Student deleted successfully' };
  }

  private publicStudent(s: Student) {
    return {
      id: s.id,
      name: s.name,
      email: s.email,
      registrationNumber: s.registrationNumber ?? null,
      department: s.department?.name,
      age: s.age,
      cgpa: s.cgpa,
      currentSemester: s.currentSemester,
    };
  }

  private async saveProfile(students: Repository<Student>, student: Student) {
    try {
      const saved = await students.save(student);
      if (!saved.registrationNumber) {
        const stored = await students.findOneByOrFail({ id: saved.id });
        saved.registrationNumber = stored.registrationNumber;
      }
      return saved;
    } catch (error) {
      if (
        error?.driverError?.code === '23505' &&
        error.driverError.constraint === 'uq_students_registration_number'
      ) {
        throw new ConflictException('This registration number is already assigned.');
      }
      throw error;
    }
  }

  private async findOrCreateDepartment(manager: EntityManager, rawName: string) {
    const name = rawName.trim().replace(/\s+/g, ' ');
    const departments = manager.getRepository(Department);
    const existing = await departments
      .createQueryBuilder('department')
      .where('LOWER(department.name) = LOWER(:name)', { name })
      .getOne();
    if (existing) return existing;
    return departments.save(departments.create({ name }));
  }
}
