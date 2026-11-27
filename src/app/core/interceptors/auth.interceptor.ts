import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { TokenRefreshService } from '../auth/token-refresh.service';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  if (
    !request.url.startsWith('/api/') ||
    request.url === '/api/auth/login' ||
    request.url === '/api/auth/refresh'
  ) {
    return next(request);
  }

  const auth = inject(AuthService);
  const refresh = inject(TokenRefreshService);
  const token = auth.accessToken();
  const version = auth.sessionVersion;
  if (!token) return next(request);

  const withToken = (accessToken: string) =>
    request.clone({ setHeaders: { Authorization: `Bearer ${accessToken}` } });

  return next(withToken(token)).pipe(
    catchError((error: unknown) => {
      if (
        !(error instanceof HttpErrorResponse) ||
        error.status !== 401 ||
        auth.sessionVersion !== version ||
        !auth.isAuthenticated()
      ) {
        return throwError(() => error);
      }

      const currentToken = auth.accessToken();
      if (currentToken && currentToken !== token) return next(withToken(currentToken));

      return refresh.refresh().pipe(
        switchMap((newToken) =>
          auth.sessionVersion === version ? next(withToken(newToken)) : throwError(() => error),
        ),
      );
    }),
  );
};
