import { describe, expect, it } from 'vitest';
import { makeCache } from '../src/server/cache';

describe('a costly read that failed', () => {
  it('is not tried again before the time its caller asks for', async () => {
    let now = 0;
    let runs = 0;
    const cached = makeCache(() => now);
    const ask = () => cached('k', 1000, 'elysium', async () => { runs++; throw new Error('no'); }, { retryAfterMs: 600_000 });
    await ask();
    now = 599_000;
    await ask();
    expect(runs).toBe(1);
    now = 600_001;
    await ask();
    expect(runs).toBe(2);
  });
});
