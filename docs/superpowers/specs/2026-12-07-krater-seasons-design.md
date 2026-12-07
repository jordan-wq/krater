# KRATER and the season baskets (draft)

**Status: draft, written 2026-12-07 for the founder and the lawyer.** The steps of version 1 worked on a fork with a stand-in token ("Results of the first test"). Nothing is built for the site, deployed or announced. KRATER does not exist.
Do not use this text on the site or in posts.

**In one line:** hold KRATER, earn shares in a basket that changes with the seasons, and choose each season to keep, cash out or convert.

**Order (founder, 2026-12-07): KRATER and its first season basket come first. Launches for everyone come later.** "Holders" below always says of which token.

## Half in HYPE, half in shares, with receipts (founder, 2026-12-07)
**The idea:** swap KRATER for receipts, one for one. Receipt holders get half of their fees as HYPE and half as season basket shares, without doing anything more. This is the edge.

1. A holder puts in KRATER and gets the same number of receipt tokens. Giving receipts back returns the KRATER, at any time.
2. Montra pays HYPE for the KRATER inside, as it does for any holder that claims.
3. The contract keeps half as HYPE for receipt holders, and buys season shares with the other half, in small parts with price limits.
4. Both halves are counted on chain, by how many receipts and for how long. Anyone can trigger sending them to a holder's wallet, so a bot can do it. No list, and no one on the team decides who gets what.

Plain KRATER keeps earning all of its part in HYPE, with a button to turn it into shares. The site can offer "buy and get the receipt" as one action.

**KRATER's fee split** stays 70% holders (Montra's rewards), 10% basket pool, 20% team. That uses 3 of Montra's 4 slots, and the 70% never passes through a team wallet. Receipts can be added after KRATER launches, because the contract is a holder like any other.

**Rules:** no owner, pause or withdrawal by the team. Getting KRATER back never depends on a bot, a price, the basket or Montra's rewards. New rewards are spread over time, so a last-second deposit earns almost nothing. If shares cannot be made, that half is paid in HYPE. A transfer of receipts settles both sides first.

**Open design points**
- Who may point it at the next season's basket. It may only affect future fees, after a public waiting period, and only to a real Montra composite. This is the one power someone needs.
- What happens to earned shares of an old season (suggested: they stay the holder's).
- Receipts held by pools or other contracts that cannot collect.
- How to buy shares on chain without being pushed to a bad price. `KraterPot` has readings and limits to learn from.

**Risks to tell people:** the contract holds people's KRATER, so a bug could lose it. Receipts traded elsewhere can have a different price from KRATER. People who buy plain KRATER do not get the shares half until they swap.

**Rejected:** a weekly list of holders made by the team. It needs no deposit, but people must trust the list, it takes the last fee slot, and it must be ready on launch day. A contract cannot make that list alone, because anyone can push a holder's HYPE and set Montra's running count to zero (fork test).

## What the first launch needs
1. **Fork test** of claim and convert: done, see "Results of the first test".
2. **Lawyer's answer** on the questions below, before any announcement.
3. **The season 1 basket:** chosen by published rules, created on Montra. It needs no pool of its own at first: claiming makes new shares from the tokens, and cashing out redeems them and sells the tokens in their own pools. The tokens' pools must be deep enough. A pool for the shares is optional: one quick trade and a visible market price, paid for over time from part of KRATER's fees (see the fee splits).
4. **KRATER launched on Montra**, with its fee split set at launch. The team's first buy is declared.
5. **The site:** wallet connection, KRATER page, season basket page, claim and convert buttons, risks. The current pages are about launching tokens and need to say that this comes later.
6. **Checks:** review of everything that builds a transaction, and the founder's approval for each mainnet action.

Not needed for this step: the pot, the launcher, the recorder jobs and the receipt contract, which comes after its outside audit.
To decide: KRATER must be in its own basket for shares to grow from its rewards, so the basket can only be made once KRATER exists.

## How it works
1. KRATER launches on Montra. Each trade pays a fee. After Montra's part, some of it goes to KRATER holders in HYPE, by how much and how long they hold (Montra's own holder rewards).
2. Krater makes a basket on Montra: the **season basket**.
3. A holder presses "Claim as basket shares". Their HYPE buys the basket's tokens and becomes new shares in their own wallet. They can also take plain HYPE.
4. When a season ends, a new basket is made. Shares of the old one stay valid, and the holder chooses:
   - **Keep:** still backed by the same tokens.
   - **Cash out:** sell, or redeem for the tokens inside.
   - **Convert:** cash out and buy the new basket, in one flow.

**How shares can grow:** the basket can hold some KRATER, with its holder rewards switched on. Those rewards then go into the basket, so every share holds a little more. A basket collecting a launched token's rewards worked on a fork (ADR 0006). It needs WHYPE in the basket.

**How people get paid:** only when they sell or redeem. Shares can be worth less than when they were earned.

