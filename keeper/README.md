# Krater keeper (Phase 1: read-only pricing and value calculator)

Scope so far: ADR 0001 tasks 0.1 (TypeScript part), 1.1 (pricing module) and 1.2 (value calculator). **Read-only.**
`DRY_RUN` defaults to `true`; any other value refuses to start. Live trading is not implemented and needs the founder's
approval in chat. Review findings and what was done about them: `../docs/adr/0004-keeper-review-findings.md`.

What backs "read-only": a test greps `src/` and `scripts/` for signing and send identifiers, allows imports only from
`viem` and three `node:` modules, and pins the dependency list; the RPC transport refuses every method outside
`eth_chainId`, `eth_blockNumber`, `eth_getCode`, `eth_call`, `eth_getBlockByNumber`, `eth_getStorageAt`, `eth_getLogs`, `eth_estimateGas`, `eth_gasPrice`. CCIP-Read is off. These are guards against
mistakes, not a proof against hostile code in a dependency.

## Layout
- `src/chains.ts` chains 99901 and 99801 via `defineChain` (not viem's `elysiumTestnet`). RPC from `ELYSIUM_RPC_URL`
  (default `https://rpc.elysium.kinetiq.xyz`); fork from `ELYSIUM_FORK_URL` (default `http://127.0.0.1:8545`).
- `src/reader.ts` the read-only client: method allowlist, revert versus transport classification (unknown errors count
  as transport), exponential backoff, a global request budget, abort, URL scrubbing.
- `src/registry.ts` startup checks; throws `StartupCheckError` if: chain id is not 99901; the registry, a required key,
  StateView, WHYPE or a listed hook has no code; a code hash or ERC-1967 proxy slot differs from `src/codehashes.ts`; the PoolManager
  cross-checks fail (registry, Quoter, LaunchRouter, StateView); the factory's `wrapped()` is not the pinned WHYPE or
  `count()` is 0; `hooks()` is empty, duplicated or contains zero. They run at boot and again after a snapshot
  (`Runtime.recheck`; `startRecheckTimer` exists for a long-running loop, which is not written yet). With
  `ELYSIUM_CROSSCHECK_RPC_URL` set, a second endpoint must report the same chain id, addresses, hooks and code hashes.
- `src/pinned.ts` the addresses not taken from the registry: WHYPE, PoolManager, StateView (Kinetiq's page,
  PoolManager also on Uniswap's page). The on-chain cross-checks above catch inconsistencies between them; they do not
  prove the pages were right.
- `src/codehashes.ts` code hashes we derived from a fork at block 18668105 (`scripts/derive-codehashes.ts`). Not
  published by any vendor: they detect change, not correctness.
- `src/pricing/` for extraction by Phase 1b: `types.ts`, `onchain.ts`, `poolmath.ts`, `errors.ts`. It imports from
  `../abis.js` and `../reader.js`.
- `src/snapshot.ts` validates the composite list and checks factory and `isComposite` on chain. `src/value.ts` share
  value, mint cost, pool gap, health flags. `src/cli.ts` the `snapshot` command.

- `src/holders.ts` and `src/holders-cli.ts` make the list of KRATER holders for `KraterPour`, or make an old one again and compare it
  with the chain (`../docs/adr/0007-krater-pour.md`, "The list"). They post nothing.
- `src/pour-bot.ts` is the KRATER bot in practice mode: it prints what it would send (start a sale, fill it, burn, post the daily
  list, send shares). It has no key and cannot send. `.github/workflows/pour-bot.yml` runs it hourly once `KRATER_POUR` is set. That
  is too slow for sales of 25 minutes: a live bot needs a server that always runs (`../docs/adr/0008-split-and-fast-buying.md`).

## Commands
```
npm run typecheck
npm test                                  # unit and property tests; fork tests skip
ELYSIUM_FORK=true ELYSIUM_FORK_URL=http://127.0.0.1:8546 ELYSIUM_FORK_MUT_URL=http://127.0.0.1:8547 npm test
ELYSIUM_FORK_URL=http://127.0.0.1:8546 npx tsx src/cli.ts snapshot --target fork [--composite N] [--sizes 0.01,0.1,1]
```
`npx tsx src/holders-cli.ts --target fork|rpc --pour 0x... --from-block N [--round N] [--exclude 0x..,0x..] [--step 10000] [--out file]` makes or checks a
holder list. `--from-block` must be at or before the block KRATER was launched in. `--step` is the most blocks
asked for at once; it asks for fewer when a node refuses. Holders under the contract's `minHolding` are left out.

`npx tsx src/pour-bot.ts --target fork|rpc --pour 0x... --from-block N [--exclude 0x..] [--filler 0x..] [--bot 0x..] [--max-buy 5] [--max-day 10]
[--max-gas-gwei 5] [--trust round:root] [--cache file] [--wait minutes]` plans once. Exit code 2 means someone should look, 3 means a
wrong list can still be cancelled.

The target has no default: pass `--target fork|rpc` or set `KEEPER_TARGET`.

## Check a basket before naming it (preflight)
```
npm run preflight -- --target rpc --basket 0x...
```
Read-only. For each part it shows the pool's price, HyperCore's public price (`api.hyperliquid.xyz`, the one call this package makes outside the RPC) and how much the pool takes before the price moves 5%. It suggests a first price for `proposeBasket`, or refuses when a part has no price, the two prices differ by more than 3% (`--max-gap-bps`, a placeholder), a token looks frozen or rewards cannot be collected. Tokens sold through Nest USDC pools are priced there, with a warning; one with no HyperCore price is refused. One reading only. The same issuer may move both prices, and a pass says nothing about safety.

## Running the forks
`anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901 --port 8546`, then once
`cast rpc anvil_mine --rpc-url http://127.0.0.1:8546` (local only): without a locally mined block every `eth_call` at
`latest` fails with "Excess blob gas not set". `--hardfork shanghai` is not a fix (Cancun opcodes).

`ELYSIUM_FORK_MUT_URL` must be a **private, disposable** anvil, because the tests replace contract code on it
(`anvil_setCode`, reverted after each test). It can fork the first one:
`anvil --fork-url http://127.0.0.1:8546 --chain-id 99901 --port 8547`, then mine once. Unset, those 7 tests skip.

## How pricing works
- Quotes are executable `eth_call` quotes at one pinned block. Hookless v4 pools: v4 Quoter. Montra hook pools:
  `LaunchRouter.quoteExactIn`. Mid prices are used only to measure price impact and depth, to seed the buy search, and
  for the `poolMid` / `midGap` columns of a composite's own pool (those two columns are NOT executable).
- Route discovery per asset, pinned to the quote block, cached per (asset, block) for 60 s and never after an error:
  (1) hookless v4 pool vs native HYPE at 0.01/0.05/0.30/1% with in-range liquidity; (2) a Montra launch token's own
  pool (hook must be in `hooks()`), reached through its quote asset, at most 3 pools. Best executable quote wins.
- Buys through Montra pools (exact-in only) use a bracketing search that returns a cost only if it closed to within
  1 bps of the least HYPE that delivers the amount.
- Anything that cannot be priced is `unpriceable` with a reason. A side's total is `null` if any leg is unpriceable or
  skipped as frozen, if no leg priced, or if the composite is broken. Per-leg quotes stay visible; no partial sum is.
- A transport error (429, timeout, unknown) is never read as a revert: it makes the quote unpriceable or the composite
  broken. Cancelling a timed-out quote stops further calls; a request already in flight runs to its HTTP timeout.
- Staleness: a quote is unpriceable if the head is more than 50 blocks past it, and on `--target rpc` if the head block
  is more than 60 s old by the local clock; it is `low` past 3 blocks (or 10 s). Forks skip the clock check, say so, and
  accept only a local URL.

## Confidence and `decisionGrade`
Heuristics, **not a manipulation defence** (that is Phase 1b Feed work). Only WHYPE/native parity can be `high`; every
pool route is at most `medium`, and only with a second deep route that shares no pool and agrees within 25 bps. `low`
if any of: impact >= 500 bps, negative or unknown; routes diverge by more than 25 bps; any pool of the route is under
the 100 HYPE depth floor, or moves 500 bps or more on an executed probe of max(trade, 5 HYPE); the trade is 5% or more of
a pool's in-range depth; a route failed, or a pool was dropped, empty, unreadable or refused; quote over 3 blocks old;
active anti-snipe window (buys); two legs share a pool. A composite pool also needs both executable quotes and passes
the same impact and depth checks. All thresholds are uncalibrated placeholders (`src/pricing/thresholds.ts`).

`decisionGrade` is true only for a complete side with `medium` or `high` confidence and no objection: preview vs
balance-formula mismatch or unchecked formula, frozen suspect, tiny supply, snapshot mismatch, stranded or unharvested
rewards, unreadable rewards. A later route builder must require it; nothing enforces that yet.

## Results (fork of 99901, head block 18668106, 2026-12-06; read-only)
- Snapshot: 27 composites, 0 rejected. 21 have a complete redeem value at all 3 sizes (11 of those hold more than the
  locked share). Unpriceable: #4, #5, #7, #11, #18, #19. Of 81 (composite, size) rows, redeem confidence is high 3,
  medium 0, low 60, none 18; **3 rows are decision-grade** and none with a composite pool is. Mostly thin pools.
- No frozen or stranded flags on chain. 4 composites (#9, #12, #15, #26) have unharvested rewards, 7 asset-level flags
  (an earlier version of this file said "7 composites", which was wrong).
- Largest mid gaps: #23 DEEPFI about -1870 bps, #21 DFIW about -1090 bps, both `low` and not decision-grade. These are
  measurements through thin pools, not a claim that anything is capturable.
- Fork tests: previews match for 81 of 81; `redeem()` eth_call equals `previewRedeem` for 27 of 27; `mint()` eth_call
  succeeds at exactly `previewMint` and reverts 1 unit below for 23 of 23 composites without unharvested rewards;
  Quoter equals LaunchRouter on 20 of 20 pairs; 18 of 18 single-pool buys through `swapExactIn` delivered the target
  within 5 bps; complete value for 21 of 27 (suite requires 75%). 19 launch-pool hops checked, none in an anti-snipe
  window; the active case is covered only with a stubbed lens.

## Known limits (read before relying on any number)
- Legs are quoted independently. Shared pools are flagged, not simulated together.
- Hub routes (via USDC or UBTC) and other exchanges are not searched.
- No official "which pool does an asset use" view was found; discovery is our reading of Montra's docs. Open question.
- `previewMint` does not include rewards that `mint` would harvest first; mint was not checked on those composites.
- Frozen detection is a heuristic (a 1-unit `transfer` simulated from the composite reverts). A token that returns
  `false` instead of reverting, or only blocks larger transfers, is not detected.
- Stranded detection assumes `LaunchLens.earnedMany` semantics from its name; tested only against a stub.
- Sells are not simulated through the real swap. Multi-pool buys are not covered by the executed-swap check.
- Anti-snipe uses `LaunchLens.buyFeeSchedule` (`nowPips > endPips`); semantics read from the ABI only.
- `--target rpc` has not been run against the public RPC since these changes; the 50-block limit may mark a long run
  stale (it fails closed).
- Gaps are before gas and before any size cap. Not trading advice.
- A quote that exhausts a thin pool walks the whole tick range, slow on a cold fork. Each quote has a 30 s budget.
- Not covered here: route builder and simulation (1.5), guards (1.6), runtime, nonce manager, caps (1.7), harvest (1.8),
  status page and alerting (1.10).
