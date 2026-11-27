import { Component, DestroyRef, HostListener, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApplicationSummary } from '../../core/models/application.models';
import { Page } from '../../core/models/pagination.models';
import { User } from '../../core/models/user.models';
import { ApplicationApiService } from '../../core/services/application-api.service';
import { AssignmentApiService } from './assignment-api.service';

@Component({
  selector: 'app-admin',
  imports: [RouterLink],
  templateUrl: './admin.html',
})
export class Admin {
  private readonly applications = inject(ApplicationApiService);
  private readonly assignments = inject(AssignmentApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly page = signal<Page<ApplicationSummary> | null>(null);
  readonly reviewers = signal<User[]>([]);
  readonly pageNumber = signal(1);
  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);

  constructor() {
    this.load();
  }

  load(): void {
    if (this.loading() || this.busy()) return;
    this.loading.set(true);
    this.loadFailed.set(false);
    this.error.set(null);
    this.message.set(null);
    forkJoin({
      page: this.applications.list({
        page: this.pageNumber(),
        pageSize: 10,
        search: '',
        status: '',
        sortBy: 'businessName',
        direction: 'asc',
      }),
      reviewers: this.assignments.reviewers(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ page, reviewers }) => {
          this.page.set(page);
          this.reviewers.set(reviewers);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
          this.error.set('Unable to load assignments. Please try again.');
        },
      });
  }

  changePage(page: number): void {
    if (this.loading() || this.busy()) return;
    this.pageNumber.set(page);
    this.load();
  }

  save(application: ApplicationSummary, reviewerId: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    this.assignments
      .assign(application.id, reviewerId || null)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.page.update(
            (page) =>
              page && {
                ...page,
                items: page.items.map((item) => (item.id === updated.id ? updated : item)),
              },
          );
          this.busy.set(false);
          this.error.set(null);
          this.message.set(`Assignment updated for ${updated.businessName}.`);
        },
        error: () => {
          this.busy.set(false);
          this.error.set(
            'Assignment update could not be confirmed. Reload assignments to check or retry.',
          );
        },
      });
  }

  canLeave(): boolean {
    if (!this.busy()) return true;
    this.error.set('Please wait for the assignment to finish saving.');
    return false;
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.busy()) event.preventDefault();
  }
}
