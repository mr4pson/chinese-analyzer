import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

/**
 * Lightweight shared-secret guard activated ONLY when `APP_ACCESS_KEY` is set.
 * - Local dev (APP_ACCESS_KEY empty): allows all requests seamlessly.
 * - Remote VPS (APP_ACCESS_KEY set): requires `x-access-key` header or `?accessKey=`
 *   query param (for browser CSV downloads), while keeping `/api/health` public.
 */
@Injectable()
export class AccessKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expectedKey = process.env.APP_ACCESS_KEY?.trim();
    if (!expectedKey) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    if (req.path === '/api/health' || req.method === 'OPTIONS') {
      return true;
    }

    const headerKey = String(req.headers['x-access-key'] ?? '').trim();
    const queryKey = String(req.query?.['accessKey'] ?? '').trim();

    if (headerKey === expectedKey || queryKey === expectedKey) {
      return true;
    }

    throw new UnauthorizedException('Требуется ключ доступа (APP_ACCESS_KEY).');
  }
}
