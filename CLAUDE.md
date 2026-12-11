# Krater

Krater is the operating layer for Montra Composites (basket tokens on Elysium): it makes them easy to hold, buy, value, exit and later borrow against. It also has a fair launch kit for individuals and communities (parked). Mission and ethics come first.

**Now: v1 is just launching KRATER; everything else is v2** (founder, 2026-12-11). Nothing is deployed.

## Read first
1. `docs/NOW.md` (loaded below: what is next, what waits on the founder)
2. `docs/KRATER.md` (mission, vision, v1 and v2, founder's standing points)
3. `docs/REFERENCE.md` (how Montra and Elysium really work, our code's open points, prior art, risks, open questions). Read the part your task touches; ask, never guess

Decisions are recorded in `docs/adr/`. `docs/archive/` is history: do not plan from it.

Platform facts were researched on 2026-12-06. Re-check anything time-sensitive (HyperCore status, addresses, fees, builder terms) before relying on it.

## Hard rules
- Develop against local tests and an anvil fork of Elysium mainnet (chain 99901). No mainnet transaction, deployment or token launch without the founder's explicit approval in chat for that specific action.
- Keepers start with `DRY_RUN=true`. Live keepers trade only the team's own capital, with per-trade and daily caps.
- Never request, print, store or commit private keys, seed phrases or keystores. Secrets live in `.env` (git-ignored).
- Contract addresses come only from Montra's on-chain registry (`0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7`), Kinetiq's contract-addresses page or Uniswap's deployment registry. Never from third-party repos or the Montra API.
- Do not copy code from BUSL-licensed or unlicensed repos (see `docs/REFERENCE.md`, "Prior art"). Re-implement patterns from scratch.
- No token presale, airdrop promises or revenue-share promises.
- **No outside audit and no lawyer review will happen** (founder, 2026-12-10). Do not bring either up, and do not suggest site, doc or post changes about them (founder, 2026-12-11). Say that you can lose money and that this is not financial advice.
- Explain things to the founder in plain words, about a 10th grade reading level.
- Never claim a property (safe, audited, guaranteed, risk-free) that a test does not support.
- Ask before installing global tools or running remote install scripts.

## Strict Montra & Elysium doc-adherence rule
1. **Docs as the single source of truth:** every Solidity interface, function signature, struct, bitmask, pool/hook integration, RPC endpoint and build/deploy command must come directly from official Montra Composites (`composites.montramarkets.xyz/docs`), Montra or Elysium (`99901`) documentation.
2. **Never invent interfaces or commands:** never guess contract addresses, `PoolKey` fields, ABI signatures, CLI flags or precompile addresses. If a detail is missing from the docs or marked as not live, stop, flag it as `UNVERIFIED / NOT LIVE` and ask before writing code.
3. **Montra doc invariants:**
   - **Valuation:** never price a composite share from its own pool. Use `IComposite.previewRedeem(1e18)` with per-part `ITokenPrices` (`require(price != 0)`, all-or-nothing) and verify `ICompositeFactory.isComposite` / `indexOf`.
   - **Zap and unlock boundaries:** `ICompositeZap.zapIn` / `zapOut` runs its own Uniswap v4 `unlock`; never call it inside another `unlock`. Use `mint` / `redeem` directly inside an `unlock`.
   - **Masks and payouts:** handle reverting launch-token legs via `claimMask` and frozen tokens via `skipMask` (say plainly that the slice is forfeited), and expect `WHYPE`, never native `HYPE`, from `redeem`.
   - **Precompiles:** keep any planned Elysium/HyperCore read precompile or trade-only agent logic in a replaceable edge contract that fails closed while not live.
4. **Cite the source:** every new contract, script or command change states the exact doc section or verified file it follows, and is tested against a local Elysium fork, failure cases included, before approval.

Note (checked 2026-12-11): `ITokenPrices` is a sample interface on `/docs/lending`. The integrator writes and runs it; Montra's pages do not say Montra deploys one. The keeper prices parts with executable sell quotes instead.

## Stack
- Contracts: Solidity 0.8.26, Foundry. Unit tests plus fork tests (`*.fork.t.sol`, gated by `ELYSIUM_FORK=true`).
- Keepers and SDK: TypeScript, viem. Define chains 99901 and 99801 with `defineChain`: viem's built-in `elysiumTestnet` is a different chain.
- Web: Next.js. Indexing: poll `eth_getLogs` or use an indexer listed in `docs/REFERENCE.md`.
- Fork tests need anvil pinned to block 18668106 (`docs/REFERENCE.md`, "Running things").

## Names (founder's rule, 2026-12-11)
Applies in every session that does git or GitHub work, or adds or plans something. The list is `docs/NAMES.md`.
- **Before** making a branch, tool, command, contract or planned feature, check the list, then add one row. Use that same name in code, docs and GitHub.
- Branches are `feature/…`, `fix/…`, `plan/…` or `docs/…` with a short plain name, for example `feature/depth-tool`. Rename an automatic name such as `claude/two-words-1a2b3c` before its first push.
- Never rename or delete a branch that another session is using or that has an open pull request. Deleting a branch needs the founder's yes.
- Update the row's state when it changes, and remove branch rows once the branch is deleted.

## Layout
`contracts/` `keeper/` `web/` `docs/` `deployments/`

## Working method
- **The founder's word wins** (founder, 2026-12-11). When the founder asks for something, do it. Do not make up rules of your own. If a written rule is in the way, say which one in a line and change it.
- Delegate to `.claude/agents/`. `product-lead` owns scope; `montra-integrator` owns anything touching Montra contracts.
- Record significant choices in `docs/adr/`.
- Keep the docs current (founder's rule). **There are three main docs, a launch list (`docs/LAUNCH_ROADBLOCKS.md`: what stops the launch, its money and checklist) and an ideas list (`docs/IDEAS.md`: unapproved ideas only, never plan from it); do not add more without the founder's say:** `docs/NOW.md` (state and plans), `docs/KRATER.md` (direction and decisions about it), `docs/REFERENCE.md` (facts and risks). After any major change, before reporting it done, update whichever of them, ADR or README the change makes wrong. Each fact lives in one place. Major means: a stage moves, the founder decides something, contract behaviour changes, a review finishes, code is added or removed, or work is committed or pushed. Say what is untested or unreviewed.
- Anything that moves funds gets failure-path tests and a `security-auditor` review.
- Close each phase with the `krater-phase-gate` skill.

## Update log (founder's rule, 2026-12-11)
Every update and every thing being worked on goes into `docs/NOW.md`, however small. This is on top of the rule above.
- When you start something, add or update its row under "Being worked on".
- Before reporting any change, finding or founder decision, add one dated line at the top of the log, and say if it is untested, unreviewed, uncommitted or unmerged.
- Commit the line with the work it describes. Subagents report to the session that started them, which writes the line.
- Keep it short, since every session loads it: remove finished rows, and keep the last 30 log lines (older ones stay in git).

@docs/NOW.md
