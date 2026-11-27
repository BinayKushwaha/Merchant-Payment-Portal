import { HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { firstValueFrom, switchMap, throwError } from 'rxjs';
import { routes } from '../../../app.routes';
import { AuthService } from '../../../core/auth/auth.service';
import { authInterceptor } from '../../../core/interceptors/auth.interceptor';
import { mockApiInterceptor } from '../../../core/interceptors/mock-api.interceptor';
import { AssignmentApiService } from '../../admin/assignment-api.service';
import { ApplicationApiService } from '../../../core/services/application-api.service';

describe('application detail and review', () => {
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

  it('does not expose review or reveal controls to sales', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('SALES'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/applications/app-2');
    expect(harness.routeNativeElement?.textContent).toContain('****1234');
    expect(harness.routeNativeElement?.textContent).not.toContain('00001234');
    expect(harness.routeNativeElement?.textContent).not.toContain('Approve');
    expect(harness.routeNativeElement?.textContent).not.toContain('Reveal sensitive information');
  });

  it.each(['reviewer-1', null])(
    'lets admin view an application assigned to %s without review controls',
    async (reviewerId) => {
      await firstValueFrom(TestBed.inject(AuthService).login('ADMIN'));
      await firstValueFrom(TestBed.inject(AssignmentApiService).assign('app-2', reviewerId));
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/applications/app-2');
      const text = harness.routeNativeElement?.textContent;
      expect(text).toContain('Blue Finch Studio');
      expect(text).toContain('Reveal sensitive information');
      expect(text).not.toContain('Review decision');
      expect(text).not.toContain('Approve');
      expect(text).not.toContain('Reject');
    },
  );

  it('allows an assigned reviewer to reveal and reject with a reason', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('REVIEWER'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/applications/app-2');
    const root = harness.routeNativeElement!;
    const button = (label: string) =>
      Array.from(root.querySelectorAll('button')).find(
        (element) => element.textContent?.trim() === label,
      )!;
    button('Reveal sensitive information').click();
    harness.detectChanges();
    expect(root.textContent).toContain('00001234');
    button('Hide sensitive information').click();
    harness.detectChanges();
    expect(root.textContent).not.toContain('00001234');
    button('Reject').click();
    harness.detectChanges();
    expect(root.textContent).toContain('Enter a reason');
    const risk = root.querySelector<HTMLSelectElement>('#riskLevel')!;
    expect(risk.getAttribute('aria-invalid')).toBe('true');
    expect(risk.getAttribute('aria-describedby')).toBe('risk-level-error');
    expect(root.querySelector('#risk-level-error')?.getAttribute('role')).toBe('alert');
    risk.value = 'HIGH';
    risk.dispatchEvent(new Event('change', { bubbles: true }));
    harness.detectChanges();
    expect(risk.getAttribute('aria-invalid')).toBe('false');
    const notes = root.querySelector('textarea')!;
    expect(notes.getAttribute('aria-invalid')).toBe('true');
    expect(notes.getAttribute('aria-describedby')).toBe('review-notes-error');
    expect(root.querySelector('#review-notes-error')?.getAttribute('role')).toBe('alert');
    notes.value = 'Missing information';
    notes.dispatchEvent(new Event('input', { bubbles: true }));
    harness.detectChanges();
    expect(notes.getAttribute('aria-invalid')).toBe('false');
    button('Reject').click();
    harness.detectChanges();
    expect(root.textContent).toContain('REJECTED');
    expect(root.textContent).toContain('Missing information');
    expect(root.textContent).toContain('Risk: HIGH');
    expect(root.textContent).toContain('Reviewer assessment.');
    expect(root.textContent).not.toContain('Approve');
  });

  it('clears revealed information and loads the new application when the route ID changes', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('REVIEWER'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/applications/app-2');
    const reveal = Array.from(harness.routeNativeElement!.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Reveal sensitive information',
    )!;
    reveal.click();
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('00001234');
    await harness.navigateByUrl('/applications/app-3');
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('Meadow Lanterns');
    expect(harness.routeNativeElement?.textContent).not.toContain('00001234');
    await harness.navigateByUrl('/applications/app-4');
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('Unable to load this application');
    expect(harness.routeNativeElement?.textContent).not.toContain('Meadow Lanterns');
  });

  it('removes previously revealed data when review access has been revoked', async () => {
    const auth = TestBed.inject(AuthService);
    await firstValueFrom(auth.login('REVIEWER', 'reviewer-1'));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/applications/app-2');
    const root = harness.routeNativeElement!;
    const button = (label: string) =>
      Array.from(root.querySelectorAll('button')).find(
        (element) => element.textContent?.trim() === label,
      )!;
    button('Reveal sensitive information').click();
    harness.detectChanges();
    expect(root.textContent).toContain('00001234');
    await firstValueFrom(auth.login('ADMIN'));
    await firstValueFrom(TestBed.inject(AssignmentApiService).assign('app-2', 'reviewer-2'));
    await firstValueFrom(auth.login('REVIEWER', 'reviewer-1'));
    const risk = root.querySelector<HTMLSelectElement>('#riskLevel')!;
    risk.value = 'LOW';
    risk.dispatchEvent(new Event('change', { bubbles: true }));
    button('Approve').click();
    harness.detectChanges();
    expect(root.textContent).toContain('Your access to this application has changed');
    expect(root.textContent).not.toContain('00001234');
    expect(root.textContent).not.toContain('Approve');
  });

  it('lets the reviewer refresh when a review response is lost after the server commits', async () => {
    await firstValueFrom(TestBed.inject(AuthService).login('REVIEWER'));
    const api = TestBed.inject(ApplicationApiService);
    const review = api.review.bind(api);
    vi.spyOn(api, 'review').mockImplementation((id, decision, notes, riskLevel) =>
      review(id, decision, notes, riskLevel).pipe(
        switchMap(() => throwError(() => new HttpErrorResponse({ status: 0 }))),
      ),
    );
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/applications/app-2');
    const root = harness.routeNativeElement!;
    const button = (label: string) =>
      Array.from(root.querySelectorAll('button')).find(
        (element) => element.textContent?.trim() === label,
      )!;
    button('Approve').click();
    harness.detectChanges();
    expect(root.textContent).toContain('Select a risk level.');
    expect(root.textContent).toContain('Status: SUBMITTED');
    const risk = root.querySelector<HTMLSelectElement>('#riskLevel')!;
    risk.value = 'MEDIUM';
    risk.dispatchEvent(new Event('change', { bubbles: true }));
    button('Approve').click();
    harness.detectChanges();
    expect(root.textContent).toContain('Review could not be confirmed');
    button('Refresh application').click();
    harness.detectChanges();
    expect(root.textContent).toContain('Status: APPROVED');
    expect(root.textContent).toContain('Risk: MEDIUM');
    expect(root.textContent).not.toContain('Review decision');
  });
});
