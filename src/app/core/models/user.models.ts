export type Role = 'SALES' | 'REVIEWER' | 'ADMIN';

export type Permission =
  | 'APPLICATION_CREATE'
  | 'APPLICATION_EDIT'
  | 'APPLICATION_VIEW_ASSIGNED'
  | 'APPLICATION_VIEW_ALL'
  | 'APPLICATION_REVIEW'
  | 'ASSIGNMENT_MANAGE'
  | 'SENSITIVE_DATA_REVEAL';

export interface User {
  id: string;
  displayName: string;
  role: Role;
}
