# Execution plan

Estimates are guesses for one founder with Claude Code, not commitments.

**Changed 2026-12-11 (founder):** v1 is just launching KRATER (S2 to S5). Everything else, including collateral and lending below, is v2 backlog: `docs/KRATER_V1_FOCUS.md`.

**Changed 2026-12-06 (ADR 0006):** Krater Eruption comes first. Phases 1 and 1b are paused where they stood, and their gates are not closed.

**Changed 2026-12-07 (founder):** KRATER and its first season basket come before open launches. E5 and the pot's part of E6 wait until after S5.

## KRATER and the season basket
Draft design: `docs/superpowers/specs/2026-12-07-krater-seasons-design.md`.
| Step | Work | Gate | State |
|---|---|---|---|
| S1 Prove it | Fork test: hold, earn HYPE, turn it into basket shares, convert to a second basket; measure what is lost | Each step works from a plain wallet; losses recorded | Done 2026-12-07: 13 fork tests pass, about 0.6% lost each way. Founder to confirm the gate |
| S2 Lawyer and Montra | Questions in the design | Written answers; founder decides | Not started |
| S3 Season 1 basket | Selection rules from data; basket rehearsed on a fork; its pool, filled over time from part of KRATER's fees | Founder approves the list, and any spending | Not started |
| S3b Shares for holders | `KraterPour`, `KraterBurn` and `KraterGas` (ADR 0007 and 0008), the holder list tool, and the bot that posts, sells and sends | Failure-path, fuzz and fork tests; security-auditor review; outside audit; a full rehearsal on a fork | Rebuilt on 2026-12-08 for the 80/10/9/1 split, buying every 25 minutes, the burn and paid gas. Tested locally, reviewed inside the project. Bot in practice mode. Missing: outside audit, live mode, a server for the bot |
| S4 Site | Wallet, KRATER page, season page, what each holder was sent, cash out and convert, risks | Works on a fork; security and claims review | Not started |
| S5 Launch | `KraterPour` with its burn and gas contracts, then KRATER, then its basket and pool | Founder approves each mainnet action in chat | Not started |
| S6 Open launches | E5 and E6 below, with part of the fees for KRATER holders | As below | Later |

## Collateral and lending (added 2026-12-11)
**Founder's decision, 2026-12-11:** this order is part of the plan. It was chosen over the research advice (`docs/research/2026-12-11-montra-ideas-plan.md`), which was not to build a share-value contract or lending, because other people can lose money with them. No outside audit or lawyer review will happen, so nothing here may be called safe or audited. Only the share-value contract is written (C1); nothing is deployed. It runs beside the KRATER launch steps above and does not replace them.

| Step | Work | Gate | State |
|---|---|---|---|
| C1 Now | `CompositeValuer` contract: checks the factory and a reviewed list; values a share from `previewRedeem(1e18)`; reverts if any part has no price; a value to lend against that is the middle of the last three spaced readings and never above the current value (this replaced a rise-speed limit after review). A replaceable `ITokenPrices` behind it (one pool or stale = 0). A panel on basket pages: what a share holds, weakest token, whether every part has a price, how much the thinnest pool takes | Fork tests below; `security-auditor` review; founder approves any deployment | In progress: `contracts/src/CompositeValuer.sol` written, tested and reviewed twice, not deployed. Exit depth panel built on the basket pages (reviewed once, fixes not re-reviewed, not live). No price source yet |
| C2 Next | Exit helper for holders (and later liquidators): harvest the claim legs that work, then `zapOut` or `redeem`, unwrap `WHYPE`, skip a frozen token with a warning that its slice is lost | Same, plus the wallet work of S4 | Not started |
| C3 Later | An isolated lending market with `Liquidator.sol` and per-basket limits (loan limit at or under the riskiest token, debt cap from the shallowest pool), or give the valuer to an existing Elysium lender | A founder decision of its own before any work; security review; each mainnet action approved in chat | Not started |
| Later still | Price the parts from HyperCore through the read precompile, by swapping `ITokenPrices` | The precompile is live (it was not on 2026-12-11) | Waiting |

Before C3: never liquidate on the steady value alone (a fall counts at once, so it can be pushed down and used in one transaction); a part with no price, or a reverting basket, leaves no value and would block liquidations; frozen parts are still counted.

