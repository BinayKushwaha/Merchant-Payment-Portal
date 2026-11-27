import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { MockApiService } from '../services/mock-api.service';

export const mockApiInterceptor: HttpInterceptorFn = (request, next) => {
  return request.url.startsWith('/api/') ? inject(MockApiService).handle(request) : next(request);
};
