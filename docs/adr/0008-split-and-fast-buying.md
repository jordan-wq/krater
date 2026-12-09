# ADR 0008: the 80/10/9/1 split, buying every 25 minutes, buy back and burn, gas paid

**Status: built and tested locally, 2026-12-08. Not deployed, no outside audit, the lawyer has not answered.** KRATER does not exist. Replaces the split, the round and the HYPE part of ADR 0007. What ADR 0007 says about the list, the minimum holding, the roles and `PourFiller` still holds.

## Decision (founder, 2026-12-08)
Split after Montra's part, using all 4 of Montra's fee slots:

| Part | Goes to |
|---|---|
| 80% | `KraterPour`: basket shares for KRATER holders |
| 10% | `KraterBurn`: buys KRATER from its pool and burns it |
| 9% | Team |
| 1% | `KraterGas`: pays the gas for sending shares |

- The same season basket is bought every 20 to 30 minutes instead of about once a day, always, not only at launch. Baskets change about every two weeks (founder, later the same day, was three months; see "Seasons" below).
- Shares are sent about once a day, after the 12-hour check of the list.
- No HYPE goes to holders directly any more, and no part goes to the basket's pool.

The split itself is set at the launch on Montra. `KraterPour.wire` accepts no other one: it checks all four slots and that the burn and gas contracts belong to it.

| Setting (fixed when the contract is made) | Planned |
|---|---|
| Length of a sale, and least time between two | 25 minutes (20 to 30 allowed) |
| Least HYPE in a sale, and spent on a list's shares | 0.1 |
| Time to check a list | 12 hours |
| Minimum holding | 100,000 KRATER on average since the last list |
| Most HYPE for one burn purchase | 0.25 (the contract allows no more) |
| `KraterGas`: highest gas price paid back / HYPE kept | 5 gwei / 1 HYPE |

The first three rows and the minimum holding are the founder's. The last two are our suggestion.

**Minimum holding raised from 10,000 to 100,000 KRATER (founder, 2026-12-08).** The founder said 75,000 to 100,000. We took 100,000, 0.01% of the supply, because the admin can lower it later but never raise it. It is a setting, so `KraterPour` did not change.
- At most 10,000 wallets can be on one list, instead of 100,000. Fewer, larger payouts cost less gas to send.
- **Smaller holders now get nothing sent to them.** In ADR 0007 they still earned HYPE; this split has no HYPE part. Their part goes to the larger holders. The site says the minimum where it explains how to get shares.

**Fee: 3% (founder, 2026-12-08, was 2%).** Montra fixes the fee choice at the launch. At 3%, 1,000 HYPE traded on the fork left about 27.8 HYPE to split: 22.2 for shares, 2.8 to burn, 2.5 team, 0.3 gas. That is about 60% more per trade than at 2%, and a buy plus a sell costs traders about 6% in fees instead of 4%, which may mean less trading. The KraterPour fork tests now use Montra's 3% setting without an anti-snipe window (config 2). **Open: the anti-snipe window for launch.** The burn waits while buying costs over about 5%.

**Seasons: about every two weeks (founder, 2026-12-08, was three months).** The contract has no season length and does not enforce this, so nothing in it changed: the admin must propose each new basket in time. What it means:
- A new basket is public for 7 days before it can be used, and only one can wait at a time. So each next basket must be ready and proposed about a week after the last change. About 26 baskets a year.
- Buying pauses for about 12 to 24 hours at each change. Every two weeks that is about 4 to 7% of the time.
- Holders who convert their old shares each time pay fees twice (about 0.6% each way on the fork). Holders who keep them collect many small old baskets.
- Each basket needs its own pool with enough depth, and the admin picks each basket and its first price. More changes mean more moments to trust the admin.

## Buying and paying out are now two clocks (`contracts/src/KraterPour.sol`)
1. **Sale.** Anyone with a plain wallet can start one, every 25 minutes, when 0.1 HYPE is there. It brings the fees in and offers all of them for basket shares, at a price that rises from a quarter of the last price to one and a half times. Anyone can sell to it. HYPE that bought nothing is offered again in the next sale.
2. **List.** About once a day the bot posts who held KRATER. The list gets all shares bought since the last one. Anyone can check it for 12 hours, and the admin can cancel it. Then its shares and its time go to the next list.
3. **Send.** Anyone can send each holder their shares, through `KraterGas` with the gas paid back.

- **The price that sales start from changes at most once a day and at most doubles.** With 57 sales a day, one seller without competition could otherwise carry it far from the market in hours. A day counts as good if at least half of the HYPE bought shares. After other days sales may go up to twice as high, three times in a row.
- **A new season** starts only when no sale runs and all old shares are on a list that can no longer be cancelled. So one list never has two baskets. Buying pauses for about 12 to 24 hours at each change.
- **If no list comes for 3 days, buying stops,** so shares nobody can send do not pile up. What one sale buys just before that can still be large, if much HYPE was waiting. After 14 days without a good day anyone can give the waiting HYPE to KRATER holders through Montra's rewards.

