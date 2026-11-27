import { Permission, Role } from '../models/user.models';
import { hasPermission } from './permissions';

describe('role permissions', () => {
  it.each<[Role, Permission]>([
    ['SALES', 'APPLICATION_CREATE'],
    ['SALES', 'APPLICATION_EDIT'],
    ['SALES', 'APPLICATION_VIEW_ASSIGNED'],
    ['REVIEWER', 'APPLICATION_VIEW_ASSIGNED'],
    ['REVIEWER', 'APPLICATION_REVIEW'],
    ['REVIEWER', 'SENSITIVE_DATA_REVEAL'],
    ['ADMIN', 'APPLICATION_VIEW_ALL'],
    ['ADMIN', 'ASSIGNMENT_MANAGE'],
    ['ADMIN', 'SENSITIVE_DATA_REVEAL'],
  ])('allows %s to use %s', (role, permission) => {
    expect(hasPermission(role, permission)).toBe(true);
  });

  it.each<[Role, Permission]>([
    ['SALES', 'APPLICATION_REVIEW'],
    ['SALES', 'APPLICATION_VIEW_ALL'],
    ['SALES', 'ASSIGNMENT_MANAGE'],
    ['SALES', 'SENSITIVE_DATA_REVEAL'],
    ['REVIEWER', 'APPLICATION_EDIT'],
    ['REVIEWER', 'APPLICATION_VIEW_ALL'],
    ['REVIEWER', 'ASSIGNMENT_MANAGE'],
    ['ADMIN', 'APPLICATION_EDIT'],
    ['ADMIN', 'APPLICATION_REVIEW'],
  ])('does not allow %s to use %s', (role, permission) => {
    expect(hasPermission(role, permission)).toBe(false);
  });
});
