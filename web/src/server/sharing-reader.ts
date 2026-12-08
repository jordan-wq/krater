// A reader that asks the node less often. The public node answers only about 7 contract reads a second, so the number of
// requests decides how long a visitor waits.
//  - The same read at the same pinned block is sent once, also while the first one is still on its way.
//  - Reads of Uniswap's StateView and Quoter that start together are packed into one request through Multicall3.
// Only those two are packed. Packed calls share one simulation, and a hostile token could use that to change what the
// calls after it see. StateView only reads, and the Quoter undoes its test trade and calls no other contract when the
// pool has no hook. Quotes of the few listed pools with a hook (usdc-pools.ts) get a pack of their own: the Quoter undoes
// whatever the hook did, and the answer is checked against a price read outside that pack.
// Calls to tokens, baskets, other hooks and Montra's router go out one by one, as before.
import { decodeFunctionResult, encodeFunctionData, keccak256, parseAbi, zeroAddress, type Abi, type Address, type Hex } from 'viem';
import { isTransportError, type Reader } from '../../../keeper/src/reader.js';

/** From Kinetiq's contract-addresses page. Not used unless the code there is the published Multicall3. */
export const MULTICALL3: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';
const MULTICALL3_HASH: Hex = '0xd5c15df687b16f2ff992fc8d767b4216323184a2bbc6ee2f9c398c318e770891';

const multicallAbi = parseAbi([
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3(Call3[] calls) view returns (Result[] returnData)',
]);

const PACK_MAX = 150;
const PACK_WAIT_MS = 5;
const KEEP_MAX = 5000;

type Call = Parameters<Reader['read']>[0];
interface Waiting { kind: 'read' | 'simulate'; call: Call; data: Hex; done: (v: unknown) => void; fail: (e: unknown) => void }

/** True when the address holds the published Multicall3. Without it everything still works, only slower. */
export async function hasMulticall3(r: Reader): Promise<boolean> {
  const code = await r.code(MULTICALL3);
  return !!code && keccak256(code) === MULTICALL3_HASH;
}

/** `packed` holds the verified contracts, or null to pack nothing. */
export function sharingReader(inner: Reader, packed: { stateView: Address; quoter: Address; hooks?: ReadonlySet<string> } | null): Reader {
  /** Which pack a call may go in. */
  const packOf = (kind: 'read' | 'simulate', a: Call): 'plain' | 'hooks' | null => {
    if (!packed) return null;
    const to = a.address.toLowerCase();
    if (kind === 'read') return to === packed.stateView.toLowerCase() ? 'plain' : null;
    const hooks = (a.args?.[0] as { poolKey?: { hooks?: string } } | undefined)?.poolKey?.hooks;
    if (to !== packed.quoter.toLowerCase() || !hooks) return null;
    return hooks === zeroAddress ? 'plain' : packed.hooks?.has(hooks.toLowerCase()) ? 'hooks' : null;
  };
  const known = new Map<string, Promise<unknown>>();
  // The same bytes can be decoded in two ways, so a read is only the same if its ABI is too.
  const abis = new WeakMap<Abi, number>();
  let abiCount = 0;
  const abiId = (abi: Abi): number => {
    let id = abis.get(abi);
    if (id === undefined) abis.set(abi, (id = abiCount++));
    return id;
  };

  const queues = new Map<string, Waiting[]>();

  async function send(block: bigint, batch: Waiting[]): Promise<void> {
    const alone = (w: Waiting) => inner[w.kind](w.call).then(w.done, w.fail);
    if (batch.length === 1) return alone(batch[0]!);
    let results: readonly { success: boolean; returnData: Hex }[];
    try {
      results = (await inner.read({
        address: MULTICALL3,
        abi: multicallAbi,
        functionName: 'aggregate3',
        args: [batch.map((w) => ({ target: w.call.address, allowFailure: true, callData: w.data }))],
        blockNumber: block,
      })) as typeof results;
      if (results.length !== batch.length) throw new Error('Multicall3 answered with the wrong number of results');
    } catch (e) {
      if (isTransportError(e)) return batch.forEach((w) => w.fail(e));
      results = [];
    }
    // A read that failed inside the pack may only have run out of gas there: ask again on its own.
    await Promise.all(batch.map((w, i) => {
      const r = results[i];
      if (!r?.success) return alone(w);
      try {
        w.done(decodeFunctionResult({ abi: w.call.abi, functionName: w.call.functionName, args: w.call.args as never, data: r.returnData }));
      } catch {
        return alone(w);
      }
    }));
  }

  function pack(name: 'plain' | 'hooks', kind: 'read' | 'simulate', call: Call, data: Hex, block: bigint): Promise<unknown> {
    return new Promise((done, fail) => {
      const id = `${name}:${block}`;
      let q = queues.get(id);
      if (!q) {
        queues.set(id, (q = []));
        setTimeout(() => {
          const all = queues.get(id)!;
          queues.delete(id);
          for (let i = 0; i < all.length; i += PACK_MAX) void send(block, all.slice(i, i + PACK_MAX));
        }, PACK_WAIT_MS);
      }
      q.push({ kind, call, data, done, fail });
    });
  }

  function once(kind: 'read' | 'simulate', a: Call): Promise<unknown> {
    // Without a pinned block the answer can change. A sender, value or changed state makes it another question.
    if (a.blockNumber === undefined || a.account || a.value !== undefined || a.stateOverride) return inner[kind](a);
    // One caller giving up must not fail the others. Callers with a time limit stop waiting by themselves (`scoped`).
    const { signal: _, ...call } = a;
    const block = a.blockNumber;
    const data = encodeFunctionData({ abi: a.abi, functionName: a.functionName, args: a.args as never });
    const key = `${kind}:${a.address.toLowerCase()}:${data}:${block}:${abiId(a.abi)}`;
    const hit = known.get(key);
    if (hit) return hit;
    const name = packOf(kind, a);
    const p = name ? pack(name, kind, call, data, block) : inner[kind](call);
    known.set(key, p);
    p.catch((e) => { if (isTransportError(e) && known.get(key) === p) known.delete(key); });
    if (known.size > KEEP_MAX) known.delete(known.keys().next().value!);
    return p;
  }

  return { ...inner, read: (a) => once('read', a), simulate: (a) => once('simulate', a) };
}
