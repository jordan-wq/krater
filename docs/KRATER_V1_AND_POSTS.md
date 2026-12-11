# Krater v1, in plain words, with draft posts

Written 2026-12-11. For the founder. **Nothing here has been posted or published.** Check it again before posting: this project changes fast.

**Where things stand today:** none of Krater's contracts are deployed, the KRATER token does not exist, and the website is not public.

## What Krater is
Krater is built on Elysium (a blockchain) and on Montra (a platform there for launching tokens and making baskets). A **basket** is one token that holds several other tokens. Montra makes baskets. Krater builds on top of them and is independent of Montra.

## What v1 looks like
v1 is one token, KRATER, and a basket that changes from time to time.

1. People trade KRATER on Montra and pay a trading fee.
2. Montra keeps its part. The rest is split:

| Part | What it does |
|---|---|
| 80% | Buys shares of the current "season" basket, which are sent to KRATER holders |
| 10% | Buys KRATER and burns it (destroys it) |
| 9% | Goes to the team |
| 1% | Pays the gas for sending shares |

3. The basket is bought every 25 minutes when there is enough money (at least 0.1 HYPE). Shares are sent about once a day.
4. A holder only has to hold. **The minimum is 100,000 KRATER on average.** Wallets under it get nothing.
5. The plan is to change the basket about every two weeks (the contract does not force this). After the first basket, each new one is public for 7 days before it is used. Old shares stay with the holder.

**What can go wrong**
- You can lose money. KRATER and basket shares can both fall, even to nothing.
- Little trading means few or no shares.
- The contracts are not audited and there will be no outside audit or lawyer review. They cannot be changed after they go live, so a bug can lose money for good.
- Some trust is needed. The team picks each basket and its first price, and a bot posts the list of holders. A wrong or dishonest choice or list can cost holders their share. The list can be checked for 12 hours and cancelled by the admin.
- Named team wallets are to be left out of the holder list (the list tool does this, not the contract). The team does get the 9% fee.
- Some tokens in baskets trade in very small pools or can be changed by others.

**Later, not part of this first step:** open launches, where anyone can launch their own token with its own basket. Part of the trading fees would fill a pot that slowly feeds that basket.

## Built today
Built and tested by the project itself. None of it is live on the chain.

- **KRATER's contracts:** buying shares and sending them, buy and burn, gas payback, and a helper for selling shares to the contract.
- **Contracts for open launches:** the pot and the one-step launcher.
- **The bot,** in practice mode only. It reads and plans. It cannot send anything.
- **The website,** visible only to the team: live figures for five Montra baskets (what is inside, price, chart, activity, warnings). No wallet connection yet.
- **A basket check:** a command that compares two price sources and shows how much each pool can take before a basket is chosen. Newest piece, not reviewed.

## In development
- **Depth tool:** measure how much of each token can be sold, and suggest basket mixes from that. Only part is built. Not reviewed as a whole.
- **Our own record of chain events,** so pages load without waiting for the chain. Built, switched off.

## Only planned
- Launching KRATER: Montra's answers, the first season basket, the team's multi-signature wallet, a server for the bot, a live mode for the bot, deployment.
- Wallet connection, and cash out or convert buttons on the site.
- A helper that gets holders out of a basket without leaving rewards behind (proposed, not approved).
- A "how much can be sold" panel on basket pages (proposed, not approved).
- Open launches and their form.

---

## Draft posts

Edit freely, but keep the status and risk lines. Do not add a link, an address, a date or anything about price. Each post is written to fit in 280 characters, so check again after edits.

### Post 1: what Krater is
```
Krater is a project on Elysium, built on Montra's baskets (one token holding several).

First step: the KRATER token plus a basket that changes by season.

Not launched. Nothing deployed. Not audited. You can lose money. Not financial advice.
```

### Post 2: what we're building now
```
What we're working on at Krater:
- a check of prices and pool size before a basket is picked
- a tool that measures how much of each token can be sold

Unfinished or unreviewed. Nothing is live. You can lose money. Not financial advice.
```

### Post 3: thread
**1/7**
```
Krater, in plain words. A thread.

Status first: KRATER is not launched, nothing of ours is deployed, and there is nothing to buy. The code is not audited. You can lose money. This is not financial advice.
```
**2/7**
```
The plan for v1: one token, KRATER. After Montra's part, trading fees split:

80% buys season basket shares for holders
10% buys KRATER and burns it
9% to the team
1% pays gas for sending shares
```
**3/7**
```
Holders would only need to hold. At least 100,000 KRATER on average. Under that, you get no shares.

The basket is bought through the day, shares are sent about once a day, and the basket changes about every two weeks.
```
**4/7**
```
What you would have to trust: the team picks each basket and its first price, and our bot posts the list of holders. The list can be checked for 12 hours before shares are sent.

The contracts cannot be changed once live.
```
**5/7**
```
What can go wrong: tokens and baskets can lose value. Little trading means few or no shares. Some pools are very small. A bug could lose money for good.

There will be no outside audit and no lawyer review.
```
**6/7**
```
Built so far, tested only by us: the contracts, a bot that only practises, and a website only our team can see.

Open launches, where anyone launches a token with a basket, come after KRATER. No date.
```
**7/7**
```
No presale. No airdrop promises. No promises about price or returns.

If anyone offers you KRATER or an address for it today, it is not from us.
```

## Check these before posting
1. **Links.** The site is said to be at usekrater.xyz. I did not check the domain, and it needs a login. Do you want it in a post?
2. **Accounts.** The site has no X or GitHub links filled in. Is the account you post from the official one? Post 7 relies on people knowing that.
3. **"No presale."** Taken from your roadmap draft and project rules. Make sure it is what you intend. The draft roadmap said not to publish before a lawyer answered; you have since decided there will be no lawyer review.
4. **The 9% team fee** is stated. The team may also buy KRATER at launch. If so, say how much when it happens.
5. **The website still says an outside audit will come.** That is no longer true. Fix those lines before the site is public.
6. **A 3% trading fee** is proposed in an open pull request (number 12) and not decided, so no trading fee figure is given here.
