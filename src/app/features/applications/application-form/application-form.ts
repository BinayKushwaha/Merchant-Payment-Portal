import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  Injector,
  ViewChild,
  afterNextRender,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  Subject,
  EMPTY,
  catchError,
  concatMap,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  of,
  switchMap,
  takeUntil,
} from 'rxjs';
import {
  ACCOUNT_PATTERN,
  EMAIL_PATTERN,
  PHONE_PATTERN,
  ROUTING_PATTERN,
} from '../../../core/models/application-validation';
import { ApplicationDraftData } from '../../../core/models/application.models';
import { ApplicationApiService } from '../../../core/services/application-api.service';

const notBlank: ValidatorFn = (control: AbstractControl): ValidationErrors | null =>
  typeof control.value === 'string' && control.value.trim() ? null : { required: true };

const identifierLength: ValidatorFn = (control: AbstractControl): ValidationErrors | null =>
  typeof control.value === 'string' && control.value.trim().length >= 4
    ? null
    : { minlength: true };

const matchingAccounts: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const account = control.get('accountNumber')?.value;
  const confirmation = control.get('confirmAccountNumber')?.value;
  return account === confirmation ? null : { accountMismatch: true };
};

interface SaveJob {
  id: string;
  data: ApplicationDraftData;
  revision: number;
  submit: boolean;
}

