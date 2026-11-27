import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { tap } from 'rxjs';
import { Role } from '../models/user.models';
import { AuthSession } from './auth.models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly session = signal<AuthSession | null>(null);
  private version = 0;

  readonly user = computed(() => this.session()?.user ?? null);
  readonly accessToken = computed(() => this.session()?.accessToken ?? null);
  readonly refreshToken = computed(() => this.session()?.refreshToken ?? null);
  readonly isAuthenticated = computed(() => this.session() !== null);

  get sessionVersion(): number {
    return this.version;
  }

  login(role: Role, reviewerId?: string) {
    return this.http
      .post<AuthSession>('/api/auth/login', {
        role,
        ...(reviewerId !== undefined ? { reviewerId } : {}),
      })
      .pipe(
        tap((session) => {
          this.version++;
          this.session.set(session);
        }),
      );
  }

  logout() {
    const version = this.version;
    return this.http
      .post<void>('/api/auth/logout', {})
      .pipe(tap(() => this.clearSessionIfCurrent(version)));
  }

  updateSessionIfCurrent(version: number, session: AuthSession): boolean {
    if (version !== this.version || !this.isAuthenticated()) return false;
    this.session.set(session);
    return true;
  }

  clearSessionIfCurrent(version: number): boolean {
    if (version !== this.version || !this.isAuthenticated()) return false;
    this.version++;
    this.session.set(null);
    return true;
  }
}
