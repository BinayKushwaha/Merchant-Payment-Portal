import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { ApplicationSummary } from '../../core/models/application.models';
import { User } from '../../core/models/user.models';

@Injectable({ providedIn: 'root' })
export class AssignmentApiService {
  private readonly http = inject(HttpClient);

  reviewers() {
    return this.http.get<User[]>('/api/reviewers');
  }

  assign(applicationId: string, reviewerId: string | null) {
    return this.http.put<ApplicationSummary>(
      `/api/applications/${encodeURIComponent(applicationId)}/assignment`,
      { reviewerId },
    );
  }
}
