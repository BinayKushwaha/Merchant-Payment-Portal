import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  ApplicationDetail,
  ApplicationDraftData,
  ApplicationListQuery,
  ApplicationSummary,
  RiskLevel,
  SensitiveApplicationData,
} from '../models/application.models';
import { Page } from '../models/pagination.models';

@Injectable({ providedIn: 'root' })
export class ApplicationApiService {
  private readonly http = inject(HttpClient);

  list(query?: ApplicationListQuery) {
    return this.http.get<Page<ApplicationSummary>>('/api/applications', {
      params: query ? { ...query } : {},
    });
  }

  createDraft() {
    return this.http.post<ApplicationSummary>('/api/applications', {});
  }

  getDetail(id: string) {
    return this.http.get<ApplicationDetail>(`/api/applications/${encodeURIComponent(id)}`);
  }

  getDraft(id: string) {
    return this.http.get<ApplicationDraftData>(`/api/applications/${encodeURIComponent(id)}/draft`);
  }

  saveDraft(id: string, data: ApplicationDraftData) {
    return this.http.put<ApplicationSummary>(
      `/api/applications/${encodeURIComponent(id)}/draft`,
      data,
    );
  }

  submit(id: string) {
    return this.http.post<ApplicationSummary>(
      `/api/applications/${encodeURIComponent(id)}/submit`,
      {},
    );
  }

  review(id: string, decision: 'APPROVED' | 'REJECTED', notes: string, riskLevel: RiskLevel) {
    return this.http.post<ApplicationDetail>(`/api/applications/${encodeURIComponent(id)}/review`, {
      decision,
      notes,
      riskLevel,
    });
  }

  getSensitiveData(id: string) {
    return this.http.get<SensitiveApplicationData>(
      `/api/applications/${encodeURIComponent(id)}/sensitive`,
    );
  }
}
