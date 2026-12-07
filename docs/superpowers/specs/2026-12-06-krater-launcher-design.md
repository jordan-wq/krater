# Krater launcher: token, basket, pot and locked pool in one step

Status: built as `contracts/src/KraterLauncher.sol`, with fork tests and an internal review (results below). Not audited, not deployed.
The founder said on 2026-12-06 to build the code and do the UI afterwards.
Builds on `docs/adr/0006-krater-eruption-direction.md`, which has the pot's design, limits and the rules a launcher must follow.

## Why
A person or a community should be able to launch a token with a basket that holds something worth holding, without trusting the
creator or Krater with the money. The pot trusts whoever sets it up, so the launcher has to set it up right every time.

## Decided by the founder
- For individuals as well as communities.
- Baskets hold the new token, HYPE, stock tokens and other approved tokens, "whatever they have available" on Montra.
- Featured baskets that are doing well, "like Elon's and QQQ".
- Fees left after Montra's part: 60% token holders, 20% feed, 20% deepen. Nothing for the creator or Krater in the first version.
- First basket shares are locked in the basket's pool for good.

## Which tokens work today
The pot can only buy a token that has one pool directly against native HYPE. We checked every asset used by the 27 Montra baskets in
our snapshot, on a fork at block 18668106. This is one reading; check again before building the final list.

| Token | Tracks | Price move from a 10 HYPE buy | First list |
|---|---|---|---|
| EQTSLA | Tesla | 0.84% | Yes |
| EQSPCX | SpaceX | 0.31% | Yes |
| wNVDAx | Nvidia | 0.90% | Yes |
| wSPYx | S&P 500 fund | 0.72% | Yes |
| wQQQx | Nasdaq-100 fund (QQQ) | 0.51% | Yes |
| KNTQ | Kinetiq's token | 0.04% | Yes |
| EQANT, EQMU, EQMSFT, EQGOOG, EQNVDA, EQMETA, EQAMZN, EQAAPL | Stocks | No direct HYPE pool found | Not yet |
| MONTRA | Montra's token | Direct HYPE pools are nearly empty; it trades against KNTQ | Not yet |
| Community tokens (LONGCAT, LiquidV and others) | | 1.8% to 47% | No: anyone can make one, and their creators may sell into the pot |

What each token tracks is read from its symbol, not from the issuer's terms. Confirm it, and what a holder really owns, before launch.

