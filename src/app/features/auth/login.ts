import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { DEMO_REVIEWERS } from '../../core/auth/demo-reviewers';
import { Role } from '../../core/models/user.models';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule],
  template: `
    <main class="login">
      <h1>Merchant Payment Portal</h1>
      <h2>Demo sign in</h2>
      <p>Choose a fictional role. This demo does not use passwords.</p>
      @if (sessionEnded) {
        <p role="status">Your session could not be refreshed. Please sign in again.</p>
      }
      <form [formGroup]="form" (ngSubmit)="signIn()">
        <label for="role">Role</label>
        <select id="role" formControlName="role">
          <option value="SALES">Sales</option>
          <option value="REVIEWER">Reviewer</option>
          <option value="ADMIN">Admin</option>
        </select>
        @if (form.controls.role.value === 'REVIEWER') {
          <label for="reviewerId">Reviewer account</label>
          <select id="reviewerId" formControlName="reviewerId">
            @for (reviewer of reviewers; track reviewer.id) {
              <option [value]="reviewer.id">{{ reviewer.displayName }}</option>
            }
          </select>
        }
        @if (error()) {
          <p role="alert">{{ error() }}</p>
        }
        <button type="submit" [disabled]="loading()">
          {{ loading() ? 'Signing in…' : 'Sign in' }}
        </button>
      </form>
    </main>
  `,
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly sessionEnded = inject(ActivatedRoute).snapshot.queryParamMap.get('reason') === 'session';

  readonly form = new FormGroup({
    role: new FormControl<Role>('SALES', { nonNullable: true }),
    reviewerId: new FormControl(DEMO_REVIEWERS[0].id, { nonNullable: true }),
  });
  readonly reviewers = DEMO_REVIEWERS;
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  signIn(): void {
    if (this.loading()) return;
    this.error.set(null);
    this.loading.set(true);
    const role = this.form.controls.role.value;
    this.auth
      .login(role, role === 'REVIEWER' ? this.form.controls.reviewerId.value : undefined)
      .subscribe({
        next: () => {
          this.loading.set(false);
          void this.router.navigateByUrl('/');
        },
        error: () => {
          this.loading.set(false);
          this.error.set('Unable to sign in. Please try again.');
        },
      });
  }
}
