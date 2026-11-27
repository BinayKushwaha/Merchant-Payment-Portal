export type ApplicationStatus = 'DRAFT' | 'SUBMITTED' | 'IN_REVIEW' | 'APPROVED' | 'REJECTED';

export interface BusinessInformation {
  legalName: string;
  registrationNumber: string;
}

export interface OwnerInformation {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  nationalId: string;
}

export interface BankingDetails {
  bankName: string;
  accountHolderName: string;
  accountNumber: string;
  routingNumber: string;
}

export interface ApplicationDraftData {
  business: Partial<BusinessInformation>;
  owner: Partial<OwnerInformation>;
  banking: Partial<BankingDetails>;
}

export interface ApplicationListQuery {
  page: number;
  pageSize: number;
  search: string;
  status: ApplicationStatus | '';
  sortBy: 'businessName' | 'status' | 'updatedAt';
  direction: 'asc' | 'desc';
}

export interface SensitiveApplicationData {
  nationalId?: string;
  accountNumber?: string;
  routingNumber?: string;
}

export interface ApplicationSummary {
  id: string;
  businessName: string;
  status: ApplicationStatus;
  createdById: string;
  assignedReviewerId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface RiskHistoryEntry {
  id: string;
  level: RiskLevel;
  description: string;
  recordedAt: string;
  reviewerId?: string;
}

export interface ApplicationReview {
  decision: 'APPROVED' | 'REJECTED';
  reviewerId: string;
  notes: string;
  reviewedAt: string;
  riskLevel?: RiskLevel;
}

export interface ApplicationDetail extends ApplicationSummary {
  business: Partial<BusinessInformation>;
  owner: Partial<Omit<OwnerInformation, 'nationalId'>> & { nationalIdMasked?: string };
  banking: Partial<Omit<BankingDetails, 'accountNumber' | 'routingNumber'>> & {
    accountNumberMasked?: string;
    routingNumberMasked?: string;
  };
  riskHistory: RiskHistoryEntry[];
  reviews: ApplicationReview[];
}