Fork tests before any deployment: a part with no price reverts; `previewRedeem` reverts mid-call; a gift of tokens cannot jump the borrow limit; a frozen token exits with `skipMask`; a broken claim leg does not block the rest; `redeem` pays `WHYPE` and it is unwrapped.

Known problems to solve in the C1 design (planning session's findings, on branch `claude/practical-heyrovsky-0c3e52`, not re-checked here): a "created before number N" rule accepts baskets nobody reviewed, so list addresses; there is no on-chain token price on Elysium, and "one pool = 0" leaves most listed baskets without a value; a rise limit needs someone to keep updating it; `zapOut` does not collect waiting rewards, so harvest first.

## Krater Eruption
| Step | Work | Lead agents | Gate | State |
|---|---|---|---|---|
| E1 Prove it | Fork tests of the five assumptions, fee redirects and launch configs | montra-integrator, qa-engineer | All pass with real assertions | Done (ADR 0006) |
| E2 Pot | Pot contract with failure-path, fuzz and fork tests | solidity-engineer, security-auditor | security-auditor review, findings fixed or recorded | Reviewed internally, findings fixed or recorded (ADR 0006) |
| E3 Launcher | One transaction: launch, first buy, basket, pot. Follows the launcher rules in ADR 0006 | solidity-engineer, montra-integrator, security-auditor | Founder approves the design; fork launch works end to end; auditor review | Built, fork-tested and reviewed inside the project. Founder to confirm the gate |
| E4 Launch feed page | Read-only page: krater level, eruptions, depth, warnings | launch-kit-engineer, community-advocate | Everything shown is read from the chain; claims check | In progress: live behind a login since 2026-12-07, review findings still open (`docs/HANDOFF.md`) |
| E5 Launch form and recorder | Form with disclosures; at least two independent jobs, on plain wallets, that record readings and trigger slices | launch-kit-engineer, keeper-engineer | Fork launches end to end; keeper-safety rules | Not started |
| E6 Before mainnet | External audit; lawyer on buybacks; Montra on builder pay | founder | Founder approves each mainnet action in chat | Not started |

## Phases
| Phase | Work | Lead agents | Gate | Guess |
|---|---|---|---|---|
| 0 Prove it | Toolchain; anvil fork of 99901; resolve registry; list composites; send Montra and Kinetiq the open questions | montra-integrator, elysium-chain-engineer | Montra Q7, Q9, Q11 answered or logged as assumptions (builder terms move to the Phase 2 gate; relaxed by founder 2026-12-06, ADR 0003) | 1 week |
| 1 Krater Markets (paused) | Pool creation script; value calculator; arb keeper in dry run; harvest job; status page | solidity-engineer, keeper-engineer, qa-engineer | Fork tests pass for every failure case; auditor review; dry run shows real opportunities | 3-4 weeks |
| 1b Krater Feed (paused) | Off-chain price/depth/confidence API from the keeper's pricing; then an ownerless on-chain recorder with TWAP/median reads | oracle-engineer, solidity-engineer, security-auditor | Manipulation tests on fork (pushing a thin pool) show the confidence flag trips; auditor review of the recorder | 2-3 weeks |
| 2 Krater Forge (now Krater Eruption, above) | Launch web app; builder code; fee-split defaults; starter composite | launch-kit-engineer, montra-integrator | Testnet or fork launches work end to end; Montra approves builder registration | 3-4 weeks |
| 3 Token | Token plan with lawyer; launch through Forge on Montra; utility switched on | token-and-compliance, product-lead | Legal sign-off; founder decision | external |
| 4 Krater Harvest | Compounder vault | solidity-engineer, security-auditor | External audit | 4+ weeks |
| 5 Krater Index | Managed composites | solidity-engineer, security-auditor | External audit | 4+ weeks |
| 6 Krater Agents | Read-only MCP, then capped launch tool | launch-kit-engineer | Spend caps tested | 2 weeks |

## Phase 0 checks
- Resolve `compositeFactory`, `compositeZap`, `router`, `lens`, `factory` from the registry on a fork.
- Read `count()` and enumerate composites; record recipes and `claimMask`.
- Confirm the Uniswap v4 PoolManager address from Uniswap's registry.
- Test whether your RPC supports `eth_call` state overrides (Montra's RPC does not; zap quoting needs them).
