# Brief for an AI picking up Krater

Written 2026-12-11. A snapshot: if it disagrees with the code or `git log`, trust those. Read `CLAUDE.md` first; its rules win over this file.

## What Krater is turning out to be
A project on Elysium (chain 99901) built on Montra's launchpad and Composites (basket tokens). It began as arbitrage and vault ideas. Those are dropped or paused. Now:

1. **First: the KRATER token and a season basket.** Fees after Montra's part: 80% season basket shares for holders, 10% buy and burn, 9% team, 1% gas (ADR `0008-split-and-fast-buying.md`; the other 0008 file is the earlier decision note). Minimum 100,000 KRATER on average. Sales every 25 minutes, holder list about daily with 12 hours to check it, new basket about every two weeks (not enforced on chain). The code uses the **first** basket at once and makes later ones wait 7 days; the launch path's step "name Season 1" says 7 days, which is wrong for the first one.
2. **Later: open launches** ("Krater Eruption"): token plus basket plus an ownerless fee pot; 60% holders, 20% feed, 20% deepen (ADR 0006).

**Do not rebuild or pitch:** the arbitrage bot (removed, at `563b19f`), deposit vaults, auto-compounder, rebalancing index, HyperCore orders, perps, the "Pi" name. No lending is the recommendation (not yet confirmed by the founder). `CLAUDE.md`'s opening line, `docs/PRODUCT.md` and `README.md` still describe older aims in places.

## Where we are
Not deployed, KRATER not launched, site not public. Stage: website and getting ready for the KRATER launch (`docs/KRATER_LAUNCH_PATH.md`; its "60 to 65%" is a judgment, not a measure).

## Branches (read this before reading files)
| Ref | State on 2026-12-11 |
|---|---|
| `origin/main` (`76ca348`) | Merged work; a merge here redeploys the private site |
| `origin/phase-1` (`e998d8b`) | The base of the branch holding this brief |
| local `phase-1` (`13f7e05`) | 9 commits not pushed: launch path, no-audit decision, Montra research, doc-adherence rule, zap code check, basket pre-flight. The main checkout also had uncommitted edits by another session |
| `claude/practical-heyrovsky-0c3e52` (`10c2ce9`) | In development, not pushed, not reviewed as a whole: lending building blocks plan, depth tool design, plan and mix maths. Its worktree had uncommitted work on the measuring step |
| `claude/three-percent-fee` | Open PR 12 (3% fee plan), undecided, not read for this brief |

Read a file elsewhere with `git show <ref>:<path>`. Do not merge without the founder's say.

## What is built
**Contracts** (`contracts/src`, Solidity 0.8.26, none deployed)
- `KraterPour`: sells HYPE for basket shares at a rising price, sends shares to a posted holder list. `KraterBurn`, `KraterGas`, `PourFiller`, `FeeSlot`.
- `KraterPot`, `KraterLauncher`: for later open launches.
- Last recorded run (2026-12-09): 246 passed with fork tests, anvil pinned to block 18668106.

**Keeper** (`keeper/`, TypeScript, viem)
- Registry checks, pricing, share value, holder list tool (`holders*.ts`).
- `pour-bot.ts`: practice mode only, has no key. On `phase-1` it also checks the zap's code fingerprint.
- `event-sync.ts` and SQLite store: built, off by default.
- On `phase-1`: `npm run preflight` (basket check: two prices, depth, first price or refusal).
- On the newer branch: `src/depth/mix.ts`. It suggests nothing yet because measuring is not committed.
- Last recorded run (2026-12-09, before the newer pieces): 188 passed, 22 skipped.

**Website** (`web/`, Next.js, Vercel, behind a team login)
- Live figures for five Montra baskets, charts, activity, warnings; Home, Explore, Docs, Risks.
- No wallet; the launch form is a try-out. Planned KRATER text is switched on and **speaks as if KRATER had launched** (`web/src/site.js`).
- Last recorded run (2026-12-09): 109 passed, 4 skipped.

**No tests were run while writing this brief.**

## Untested or unreviewed
- No outside audit of anything, and none will happen. Internal reviews are not audits.
- The last fixes to `KraterPour` and the bot were not looked at again. The basket pre-flight and depth maths had no `security-auditor` review. Much of the website had no independent review.
- The bot has never sent a real transaction and has no live mode or server.
- Two launcher fork tests pass only at the pinned block: the EQTSLA pool got too thin.
- `zapOut` does not collect waiting rewards first (fork check, newer branch). `zapOut` through two or more pools or a Nest hook pool is untested.
- Nest USDC-pool hooks can be changed by one wallet with no delay; several of those pools take only small sales.
- HyperCore read precompile: not live on 2026-12-11. Re-check.
- The site's script rule still allows inline scripts; fix before adding a wallet.

## Decided by the founder
- KRATER and its basket first; open launches later. Launches are for individuals and communities.
- The 80/10/9/1 split, 100,000 minimum, buys every 20 to 30 minutes, baskets about every two weeks.
- **No outside audit and no lawyer review** (2026-12-10). Always say: you can lose money, and this is not financial advice. Older docs that wait on a lawyer or auditor are overtaken.
- Safe: 1-of-1 first, created later (design not yet approved). Claude's stated condition: 2-of-3 before it is admin or holds funds.
- Depth tool design approved, daily run on GitHub. Pushing and merging not covered.
- Site stays private until `docs/LAUNCH_CHECKLIST.md` is done. Replies to the founder: short and plain, about 10th grade.

## Waiting on the founder
- Safe wallet (public address only) and approval to create it.
- Send questions to Montra and record the answers (the handoff says S2 is done, but the answers are not written down, and the launch path lists them as open).
- First season basket; price-gap limit (3% is a placeholder) and minimum pool depth.
- Server for the bot, then separate approval for live mode, wallet and caps.
- Reader hosting and database; builder code or not; Alchemy credits result and plan; PR 12.
- Lending plan decisions: no lending contracts, build the exit helper, depth panel.
- Correcting site lines that still promise an outside audit or say "Draft for lawyer".

## Hard rules
- Local tests and an anvil fork only. **No mainnet transaction, deployment or launch without the founder's approval in chat for that action.**
- Keepers start with `DRY_RUN=true`. Never request, print, store or commit keys or seed phrases.
- Contract addresses only from Montra's on-chain registry, Kinetiq's page or Uniswap's registry.
- On `phase-1`: strict doc-adherence rule. Interfaces and commands must come from official Montra or Elysium docs; otherwise mark `UNVERIFIED / NOT LIVE` and ask.
- No copying BUSL or unlicensed code. No presale, airdrop or revenue-share promises. Never call anything safe, audited, guaranteed or risk-free. Use the `krater-claims` skill.
- Anything that moves funds needs failure-path tests and a `security-auditor` review.
- Keep `docs/HANDOFF.md` current after major changes. Commits that fit the task are fine; push and PR need approval.

## Read next, in order
1. `CLAUDE.md`, `docs/HANDOFF.md`, `docs/MISSION.md`
2. On `phase-1`: `docs/KRATER_LAUNCH_PATH.md`, `docs/research/2026-12-11-montra-ideas-plan.md`
3. `docs/adr/0006`, `0007`, `0008-split-and-fast-buying.md`; `docs/LAUNCH_CHECKLIST.md`
4. On the newer branch: `docs/superpowers/specs/2026-12-11-depth-tool-design.md`, `2026-12-11-collateral-building-blocks-design.md`
5. `docs/MONTRA_BRIEF.md`, `docs/ELYSIUM_BRIEF.md`, `docs/OPEN_QUESTIONS.md`, `docs/PRIOR_ART.md`
