# Phase 0 gate: Prove it (2026-12-06)

**Verdict: NOT CLOSED. Technical checks pass; the founder gate (answers from Montra) is open.**

## 1. Tests
No contracts or keeper code exist, so there are no unit or fork tests to run. Nothing was claimed as tested. Checks run were read-only scripts (not committed) against chain 99901:
- `forge`, `cast`, `anvil` 1.10.1 installed (founder approved).
- `anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901` serves chain 99901 (fork block about 18,654,099).
- Registry `0xF1E2...2aa7`: all 17 keys resolve; `CompositeFactory.count()` = 27.
- Registry `poolManager` `0xE2e1...23F1` matches Uniswap's deployment page for Elysium (99901). Registry `universalRouter` `0xA13f...4b45` is Uniswap's Universal Router 2.1.2 (the brief's 2.2.0 is `0x1B34...`; both are official).
- All 27 composites listed with recipes, claim masks and supply: `deployments/composites.elysium-99901.snapshot.json`.

## 2. Acceptance criteria (EXECUTION_PLAN Phase 0 checks)
| Check | Status |
|---|---|
| Resolve compositeFactory, compositeZap, router, lens, factory from registry | Pass |
| Read `count()`, enumerate composites, record recipes and `claimMask` | Pass (27) |
| Confirm PoolManager against Uniswap's registry | Pass |
| Test `eth_call` state overrides | Partial: Kinetiq public RPC applied a balance override; Montra's RPC not tested; anvil rejected my test call (re-test) |
| Send Montra and Kinetiq the open questions | Not done (founder) |

Untested: composite `mint`/`redeem` on the fork, `harvest` on claim composites, and swap quotes through the pools. Those start in Phase 1.

## 3. Security review
No code diff, so no auditor review. Only an external install (Foundry via official `foundryup`, attestation verified) and read-only RPC calls. No keys, no transactions, no `.env` read.

## 4. Claims and mission review
No user-facing text was written. Notes: composites are unaudited and immutable (Montra brief), and several share names and symbols ("AI", "AIB", "DEEPFI"), a look-alike risk for any UI. 10 composites have tiny supply (1e15 = only the locked share), so they hold no real money.

## Findings that change Phase 1 (decision needed)
1. **Pools already exist.** Using native HYPE (address 0) as the pair, fee 0.30%, tick spacing 60, no hook: 19 of 27 composites have an initialized pool and 10 have liquidity (#1, 2, 3, 4, 5, 8, 12, 21, 23, 27). Phase 1 as written ("create one standard pool per composite") is mostly unnecessary; the keeper can trade existing pools. The PRODUCT doc says "against HYPE" without saying native or WHYPE: it is native on-chain. We do not know who created or funds them (Montra Q9).
2. **Price source.** Many composites hold stock-token assets (EQ..., wNVDAx) and Montra tokens; a share-value calc needs a quote path for each asset. Prices for stock tokens may be thin or stale: Phase 1b scope should not slip.
3. **Gate wording.** EXECUTION_PLAN requires builder-terms answers; Markets does not use them. Proposed gate: Montra Q7, Q9, Q11 answered or logged as assumptions.

## Open risks
- Competition: Montra runs its own keeper and treasury liquidity.
- Single sequencer, priority-fee ordering, unknown challenge period.
- Montra and Composites are unaudited and have no published licence.

## Decisions needed from the founder
1. Relax the Phase 0 gate as proposed above, or wait for Montra's answers?
2. Send the Montra and Kinetiq questions (docs/OPEN_QUESTIONS.md). Findings 1 added to Q7/Q9.
3. Confirm the Phase 1 pivot: trade existing pools first; create our own pool only for composites without one.
4. Provide builder code name, treasury signers, keeper capital and caps, and counsel when their phases come.
