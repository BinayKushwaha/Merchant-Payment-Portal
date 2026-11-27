import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { firstValueFrom } from 'rxjs';
import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { mockApiInterceptor } from './core/interceptors/mock-api.interceptor';
import { Role } from './core/models/user.models';
import { ApplicationApiService } from './core/services/application-api.service';

describe('application routes', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([authInterceptor, mockApiInterceptor])),
      ],
    });
  });

  it('redirects an unauthenticated user to sign in', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/');
    expect(harness.routeNativeElement?.querySelector('h2')?.textContent).toContain('Demo sign in');
  });

  it('loads the dashboard inside the shell after signing in', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('SALES'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/');

    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain(
      'Merchant Payment Portal',
    );
    expect(harness.routeNativeElement?.querySelector('h2')?.textContent).toContain('Dashboard');
    expect(harness.routeNativeElement?.textContent).toContain('Northstar Books');
    expect(harness.routeNativeElement?.textContent).not.toContain('Meadow Lanterns');
    expect(harness.routeNativeElement?.querySelector('caption')?.textContent).toContain(
      'Applications',
    );
    expect(
      harness.routeNativeElement?.querySelector('a[aria-label="View Northstar Books"]'),
    ).toBeTruthy();
  });

  it('redirects an unauthenticated admin request to sign in', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin');
    expect(harness.routeNativeElement?.querySelector('h2')?.textContent).toContain('Demo sign in');
  });

  it.each<Role>(['SALES', 'REVIEWER'])('denies %s access to administration', async (role) => {
    await firstValueFrom(TestBed.inject(AuthService).login(role));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin');
    expect(harness.routeNativeElement?.querySelector('h2')?.textContent).toContain('Access denied');
    expect(harness.routeNativeElement?.querySelector('a[href="/admin"]')).toBeNull();
  });

  it('allows administrators to access administration', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('ADMIN'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin');
    expect(harness.routeNativeElement?.querySelector('h2')?.textContent).toContain(
      'Administration',
    );
    expect(harness.routeNativeElement?.querySelector('a[href="/admin"]')).toBeTruthy();
  });

  it('returns to sign-in with a message when session refresh fails', async () => {
    const now = 1_800_000_000_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      await firstValueFrom(TestBed.inject(AuthService).login('SALES'));
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/');
      clock.mockReturnValue(now + 30 * 60 * 1000);

      await expect(
        firstValueFrom(TestBed.inject(ApplicationApiService).list()),
      ).rejects.toMatchObject({
        status: 401,
      });
      await harness.fixture.whenStable();
      harness.detectChanges();
      expect(harness.routeNativeElement?.textContent).toContain(
        'Your session could not be refreshed. Please sign in again.',
      );
    } finally {
      clock.mockRestore();
    }
  });

  it.each<[Role, string, string]>([
    ['SALES', 'Northstar Books', 'Meadow Lanterns'],
    ['REVIEWER', 'Meadow Lanterns', 'Northstar Books'],
    ['ADMIN', 'Amber Kite Works', 'No applications are available'],
  ])('signs in as %s through the form and signs out', async (role, visible, notVisible) => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/login');

    const select = harness.routeNativeElement?.querySelector('select');
    const form = harness.routeNativeElement?.querySelector('form');
    expect(select).toBeTruthy();
    expect(form).toBeTruthy();
    select!.value = role;
    select!.dispatchEvent(new Event('change', { bubbles: true }));
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(harness.routeNativeElement?.textContent).toContain(visible);
    expect(harness.routeNativeElement?.textContent).not.toContain(notVisible);
    expect(harness.routeNativeElement?.textContent).toContain(role);

    const signOut = harness.routeNativeElement?.querySelector('button');
    expect(signOut).toBeTruthy();
    signOut!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(harness.routeNativeElement?.querySelector('h2')?.textContent).toContain('Demo sign in');
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
  });
});
