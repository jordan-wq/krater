# ADR 0007: KraterPour, basket shares for people who only hold

**Status: built and tested locally, 2026-12-07. Not deployed, no outside audit.** KRATER does not exist.

**Partly replaced by ADR 0008 (2026-12-08):** the split is now 80/10/9/1, buying runs every 25 minutes apart from the daily list, and holders get no HYPE directly. Read "Decision", "How a round works", "If something goes wrong" and "The bot" below as history. The list, the roles, what people must trust and `PourFiller` still hold.

## Decision (founder, 2026-12-07)
Holders do nothing but hold KRATER. Part of the fees buys shares of the season basket, and the shares are sent to their wallets. No swap, deposit, claim or signature. This replaces receipts, and it must be ready when KRATER launches, because the fee split is set then.

**Replaced on 2026-12-08 by ADR 0008 (80% shares, 10% buy back and burn, 9% team, 1% gas).** The split below is the one this contract was built and fork-tested with.

Split after Montra's part, using all 4 of Montra's fee slots (founder, 2026-12-07): **70% to holders, half of it paid as basket shares**, 10% basket pool, 20% team.

| Part | Goes to |
|---|---|
| 35% | KRATER holders in HYPE, through Montra. Our bot pushes it out (Montra pays the pusher 0.25% of it). Contracts must claim it themselves |
| 35% | `KraterPour`: basket shares for KRATER holders |
| 10% | The season basket's pool |
| 20% | Team |

Settings chosen by the founder the same day. They are fixed when the contract is made, except the minimum holding, which can be lowered:

| Setting | Value |
|---|---|
| Minimum holding for shares | 10,000 KRATER on average over the round |
| Least HYPE in a round | 0.1 |
| Time to check a list / to sell shares | 12 hours / 6 hours |
| Team wallets | left out of the list (named with `--exclude`) |

## How a round works (`contracts/src/KraterPour.sol`)
1. **Collect.** Anyone can bring the fees in. Opening a round does it too, and a round needs a minimum of HYPE (0.1, fixed when the contract is made). With less, the money waits, and after 14 days it can leave as HYPE instead of shares (below). At a 2% trading fee, a minimum of 0.1 HYPE needs about 18 HYPE of trading.
2. **List.** The bot posts who held KRATER, how much and for how long. All waiting HYPE is set aside for that list. Each list starts where the last one ended, so no time is paid twice. Time before `wire` is not counted, and time before `giveIdle` (below) is paid in HYPE.
3. **Wait** (12 hours). The list is public. Anyone can make it again from the chain and the published list of left-out addresses, and compare. The admin can cancel a wrong one.
4. **Sale** (6 hours). The round offers HYPE for basket shares at a price that starts at a quarter of the last price and rises to one and a half times. Anyone can sell to it, so the first seller who finds it worth it gets it. Our bot makes shares and sells them too.
5. **Send.** Anyone can trigger sending each holder their part. The bot is meant to do it for everyone on the list. For the smallest holders sending can cost more than they get, so the bot waits until a round is big enough for its number of holders (see the bot). Nothing expires.

With those times a round takes up to 18 hours, so about one a day. Both times are fixed when the contract is made.

**Why a rising price and not buying in pools:** the contract then needs no price feed, pool, route or Montra zap, and moving a pool's price for a moment gains nothing. The trade-off: if nobody else is watching, a seller can wait for a better price, again and again. The next sale's starting point follows what was paid, at most doubling each time. **So running our own selling bot is required, not an extra.** If a basket loses more than three quarters of its value between two sales, the first seller gains the difference. After a big jump up it takes several sales to catch up, and unspent HYPE goes out as HYPE meanwhile.

## If something goes wrong
| What | Then |
|---|---|
| Nobody sells enough shares | The unspent HYPE goes through Montra's rewards to whoever holds KRATER in the hour after, not to the list. Later sales may go higher, up to 12 times the last price in one sale; they still start at a quarter |
| The bot or the team disappears | After 14 days without a finished round anyone with a plain wallet can give the waiting HYPE to KRATER holders, also through Montra and to whoever holds then. Once per 14 days |
| Wrong list, noticed in time | The admin cancels it; the HYPE waits for the next one |
| Someone sells shares far too cheaply to push the price down | They lose money doing it, but the next sales may then start and end too low to buy any shares, and holders get HYPE instead. Misses raise the top price again, up to 8 times. If that is not enough, the admin must correct the price, which takes 7 days. The smaller the minimum round, the cheaper this is |
| Nobody holds the minimum | The tool makes no list. The HYPE waits, then leaves through the 14-day rule |
| KRATER does not accept the HYPE | It waits for the next round |
| A list claims more than its total | Sending stops at the round's own shares. Other rounds are not touched |