## Versions
| | Version 1: KRATER only | Version 2: launches open |
|---|---|---|
| Holders get shares by | A claim button. With receipts: half sent by itself | The same |
| Paid from | KRATER's own trades | Also 10% of the fees of tokens launched on Krater |
| New contracts | None to launch. The receipt contract when it is audited | A small forwarder that passes the 10% to KRATER, and the new split in the launcher |
| A contract holds people's KRATER | Only for those who choose receipts | The same |

**The 10% from other launches** reaches all KRATER holders, receipts included: HYPE sent to a Montra token is paid to its holders (fork test).

Launches keep the split they were made with. Launches made before version 2 never pay the 10%.

## Seasons
- About every 3 months. Each change costs fees and slippage, so not more often.
- **Rules make a short list:** a pool deep enough for the buys, 30 days of real trading, no frozen token, an approved source for its address. Limits to be set from data.
- **Who chooses:** season 1 by the published rules. Later, KRATER holders vote from the short list.
- Stocks and tokens go in directly, not other baskets.
- The change is announced ahead, and buys are spread out, because people will buy first.
- EQAMZN, EQAAPL, EQGOOG, EQMETA and EQMSFT cannot be used yet: no usable HYPE pool on 2026-12-07.

## Proposed fee splits (after Montra's part, second draft, none tested)
Aim: everyone who helps a launch gets a part, from the fees traders pay. Nobody is sure to gain: no trading means nothing to split.

**Token launched on Krater (later, when launches open)**
| Part | Now in the code | Launches before the KRATER slice | With the KRATER slice | What it is for |
|---|---|---|---|---|
| Its holders | 60% | 50% | 50% | A reason to hold |
| Feed its basket | 20% | 30% | 20% | Every basket share holds more |
| Deepen its basket's pool | 20% | 5% | 5% | Easier to buy and sell |
| Its creator | 0% | 15% | 15% | A reason to launch here and stay |
| KRATER holders, as season shares | 0% | 0% | 10% | Ties every launch to KRATER |

Example: 1,000 HYPE of buys on a 2% launch pays 20 HYPE in fees. Montra keeps 4. Of the other 16, with the KRATER slice: that token's holders 8.0, feed 3.2, deepen 0.8, creator 2.4, KRATER holders 1.6.

- It fits Montra's limit of 4 fee recipients: holders, pot, creator, KRATER. There is no room for a fifth, such as a team slot. Feed and deepen share the pot's slot.
- Krater's own pay from launches would be Montra's builder pay (25% of its 0.4%, 90 days, with limits), which does not come out of anyone's part here. Not certain with a KRATER slot (Montra question 1).
- The creator's part must be shown on the launch page. A creator launching on Montra directly can keep the whole creator fee, so 15% has to be worth it for the basket and the holders it brings.

**KRATER itself, at the first launch.** The founder wants part of it to add liquidity to the season basket's pool (2026-12-07). The numbers are a suggestion:
| Part | Share | Of the 16 HYPE left from 1,000 HYPE of buys at a 2% fee |
|---|---|---|
| KRATER holders | 70% | 11.2 |
| Season basket's pool | 10% | 1.6 |
| Team, for development (`docs/TOKEN_PLAN.md`) | 20% | 3.2 |

- **Slow start.** The ELON basket's pool takes about 11 HYPE to move 2%. Spread over all prices, that depth needs roughly 1,000 HYPE and the same value in shares. The pool helps over time, but claiming and cashing out must work without it.
- **First version:** the 10% goes to a declared team wallet with several signers, used only for this pool, with every deposit public. People must trust the team: nothing on chain forces it, and the wallet could take the liquidity out again.
- **Later:** a contract that adds the liquidity and cannot take it out for anyone. `KraterPot` does this for one basket, so it would need a way to follow the seasons, then tests and an audit. Montra's splitter lets a recipient pass its own slot on, so the wallet should be able to hand over to the contract (worked on the fork).
- **At a new season:** to decide whether the old pool's liquidity stays, for people cashing out, or moves to the new pool after a waiting period.

The 10% for KRATER holders replaces the buyback and burn in `docs/TOKEN_PLAN.md`: the same money cannot do both.

KRATER would have no krater pot: a pot is tied to one basket for good, so it cannot follow the seasons.

## Does the KRATER split add up? (2026-12-07, internal, a model and not a forecast)
At a 2% fee and 70% holders, 10% pool, 20% team. Dollars at $58.30 per HYPE. Volume counts buys and sells, taking the split measured on buys for both.

| Trading per day | Holders together, per day | Pool after 90 days | Team per month |
|---|---|---|---|
| $1,000 | $11 | $144 | $96 |
| $10,000 | $112 | $1,440 | $960 |
| $50,000 | $560 | $7,200 | $4,800 |
| $200,000 | $2,240 | $28,800 | $19,200 |

