// The tests use a fixed list of baskets, so that changing the real one (`npm run baskets`) cannot break them.
// featured.test.ts checks the real one.
import { vi } from 'vitest';

if (process.env.BASKETS_LIVE !== 'true') vi.doMock('../src/featured.json', () => import('./fixtures/featured.json'));
