import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/guards/auth.guard';
import { permissionGuard } from './core/guards/permission.guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login').then((m) => m.Login),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layouts/shell/shell').then((m) => m.Shell),
    children: [
      {
        path: 'admin',
        canActivate: [permissionGuard('ASSIGNMENT_MANAGE')],
        canDeactivate: [(component) => component.canLeave()],
        loadComponent: () => import('./features/admin/admin').then((m) => m.Admin),
      },
      {
        path: 'forbidden',
        loadComponent: () => import('./layouts/forbidden').then((m) => m.Forbidden),
      },
      {
        path: 'applications/:id/edit',
        canActivate: [permissionGuard('APPLICATION_EDIT')],
        canDeactivate: [(component) => component.canLeave()],
        loadComponent: () =>
          import('./features/applications/application-form/application-form').then(
            (m) => m.ApplicationForm,
          ),
      },
      {
        path: 'applications/:id',
        canDeactivate: [(component) => component.canLeave()],
        loadComponent: () =>
          import('./features/applications/application-detail/application-detail').then(
            (m) => m.ApplicationDetailPage,
          ),
      },
      {
        path: '',
        loadChildren: () =>
          import('./features/dashboard/dashboard.routes').then((m) => m.DASHBOARD_ROUTES),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
