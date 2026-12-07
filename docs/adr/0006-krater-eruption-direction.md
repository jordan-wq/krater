# ADR 0006: Krater Eruption direction

Status: direction chosen by the founder in chat, 2026-12-06. Technical choices left to Claude.
Design: `docs/superpowers/specs/2026-12-06-krater-eruption-design.md`.
**Nothing here is deployed or audited.** Mainnet actions need founder approval in chat, each time.

## Decision
Build a launch kit where a person or a community launches a Montra token and a basket holding it. Part of the token's trading fees
fills a pot (the krater). A full pot pays out over about 23 hours or more: part buys basket tokens and sends them into
the basket ("feed"), part becomes liquidity in the basket's own pool that no one can remove ("deepen").

This moves Forge ahead of finishing Markets. The arbitrage bot was dropped.

## Keep or remove
| Piece | Decision |
|---|---|
| `keeper/src` registry, reader, pricing, value, snapshot | Keep, for the launch feed page. The second round of fixes still needs re-review |
| `contracts/test/fork/ForkBase.sol`, `ForkTrader.sol` | Keep, used by the new fork tests |
| `contracts/src/KraterArbExecutor.sol` and its tests | First shelved, then removed at the founder's request the same day. Its v4 and balance-check patterns live on in the pot. Last in git at commit `563b19f` |
| `keeper/src/arb`, its tests and the `simulate` command | Removed with it. It was unfinished and unreviewed. Last in git at commit `563b19f` |
| `deployments/*.json` | Keep, re-check before use |

## What the fork tests showed
`contracts/test/fork/KraterFeasibility.fork.t.sol`, anvil fork of 99901 at block 18668106:
`ELYSIUM_FORK=true forge test --isolate --match-contract KraterFeasibility` gives 14 passed, 0 failed.
This is how the live contracts behaved at that block. It is not a promise they stay that way.

| # | Assumption | Result |
|---|---|---|
| 1 | A contract can be the creator-fee recipient and claim | Holds. 11 HYPE of buys on a 2% launch gave the pot 0.176 HYPE |
| 2 | Fees can be split between holders and the pot in one launch | Holds. A 30/70 split paid 0.0528 and 0.1232 HYPE |
| 3 | Tokens sent straight to a basket raise what each share holds | Holds, in the preview and in a real redemption |
| 4 | A basket can hold a brand-new token | Holds, also in the same transaction as the launch, with its holder rewards collected by the basket |
| 5 | A contract can add liquidity to a hookless pool that no one else can remove | Holds. Another contract trying to remove it fails |

**Who can redirect the fees.** Only the current recipient. The creator, a stranger, Montra's hook owner, the factory
owner and the factory all failed at `updateRecipient`, `claim` and `lowerTotalFee`, and at `rotate` and `collect` on the
splitter. The recipient itself succeeds, so the pot must contain no code that makes those calls.
The hook, splitter and token have no EIP-1967 implementation slot set. The factory does: Montra can upgrade it, and can
stop new launches. We only tested the methods in Montra's published ABI; we have not reviewed its source.

**How fees arrive.** Native HYPE, never WHYPE, on HYPE-paired launches.

**Holder rewards need two open calls.** `splitter.distribute()` books the holders' part (the slot is stored as the token's
own address, not `address(1)`), then `token.distribute()` starts the one-hour stream.

**Launch configs.** Of 646 configs, only ids 0 to 39 are HYPE-paired, and all 40 are enabled: five fee tiers (1, 2, 3, 5, 10%) times eight
anti-snipe windows (none, 5, 10, 30, 60, 300, 900, 1800 s, starting at 99%). The launch fee was 0.

## Two facts that shaped the design
1. **An unguarded feed can be stolen.** Someone who mints shares just before a feed and redeems just after took more than
   98% of it in a test, at no cost if they already hold the tokens. Feeds must wait when the share count has just jumped.
2. **The launch fee is not in the pool price.** During an anti-snipe window a buyer pays up to 99% while the pool price
   barely moves. The pot must check what it pays, not only the pool price.

## Pot design choices
Plan: `docs/superpowers/plans/2026-12-06-krater-pot.md`.
- **No owner, upgrade, pause, withdraw, or liquidity removal.** The deployer (later, the launcher) makes one `wire` call that
  sets the basket and one HYPE pool per asset. After that nothing is configurable.
- **Two separate sides.** Feed and deepen each have their own reserve and limit. An ignition sets aside everything in the pot,
  at most once per 24 hours; unspent reserves carry over.
- **Steady limit.** Each side can have at most one slice (1/24 of its reserve at the last ignition) in use, and that room comes back
  evenly over an hour. After a quiet hour a full slice can go at once while the next builds up, so close to two slices can fit in
  one hour, but not back to back.
