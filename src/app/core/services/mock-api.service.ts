import { HttpErrorResponse, HttpEvent, HttpRequest, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { AuthSession } from '../auth/auth.models';
import { DEMO_REVIEWERS } from '../auth/demo-reviewers';
import { hasPermission } from '../authorization/permissions';
import { Role, User } from '../models/user.models';
import { MockApplicationApiService } from './mock-application-api.service';

const USERS: Readonly<Record<Role, User>> = {
  SALES: { id: 'sales-1', displayName: 'Sales Demo', role: 'SALES' },
  REVIEWER: DEMO_REVIEWERS[0],
  ADMIN: { id: 'admin-1', displayName: 'Admin Demo', role: 'ADMIN' },
};

function isRole(value: unknown): value is Role {
  return value === 'SALES' || value === 'REVIEWER' || value === 'ADMIN';
}

function error(status: number, message: string): Observable<never> {
  return throwError(() => new HttpErrorResponse({ status, error: { message } }));
}

interface MockSession extends AuthSession {
  accessExpiresAt: number;
  refreshExpiresAt: number;
}

@Injectable({ providedIn: 'root' })
export class MockApiService {
  private readonly applications = inject(MockApplicationApiService);
  private readonly accessSessions = new Map<string, MockSession>();
  private readonly refreshSessions = new Map<string, MockSession>();

  private createSession(user: User): AuthSession {
    const session: MockSession = {
      user: { ...user },
      accessToken: crypto.randomUUID(),
      refreshToken: crypto.randomUUID(),
      accessExpiresAt: Date.now() + 5 * 60 * 1000,
      refreshExpiresAt: Date.now() + 30 * 60 * 1000,
    };
    this.accessSessions.set(session.accessToken, session);
    this.refreshSessions.set(session.refreshToken, session);
    return {
      user: { ...session.user },
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    };
  }

  private revokeSession(session: MockSession): void {
    this.accessSessions.delete(session.accessToken);
    this.refreshSessions.delete(session.refreshToken);
  }

  handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    if (request.method === 'POST' && request.url === '/api/auth/login') {
      const body: unknown = request.body;
      const role = body && typeof body === 'object' && 'role' in body ? body.role : undefined;
      if (!isRole(role)) {
        return error(400, 'A valid demo role is required.');
      }

      const reviewerId =
        body && typeof body === 'object' && 'reviewerId' in body ? body.reviewerId : undefined;
      if (reviewerId !== undefined && role !== 'REVIEWER') {
        return error(400, 'A reviewer account can only be selected for the reviewer role.');
      }
      const user =
        reviewerId === undefined
          ? USERS[role]
          : DEMO_REVIEWERS.find((reviewer) => reviewer.id === reviewerId);
      if (!user) return error(400, 'A valid demo reviewer is required.');
      return of(new HttpResponse({ status: 200, body: this.createSession(user) }));
    }

    if (request.method === 'POST' && request.url === '/api/auth/refresh') {
      const body: unknown = request.body;
      const refreshToken =
        body && typeof body === 'object' && 'refreshToken' in body ? body.refreshToken : undefined;
      const session =
        typeof refreshToken === 'string' ? this.refreshSessions.get(refreshToken) : undefined;
      if (!session) return error(401, 'A valid refresh token is required.');
      if (Date.now() >= session.refreshExpiresAt) {
        this.revokeSession(session);
        return error(401, 'The refresh token has expired.');
      }
      this.revokeSession(session);
      return of(new HttpResponse({ status: 200, body: this.createSession(session.user) }));
    }

    const authorization = request.headers.get('Authorization');
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
    const session = this.accessSessions.get(token);
    if (!session || Date.now() >= session.accessExpiresAt) {
      return error(401, 'A valid demo session is required.');
    }
    if (request.method === 'POST' && request.url === '/api/auth/logout') {
      this.revokeSession(session);
      return of(new HttpResponse({ status: 204 }));
    }

    if (request.method === 'GET' && request.url === '/api/reviewers') {
      if (!hasPermission(session.user.role, 'ASSIGNMENT_MANAGE')) {
        return error(403, 'Cannot manage assignments.');
      }
      return of(
        new HttpResponse({ status: 200, body: DEMO_REVIEWERS.map((user) => ({ ...user })) }),
      );
    }

    if (request.url === '/api/applications' || request.url.startsWith('/api/applications/')) {
      return this.applications.handle(request, session.user);
    }

    return error(404, 'Mock endpoint not found.');
  }
}
