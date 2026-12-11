// Exit depth of a featured basket: for each part, the largest sale that gets under 5% less than its pool's price.
// Very many quotes, so it is read at most once an hour per basket, with its own share of the node's requests, and
// only when someone opens that basket. Anything but "no route fills this" fails the whole reading.
import { formatUnits, parseAbi } from 'viem';
import { largestSale, probe } from '../../../keeper/src/pricing/largest-sale.js';
import { eqAddr, poolId } from '../../../keeper/src/pricing/poolmath.js';
import type { CompositeInfo } from '../../../keeper/src/value.js';
import { BASKET_IDS, BASKET_INFOS } from './baskets';
import type { Fresh } from './cache';
import { pin, type Chain } from './chain';
import { defaultDeps, settings, type Deps } from './deps';
import { cleanText } from './text';
import type { Envelope, ExitDepth } from './types';
import { withUsdcPools } from './usdc-pools';

const MAX_IMPACT_BPS = 500;
const HOUR_MS = 3_600_000;
const RETRY_MS = 15 * 60_000;
const abi = parseAbi([
  'function previewRedeem(uint256) view returns (uint256[])',
  'function assets() view returns (address[])',
  'function isComposite(address) view returns (bool)',
]);

interface Measured { symbol: string; isHype: boolean; valueHype: number | null; takesHype: number | null; pools: readonly string[] }

export function exitDepth(parts: readonly Measured[]): ExitDepth {
  const used = parts.flatMap((p) => [...new Set(p.pools)]);
  const out: ExitDepth = {
    parts: parts.map(({ symbol, isHype, takesHype }) => ({ symbol, isHype, takesHype })),
    thinnest: null,
    sharedPool: new Set(used).size < used.length,
    shares: null,
    sharesHype: null,
  };
  if (parts.some((p) => p.valueHype === null || p.valueHype <= 0 || (!p.isHype && p.takesHype === null))) return out;
  const worst = parts.filter((p) => !p.isHype).map((p) => ({ symbol: p.symbol, shares: p.takesHype! / p.valueHype! })).sort((a, b) => a.shares - b.shares)[0];
  if (!worst) return out;
  if (out.sharedPool) return { ...out, thinnest: worst.symbol };
  const share = parts.reduce((sum, p) => sum + p.valueHype!, 0);
  return { ...out, thinnest: worst.symbol, shares: worst.shares, sharesHype: worst.shares * share };
}

const hype = (wei: bigint) => Number(formatUnits(wei, 18));

async function load(c: Chain, info: CompositeInfo): Promise<Fresh<ExitDepth>> {
  const { block, read } = await pin(c);
  const at = { abi, blockNumber: block } as const;
  const real = await c.reader.read({ ...at, address: c.resolved.addresses.compositeFactory, functionName: 'isComposite', args: [info.address] });
  const assets = (await c.reader.read({ ...at, address: info.address, functionName: 'assets' })) as readonly `0x${string}`[];
  if (!real || assets.length !== info.assets.length || assets.some((a, i) => !eqAddr(a, info.assets[i]!.address)))
    throw new Error('the basket on chain is not the one listed');
  const amounts = (await c.reader.read({ ...at, address: info.address, functionName: 'previewRedeem', args: [10n ** 18n] })) as readonly bigint[];
  const source = withUsdcPools(c.source, c.reader, c.resolved);

  const parts = [];
  for (const [i, a] of info.assets.entries()) {
    const amount = amounts[i]!;
    const symbol = cleanText(a.symbol);
    if (eqAddr(a.address, c.resolved.whype)) {
      parts.push({ symbol, isHype: true, valueHype: hype(amount), takesHype: null, pools: [] });
      continue;
    }
    // One block for the whole search of a part: the answers are then comparable, and shared reads are asked once.
    const { block: now } = await pin(c);
    const sell = (n: bigint) => source.quoteSell(a.address, n, { blockNumber: now });
    const one = amount > 0n ? await sell(amount) : null;
    if (one && !one.ok && /^(transport error|quote timed out|stale quote|quote failed)/.test(one.reason)) throw new Error(one.reason);
    const takes = one?.ok ? await largestSale(probe(sell), amount, MAX_IMPACT_BPS) : null;
    parts.push({
      symbol,
      isHype: false,
      valueHype: one?.ok ? hype(one.amountHype) : null,
      takesHype: takes === null ? null : hype(takes),
      pools: one?.ok ? one.hops.map((h) => poolId(h.key)) : [],
    });
  }
  return { read, data: exitDepth(parts) };
}

export async function depthAnswer(id: string, deps: Deps = defaultDeps): Promise<Envelope<ExitDepth>> {
  const s = settings(deps);
  if ('broken' in s) return s.broken;
  const info = BASKET_INFOS[BASKET_IDS.indexOf(id)]!;
  return deps.cached(
    `depth:${id}:${info.address.toLowerCase()}`,
    HOUR_MS,
    s.config.network,
    async () => {
      const c = await deps.chain('depth');
      return c.queue(() => load(c, info));
    },
    { share: true, retryAfterMs: RETRY_MS },
  );
}
