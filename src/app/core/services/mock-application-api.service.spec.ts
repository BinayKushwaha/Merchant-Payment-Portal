import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { routes } from '../../app.routes';
import { AuthService } from '../auth/auth.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { mockApiInterceptor } from '../interceptors/mock-api.interceptor';
import { ApplicationDraftData } from '../models/application.models';
import { ApplicationApiService } from './application-api.service';
import { AssignmentApiService } from '../../features/admin/assignment-api.service';

const draft: ApplicationDraftData = {
  business: { legalName: 'Fictional Bakery', registrationNumber: 'DEMO-123' },
  owner: {
    firstName: 'Demo',
    lastName: 'Owner',
    email: 'demo@example.test',
    phone: '5550100100',
    nationalId: 'DEMO1234',
  },
  banking: {
    bankName: 'Example Bank',
    accountHolderName: 'Fictional Bakery',
    accountNumber: '00001234',
    routingNumber: '000123456',
  },
};

describe('mock application workflows', () => {
  let auth: AuthService;
  let api: ApplicationApiService;
  let http: HttpClient;

  beforeEach(() => {
    sessionStorage.removeItem('merchant-portal-demo-applications-v1');
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([authInterceptor, mockApiInterceptor])),
      ],
    });
    auth = TestBed.inject(AuthService);
    api = TestBed.inject(ApplicationApiService);
    http = TestBed.inject(HttpClient);
  });

  afterEach(() => sessionStorage.removeItem('merchant-portal-demo-applications-v1'));

  it('saves a draft, submits it, and permits only its assigned reviewer to review', async () => {
    await firstValueFrom(auth.login('SALES'));
    const application = await firstValueFrom(api.createDraft());
    await expect(firstValueFrom(api.submit(application.id))).rejects.toMatchObject({ status: 400 });
    await firstValueFrom(api.saveDraft(application.id, draft));
    expect(await firstValueFrom(api.getDraft(application.id))).toEqual(draft);

    const submitted = await firstValueFrom(api.submit(application.id));
    expect(submitted.status).toBe('SUBMITTED');
    expect(submitted.assignedReviewerId).toBeNull();
    await expect(firstValueFrom(api.getDraft(application.id))).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      firstValueFrom(api.review(application.id, 'APPROVED', '', 'LOW')),
    ).rejects.toMatchObject({ status: 403 });
    await expect(firstValueFrom(api.getSensitiveData(application.id))).rejects.toMatchObject({
      status: 403,
    });
    await firstValueFrom(auth.logout());

    await firstValueFrom(auth.login('REVIEWER'));
    await expect(firstValueFrom(api.getDetail(application.id))).rejects.toMatchObject({
      status: 403,
    });
    await firstValueFrom(auth.logout());
    await firstValueFrom(auth.login('ADMIN'));
    await expect(
      firstValueFrom(api.review(application.id, 'APPROVED', '', 'LOW')),
    ).rejects.toMatchObject({ status: 403 });
    await firstValueFrom(TestBed.inject(AssignmentApiService).assign(application.id, 'reviewer-1'));
    await expect(
      firstValueFrom(api.review(application.id, 'REJECTED', 'Not eligible', 'HIGH')),
    ).rejects.toMatchObject({ status: 403 });
    const assigned = await firstValueFrom(api.getDetail(application.id));
    expect(assigned.status).toBe('SUBMITTED');
    expect(assigned.reviews).toEqual([]);
    await firstValueFrom(auth.logout());
    await firstValueFrom(auth.login('REVIEWER'));
    const detail = await firstValueFrom(api.getDetail(application.id));
    expect(detail.riskHistory).toEqual([]);
    expect(detail.banking.accountNumberMasked).toBe('****1234');
    expect(JSON.stringify(detail)).not.toContain('00001234');
    expect((await firstValueFrom(api.getSensitiveData(application.id))).accountNumber).toBe(
      '00001234',
    );
    await expect(
      firstValueFrom(api.review(application.id, 'REJECTED', ' ', 'HIGH')),
    ).rejects.toMatchObject({ status: 400 });
    const url = `/api/applications/${application.id}/review`;
    await expect(
      firstValueFrom(http.post(url, { decision: 'APPROVED', notes: '' })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      firstValueFrom(http.post(url, { decision: 'APPROVED', notes: '', riskLevel: 'INVALID' })),
    ).rejects.toMatchObject({ status: 400 });
    const reviewed = await firstValueFrom(
      api.review(application.id, 'APPROVED', 'Looks good', 'MEDIUM'),
    );
    expect(reviewed.status).toBe('APPROVED');
    expect(reviewed.reviews[0].reviewerId).toBe('reviewer-1');
    expect(reviewed.reviews[0].riskLevel).toBe('MEDIUM');
    expect(reviewed.riskHistory).toEqual([
      expect.objectContaining({ level: 'MEDIUM', reviewerId: 'reviewer-1' }),
    ]);
    expect((await firstValueFrom(api.getDetail(application.id))).riskHistory).toEqual(
      reviewed.riskHistory,
    );
    await expect(
      firstValueFrom(api.review(application.id, 'APPROVED', '', 'LOW')),
    ).rejects.toMatchObject({
      status: 409,
    });
    await expect(firstValueFrom(api.getDetail('app-4'))).rejects.toMatchObject({ status: 403 });
  });

  it('only lets admins assign valid reviewers to applications awaiting review', async () => {
    const assignments = TestBed.inject(AssignmentApiService);
    await expect(firstValueFrom(auth.login('REVIEWER', 'invalid'))).rejects.toMatchObject({
      status: 400,
    });
    await firstValueFrom(auth.login('SALES'));
    await expect(firstValueFrom(assignments.reviewers())).rejects.toMatchObject({ status: 403 });
    await expect(firstValueFrom(assignments.assign('app-2', 'reviewer-2'))).rejects.toMatchObject({
      status: 403,
    });
    await firstValueFrom(auth.logout());

    await firstValueFrom(auth.login('REVIEWER'));
    await expect(firstValueFrom(assignments.assign('app-2', 'reviewer-2'))).rejects.toMatchObject({
      status: 403,
    });
    await firstValueFrom(auth.logout());

    await firstValueFrom(auth.login('ADMIN'));
    expect((await firstValueFrom(assignments.reviewers())).map((reviewer) => reviewer.id)).toEqual([
      'reviewer-1',
      'reviewer-2',
    ]);
    await expect(firstValueFrom(assignments.assign('app-1', 'reviewer-1'))).rejects.toMatchObject({
      status: 409,
    });
    await expect(firstValueFrom(assignments.assign('app-4', 'reviewer-1'))).rejects.toMatchObject({
      status: 409,
    });
    await expect(firstValueFrom(assignments.assign('app-2', 'invalid'))).rejects.toMatchObject({
      status: 400,
    });
    expect(
      (await firstValueFrom(assignments.assign('app-2', 'reviewer-2'))).assignedReviewerId,
    ).toBe('reviewer-2');
    await firstValueFrom(auth.logout());

    await firstValueFrom(auth.login('REVIEWER', 'reviewer-1'));
    await expect(firstValueFrom(api.getDetail('app-2'))).rejects.toMatchObject({ status: 403 });
    await expect(firstValueFrom(api.getSensitiveData('app-2'))).rejects.toMatchObject({
      status: 403,
    });
    await expect(firstValueFrom(api.review('app-2', 'APPROVED', '', 'LOW'))).rejects.toMatchObject({
      status: 403,
    });
    await firstValueFrom(auth.logout());
    await firstValueFrom(auth.login('REVIEWER', 'reviewer-2'));
    expect((await firstValueFrom(api.getDetail('app-2'))).assignedReviewerId).toBe('reviewer-2');
    await firstValueFrom(auth.logout());
    await firstValueFrom(auth.login('ADMIN'));
    expect((await firstValueFrom(assignments.assign('app-2', null))).assignedReviewerId).toBeNull();
    await firstValueFrom(auth.logout());
    await firstValueFrom(auth.login('REVIEWER', 'reviewer-2'));
    await expect(firstValueFrom(api.getDetail('app-2'))).rejects.toMatchObject({ status: 403 });
  });

  it('continues to load reviews saved before risk levels were added', async () => {
    await firstValueFrom(auth.login('ADMIN'));
    await firstValueFrom(TestBed.inject(AssignmentApiService).assign('app-2', 'reviewer-1'));
    const stored: { id: string; reviews: unknown[] }[] = JSON.parse(
      sessionStorage.getItem('merchant-portal-demo-applications-v1')!,
    );
    stored
      .find((application) => application.id === 'app-2')!
      .reviews.push({
        decision: 'APPROVED',
        reviewerId: 'reviewer-1',
        notes: 'Earlier decision',
        reviewedAt: '2026-01-11T09:00:00Z',
      });
    sessionStorage.setItem('merchant-portal-demo-applications-v1', JSON.stringify(stored));
    const detail = await firstValueFrom(api.getDetail('app-2'));
    expect(detail.reviews[0]).toMatchObject({ notes: 'Earlier decision' });
    expect(detail.reviews[0].riskLevel).toBeUndefined();
  });

  it('rejects unauthorized draft reads and edits even when callers bypass the UI', async () => {
    await firstValueFrom(auth.login('REVIEWER'));
    await expect(firstValueFrom(api.getDraft('app-1'))).rejects.toMatchObject({ status: 403 });
    await expect(firstValueFrom(api.saveDraft('app-1', draft))).rejects.toMatchObject({
      status: 403,
    });
    await firstValueFrom(auth.logout());
    await firstValueFrom(auth.login('SALES'));
    await expect(firstValueFrom(api.getDraft('app-3'))).rejects.toMatchObject({ status: 403 });
    await expect(firstValueFrom(api.saveDraft('app-3', draft))).rejects.toMatchObject({
      status: 403,
    });
    await expect(firstValueFrom(api.saveDraft('app-2', draft))).rejects.toMatchObject({
      status: 409,
    });
  });

  it('preserves the last saved draft when storage fails', async () => {
    await firstValueFrom(auth.login('SALES'));
    const application = await firstValueFrom(api.createDraft());
    await firstValueFrom(api.saveDraft(application.id, draft));
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    try {
      await expect(
        firstValueFrom(
          api.saveDraft(application.id, {
            ...draft,
            business: { ...draft.business, legalName: 'Unsaved name' },
          }),
        ),
      ).rejects.toMatchObject({ status: 503 });
    } finally {
      storage.mockRestore();
    }
    expect(await firstValueFrom(api.getDraft(application.id))).toEqual(draft);
  });

  it('persists saved drafts in the tab and refuses unauthorized edits and reveals', async () => {
    await firstValueFrom(auth.login('SALES'));
    const application = await firstValueFrom(api.createDraft());
    await firstValueFrom(api.saveDraft(application.id, draft));
    await firstValueFrom(auth.logout());
    await firstValueFrom(auth.login('SALES'));
    expect((await firstValueFrom(api.getDraft(application.id))).business.legalName).toBe(
      'Fictional Bakery',
    );
    await firstValueFrom(auth.logout());
    await firstValueFrom(auth.login('ADMIN'));
    await expect(firstValueFrom(api.saveDraft(application.id, draft))).rejects.toMatchObject({
      status: 403,
    });
    expect((await firstValueFrom(api.getSensitiveData(application.id))).nationalId).toBe(
      'DEMO1234',
    );
  });

  it('filters, sorts and paginates only visible records', async () => {
    await firstValueFrom(auth.login('ADMIN'));
    const page = await firstValueFrom(
      api.list({
        page: 1,
        pageSize: 1,
        search: '',
        status: 'SUBMITTED',
        sortBy: 'businessName',
        direction: 'asc',
      }),
    );
    expect(page.totalItems).toBe(1);
    expect(page.items[0].id).toBe('app-2');
    await expect(
      firstValueFrom(http.get('/api/applications', { params: { status: 'INVALID' } })),
    ).rejects.toMatchObject({ status: 400 });
  });
});
