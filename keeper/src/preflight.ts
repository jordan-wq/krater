#!/usr/bin/env node
// Read-only check of a basket before the admin names it (KraterPour.proposeBasket): two prices per part, what each pool
// can take, whether it can still be minted, and a first price. Sends nothing. A pass is not a promise of safety.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeFunctionData, getAddress, parseAbi, stringToHex, zeroAddress, type Address } from "viem";
import { compositeAbi, erc20Abi } from "./abis.js";
import { REGISTRY } from "./pinned.js";
import { reasonOf } from "./pricing/errors.js";
import { scrubUrls } from "./reader.js";
import { boot, parseTarget } from "./runtime.js";
import { LISTED, withUsdcPools } from "./usdc-pools.js";
import { hyperliquid, secondPrices } from "./second-price.js";
import { fmtHype } from "./util.js";
import { ValueCalculator, type CompositeInfo } from "./value.js";

export interface Facts {
  isComposite: boolean;
  broken: boolean;
  /** Symbols of tokens that look frozen. */
  frozen: string[];
  harvestOk: boolean;
  /** HYPE to buy the parts of one share; null when any part has no price. */
  mintCostHype: bigint | null;
  legs: {
    symbol: string;
    asset: Address;
    /** The pool's mid value of this part of one share; null when it has no price. */
    poolMidHype: bigint | null;
    second: { ok: true; hype: bigint } | { ok: false; why: string; failed?: boolean };
    /** HYPE itself: there is no pool to measure. */
    isHype?: boolean;
    /** HYPE the largest sale within the price limit brings; null when it could not be quoted. */
    depthHype: bigint | null;
    /** Priced through a Nest USDC pool: code we have not reviewed, that one wallet can change. */
    hooked?: boolean;
  }[];
}

export function judge(f: Facts, maxGapBps: number): { firstPrice: bigint | null; problems: string[]; warnings: string[] } {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (!f.isComposite) problems.push("not a Montra basket (the factory does not know it)");
  if (f.broken) problems.push("the basket could not be checked");
  if (f.frozen.length) problems.push(`looks frozen: ${f.frozen.join(", ")}`);
  if (!f.harvestOk) problems.push("collecting its rewards fails, so every mint would fail");
  if (f.mintCostHype === null) problems.push("a part has no price");
  for (const l of f.legs) {
    if (l.hooked) {
      if (l.second.ok) warnings.push(`${l.symbol}: priced through a Nest pool that one wallet can change`);
      else problems.push(`${l.symbol}: priced only through a Nest pool that one wallet can change, with nothing to compare`);
    }
    if (!l.isHype && !l.depthHype) problems.push(`${l.symbol}: its pool takes no sale near its price, or that could not be measured`);
    if (!l.second.ok && l.second.failed) problems.push(`${l.symbol}: the second price could not be looked up (${l.second.why}): run again`);
    if (l.second.ok && l.second.hype <= 0n) problems.push(`${l.symbol}: the second price is zero`);
    if (l.poolMidHype === null) problems.push(`${l.symbol}: no pool price, so nothing to compare`);
    else if (!l.second.ok) {
      if (!l.second.failed) warnings.push(`${l.symbol}: one price only (${l.second.why})`);
    } else if (l.second.hype > 0n) {
      const gap = Number(((l.poolMidHype - l.second.hype) * 10_000n) / l.second.hype);
      if (Math.abs(gap) > maxGapBps) problems.push(`${l.symbol}: the two prices disagree by ${(gap / 100).toFixed(2)}%`);
    }
  }
  // The first price comes from buying quotes, so it is compared too: with the pool prices and with the second ones.
  if (f.mintCostHype !== null && f.legs.every((l) => l.poolMidHype !== null)) {
    const sides = [
      ["pool prices", f.legs.reduce((s, l) => s + l.poolMidHype!, 0n)],
      ["second prices", f.legs.reduce((s, l) => s + (l.second.ok ? l.second.hype : l.poolMidHype!), 0n)],
    ] as const;
    for (const [name, value] of sides) {
      const gap = value > 0n ? Number(((f.mintCostHype - value) * 10_000n) / value) : Infinity;
      if (Math.abs(gap) > maxGapBps) problems.push(`buying one share costs ${(gap / 100).toFixed(2)}% more than the ${name} add up to`);
    }
  }
  return { firstPrice: problems.length ? null : f.mintCostHype, problems, warnings };
}

