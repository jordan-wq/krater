// What one share holds and what selling that would bring, in the words the pages show. Used for the featured baskets
// and for launches. The keeper's calculator does the reading; its reasons are text, so this file matches on its wording
// (test/valuation.test.ts checks that the wording still exists in keeper/src).
import { formatEther, formatUnits } from 'viem';
import type { Health, Leg, SideResult } from '../../../keeper/src/value.js';
import { cleanText } from './text';
import type { Holding } from './types';

export interface Valuation {
  holdings: Holding[];
  valueHype: number | null;
  warnings: string[];
}

/** "We could not find out", as opposed to "the chain says there is none". */
const NOT_READ = /transport error|could not be read|timed out|time budget|request budget|stale quote/i;

export const hype = (wei: bigint): number => Number(formatEther(wei));

/** Throws when any part was not read: a failed read must never replace a good answer. */
function assertRead(label: string, health: Health, side: SideResult): void {
  const failed =
    health.flags.find((f) => f.code === 'rpc-error')?.detail ??
    (side.amounts === null ? side.reasons.find((r) => NOT_READ.test(r)) : undefined) ??
    side.legs.find((l) => l.status === 'unpriceable' && NOT_READ.test(l.reason ?? ''))?.reason;
  if (failed !== undefined) throw new Error(`${label} could not be read in full: ${failed}`);
}

const whyNoValue = (l: Leg): string | null => {
  if (l.status === 'skipped-frozen') return 'suspected frozen: it could not be moved out of the basket';
  if (l.status !== 'unpriceable') return null;
  if (/no route fills/i.test(l.reason ?? '')) return 'no price: its pools could not fill this sale';
  return 'no price: no pool was found to sell it into';
};

export function describe(label: string, health: Health, side: SideResult): Valuation {
  assertRead(label, health, side);
  const warnings: string[] = [];
  // The preview must agree with the basket's balances, or the amounts are not a sound base for a value.
  const mismatch = side.reasons.some((r) => r.includes('balance formula'));
  const total = mismatch || side.totalHype === null ? null : hype(side.totalHype);
  const holdings = side.legs.map((l): Holding => {
    const symbol = cleanText(l.symbol);
    const valueHype = l.quote ? hype(l.quote.amountHype) : l.status === 'zero-amount' ? 0 : null;
    if (l.status === 'skipped-frozen') warnings.push(`${symbol} is suspected frozen, so there is no total value.`);
    if (l.status === 'unpriceable') warnings.push(`No price for ${symbol}, so there is no total value.`);
    const apart = /routes diverge by (\d+) bps/.exec(l.quote?.notes?.join(' ') ?? '')?.[1];
    if (apart) warnings.push(`The pools that buy ${symbol} disagree on its price by ${Math.round(Number(apart) / 100)}%. The value uses the best offer.`);
    return {
      address: l.asset,
      symbol,
      amount: formatUnits(l.amount, l.decimals),
      valueHype,
      weightPct: total !== null && total > 0 && valueHype !== null ? (valueHype / total) * 100 : null,
      reason: whyNoValue(l),
    };
  });
  if (side.amounts === null) warnings.push('What one share holds could not be worked out, so no value is shown.');
  if (mismatch) warnings.push('The amounts per share could not be checked against the basket balances, so no total is shown.');
  if (health.flags.some((f) => f.code === 'tiny-supply')) warnings.push('Almost no shares of this basket exist.');
  if (total !== null && side.confidence === 'low')
    warnings.push('Rough value: it comes from pools with no second price to check against, and someone can push a small pool up or down.');
  return { holdings, valueHype: total, warnings };
}