@Component({
  selector: 'app-application-form',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './application-form.html',
})
export class ApplicationForm {
  private readonly api = inject(ApplicationApiService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly route = inject(ActivatedRoute);
  private readonly routeChanged = new Subject<void>();
  private id = '';
  private readonly changes = new Subject<SaveJob>();
  private readonly queue = new Subject<SaveJob>();
  private revision = 0;
  private lastSubmittedRevision = -1;
  private lastData = '';
  @ViewChild('stepHeading') private stepHeading?: ElementRef<HTMLElement>;
  @ViewChild('wizardForm') private wizardForm?: ElementRef<HTMLFormElement>;

  readonly step = signal(0);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly saveStatus = signal<'saved' | 'pending' | 'saving' | 'error'>('saved');
  readonly submitting = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly form = this.fb.group({
    business: this.fb.group({
      legalName: ['', [notBlank]],
      registrationNumber: ['', [notBlank]],
    }),
    owner: this.fb.group({
      firstName: ['', [notBlank]],
      lastName: ['', [notBlank]],
      email: ['', [notBlank, Validators.pattern(EMAIL_PATTERN)]],
      phone: ['', [notBlank, Validators.pattern(PHONE_PATTERN)]],
      nationalId: ['', [notBlank, identifierLength]],
    }),
    banking: this.fb.group(
      {
        bankName: ['', [notBlank]],
        accountHolderName: ['', [notBlank]],
        accountNumber: ['', [notBlank, Validators.pattern(ACCOUNT_PATTERN)]],
        confirmAccountNumber: ['', [notBlank]],
        routingNumber: ['', [notBlank, Validators.pattern(ROUTING_PATTERN)]],
      },
      { validators: matchingAccounts },
    ),
  });

  constructor() {
    this.changes
      .pipe(
        distinctUntilChanged(
          (a, b) => a.id === b.id && JSON.stringify(a.data) === JSON.stringify(b.data),
        ),
        debounceTime(500),
        filter(
          (job) =>
            job.id === this.id && job.revision > this.lastSubmittedRevision && !this.submitting(),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((job) => this.queue.next(job));

    this.queue
      .pipe(
        concatMap((job) => {
          if (job.id !== this.id) return EMPTY;
          this.saveStatus.set('saving');
          return this.api.saveDraft(job.id, job.data).pipe(
            switchMap(() => {
              if (!job.submit) return of({ job, result: 'saved' as const });
              if (job.revision === this.revision) this.saveStatus.set('saved');
              return this.api.submit(job.id).pipe(
                map(() => ({ job, result: 'submitted' as const })),
                catchError(() => of({ job, result: 'submit-error' as const })),
              );
            }),
            catchError(() => of({ job, result: 'save-error' as const })),
            takeUntil(this.routeChanged),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ job, result }) => {
        if (result === 'save-error' || result === 'submit-error') {
          if (result === 'save-error' && job.revision === this.revision)
            this.saveStatus.set('error');
          if (job.submit) {
            this.submitting.set(false);
            this.form.enable({ emitEvent: false });
            this.submitError.set(
              result === 'save-error'
                ? 'Unable to save the draft. Your entries are still here; please retry.'
                : 'Draft saved, but submission could not be confirmed. Check the application status before retrying.',
            );
          }
          return;
        }
        if (job.revision === this.revision) this.saveStatus.set('saved');
        if (job.submit) {
          this.submitting.set(false);
          void this.router.navigate(['/applications', this.id]);
        }
      });

    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      const data = this.data();
      const serialized = JSON.stringify(data);
      if (serialized === this.lastData) return;
      this.lastData = serialized;
      this.revision++;
      this.saveStatus.set('pending');
      this.submitError.set(null);
      this.changes.next({ id: this.id, data, revision: this.revision, submit: false });
    });
    this.route.paramMap
      .pipe(
        map((params) => params.get('id') ?? ''),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((id) => {
        this.id = id;
        this.routeChanged.next();
        this.form.enable({ emitEvent: false });
        this.form.reset(undefined, { emitEvent: false });
        this.revision = 0;
        this.lastSubmittedRevision = -1;
        this.lastData = '';
        this.step.set(0);
        this.saveStatus.set('saved');
        this.submitting.set(false);
        this.submitError.set(null);
        this.load();
      });
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.api
      .getDraft(this.id)
      .pipe(takeUntil(this.routeChanged), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (draft) => {
          this.form.patchValue(
            {
              business: draft.business,
              owner: draft.owner,
              banking: {
                ...draft.banking,
                confirmAccountNumber: draft.banking.accountNumber ?? '',
              },
            },
            { emitEvent: false },
          );
          this.lastData = JSON.stringify(this.data());
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadError.set(
            'Unable to load this draft. It may be unavailable or you may not have permission.',
          );
        },
      });
  }

  private data(): ApplicationDraftData {
    const { business, owner, banking } = this.form.getRawValue();
    const { confirmAccountNumber: _confirmation, ...bankingData } = banking;
    return { business, owner, banking: bankingData };
  }

  next(): void {
    const group = [
      this.form.controls.business,
      this.form.controls.owner,
      this.form.controls.banking,
    ][this.step()];
    group.markAllAsTouched();
    if (group.valid) {
      this.step.update((step) => Math.min(step + 1, 3));
      this.focusStep();
    } else {
      this.focusFirstInvalid();
    }
  }

  previous(): void {
    this.step.update((step) => Math.max(step - 1, 0));
    this.focusStep();
  }

  private focusStep(): void {
    afterNextRender(() => this.stepHeading?.nativeElement.focus(), { injector: this.injector });
  }

  private focusFirstInvalid(): void {
    afterNextRender(
      () =>
        this.wizardForm?.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      { injector: this.injector },
    );
  }

  retrySave(): void {
    if (this.submitting()) return;
    this.queue.next({ id: this.id, data: this.data(), revision: this.revision, submit: false });
  }

  submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.submitting()) {
      this.submitError.set('Complete and correct all fields before submitting.');
      if (this.form.invalid) {
        this.step.set(
          this.form.controls.business.invalid ? 0 : this.form.controls.owner.invalid ? 1 : 2,
        );
        this.focusFirstInvalid();
      }
      return;
    }
    this.submitting.set(true);
    this.lastSubmittedRevision = this.revision;
    this.submitError.set(null);
    const job = { id: this.id, data: this.data(), revision: this.revision, submit: true };
    this.form.disable({ emitEvent: false });
    this.queue.next(job);
  }

  canLeave(): boolean {
    if (this.submitting()) {
      this.submitError.set('Please wait for submission to finish.');
      return false;
    }
    return (
      this.saveStatus() === 'saved' ||
      window.confirm('Your changes may not be saved. Leave this page?')
    );
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.saveStatus() !== 'saved' || this.submitting()) event.preventDefault();
  }
}
