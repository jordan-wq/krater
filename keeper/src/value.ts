import { encodeFunctionData, parseAbi, type Address } from "viem";
import { compositeAbi, erc20Abi, launchLensAbi, stateViewAbi, v4QuoterAbi } from "./abis.js";
import { depthProblem } from "./pricing/depth.js";
import { poolId, shortfallBps, sortedKey, midOut, ceilDiv, eqAddr, type PoolKey } from "./pricing/poolmath.js";
import { MAX_PRICE_IMPACT_BPS, MIN_DEPTH_HYPE } from "./pricing/thresholds.js";
import type { Confidence, PriceSource, QuoteOk } from "./pricing/types.js";
import { reasonOf } from "./pricing/errors.js";
import { isTransportError, type Reader } from "./reader.js";
import { mapLimit } from "./util.js";
import type { SitePools } from "./sitepools.js";
import { zeroAddress } from "viem";

// ---- inputs (from deployments/composites.elysium-99901.snapshot.json) ----

export interface AssetInfo {
  address: Address;
  symbol: string;
  decimals: number;
}
export interface CompositeInfo {
  index: number;
  address: Address;
  name: string;
  symbol: string;
  claimMask: bigint;
  assets: AssetInfo[];
}

export interface Flag {
  code:
    | "snapshot-mismatch"
    | "balanceOf-reverts"
    | "preview-reverts"
    | "preview-mismatch"
    | "frozen-suspect"
    | "stranded-rewards"
    | "unharvested-rewards"
    | "rewards-unknown"
    | "rpc-error"
    | "tiny-supply";
  asset?: Address;
  detail: string;
}

export interface Addresses {
  stateView: Address;
  quoter: Address;
  lens: Address;
}

export interface Health {
  composite: Address;
  block: bigint;
  supply: bigint | null;
  balances: (bigint | null)[];
  /** Index of every asset whose transfer from the composite reverts (suspected frozen); redeem would need skipMask. */
  frozen: number[];
  /** Nothing may be valued: previews cannot work, the snapshot disagrees with the chain, or a check could not be run. */
  broken: boolean;
  flags: Flag[];
}

export type LegStatus = "priced" | "zero-amount" | "unpriceable" | "skipped-frozen";
export interface Leg {
  index: number;
  asset: Address;
  symbol: string;
  decimals: number;
  amount: bigint;
  status: LegStatus;
  quote?: QuoteOk;
  reason?: string;
}

export interface SideResult {
  kind: "redeem" | "mint";
  shares: bigint;
  block: bigint;
  amounts: bigint[] | null;
  legs: Leg[];
  /**
   * Sum in HYPE wei; null when any leg is unpriceable or skipped as frozen, when no leg priced at all, or when the
   * composite is broken. Never a partial figure. A number here is not by itself usable: check `decisionGrade`.
   */
  totalHype: bigint | null;
  complete: boolean;
  /** Asset units left behind because the asset looks frozen (redeem with skipMask forfeits them). */
  forfeited: { asset: Address; symbol: string; amount: bigint }[];
  reasons: string[];
  confidence: Confidence;
  /** True only if complete, no health flag or check objects, and confidence is above `low`. Act on nothing else. */
  decisionGrade: boolean;
}

export interface PoolReport {
  key: PoolKey;
  poolId: `0x${string}`;
  exists: boolean;
  liquidity: bigint | null;
  /** HYPE the pool's mid price gives for `shares`. */
  midHype: bigint | null;
  /** HYPE to buy `shares` in the pool (Quoter exact-out), and HYPE received selling `shares` (Quoter exact-in). */
  buyCostHype: bigint | null;
  sellProceedsHype: bigint | null;
  /** (mid - redeem value) / redeem value, bps. Positive: pool above value. */
  midGapBps: number | null;
  /** Before gas: (redeem value - pool buy cost) / buy cost. Buy shares, redeem, sell assets. */
  buyRedeemBps: number | null;
  /** Before gas: (pool sell proceeds - mint cost) / mint cost. Buy assets, mint, sell shares. */
  mintSellBps: number | null;
  /** Before gas: (mint cost - pool buy cost) / mint cost. Positive: buying `shares` from the pool costs less than minting them. */
  buyMintBps: number | null;
  reasons: string[];
  /** The weakest of both value sides and of the pool itself (graded like a leg: quotes, impact, executable depth). */
  confidence: Confidence;
  /** True only with both executable pool quotes, both sides decision-grade and confidence above `low`. */
  decisionGrade: boolean;
}