## Who can do what
- **Admin** (meant to be a wallet with several signers): connects KRATER once, cancels lists before their sale, removes the operator at once or names a new one after 3 public days (which expires 7 days later), **lowers the minimum holding but can never raise it**, proposes the next basket **and its first price**. A new basket waits 7 public days and expires 7 days later; the first one is used at once. A price correction for the basket in use stays within 4 times the last price, checked when proposed and when used, so propose well inside that limit.
- **Operator** (the bot): posts lists, and so chooses when a round starts. It must be a plain wallet, never a contract or a multi-signer wallet (see the review).
- **Nobody** can withdraw HYPE or shares directly, pause, upgrade, change the times or move the fee slot.

## What people must trust. Say this in public
- **The list.** No code can tell a right list from a wrong one. **The admin alone** can name itself operator, wait 3 days and post a list that pays itself. **The operator alone** can do it if the admin does not cancel in time (12 hours), and a useless list would lock that round's shares. Everyone could see it, but the contract would not stop it. So someone must check every list, and admin and bot keys must be kept apart.
- **The basket and its first price.** The contract only checks that it is a real Montra basket. The admin alone could pick a worthless one, or a price far too high.
- **The code.** It cannot be changed, so a mistake stays for as long as KRATER pays into it.

## The list (`keeper/src/holders.ts`, `holders-cli.ts`)
Weight = KRATER balance x seconds held in the period, from the token's Transfer events. Tokens bought and sold in the same second weigh nothing.

**Minimum holding (founder, 2026-12-07).** Only addresses whose average balance over the round's period is at least `minHolding` get shares. Someone who buys halfway through needs twice as much for that round. The founder chose 10,000 KRATER, a hundred-thousandth of 1 billion. **Raised to 100,000 on 2026-12-08, see ADR 0008.**
- It is public on the contract. The admin can lower it, never raise it, and never below 1,000. Each round records the number its list was made with, and a list made with an older number is refused.
- It is a hard line: an average of 9,999 gets no shares, and that part goes to the others on the list. Smaller holders still earn Montra's HYPE.
- The list tool applies it, not the contract, so a dishonest list could ignore it.
- KRATER may have at most 1 billion tokens, or `wire` refuses it: with more, the minimum would mean nothing. **The launch must use Montra's standard supply**, or the fees sent to this contract could never be used.

Left out: pools, the burn address, KRATER itself, Montra's hook, this contract, Montra baskets, and addresses named with `--exclude`. The tool stops if the balances do not add up to the token's supply, or if a listed holder's balance differs from the chain. Making an old round again compares it with what was posted; the same `--exclude` addresses must be used, and the bot puts them in the note posted with the list.

## The bot (`keeper/src/pour-bot.ts`), practice mode only
A plain program, no AI. Each run reads the chain, works out what should be sent next, tries it with `eth_call` and prints it. Between runs it keeps only KRATER's past transfers. **It has no key and cannot send.** A live mode is separate work and needs the founder's approval.
- **Where it runs (founder, 2026-12-07):** GitHub's free timer, hourly (`.github/workflows/pour-bot.yml`). It runs only from `main` and only once the contract's address is set there. Timers can be late or skipped; nothing is lost, but a sale can be missed and its HYPE then goes out as HYPE. **Free only within limits:** the repository is private, so runs use the plan's free minutes (2,000 a month as far as we know, to be checked). Hourly runs plus waiting in the sales could use most or all of them. If they run out, the bot and its alarm stop together.
- **Opening:** when the minimum is there and sending shares to everyone would cost at most 5% of the round (80,000 gas a holder). After 7 days without a round it accepts up to half. After 12 days it opens anyway, before the 14-day rule, and then skips parts worth less than the gas to send them (anyone can still send those). So with many holders and few fees, rounds come less often. At 0.5 gwei, 1,000 holders need about 0.8 HYPE.
- **The list needs no file anywhere.** The note posted with each list holds the first block and the left-out addresses, so anyone can make the list again from the chain.
- **Watching:** each run makes the posted list again with the bot's own settings, not the note's, also when gas is too dear to send. A difference fails the run, and GitHub sends a mail. The bot then buys nothing for that list and sends nothing to it. After a checked change of the left-out addresses, `--trust <round>:<root>` accepts that one list. Transfers inside the period are always read fresh, and the balances it starts with are compared with the chain. The check is still only as good as the node it asks, so someone else should make the list again too.
- **Selling shares:** through `PourFiller` (below), it makes shares and sells them to the round in one transaction, as soon as the price covers the most they can cost, gas included. It waits inside the run for the right minute. Limits: 5 HYPE a purchase, 10 HYPE of purchases in 24 hours, a highest gas price. So larger rounds need higher limits or other sellers. What the sale pays above cost stays in the bot's wallet. If someone else is faster, nothing happens and it has only paid gas.
- **HYPE:** it starts Montra's payouts and pushes HYPE to a wallet once the push costs at most 5% of it, and at least 0.05 HYPE is due in all. Less than that adds up at Montra, and holders can always claim it themselves. Contracts must claim.
- It can only buy assets with a direct HYPE pool (plain Uniswap v4 or Montra launch). **Pick season baskets accordingly.**