- **Plain wallets only** for `record` and `erupt`. Contracts, and wallets with EIP-7702 code, are refused, so money borrowed for
  one transaction cannot fake a reading. Keepers must use ordinary wallets; smart-contract wallets cannot make these calls.
- **Wide range, not full range.** The pot's liquidity covers prices about ten billion times above and below the first deepen's
  price. That range is set once. Outside it the liquidity stops working until the price returns.
- **Callers choose a size, never a route.** The caller names a number of shares; the pot buys exactly the tokens those
  shares need from the fixed pools, within the hourly limit. A slice can be done in parts when pools are thin.
- **Price limit.** Anyone can record readings. Time is cut into 10-minute buckets, and each keeps the cheapest and dearest
  token price and the smallest share count anyone recorded. The reference is the median over the last six full buckets, at
  least four of which need a reading. If the newest full bucket with a reading, or the current one, shows a cheaper token than the
  median, that price is used, so a fall counts from the next reading. A buy must leave the token at most 5% dearer than the
  cheapest-price reference, so one honest reading per bucket beats any number of inflated ones. A deepen also waits if a token is over about 10%
  cheaper than the dearest-price reference, which would make it price the pool wrongly.
- **Fee limit.** The pot pays at most 12% above the pool price.
- **Feed guards.** No feed while the share count is more than 10% above the reference, and at most 2% of the share count
  fed at once, with that room coming back evenly over an hour. The cap keeps each rise small, so buying shares from the pool just before a feed gains little. A small
  basket is therefore fed more slowly than 24 hours.
- **Pool guard.** Deepen only when the basket pool's price is within 12% of what the shares' tokens are worth.
- **Only single-pool routes to native HYPE**, and at most 8 assets. Other assets are refused at wiring.
- **Tip:** 0.5% of what was spent, at most 0.005 HYPE per call.

## Limits to tell people about
- **A feed pays whoever holds shares at the time.** If the creator holds most shares, the creator gets most of every feed
  and can redeem it. "Nobody can withdraw the pot" stays true, but it can mislead. The founder decided on 2026-12-06 that the
  first shares are locked in the pool. A creator can still buy shares later, so the page must show what they hold.
- Someone can also hold a large number of shares for about 30 minutes, or less when readings are missing, to collect feeds.
- **Deepening needs traders.** Feeds raise what a share is worth, but the pool price follows only when someone trades it.
  On the fork, with no one trading, deepen had stopped after 20 feeds and started again after one trade. That trade earns its
  maker a little, partly from the pot's own liquidity.
- **A bad basket ruins a pot.** If a creator can put their own worthless token in the basket, the pot will buy it from them.
  The pot cannot judge tokens. The launcher must limit which assets are allowed, and the page must list only pots made by it.
- **Readings depend on someone recording honestly.** With no honest readings, someone willing to pay trading fees every ten
  minutes can shift the price reference, and someone with enough money to mint many shares for a moment can shift the share
  reference for gas only. At least two independent recorders must run from the first ignition (step E5).
- **Payouts can be delayed.** The money stays in the pot, but:
  - Someone who really owns a little over 9% of the shares can hold up feeds for as long as they like, for little more than gas,
    by redeeming around readings. In the fork test 10% of the basket was worth 1.11 HYPE. Small baskets are easy to stall.
  - One false low price makes payouts wait for up to two buckets, or longer if no one records after it. In the fork test it cost
    about 0.076 HYPE in trading fees. A thin, low-fee pool would be cheaper. By the reviewer's model, keeping payouts stalled all
    day costs about 5.5 HYPE a day with readings in every bucket, and 3.7 with readings in four of six. A real dip that recovers
    has the same effect for free. Recorders should cover every bucket and read again just before `erupt`.
- **A last-second buyer can still take part of a feed:** up to about 9% of it, the size of the share limit.
- **Plain wallets must keep having no code.** If the chain ever changes that, `record` and `erupt` stop for good.
- **A frozen or broken token delays payouts for weeks.** Feeds can leave it out after 14 days. Deepen cannot: after 30 days without a
  payout anyone may move its reserve to the feed side, and that money then never becomes permanent liquidity. If no basket token
  can be bought at all, the money is stuck for good and no one can rescue it. That is the cost of no one having control.
- **The same waits run when nobody calls the pot.** After 14 quiet days a caller may buy only some of the tokens, and after 30 the deepen
  reserve may move. The tip (0.5%, so about 0.0002 HYPE on a small pot) does not cover gas (about 0.0007 to 0.0025 HYPE by the reviewer's
  estimate), so small pots depend on keepers someone pays for.
- Trust remains in WHYPE (an upgradeable proxy), Montra's contracts and Uniswap's PoolManager.
- Buying the launched token with its own fees is a buyback: for the founder's lawyer.
- Montra builder pay may be void if the pot counts as ours (`docs/OPEN_QUESTIONS.md`, Montra 1).

