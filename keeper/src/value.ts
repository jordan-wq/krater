import { encodeFunctionData, parseAbi, type Address } from "viem";
import { compositeAbi, erc20Abi, launchLensAbi, stateViewAbi, v4QuoterAbi } from "./abis.js";
import { poolId, shortfallBps, sortedKey, midOut, ceilDiv, eqAddr, type PoolKey } from "./pricing/poolmath.js";
import type { Confidence, PriceSource, QuoteOk } from "./pricing/types.js";
import { reasonOf } from "./pricing/errors.js";
import type { Reader } from "./reader.js";
import { mapLimit } from "./util.js";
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
  /** previews cannot work (balanceOf reverts or preview reverts). */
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
  /** Sum in HYPE wei; null when any leg is unpriceable or the previews are broken. Never a partial figure. */
  totalHype: bigint | null;
  /** Sum of the legs that did price (for display only, never to be traded on). */
  pricedHype: bigint;
  complete: boolean;
  reasons: string[];
  confidence: Confidence;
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
  reasons: string[];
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
  ) {}

  /** Checks that do not depend on share size. Cache the result per block. */
  async inspect(info: CompositeInfo, block: bigint): Promise<Health> {
    const flags: Flag[] = [];
    const opts = { blockNumber: block };
    let broken = false;

    let chainAssets: Address[] = [];
    try {
      chainAssets = (await this.r.read({ address: info.address, abi: compositeAbi, functionName: "assets", ...opts })) as Address[];
      const same = chainAssets.length === info.assets.length && chainAssets.every((x, i) => eqAddr(x, info.assets[i]!.address));
      if (!same) flags.push({ code: "snapshot-mismatch", detail: "assets() differs from the snapshot; snapshot ignored for this composite" });
    } catch (e) {
      flags.push({ code: "snapshot-mismatch", detail: `assets() failed: ${reasonOf(e)}` });
      broken = true;
    }
    try {
      const cm = (await this.r.read({ address: info.address, abi: compositeAbi, functionName: "claimMask", ...opts })) as bigint;
      if (cm !== info.claimMask) flags.push({ code: "snapshot-mismatch", detail: `claimMask ${cm} != snapshot ${info.claimMask}` });
    } catch {
      /* ignore: informational */
    }

    let supply: bigint | null = null;
    try {
      supply = (await this.r.read({ address: info.address, abi: compositeAbi, functionName: "totalSupply", ...opts })) as bigint;
      if (supply <= 10n ** 15n + 1n) flags.push({ code: "tiny-supply", detail: `supply ${supply} is only the locked share: holds no real money` });
    } catch (e) {
      flags.push({ code: "preview-reverts", detail: `totalSupply failed: ${reasonOf(e)}` });
      broken = true;
    }

    const balances = await mapLimit(info.assets, this.concurrency, async (a) => {
      try {
        return (await this.r.read({ address: a.address, abi: erc20Abi, functionName: "balanceOf", args: [info.address], ...opts })) as bigint;
      } catch (e) {
        flags.push({ code: "balanceOf-reverts", asset: a.address, detail: `${a.symbol}.balanceOf(composite) reverts (${reasonOf(e)}): previews and redeem are broken` });
        broken = true;
        return null;
      }
    });

    // Frozen suspects: a 1-unit transfer out of the composite reverts although it holds the asset.
    const frozen: number[] = [];
    await mapLimit(info.assets, this.concurrency, async (a, i) => {
      const bal = balances[i];
      if (bal === null || bal === undefined || bal === 0n) return;
      const ok = await this.r.callSucceeds({
        to: a.address,
        data: encodeFunctionData({ abi: transferAbi, functionName: "transfer", args: [PROBE_TO, 1n] }),
        account: info.address,
        ...opts,
      });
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
        const marked = ((info.claimMask >> BigInt(i)) & 1n) === 1n;
        flags.push(
          marked
            ? { code: "unharvested-rewards", asset: a.address, detail: `${a.symbol}: ${e} reward-wei earned, not harvested (mint harvests first, redeem does not)` }
            : { code: "stranded-rewards", asset: a.address, detail: `${a.symbol}: ${e} reward-wei earned but the claim bit is not set: stranded` },
        );
      } catch {
        /* not a launch token, or no rewards view: nothing to flag */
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
      ...base, amounts: null, legs: [], totalHype: null, pricedHype: 0n, complete: false, reasons: [reason], confidence: "none",
    });
    if (h.broken) return failed("composite previews are broken (see flags)");
    let amounts: bigint[];
    try {
      amounts = [
        ...((await this.r.read({
          address: info.address,
          abi: compositeAbi,
          functionName: kind === "redeem" ? "previewRedeem" : "previewMint",
          args: [shares],
          blockNumber: h.block,
        })) as readonly bigint[]),
      ];
    } catch (e) {
      return failed(`${kind === "redeem" ? "previewRedeem" : "previewMint"} reverts: ${reasonOf(e)}`);
    }
    if (amounts.length !== info.assets.length) return failed("preview length differs from asset count");

    // Independent derivation from balances (the contract's documented rounding). A mismatch is a flag, not a guess.
    const reasons: string[] = [];
    if (h.supply !== null && h.supply > 0n) {
      amounts.forEach((amt, i) => {
        const bal = h.balances[i];
        if (bal === null || bal === undefined) return;
        const f = kind === "redeem" ? (bal * shares) / h.supply! : ceilDiv(bal * shares, h.supply!);
        if (f !== amt) reasons.push(`${info.assets[i]!.symbol}: preview ${amt} != balance formula ${f} (mid-call state or gifts?)`);
      });
    }

    const legs = await mapLimit(info.assets, this.concurrency, async (a, i): Promise<Leg> => {
      const amount = amounts[i]!;
      const leg: Leg = { index: i, asset: a.address, symbol: a.symbol, decimals: a.decimals, amount, status: "priced" };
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
      const q =
        kind === "redeem"
          ? await this.prices.quoteSell(a.address, amount, { blockNumber: h.block })
          : await this.prices.quoteBuy(a.address, amount, { blockNumber: h.block });
      if (q.ok) leg.quote = q;
      else {
        leg.status = "unpriceable";
        leg.reason = q.reason;
      }
      return leg;
    });

    let total = 0n;
    let conf: Confidence = "high";
    let complete = true;
    for (const l of legs) {
      if (l.status === "unpriceable") {
        complete = false;
        reasons.push(`${l.symbol} (${l.asset}): ${l.reason}`);
      } else if (l.status === "skipped-frozen") reasons.push(`${l.symbol}: ${l.reason}`);
      if (l.quote) {
        total += l.quote.amountHype;
        conf = minConf(conf, l.quote.confidence);
      }
    }
    return {
      ...base,
      amounts,
      legs,
      totalHype: complete ? total : null,
      pricedHype: total,
      complete,
      reasons,
      confidence: complete ? conf : "none",
    };
  }

  /** The composite's own hookless pool vs native HYPE (0.30%, spacing 60), read through StateView and the v4 Quoter. */
  async poolReport(info: CompositeInfo, h: Health, shares: bigint, redeem: SideResult, mint: SideResult): Promise<PoolReport> {
    const key = sortedKey(zeroAddress, info.address, 3000, 60);
    const id = poolId(key);
    const opts = { blockNumber: h.block };
    const rep: PoolReport = {
      key, poolId: id, exists: false, liquidity: null, midHype: null, buyCostHype: null, sellProceedsHype: null,
      midGapBps: null, buyRedeemBps: null, mintSellBps: null, reasons: [],
    };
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
    if (rep.liquidity === 0n) rep.reasons.push("zero in-range liquidity");

    const quoteOpt = async (fn: "quoteExactOutputSingle" | "quoteExactInputSingle", zeroForOne: boolean) => {
      try {
        const res = (await this.r.simulate({
          address: this.addr.quoter,
          abi: v4QuoterAbi,
          functionName: fn,
          args: [{ poolKey: key, zeroForOne, exactAmount: shares, hookData: "0x" }],
          ...opts,
        })) as readonly [bigint, bigint];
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
    else if (rv > 0n) {
      if (rep.midHype !== null) {
        const g = shortfallBps(rv, rep.midHype); // (value - mid)/value
        rep.midGapBps = g === null ? null : -g; // positive when pool above value
      }
      if (rep.buyCostHype !== null && rep.buyCostHype > 0n) rep.buyRedeemBps = Number(((rv - rep.buyCostHype) * 10_000n) / rep.buyCostHype);
    }
    if (mc === null) rep.reasons.push("mint cost incomplete: mint-and-sell gap not computed");
    else if (mc > 0n && rep.sellProceedsHype !== null) rep.mintSellBps = Number(((rep.sellProceedsHype - mc) * 10_000n) / mc);
    return rep;
  }

  async size(info: CompositeInfo, h: Health, shares: bigint): Promise<SizeReport> {
    const redeem = await this.redeemSide(info, h, shares);
    const mint = await this.mintSide(info, h, shares);
    const pool = await this.poolReport(info, h, shares, redeem, mint);
    return { shares, redeem, mint, pool };
  }
}

