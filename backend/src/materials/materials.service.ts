import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { removeStoredFile, saveUpload } from '../common/storage/file-storage';
import { UserRole } from '../users/user.entity';
import { assertDeptAccess, departmentListQuery } from '../common/utils/dept-scope';
import { CreateMaterialDto } from './dto/create-material.dto';
import { UpdateMaterialDto } from './dto/update-material.dto';

const MATERIAL_TYPES = ['note', 'pyq', 'model'];

@Injectable()
export class MaterialsService {
  constructor(private readonly dataSource: DataSource) {}

  departments(user?: any) {
    return this.dataSource.query(...departmentListQuery(user));
  }

  private async studentProfile(userId: number) {
    const [student] = await this.dataSource.query(
      `SELECT id, department_id AS "departmentId", current_semester AS "currentSemester",
              registration_number AS "registrationNumber"
       FROM students WHERE user_id = $1`,
      [userId],
    );
    return student ?? null;
  }

  async subjectsFor(user: any, departmentId?: number, semester?: number) {
    if (semester !== undefined && (semester < 1 || semester > 8)) {
      throw new BadRequestException('Semester must be between 1 and 8');
    }
    let effectiveDepartmentId = departmentId;

    if (user.role === UserRole.STUDENT) {
      const student = await this.studentProfile(user.id);
      if (!student) throw new NotFoundException('No linked student profile was found for this account');
      effectiveDepartmentId = student.departmentId;
      if (semester !== undefined && semester > student.currentSemester) {
        throw new ForbiddenException('That semester is not available to you yet');
      }
    } else if (user.role === UserRole.DEPARTMENT_HEAD || user.role === UserRole.FACULTY || user.role === UserRole.STAFF) {
      // scope to their own department; ignore browser-supplied departmentId for security
      if (!user.departmentId) throw new ForbiddenException('No department assignment found');
      effectiveDepartmentId = user.departmentId;
    } else if (!departmentId) {
      throw new BadRequestException('departmentId is required');
    }

    const params: any[] = [effectiveDepartmentId];
    let semesterFilter = '';
    if (semester !== undefined) {
      params.push(semester);
      semesterFilter = `AND semester = $${params.length}`;
    }
    return this.dataSource.query(
      `SELECT id, semester, name, code, department_id AS "departmentId"
       FROM subjects
       WHERE (department_id = $1 OR department_id IS NULL) ${semesterFilter}
       ORDER BY semester, name`,
      params,
    );
  }

  private async subjectWithAccessCheck(user: any, subjectId: number) {
    const [subject] = await this.dataSource.query(
      `SELECT id, semester, name, code, department_id AS "departmentId" FROM subjects WHERE id = $1`,
      [subjectId],
    );
    if (!subject) throw new NotFoundException('Subject not found');
    if (user.role === UserRole.STUDENT) {
      const student = await this.studentProfile(user.id);
      if (!student) throw new NotFoundException('No linked student profile was found for this account');
      if (subject.departmentId != null && Number(subject.departmentId) !== Number(student.departmentId)) {
        throw new ForbiddenException('This subject does not belong to your department');
      }
      if (Number(subject.semester) > Number(student.currentSemester)) {
        throw new ForbiddenException('That semester is not available to you yet');
      }
    } else if (user.role === UserRole.DEPARTMENT_HEAD || user.role === UserRole.FACULTY || user.role === UserRole.STAFF) {
      if (subject.departmentId != null) {
        assertDeptAccess(user, subject.departmentId);
      }
    }
    return subject;
  }

  async list(user: any, subjectId: number, materialType?: string) {
    if (!subjectId) throw new BadRequestException('subjectId is required');
    if (materialType && !MATERIAL_TYPES.includes(materialType)) {
      throw new BadRequestException('Invalid material type');
    }
    await this.subjectWithAccessCheck(user, subjectId);
    const params: any[] = [subjectId];
    let typeFilter = '';
    if (materialType) {
      params.push(materialType);
      typeFilter = `AND material_type = $${params.length}`;
    }
    return this.dataSource.query(
      `SELECT id, subject_id AS "subjectId", material_type AS "materialType", title,
              paper_label AS "paperLabel", original_filename AS "originalFilename", created_at AS "createdAt"
       FROM course_materials
       WHERE subject_id = $1 ${typeFilter}
       ORDER BY material_type, created_at DESC`,
      params,
    );
  }

