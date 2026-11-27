import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { firstValueFrom } from 'rxjs';
import { routes } from '../../app.routes';
import { AuthService } from '../../core/auth/auth.service';
import { authInterceptor } from '../../core/interceptors/auth.interceptor';
import { mockApiInterceptor } from '../../core/interceptors/mock-api.interceptor';
import { ApplicationApiService } from '../../core/services/application-api.service';
import { Admin } from './admin';

describe('admin assignment management', () => {
  beforeEach(() => {
    sessionStorage.removeItem('merchant-portal-demo-applications-v1');
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([authInterceptor, mockApiInterceptor])),
      ],
    });
  });

  afterEach(() => sessionStorage.removeItem('merchant-portal-demo-applications-v1'));

  it('reassigns and unassigns applications using the administration page', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('ADMIN'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin');
    const root = harness.routeNativeElement!;
    const select = root.querySelector<HTMLSelectElement>(
      'select[aria-label="Reviewer for Blue Finch Studio"]',
    )!;
    const save = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Save assignment for Blue Finch Studio"]',
    )!;
    expect(select.value).toBe('reviewer-1');
    select.value = 'reviewer-2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    save.click();
    harness.detectChanges();
    expect(root.textContent).toContain('Assignment updated for Blue Finch Studio.');
    expect(
      (await firstValueFrom(TestBed.inject(ApplicationApiService).getDetail('app-2')))
        .assignedReviewerId,
    ).toBe('reviewer-2');
    expect(select.value).toBe('reviewer-2');
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    save.click();
    harness.detectChanges();
    expect(
      (await firstValueFrom(TestBed.inject(ApplicationApiService).getDetail('app-2')))
        .assignedReviewerId,
    ).toBeNull();
    expect(select.value).toBe('');
    expect(root.querySelector('select[aria-label="Reviewer for Northstar Books"]')).toBeNull();
  });

  it('lets the second demo reviewer sign in and see only their own assignments', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/login');
    const role = harness.routeNativeElement!.querySelector<HTMLSelectElement>('#role')!;
    role.value = 'REVIEWER';
    role.dispatchEvent(new Event('change', { bubbles: true }));
    harness.detectChanges();
    const reviewer = harness.routeNativeElement!.querySelector<HTMLSelectElement>('#reviewerId')!;
    reviewer.value = 'reviewer-2';
    reviewer.dispatchEvent(new Event('change', { bubbles: true }));
    harness
      .routeNativeElement!.querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(TestBed.inject(AuthService).user()?.id).toBe('reviewer-2');
    expect(harness.routeNativeElement?.textContent).toContain('Amber Kite Works');
    expect(harness.routeNativeElement?.textContent).not.toContain('Blue Finch Studio');
  });

  it('assigns a newly submitted application and makes it reviewable by the selected reviewer', async () => {
    const auth = TestBed.inject(AuthService);
    const applications = TestBed.inject(ApplicationApiService);
    await firstValueFrom(auth.login('SALES'));
    const draft = await firstValueFrom(applications.createDraft());
    await firstValueFrom(
      applications.saveDraft(draft.id, {
        business: { legalName: 'Demo Bakery', registrationNumber: 'DEMO-123' },
        owner: {
          firstName: 'Demo',
          lastName: 'Owner',
          email: 'demo@example.test',
          phone: '5550100100',
          nationalId: 'DEMO1234',
        },
        banking: {
          bankName: 'Demo Bank',
          accountHolderName: 'Demo Bakery',
          accountNumber: '00001234',
          routingNumber: '000123456',
        },
      }),
    );
    expect((await firstValueFrom(applications.submit(draft.id))).assignedReviewerId).toBeNull();
    await firstValueFrom(auth.logout());
    await firstValueFrom(auth.login('ADMIN'));

    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin');
    const root = harness.routeNativeElement!;
    const select = root.querySelector<HTMLSelectElement>(
      'select[aria-label="Reviewer for Demo Bakery"]',
    )!;
    select.value = 'reviewer-2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    root
      .querySelector<HTMLButtonElement>('button[aria-label="Save assignment for Demo Bakery"]')!
      .click();
    harness.detectChanges();
    expect(root.textContent).toContain('Assignment updated for Demo Bakery.');

    await firstValueFrom(auth.logout());
    await firstValueFrom(auth.login('REVIEWER', 'reviewer-2'));
    await harness.navigateByUrl(`/applications/${draft.id}`);
    expect(harness.routeNativeElement?.textContent).toContain('Approve');
    const risk = harness.routeNativeElement!.querySelector<HTMLSelectElement>('#riskLevel')!;
    risk.value = 'LOW';
    risk.dispatchEvent(new Event('change', { bubbles: true }));
    const approve = Array.from(harness.routeNativeElement!.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Approve',
    )!;
    approve.click();
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('Status: APPROVED');
  });

  it('reports an assignment save failure and allows retry', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('ADMIN'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin');
    const root = harness.routeNativeElement!;
    const select = root.querySelector<HTMLSelectElement>(
      'select[aria-label="Reviewer for Blue Finch Studio"]',
    )!;
    const save = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Save assignment for Blue Finch Studio"]',
    )!;
    select.value = 'reviewer-2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    try {
      save.click();
      harness.detectChanges();
      expect(root.textContent).toContain('Assignment update could not be confirmed');
      expect(select.value).toBe('reviewer-2');
    } finally {
      storage.mockRestore();
    }
    save.click();
    harness.detectChanges();
    expect(root.textContent).toContain('Assignment updated for Blue Finch Studio.');
  });

  it('prevents navigation while an assignment is saving', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('ADMIN'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin');
    const admin: Admin = harness.fixture.debugElement.query(By.directive(Admin)).componentInstance;
    admin.busy.set(true);
    await harness.navigateByUrl('/');
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain(
      'Please wait for the assignment to finish saving.',
    );
    admin.busy.set(false);
    await harness.navigateByUrl('/');
    expect(harness.routeNativeElement?.textContent).toContain('Dashboard');
  });
});
