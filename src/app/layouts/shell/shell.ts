import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { hasPermission } from '../../core/authorization/permissions';

@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterOutlet],
  template: `
    <header>
      <h1>Merchant Payment Portal</h1>
      <div>
        @if (auth.user(); as user) {
          <span>{{ user.displayName }} ({{ user.role }})</span>
          <nav aria-label="Main navigation">
            <a routerLink="/">Dashboard</a>
            @if (hasPermission(user.role, 'ASSIGNMENT_MANAGE')) {
              <a routerLink="/admin">Administration</a>
            }
          </nav>
          <button type="button" (click)="signOut()" [disabled]="signingOut()">Sign out</button>
        }
      </div>
    </header>
    <main>
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
      <router-outlet />
    </main>
  `,
})
export class Shell {
  readonly auth = inject(AuthService);
  readonly hasPermission = hasPermission;
  private readonly router = inject(Router);
  readonly signingOut = signal(false);
  readonly error = signal<string | null>(null);

  async signOut(): Promise<void> {
    if (this.signingOut()) return;
    this.error.set(null);
    this.signingOut.set(true);
    try {
      if (this.router.url !== '/' && !(await this.router.navigateByUrl('/'))) {
        this.signingOut.set(false);
        return;
      }
    } catch {
      this.signingOut.set(false);
      this.error.set('Unable to leave the current page. Please try again.');
      return;
    }
    this.auth.logout().subscribe({
      next: () => {
        this.signingOut.set(false);
        void this.router.navigateByUrl('/login');
      },
      error: () => {
        this.signingOut.set(false);
        this.error.set('Unable to sign out. Please try again.');
      },
    });
  }
}
