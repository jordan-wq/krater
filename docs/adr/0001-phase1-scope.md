# ADR 0001: Phase 0 and Phase 1 scope

Status: proposed (founder to accept). Date: 2026-12-06. Sources: MISSION, PRODUCT, EXECUTION_PLAN, briefs, THREAT_MODEL, OPEN_QUESTIONS.
Mission test: Markets helps holders get fair prices on baskets. Risk: bad arb or mispriced pools hurting LPs and holders. Mitigation: guards, dry run, team capital only.

## 1. Phase 1 scope: Krater Markets

In scope
- Pool script: one hookless v4 pool per supported composite vs HYPE, fee 0.30%, tick spacing 60 (Montra's suggestion, not a rule). No Montra hook.
- Value calculator: share value = `previewRedeem`, each asset priced by its Montra pool quote.
- Arb keeper (`DRY_RUN=true` default). Below value: buy shares, `redeem`, sell assets. Above value: buy assets, `mint`, sell shares.
- Harvest job: call `harvest` when expected reward gain exceeds gas.
- Public status page: pools, gaps closed, keeper uptime. Dry-run data only until live is approved.

Out of scope: Forge, Feed API/recorder (1b), Harvest vault, Index, Agents, token, HyperCore, lending, any user-fund custody.

Acceptance criteria (each testable)
1. All addresses resolve from the registry; chain id 99901 and registry code are checked at startup; the keeper refuses to run otherwise.
2. Calculator matches on-chain `previewRedeem`/`previewMint` within rounding on a fork, for every enumerated composite.
3. Fork tests exist and pass for each guard: below-margin profit, `eth_call` simulation revert, anti-snipe asset, `PartialFillRejected` size, frozen asset (skipMask), stranded or reverting-`balanceOf` composite, stale or thin quote.
4. Keeper has per-trade and daily caps, a pause-only guardian, one nonce manager per wallet, and a low-balance hot wallet.
5. Dry run on a mainnet fork or read-only mainnet logs a real gap, route, simulated profit after gas and fees, and the reason for every skip.
6. `security-auditor` review is clean or has accepted findings. Pool script and keeper use no BUSL or unlicensed code.
7. Status page and docs claim only measured results (krater-claims). No "safe" or "audited", no yield or return promises.

Phase 1b boundaries (Krater Feed), not started until Phase 1 gate passes
- Part A: off-chain API per token: spot, TWAP, depth for set sizes from executable quotes, last update, confidence flag. Composite value derives from asset feeds. Free read API.
- Part B: ownerless on-chain recorder, anyone can record, reads return median/TWAP, freshness, liquidity. Sampling is external (Montra pools have Montra's hook).
- The Phase 1 keeper uses a pricing module with a clean interface so 1b extracts it instead of rewriting it.
- Gate: fork manipulation tests trip the confidence flag; auditor reviews the recorder. Never "manipulation-proof". No HyperCore cross-check until the precompile is confirmed live.
- Do not copy Troy PriceHistory (BUSL). Liquid Reserve TWAP (MIT) only after review.

## 2. Open questions: blocking map

| Question | Blocks | Safe work while waiting |
|---|---|---|
| Montra 7 (main pool, Krater pool listed, `premiumBps` sign) | Phase 1 status-page claims and "does Montra route to our pool". Not the build. | Build pools on the fork; label `premiumBps` unknown; do not rely on API or listing. |
| Montra 4 (`launchFee`, addresses static?) | Nothing in Phase 1. Blocks Forge. | Read from registry at startup. |
| Montra 11 (state overrides) | Zap quoting only. | Quote via per-asset pool `eth_call`; test our own RPC or fork for overrides (Phase 0 check). |
| Montra 9 (treasury liquidity in our pools) | Pool depth, so sizing. Not the build. | Size for thin pools; assume none. |
| Montra 8 (competition, grants), 12 (managed composites), 10 (audits) | Not Phase 1. 12 informs Phase 5; 8 informs priorities. | Ask now. |
| Montra 1, 2, 3, 5, 6, 13 | Phase 2 (Forge, Agents). 5 and 6 inform Harvest and risk docs. | Ask now; build nothing against them. |
| Kinetiq 1, 7, 8 (HyperCore, oracles) | Later phases only. | Do no HyperCore work. |
| Kinetiq 2, 3, 4, 6 (lanes, challenge, DA, ordering) | Does not block the build. Affects live-ordering assumptions and risk disclosure. | Dry run only; disclose single-sequencer risk. |
| Kinetiq 5 (25% share measured, keeper txs count) | Revenue model, not the build. | Do not budget revenue from it. |
| Founder 3 (keeper capital and caps) | Any live keeper. Blocks Phase 1 live, not the dry-run gate. | Code to configurable caps; default zero. |
| Founder 1 (builder code name) | Forge only. | None needed. |
| Founder 2 (Safe signers) | Any mainnet deploy that needs a treasury; pool creation by team Safe. | Deploy scripts take the owner as a parameter. |
| Founder 4 (counsel) | Token only. | Do not touch the token. |

Flag for founder: EXECUTION_PLAN's Phase 0 gate asks for answers on builder terms, but Markets does not use builder terms. Founder decides whether to relax the gate to "composite pool facts (Montra 7, 9, 11) answered or logged as assumptions" so Phase 1 is not held up by Forge-only questions. We do not decide this.

## 3. Task breakdown

Every task: small, done when its check passes. Fork tests are gated by `ELYSIUM_FORK=true`. No mainnet transaction without per-action founder approval.

### Phase 0: Prove it
| ID | Task | Owner | Depends | Check |
|---|---|---|---|---|
| 0.1 | Foundry plus TS (viem) scaffold; define chains 99901 and 99801; `.env.example`, `.gitignore` for secrets | elysium-chain-engineer | none | `forge test` and `tsc` run; no secrets in the tree |
| 0.2 | Anvil fork of 99901 script; verify chain id and an ArbSys block number workaround | elysium-chain-engineer | 0.1 | fork returns chain id 99901; `arbBlockNumber` used |
| 0.3 | Resolve `compositeFactory`, `compositeZap`, `router`, `lens`, `factory` from the registry; confirm PoolManager, StateView, Quoter against Uniswap and Kinetiq pages | montra-integrator | 0.2 | table in `deployments/` with source per address; the three PoolManager sources agree |
| 0.4 | Enumerate composites via `count()`; record recipes, `claimMask`, `stranded`, frozen assets | montra-integrator | 0.3 | JSON snapshot; token-integration review flags per asset |
| 0.5 | Test RPC `eth_call` state overrides on our RPC choice (public, Alchemy) | elysium-chain-engineer | 0.1 | pass/fail recorded; decision input for ADR 0002 |
| 0.6 | Fetch Montra Composites ABIs; confirm `previewRedeem`/`previewMint`/`harvest` signatures | montra-integrator | 0.3 | ABIs committed with source URL |
| 0.7 | Update OPEN_QUESTIONS with Phase 1 blocking tags; hand the question list to the founder to send to Montra and Kinetiq | product-lead | none | each question tagged; founder confirms sent |
| 0.8 | Founder answers: Q founder 2, 3 (or recorded as pending) | product-lead (asks) | 0.7 | answers or explicit deferrals logged |
Phase 0 gate (krater-phase-gate): 0.1 to 0.6 done, 0.7 sent, founder decision on the gate wording above.

### Phase 1: Krater Markets
| ID | Task | Owner | Depends | Check |
|---|---|---|---|---|
| 1.1 | Pricing module: per-asset quote via Montra pool `eth_call`; depth; staleness flag | keeper-engineer | 0.3, 0.4 | unit tests; matches executed quote on fork |
| 1.2 | Value calculator (`previewRedeem`, asset prices, WHYPE) | keeper-engineer | 1.1, 0.6 | acceptance 2; krater-composite-math rules |
| 1.3 | Pool creation script (dry run first, `CONFIRM=yes`, owner param, tx record) | solidity-engineer | 0.3 | fork pool created per composite; hookless; fee and spacing verified |
| 1.4 | Initial price and LP seeding plan (ADR 0002) | solidity-engineer, product-lead | 1.2, 0.5, founder 3 | founder approves amounts before any real seeding |
| 1.5 | Arb route builder and `eth_call` simulation, both directions | keeper-engineer | 1.2, 1.3 | simulation passes on fork for a seeded gap |
| 1.6 | Guards (criterion 3), margin, size caps, per-trade and daily caps | keeper-engineer, qa-engineer | 1.5 | one fork test per guard; all pass |
| 1.7 | Keeper runtime: DRY_RUN default, run-once mode, nonce manager, guardian pause, rate-limit backoff | keeper-engineer | 1.5 | restarts safe; respects Montra RPC limits |
| 1.8 | Harvest job and gas threshold | keeper-engineer | 1.2 | fork test: reward gain vs gas; one failing leg handled via mask |
| 1.9 | Failure-path and invariant tests for fund-moving code | qa-engineer | 1.6 | property tests per property-based-testing skill |
| 1.10 | Status page (read-only, dry-run data labelled as such) | keeper-engineer | 1.7 | numbers trace to logs; claims pass krater-claims |
| 1.11 | Security review: contracts, keeper key handling, allowlists | security-auditor | 1.6, 1.9 | report; findings closed or accepted by founder |
| 1.12 | Dry run on live data for a set period (founder sets) | keeper-engineer | 1.7, 1.10 | log shows real opportunities and skip reasons (criterion 5) |
| 1.13 | Phase gate review | product-lead | 1.11, 1.12 | krater-phase-gate checklist signed |
Live trading, mainnet pool creation and any seeding are a separate founder approval after 1.13, per action.

## 4. Open decisions for the founder
1. Phase 0 gate wording (section 2).
2. Dry-run length for 1.12.
3. Whether to ship pools before or after Montra answers question 7.