On a fork its planned transactions, sent exactly as planned, ran a whole round: 62 holders got their shares and holders got HYPE without sending anything. A wrong list with a fitting note was noticed.

## PourFiller (`contracts/src/PourFiller.sol`)
One function, `fill`: takes the caller's HYPE, makes basket shares through Montra's zap, sells them to the running round, and gives everything back. The caller ends with at least what they sent plus the gain they asked for, or the whole transaction is undone. It has no owner and is meant to hold nothing: anything left in it goes to the next caller. Anyone can use it, which also makes it easier for others to sell to a round. The zap's address comes from Montra's registry at each call. If Montra changes how its zap is called, fills fail until a new filler is made; `KraterPour` does not depend on it.

## Review (2026-12-07, inside the project)
The security-auditor found 2 high, 3 medium and 6 low problems in the first version. The worst: the operator alone could run rounds worth nothing to push the price up, then sell shares to a real round for many times their value; and one wei sent by anyone after 14 idle days could wipe the holding time fees were owed for. Fixed, each with a test: fees are collected first and rounds need a minimum, idle giving takes the waiting fees along and once per 14 days, a wait for new operators, limits on price corrections and price jumps, proposals expire, a list names its round and start, `wire` names the token, a minimum holding for the list. Not fixable in code and now said above: what the admin alone can do.

**Second look, same day.** One high finding: the fix "fees are collected first" could be avoided. Inside a Uniswap callback Montra's collecting succeeds but brings in nothing, so a contract could still open a tiny round or wipe holding time. Now only plain wallets can call `open` and `giveIdle` (fork test). Also fixed: operator proposals expire, price corrections are checked again when used, lists name their minimum holding, huge supplies are refused, and the list tool works with nodes that limit how much they return. Disclosed above: the cost of sending to small holders, pushing the price down, and slow catching up.

**Third look, same day.** The contract fixes hold, and no high or medium finding is open in the contract. One medium finding in the list tool: a cheap burst of transfers could stop it on nodes that limit events per answer. Fixed, with a test, and checked by the reviewer. This was a review inside the project, not an audit.


**The bot, same day.** Practice mode is fine to run; the plans were not ready to be sent. 1 high and 4 medium findings. Fixed, with tests: quotes could be too old to use, the bot would have bought for and sent to a false list, dear gas hid the list check, and transfers were read in full every run. Also fixed: an old node is refused, contracts no longer take places in HYPE pushes, many small wallets cannot keep rounds from opening, and a new basket is used before a round opens. 

**PourFiller and the bot again, same day.** In `PourFiller` the reviewer found no way to steal, to lose more than gas, or to leave money stuck. In the bot, 3 medium and 6 low findings. Fixed: a tampered store of past transfers could make a wrong list look right, the store was lost after each alert, an unusable basket proposal stopped new rounds, trusting a round now needs its root, old alarms no longer hide new ones, and smaller ones. **These last fixes were not looked at again.** Open: an alarm for when the timer itself stops, and checking the filler's code before using it.

## Not done
- **Before the bot goes live:** something outside GitHub that reports when the bot has not run for a few hours, a check that the filler's code is the expected one, and a second look at the bot.
- Without `--cache`, reading all transfers takes longer every day (about 22 seconds per day since the launch). The bot keeps them between runs; the list tool alone does not. Both ask the chain twice per listed holder.
- The bot's live mode: key handling, sending, retries, and a test with real but small amounts.
- What happens with the 10% for the pool (a declared wallet first, see the season design).
- Other contracts that hold KRATER (lockers, other exchanges' pools) get shares they may not be able to use. Each must be named with `--exclude`.
- Outside audit, lawyer.
