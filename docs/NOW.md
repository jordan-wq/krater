# Now: what is next

Read every session (`CLAUDE.md` imports this file). Direction: `KRATER.md`. Facts and risks: `REFERENCE.md`.
If this disagrees with the code or `git log`, trust those and fix this file.

## Where we are (2026-12-11)
**v1 is launching KRATER. It is not ready:** no deploy script, the bot cannot send, wallets and decisions are open. Nothing is deployed. The site is private (`main` is live behind a login and is far behind `phase-1`).

## Being worked on
| What | Where | State |
|---|---|---|
| v1: launching KRATER | below | Not ready |
| v2 module 1, cheaper-way buying | `KRATER.md` | Picked, not started; not needed to launch |
| Depth tool and lending design (v2) | `claude/practical-heyrovsky-0c3e52` | Unreviewed, backed up on GitHub as `feature/depth-tool`, waits on the founder |

## Decisions only the founder can make
1. **Trading fee 2% or 3%,** and the anti-snipe window. Pull request 12 records 3% (2026-12-08), never merged; ADR 0008 plans 2%. Set once, at launch.
2. **Cash out and convert buttons in v1?** Without them the site needs no wallet.
3. **The bot's money and limits.** Today 5 HYPE a buy and 10 a day, enough for only about 730 HYPE of daily trading.
4. **Where the bot runs** (it must buy every 25 minutes).
5. **Wallets and the Safe.** One signer first; Claude's condition: 2-of-3 before the Safe is admin or holds funds.
6. **First season basket and its limits.** The 3% price-gap limit is a placeholder; no minimum pool depth chosen.
7. **Montra's answers.** Said to be done, written down nowhere. Paste them in, or send the questions.
8. **Team first buy, GitHub and X links, Vercel plan** (Hobby is non-commercial), explorer address.
9. Later: builder code or not; where the event reader runs; show "can be changed by one wallet" beside the one-pool warning.

## Before launch, in order (every mainnet action needs approval in chat)
- [ ] Deploy script: `KraterPour`, `KraterBurn`, `KraterGas`, `PourFiller`, Montra's launch, `wire`, first basket. Settings checked against ADR 0007 and 0008. Rehearsed on a fork with failure paths.
- [ ] Second look at the last fixes to `KraterPour` and the bot.
- [ ] Bot live mode, an always-on server, an alarm outside GitHub, a check of the filler's code, zap recheck before sending.
- [ ] First basket: selection rules, `npm run preflight`, fork rehearsal, add to the site's list. Founder approves it.
- [ ] Wallets and Safe (founder), operator and gas wallets, recorded in `deployments/`. Design: `docs/superpowers/specs/2026-12-10-mainnet-safe-design.md`.
- [ ] Montra questions answered (`REFERENCE.md`).
- [ ] Website truth pass (below).
- [ ] Launch: deploy with the Safe as admin; launch KRATER on Montra with the fee slots; set `kraterAddress` in `web/src/site.js`; open season 1; start the bot; then open the site.
- [ ] Watch it: alarms, a named person, a written way to stop.

## Before the website is public
The site speaks as if KRATER had launched. Keep the login on and share no preview or bypass link until all are done. To open earlier, set `showKrater` and `showRoadmap` to `false` in `web/src/site.js`.
- [ ] KRATER launched and its address (from Montra's registry) in `kraterAddress`.
- [ ] Split, burn and gas-paid sending work live; the bot runs on an always-on server.
- [ ] The site's rules match the contracts (100,000 minimum, 12 hours, 7 public days, new basket about every two weeks, 3 public days for a new bot, team wallets left out).
- [ ] Remove audit and lawyer promises: `web/src/ui/planned/roadmap.js`, `web/src/ui/pages/docs.js` (also "ownerless" in Terms), "no owner" in `web/src/ui/pages/krater.js`, "Draft for lawyer" on Terms and Privacy. **Not changed yet: founder's say needed.**
- [ ] Nonce-based script rule before any wallet (`web/next.config.ts` allows inline scripts).
- [ ] Every page read once more; footer links filled or removed; old deployments stay behind the login.
- `showWallet` and `openLaunches` stay off until real.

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
