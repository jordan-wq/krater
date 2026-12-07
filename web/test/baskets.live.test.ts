// Manual check against the real chain, off unless BASKETS_LIVE=true. Read-only.
import { expect, it } from 'vitest';
import { loadBaskets } from '../src/server/baskets';
import { connect } from '../src/server/chain';

it.runIf(process.env.BASKETS_LIVE === 'true')('reads the four baskets from Elysium', { timeout: 300_000 }, async () => {
  const t0 = Date.now();
  const c = (await connect()).baskets;
  const t1 = Date.now();
  const out = await loadBaskets(c);
  console.log(JSON.stringify(out, null, 1));
  console.log(`connect ${t1 - t0} ms, read ${Date.now() - t1} ms`);
  expect(out.data).toHaveLength(4);
});
