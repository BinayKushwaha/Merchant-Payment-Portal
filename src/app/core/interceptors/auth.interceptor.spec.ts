import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { routes } from '../../app.routes';
import { AuthSession } from '../auth/auth.models';
import { AuthService } from '../auth/auth.service';
import { authInterceptor } from './auth.interceptor';

const original: AuthSession = {
  user: { id: 'sales-1', displayName: 'Sales Demo', role: 'SALES' },
  accessToken: 'old-access',
  refreshToken: 'old-refresh',
};
const renewed: AuthSession = { ...original, accessToken: 'new-access', refreshToken: 'new-refresh' };

describe('auth interceptor refresh', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let auth: AuthService;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    const login = firstValueFrom(auth.login('SALES'));
    backend.expectOne('/api/auth/login').flush(original);
    await login;
  });

  afterEach(() => backend.verify());

  it('shares one refresh between concurrent 401s and retries both requests', async () => {
    const first = firstValueFrom(http.get('/api/first'));
    const second = firstValueFrom(http.get('/api/second'));
    const firstRequest = backend.expectOne('/api/first');
    const secondRequest = backend.expectOne('/api/second');
    expect(firstRequest.request.headers.get('Authorization')).toBe('Bearer old-access');
    expect(secondRequest.request.headers.get('Authorization')).toBe('Bearer old-access');
    firstRequest.flush(null, { status: 401, statusText: 'Unauthorized' });
    secondRequest.flush(null, { status: 401, statusText: 'Unauthorized' });

    const refreshRequests = backend.match('/api/auth/refresh');
    expect(refreshRequests).toHaveLength(1);
    expect(refreshRequests[0].request.body).toEqual({ refreshToken: 'old-refresh' });
    expect(refreshRequests[0].request.headers.has('Authorization')).toBe(false);
    refreshRequests[0].flush(renewed);

    const firstRetry = backend.expectOne('/api/first');
    const secondRetry = backend.expectOne('/api/second');
    expect(firstRetry.request.headers.get('Authorization')).toBe('Bearer new-access');
    expect(secondRetry.request.headers.get('Authorization')).toBe('Bearer new-access');
    firstRetry.flush({ result: 1 });
    secondRetry.flush({ result: 2 });
    expect(await first).toEqual({ result: 1 });
    expect(await second).toEqual({ result: 2 });
    expect(auth.refreshToken()).toBe('new-refresh');
  });

  it('retries a late 401 with the new token without refreshing again', async () => {
    const first = firstValueFrom(http.get('/api/first'));
    const late = firstValueFrom(http.get('/api/late'));
    const firstRequest = backend.expectOne('/api/first');
    const lateRequest = backend.expectOne('/api/late');
    firstRequest.flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/auth/refresh').flush(renewed);
    backend.expectOne('/api/first').flush({ ok: true });

    lateRequest.flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectNone('/api/auth/refresh');
    const retry = backend.expectOne('/api/late');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new-access');
    retry.flush({ ok: true });
    await Promise.all([first, late]);
  });

  it('clears the session and propagates a failed refresh to all waiting requests', async () => {
    const first = firstValueFrom(http.get('/api/first'));
    const second = firstValueFrom(http.get('/api/second'));
    const firstFailure = expect(first).rejects.toMatchObject({ status: 401 });
    const secondFailure = expect(second).rejects.toMatchObject({ status: 401 });
    backend.expectOne('/api/first').flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/second').flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });

    await Promise.all([firstFailure, secondFailure]);
    expect(auth.isAuthenticated()).toBe(false);
    backend.expectNone('/api/first');
    backend.expectNone('/api/second');
  });

  it('does not refresh or retry more than once when a retry also fails', async () => {
    const request = firstValueFrom(http.get('/api/first'));
    const failure = expect(request).rejects.toMatchObject({ status: 401 });
    backend.expectOne('/api/first').flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/auth/refresh').flush(renewed);
    backend.expectOne('/api/first').flush(null, { status: 401, statusText: 'Unauthorized' });
    await failure;
    backend.expectNone('/api/auth/refresh');
  });

  it('does not refresh for non-401 errors or attach tokens to other origins', async () => {
    const forbidden = firstValueFrom(http.get('/api/first'));
    const failure = expect(forbidden).rejects.toMatchObject({ status: 403 });
    backend.expectOne('/api/first').flush(null, { status: 403, statusText: 'Forbidden' });
    await failure;
    backend.expectNone('/api/auth/refresh');

    const otherOrigin = firstValueFrom(http.get('https://example.test/data'));
    const externalRequest = backend.expectOne('https://example.test/data');
    expect(externalRequest.request.headers.has('Authorization')).toBe(false);
    externalRequest.flush({ ok: true });
    await otherOrigin;
  });

  it('does not overwrite a newer login when an old refresh finishes', async () => {
    const request = firstValueFrom(http.get('/api/first'));
    const failure = expect(request).rejects.toThrow('Session changed while refreshing.');
    backend.expectOne('/api/first').flush(null, { status: 401, statusText: 'Unauthorized' });
    const refresh = backend.expectOne('/api/auth/refresh');
    const nextSession: AuthSession = {
      user: { id: 'admin-1', displayName: 'Admin Demo', role: 'ADMIN' },
      accessToken: 'admin-access',
      refreshToken: 'admin-refresh',
    };
    const login = firstValueFrom(auth.login('ADMIN'));
    backend.expectOne('/api/auth/login').flush(nextSession);
    await login;
    refresh.flush(renewed);
    await failure;
    expect(auth.user()?.role).toBe('ADMIN');
    expect(auth.accessToken()).toBe('admin-access');
    backend.expectNone('/api/first');
  });

  it('does not restore a session after logout while refresh is in flight', async () => {
    const request = firstValueFrom(http.get('/api/first'));
    const failure = expect(request).rejects.toThrow('Session changed while refreshing.');
    backend.expectOne('/api/first').flush(null, { status: 401, statusText: 'Unauthorized' });
    const refresh = backend.expectOne('/api/auth/refresh');

    const logout = firstValueFrom(auth.logout());
    backend.expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await logout;
    refresh.flush(renewed);
    await failure;
    expect(auth.isAuthenticated()).toBe(false);
    backend.expectNone('/api/first');
  });
});