  async create(user: any, dto: CreateMaterialDto, file: Express.Multer.File) {
    const subject = await this.requireSubject(dto.subjectId);
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, subject.departmentId);
    }
    const filePath = await saveUpload('materials', file);
    const [row] = await this.dataSource.query(
      `INSERT INTO course_materials (subject_id, material_type, title, paper_label, file_path, original_filename, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, subject_id AS "subjectId", material_type AS "materialType", title,
         paper_label AS "paperLabel", original_filename AS "originalFilename", created_at AS "createdAt"`,
      [dto.subjectId, dto.materialType, dto.title.trim(), dto.paperLabel?.trim() || null, filePath, file.originalname, user.id],
    );
    return row;
  }

  private async requireSubject(subjectId: number) {
    const [subject] = await this.dataSource.query(
      'SELECT id, department_id AS "departmentId" FROM subjects WHERE id = $1',
      [subjectId],
    );
    if (!subject) throw new NotFoundException('Subject not found');
    return subject;
  }

  private async materialRow(id: number) {
    const [row] = await this.dataSource.query(
      `SELECT cm.id, cm.subject_id AS "subjectId", cm.material_type AS "materialType", cm.title,
              cm.paper_label AS "paperLabel", cm.file_path AS "filePath", cm.original_filename AS "originalFilename",
              sub.department_id AS "departmentId"
       FROM course_materials cm JOIN subjects sub ON sub.id = cm.subject_id
       WHERE cm.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException('Material not found');
    return row;
  }

  async update(user: any, id: number, dto: UpdateMaterialDto, file?: Express.Multer.File) {
    const existing = await this.materialRow(id);
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, existing.departmentId);
    }
    const title = dto.title?.trim() ?? existing.title;
    const paperLabel = dto.paperLabel !== undefined ? dto.paperLabel.trim() || null : existing.paperLabel;
    const filePath = file ? await saveUpload('materials', file) : existing.filePath;
    const originalFilename = file ? file.originalname : existing.originalFilename;
    const [row] = await this.dataSource.query(
      `UPDATE course_materials SET title = $2, paper_label = $3, file_path = $4, original_filename = $5, updated_at = NOW()
       WHERE id = $1
       RETURNING id, subject_id AS "subjectId", material_type AS "materialType", title,
         paper_label AS "paperLabel", original_filename AS "originalFilename", created_at AS "createdAt"`,
      [id, title, paperLabel, filePath, originalFilename],
    );
    if (file && existing.filePath && existing.filePath !== filePath) {
      await removeStoredFile(existing.filePath);
    }
    return row;
  }

  async remove(user: any, id: number) {
    const existing = await this.materialRow(id);
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, existing.departmentId);
    }
    await this.dataSource.query('DELETE FROM course_materials WHERE id = $1', [id]);
    await removeStoredFile(existing.filePath);
    return { message: 'Material deleted' };
  }

  async getFileFor(user: any, id: number) {
    const [row] = await this.dataSource.query(
      `SELECT cm.id, cm.file_path AS "filePath", cm.original_filename AS "originalFilename",
              sub.department_id AS "departmentId", sub.semester
       FROM course_materials cm JOIN subjects sub ON sub.id = cm.subject_id
       WHERE cm.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException('Material not found');
    if (user.role === UserRole.STUDENT) {
      const student = await this.studentProfile(user.id);
      if (!student) throw new NotFoundException('No linked student profile was found for this account');
      if (row.departmentId != null && Number(row.departmentId) !== Number(student.departmentId)) {
        throw new ForbiddenException('This material does not belong to your department');
      }
      if (Number(row.semester) > Number(student.currentSemester)) {
        throw new ForbiddenException('That semester is not available to you yet');
      }
    } else if (user.role === UserRole.DEPARTMENT_HEAD || user.role === UserRole.FACULTY || user.role === UserRole.STAFF) {
      if (row.departmentId != null) {
        assertDeptAccess(user, row.departmentId);
      }
    }
    return row;
  }
}