/** Token names and error texts come from strangers: no line breaks or terminal codes in what is printed. */
export const printable = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, "?");

type Quote = (amount: bigint) => Promise<{ hype: bigint; impactBps: number } | null>;

/** HYPE from the largest sale that moves the price less than `maxBps` (fees counted). Doubles, then narrows. */
export async function largestSale(quote: Quote, start: bigint, maxBps: number): Promise<bigint | null> {
  const first = await quote(start);
  if (!first) return null;
  if (first.impactBps >= maxBps) return 0n;
  let low = start, best = first.hype, high = start * 2n;
  const fits = async (n: bigint) => {
    const q = await quote(n);
    if (!q || q.impactBps >= maxBps) return false;
    best = q.hype;
    return true;
  };
  for (let i = 0; i < 24 && (await fits(high)); i++) [low, high] = [high, high * 2n];
  for (let i = 0; i < 6; i++) {
    const mid = (low + high) / 2n;
    if (await fits(mid)) low = mid;
    else high = mid;
  }
  return best;
}

const ONE = 10n ** 18n;
const MAX_IMPACT_BPS = 500;
const extraAbi = parseAbi(["function isComposite(address) view returns (bool)", "function symbol() view returns (string)", "function harvest(uint256 mask)", "function get(bytes32) view returns (address)"]);
const USAGE = "usage: preflight.ts --target fork|rpc --basket 0x... [--max-gap-bps 300]";

export function parseArgs(argv: readonly string[]) {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i]!, v = argv[i + 1];
    if (!["--target", "--basket", "--max-gap-bps"].includes(k) || v === undefined) throw new Error(USAGE);
    flags[k.slice(2)] = v;
  }
  const gap = flags["max-gap-bps"] ?? "300"; // PLACEHOLDER: the founder has not chosen the limit
  if (!flags.basket || !/^\d+$/.test(gap)) throw new Error(USAGE);
  return { target: parseTarget(flags.target), basket: getAddress(flags.basket), maxGapBps: Number(gap) };
}

