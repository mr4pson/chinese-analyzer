import { HttpInterceptorFn } from '@angular/common/http';

export const ACCESS_KEY_STORAGE_KEY = 'ca_access_key';

export const accessKeyInterceptor: HttpInterceptorFn = (req, next) => {
  const key = localStorage.getItem(ACCESS_KEY_STORAGE_KEY)?.trim();
  if (!key || !req.url.startsWith('/api')) {
    return next(req);
  }
  return next(
    req.clone({
      setHeaders: {
        'x-access-key': key,
      },
    }),
  );
};
