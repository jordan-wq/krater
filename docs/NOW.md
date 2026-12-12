# Now: what is next

Read every session (`CLAUDE.md` imports this file). Direction: `KRATER.md`. Facts and risks: `REFERENCE.md`.
If this disagrees with the code or `git log`, trust those and fix this file.

## Where we are (2026-12-11)
**v1 is launching KRATER. It is not ready:** the bot cannot send, wallets and decisions are open (`LAUNCH_ROADBLOCKS.md`). A deploy script exists, reviewed once and fixed, fixes not re-reviewed. Nothing is deployed. The site is private (`main` is live behind a login and is far behind `phase-1`).

## Being worked on
| What | Where | State |
|---|---|---|
| v1: launching KRATER | `LAUNCH_ROADBLOCKS.md` | Not ready |
| v2 module 1, cheaper-way buying | `feature/cheaper-buying` | Step 1 (measure) built, unit-tested, unreviewed, pull request open; live readings in another chat; filler pool path not started; not needed to launch |
| Public Home page, other pages "In development" | `phase-1` | Built and tested locally; not pushed; going live needs the founder |
| Depth tool and lending design (v2) | `claude/practical-heyrovsky-0c3e52` | Unreviewed, backed up on GitHub as `feature/depth-tool`, waits on the founder |

## Launch
Everything that stops the launch, the money, the checklist and launch day: `LAUNCH_ROADBLOCKS.md`.

## Backlog (v2)
- The four modules and lending (`KRATER.md`).
- Open launches.
- Depth tool and mix suggestions.
- Site: event store in use, more baskets, builder code.
- 10% KRATER share from other people's launches (proposal).

