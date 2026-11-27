import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, map, shareReplay, throwError } from 'rxjs';
import { AuthSession } from './auth.models';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class TokenRefreshService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private inFlight: { version: number; request: Observable<string> } | null = null;

  refresh(): Observable<string> {
    const version = this.auth.sessionVersion;
    if (this.inFlight?.version === version) return this.inFlight.request;

    const refreshToken = this.auth.refreshToken();
    if (!refreshToken) return throwError(() => new Error('No refresh token is available.'));

    const request = this.http.post<AuthSession>('/api/auth/refresh', { refreshToken }).pipe(
      map((session) => {
        if (!this.auth.updateSessionIfCurrent(version, session)) {
          throw new Error('Session changed while refreshing.');
        }
        return session.accessToken;
      }),
      catchError((error: unknown) => {
        if (this.auth.clearSessionIfCurrent(version)) {
          void this.router.navigate(['/login'], { queryParams: { reason: 'session' } });
        }
        return throwError(() => error);
      }),
      finalize(() => {
        if (this.inFlight?.request === request) this.inFlight = null;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );

    this.inFlight = { version, request };
    return request;
  }
}
