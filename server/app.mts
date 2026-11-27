import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler, type Request, type Response } from 'express';
import { DEMO_REVIEWERS } from '../src/app/core/auth/demo-reviewers.ts';
import { hasPermission } from '../src/app/core/authorization/permissions.ts';
import {
  isCompleteApplication,
  isDraftData,
} from '../src/app/core/models/application-validation.ts';
import type {
  ApplicationDetail,
  ApplicationListQuery,
  ApplicationSummary,
} from '../src/app/core/models/application.models.ts';
import type { Role, User } from '../src/app/core/models/user.models.ts';
import { ApplicationStore, isRiskLevel, isStatus, type StoredApplication } from './store.mts';

declare global {
  namespace Express {
    interface Request {
      demoUser: User;
      demoSession: Session;
    }
  }
}

interface Session {
  user: User;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number;
  refreshExpiresAt: number;
}

const USERS: Readonly<Record<Role, User>> = {
  SALES: { id: 'sales-1', displayName: 'Sales Demo', role: 'SALES' },
  REVIEWER: DEMO_REVIEWERS[0],
  ADMIN: { id: 'admin-1', displayName: 'Admin Demo', role: 'ADMIN' },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRole(value: unknown): value is Role {
  return value === 'SALES' || value === 'REVIEWER' || value === 'ADMIN';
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
    riskHistory: application.riskHistory,
    reviews: application.reviews,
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

function queryValue(value: unknown, fallback: string): string | null {
  return value === undefined ? fallback : typeof value === 'string' ? value : null;
}

function parseListQuery(request: Request): ApplicationListQuery | null {
  const pageText = queryValue(request.query['page'], '1');
  const sizeText = queryValue(request.query['pageSize'], '10');
  const search = queryValue(request.query['search'], '');
  const status = queryValue(request.query['status'], '');
  const sortBy = queryValue(request.query['sortBy'], 'businessName');
  const direction = queryValue(request.query['direction'], 'asc');
  if (
    pageText === null ||
    sizeText === null ||
    search === null ||
    !/^[1-9]\d*$/.test(pageText) ||
    !/^[1-9]\d*$/.test(sizeText) ||
    (status !== '' && !isStatus(status)) ||
    (sortBy !== 'businessName' && sortBy !== 'status' && sortBy !== 'updatedAt') ||
    (direction !== 'asc' && direction !== 'desc')
  )
    return null;
  const page = Number(pageText);
  const pageSize = Number(sizeText);
  if (
    !Number.isSafeInteger(page) ||
    !Number.isSafeInteger(pageSize) ||
    pageSize > 100 ||
    !Number.isSafeInteger((page - 1) * pageSize)
  )
    return null;
  return { page, pageSize, search, status, sortBy, direction };
}

export function createApp(databasePath: string, now: () => number = Date.now) {
  const store = new ApplicationStore(databasePath);
  const accessSessions = new Map<string, Session>();
  const refreshSessions = new Map<string, Session>();
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '100kb' }));

  function revoke(session: Session): void {
    accessSessions.delete(session.accessToken);
    refreshSessions.delete(session.refreshToken);
  }

  function createSession(user: User) {
    for (const session of refreshSessions.values()) {
      if (now() >= session.refreshExpiresAt) revoke(session);
    }
    const session: Session = {
      user,
      accessToken: randomUUID(),
      refreshToken: randomUUID(),
      accessExpiresAt: now() + 5 * 60 * 1000,
      refreshExpiresAt: now() + 30 * 60 * 1000,
    };
    accessSessions.set(session.accessToken, session);
    refreshSessions.set(session.refreshToken, session);
    return { user, accessToken: session.accessToken, refreshToken: session.refreshToken };
  }

  app.post('/api/auth/login', (request, response) => {
    const body: unknown = request.body;
    if (!isRecord(body) || !isRole(body['role'])) {
      response.status(400).json({ message: 'A valid demo role is required.' });
      return;
    }
    const role = body['role'];
    const reviewerId = body['reviewerId'];
    if (reviewerId !== undefined && role !== 'REVIEWER') {
      response
        .status(400)
        .json({ message: 'A reviewer account can only be selected for the reviewer role.' });
      return;
    }
    const user =
      reviewerId === undefined
        ? USERS[role]
        : DEMO_REVIEWERS.find((reviewer) => reviewer.id === reviewerId);
    if (!user) {
      response.status(400).json({ message: 'A valid demo reviewer is required.' });
      return;
    }
    response.json(createSession(user));
  });

  app.post('/api/auth/refresh', (request, response) => {
    const body: unknown = request.body;
    const token = isRecord(body) ? body['refreshToken'] : undefined;
    const session = typeof token === 'string' ? refreshSessions.get(token) : undefined;
    if (!session) {
      response.status(401).json({ message: 'A valid refresh token is required.' });
      return;
    }
    if (now() >= session.refreshExpiresAt) {
      revoke(session);
      response.status(401).json({ message: 'The refresh token has expired.' });
      return;
    }
    revoke(session);
    response.json(createSession(session.user));
  });

  app.use('/api', (request, response, next) => {
    const authorization = request.get('Authorization');
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
    const session = accessSessions.get(token);
    if (!session || now() >= session.accessExpiresAt) {
      response.status(401).json({ message: 'A valid demo session is required.' });
      return;
    }
    request.demoUser = session.user;
    request.demoSession = session;
    next();
  });

  app.post('/api/auth/logout', (request, response) => {
    revoke(request.demoSession);
    response.status(204).end();
  });

  app.get('/api/reviewers', (request, response) => {
    if (!hasPermission(request.demoUser.role, 'ASSIGNMENT_MANAGE')) {
      response.status(403).json({ message: 'Cannot manage assignments.' });
      return;
    }
    response.json(DEMO_REVIEWERS);
  });

  app.get('/api/applications', (request, response) => {
    const query = parseListQuery(request);
    if (!query) {
      response.status(400).json({ message: 'Invalid list query.' });
      return;
    }
    response.json(store.list(request.demoUser, query));
  });

  app.post('/api/applications', (request, response) => {
    if (!hasPermission(request.demoUser.role, 'APPLICATION_CREATE')) {
      response.status(403).json({ message: 'Cannot create applications.' });
      return;
    }
    response
      .status(201)
      .json(summary(store.create(request.demoUser, new Date(now()).toISOString())));
  });

  function findApplication(request: Request, response: Response): StoredApplication | null {
    const id = request.params['id'];
    const application = typeof id === 'string' ? store.get(id) : undefined;
    if (!application) {
      response.status(404).json({ message: 'Application not found.' });
      return null;
    }
    return application;
  }

  function findVisible(request: Request, response: Response): StoredApplication | null {
    const application = findApplication(request, response);
    if (!application) return null;
    if (!canView(request.demoUser, application)) {
      response.status(403).json({ message: 'Cannot access this application.' });
      return null;
    }
    return application;
  }

  function findEditableDraft(request: Request, response: Response): StoredApplication | null {
    const application = findApplication(request, response);
    if (!application) return null;
    if (!canEdit(request.demoUser, application)) {
      response.status(403).json({ message: 'Cannot edit this application.' });
      return null;
    }
    if (application.status !== 'DRAFT') {
      response.status(409).json({ message: 'Only drafts can be edited.' });
      return null;
    }
    return application;
  }

  app.get('/api/applications/:id/draft', (request, response) => {
    const application = findEditableDraft(request, response);
    if (application) response.json(application.data);
  });

  app.put('/api/applications/:id/draft', (request, response) => {
    const application = findEditableDraft(request, response);
    if (!application) return;
    const body: unknown = request.body;
    if (!isDraftData(body)) {
      response.status(400).json({ message: 'Invalid draft data.' });
      return;
    }
    application.data = body;
    application.businessName = body.business.legalName?.trim() || 'Untitled application';
    application.updatedAt = new Date(now()).toISOString();
    store.save(application);
    response.json(summary(application));
  });

  app.get('/api/applications/:id', (request, response) => {
    const application = findVisible(request, response);
    if (application) response.json(detail(application));
  });

  app.get('/api/applications/:id/sensitive', (request, response) => {
    const application = findVisible(request, response);
    if (!application) return;
    if (!hasPermission(request.demoUser.role, 'SENSITIVE_DATA_REVEAL')) {
      response.status(403).json({ message: 'Cannot reveal sensitive data.' });
      return;
    }
    response.json({
      nationalId: application.data.owner.nationalId,
      accountNumber: application.data.banking.accountNumber,
      routingNumber: application.data.banking.routingNumber,
    });
  });

  app.put('/api/applications/:id/assignment', (request, response) => {
    const application = findVisible(request, response);
    if (!application) return;
    if (!hasPermission(request.demoUser.role, 'ASSIGNMENT_MANAGE')) {
      response.status(403).json({ message: 'Cannot manage assignments.' });
      return;
    }
    if (application.status !== 'SUBMITTED' && application.status !== 'IN_REVIEW') {
      response.status(409).json({ message: 'Only applications awaiting review can be assigned.' });
      return;
    }
    const body: unknown = request.body;
    if (
      !isRecord(body) ||
      !('reviewerId' in body) ||
      (body['reviewerId'] !== null &&
        !DEMO_REVIEWERS.some((reviewer) => reviewer.id === body['reviewerId']))
    ) {
      response
        .status(400)
        .json({ message: 'Select a valid reviewer or leave the application unassigned.' });
      return;
    }
    application.assignedReviewerId =
      DEMO_REVIEWERS.find((reviewer) => reviewer.id === body['reviewerId'])?.id ?? null;
    application.updatedAt = new Date(now()).toISOString();
    store.save(application);
    response.json(summary(application));
  });

  app.post('/api/applications/:id/submit', (request, response) => {
    const application = findVisible(request, response);
    if (!application) return;
    if (!canEdit(request.demoUser, application)) {
      response.status(403).json({ message: 'Cannot submit this application.' });
      return;
    }
    if (application.status !== 'DRAFT') {
      response.status(409).json({ message: 'Only drafts can be submitted.' });
      return;
    }
    if (!isCompleteApplication(application.data)) {
      response.status(400).json({ message: 'Complete all required fields before submission.' });
      return;
    }
    application.status = 'SUBMITTED';
    application.assignedReviewerId = null;
    application.updatedAt = new Date(now()).toISOString();
    store.save(application);
    response.json(summary(application));
  });

  app.post('/api/applications/:id/review', (request, response) => {
    const application = findVisible(request, response);
    if (!application) return;
    if (
      !hasPermission(request.demoUser.role, 'APPLICATION_REVIEW') ||
      application.assignedReviewerId !== request.demoUser.id
    ) {
      response.status(403).json({ message: 'Cannot review applications.' });
      return;
    }
    if (application.status !== 'SUBMITTED' && application.status !== 'IN_REVIEW') {
      response.status(409).json({ message: 'This application is not awaiting review.' });
      return;
    }
    const body: unknown = request.body;
    if (
      !isRecord(body) ||
      (body['decision'] !== 'APPROVED' && body['decision'] !== 'REJECTED') ||
      !isRiskLevel(body['riskLevel']) ||
      typeof body['notes'] !== 'string' ||
      (body['decision'] === 'REJECTED' && !body['notes'].trim())
    ) {
      response.status(400).json({
        message: 'A decision, risk level, and rejection reason when applicable are required.',
      });
      return;
    }
    const recordedAt = new Date(now()).toISOString();
    application.status = body['decision'];
    application.updatedAt = recordedAt;
    application.reviews.push({
      decision: body['decision'],
      reviewerId: request.demoUser.id,
      notes: body['notes'].trim(),
      reviewedAt: recordedAt,
      riskLevel: body['riskLevel'],
    });
    application.riskHistory.push({
      id: randomUUID(),
      level: body['riskLevel'],
      description: 'Reviewer assessment.',
      recordedAt,
      reviewerId: request.demoUser.id,
    });
    store.save(application);
    response.json(detail(application));
  });

  app.use('/api', (_request, response) => {
    response.status(404).json({ message: 'Mock endpoint not found.' });
  });

  const handleError: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
    if (isRecord(error) && (error['status'] === 400 || error['status'] === 413)) {
      response.status(error['status']).json({ message: 'Invalid request body.' });
      return;
    }
    console.error('Mock API failed:', error);
    response.status(500).json({ message: 'Mock API failed. Please retry.' });
  };
  app.use(handleError);
  return { app, store };
}
