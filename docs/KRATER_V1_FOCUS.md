# Krater v1: what to focus on

Written overnight 2026-12-11. **Founder, 2026-12-11: v1 is just launching KRATER. Everything else is v2.**
This is the first page to read. The step-by-step boxes are in `docs/KRATER_LAUNCH_PATH.md`.

## The short answer
- **Not ready to launch.** The contracts are built and pass our tests. What turns them into a launch is mostly missing: a deploy script, a bot that can really send, the wallets, the first basket, and true website text.
- **None of the new ideas from today is needed to launch.**
- Nothing is deployed, KRATER does not exist, the site is private, and nothing is audited. You can lose money. This is not financial advice.

## What v1 is
- One token, KRATER, on Montra. After Montra's part, its fees go 80% basket shares for holders, 10% buy and burn, 9% team, 1% gas.
- Holders only hold (100,000 KRATER on average or more). Shares are bought every 25 minutes and sent about once a day.
- The first basket is used at once. Later ones are public for 7 days first, about every two weeks.

## Decisions only you can make
| # | Decision | Why it blocks |
|---|---|---|
| 1 | **KRATER's trading fee: 2% or 3%?** And the anti-snipe window | Pull request 12 records your choice of 3% on 2026-12-08. It was never merged, and other notes still say 2%. It is set once, at launch |
| 2 | **Cash out and convert buttons in v1, or not?** | Without them the site needs no wallet, which is a large piece of work. The site's season section shows keep, cash out and convert, so its words would need checking either way |
| 3 | **The bot's own money and limits** | The bot buys shares with its own HYPE and is paid back. Its limits now (5 HYPE a buy, 10 a day) cover only about 730 HYPE of daily trading |
| 4 | Where the bot runs | It must buy every 25 minutes. GitHub's hourly timer cannot |
| 5 | Wallets and the Safe | You chose one signer first. My condition stays: two of three before the Safe is admin or holds funds |
| 6 | The first season basket, and its limits | The 3% price-gap limit is a placeholder, and no minimum pool depth is chosen |
| 7 | Montra's answers | The handoff says they are done, the launch path says open, and no answer is written down anywhere. Paste them in, or send the questions |
| 8 | Team first buy, GitHub and X links, Vercel plan | Must be stated or filled in before the site opens |

## Work to do before launch, in order
1. **Deploy script.** There is none. It must create `KraterPour`, `KraterBurn`, `KraterGas` and `PourFiller`, and cover Montra's launch, `wire` and the first basket. Rehearse it all on a local copy of the chain.
2. **A second look** at the last fixes to `KraterPour` and the bot. Reviewed twice, but the final fixes were not looked at again.
3. **The bot's live mode.** Not built: today it has no key and cannot send. It also needs a server and an alarm that does not live on GitHub.
4. **First basket:** run `npm run preflight` on it, rehearse it on the local copy, add it to the site's list.
5. **Wallets and Safe** (yours), recorded in `deployments/`.
6. **Website truth pass** (list below).
7. **Launch,** each mainnet step with your approval in chat.
8. **Watch it:** alarms, a named person, and a written way to stop.

### Website lines that are wrong for v1
You told me not to change the site when we dropped the audit, so these are only listed.
- `web/src/ui/planned/roadmap.js`: promises an outside audit before any contract holds people's tokens.
- `web/src/ui/pages/docs.js`: says a review report will be linked later; says an audit comes before open launches; Terms call the site an interface to "ownerless" contracts, but KRATER's contracts have an admin and a bot operator.
- `web/src/ui/pages/krater.js` (launch pages): "no owner who can reverse transactions". Check it against what is live.
- Terms and Privacy are labelled "Draft for lawyer".
- The whole KRATER part of the site speaks as if it had launched (`docs/LAUNCH_CHECKLIST.md`).

## Today's new ideas: does v1 need them?
| Idea | Needed to launch? | Why |
|---|---|---|
| Cheaper-way buying (next plan 1) | **No** | Rounds already work by making new shares, and anyone may sell to them. A better filler can be added after launch without touching `KraterPour`. It only helps when the pool is cheaper, and the share pools are small. One real benefit: it could keep buying if a broken reward part stops new shares being made |
| Claim and skip handling (2) | **Only with the buttons** (decision 2) | Choosing a basket already checks that rewards can be collected. If a part breaks mid-season, unspent HYPE waits, and after 14 days goes to holders. The `KraterPot` change is for open launches |
| Share-value contract (3) | No | `KraterPour` needs no price feed, by design |
| Exit depth panel (3) | Already built | Useful for being honest about the season basket. Nothing more needed |
| Season vault (4) | No | v1 sends shares to wallets. A vault would hold other people's money |
| HyperCore adapter (5) | No | The precompile is not live. On hold at your word |
| Collateral and lending (C1 to C3) | No | Nothing in v1 uses it |
| Montra's build guide check | Yes, done | The bot now refuses an unknown zap |
| Basket check (`preflight`) | Yes, built | Use it every season. Its fixes were not re-reviewed |
| Depth tool (other session) | Not for the first basket | Would help pick about 26 baskets a year. Unreviewed, only on this computer |

## Done
| What | State |
|---|---|
| KRATER's four contracts | Built, reviewed inside the project, not deployed, not audited |
| Holder list tool and bot | Practice mode only |
| Open-launch contracts (`KraterPot`, `KraterLauncher`) | Built, parked for v2 |
| Website with live figures for five baskets | Private. `main` (the live copy) is far behind `phase-1` |
| Basket check, zap check, exit depth panel, share-value contract | Built 2026-12-11, not deployed or live |
| Own record of chain events | Built, switched off |
| Safe design, launch path, v1 write-up and draft posts | Written. Nothing posted |

**Tests run 2026-12-11 on `phase-1`:** contracts 268 passed on a local copy of the chain at block 18668106; keeper 253 passed (22 chain tests skipped in that run), plus 24 bot and holder-list tests on the copy; website 131 passed (5 skipped); both type checks clean. Not run: the other keeper chain tests, the website chain tests, Slither, and anything at today's block.

## Backlog (v2, not now)
- Open launches: launch form, price recorders, wallet, an index of launches.
- Collateral and lending: a price source, the share-value deployment, exit helper (unless decision 2 pulls it in), a lending market.
- The next plan (`docs/NEXT_PLAN.md`): cheaper-way buying, claim and skip handling, season vault, HyperCore adapter.
- Depth tool and mix suggestions.
- Site: our own event store in use (hosting to choose), more baskets, builder code.
- The 10% KRATER share from other people's launches.
- Paused since earlier: arbitrage markets, price feed, compounder, index, agent connector, testnet.

## GitHub and this computer
| Thing | State | What I did or need |
|---|---|---|
| GitHub branches | `main`, `phase-1`, `claude/three-percent-fee` | Already tidy |
| Pull request 12 (3% fee) | Open | Left open: it holds decision 1 |
| `claude/practical-heyrovsky-0c3e52` | Depth tool and lending design, **only on this computer** | Left alone: another chat uses it and waits for your answer |
| `claude/laughing-lamport-b1b7ff` | Merged, on this computer only | Delete after you archive its chat |
| `phase-1` to `main` | Not merged | Merging replaces the private site. Your call |
| `marketing/`, `docs/mockups/`, `.claude/launch.json` | Not saved in git, on purpose | Say if you want them saved |
| A git stash from 2026-12-07 | Old Home page edits, probably useless | Left; deleting cannot be undone |
| HyperCore adapter draft | In a temporary folder, may disappear | Left |
