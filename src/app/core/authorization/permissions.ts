import type { Permission, Role } from '../models/user.models';

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  SALES: ['APPLICATION_CREATE', 'APPLICATION_EDIT', 'APPLICATION_VIEW_ASSIGNED'],
  REVIEWER: ['APPLICATION_VIEW_ASSIGNED', 'APPLICATION_REVIEW', 'SENSITIVE_DATA_REVEAL'],
  ADMIN: ['APPLICATION_VIEW_ALL', 'ASSIGNMENT_MANAGE', 'SENSITIVE_DATA_REVEAL'],
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