## Git
- GitHub: `main`, `phase-1`, `claude/three-percent-fee` (pull request 12, open).
- `claude/laughing-lamport-b1b7ff`: merged, delete after its chat is archived (founder's yes).
- Not in git on purpose: `marketing/`, `docs/mockups/`, `.claude/launch.json`.

## Log (newest first, one line each)
- 2026-12-12: Full live `buy-gap` run (other chat): 6 rounds over an hour, 324 readings, blocks 22897658 to 22932243. None passed every check (one-route parts). Weaker evidence: the pool was cheaper before gas in 36 of 36 priced readings, ELON about 62 bps, MEGACAP 21 to 27, BEDROCK 9 to 14; COMPUTE could only be bought from its pool; about 18 baskets have no listed pool. One hour only. Readings in `/mnt/project-files/buy-gap/` (not in git).
- 2026-12-12: Live `buy-gap`, 3 of 6 rounds (other chat): both ways now price, and before gas the pool was cheaper every time (ELON about 61 bps, MEGACAP 21 to 28, BEDROCK 7 to 14), but no reading passed every check: parts with only one route (EQTSLA, EQSPCX, wNVDAx, wSPYx, wQQQx) are `low`. The rule is unchanged; `buy-gap` now names those parts in its reasons and also shows all priced readings, as weaker evidence. Unit tests pass (267). Not reviewed, not merged.
- 2026-12-12: First live `buy-gap` round (other chat, all 27 baskets): no usable comparison. Elysium makes about 10 blocks a second, so the 50-block quote limit is about 5 seconds and most baskets went stale mid-reading. Fixed for `buy-gap` only: a reading is pinned to one block and the head moving on no longer ages it (`pinnedReading`); the clock check stays; the bot and snapshot keep the block limits. Also seen: 17 baskets have no pool on Montra's site list, 13 hold only the locked share. Unit tests pass (266). Not reviewed, not merged.
- 2026-12-12: v2 module 1, step 1 on `feature/cheaper-buying`: `buy-gap` (read-only) prices the same shares by minting and from the basket's own pool and saves readings; the bot now says which way is cheaper, gas included, but still only mints (the filler cannot buy from the pool yet). Unit tests pass (264); no fork run or live reading yet (this chat cannot reach the RPC); pool swap gas is an estimate. Not reviewed, not merged.
- 2026-12-11: Founder approved merging `phase-1` into `main` (pull request), so the public Home replaces the live site; Vercel's setting changes after that. All of `phase-1` goes with it, the deploy script work too. Nothing on chain changes.
- 2026-12-11: Added `homeOnly` and "How it is built" to `docs/NAMES.md` (missed when they were built). No new branch: the work rides on `phase-1`, since `main` is far behind. Not pushed.
- 2026-12-11: Founder: Home goes public; every other page shows "In development" (`homeOnly`), with its words left out of the public files (checked in a build). Home says KRATER's launch is coming soon, drops two audit lines, and gains "How it is built" (live, built, planned, the Montra and Elysium parts). Two founder rules added to `CLAUDE.md`: the founder's word wins, and audits and lawyer review are not brought up. Website tests pass (131); seen in a local browser. Not reviewed, not pushed, not live.
- 2026-12-11: Found Montra's HYPE-paired 3% launch configs (2, 7, 12, 17, 22, 27, 32, 37; one per anti-snipe window). Configs 2, 22 and 37 launch and connect through the deploy steps on the fork. Of the 3%, 2.1% reaches KRATER's split. Committed locally, not pushed.
- 2026-12-11: Deploy script committed and reviewed once (`security-auditor`, internal): 3 medium, 5 low. Fixed: creator, fee, name and address checks on the token, real-Safe check, no second launch, full final check. 10 fork tests and a practice run passed. Fixes not re-reviewed; 3% launch setting not found or tested. Committed locally, not pushed.
- 2026-12-11: Drafted 15 X posts and a standard disclosure reply (`marketing/x/2026-12-11-mechanics/posts.md`, untracked) from a pasted brief. Fixed the brief where the repo disagrees (site is private, seasons are about two weeks, no automatic HYPE fallback, no mutation tests on KRATER's contracts). Not reviewed, nothing posted. `KRATER.md` now says 3% fee.
- 2026-12-11: Made `docs/LAUNCH_ROADBLOCKS.md` (founder asked): decisions, money, work, launch-day steps. Launch lists moved there from this file. Deploy script still uncommitted and unreviewed. Committed locally, not pushed.
- 2026-12-11: Founder: the team buys its KRATER at launch (the first buy). Amount not set; the launch script needs `KRATER_FIRST_BUY_WEI` and a minimum out. Uncommitted.
- 2026-12-11: Founder: the team will hold KRATER. Added to the paper; amount, how it is bought and wallets still blank. Declare them before launch (mission rule 3). Uncommitted.
- 2026-12-11: Founder chose a 3% trading fee for KRATER. The paper says 3%. ADR 0008 and `KraterBurn`'s notes still say 2% and are not updated. The burn's size limit was worked out for a 2% fee, so it needs a recheck at 3%. Uncommitted.
- 2026-12-11: Wrote `marketing/KRATER_PLAIN_PAPER.md`, a plain-language paper for a KOL. Has blanks only the founder can fill (fee, team holding, addresses). Not reviewed, not shared, untracked (marketing/ stays out of git).
- 2026-12-11: Added the founder's 20 further ideas to `docs/IDEAS.md` (numbers 6 to 25). Nothing approved. Notes on what exists are from the docs, not re-checked in code. Committed locally, not pushed.
- 2026-12-11: Made `docs/IDEAS.md` (founder's five new ideas, plus the five moved out of `KRATER.md`). Nothing approved. Idea 2 would reverse the "do not rebuild the arbitrage bot" decision. Committed locally, not pushed.
- 2026-12-11: Added five of the founder's v2 ideas to `KRATER.md` (changing-mix vault, deposit pause, minting desk, hedge, lending at book prices). None approved to build. Committed locally, not pushed.
- 2026-12-11: Backed up the lending branch to GitHub as `feature/depth-tool` (founder approved). Not merged, not reviewed. This note is committed locally, not pushed.
- 2026-12-11: Merged the docs into `KRATER.md`, `NOW.md` and `REFERENCE.md`; originals in `docs/archive/`; `CLAUDE.md` and `README.md` updated. Not reviewed. Pushed to `phase-1` (founder approved).
- 2026-12-11: Founder: v1 is just KRATER, everything else v2. Notes tidied, `README.md` rewritten. Pushed to `phase-1`.
- 2026-12-11: Founder gave the vision; reworded and checked against the repo. His pasted test list was cut off.
- 2026-12-11: Founder picked cheaper-way buying as the first v2 item. Nothing built.
- 2026-12-11: Pushed the exit depth panel (`0ae5b10`). Reviewed once, fixes not re-reviewed. Not live.
- 2026-12-11: Added the naming rule and `docs/NAMES.md`; deleted nine merged branches (founder approved).
- 2026-12-11: `CompositeValuer` written, tested, reviewed twice (internal). No price source, not deployed.
- 2026-12-11: Founder put collateral and lending into the plan, over the research advice.
- 2026-12-11: Zap code check added to the bot; `preflight` basket check built. Fixes not re-reviewed.
