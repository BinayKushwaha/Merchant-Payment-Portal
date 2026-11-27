import { HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { firstValueFrom, switchMap, throwError } from 'rxjs';
import { routes } from '../../../app.routes';
import { AuthService } from '../../../core/auth/auth.service';
import { authInterceptor } from '../../../core/interceptors/auth.interceptor';
import { mockApiInterceptor } from '../../../core/interceptors/mock-api.interceptor';
import { ApplicationApiService } from '../../../core/services/application-api.service';

describe('merchant application flow', () => {
  beforeEach(() => {
    sessionStorage.removeItem('merchant-portal-demo-applications-v1');
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([authInterceptor, mockApiInterceptor])),
      ],
    });
  });

  afterEach(() => {
    sessionStorage.removeItem('merchant-portal-demo-applications-v1');
    vi.restoreAllMocks();
  });

  it('creates and submits an application through the wizard', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('SALES'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/');
    const button = (label: string) =>
      Array.from(harness.routeNativeElement!.querySelectorAll('button')).find(
        (element) => element.textContent?.trim() === label,
      )!;
    const fill = (id: string, value: string) => {
      const input = harness.routeNativeElement!.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    button('Create application').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    fill('legalName', 'Demo Bakery');
    fill('registrationNumber', 'DEMO-123');
    button('Next').click();
    harness.detectChanges();
    fill('firstName', 'Demo');
    fill('lastName', 'Owner');
    fill('email', 'demo@example.test');
    fill('phone', '5550100100');
    fill('nationalId', 'DEMO1234');
    button('Next').click();
    harness.detectChanges();
    fill('bankName', 'Demo Bank');
    fill('accountHolderName', 'Demo Bakery');
    fill('accountNumber', '00001234');
    fill('confirmAccountNumber', '00001234');
    fill('routingNumber', '000123456');
    button('Next').click();
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('Review application');
    button('Submit application').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('Status: SUBMITTED');
    expect(harness.routeNativeElement?.textContent).toContain('****1234');
  });

  it('does not sign out when the user chooses to keep unsaved changes', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('SALES'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/applications/app-1/edit');
    const input = harness.routeNativeElement!.querySelector<HTMLInputElement>('#legalName')!;
    input.value = 'Unsaved name';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const signOut = Array.from(harness.routeNativeElement!.querySelectorAll('button')).find(
      (element) => element.textContent?.trim() === 'Sign out',
    )!;
    signOut.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(true);
    expect(harness.routeNativeElement?.querySelector<HTMLInputElement>('#legalName')?.value).toBe(
      'Unsaved name',
    );
  });

  it('protects unsaved changes and loads the correct draft when the route ID changes', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('SALES'));
    const api = TestBed.inject(ApplicationApiService);
    const other = await firstValueFrom(api.createDraft());
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/applications/app-1/edit');
    const input = harness.routeNativeElement!.querySelector<HTMLInputElement>('#legalName')!;
    input.value = 'Unsaved name';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    await harness.navigateByUrl(`/applications/${other.id}/edit`);
    expect(confirm).toHaveBeenCalled();
    expect(harness.routeNativeElement?.querySelector<HTMLInputElement>('#legalName')?.value).toBe(
      'Unsaved name',
    );

    await harness.navigateByUrl(`/applications/${other.id}/edit`);
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector<HTMLInputElement>('#legalName')?.value).toBe(
      '',
    );
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect((await firstValueFrom(api.getDraft(other.id))).business.legalName).toBeUndefined();
    expect((await firstValueFrom(api.getDraft('app-1'))).business.legalName).toBe(
      'Northstar Books',
    );
  });

  it('connects validation errors to the corresponding input', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('SALES'));
    const draft = await firstValueFrom(TestBed.inject(ApplicationApiService).createDraft());
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/applications/${draft.id}/edit`);
    const root = harness.routeNativeElement!;
    const next = Array.from(root.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Next',
    )!;
    next.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const input = root.querySelector<HTMLInputElement>('#legalName')!;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('legalNameError');
    expect(root.querySelector('#legalNameError')?.getAttribute('role')).toBe('alert');
    expect(input.ownerDocument.activeElement).toBe(input);

    input.value = 'Demo Bakery';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const registration = root.querySelector<HTMLInputElement>('#registrationNumber')!;
    registration.value = 'DEMO-123';
    registration.dispatchEvent(new Event('input', { bubbles: true }));
    next.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const heading = root.querySelector<HTMLElement>('[role="status"][tabindex="-1"]')!;
    expect(heading.textContent).toContain('Step 2');
    expect(heading.ownerDocument.activeElement).toBe(heading);
  });

  it('lets the user check status when a submission response is lost after commit', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('SALES'));
    const api = TestBed.inject(ApplicationApiService);
    const submit = api.submit.bind(api);
    vi.spyOn(api, 'submit').mockImplementation((id) =>
      submit(id).pipe(switchMap(() => throwError(() => new HttpErrorResponse({ status: 0 })))),
    );
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/applications/app-1/edit');
    const button = (label: string) =>
      Array.from(harness.routeNativeElement!.querySelectorAll('button')).find(
        (element) => element.textContent?.trim() === label,
      )!;
    for (let step = 0; step < 3; step++) {
      button('Next').click();
      harness.detectChanges();
    }
    button('Submit application').click();
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('submission could not be confirmed');
    const back = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('a[href="/"]')!;
    back.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('SUBMITTED');
    expect((await firstValueFrom(api.getDetail('app-1'))).status).toBe('SUBMITTED');
  });
});