export interface SizeReport {
  shares: bigint;
  redeem: SideResult;
  mint: SideResult;
  pool: PoolReport;
}

const rankConf: Confidence[] = ["none", "low", "medium", "high"];
const minConf = (a: Confidence, b: Confidence) => (rankConf.indexOf(a) <= rankConf.indexOf(b) ? a : b);

const transferAbi = parseAbi(["function transfer(address to, uint256 amount) returns (bool)"]);
const PROBE_TO: Address = "0x0000000000000000000000000000000000000001";

export class ValueCalculator {
  constructor(
    private readonly r: Reader,
    private readonly addr: Addresses,
    private readonly prices: PriceSource,
    private readonly concurrency = 8,
    /** Composite pools allowed to exist (see sitepools.ts). The runtime always passes it; only unit tests omit it. */
    private readonly sitePools?: SitePools,
  ) {}

  /** Checks that do not depend on share size. Cache the result per block. */
  async inspect(info: CompositeInfo, block: bigint): Promise<Health> {
    const flags: Flag[] = [];
    const opts = { blockNumber: block };
    let broken = false;

    /** Records a failed read. A transport failure means "unknown", never "reverted". */
    const unreadable = (what: string, e: unknown, revertCode: Flag["code"], asset?: Address) => {
      const transport = isTransportError(e);
      flags.push({
        code: transport ? "rpc-error" : revertCode,
        ...(asset ? { asset } : {}),
        detail: `${what} ${transport ? "could not be read" : "reverts"}: ${reasonOf(e)}`,
      });
    };

    try {
      const chainAssets = (await this.r.read({ address: info.address, abi: compositeAbi, functionName: "assets", ...opts })) as Address[];
      const same = chainAssets.length === info.assets.length && chainAssets.every((x, i) => eqAddr(x, info.assets[i]!.address));
      if (!same) {
        flags.push({ code: "snapshot-mismatch", detail: "assets() differs from the snapshot: composite not valued" });
        broken = true;
      }
    } catch (e) {
      unreadable("assets()", e, "snapshot-mismatch");
      broken = true;
    }
    let claimMask = info.claimMask;
    try {
      claimMask = (await this.r.read({ address: info.address, abi: compositeAbi, functionName: "claimMask", ...opts })) as bigint;
      if (claimMask !== info.claimMask) flags.push({ code: "snapshot-mismatch", detail: `claimMask ${claimMask} != snapshot ${info.claimMask}` });
    } catch (e) {
      unreadable("claimMask()", e, "rewards-unknown");
    }

    let supply: bigint | null = null;
    try {
      supply = (await this.r.read({ address: info.address, abi: compositeAbi, functionName: "totalSupply", ...opts })) as bigint;
      if (supply <= 10n ** 15n + 1n) flags.push({ code: "tiny-supply", detail: `supply ${supply} is only the locked share: holds no real money` });
    } catch (e) {
      unreadable("totalSupply()", e, "preview-reverts");
      broken = true;
    }

    const balances = await mapLimit(info.assets, this.concurrency, async (a) => {
      try {
        return (await this.r.read({ address: a.address, abi: erc20Abi, functionName: "balanceOf", args: [info.address], ...opts })) as bigint;
      } catch (e) {
        unreadable(`${a.symbol}.balanceOf(composite)`, e, "balanceOf-reverts", a.address);
        broken = true;
        return null;
      }
    });

    await mapLimit(info.assets, this.concurrency, async (a) => {
      try {
        const d = Number(await this.r.read({ address: a.address, abi: erc20Abi, functionName: "decimals", ...opts }));
        if (d !== a.decimals) flags.push({ code: "snapshot-mismatch", asset: a.address, detail: `${a.symbol}: decimals() ${d} != snapshot ${a.decimals}` });
      } catch (e) {
        unreadable(`${a.symbol}.decimals()`, e, "snapshot-mismatch", a.address);
      }
    });

    // Frozen suspects: a 1-unit transfer out of the composite reverts although it holds the asset.
    const frozen: number[] = [];
    await mapLimit(info.assets, this.concurrency, async (a, i) => {
      const bal = balances[i];
      if (bal === null || bal === undefined || bal === 0n) return;
      let ok: boolean;
      try {
        ok = await this.r.callSucceeds({
          to: a.address,
          data: encodeFunctionData({ abi: transferAbi, functionName: "transfer", args: [PROBE_TO, 1n] }),
          account: info.address,
          ...opts,
        });
      } catch (e) {
        flags.push({ code: "rpc-error", asset: a.address, detail: `${a.symbol}: frozen probe could not be run: ${reasonOf(e)}` });
        broken = true;
        return;
      }
      if (!ok) {
        frozen.push(i);
        flags.push({ code: "frozen-suspect", asset: a.address, detail: `${a.symbol}: a 1-unit transfer from the composite reverts (simulation); redeem needs it in skipMask` });
      }
    });
    frozen.sort((x, y) => x - y);

    // Rewards: only Montra launch tokens accrue them. Unmarked => stranded; marked => waiting for harvest.
    await mapLimit(info.assets, this.concurrency, async (a, i) => {
      try {
        const earned = (await this.r.read({
          address: this.addr.lens,
          abi: launchLensAbi,
          functionName: "earnedMany",
          args: [a.address, [info.address]],
          ...opts,
        })) as readonly bigint[];
        const e = earned[0] ?? 0n;
        if (e === 0n) return;
        const marked = ((claimMask >> BigInt(i)) & 1n) === 1n;
        flags.push(
          marked
            ? { code: "unharvested-rewards", asset: a.address, detail: `${a.symbol}: ${e} reward-wei earned, not harvested (mint harvests first, redeem does not)` }
            : { code: "stranded-rewards", asset: a.address, detail: `${a.symbol}: ${e} reward-wei earned but the claim bit is not set: stranded` },
        );
      } catch (e) {
        // A revert means "not a launch token, or no rewards view": nothing to flag.
        if (isTransportError(e)) flags.push({ code: "rewards-unknown", asset: a.address, detail: `${a.symbol}: rewards could not be read: ${reasonOf(e)}` });
      }
    });

    return { composite: info.address, block, supply, balances, frozen, broken, flags };
  }

