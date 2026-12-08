import { describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import snapshot from '../../deployments/composites.elysium-99901.snapshot.json';
import { midOut, sortedKey } from '../../keeper/src/pricing/poolmath.js';
import type { PriceSource } from '../../keeper/src/pricing/types.js';
import type { Reader } from '../../keeper/src/reader.js';
import { LISTED, sellPastHook, withUsdcPools } from '../src/server/usdc-pools';

const SQRT = 1n << 96n; // a price of 1
const AMOUNT = 1_000_000n;
const contracts = { stateView: '0x0000000000000000000000000000000000000011', addresses: { quoter: '0x0000000000000000000000000000000000000022' } } as const;
const key = sortedKey(LISTED[0]!.token, '0x0000000000000000000000000000000000000099', 0x800000, 50, LISTED[0]!.hook);
const reader = (out: bigint | Error, sqrt = SQRT) => ({
  read: async () => [sqrt, 0, 0, 0],
  simulate: async () => { if (out instanceof Error) throw out; return [out, 0n]; },
}) as unknown as Reader;
const down = () => Object.assign(new Error('fetch failed'), { name: 'HttpRequestError' });
const assets = new Map(snapshot.composites.flatMap((c) => c.assets).map((a) => [a.address.toLowerCase(), a.symbol]));

describe('listed USDC pools', () => {
  // Loading the file already checks that each id is the hash of its key.
  it('are for the tokens in the snapshot', () => {
    for (const l of LISTED) expect(assets.get(l.token)).toBe(l.symbol);
  });

  it('counts a sale only when it is near the price of the pool', async () => {
    const sell = (out: bigint | Error, sqrt?: bigint) => sellPastHook(reader(out, sqrt), contracts, key, true, AMOUNT, 1n);
    expect(midOut(SQRT, true, AMOUNT)).toBe(AMOUNT);
    expect(await sell(990_000n)).toBe(990_000n);
    expect(await sell(AMOUNT + 1n)).toBeNull(); // pays more than the pool's own price
    expect(await sell(940_000n)).toBeNull(); // over 5% less
    expect(await sell(0n)).toBeNull();
    expect(await sell(990_000n, 0n)).toBeNull(); // no such pool
    expect(await sell(Object.assign(new Error('execution reverted'), { code: 3 }))).toBeNull();
    await expect(sell(down())).rejects.toThrow('fetch failed');
  });

  it('sells listed tokens through USDC and leaves the rest alone', async () => {
    const quoteSell = vi.fn(async () => ({ ok: false }));
    const source = withUsdcPools({ quoteSell } as unknown as PriceSource, reader(990_000n), contracts);
    const q = await source.quoteSell(LISTED[0]!.token, AMOUNT, { blockNumber: 1n });
    expect(q).toMatchObject({ ok: true, amountHype: 990_000n, confidence: 'low' });
    expect(quoteSell).not.toHaveBeenCalled();
    await source.quoteSell(contracts.stateView as Address, AMOUNT, { blockNumber: 1n });
    expect(quoteSell).toHaveBeenCalledTimes(1);
  });
});
