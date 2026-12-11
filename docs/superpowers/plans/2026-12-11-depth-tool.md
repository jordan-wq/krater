# Depth Tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Measure every basket token's sell depth daily, keep the readings, and suggest the mixes that can take the largest sale.

**Architecture:** Three small read-only modules in `keeper/src/depth/`: `measure.ts` (one day's reading), `mix.ts` (pure maths over saved readings), `cli.ts` (files and printing). A GitHub timer saves each day's file to a `depth-data` branch.

**Tech Stack:** TypeScript, viem, vitest, tsx, GitHub Actions. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-11-depth-tool-design.md`

## Global Constraints

- **Do not start until the pre-flight (`keeper/src/preflight.ts`, `second-price.ts`) is committed to `phase-1`.** Branch from there. If their signatures differ from the ones below, follow the committed code and note it in the commit.
- Read-only: no wallet, key, signing or transaction code. `assertDryRun` applies (it runs inside `boot`).
- No new Montra or Elysium interface; anything missing is flagged `UNVERIFIED` and asked about (`CLAUDE.md`, doc-adherence rule).
- Settings (placeholders): price move `500` bps; window `14` days; readings needed `7`; most in one token `4000` bps; fewest tokens `3`; smallest weight for a part `100` bps; smallest depth `25` HYPE.
- A failed read is `unknown`, never `0`. A reading file is never overwritten.
- No output may call a token or mix safe, audited or recommended to buy. Every report ends: `One method, unaudited. Pools change. You can lose money. Not financial advice.`
- Pushing, creating the `depth-data` branch and merging to `main` each need the founder's approval in chat.
- Tests from `keeper/`: `npx vitest run <file>`; `npm run typecheck` before every commit.

## Review Focus

1. An RPC failure in the middle of the size search must give `unknown`, not a small depth. (Task 1)
2. A very cheap token (billions of units) must not be reported shallow because the search stopped early. (Task 1)
3. A day with no file, or a token that appeared three days ago, must not count as seven readings. (Task 2)
4. An expensive 8-decimal token at a small weight must not produce an amount under Montra's `1e6` minimum. (Task 2)
5. A missing or damaged day file must stop `mixes` with its name, not be skipped silently. (Task 3)

---

### Task 1: One day's reading

**Files:**
- Create: `keeper/src/depth/measure.ts`, `keeper/test/depth-measure.test.ts`
- Modify: `keeper/src/preflight.ts` (`largestSale` gains `doublings = 24` as a fourth argument)

**Interfaces:**
- Consumes: `largestSale(quote, start, maxBps, doublings)`; `QuoteResult`; `secondPrices(reader, info, {router, whype, assets})`; `Runtime` from `runtime.ts`; `loadSnapshot`/`verifySnapshot`; `ValueCalculator.inspect`; `poolId`, `probeImpactBps`.
- Produces:

```ts
export interface TokenReading {
  address: Address; symbol: string; decimals: number;
  status: "ok" | "unknown"; why: string | null;
  /** HYPE wei as a decimal string. null with status "ok" means no limit (wrapped HYPE). */
  depthWei: string | null;
  midWei: string | null;          // HYPE wei per whole token
  firstPool: string | null;       // poolId of hops[0], the HYPE-side pool
  frozen: "no" | "yes" | "not-checked";
  paysRewards: boolean;           // its claim bit is set in any snapshot basket
  gapBps: number | null;          // pool mid against HyperCore; null if none
}
export interface DayReading {
  date: string; block: string; time: number;
  tokens: TokenReading[];
  shared: { poolId: string; depthWei: string | null }[];
}
export function measureToken(token: { decimals: number }, sell: (amount: bigint) => Promise<QuoteResult>):
  Promise<{ status: "ok"; depthWei: bigint; midWei: bigint; hops: QuoteOk["hops"] } | { status: "unknown"; why: string }>;
export function measure(rt: Runtime, o: { snapshot: Snapshot; info: Info; now: Date }): Promise<DayReading>;
```

- [ ] **Step 1: Write the failing tests.** A fake `sell` backed by a constant-product pool.
  - `finds the largest sale under 5%`: result within 2% of the exact answer for the fake pool.
  - `an RPC failure mid-search is unknown`: `sell` returns `{ok:false, reason:"transport error: timeout"}` on the fifth call; expect `status` `"unknown"`.
  - `no route is unknown with the reason`: `why` contains the quote's reason; no `depthWei`.
  - `a cheap token is not cut short`: 18 decimals, pool takes `1e12` whole tokens; result within 2%.
  - `a dust-sized first quote that fails steps up`: fails below 1 whole token, works above; `status` `"ok"`.
  - `too thin for the smallest sale is ok with depth 0`.
  - `null price impact is unknown`.
- [ ] **Step 2: Run** `npx vitest run test/depth-measure.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `measureToken`.** Start at `10^decimals / 1000`; while the quote fails for a non-transport reason, multiply by 1000, at most 6 times. Call `largestSale` with `doublings = 64`. Inside the quote closure, throw when the reason matches `/transport error|could not be read|timed out|time budget|request budget|stale quote/i` (as `web/src/server/valuation.ts` does) and when `priceImpactBps` is null; keep the hops of the last sale that passed. `midWei` = first quote's HYPE × 10000 ÷ (10000 − impact), scaled to one whole token.
- [ ] **Step 4: Implement `measure`.** Tokens = distinct assets of verified snapshot composites. Wrapped HYPE: `ok`, `depthWei: null`, `midWei: 1e18`. Frozen: `inspect` each composite once at one block; `yes` if any flags the token, `no` if a composite holding a balance of it passed, else `not-checked`. For each distinct `hops[0]` pool used by a route of two or more hops, add a `shared` entry: size search selling the non-HYPE currency into that one pool with `v4QuoterAbi.quoteExactInputSingle`, impact from `probeImpactBps`, `null` if it cannot be read. HyperCore router address from the registry key `gatewayRouter`, as `preflight.ts` does. Throw if every token other than wrapped HYPE is `unknown`.
- [ ] **Step 5: Add a fork test** to the same file, skipped unless `ELYSIUM_FORK=true`, with a fake `info` that throws: at block 18668106, KNTQ `0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0` is `ok` with depth above 0, wrapped HYPE has `depthWei: null`, and every `gapBps` is null.
- [ ] **Step 6: Run** the unit tests (PASS), then with the fork from `docs/HANDOFF.md`, "Running things": `ELYSIUM_FORK=true npx vitest run test/depth-measure.test.ts` (PASS), then `npx vitest run test/preflight.test.ts` (still PASS).
- [ ] **Step 7: Commit** `feat(keeper): measure every basket token's sell depth`.

### Task 2: The mix maths

**Files:**
- Create: `keeper/src/depth/mix.ts`, `keeper/test/depth-mix.test.ts`

**Interfaces:**
- Consumes: `DayReading`, `TokenReading`.
- Produces (pure functions, bigint wei, weights in bps):

```ts
export interface Candidate { address: Address; symbol: string; decimals: number; depthWei: bigint | null;
  latestWei: bigint | null; midWei: bigint; pool: string | null; paysRewards: boolean }
export function candidates(days: DayReading[], today: string): { in: Candidate[]; shared: Map<string, bigint>; out: { symbol: string; why: string }[] };
export function bestMix(c: Candidate[], shared: Map<string, bigint>, o?: { oneOf?: Address[] }):
  { parts: { token: Candidate; weightBps: number }[]; capacityWei: bigint; limitedBy: string } | null;
export function amounts(parts: { token: Candidate; weightBps: number }[], shareWei?: bigint):
  { shareWei: bigint; assets: Address[]; units: bigint[] };
```

- [ ] **Step 1: Write the failing tests** (depths in HYPE):
  - `uses the lowest of the last 14 days`: readings 100, 40, 90, then 100 for five days; depth 40, `latestWei` 100.
  - `ignores readings older than 14 days`.
  - `six readings are too few`: in `out` with "fewer than 7 readings", including when the other days have no file.
  - `unknown is not zero`: seven `ok` readings of 100 plus two `unknown`, latest `ok`: depth 100. Latest `unknown`: left out.
  - `frozen in the latest reading is out`; `under 25 HYPE is out`.
  - `the cap binds`: depths none (HYPE), 1000, 100, 100 give weights `4000, 4000, 1000, 1000` and capacity 1000 HYPE.
  - `three tokens at least`: two unlimited-or-huge candidates alone return `null`.
  - `shared pool limits its members together`: two tokens of depth 100 behind one pool of depth 100, plus HYPE and one other of depth 100: their weights times capacity sum to at most 100.
  - `oneOf allows only one of the listed`: with HYPE and KNTQ listed, never both.
  - `amounts are ascending by address and at least 1e6`: an 8-decimal token with `midWei` 50 HYPE at 300 bps raises `shareWei` above `1e18` until its units reach `1_000_000n`.
- [ ] **Step 2: Run** `npx vitest run test/depth-mix.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** For a capacity `C`, a token may weigh `min(4000, depth × 10000 / C)` bps (4000 for no limit); tokens with the same `pool` in `shared` may weigh `min(their sum, sharedDepth × 10000 / C)` together. `C` fits when the total reaches 10000. Binary search the largest fitting `C` to within 0.1 HYPE, then fill weights from the largest allowance down. A mix has at most 16 parts (Montra's limit) and no part under 100 bps: skip a token that can take less, and if the remainder is under 100, give one more token 100 and take the difference from an earlier part. The 4000 cap already means at least 3 parts. `oneOf`: run once per listed token with the others removed, keep the largest capacity. A shared pool whose depth was never read limits its members to the smallest of their depths. `units_i = shareWei × weight_i × 10^decimals_i / (10000 × midWei_i)`, rounded down.
- [ ] **Step 4: Run** the tests (PASS) and `npm run typecheck`.
- [ ] **Step 5: Commit** `feat(keeper): suggest basket mixes from measured depth`.

### Task 3: Commands, files and the daily timer

**Files:**
- Create: `keeper/src/depth/cli.ts`, `keeper/test/depth-cli.test.ts`, `.github/workflows/depth.yml`
- Modify: `keeper/package.json` (scripts), `keeper/README.md`, `docs/HANDOFF.md`

**Interfaces:**
- Consumes: `measure`, `candidates`, `bestMix`, `amounts`.
- Produces: `npm run depth -- --target fork|rpc --dir <folder>` and `npm run mixes -- --dir <folder>`; files `<folder>/YYYY-MM-DD.json` (UTC date).

- [ ] **Step 1: Write the failing tests** on a temporary folder: `writes the day file`; `a second run the same day keeps the first file` (exit 0, says it kept it); `a failed measure writes nothing` (exit 1); `a damaged file stops mixes and names it` (exit 1); `the report ends with the warning line`; `stock list matches the snapshot` (each listed address is there with the listed symbol).
- [ ] **Step 2: Run** `npx vitest run test/depth-cli.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `cli.ts`** with `export async function main(argv: readonly string[], env?: NodeJS.ProcessEnv): Promise<number>`, following `preflight.ts` for errors and URL scrubbing; write with flag `wx`. `mixes` prints three sections: `any token`, `at most one of HYPE or KNTQ`, `stock tokens only` (a hand list of addresses from the snapshot: EQTSLA, EQSPCX, wNVDAx, wSPYx, wQQQx, EQANT, EQMU, EQMSFT, EQGOOG, EQNVDA, EQMETA, EQAMZN, EQAAPL). Each shows weights, capacity in HYPE, the limiting part, each part's lowest and latest depth, amounts per share, and `pays holder rewards: set its claim bit yourself` where true. Then the left-out tokens with reasons.
- [ ] **Step 4: Run** the tests (PASS), `npm run typecheck`, then one live read-only run: `npm run depth -- --target rpc --dir ../.depth-try`. Expected: a file with most tokens `ok`. Record how long it took and which are `unknown` in `docs/HANDOFF.md`; delete the folder.
- [ ] **Step 5: Add `.github/workflows/depth.yml`.** Cron `41 5 * * *` and `workflow_dispatch`; `concurrency: depth`; `permissions: contents: write`. Steps, with the action versions pinned in `pour-bot.yml`: checkout the code (`persist-credentials: false`); checkout `ref: depth-data` into `data/` (`persist-credentials: false`); setup node 26; `npm ci --ignore-scripts`; `npm run depth -- --target rpc --dir ../data/depth` with `DRY_RUN: "true"`; commit in `data/`; push in its own last step, the only one given `${{ github.token }}`; then `mixes` into `$GITHUB_STEP_SUMMARY`. A failed run sends GitHub's mail, which is the alarm.
- [ ] **Step 6: Update `keeper/README.md`** (both commands, the settings table, the limits from the spec) and `docs/HANDOFF.md` (built, unreviewed, timer not on yet).
- [ ] **Step 7: Commit** `feat(keeper): daily depth reading and mix report`.
- [ ] **Step 8: Ask the founder** to approve, as separate actions: pushing the branch, creating an empty `depth-data` branch, and merging the workflow to `main`. Do none of them without a yes.

## What this does not give

Readings start the day the timer is on, so the first suggestions come **7 days later**.