async function run(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
  const { target, basket, maxGapBps } = parseArgs(argv);
  const rt = await boot(target, env);
  const read = <T>(address: Address, abi: readonly unknown[], functionName: string, args: readonly unknown[] = []) =>
    rt.reader.read({ address, abi: abi as never, functionName, args }) as Promise<T>;
  const isComposite = await read<boolean>(rt.resolved.addresses.compositeFactory, extraAbi, "isComposite", [basket]);
  if (!isComposite) {
    console.log(`REFUSED: ${basket} is not a Montra basket`);
    return 1;
  }
  const router = await read<Address>(REGISTRY, extraAbi, "get", [stringToHex("gatewayRouter", { size: 32 })]);
  if (router === zeroAddress) throw new Error("the registry names no gatewayRouter");

  const assets = await read<Address[]>(basket, compositeAbi, "assets");
  const info: CompositeInfo = {
    index: 0,
    address: basket,
    name: "",
    symbol: await read<string>(basket, extraAbi, "symbol"),
    claimMask: await read<bigint>(basket, compositeAbi, "claimMask"),
    assets: await Promise.all(assets.map(async (a) => ({ address: a, symbol: await read<string>(a, extraAbi, "symbol"), decimals: Number(await read(a, erc20Abi, "decimals")) }))),
  };
  rt.source.setNames(Object.fromEntries(info.assets.map((a) => [a.address, a.symbol])));

  const { stateView, addresses } = rt.resolved;
  const source = withUsdcPools(rt.source, rt.reader, rt.resolved, { buys: true });
  const calc = new ValueCalculator(rt.reader, { stateView, quoter: addresses.quoter, lens: addresses.lens }, source, 3);
  const hooked = new Set(LISTED.map((l) => l.token.toLowerCase()));
  // Finding pools is slow and a quote on a block over 50 old (about 6 seconds) counts as stale, so look the pools up
  // first and give each price pass its own fresh block.
  for (const a of assets) await rt.source.assetPricing(a);
  const health = await calc.inspect(info, (await rt.reader.head()).number);
  const fresh = async () => ({ ...health, block: (await rt.reader.head()).number });
  const mint = await calc.mintSide(info, await fresh(), ONE);
  const redeem = await calc.redeemSide(info, await fresh(), ONE);
  const harvestOk = info.claimMask === 0n || (await rt.reader.callSucceeds({ to: basket, data: encodeFunctionData({ abi: extraAbi, functionName: "harvest", args: [info.claimMask] }) }));
  const seconds = await secondPrices(rt.reader, hyperliquid, { router, whype: rt.resolved.whype, assets });

  const legs: Facts["legs"] = [];
  for (const [i, a] of info.assets.entries()) {
    const leg = redeem.legs[i];
    const amount = leg?.amount ?? 0n;
    const q = leg?.quote;
    const poolMidHype = q ? (q.amountHype * 10_000n) / BigInt(10_000 - Math.min(Math.max(q.priceImpactBps ?? 0, 0), 9_999)) : null;
    const s = seconds.get(a.address.toLowerCase())!;
    const isWhype = a.address.toLowerCase() === rt.resolved.whype.toLowerCase();
    let depthHype: bigint | null = null;
    if (amount > 0n && !isWhype) {
      depthHype = await largestSale(async (n) => {
        const r = await source.quoteSell(a.address, n);
        return r.ok && r.priceImpactBps !== null ? { hype: r.amountHype, impactBps: r.priceImpactBps } : null;
      }, amount, MAX_IMPACT_BPS);
    }
    legs.push({ symbol: printable(a.symbol), isHype: isWhype, asset: a.address, poolMidHype, second: s.ok ? { ok: true, hype: (amount * s.hypePerToken) / 10n ** BigInt(a.decimals) } : s, depthHype, hooked: hooked.has(a.address.toLowerCase()) });
  }

  const v = judge({ isComposite, broken: health.broken, frozen: health.frozen.map((i) => printable(info.assets[i]!.symbol)), harvestOk, mintCostHype: mint.totalHype, legs }, maxGapBps);
  console.log(`preflight  read-only  target=${target} host=${rt.host}  basket ${printable(info.symbol)} ${basket}  block ${health.block}`);
  console.log(`One reading, not a trend. HYPE per share; "takes" = HYPE from the largest sale that moves that pool under ${MAX_IMPACT_BPS / 100}%.\n`);
  for (const l of legs) {
    const second = l.second.ok ? fmtHype(l.second.hype, 6) : "none";
    console.log(`  ${l.symbol.padEnd(10)} pool ${fmtHype(l.poolMidHype, 6)}  HyperCore ${second}  takes ${l.depthHype === null ? "not measured" : fmtHype(l.depthHype, 2)}`);
  }
  console.log(`\nBuying the parts of one share: ${fmtHype(mint.totalHype, 6)} HYPE   cashing them out: ${fmtHype(redeem.totalHype, 6)} HYPE`);
  for (const r of new Set([...mint.legs, ...redeem.legs].filter((l) => l.status === "unpriceable").map((l) => `${l.symbol}: ${l.reason}`))) console.log(printable(`NO PRICE ${r.slice(0, 200)}`));
  for (const w of v.warnings) console.log(printable(`WARNING  ${w}`));
  for (const p of v.problems) console.log(printable(`STOP     ${p}`));
  console.log(v.firstPrice === null ? "\nNo first price suggested." : `\nFirst price for proposeBasket: ${v.firstPrice} (${fmtHype(v.firstPrice, 6)} HYPE per share)`);
  await rt.recheck();
  return v.firstPrice === null ? 1 : 0;
}

export async function main(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  try {
    return await run(argv, env);
  } catch (e) {
    console.error(printable(`REFUSED/FAILED: ${scrubUrls(reasonOf(e)).split("\n")[0]}`));
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  process.exitCode = await main(process.argv.slice(2));
}
