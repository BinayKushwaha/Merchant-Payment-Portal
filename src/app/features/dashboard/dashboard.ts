import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { EMPTY, Subject, catchError, debounceTime, startWith, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { hasPermission } from '../../core/authorization/permissions';
import {
  ApplicationListQuery,
  ApplicationStatus,
  ApplicationSummary,
} from '../../core/models/application.models';
import { Page } from '../../core/models/pagination.models';
import { ApplicationApiService } from '../../core/services/application-api.service';

@Component({
  selector: 'app-dashboard',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './dashboard.html',
})
export class Dashboard {
  private readonly api = inject(ApplicationApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly requests = new Subject<void>();

  readonly canCreate = hasPermission(this.auth.user()!.role, 'APPLICATION_CREATE');
  readonly filters = new FormGroup({
    search: new FormControl('', { nonNullable: true }),
    status: new FormControl<ApplicationStatus | ''>('', { nonNullable: true }),
    sortBy: new FormControl<ApplicationListQuery['sortBy']>('businessName', { nonNullable: true }),
    direction: new FormControl<ApplicationListQuery['direction']>('asc', { nonNullable: true }),
  });
  readonly page = signal<Page<ApplicationSummary> | null>(null);
  readonly pageNumber = signal(1);
  readonly loading = signal(false);
  readonly creating = signal(false);
  readonly error = signal<string | null>(null);
  readonly createError = signal<string | null>(null);

  constructor() {
    this.requests
      .pipe(
        startWith(undefined),
        switchMap(() => {
          this.loading.set(true);
          this.error.set(null);
          return this.api
            .list({ ...this.filters.getRawValue(), page: this.pageNumber(), pageSize: 2 })
            .pipe(
              catchError(() => {
                this.error.set('Unable to load applications. Please try again.');
                this.loading.set(false);
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => {
        this.page.set(page);
        this.loading.set(false);
      });

    this.filters.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.pageNumber.set(1);
        this.load();
      });
  }

  load(): void {
    this.requests.next();
  }

  changePage(page: number): void {
    this.pageNumber.set(page);
    this.load();
  }

  create(): void {
    if (this.creating()) return;
    this.creating.set(true);
    this.createError.set(null);
    this.api
      .createDraft()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (draft) => {
          this.creating.set(false);
          void this.router.navigate(['/applications', draft.id, 'edit']);
        },
        error: () => {
          this.creating.set(false);
          this.createError.set('Unable to create a draft. Please try again.');
        },
      });
  }
}
