import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { routes } from '../../app.routes';
import { AuthService } from '../auth/auth.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { mockApiInterceptor } from '../interceptors/mock-api.interceptor';
import { Role } from '../models/user.models';
import { ApplicationApiService } from './application-api.service';

describe('mock API and authentication', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([authInterceptor, mockApiInterceptor])),
      ],
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it.each<[Role, string[]]>([
    ['SALES', ['app-1', 'app-2']],
    ['REVIEWER', ['app-2', 'app-3']],
    ['ADMIN', ['app-1', 'app-2', 'app-3', 'app-4']],
  ])('signs in %s and returns only its visible applications', async (role, expectedIds) => {
    const auth = TestBed.inject(AuthService);
    await firstValueFrom(auth.login(role));

    expect(auth.user()?.role).toBe(role);
    const page = await firstValueFrom(TestBed.inject(ApplicationApiService).list());
    expect(page.items.map((item) => item.id)).toEqual(expectedIds);
    expect(page.totalItems).toBe(expectedIds.length);
  });

  it('rejects invalid roles and requests without a valid session', async () => {
    const http = TestBed.inject(HttpClient);
    await expect(firstValueFrom(http.post('/api/auth/login', { role: 'UNKNOWN' }))).rejects.toMatchObject({
      status: 400,
    });
    await expect(firstValueFrom(http.get('/api/applications'))).rejects.toMatchObject({ status: 401 });
    await expect(
      firstValueFrom(http.get('/api/applications', { headers: { Authorization: 'Bearer invalid' } })),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('revokes the token and clears the session on logout', async () => {
    const auth = TestBed.inject(AuthService);
    const http = TestBed.inject(HttpClient);
    const session = await firstValueFrom(auth.login('ADMIN'));
    await firstValueFrom(auth.logout());

    expect(auth.isAuthenticated()).toBe(false);
    await expect(
      firstValueFrom(
        http.get('/api/applications', { headers: { Authorization: `Bearer ${session.accessToken}` } }),
      ),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      firstValueFrom(http.post('/api/auth/refresh', { refreshToken: session.refreshToken })),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('refreshes an expired access token and rotates the refresh token', async () => {
    const now = 1_800_000_000_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const auth = TestBed.inject(AuthService);
    const http = TestBed.inject(HttpClient);
    const session = await firstValueFrom(auth.login('REVIEWER'));
    clock.mockReturnValue(now + 5 * 60 * 1000);

    const page = await firstValueFrom(TestBed.inject(ApplicationApiService).list());
    expect(page.items.map((item) => item.id)).toEqual(['app-2', 'app-3']);
    expect(auth.accessToken()).not.toBe(session.accessToken);
    expect(auth.refreshToken()).not.toBe(session.refreshToken);
    await expect(
      firstValueFrom(http.post('/api/auth/refresh', { refreshToken: session.refreshToken })),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('clears the session when the refresh token has expired', async () => {
    const now = 1_800_000_000_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const auth = TestBed.inject(AuthService);
    await firstValueFrom(auth.login('SALES'));
    clock.mockReturnValue(now + 30 * 60 * 1000);

    await expect(firstValueFrom(TestBed.inject(ApplicationApiService).list())).rejects.toMatchObject({
      status: 401,
    });
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('refreshes an expired access token before revoking the session on logout', async () => {
    const now = 1_800_000_000_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const auth = TestBed.inject(AuthService);
    await firstValueFrom(auth.login('SALES'));
    clock.mockReturnValue(now + 5 * 60 * 1000);

    await firstValueFrom(auth.logout());
    expect(auth.isAuthenticated()).toBe(false);
    await expect(firstValueFrom(TestBed.inject(ApplicationApiService).list())).rejects.toMatchObject({
      status: 401,
    });
  });

  it('paginates visible results and rejects invalid pagination', async () => {
    const auth = TestBed.inject(AuthService);
    const http = TestBed.inject(HttpClient);
    await firstValueFrom(auth.login('ADMIN'));

    const page = await firstValueFrom(
      http.get<{ items: { id: string }[]; totalItems: number }>('/api/applications', {
        params: { page: 2, pageSize: 2 },
      }),
    );
    expect(page.items.map((item) => item.id)).toEqual(['app-3', 'app-4']);
    expect(page.totalItems).toBe(4);
    await expect(
      firstValueFrom(http.get('/api/applications', { params: { page: 0 } })),
    ).rejects.toMatchObject({ status: 400 });
  });
});
