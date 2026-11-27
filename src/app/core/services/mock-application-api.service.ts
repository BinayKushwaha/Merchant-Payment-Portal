import { HttpErrorResponse, HttpEvent, HttpRequest, HttpResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { DEMO_REVIEWERS } from '../auth/demo-reviewers';
import { hasPermission } from '../authorization/permissions';
import { isCompleteApplication, isDraftData } from '../models/application-validation';
import {
  ApplicationDetail,
  ApplicationDraftData,
  ApplicationReview,
  ApplicationStatus,
  ApplicationSummary,
  RiskHistoryEntry,
  RiskLevel,
} from '../models/application.models';
import { Page } from '../models/pagination.models';
import { User } from '../models/user.models';

const STORAGE_KEY = 'merchant-portal-demo-applications-v1';
const STATUSES: ApplicationStatus[] = ['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'APPROVED', 'REJECTED'];

interface StoredApplication extends ApplicationSummary {
  data: ApplicationDraftData;
  riskHistory: RiskHistoryEntry[];
  reviews: ApplicationReview[];
}

const SEED: StoredApplication[] = [
  seed('app-1', 'Northstar Books', 'DRAFT', 'sales-1', null, '2026-01-10T09:00:00Z'),
  seed('app-2', 'Blue Finch Studio', 'SUBMITTED', 'sales-1', 'reviewer-1', '2026-01-11T09:00:00Z'),
  seed('app-3', 'Meadow Lanterns', 'IN_REVIEW', 'sales-2', 'reviewer-1', '2026-01-12T09:00:00Z'),
  seed('app-4', 'Amber Kite Works', 'APPROVED', 'sales-2', 'reviewer-2', '2026-01-13T09:00:00Z'),
];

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRiskLevel(value: unknown): value is RiskLevel {
  return value === 'LOW' || value === 'MEDIUM' || value === 'HIGH';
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

function isStored(value: unknown): value is StoredApplication {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['businessName'] === 'string' &&
    typeof value['status'] === 'string' &&
    STATUSES.some((status) => status === value['status']) &&
    typeof value['createdById'] === 'string' &&
    (value['assignedReviewerId'] === null || typeof value['assignedReviewerId'] === 'string') &&
    typeof value['createdAt'] === 'string' &&
    typeof value['updatedAt'] === 'string' &&
    isDraftData(value['data']) &&
    Array.isArray(value['riskHistory']) &&
    value['riskHistory'].every(isRisk) &&
    Array.isArray(value['reviews']) &&
    value['reviews'].every(isReview)
  );
}

class MockStorageError extends Error {}

function loadApplications(): StoredApplication[] {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(STORAGE_KEY);
  } catch {
    throw new MockStorageError('Demo storage is unavailable.');
  }
  if (raw === null) return structuredClone(SEED);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new MockStorageError('Demo storage contains invalid data.');
  }
  if (!Array.isArray(parsed) || !parsed.every(isStored)) {
    throw new MockStorageError('Demo storage contains invalid data.');
  }
  return parsed;
}

function saveApplications(applications: StoredApplication[]): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(applications));
  } catch {
    throw new MockStorageError('Unable to save to demo storage.');
  }
}

function error(status: number, message: string): Observable<never> {
  return throwError(() => new HttpErrorResponse({ status, error: { message } }));
}

function summary(application: StoredApplication): ApplicationSummary {
  const { id, businessName, status, createdById, assignedReviewerId, createdAt, updatedAt } =
    application;
  return { id, businessName, status, createdById, assignedReviewerId, createdAt, updatedAt };
}

function mask(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.length > 4 ? `****${value.slice(-4)}` : '****';
}

function detail(application: StoredApplication): ApplicationDetail {
  const { nationalId, ...owner } = application.data.owner;
  const { accountNumber, routingNumber, ...banking } = application.data.banking;
  return {
    ...summary(application),
    business: { ...application.data.business },
    owner: { ...owner, nationalIdMasked: mask(nationalId) },
    banking: {
      ...banking,
      accountNumberMasked: mask(accountNumber),
      routingNumberMasked: mask(routingNumber),
    },
    riskHistory: structuredClone(application.riskHistory),
    reviews: structuredClone(application.reviews),
  };
}

