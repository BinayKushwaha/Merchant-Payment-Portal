import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, distinctUntilChanged, map, takeUntil } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { hasPermission } from '../../../core/authorization/permissions';
import {
  ApplicationDetail,
  RiskLevel,
  SensitiveApplicationData,
} from '../../../core/models/application.models';
import { ApplicationApiService } from '../../../core/services/application-api.service';

@Component({
  selector: 'app-application-detail',
  imports: [DatePipe, ReactiveFormsModule, RouterLink],
  templateUrl: './application-detail.html',
})
export class ApplicationDetailPage {
  private readonly api = inject(ApplicationApiService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly routeChanged = new Subject<void>();
  private id = '';
  readonly detail = signal<ApplicationDetail | null>(null);
  readonly sensitive = signal<SensitiveApplicationData | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly actionMessage = signal<string | null>(null);
  readonly busy = signal(false);
  readonly notesRequired = signal(false);
  readonly riskRequired = signal(false);
  readonly notes = new FormControl('', { nonNullable: true });
  readonly riskLevel = new FormControl<RiskLevel | ''>('', { nonNullable: true });

  readonly canEdit = computed(() => {
    const user = this.auth.user();
    const detail = this.detail();
    return (
      !!user &&
      !!detail &&
      hasPermission(user.role, 'APPLICATION_EDIT') &&
      detail.createdById === user.id &&
      detail.status === 'DRAFT'
    );
  });
  readonly canReveal = computed(() => {
    const user = this.auth.user();
    return !!user && hasPermission(user.role, 'SENSITIVE_DATA_REVEAL');
  });
  readonly canReview = computed(() => {
    const user = this.auth.user();
    const detail = this.detail();
    return (
      !!user &&
      !!detail &&
      hasPermission(user.role, 'APPLICATION_REVIEW') &&
      detail.assignedReviewerId === user.id &&
      (detail.status === 'SUBMITTED' || detail.status === 'IN_REVIEW')
    );
  });

  constructor() {
    this.route.paramMap
      .pipe(
        map((params) => params.get('id') ?? ''),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((id) => {
        this.id = id;
        this.routeChanged.next();
        this.busy.set(false);
        this.actionError.set(null);
        this.actionMessage.set(null);
        this.notesRequired.set(false);
        this.riskRequired.set(false);
        this.notes.reset('', { emitEvent: false });
        this.riskLevel.reset('', { emitEvent: false });
        this.load();
      });
  }

  load(): void {
    if (this.busy()) return;
    this.loading.set(true);
    this.error.set(null);
    this.actionError.set(null);
    this.actionMessage.set(null);
    this.detail.set(null);
    this.sensitive.set(null);
    this.api
      .getDetail(this.id)
      .pipe(takeUntil(this.routeChanged), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => {
          this.detail.set(detail);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.error.set(
            'Unable to load this application. It may be unavailable or you may not have permission.',
          );
        },
      });
  }

  toggleSensitive(): void {
    if (this.busy()) return;
    if (this.sensitive()) {
      this.sensitive.set(null);
      return;
    }
    this.actionError.set(null);
    this.busy.set(true);
    this.api
      .getSensitiveData(this.id)
      .pipe(takeUntil(this.routeChanged), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.sensitive.set(data);
          this.busy.set(false);
        },
        error: (error: unknown) => {
          if (!this.handleForbidden(error))
            this.actionError.set('Unable to reveal sensitive data.');
          this.busy.set(false);
        },
      });
  }

  review(decision: 'APPROVED' | 'REJECTED'): void {
    if (this.busy()) return;
    const riskLevel = this.riskLevel.value;
    const missingNotes = decision === 'REJECTED' && !this.notes.value.trim();
    this.riskRequired.set(!riskLevel);
    this.notesRequired.set(missingNotes);
    if (!riskLevel || missingNotes) return;
    this.actionError.set(null);
    this.actionMessage.set(null);
    this.busy.set(true);
    this.api
      .review(this.id, decision, this.notes.value, riskLevel)
      .pipe(takeUntil(this.routeChanged), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => {
          this.detail.set(detail);
          this.busy.set(false);
          this.actionMessage.set(`Application ${decision.toLowerCase()}.`);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          if (!this.handleForbidden(error)) {
            this.actionError.set(
              'Review could not be confirmed. Refresh the application before retrying.',
            );
          }
        },
      });
  }

  private handleForbidden(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse) || error.status !== 403) return false;
    this.sensitive.set(null);
    this.detail.set(null);
    this.error.set(
      'Your access to this application has changed. Return to the dashboard or retry.',
    );
    return true;
  }

  canLeave(): boolean {
    if (!this.busy()) return true;
    this.actionError.set('Please wait for the current action to finish.');
    return false;
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.busy()) event.preventDefault();
  }
}