  async redeemSide(info: CompositeInfo, h: Health, shares: bigint): Promise<SideResult> {
    return this.side("redeem", info, h, shares);
  }
  async mintSide(info: CompositeInfo, h: Health, shares: bigint): Promise<SideResult> {
    return this.side("mint", info, h, shares);
  }

  private async side(kind: "redeem" | "mint", info: CompositeInfo, h: Health, shares: bigint): Promise<SideResult> {
    const base = { kind, shares, block: h.block } as const;
    const failed = (reason: string): SideResult => ({
      ...base, amounts: null, legs: [], totalHype: null, complete: false, forfeited: [], reasons: [reason], confidence: "none", decisionGrade: false,
    });
    if (h.broken) return failed("composite is not valued: broken (see flags)");
    if (info.assets.length === 0) return failed("composite has no assets");
    if (shares <= 0n) return failed("share amount must be positive");
    const fn = kind === "redeem" ? "previewRedeem" : "previewMint";
    let amounts: bigint[];
    try {
      amounts = [
        ...((await this.r.read({ address: info.address, abi: compositeAbi, functionName: fn, args: [shares], blockNumber: h.block })) as readonly bigint[]),
      ];
    } catch (e) {
      return failed(`${fn} ${isTransportError(e) ? "could not be read" : "reverts"}: ${reasonOf(e)}`);
    }
    if (amounts.length !== info.assets.length) return failed("preview length differs from asset count");

    const reasons: string[] = [];
    let cap: Confidence = "high";
    let objected = false;
    /** Something that makes this result unfit to act on. */
    const object = (why: string, to: Confidence) => {
      reasons.push(`not decision-grade: ${why}`);
      cap = minConf(cap, to);
      objected = true;
    };

    // Independent derivation from balances (the contract's documented rounding). A mismatch is a flag, not a guess.
    if (h.supply === null || h.supply === 0n) object(`balance formula not checked (supply ${h.supply === null ? "unknown" : "is 0"})`, "low");
    else {
      amounts.forEach((amt, i) => {
        const bal = h.balances[i];
        if (bal === null || bal === undefined) return object(`${info.assets[i]!.symbol}: balance formula not checked (balance unknown)`, "low");
        const f = kind === "redeem" ? (bal * shares) / h.supply! : ceilDiv(bal * shares, h.supply!);
        if (f !== amt) object(`${info.assets[i]!.symbol}: preview ${amt} != balance formula ${f} (mid-call state or gifts?)`, "low");
      });
    }
    for (const f of h.flags) {
      if (f.code === "frozen-suspect" || f.code === "tiny-supply" || f.code === "snapshot-mismatch") object(`${f.code}: ${f.detail}`, "low");
      else if (f.code === "stranded-rewards" || f.code === "unharvested-rewards" || f.code === "rewards-unknown" || f.code === "rpc-error")
        object(`${f.code}: ${f.detail}`, "medium");
    }

    const legs = await mapLimit(info.assets, this.concurrency, async (a, i): Promise<Leg> => {
      const amount = amounts[i]!;
      const leg: Leg = { index: i, asset: a.address, symbol: a.symbol, decimals: a.decimals, amount, status: "priced" };
      const unpriceable = (why: string) => {
        leg.status = "unpriceable";
        leg.reason = why;
        return leg;
      };
      if (kind === "redeem" && h.frozen.includes(i)) {
        leg.status = "skipped-frozen";
        leg.reason = "suspected frozen: left behind via skipMask, slice forfeited";
        return leg;
      }
      if (amount === 0n) {
        leg.status = "zero-amount";
        leg.reason = "rounds to zero at this size";
        return leg;
      }
      try {
        const q =
          kind === "redeem"
            ? await this.prices.quoteSell(a.address, amount, { blockNumber: h.block })
            : await this.prices.quoteBuy(a.address, amount, { blockNumber: h.block });
        if (!q.ok) return unpriceable(q.reason);
        if (q.stale) return unpriceable("stale quote");
        if (q.amountHype <= 0n) return unpriceable("quote of zero HYPE for a non-zero amount");
        leg.quote = q;
        return leg;
      } catch (e) {
        return unpriceable(reasonOf(e));
      }
    });

    // Legs are quoted one at a time; legs that go through the same pool move each other's price.
    const users = new Map<string, number>();
    const idsOf = (l: Leg) => [...new Set((l.quote?.hops ?? []).map((x) => poolId(x.key)))];
    for (const l of legs) for (const id of idsOf(l)) users.set(id, (users.get(id) ?? 0) + 1);
    for (const l of legs) {
      if (!l.quote || !idsOf(l).some((id) => (users.get(id) ?? 0) > 1)) continue;
      l.quote = { ...l.quote, confidence: "low", notes: [...l.quote.notes, "shares a pool with another leg: the independent quotes are optimistic"] };
      object(`${l.symbol}: shares a pool with another leg`, "low");
    }

    let total = 0n;
    let priced = 0;
    let conf: Confidence = cap;
    let complete = true;
    const forfeited: SideResult["forfeited"] = [];
    for (const l of legs) {
      if (l.status === "unpriceable") {
        complete = false;
        reasons.push(`${l.symbol} (${l.asset}): ${l.reason}`);
      } else if (l.status === "skipped-frozen") {
        complete = false;
        forfeited.push({ asset: l.asset, symbol: l.symbol, amount: l.amount });
        reasons.push(`${l.symbol}: ${l.reason} (${l.amount} units)`);
      }
      if (l.quote) {
        priced++;
        total += l.quote.amountHype;
        conf = minConf(conf, l.quote.confidence);
      }
    }
    if (priced === 0) {
      complete = false;
      reasons.push("no leg was priced: there is no value to report");
    }
    const confidence: Confidence = complete ? conf : "none";
    return {
      ...base,
      amounts,
      legs,
      totalHype: complete ? total : null,
      complete,
      forfeited,
      reasons,
      confidence,
      decisionGrade: complete && !objected && (confidence === "medium" || confidence === "high"),
    };
  }

