# Krater

Krater turns Montra Composites (basket tokens on Elysium) into living index funds: fairly priced, auto-compounding and, later, rebalanced. It also offers a fair community launch kit. Mission and ethics come first: read `docs/MISSION.md`.

## Read first
1. `docs/MISSION.md`
2. `docs/PRODUCT.md` (what we build, in what order)
3. `docs/EXECUTION_PLAN.md` (phases and gates)
4. `docs/MONTRA_BRIEF.md` and `docs/ELYSIUM_BRIEF.md` (how the platforms really work)
5. `docs/PRIOR_ART.md` (what others built, what not to copy)
6. `docs/OPEN_QUESTIONS.md` (ask the founder or the platforms; never guess)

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
- Anything that moves funds gets failure-path tests and a `security-auditor` review.
- Close each phase with the `krater-phase-gate` skill.