**Spike result.** A throwaway fork test made a basket of a new token, WHYPE and all six tokens above (8 assets, the pot's maximum),
seeded its pool and wired a pot. Feed and deepen both worked (about 1.1M and 1.8M gas). The launch used about 3.6M gas, not counting
buying the six tokens or deploying the pot (about 5.1M).

**All six are upgradeable** (beacon proxies). Whoever controls them can change how they behave or stop transfers.

## Goals
- One transaction. If any step fails, nothing happens and the money stays with the sender, apart from gas.
- No owner, and no code that lets Krater or the creator take the locked money. Getting part of it back by trading is a known limit: see the review.
- A launch made here always follows the ADR's launcher rules.

## Failure even if it "works"
- A creator can get a worthless token of their own into the list, or get the locked money back.
- The page makes a thin or risky basket look healthy, or a featured basket look like advice.

## Not in this version
Creator or Krater fees, changing a basket after launch, tokens needing more than one pool, pools outside Uniswap v4, launches not paired
with HYPE, a mainnet deployment.

## Approaches
| Question | Chosen (Claude's call unless stated) | Not chosen |
|---|---|---|
| Which tokens | Approved list (founder) | Any token: a creator could add a worthless token and have the pot buy it |
| Who controls the list | **Fixed when the launcher is deployed.** A longer list means deploying the same code again with a new list | An owner who can edit it: quicker, but one stolen key could add a bad token |
| Who holds the locked pool money | **The launcher itself**, which has no code to remove it | The pot: it would need more code and it is close to the size limit |
| How the pot is deployed | **The caller sends the pot's code and the launcher checks its fingerprint** | Embedding it: too big for one contract |

## The launch, step by step
The person sends HYPE (the seed) and picks a name, symbol, fee tier, tokens and weights.
1. Deploy the pot with the fixed settings below.
2. Launch the Montra token with fees split 6000 to holders and 4000 to the pot. The launch's own first buy gets the new token for the basket.
3. Buy the chosen tokens from the list's fixed pools, and wrap HYPE for the WHYPE part. Every buy has a limit set by the caller.
4. Create the basket. Its first share is the whole purchase, with the new token's holder rewards switched on for the basket.
5. Open the basket's hookless 0.30% pool at the basket's value, or move the price there if someone opened it first. If that would sell over 10% of the
   shares, the launch fails; the sender can try again with `skip`, which makes up to 32 tiny baskets first to get past blocked addresses.
6. Add the basket shares and the other half of the seed as liquidity the launcher cannot remove.
7. Wire the pot. Check Montra's splitter holds exactly 6000/4000 to the holders and this pot.
8. Return only what was sent above the seed and Montra's launch fee. Whatever part of the seed is left over goes to the pot, never to the creator.

Anyone can later call one function that sends the locked position's trading fees to that launch's pot.

## Settings (Claude's proposals)
| Setting | Value | Why |
|---|---|---|
| Smallest seed | 4 HYPE | Half goes in the basket, half beside it in the pool. Stock tokens have 8 decimals and Montra needs at least 1,000,000 units per share, so small baskets cannot hold small parts |
| Weights | New token 20% to 50%; HYPE at least 10%; each other token at least 5%; up to 6 others | HYPE is needed because holder rewards arrive as HYPE |
| Pot size | Half the seed | Feeds are limited to 2% of the basket at once, refilled hourly, so a bigger pot would take days. At 4 HYPE the pot is 2 HYPE and needs roughly 310 HYPE of trading on a 2% launch to fill |
| Fee tiers | 1%, 2%, 3% or 5%; 2% by default | 10% is hard on traders |
| Anti-snipe | Always on, 60 seconds by default | Protects the first buyers. Payouts wait while the extra fee is high |
| Creator's own buy | None inside the launch | They buy afterwards like everyone else, anti-snipe fee included |
| Pool depth | Each listed pool must take a 10 HYPE buy (or the launch's own, if larger) within about 5% of its price. The launcher tries it and undoes it | A pool can dry up after we make the list |
| Prices | Buys stay within about 5% of the cheapest price anyone recorded in the last hour. Needs a reading in 4 of the last 6 full 10-minute periods. Baskets of only the new token and HYPE need none | Stops a launch at a pushed-up price, if someone honest recorded |
| Largest launch | Refused if the basket counts as worth over 115% of what was spent on it. In the reviewer's runs without other tokens, up to 330 HYPE went through with 20% new token, 150 with 30% and 50 with 50% | A big first buy raises the new token's price so far that most shares do not fit in the pool |
| Who can launch | Plain wallets only, as for the pot | Keeps borrowed money out |

The launcher will be the "creator" in Montra's records. It has no code that uses that role. Our event records who sent the launch.

## Review of the launcher (internal, not an audit)
| Problem | State |
|---|---|
| **High: a sender with 60 to 140 HYPE of working capital could get back about 40% of a large seed.** They push a listed token's price up, launch so that it buys from them, push it back, then mint cheap shares and sell them into the pool | **Closed only if someone honest records.** One honest reading of the real price in the last hour makes the launch fail. A recorder whose times can be predicted was beaten too. With no independent recorder the sender can make every reading themselves, with the price false for seconds at a time. At a 4 HYPE seed it barely pays. The contract cannot solve this alone |
| Medium: a listed token that turned hostile could fake the opening price and drain most of the locked HYPE | Closed: every token is valued before any listed token's code runs |
| Medium: someone could block launches cheaply by opening the next baskets' pools with HYPE in them | Harder, not closed: `skip` gets past up to 32. Blocking all of them ties up about 113 HYPE (7 for the smallest launches), which the attacker can take back. `skip` 32 used 19.5M gas; Elysium's limit per transaction was not checked |
| Medium: large launches locked only part of the shares | Closed: too-large launches are refused |
| Medium: one false cheap reading holds up launches with that token for about an hour | Accepted: the other choice weakens the first row. One false reading blocked EQTSLA for 70 minutes for about 0.1 HYPE, and wNVDAx for about 0.5. A real rise of over 5% does the same |
| Low: at 4 HYPE a 5% part of EQTSLA is close to Montra's smallest amount | Fails cleanly. The launch form should warn |

**Before any deployment:** at least two independent recorders, run by different people, at random times in every 10 minutes, calling `record()` on the launcher as well as on
each pot. The page must show what the basket and its pool are really worth now, never just the seed the sender paid.

## Frozen tokens
The pot had to change first, because all listed stock tokens are upgradeable and one frozen token would have locked its money. What it does now and what is
left to know: "Frozen tokens" in ADR 0006.

## Featured baskets (for the web page, stage 4)
Claude's reading of the request; the founder can correct it.
- **Featured:** existing Montra baskets such as ELON and MEGACAP (which holds QQQ), next to Krater launches. Chosen by a published rule from
  chain data, such as pool depth, trading volume and age. Never paid for. Shown with past change in value, pool depth and warnings, and the words
  "not advice; past results do not predict future ones". Montra's baskets are labelled as Montra's, without a krater.
- **Starter packs** in the launch form fill in the tokens: "Tesla + SpaceX" and "Nvidia + S&P 500 + Nasdaq-100". Named after what they hold,
  not after a person.

## Risks to tell people about
Everything in the ADR's limits, plus:
- The seed is meant to be gone for good. No code gives it back, but a creator may recover part by trading if nobody honest records prices.
- At the start every free share is in the pool, so early feeds mostly make the locked pool worth more. Traders who buy cheap shares from the pool and
  redeem them can take part of it. Holders gain as people buy shares from the pool.
- A stock token is not the stock. Who may hold or trade one depends on the issuer and the person's country.
- Stock markets close; these pools do not. Prices can jump, and payouts then wait.
- Issuers, bridges and whoever controls the token contracts can fail or change things.

## Must be shown by tests
- End-to-end launches on the fork for the smallest seed, a normal one and all 8 assets, then a full payout from each.
- Refused: tokens off the list, duplicate tokens, bad weights, wrong pot code, dried-up pools, prices beyond the caller's limits, non-HYPE configs, reentry.
- A pool opened first, both empty and holding someone's HYPE. The second was not tried in the spike: if the price cannot be corrected, the launch must fail cleanly.
- No call by anyone removes the locked liquidity or redirects fees, and the launcher keeps no HYPE or tokens from a launch.
- A frozen token, before and after the pot change.
- Then a `security-auditor` review of the launcher together with the pot.

## Questions for others
- **Lawyer:** may we offer launches with stock tokens, and to whom? Do some countries need blocking? Is featuring a basket advice?
- **Montra:** does the launcher need registering? Does builder pay apply? Who controls the stock tokens and can they be frozen?

## Order
1. Pot change, tests and review: done. 2. Launcher with tests: done. 3. Review: done inside the project. 4. Web page: next, after the founder's go-ahead.
