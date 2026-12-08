import { encodeFunctionResult, zeroAddress, type Abi, type Address } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { erc20Abi, stateViewAbi, v4QuoterAbi } from '../../keeper/src/abis.js';
import type { Reader } from '../../keeper/src/reader.js';
import { hasMulticall3, MULTICALL3, sharingReader } from '../src/server/sharing-reader';

const VIEW: Address = '0x0000000000000000000000000000000000000011';
const QUOTER: Address = '0x0000000000000000000000000000000000000022';
const TOKEN: Address = '0x0000000000000000000000000000000000000033';
const HOOK: Address = '0x0000000000000000000000000000000000000044';
const id = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as const;
const down = () => Object.assign(new Error('fetch failed'), { name: 'HttpRequestError' });
const liquidity = (n: number, blockNumber: bigint | undefined = 7n) =>
  ({ address: VIEW, abi: stateViewAbi as Abi, functionName: 'getLiquidity', args: [id(n)], ...(blockNumber === undefined ? {} : { blockNumber }) });
const quote = (hooks: Address) => ({
  address: QUOTER, abi: v4QuoterAbi as Abi, functionName: 'quoteExactInputSingle', blockNumber: 7n,
  args: [{ poolKey: { currency0: zeroAddress, currency1: TOKEN, fee: 3000, tickSpacing: 60, hooks }, zeroForOne: true, exactAmount: 1n, hookData: '0x' }],
});

type Call3 = { target: Address; callData: `0x${string}` };
/** Answers getLiquidity(n) with n, alone and in a pack. `bad` fails inside a pack only. */
function setup(bad?: number) {
  const n = (hex: string) => BigInt(`0x${hex.slice(-64)}`);
  const read = vi.fn(async (a: { address: Address; args?: readonly unknown[] }): Promise<unknown> => {
    if (a.address !== MULTICALL3) return a.address === VIEW ? BigInt(a.args![0] as string) : 5n;
    return (a.args![0] as Call3[]).map((c) =>
      c.target === QUOTER
        ? { success: true, returnData: encodeFunctionResult({ abi: v4QuoterAbi as Abi, functionName: 'quoteExactInputSingle', result: [9n, 1n] }) }
        : { success: n(c.callData) !== BigInt(bad ?? -1), returnData: encodeFunctionResult({ abi: stateViewAbi as Abi, functionName: 'getLiquidity', result: n(c.callData) }) });
  });
  const simulate = vi.fn(async (_: unknown): Promise<unknown> => [8n, 1n]);
  return { read, simulate, r: sharingReader({ read, simulate } as unknown as Reader, { stateView: VIEW, quoter: QUOTER, hooks: new Set([HOOK]) }) };
}

describe('sharing reader', () => {
  it('packs reads that start together, each with its own answer', async () => {
    const { r, read, simulate } = setup();
    expect(await Promise.all([r.read(liquidity(1)), r.read(liquidity(2)), r.simulate(quote(zeroAddress))])).toEqual([1n, 2n, [9n, 1n]]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(simulate).not.toHaveBeenCalled();
  });

  it('never packs tokens or pools with a hook, or different blocks together', async () => {
    const { r, read, simulate } = setup();
    const balance = { address: TOKEN, abi: erc20Abi as Abi, functionName: 'balanceOf', args: [VIEW], blockNumber: 7n };
    await Promise.all([r.read(balance), r.simulate(quote(TOKEN)), r.read(liquidity(1, 7n)), r.read(liquidity(1, 8n))]);
    expect(read.mock.calls.every(([a]) => a.address !== MULTICALL3)).toBe(true);
    expect(read).toHaveBeenCalledTimes(3);
    expect(simulate).toHaveBeenCalledTimes(1);
  });

  it('packs quotes of listed hooks together, apart from everything else', async () => {
    const { r, read, simulate } = setup();
    const second = quote(HOOK);
    second.args[0]!.exactAmount = 2n;
    await Promise.all([r.read(liquidity(1)), r.read(liquidity(2)), r.simulate(quote(HOOK)), r.simulate(second)]);
    expect(read.mock.calls.map(([a]) => (a.args![0] as Call3[]).map((c) => c.target))).toEqual([[VIEW, VIEW], [QUOTER, QUOTER]]);
    expect(simulate).not.toHaveBeenCalled();
  });

  it('asks again alone when a read fails inside the pack', async () => {
    const { r, read } = setup(2);
    expect(await Promise.all([r.read(liquidity(1)), r.read(liquidity(2))])).toEqual([1n, 2n]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('sends the same pinned read once, and an unpinned one every time', async () => {
    const { r, read } = setup();
    await Promise.all([r.read(liquidity(1)), r.read(liquidity(1))]);
    await r.read(liquidity(1));
    expect(read).toHaveBeenCalledTimes(1);
    const { blockNumber: _, ...now } = liquidity(1);
    await r.read(now);
    await r.read(now);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('does not remember a read that did not get through, and one caller giving up does not stop the others', async () => {
    const { r, read } = setup();
    read.mockRejectedValueOnce(down());
    const lost = await Promise.allSettled([r.read(liquidity(1)), r.read(liquidity(2))]);
    expect(lost.map((x) => x.status)).toEqual(['rejected', 'rejected']);
    expect(await r.read({ ...liquidity(1), signal: AbortSignal.abort() })).toBe(1n);
    expect(read.mock.lastCall![0]).not.toHaveProperty('signal');
  });

  it('accepts only the published Multicall3', async () => {
    expect(await hasMulticall3({ code: async () => '0x6001' } as unknown as Reader)).toBe(false);
    expect(await hasMulticall3({ code: async () => undefined } as unknown as Reader)).toBe(false);
  });
});
