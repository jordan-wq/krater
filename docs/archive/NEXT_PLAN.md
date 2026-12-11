# Next plan (from the founder, 2026-12-11)

Work on part of it starts 2026-12-12. Nothing here is built by saving it. **The founder picked item 1** (2026-12-11). Later that night the founder said v1 is just launching KRATER: nothing in this plan is needed for the launch (`docs/KRATER_V1_FOCUS.md`, "does v1 need them").

Start here: `PourFiller` only mints (`zapIn`), then sells to `KraterPour` in one transaction. Buying from the basket's pool in one transaction needs a new filler contract or a change to `PourFiller` (not deployed). `KraterPour` itself does not change: anyone can sell shares to it. Check first how often the pool is actually cheaper than minting; the share pools are small.

## Where we already stand (checked against the code on 2026-12-11)

| Item | What exists | What is left |
|---|---|---|
| 1 Pool or zap router | Round buying needs no route in the contract (`KraterPour` sells at a rising price). `pour-bot` gets shares only by minting with `zapIn` | Quote the basket's own pool in the bot and take the cheaper way. A spread figure on the site |
| 2 `claimMask` / `skipMask` handling | `preflight` tests that harvest works. The keeper spots frozen parts. `KraterPot` harvests with the full mask | Drop a failing bit before harvest. The holder exit flow (plan step C2). `KraterPot` change needs tests and review |
| 3 Value and risk readouts | `CompositeValuer` (use this name, not `ValuePerShare`) and the exit depth panel | A price source behind `ITokenPrices`. A weakest-token haircut. An `indexOf` allowlist, if still wanted (it uses a fixed reviewed list now) |
| 4 Season vault | Nothing | Needs the founder's own yes: it holds other people's money, there will be no audit (founder's decision), and the 2026-12-11 research said not to build it |
| 5 HyperCore edge adapter | Nothing | On hold (founder, 2026-12-11: do not build the adapter yet). The read precompile was not live on 2026-12-11 |

Interfaces and behaviour named below are not all checked against Montra's docs. Check each one before writing code (`CLAUDE.md`, doc-adherence rule).

## The plan as given

### Phase A: can be built now with live Montra interfaces

**1. Pool-vs-zap execution router (cheaper-way buying for 80% rounds and users)**
- Compare the composite's Uniswap v4 pool quote against `ICompositeZap.zapIn` cost (`previewRedeem(1e18)` plus the underlying `PoolKey[][]` routes).
- In every 80% buy round, check whether the Montra pool or minting by `zapIn` gives more shares per HYPE, and fall back to the pool (or HYPE) if a reverting claim leg closes minting. On Explore, show a live pool-vs-mint spread.

**2. `claimMask` and `skipMask` handler (`harvest`, `redeem`, `zapOut`)**
- `composite.claimMask()`, `composite.harvest(mask)`, `composite.redeem(shares, to, skipMask, minOut)`, `zap.zapOut`.
- Permissionless harvest: anyone (or the round executor) can call `harvest` with a filtered mask that drops a reverting launch-token bit, so one broken token does not block rewards for the whole composite.
- Season exits: holders choose in kind (`redeem`) or HYPE (`zapOut`); a frozen token goes in `skipMask` with a plain warning that the slice is forfeited.
- `redeem` pays WHYPE, never native HYPE: unwrap cleanly.

**3. On-chain `CompositeValuer` and conservative risk readouts**
- `isComposite`, `indexOf`, `previewRedeem(1e18)`, per-part `ITokenPrices` (all or nothing, no zero price).
- Never price a share from its own pool. Show the weakest-token haircut and each pool's exit depth, plus a factory-index allowlist for later integrations.

### Phase B: season and community use

**4. Krater Season Vault (`CompositeVault` pattern)**
- `_buyIn` by `zapIn`, `_collect` by `harvest`, `_payOutInKind` by `redeem`.
- Holds several Montra composites side by side, collects rewards into the shares, lets depositors leave in kind or in HYPE, without touching the composites.

### Phase C: ready for Elysium's planned HyperCore precompile (off until live)

**5. Replaceable precompile edge adapter (`QuoteGuard` and a book-price valuer)**
- HyperCore read precompile (book depth, mark and spot prices, expected slippage, block time) and a trade-only agent.
- Quote guard: refuse a swap if an Elysium pool drifts too far from HyperCore's book.
- Book-price value and minting desk: price each part from HyperCore books in the same block, with strict freshness limits.
- Fail closed: a replaceable edge contract, off until Elysium publishes official addresses and interfaces.
