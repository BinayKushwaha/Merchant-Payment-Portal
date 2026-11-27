import type { User } from '../models/user.models';

export const DEMO_REVIEWERS: readonly User[] = [
  { id: 'reviewer-1', displayName: 'Reviewer Demo', role: 'REVIEWER' },
  { id: 'reviewer-2', displayName: 'Reviewer Demo 2', role: 'REVIEWER' },
];
