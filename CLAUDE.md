# Krater

Krater turns Montra Composites (basket tokens on Elysium) into living index funds: fairly priced, auto-compounding and, later, rebalanced. It also offers a fair launch kit for individuals and communities. Mission and ethics come first: read `docs/MISSION.md`.

## Read first
1. `docs/HANDOFF.md` (where we are now, what is left, what waits on the founder)
2. `docs/MISSION.md`
3. `docs/PRODUCT.md` (what we build, in what order)
4. `docs/EXECUTION_PLAN.md` (phases and gates)
5. `docs/MONTRA_BRIEF.md` and `docs/ELYSIUM_BRIEF.md` (how the platforms really work)
6. `docs/PRIOR_ART.md` (what others built, what not to copy)
7. `docs/OPEN_QUESTIONS.md` (ask the founder or the platforms; never guess)

Briefs were researched on 2026-12-06. Re-check anything time-sensitive (HyperCore status, addresses, fees, builder terms) before relying on it.

## Hard rules
- Develop against local tests and an anvil fork of Elysium mainnet (chain 99901). No mainnet transaction, deployment or token launch without the founder's explicit approval in chat for that specific action.
- Keepers start with `DRY_RUN=true`. Live keepers trade only the team's own capital, with per-trade and daily caps.
- Never request, print, store or commit private keys, seed phrases or keystores. Secrets live in `.env` (git-ignored).
- Contract addresses come only from Montra's on-chain registry (`0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7`), Kinetiq's contract-addresses page or Uniswap's deployment registry. Never from third-party repos or the Montra API.
- Do not copy code from BUSL-licensed or unlicensed repos (see `docs/PRIOR_ART.md`). Re-implement patterns from scratch.
- No token presale, airdrop promises or revenue-share promises. Token mechanics need legal review (`docs/TOKEN_PLAN.md`).
- Never claim a property (safe, audited, guaranteed, risk-free) that a test or audit does not support.
- Ask before installing global tools or running remote install scripts.

## Stack
- Contracts: Solidity 0.8.26, Foundry. Unit tests plus fork tests (`*.fork.t.sol`, gated by `ELYSIUM_FORK=true`).
- Keepers and SDK: TypeScript, viem. Define chains 99901 and 99801 with `defineChain`: viem's built-in `elysiumTestnet` is a different chain.
- Web: Next.js. Indexing: poll `eth_getLogs` or use an indexer listed in the Elysium brief.

## Layout
`contracts/` `keeper/` `sdk/` `web/` `docs/adr/` `deployments/`

## Working method
- Delegate to `.claude/agents/`. `product-lead` owns scope; `montra-integrator` owns anything touching Montra contracts.
- Record significant choices in `docs/adr/`.
- Keep the docs current (founder's rule). After any major change, before reporting it done, update `docs/HANDOFF.md` and any ADR, plan, product doc or README the change makes wrong. Major means: a stage moves, the founder decides something, contract behaviour changes, a review finishes, code is added or removed, or work is committed or pushed. Say what is untested or unreviewed.
- Anything that moves funds gets failure-path tests and a `security-auditor` review.
- Close each phase with the `krater-phase-gate` skill.

## Update log (founder's rule, 2026-12-11)
Every update and every thing being worked on goes into `docs/NOW.md`, however small. This is on top of the `docs/HANDOFF.md` rule above.
- When you start something, add or update its row under "Being worked on".
- Before reporting any change, finding or founder decision, add one dated line at the top of the log, and say if it is untested, unreviewed, uncommitted or unmerged.
- Commit the line with the work it describes. Subagents report to the session that started them, which writes the line.
- Keep it short, since every session loads it: remove finished rows, and keep the last 30 log lines (older ones stay in git).

@docs/NOW.md
