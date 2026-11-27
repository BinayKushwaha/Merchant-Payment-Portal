import type { ApplicationDraftData } from './application.models';

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_PATTERN = /^(?=(?:.*\d){7})[+0-9 ()-]{7,20}$/;
export const ACCOUNT_PATTERN = /^\d{4,20}$/;
export const ROUTING_PATTERN = /^\d{6,12}$/;

function isStringSection(value: unknown, keys: readonly string[]): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.entries(value).every(([key, entry]) => keys.includes(key) && typeof entry === 'string')
  );
}

export function isDraftData(value: unknown): value is ApplicationDraftData {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'business' in value &&
    'owner' in value &&
    'banking' in value &&
    isStringSection(value.business, ['legalName', 'registrationNumber']) &&
    isStringSection(value.owner, ['firstName', 'lastName', 'email', 'phone', 'nationalId']) &&
    isStringSection(value.banking, [
      'bankName',
      'accountHolderName',
      'accountNumber',
      'routingNumber',
    ])
  );
}

function present(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isCompleteApplication(data: ApplicationDraftData): boolean {
  const { business, owner, banking } = data;
  return (
    present(business.legalName) &&
    present(business.registrationNumber) &&
    present(owner.firstName) &&
    present(owner.lastName) &&
    present(owner.email) &&
    EMAIL_PATTERN.test(owner.email) &&
    present(owner.phone) &&
    PHONE_PATTERN.test(owner.phone) &&
    present(owner.nationalId) &&
    owner.nationalId.trim().length >= 4 &&
    present(banking.bankName) &&
    present(banking.accountHolderName) &&
    present(banking.accountNumber) &&
    ACCOUNT_PATTERN.test(banking.accountNumber) &&
    present(banking.routingNumber) &&
    ROUTING_PATTERN.test(banking.routingNumber)
  );
}
