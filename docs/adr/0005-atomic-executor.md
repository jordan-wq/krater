# ADR 0005: Atomic arbitrage executor

**Superseded 2026-12-06 by ADR 0006. The code was removed; the last version is in git at commit `563b19f`.**

Status: built and tested locally and on a fork, 2026-12-06. Security review findings (H1, M1, L1-L4, Info, T1)
addressed the same day; **the fixes have not been re-reviewed by security-auditor. Not audited, not deployed.** Any deployment or mainnet transaction needs the founder's approval in chat for that action.

## Decision
One contract, `contracts/src/KraterArbExecutor.sol`, holding team capital only:
- `buyAndRedeem`: buy shares in the composite's hookless HYPE 0.30%/60 pool, redeem, sell the assets.
- `mintAndSell`: harvest, `previewMint`, buy those amounts exact-out, mint, sell the shares.

A route reverts as a whole unless native HYPE + WHYPE grows by at least `minProfit`. Other tokens count as zero, and
only balances received within the call are sold, so earlier inventory is not spent.

## Choices
- **Swaps go straight to the v4 PoolManager** (immutable), for hookless and Montra pools alike. No router, no swap
  approvals. Montra pools accepted exact-input and exact-output swaps in the fork tests. Hooks must be zero or
  `isKnownHook` in Montra's registry (immutable address).
- **Composite calls happen outside `unlock`**, so each route uses two unlocks and needs real capital (no flash use).
- **Harvest before sizing a mint**, because `mint` harvests and that raises the amounts per share. On a redeem it is
  optional. A reverting harvest leg blocks `mintAndSell` (and `mint` itself).
- **Approvals** are exact, to an allowlisted, factory-confirmed composite, and reset to zero in the same call.
- **Composite allowlist** (M1), owner-set, empty at deployment. `isComposite` alone is no trust filter: anyone can
  create a composite holding a hostile asset. Both checks apply.
- **skipMask** (L1): when nonzero, `previewRedeem` is not called, because a frozen asset's `balanceOf` can revert inside
  it. Every unskipped leg then needs a nonzero `assetLimit`, which replaces the delivered-versus-preview check.
- **Exact debit on sale** (L2): the contract's token balance must fall by exactly the amount sold.
- **`minProfit` must be above 0** (L3).
- **Full fills only**: a pool that cannot fill the whole amount reverts the route.
- **Caps** limit HYPE-equivalent spent on acquisition, per call and per fixed UTC day (up to twice the daily cap can
  pass across a day boundary). Zero caps block trading.
- **Deadline** uses `block.timestamp`. `block.number` on Elysium is an approximate HyperEVM height; timestamps repeat
  across 100-200 ms blocks, so a deadline is coarse (seconds).
- **Roles** (H1): immutable `owner`, intended to be a Safe, does everything. `operator`, the keeper's hot key, can only
  call the two routes; the owner sets it and the owner or guardian revokes it. The guardian can only pause and revoke
  the operator. No two-step ownership transfer: the Safe rotates its signers, and a different Safe means a new
  deployment. No upgrade, no delegatecall, no caller-chosen call target or calldata.
- **Constructor** accepts chain ids 99901 and 99801 and requires code at every dependency.
- **Compiler** frozen in `contracts/foundry.toml`: solc 0.8.26, cancun, optimizer 10000, no via-IR, no metadata hash.
  There are no deployment records because nothing is deployed.

## Trust assumptions
- The owner (Safe) can move everything. A Safe is not enforced on-chain.
- **A stolen operator key** cannot withdraw. Given the assumptions below, a successful trade cannot lower HYPE + WHYPE.
  The thief can still choose the paths, so it can route sales through its own hookless pools and keep all of a trade's
  gain above `minProfit` (1 wei at the least), use `skipMask` to forfeit slices, and use up the daily cap. Revoke it.
- **WHYPE** (L4) is an EIP-1967 proxy upgradeable by its admin (confirmed on the fork). The profit check and caps read
  its `balanceOf`, so a hostile implementation can defeat them. The keeper must monitor `Upgraded`, stop and get the
  contract paused by the guardian or owner. That monitor does not exist yet.
- Montra: composites behave as on the fork, and the registry's hook list stays sound (its owner can add hooks). The
  Uniswap PoolManager.
- Allowlisted composites' assets can be paused, blocklisted or upgraded by their issuers, also after review.

## What it does not protect against
- **Ordering and sandwiching**: a single sequencer orders transactions, and anything sent through the HyperEVM delayed
  inbox is visible early. The limits and `minProfit` bound the outcome of a successful call; they do not stop someone
  taking the opportunity first or squeezing it down to `minProfit`.
- **Loose parameters**: a `minProfit` of 1 wei is accepted and does not cover gas. Per-hop limits are only as good as
  the quotes.
- **Gas**: reverted attempts still cost gas, and the profit check ignores gas (and any L1 data fee).
- **Frozen assets**: setting `skipMask` gives up that slice for good. A token whose `balanceOf` reverts also cannot be
  settled in the PoolManager, so it must not be on any other leg's path.
- **Surcharge on `mint` pulls**: the exact-debit check covers sales, not what a composite pulls in `mint`. A token that
  charges the sender extra on `transferFrom` could use up earlier inventory of that token.
- **Bugs** in this contract or in anything above. Tests do not prove their absence.
- Daily caps limit mistakes in trading, not theft by the owner (`withdraw` is uncapped).
- Holder rewards on any launch-token dust left in the contract cannot be claimed.

## Not supported
- Pools quoted in WHYPE or wrapped-HYPE pool hops (paths start at native HYPE; only the WHYPE asset is wrapped).
- Paths over 3 hops, split routes, other share pools than HYPE 0.30%/60.

## Evidence (2026-12-06)
- `ELYSIUM_FORK=true forge test --isolate`: 112 passed, 0 failed (93 unit, fuzz at 1000 runs and invariant at 128 runs
  depth 64; 19 fork tests at block 18668106).
- Mutation check on single guards: 89 hand-listed mutants of `src`, run against the non-fork tests, 0 survive. This covers
  the listed mutants only.
- Fork price gaps are manufactured by the tests, so their profit says nothing about live opportunities.
- Execution gas on the fork (`--isolate`). The 16-asset composite is created on the fork by the test:

| Composite | Assets | buyAndRedeem | mintAndSell |
|---|---|---|---|
| MEGACAP | 3 | 646k | 766k |
| BEDROCK | 3 | 673k | 771k |
| BROS | 5 | 976k | 1,123k |
| TLB | 12 | 2,160k | 2,489k |
| test-made (Montra's maximum) | 16 | 2,694k | 2,926k |

## Open before any live use
security-auditor re-review of these fixes; WHYPE upgrade monitor and keeper integration with `eth_call` simulation;
the owner Safe, guardian and allowlist choices; cap values (founder 3); a licence choice for our source (currently
`UNLICENSED`).
