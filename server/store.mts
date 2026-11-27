import { randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import { isDraftData } from '../src/app/core/models/application-validation.ts';
import type {
  ApplicationDraftData,
  ApplicationListQuery,
  ApplicationReview,
  ApplicationStatus,
  ApplicationSummary,
  RiskHistoryEntry,
} from '../src/app/core/models/application.models.ts';
import type { Page } from '../src/app/core/models/pagination.models.ts';
import type { User } from '../src/app/core/models/user.models.ts';

export interface StoredApplication extends ApplicationSummary {
  data: ApplicationDraftData;
  riskHistory: RiskHistoryEntry[];
  reviews: ApplicationReview[];
}

type Row = Record<string, SQLOutputValue>;
const STATUSES: readonly ApplicationStatus[] = [
  'DRAFT',
  'SUBMITTED',
  'IN_REVIEW',
  'APPROVED',
  'REJECTED',
];

export function isRiskLevel(value: unknown): value is 'LOW' | 'MEDIUM' | 'HIGH' {
  return value === 'LOW' || value === 'MEDIUM' || value === 'HIGH';
}

export function isStatus(value: unknown): value is ApplicationStatus {
  return typeof value === 'string' && STATUSES.some((status) => status === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRisk(value: unknown): value is RiskHistoryEntry {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    isRiskLevel(value['level']) &&
    typeof value['description'] === 'string' &&
    typeof value['recordedAt'] === 'string' &&
    (value['reviewerId'] === undefined || typeof value['reviewerId'] === 'string')
  );
}

function isReview(value: unknown): value is ApplicationReview {
  return (
    isRecord(value) &&
    (value['decision'] === 'APPROVED' || value['decision'] === 'REJECTED') &&
    typeof value['reviewerId'] === 'string' &&
    typeof value['notes'] === 'string' &&
    typeof value['reviewedAt'] === 'string' &&
    (value['riskLevel'] === undefined || isRiskLevel(value['riskLevel']))
  );
}

function stringField(row: Row, name: string): string {
  const value = row[name];
  if (typeof value !== 'string') throw new Error(`Invalid database field: ${name}`);
  return value;
}

function toSummary(row: Row): ApplicationSummary {
  const status = row['status'];
  const assignedReviewerId = row['assigned_reviewer_id'];
  if (
    !isStatus(status) ||
    (assignedReviewerId !== null && typeof assignedReviewerId !== 'string')
  ) {
    throw new Error('Invalid application record.');
  }
  return {
    id: stringField(row, 'id'),
    businessName: stringField(row, 'business_name'),
    status,
    createdById: stringField(row, 'created_by_id'),
    assignedReviewerId,
    createdAt: stringField(row, 'created_at'),
    updatedAt: stringField(row, 'updated_at'),
  };
}

function toApplication(row: Row): StoredApplication {
  const data: unknown = JSON.parse(stringField(row, 'draft_data'));
  const riskHistory: unknown = JSON.parse(stringField(row, 'risk_history'));
  const reviews: unknown = JSON.parse(stringField(row, 'reviews'));
  if (
    !isDraftData(data) ||
    !Array.isArray(riskHistory) ||
    !riskHistory.every(isRisk) ||
    !Array.isArray(reviews) ||
    !reviews.every(isReview)
  ) {
    throw new Error('Invalid application data in database.');
  }
  return { ...toSummary(row), data, riskHistory, reviews };
}

function seed(
  id: string,
  businessName: string,
  status: ApplicationStatus,
  createdById: string,
  assignedReviewerId: string | null,
  createdAt: string,
): StoredApplication {
  return {
    id,
    businessName,
    status,
    createdById,
    assignedReviewerId,
    createdAt,
    updatedAt: createdAt,
    data: {
      business: { legalName: businessName, registrationNumber: `DEMO-${id}` },
      owner: {
        firstName: 'Demo',
        lastName: 'Owner',
        email: 'owner@example.test',
        phone: '5550100100',
        nationalId: 'DEMO1234',
      },
      banking: {
        bankName: 'Example Bank',
        accountHolderName: businessName,
        accountNumber: '00001234',
        routingNumber: '000123456',
      },
    },
    riskHistory:
      status === 'DRAFT'
        ? []
        : [
            {
              id: `risk-${id}`,
              level: 'LOW',
              description: 'Fictional demo assessment.',
              recordedAt: createdAt,
            },
          ],
    reviews: [],
  };
}

export class ApplicationStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.function('portal_lower', { deterministic: true }, (value) =>
      typeof value === 'string' ? value.toLowerCase() : null,
    );
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS applications (
        id TEXT PRIMARY KEY,
        business_name TEXT NOT NULL,
        status TEXT NOT NULL,
        created_by_id TEXT NOT NULL,
        assigned_reviewer_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        draft_data TEXT NOT NULL,
        risk_history TEXT NOT NULL,
        reviews TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS applications_sales ON applications(created_by_id);
      CREATE INDEX IF NOT EXISTS applications_reviewer ON applications(assigned_reviewer_id);
    `);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!this.db.prepare("SELECT key FROM metadata WHERE key = 'seeded'").get()) {
        const seeds = [
          seed('app-1', 'Northstar Books', 'DRAFT', 'sales-1', null, '2026-01-10T09:00:00Z'),
          seed(
            'app-2',
            'Blue Finch Studio',
            'SUBMITTED',
            'sales-1',
            'reviewer-1',
            '2026-01-11T09:00:00Z',
          ),
          seed(
            'app-3',
            'Meadow Lanterns',
            'IN_REVIEW',
            'sales-2',
            'reviewer-1',
            '2026-01-12T09:00:00Z',
          ),
          seed(
            'app-4',
            'Amber Kite Works',
            'APPROVED',
            'sales-2',
            'reviewer-2',
            '2026-01-13T09:00:00Z',
          ),
        ];
        for (const application of seeds) this.insert(application);
        this.db.prepare("INSERT INTO metadata (key) VALUES ('seeded')").run();
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      this.db.close();
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  get(id: string): StoredApplication | undefined {
    const row = this.db.prepare('SELECT * FROM applications WHERE id = ?').get(id);
    return row ? toApplication(row) : undefined;
  }

  create(user: User, now: string): StoredApplication {
    const application: StoredApplication = {
      id: randomUUID(),
      businessName: 'Untitled application',
      status: 'DRAFT',
      createdById: user.id,
      assignedReviewerId: null,
      createdAt: now,
      updatedAt: now,
      data: { business: {}, owner: {}, banking: {} },
      riskHistory: [],
      reviews: [],
    };
    this.insert(application);
    return application;
  }

  private insert(application: StoredApplication): void {
    this.db
      .prepare(
        `
      INSERT INTO applications
      (id, business_name, status, created_by_id, assigned_reviewer_id, created_at, updated_at, draft_data, risk_history, reviews)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        application.id,
        application.businessName,
        application.status,
        application.createdById,
        application.assignedReviewerId,
        application.createdAt,
        application.updatedAt,
        JSON.stringify(application.data),
        JSON.stringify(application.riskHistory),
        JSON.stringify(application.reviews),
      );
  }

  save(application: StoredApplication): void {
    this.db
      .prepare(
        `
      UPDATE applications SET business_name = ?, status = ?, assigned_reviewer_id = ?,
        updated_at = ?, draft_data = ?, risk_history = ?, reviews = ? WHERE id = ?
    `,
      )
      .run(
        application.businessName,
        application.status,
        application.assignedReviewerId,
        application.updatedAt,
        JSON.stringify(application.data),
        JSON.stringify(application.riskHistory),
        JSON.stringify(application.reviews),
        application.id,
      );
  }

  list(user: User, query: ApplicationListQuery): Page<ApplicationSummary> {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (user.role === 'SALES') {
      where.push('created_by_id = ?');
      params.push(user.id);
    } else if (user.role === 'REVIEWER') {
      where.push("assigned_reviewer_id = ? AND status != 'DRAFT'");
      params.push(user.id);
    } else if (user.role !== 'ADMIN') {
      throw new Error('Unsupported role for application listing.');
    }
    if (query.search.trim()) {
      where.push('instr(portal_lower(business_name), ?) > 0');
      params.push(query.search.trim().toLowerCase());
    }
    if (query.status) {
      where.push('status = ?');
      params.push(query.status);
    }
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const columns = { businessName: 'business_name', status: 'status', updatedAt: 'updated_at' };
    const sort = columns[query.sortBy];
    const direction = query.direction === 'desc' ? 'DESC' : 'ASC';
    const count = this.db
      .prepare(`SELECT count(*) AS total FROM applications ${filter}`)
      .get(...params);
    if (!count || typeof count['total'] !== 'number') throw new Error('Invalid application count.');
    const rows = this.db
      .prepare(
        `
      SELECT id, business_name, status, created_by_id, assigned_reviewer_id, created_at, updated_at
      FROM applications ${filter}
      ORDER BY ${sort} COLLATE NOCASE ${direction}, id ASC LIMIT ? OFFSET ?
    `,
      )
      .all(...params, query.pageSize, (query.page - 1) * query.pageSize);
    return {
      items: rows.map(toSummary),
      page: query.page,
      pageSize: query.pageSize,
      totalItems: count['total'],
    };
  }
}
