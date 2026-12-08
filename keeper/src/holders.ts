import { concatHex, encodeAbiParameters, getAddress, keccak256, zeroAddress, type Address, type Hex } from "viem";

// Who held KRATER, how much and for how long, and the Merkle tree KraterPour checks. Pure functions: the same chain data
// always gives the same list, so anyone can make it again and compare the root.

export interface Transfer {
  from: Address;
  to: Address;
  value: bigint;
  /** Block time in seconds. */
  time: bigint;
}

export interface Holding {
  address: Address;
  /** Token wei times seconds. */
  weight: bigint;
}

const MAX_WEIGHT = 2n ** 128n - 1n;

/**
 * Balance times seconds for every address, over [start, end]. `transfers` must be all of the token's, in chain order.
 * Tokens bought and sold in the same block weigh nothing, so borrowed money earns nothing. Addresses under `minimum`
 * weight are left out: without it, anyone could add a hundred thousand wallets with one wei each.
 */
export function weigh(transfers: readonly Transfer[], start: bigint, end: bigint, excluded: ReadonlySet<string>, minimum = 1n): { holdings: Holding[]; total: bigint; balances: Map<Address, bigint> } {
  if (end <= start) throw new Error("the period is empty");
  const balances = new Map<Address, bigint>();
  const since = new Map<Address, bigint>();
  const weights = new Map<Address, bigint>();
  const book = (who: Address, now: bigint) => {
    const from = since.get(who) ?? start;
    if (now > from) weights.set(who, (weights.get(who) ?? 0n) + (balances.get(who) ?? 0n) * (now - from));
    since.set(who, now > start ? now : start);
  };
  let last = 0n;
  for (const t of transfers) {
    if (t.time < last) throw new Error("transfers are not in chain order");
    last = t.time;
    if (t.time > end) break;
    for (const [who, change] of [[getAddress(t.from), -t.value], [getAddress(t.to), t.value]] as const) {
      if (who === zeroAddress) continue;
      book(who, t.time);
      const next = (balances.get(who) ?? 0n) + change;
      if (next < 0n) throw new Error(`${who} sent more than it had: some transfers are missing`);
      balances.set(who, next);
    }
  }
  for (const who of balances.keys()) book(who, end);
  const holdings = [...weights]
    .filter(([a, w]) => w > 0n && w >= minimum && !excluded.has(a.toLowerCase()))
    .map(([address, weight]) => ({ address, weight }))
    .sort((a, b) => (a.address.toLowerCase() < b.address.toLowerCase() ? -1 : 1));
  const total = holdings.reduce((s, h) => s + h.weight, 0n);
  if (total > MAX_WEIGHT) throw new Error("the total weight does not fit the contract");
  return { holdings, total, balances };
}

/** The weight of holding `minHolding` (wei) for the whole period. Holding twice as much for half of it counts the same. */
export function minimumWeight(minHolding: bigint, start: bigint, end: bigint): bigint {
  return minHolding * (end - start);
}

/** Same as KraterPour.leaf. */
export function leafOf(chainId: number, pour: Address, round: bigint, h: Holding): Hex {
  return keccak256(
    keccak256(
      encodeAbiParameters(
        [{ type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }],
        [BigInt(chainId), pour, round, h.address, h.weight],
      ),
    ),
  );
}

const pair = (a: Hex, b: Hex): Hex => keccak256(BigInt(a) < BigInt(b) ? concatHex([a, b]) : concatHex([b, a]));

/** Sorted leaves, sorted pairs; a node without a partner moves up unchanged. `proofs[i]` belongs to `leaves[i]`. */
export function tree(leaves: readonly Hex[]): { root: Hex; proofs: Hex[][] } {
  if (leaves.length === 0) throw new Error("nobody is on the list");
  const order = leaves.map((_, i) => i).sort((a, b) => (BigInt(leaves[a]!) < BigInt(leaves[b]!) ? -1 : 1));
  const proofs: Hex[][] = leaves.map(() => []);
  let level = order.map((i) => ({ hash: leaves[i]!, members: [i] }));
  while (level.length > 1) {
    const up: typeof level = [];
    for (let i = 0; i < level.length; i += 2) {
      const a = level[i]!;
      const b = level[i + 1];
      if (!b) {
        up.push(a);
        continue;
      }
      for (const m of a.members) proofs[m]!.push(b.hash);
      for (const m of b.members) proofs[m]!.push(a.hash);
      up.push({ hash: pair(a.hash, b.hash), members: a.members.concat(b.members) });
    }
    level = up;
  }
  return { root: level[0]!.hash, proofs };
}

export function proves(root: Hex, leaf: Hex, proof: readonly Hex[]): boolean {
  return proof.reduce(pair, leaf) === root;
}