  /** The composite's own hookless pool vs native HYPE (0.30%, spacing 60), read through StateView and the v4 Quoter. */
  async poolReport(info: CompositeInfo, h: Health, shares: bigint, redeem: SideResult, mint: SideResult): Promise<PoolReport> {
    const key = sortedKey(zeroAddress, info.address, 3000, 60);
    const id = poolId(key);
    const opts = { blockNumber: h.block };
    const rep: PoolReport = {
      key, poolId: id, exists: false, liquidity: null, midHype: null, buyCostHype: null, sellProceedsHype: null,
      midGapBps: null, buyRedeemBps: null, mintSellBps: null, buyMintBps: null, reasons: [], confidence: "none", decisionGrade: false,
    };
    if (this.sitePools) {
      const listed = this.sitePools.get(info.address.toLowerCase());
      if (listed !== id) {
        rep.reasons.push(
          listed === undefined
            ? "no pool: not in Montra's site pool list"
            : `no pool: listed pool id ${listed} does not match the HYPE 0.30%/60 hookless PoolKey (${id})`,
        );
        return rep;
      }
    }
    let sqrt = 0n;
    try {
      const s = (await this.r.read({ address: this.addr.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [id], ...opts })) as readonly [bigint, number, number, number];
      sqrt = s[0];
      rep.liquidity = (await this.r.read({ address: this.addr.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [id], ...opts })) as bigint;
    } catch (e) {
      rep.reasons.push(`StateView read failed: ${reasonOf(e)}`);
      return rep;
    }
    if (sqrt === 0n) {
      rep.reasons.push("no pool (not initialised)");
      return rep;
    }
    rep.exists = true;
    // native is currency0, so the pool price is shares per HYPE: HYPE for `shares` = shares * 2^192 / sqrt^2 (the 1->0 direction)
    rep.midHype = midOut(sqrt, false, shares);
    if (rep.liquidity === 0n) {
      // Quoting an empty pool walks thousands of empty tick words (very slow on a fork, pointless anyway).
      rep.reasons.push("zero in-range liquidity: executable pool quotes skipped, gap not computed");
      return rep;
    }

    const quoteOpt = async (fn: "quoteExactOutputSingle" | "quoteExactInputSingle", zeroForOne: boolean) => {
      try {
        const res = (await this.r.simulate({
          address: this.addr.quoter,
          abi: v4QuoterAbi,
          functionName: fn,
          args: [{ poolKey: key, zeroForOne, exactAmount: shares, hookData: "0x" }],
          ...opts,
        })) as readonly [bigint, bigint];
        if (res[0] <= 0n) {
          rep.reasons.push(`${fn === "quoteExactOutputSingle" ? "buy" : "sell"} ${shares} shares in pool: quote of zero, ignored`);
          return null;
        }
        return res[0];
      } catch (e) {
        rep.reasons.push(`${fn === "quoteExactOutputSingle" ? "buy" : "sell"} ${shares} shares in pool: ${reasonOf(e)}`);
        return null;
      }
    };
    rep.buyCostHype = await quoteOpt("quoteExactOutputSingle", true);
    rep.sellProceedsHype = await quoteOpt("quoteExactInputSingle", false);

    const rv = redeem.totalHype;
    const mc = mint.totalHype;
    if (rv === null) rep.reasons.push("redeem value incomplete: gap not computed");
    else if (rv <= 0n) rep.reasons.push("redeem value is 0: gap not computed");
    else {
      if (rep.midHype !== null) {
        const g = shortfallBps(rv, rep.midHype); // (value - mid)/value
        rep.midGapBps = g === null ? null : 0 - g; // positive when pool above value; 0 - 0 is +0
      }
      if (rep.buyCostHype !== null) rep.buyRedeemBps = Number(((rv - rep.buyCostHype) * 10_000n) / rep.buyCostHype);
    }
    if (mc === null) rep.reasons.push("mint cost incomplete: mint-and-sell gap not computed");
    else if (mc <= 0n) rep.reasons.push("mint cost is 0: mint-and-sell gap not computed");
    else {
      if (rep.sellProceedsHype !== null) rep.mintSellBps = Number(((rep.sellProceedsHype - mc) * 10_000n) / mc);
      if (rep.buyCostHype !== null) rep.buyMintBps = Number(((mc - rep.buyCostHype) * 10_000n) / mc);
    }
    if (rep.buyCostHype === null || rep.sellProceedsHype === null) {
      rep.reasons.push("not decision-grade: an executable pool quote is missing");
      return rep;
    }
    const own = await this.poolProblems(key, sqrt, rep.liquidity!, shares, rep.buyCostHype, rep.sellProceedsHype, h.block);
    rep.reasons.push(...own.map((x) => `not decision-grade: ${x}`));
    rep.confidence = minConf(minConf(redeem.confidence, mint.confidence), own.length ? "low" : "medium");
    rep.decisionGrade = redeem.decisionGrade && mint.decisionGrade && rep.confidence === "medium";
    return rep;
  }

