import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ApplicationSummary } from '../../core/models/application.models';
import { Page } from '../../core/models/pagination.models';
import { ApplicationApiService } from '../../core/services/application-api.service';
import { Dashboard } from './dashboard';

describe('dashboard', () => {
  const pending = new Subject<Page<ApplicationSummary>>();
  const api = { list: vi.fn(), createDraft: vi.fn() };

  beforeEach(() => {
    vi.useFakeTimers();
    api.list
      .mockReset()
      .mockReturnValueOnce(pending)
      .mockReturnValue(
        of({
          items: [],
          page: 1,
          pageSize: 2,
          totalItems: 0,
        }),
      );
    TestBed.configureTestingModule({
      imports: [Dashboard],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: () => ({ id: 'admin-1', role: 'ADMIN' }) } },
        { provide: ApplicationApiService, useValue: api },
      ],
    });
  });

  afterEach(() => vi.useRealTimers());

  it('shows loading and errors, retries, and sends filter and pagination state', () => {
    const component = TestBed.createComponent(Dashboard).componentInstance;
    expect(component.loading()).toBe(true);
    pending.error(new Error('Unavailable'));
    expect(component.loading()).toBe(false);
    expect(component.error()).toContain('Unable to load');
    component.load();
    expect(component.error()).toBeNull();
    component.changePage(2);
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, pageSize: 2 }));
    component.filters.controls.status.setValue('SUBMITTED');
    component.filters.controls.search.setValue('Blue');
    vi.advanceTimersByTime(300);
    expect(api.list).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 1,
        status: 'SUBMITTED',
        search: 'Blue',
      }),
    );
  });
});