## Internal review, 2026-12-06
Two internal `security-auditor` reviews, the second after the fixes, found no way to withdraw HYPE, remove the pot's liquidity or
redirect its fees, given a pot wired with genuine contracts. The second found no new critical or high problem, but called three
fixes partial. The table gives its view. **This is not an outside audit. Do not deploy.**

| ID | Problem | State |
|---|---|---|
| H-1 | Anyone could block deepen for good for about 0.000002 HYPE, by filling Uniswap's liquidity cap at the extreme tick | Closed for normal share sizes: wide range around the first price. Filling either of the pot's ticks cost about 51 million HYPE for the test basket. With dust-sized shares it cost 343 HYPE, so the launcher must set a minimum share value |
| H-2 | Anyone could hold up feeds for gas only: borrow shares, redeem, `record()`, mint back | **Partly closed:** plain wallets only, and the share limit went from 5% to 10%. Borrowing in one transaction is refused. Real owners of a little over 9% can still delay feeds |
| M-1 | With no honest readings, the same trick raised the share reference, and a last-second mint took 80% of a feed | **Partly closed:** it now takes real money (four times the basket's value for 80%) and no honest recorder. Needs at least two recorders |
| M-2 | With honest readings, holding a large position for about 30 minutes is enough to take most of a feed | **Not fixed.** A 20% feed share lowers the amount, not the fraction taken. Must be disclosed |
| M-3 | `wire` trusts its deployer | `KraterLauncher` now does the wiring, by the rules below. Pots from anywhere else stay untrusted |
| L-1 | Overpaying after a price fall | Partly closed at the second review, which found a gap of up to 20 minutes. Changed again and re-checked: closed from the next reading after a fall. Until someone records, the old price is still accepted |
| L-2 | `available()` failed after some ignitions | Closed |
| L-3 | An empty pool's price is free to move, which blocks deepen | **Open, and harder to recover from** now that a contract cannot correct the price and erupt in one transaction. `KraterLauncher` seeds the pool with locked money |
| L-4 | Two slices back to back at an hour boundary | Closed: steady limit |
| L-5 | Payout rate capped at one threshold a day; some settings could never pay out | Closed: ignition takes everything, and the constructor refuses those settings. A backlog makes slices bigger |

## Frozen tokens (added after the reviews above)
The stock tokens in launch baskets are upgradeable, so one frozen token must not lock a pot. `erupt` takes a `skip` mask, `redirect` moves a
stuck deepen reserve, and `_feed` works out its own amounts because Montra's `previewMint` fails when any one token is broken. The
first version had two medium and two low findings. All are fixed, and the reviewer's second look found nothing medium or higher.

What is left, all rated low:
- A caller who may leave a token out can keep doing so, also with the next ignition's money, until one full feed goes through.
- If the deepen reserve is larger than the feed reserve and nothing was skipped yet, `redirect` restarts the 14-day wait.
- Someone can restart the waits by giving the pot more than a side already holds. In the reviewer's test, four restarts cost 720 HYPE.
- New money up to the amount already waiting shares its wait, so it can move early too.

Rules for keepers: at least two, run by different people. Try `skip = 0` with a small size first. If a token is really stuck, make a
skip-feed before `redirect`. Raise an alarm when either side has had no payout for three days.

Not checked: how the real stock tokens would freeze, and a token that works only now and then.

## Rules the launcher must follow
`contracts/src/KraterLauncher.sol` follows these. Its own limits are in `docs/superpowers/specs/2026-12-06-krater-launcher-design.md`.
- Contract addresses only from the sources in `CLAUDE.md`; Montra's own splitter, with its `shares()` checked.
- Launch, basket, pot and `wire` in one transaction.
- Only allowed assets, each with a minimum pool depth.
- Seed the basket's pool at launch with a meaningful, locked amount. No launch without it. It must also cope with a pool someone
  else opened first, at any price.
- A minimum share value (the reviewer suggests at least 0.0001 HYPE) and a minimum basket size.
- Limit or disclose how many shares the creator holds, and disclose M-2.

## Who the fees reach
**Founder decision, 2026-12-06: 60% to token holders, 20% feed, 20% deepen.** These are launch settings: `feeShares` 6000
(holders) and 4000 (pot), `feedBps` 5000. Nothing is set aside for the creator or for Krater in the first version
(founder, same day).

On 100 HYPE of buys on a 2% launch, Montra keeps 0.4 HYPE and 1.6 HYPE is ours to split (measured on the fork). At 60/20/20 that
works out to 0.96 to holders, 0.32 to feed and 0.32 to deepen. The feasibility tests still use a 30/70 test value; the pot's
fork tests use 60/40.

Montra's holder rewards are streamed by time held. On the fork a last-second holder earned nothing and one who arrived halfway
earned half. A basket that holds the token collects them too. Feeds have no such protection (M-2).
