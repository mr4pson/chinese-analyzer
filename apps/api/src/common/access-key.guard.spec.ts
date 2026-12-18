import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import { AccessKeyGuard } from './access-key.guard';

function makeCtx(req: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('AccessKeyGuard', () => {
  const originalKey = process.env.APP_ACCESS_KEY;
  const guard = new AccessKeyGuard();

  afterEach(() => {
    if (originalKey === undefined) delete process.env.APP_ACCESS_KEY;
    else process.env.APP_ACCESS_KEY = originalKey;
  });

  it('allows all requests when APP_ACCESS_KEY is unset (local dev)', () => {
    delete process.env.APP_ACCESS_KEY;
    expect(
      guard.canActivate(makeCtx({ path: '/api/analyze', method: 'GET', headers: {}, query: {} })),
    ).toBe(true);
  });

  it('enforces x-access-key header or accessKey query param when APP_ACCESS_KEY is set', () => {
    process.env.APP_ACCESS_KEY = 'super-secret-123';

    expect(
      guard.canActivate(makeCtx({ path: '/api/health', method: 'GET', headers: {}, query: {} })),
    ).toBe(true);

    expect(
      guard.canActivate(
        makeCtx({
          path: '/api/analyze',
          method: 'GET',
          headers: { 'x-access-key': 'super-secret-123' },
          query: {},
        }),
      ),
    ).toBe(true);

    expect(
      guard.canActivate(
        makeCtx({
          path: '/api/operations/export/buyer-order',
          method: 'GET',
          headers: {},
          query: { accessKey: 'super-secret-123' },
        }),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        makeCtx({
          path: '/api/analyze',
          method: 'GET',
          headers: { 'x-access-key': 'wrong' },
          query: {},
        }),
      ),
    ).toThrow(UnauthorizedException);
  });
});