## Buy back and burn (`contracts/src/KraterBurn.sol`)
Anyone with a plain wallet can make it buy, every 25 minutes: at most 0.25 HYPE, from KRATER's own Montra pool. It burns what it gets with Montra's own `burn`, which really lowers the supply. No owner, no settings, nothing else can leave it.
- **Why so small:** someone can push the price up right before a purchase and sell right after. The pool's fee, 3% each way as planned, must cost them more than they gain. That breaks even at about `size / fee` HYPE of depth: about 8 for 0.25 HYPE (12.5 at 2%). A launch starts with about 43. On the fork every attack we tried on one purchase lost money, also with liquidity added at the pushed price. **With a 1% fee the limit is 25, so a 2% launch is safer.**
- **Not prevented:** buying ahead of many purchases that wait in line, at the risk that the price falls meanwhile. So the bot must call it every time it can.
- It can spend about 14 HYPE a day. That is the 10% of about 8,400 HYPE of daily trading. More than that waits.
- It waits while buying costs over about 5%, as in the first minutes of a launch with protection against fast buyers.

## Gas paid (`contracts/src/KraterGas.sol`)
`send` passes the list on to `KraterPour` and pays the sender back. It pays only for holders who had not been paid, at most 100,000 gas each, at the base fee and at most 5 gwei. It never paid more than the gas cost in our tests, so there is nothing to gain from sending. For a batch of two holders about 80% comes back. Above 1 HYPE the rest goes to `KraterPour`, for holders. If it is empty, sending still works but costs the sender. Starting sales, posting lists and burning are **not** paid back: whoever runs the bot pays for them. This relies on how Elysium charges gas today.

## What can still go wrong, beyond ADR 0007
| What | Then |
|---|---|
| The basket falls by more than three quarters in a day, or its first price is set far too high | Every sale that day overpays, and only then the price follows. At worst all of that day's HYPE buys too few shares |
| Admin and operator are both gone for good | Shares bought but on no list stay in the contract. New HYPE goes to holders after 14 days |
| `wire` is given a false burn or gas contract, or a false splitter | The contract cannot tell. **Publish and check the code of all of them, and that Montra made the splitter, before anyone relies on it** |
| Someone sells far too cheaply on a quiet day | The price starts too low and buying can pause for days until missed days raise it, or the admin corrects it |

## The bot must run all the time
`keeper/src/pour-bot.ts` was changed to the new contracts and still **has no key and cannot send**. GitHub's hourly timer is too slow for sales of 25 minutes, and would use far more than the free minutes. Before a live mode it needs a small server that always runs. Until then the timer is only useful to check lists.

It starts sales, makes and sells shares, calls the burn, brings in the gas money, posts a list once a day and sends. Its limits are still 5 HYPE a purchase and 10 HYPE a day. With 80% of the fees, that covers only about 730 HYPE of daily trading, so they must be raised or others must sell too. What it does not buy waits.

## Tests (2026-12-08)
- 84 unit and random-order tests for the four contracts, 8 fork tests with Montra's live contracts. On the fork 1,000 HYPE of trading brought 13.73 HYPE for shares, 1.72 for burning, 1.54 for the team and 0.17 for gas. Three sales cost 0.1% to 0.4% above what the shares cost to make.
- On another fork the bot's planned transactions, sent exactly as planned, ran several sales, a burn, the daily list and the sending to 62 holders. A false list was noticed, also while a sale was running and when gas was too dear.

## Review (inside the project, 2026-12-08)
The security-auditor found no high problem. One medium: a purchase too small for a list, older than 3 days, could stop buying until the admin acted. Fixed, with a test. Low: the burn limit first allowed 1 HYPE, which paid an attacker at launch depth (now 0.25); idle HYPE could be given away although buying worked again (fixed); overpaying for a whole day (disclosed above). 

**Second look, same day.** It confirmed these fixes and looked at the bot: one medium and three low findings there, one low in `KraterPour`. Fixed: a sale the bot could fill hid a wrong list; a wrong list was reported late; a failed collecting stopped the plans; a season change took two lists; and starting sale after sale could hold back the 14-day rule (after three bad days in a row it now ends a running sale). **These last fixes were not looked at again.** This was a review inside the project, not an audit.

## Not done
- Outside audit, lawyer (buying back and burning needs an answer, `docs/TOKEN_PLAN.md`), Montra's answer about linked addresses.
- A server for the bot, its live mode, and an alarm for when it stops.
- Every open point of ADR 0007 about the list and the bot.
