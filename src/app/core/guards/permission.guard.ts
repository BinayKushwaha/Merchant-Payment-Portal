import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { hasPermission } from '../authorization/permissions';
import { Permission } from '../models/user.models';

export function permissionGuard(permission: Permission): CanActivateFn {
  return () => {
    const user = inject(AuthService).user();
    const router = inject(Router);
    if (!user) return router.createUrlTree(['/login']);
    return hasPermission(user.role, permission) ? true : router.createUrlTree(['/forbidden']);
  };
}