function canView(user: User, application: StoredApplication): boolean {
  return (
    hasPermission(user.role, 'APPLICATION_VIEW_ALL') ||
    (hasPermission(user.role, 'APPLICATION_VIEW_ASSIGNED') &&
      (user.role === 'SALES'
        ? application.createdById === user.id
        : application.status !== 'DRAFT' && application.assignedReviewerId === user.id))
  );
}

function canEdit(user: User, application: StoredApplication): boolean {
  return hasPermission(user.role, 'APPLICATION_EDIT') && application.createdById === user.id;
}

@Injectable({ providedIn: 'root' })
export class MockApplicationApiService {
  handle(request: HttpRequest<unknown>, user: User): Observable<HttpEvent<unknown>> {
    try {
      return this.handleWithStorage(request, user);
    } catch (cause: unknown) {
      if (cause instanceof MockStorageError) return error(503, cause.message);
      throw cause;
    }
  }

  private handleWithStorage(
    request: HttpRequest<unknown>,
    user: User,
  ): Observable<HttpEvent<unknown>> {
    const applications = loadApplications();
    if (request.url === '/api/applications' && request.method === 'GET') {
      const pageText = request.params.get('page') ?? '1';
      const sizeText = request.params.get('pageSize') ?? '10';
      const page = Number(pageText);
      const pageSize = Number(sizeText);
      const search = (request.params.get('search') ?? '').trim().toLowerCase();
      const status = request.params.get('status') ?? '';
      const sortBy = request.params.get('sortBy') ?? '';
      const direction = request.params.get('direction') ?? 'asc';
      if (
        !/^[1-9]\d*$/.test(pageText) ||
        !/^[1-9]\d*$/.test(sizeText) ||
        !Number.isSafeInteger(page) ||
        !Number.isSafeInteger(pageSize) ||
        pageSize > 100 ||
        (status !== '' && !STATUSES.some((value) => value === status)) ||
        (sortBy !== '' &&
          sortBy !== 'businessName' &&
          sortBy !== 'status' &&
          sortBy !== 'updatedAt') ||
        (direction !== 'asc' && direction !== 'desc')
      ) {
        return error(400, 'Invalid list query.');
      }
      const visible = applications.filter(
        (application) =>
          canView(user, application) &&
          application.businessName.toLowerCase().includes(search) &&
          (!status || application.status === status),
      );
      if (sortBy === 'businessName' || sortBy === 'status' || sortBy === 'updatedAt') {
        visible.sort((a, b) => a[sortBy].localeCompare(b[sortBy]) * (direction === 'asc' ? 1 : -1));
      }
      const result: Page<ApplicationSummary> = {
        items: visible.slice((page - 1) * pageSize, page * pageSize).map(summary),
        page,
        pageSize,
        totalItems: visible.length,
      };
      return of(new HttpResponse({ status: 200, body: result }));
    }

    if (request.url === '/api/applications' && request.method === 'POST') {
      if (!hasPermission(user.role, 'APPLICATION_CREATE'))
        return error(403, 'Cannot create applications.');
      const now = new Date().toISOString();
      const application: StoredApplication = {
        id: crypto.randomUUID(),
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
      applications.push(application);
      saveApplications(applications);
      return of(new HttpResponse({ status: 201, body: summary(application) }));
    }

    const match =
      /^\/api\/applications\/([a-zA-Z0-9-]+)(?:\/(draft|submit|review|sensitive|assignment))?$/.exec(
        request.url,
      );
    if (!match) return error(404, 'Mock endpoint not found.');
    const application = applications.find((item) => item.id === match[1]);
    if (!application) return error(404, 'Application not found.');
    const action = match[2];

    if (action === 'draft' && (request.method === 'GET' || request.method === 'PUT')) {
      if (!canEdit(user, application)) return error(403, 'Cannot edit this application.');
      if (application.status !== 'DRAFT') return error(409, 'Only drafts can be edited.');
      if (request.method === 'GET') {
        return of(new HttpResponse({ status: 200, body: structuredClone(application.data) }));
      }
      if (!isDraftData(request.body)) return error(400, 'Invalid draft data.');
      application.data = structuredClone(request.body);
      application.businessName =
        application.data.business.legalName?.trim() || 'Untitled application';
      application.updatedAt = new Date().toISOString();
      saveApplications(applications);
      return of(new HttpResponse({ status: 200, body: summary(application) }));
    }

    if (!canView(user, application)) return error(403, 'Cannot access this application.');
    if (action === 'assignment' && request.method === 'PUT') {
      if (!hasPermission(user.role, 'ASSIGNMENT_MANAGE')) {
        return error(403, 'Cannot manage assignments.');
      }
      if (application.status !== 'SUBMITTED' && application.status !== 'IN_REVIEW') {
        return error(409, 'Only applications awaiting review can be assigned.');
      }
      const body: unknown = request.body;
      if (
        !isRecord(body) ||
        !('reviewerId' in body) ||
        (body['reviewerId'] !== null &&
          !DEMO_REVIEWERS.some((reviewer) => reviewer.id === body['reviewerId']))
      ) {
        return error(400, 'Select a valid reviewer or leave the application unassigned.');
      }
      const reviewer = DEMO_REVIEWERS.find((item) => item.id === body['reviewerId']);
      application.assignedReviewerId = reviewer?.id ?? null;
      application.updatedAt = new Date().toISOString();
      saveApplications(applications);
      return of(new HttpResponse({ status: 200, body: summary(application) }));
    }
    if (!action && request.method === 'GET') {
      return of(new HttpResponse({ status: 200, body: detail(application) }));
    }
    if (action === 'sensitive' && request.method === 'GET') {
      if (!hasPermission(user.role, 'SENSITIVE_DATA_REVEAL'))
        return error(403, 'Cannot reveal sensitive data.');
      return of(
        new HttpResponse({
          status: 200,
          body: {
            nationalId: application.data.owner.nationalId,
            accountNumber: application.data.banking.accountNumber,
            routingNumber: application.data.banking.routingNumber,
          },
        }),
      );
    }
    if (action === 'submit' && request.method === 'POST') {
      if (!canEdit(user, application)) return error(403, 'Cannot submit this application.');
      if (application.status !== 'DRAFT') return error(409, 'Only drafts can be submitted.');
      if (!isCompleteApplication(application.data))
        return error(400, 'Complete all required fields before submission.');
      const now = new Date().toISOString();
      application.status = 'SUBMITTED';
      application.assignedReviewerId = null;
      application.updatedAt = now;
      saveApplications(applications);
      return of(new HttpResponse({ status: 200, body: summary(application) }));
    }
    if (action === 'review' && request.method === 'POST') {
      if (
        !hasPermission(user.role, 'APPLICATION_REVIEW') ||
        application.assignedReviewerId !== user.id
      )
        return error(403, 'Cannot review applications.');
      if (application.status !== 'SUBMITTED' && application.status !== 'IN_REVIEW') {
        return error(409, 'This application is not awaiting review.');
      }
      const body: unknown = request.body;
      if (
        !isRecord(body) ||
        (body['decision'] !== 'APPROVED' && body['decision'] !== 'REJECTED') ||
        !isRiskLevel(body['riskLevel']) ||
        typeof body['notes'] !== 'string' ||
        (body['decision'] === 'REJECTED' && !body['notes'].trim())
      ) {
        return error(
          400,
          'A decision, risk level, and rejection reason when applicable are required.',
        );
      }
      const now = new Date().toISOString();
      application.status = body['decision'];
      application.updatedAt = now;
      application.reviews.push({
        decision: body['decision'],
        reviewerId: user.id,
        notes: body['notes'].trim(),
        reviewedAt: now,
        riskLevel: body['riskLevel'],
      });
      application.riskHistory.push({
        id: crypto.randomUUID(),
        level: body['riskLevel'],
        description: 'Reviewer assessment.',
        recordedAt: now,
        reviewerId: user.id,
      });
      saveApplications(applications);
      return of(new HttpResponse({ status: 200, body: detail(application) }));
    }
    return error(404, 'Mock endpoint not found.');
  }
}
