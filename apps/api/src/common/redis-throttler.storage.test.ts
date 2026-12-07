import { describe, expect, it } from 'vitest';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';

describe('RedisThrottlerStorage', () => {
  it('passes namespaced keys and limits to the atomic script and maps the result', async () => {
    const calls: unknown[][] = [];
    const storage = new RedisThrottlerStorage({
      eval: (async (...args: unknown[]) => {
        calls.push(args);
        return [21, 42_500, 60_000];
      }) as never,
    });
    const record = await storage.increment('user-1', 60_000, 20, 0, 'chat');
    expect(calls[0]!.slice(1)).toEqual([
      2,
      'atlas365:throttle:{chat:user-1}:hits',
      'atlas365:throttle:{chat:user-1}:blocked',
      60_000,
      20,
      60_000,
    ]);
    expect(record).toEqual({
      totalHits: 21,
      timeToExpire: 43,
      isBlocked: true,
      timeToBlockExpire: 60,
    });
  });
});