  /** What is wrong with the composite's own pool as a price to trade at (empty when nothing). Native is currency0. */
  private async poolProblems(key: PoolKey, sqrt: bigint, liquidity: bigint, shares: bigint, buyCost: bigint, proceeds: bigint, block: bigint): Promise<string[]> {
    const out: string[] = [];
    const impacts: [string, number | null][] = [
      ["buy", shortfallBps(midOut(sqrt, true, buyCost), shares)],
      ["sell", shortfallBps(midOut(sqrt, false, shares), proceeds)],
    ];
    for (const [side, impact] of impacts) {
      if (impact === null) out.push(`pool ${side} impact unknown`);
      else if (impact >= MAX_PRICE_IMPACT_BPS || impact < 0) out.push(`pool ${side} price impact ${impact} bps`);
    }
    const quoteIn = (zeroForOne: boolean) => async (amountIn: bigint) => {
      const res = (await this.r.simulate({
        address: this.addr.quoter,
        abi: v4QuoterAbi,
        functionName: "quoteExactInputSingle",
        args: [{ poolKey: key, zeroForOne, exactAmount: amountIn, hookData: "0x" }],
        blockNumber: block,
      })) as readonly [bigint, bigint];
      return res[0];
    };
    const virtualReserve = (liquidity << 96n) / sqrt; // HYPE side
    for (const [side, trade, toInput, zeroForOne] of [
      ["buy", buyCost, (x: bigint) => x, true],
      ["sell", proceeds, (x: bigint) => midOut(sqrt, true, x), false],
    ] as const) {
      try {
        const problem = await depthProblem({ virtualReserve, floor: MIN_DEPTH_HYPE, trade, toInput, quoteIn: quoteIn(zeroForOne) });
        if (problem) out.push(`pool ${side}: ${problem}`);
      } catch (e) {
        out.push(`pool ${side}: depth could not be checked: ${reasonOf(e)}`);
      }
    }
    return out;
  }

  async size(info: CompositeInfo, h: Health, shares: bigint): Promise<SizeReport> {
    const redeem = await this.redeemSide(info, h, shares);
    const mint = await this.mintSide(info, h, shares);
    const pool = await this.poolReport(info, h, shares, redeem, mint);
    return { shares, redeem, mint, pool };
  }
}

