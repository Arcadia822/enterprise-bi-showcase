import type {
  OrgDirectoryDepartmentRecord,
  OrgDirectorySnapshot,
  OrgDirectoryUserRecord,
} from '@local-bi/contracts';

export interface OrgDirectoryStore {
  listDepartments(): readonly OrgDirectoryDepartmentRecord[];
  listUsers(): readonly OrgDirectoryUserRecord[];
  getDepartment(deptId: string): OrgDirectoryDepartmentRecord | null;
  getUser(userId: string): OrgDirectoryUserRecord | null;
  findUserByExternalIdentity?(provider: string, subjectId: string): OrgDirectoryUserRecord | null;
  resolveDepartmentSubtree(deptId: string): readonly string[];
  getSnapshot(): OrgDirectorySnapshot;
}

export class InMemoryOrgDirectoryStore implements OrgDirectoryStore {
  private readonly departments: readonly OrgDirectoryDepartmentRecord[];
  private readonly users: readonly OrgDirectoryUserRecord[];
  private readonly deptById: Map<string, OrgDirectoryDepartmentRecord>;
  private readonly userById: Map<string, OrgDirectoryUserRecord>;
  private readonly updatedAt: string;

  constructor(input: {
    readonly departments: readonly OrgDirectoryDepartmentRecord[];
    readonly users: readonly OrgDirectoryUserRecord[];
    readonly updatedAt?: string;
  }) {
    this.departments = [...input.departments];
    this.users = [...input.users];
    this.deptById = new Map(this.departments.map((d) => [d.deptId, d]));
    this.userById = new Map(this.users.map((u) => [u.userId, u]));
    this.updatedAt = input.updatedAt ?? new Date().toISOString();
  }

  listDepartments(): readonly OrgDirectoryDepartmentRecord[] {
    return this.departments;
  }

  listUsers(): readonly OrgDirectoryUserRecord[] {
    return this.users;
  }

  getDepartment(deptId: string): OrgDirectoryDepartmentRecord | null {
    return this.deptById.get(deptId) ?? null;
  }

  getUser(userId: string): OrgDirectoryUserRecord | null {
    return this.userById.get(userId) ?? null;
  }

  findUserByExternalIdentity(_provider: string, subjectId: string): OrgDirectoryUserRecord | null {
    const sLower = subjectId.trim().toLowerCase();
    for (const user of this.users) {
      if (user.externalSubjectId && user.externalSubjectId.toLowerCase() === sLower) {
        return user;
      }
    }
    return null;
  }

  resolveDepartmentSubtree(deptId: string): readonly string[] {
    const out = new Set<string>([deptId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const dept of this.departments) {
        if (dept.parentDeptId && out.has(dept.parentDeptId) && !out.has(dept.deptId)) {
          out.add(dept.deptId);
          changed = true;
        }
      }
    }
    return Array.from(out);
  }

  getSnapshot(): OrgDirectorySnapshot {
    return {
      schemaVersion: 1,
      providerId: 'mock',
      generatedAt: this.updatedAt,
      cursor: null,
      departments: this.departments,
      users: this.users,
      dedupEventIds: [],
    };
  }
}