- **Nothing is printed.** Payments are only ever fees already paid, so the split cannot owe more than it has. Fake trading does not pay: someone holding every token gets back at most 56% of the fees they pay (70% of the 80% left after Montra).
- **What a holder gets** depends on turnover, which is trading per day divided by the token's total value: about 1.12% x turnover per day, if every token earned. Tokens in pools earn nothing, so people holding in wallets would get somewhat more.
- **Buying and selling costs 4% in fees.** At a turnover of 0.31 a day it takes about 12 days of unchanged trading and price for rewards to cover that; at 0.14, about 25 days.
- **Those turnovers** are the middle and the lower quarter of 100 Montra tokens: in the top 500 by 24-hour volume, at least 3 days old and worth over $5,000. One day's figures from Montra's API, which may include fake trading. These are the survivors, so the picture is too kind.
- **Most tokens fade.** Montra counted about 204,000 launches. Of those at least 3 days old and worth over $5,000, only 84 traded $1,000 or more that day, 52 traded $10,000 and 19 traded $50,000.
- **Small holders:** $100 of KRATER at a turnover of 0.31 earns about $2.40 a week. Claiming as shares costs about $0.02 in transaction fees and about 0.6% in pool fees (measured on a fork, see below).
- **The pool stays small** unless trading is large. An ELON-sized pool is roughly $117,000.

## What can go wrong
- Little trading means little or nothing to share out.
- Tokens picked because they are popular may already be expensive, and can fall.
- Thin pools: buying, cashing out and converting can lose a noticeable part.
- Stock tokens are not the stocks. Their issuers can freeze or change them.
- An old season's pool can dry up. Redeeming for the tokens still works, but those then have to be sold one by one.
- Small claims may cost more in transaction fees than they are worth.
- Whoever picks the tokens could favour their own. Team holdings must be declared before each season.

## Questions for the lawyer
1. Does paying KRATER holders from fees, in HYPE or basket shares, make KRATER a security or similar, and where?
2. Does it matter whether the money comes from KRATER's own trades or from other launches?
3. Does choosing and changing the baskets make Krater a fund manager? Does a vote or a fixed rule change that?
4. Is swapping KRATER for a receipt that is paid HYPE and shares treated differently from the claim button? Is the receipt itself a security?
5. Baskets with stock tokens: who may not be offered them, and must the site block them?
6. What may we say in public, and when?
7. Does sending basket shares to holders automatically differ from a button they press? Who may not be sent shares of baskets with stock tokens?

## Questions for Montra
1. May a 10% fee slot pay KRATER holders without ending our builder pay? (Also `docs/OPEN_QUESTIONS.md`, Montra 1.)
2. HYPE sent straight to a launch token is paid to its holders (seen on a fork). Is that meant to stay that way for every token?
3. Are managed or changing composites planned? (Montra 12.)

## Results of the first test (2026-12-07, local fork at block 19,630,749, no real money)
`contracts/test/fork/KraterSeasons.fork.t.sol`, 13 tests, all pass. A stand-in token with a 2% fee split 70/10/20, and baskets of 20% stand-in, 20% HYPE, 30% EQTSLA and 30% EQSPCX (season 2: KNTQ in place of EQSPCX). Only Montra's own contracts were used, from ordinary wallets. The baskets had no pool of their own.

- **Works:** hold, earn, claim the HYPE, turn it into shares, cash out, convert to a second basket, and redeem for the tokens without any pool or zap.
- **Cost:** going in and straight out lost 1.15% for 0.01, 0.1 and 1 HYPE, 1.16% for 10 and 1.22% for 50, so about 0.6% each way. Nearly all of it is pool fees, and about two thirds of that is the stand-in's own 2% on its 20% of the basket (0.4% of 0.58%). Less of it in the basket makes claiming cheaper, but shares then grow less from its rewards. Converting costs about the same 1.15%, because everything is sold and bought again.
- **Transaction fees:** about 720,000 gas to claim and buy shares, and 550,000 to 590,000 to cash out, plus an approval. At the 0.5 gwei seen that day that is about $0.02 each.
- **Wallet steps:** claiming as shares takes 2 transactions, cashing out 2 the first time (approval, then sell), converting 3.
- **Sells pay the same fee as buys**, as the model above assumes.
- **Shares grow:** with the stand-in's rewards switched on, the HYPE in one share rose after trading. How much depends on trading and on how much of the token the basket holds.
- **Money from other launches:** HYPE sent straight to the stand-in went to its holders in full. A second launch paid 10% of its fees this way through a small test contract. A launch could not name another token as a recipient itself.
- **The pool wallet's slot** could be handed to another address, by that wallet only.

Not tested: several real wallets over days, tokens with thinner pools, a price moving during a claim (the site must set limits), a frozen token, and the anti-snipe window. The test forwarder is not for use.

## For the founder to decide
1. Only KRATER holders earn season shares. (Assumed; a launched token's holders keep their own rewards.)
2. When launches open: 15% for creators? This changes "no fees for the creator or for Krater in the first version".
3. KRATER's own fees: 70% holders, 10% basket pool and 20% team?
4. What happens to the old season's liquidity, and whether the team makes a first buy of KRATER.
