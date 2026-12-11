# Montra's three builder ideas: what Krater should build

Researched 2026-12-11 on branch `phase-1`. Planning only: no product code, no transactions. Nothing here is audited, and no outside audit or lawyer review will happen. People can lose money with anything in this file. Not financial advice.

## The short answer

| Rank | What | Verdict | Effort (estimate) |
|---|---|---|---|
| 1 | **Season basket pre-flight check:** two price sources, pool depth, "can it still be minted?" before the admin names a basket and its first price | Build now | 1 to 2 days |
| 2 | **Second price on the website,** from HyperCore's public API (no precompile needed) | Build now | 1 to 2 days |
| 3 | **Cash out and convert in the holder's own wallet** (the non-custodial version of the vault idea) | Build now, as part of S4 | 2 to 4 days plus the wallet work |
| 4 | **On-chain HyperCore price guard** (read precompile) | Build later, only if a new contract needs a price | Unknown: no address or interface yet |
| 5 | Vaults: auto-compounder, rebalancing index | Do not build | |
| 6 | Lending market, or a share-value oracle for other people's lending | Do not build | |
| 7 | HyperCore order agent, hedge, mint and redeem desk | Do not build | |

The main new finding: **most tokens in our five baskets also trade on HyperCore's spot books, and the chain itself proves which market belongs to which token.** That gives us a second price today, off chain.

## Verified facts

Read on 2026-12-11 around Elysium block 22,227,500 to 22,228,600. `cast` would not run in this shell, so reads were plain JSON-RPC and viem calls to `https://rpc.elysium.kinetiq.xyz`.

**Montra's pages are real.** The three ideas come from `composites.montramarkets.xyz/docs/lending`, `/docs/vaults` and `/docs/precompiles`. `montra-builder-ideas.md` summarises them correctly. Montra says it offers none of them. Its security page says the composites were "audited internally" with no outside report.

**Montra contracts (from the registry).** `compositeFactory` `0x8263E6DA770ee872c48A57E934Fc633f519205ab`, `compositeZap` `0x8D92c4691A737840C7555Fc00FbbB84df5190490`. The factory counts 37 composites (our snapshot has 27). All five featured baskets pass `isComposite`. Only BEDROCK has a claim leg (`claimMask` 1, MONTRA).

**HyperCore precompile: not live.**
- No code at `0x...0800` to `0x...0810` (nine addresses tried) or at `0x3333...3333`, and calls return empty.
- `ArbSys.arbOSVersion()` returns 116, which is ArbOS 61, the launch version. The upgrade that adds HyperCore has not happened.
- Kinetiq's contract-addresses page lists no HyperCore read or CoreWriter address.
- Kinetiq's docs still say "about four weeks after mainnet". Mainnet was 2026-11-09 (third-party reports), so it is running late. No interface, address or gas cost is published.
- Kinetiq's docs describe the data as attested by the sequencer, not proven, 150 to 350 ms old, and an order agent that can place and cancel orders but never withdraw.

**Token-to-market link (proved from primary sources).** For EQTSLA, EQSPCX, wNVDAx, wSPYx, wQQQx, EQANT, EQMU, KNTQ, EQMSFT, EQGOOG, EQNVDA, EQMETA and EQAMZN:
- `l1Address()` on the Elysium token equals the `evmContract` that HyperCore's `spotMeta` lists for the matching spot token, and
- `gatewayRouter.calculateL2TokenAddress(l1)` returns the Elysium token again (router `0x61EbbC3A29f1970aF2Ce862bA9c5364832E14d17`, the same in Montra's registry and Kinetiq's page).

Not covered: MONTRA (no `l1Address()`; link UNVERIFIED) and WHYPE (it is HYPE). EQAAPL has a HyperCore market but was not link-checked. KRATER will have none.

**One price reading, pool price against HyperCore mid, and what each Elysium pool can absorb.** One moment on a Friday, one pool per token. Not a trend.

| Token | Elysium pool used | Pool vs HyperCore | Largest sale within 5% of pool price |
|---|---|---|---|
| wSPYx / wNVDAx | HYPE 0.3% | -0.1% / -0.2% | about $4,900 / $4,100 |
| wQQQx / EQANT | HYPE 0.3% / Nest USDC | -0.1% / -0.8% | about $1,900 / $2,000 |
| EQSPCX / EQTSLA | HYPE 0.3% | -0.1% / -0.6% | about $1,400 / $1,100 |
| EQMU | Nest USDC | -0.7% | about $880 |
| KNTQ | HYPE 0.3% | -1.8% | about $69,000 |
| EQMETA | Nest USDC | +0.6% | about $200 |
| EQNVDA, EQMSFT, EQGOOG, EQAMZN | Nest USDC | +0.1% to +1.7% | **about $150** |

HyperCore's own books for these had spreads of 0.03% to 0.25% and about $9,600 to $69,000 of bids within 2%. Daily volume on some was only a few hundred dollars.

**Upgrade powers.** The bridged tokens share one upgrade beacon (`0x659f40efd07d70224b7ac61e4721f6f3e11b625e`; checked for EQTSLA, EQNVDA, wNVDAx). Its owner is itself an upgradeable contract. Whoever controls that can change those tokens. Who that is: UNVERIFIED. The Nest hooks can still be changed by one wallet (`docs/HANDOFF.md`, not re-checked today). Stock-token issuer freeze powers: UNVERIFIED.

**Hyperliquid API limits** (its docs): 1,200 weight a minute per IP; `spotMetaAndAssetCtxs` costs 20, `l2Book` 2.

---

## Idea 1: composites as collateral, and lending

**1. Bottleneck.** None for Krater's users today. Holders only hold; nobody has asked to borrow. Lending adds a way to lose money and solves no pricing, liquidity, accounting or reliability gap we have. The one useful piece, "value a share from what it holds", we already do.

**2. Already there.** `keeper/src/value.ts` and `web/src/server/valuation.ts` price each part from `previewRedeem`, show no total if a part has no price, check the amounts against balances, probe for frozen tokens and flag thin or single-source prices. That is stricter than Montra's example contract.

**3. Facts.** No on-chain price feed on Elysium. No lending market was found (web search; absence is not proof). Pool depth is in the table above.

**4. Money and state (if someone built it).** Lenders deposit HYPE or USDC. Borrowers lock shares. A liquidator repays, takes shares, redeems (gets tokens and WHYPE) and sells. If the sale brings less than the debt, **lenders eat the loss**. Collateral must round down and debt round up. Whoever sets prices, haircuts and caps can drain lenders; with no admin, nothing can be fixed after a bug.

**5. Failure modes.**
- Liquidation does not fit the pools: for four stock tokens about $150 moves the price 5%.
- Prices come from small pools that are cheap to push, some behind hooks one wallet can change.
- A frozen token is forfeited with `skipMask`; the collateral shrinks at once.
- A gift raises share value inside one transaction.
- Minting closes, so share market price and redeem value split apart.
- Stock markets close; HyperCore and pool prices can drift over weekends.
- Moving tokens off Elysium to sell on HyperCore takes about a day or more, so HyperCore depth does not help a liquidator.

**6. Cost and order.** Weeks of work, a contract that holds other people's money, and no outside audit. **Do not build.** Also do not deploy a "share value" contract or advertise our API for others' lending: their lenders would lose money on our numbers. Smallest step worth shipping: nothing new. Optionally one line in Risks: Krater's values are for display, not for lending.

---

## Idea 2: vaults and strategies that hold composites

**1. Bottleneck.**
- *Auto-compounding:* already solved by the composite. Rewards are collected into it, so every share holds more. No vault is needed.
- *Changing the mix:* real, since composites never change. Our season design answers it without taking deposits: the pot buys the new basket, and each holder keeps, cashes out or converts.
- *Cashing out correctly:* a real gap. A holder who calls `redeem` without harvesting leaves their share of waiting rewards behind, receives WHYPE rather than HYPE, and needs `skipMask` if a token is frozen. Most people will not know this.

**2. Already there.**
- `KraterPour` is the strategy: it buys the season basket and sends shares to holders. `KraterPot` feeds a basket and harvests before minting.
- Every mint harvests first, so each sale filled by `PourFiller` also harvests the season basket.
- `contracts/test/fork/KraterSeasons.fork.t.sol` already proved claim, cash out with `zapOut`, convert and redeem in kind.
- Missing: the holder-facing cash out and convert flow, and an alert when a basket can no longer be minted.

**3. Facts.** `redeem(shares, to, skipMask, minOut)` collects nothing (Montra's security page). `zapOut` takes a `Sell` with `skipMask`, per-token minimums, routes, recipient and deadline (our fork test). **Whether `zapOut` harvests first is UNVERIFIED**; test it. One reverting claim closes minting for the basket.

**4. Money and state (the flow we do want).**
- Holder's wallet approves exactly the shares being sold to the zap, then `zapOut`; HYPE goes to the holder. No Krater contract and no Krater key touches it.
- Step before: `harvest(claimMask)`, paid by the holder, only when the waiting reward is worth the gas.
- Redeem rounds down; mint rounds up. Convert is sell old, then buy new: about 1.15% in fees and slippage on the fork basket.
- A vault would instead hold everyone's tokens, issue its own shares and need rules, caps and keys. Whoever holds those keys has power over deposits.

**5. Failure modes.**
- Reverting claim: skip the harvest and still let the person leave.
- Frozen token: offer `skipMask`, and say that slice is lost for good.
- No route for a token: it arrives in kind. Say so before signing.
- Thin pool: show the quote, set minimums and a short deadline, never zero minimums.
- Season basket cannot be minted: `KraterPour` sales can only be filled with shares that already exist. After 14 days without a good day, anyone can send the waiting HYPE to holders (`giveIdle`, already built).
- Vault only: first-depositor and gift tricks, stuck withdrawals, key theft, a bad rebalance losing depositors' money.

**6. Cost and order.**
- Smallest first step: a function (no wallet yet) that builds the cash out plan: harvest or not, routes, minimums, skip mask, expected HYPE. Fork tests: normal, waiting rewards, mock frozen token, reverting claim, no route, and whether `zapOut` harvests. About 2 to 4 days.
- Then the button, which needs the wallet and the nonce script rule already listed in the launch path (S4).
- Add to the pour bot (practice mode): simulate `harvest(claimMask)` and alert if it fails. Half a day.
- **Do not build** a deposit vault, auto-compounder or rebalancing index. This agrees with `PRODUCT.md` (Harvest and Index are out of scope).

---

## Idea 3: HyperCore, reading prices and placing orders

### 3a. A second price (read)

**1. Bottleneck.** Real. Share values come from one thin pool per token, six or more of them behind Nest hooks. And `KraterPour.proposeBasket(basket, price)` trusts the admin's first price: if it is more than 4 times too high, sales *start* above value and the first seller can take the whole budget at an overpayment. If it is much too low, nothing fills for up to a few days.

**2. Already there.** Route comparison on Elysium, a 5% guard on Nest quotes, confidence levels and warnings. `KraterPour` needs no price after the first one (sellers compete in a rising-price sale). `KraterPot` has its own price readings. Neither contract should be changed for this. The missing piece is an outside price to compare with.

**3. Facts.** See above. The public API (`api.hyperliquid.xyz/info`) answers today and needs no key.

**What the second price is not.** It is not a price you can sell at from Elysium. It is not fully independent: the same issuer, and likely the same market makers, may quote both places (UNVERIFIED). Many of these books trade little. It does not cover MONTRA or KRATER.

**4. Money and state.** No funds, no keys, no transactions. Read only, on our server.
- Mapping: composite `assets()` then token `l1Address()`, check with the router, match `spotMeta` by that address. Never match by ticker name; never type the addresses in by hand.
- Compare pool mid price with HyperCore mid, both turned into HYPE using HyperCore's HYPE/USDC price.
- **The second price only warns. It never replaces our value and never fills a missing one.**

**5. Failure modes.**

| Case | Behaviour |
|---|---|
| API down, rate limited or slow | Show our value as today, with no "checked" mark |
| Old answer (check the time stamp) | Treat as no second price |
| Wide spread or little depth on HyperCore | Treat as no second price |
| No market, or mapping check fails | Treat as no second price |
| Gap over the limit | Warn on the page. In the pre-flight, stop |
| Both move together (issuer problem, market closed) | The check will not notice. Say so |

**6. Cost and order.**
1. **Pre-flight command (build first, 1 to 2 days).** Input: a basket address. Output: share value from Elysium pools, value from HyperCore where it exists, the gap per token, largest sale within 5% per pool, `isComposite`, frozen probe, harvest probe, and a suggested first price in `KraterPour`'s units (HYPE wei per 1e18 shares). It refuses to suggest a price when a part has none or the sources disagree. It sends nothing. This fits launch path phase 3 and the season selection rules.
2. **Website line (1 to 2 days).** "Second price from HyperCore: agrees within X%" or a warning. One bulk request about every 30 seconds is far under the limit. A shared Vercel address may be limited anyway (UNVERIFIED), so failure must be harmless. Check Hyperliquid's API terms first (not read).

Testing: a fork cannot copy HyperCore. Unit tests with saved API answers (agree, gap, stale, empty, wide spread, wrong mapping), plus one read-only live script for the mapping.

### 3b. The on-chain read precompile (later)

**1.** It would let a *contract* check a price. No Krater contract needs one today, and the deployed design is meant not to be changed. **Build later**, only for a new contract that truly needs it.
**2.** Nothing to integrate yet.
**3.** Not live; no address or interface.
**4.** Read only, gas per read, no funds.
**5.** Nothing answers (empty data breaks decoding), stale stamp, sequencer attests wrong data. Keep reads in a separate replaceable contract, set a maximum age, and refuse rather than guess.
**6.** Trigger: Kinetiq publishes address and interface and `arbOSVersion` moves. Then fork or testnet tests, if the fork tool can run the precompile at all (a plain anvil fork probably cannot; UNVERIFIED). Third-party price relays from HyperEVM exist (Chainstack, others); leads only, not reviewed, do not use.

### 3c. Orders: agent, hedge, mint and redeem desk (do not build)

**1.** No bottleneck we have. Krater holds no position to hedge and promises no price. A desk is a market maker using capital; the founder already removed the arbitrage bot and said not to rebuild it. The one use of a "quote guard" that helps us is 3a, off chain.
**2.** Nothing.
**3.** Not live. Whether a contract can own the HyperCore account is not stated.
**4.** Funds would sit in a HyperCore account with a master key somewhere. The agent cannot withdraw, **but it can still lose all of it by trading badly**, including on purpose against its own other account.
**5.** Orders are not atomic with Elysium, results arrive later, callbacks need a HYPE escrow, registrar can go down.
**6.** Large, ongoing, custodial. **Do not build.** It would clash with "no operator can take user funds".

---

## How this makes the app stronger

- A bad first price for a season basket gets caught before it is set.
- Visitors see whether our number agrees with a second market, not just "rough value".
- Holders can leave without losing waiting rewards or getting stuck on a frozen token.
- The season selection rules get real depth figures. Tokens whose pool takes only about $150 should not be in a basket that the pot buys.
- Saying no to lending, vaults and orders keeps Krater from holding or risking other people's money in new ways.

## Founder decisions

1. Approve building items 1 and 2 (read only) before the KRATER launch, or after?
2. Should the public site call HyperCore's API, or only the pre-flight command?
3. What gap triggers a warning or a stop? Suggested starting point: 3%. Today's readings were all within 2%.
4. Minimum pool depth for a token to enter a season basket?
5. Confirm "no lending, no deposit vaults, no HyperCore orders", so they stop coming back.

## Not verified

- HyperCore precompile and writer interface, address, gas and date.
- Whether `zapOut` harvests before redeeming.
- Composite, factory and zap verified source (the explorer answers with a bot check; Sourcify has none).
- Who controls the token beacon's owner, and issuer freeze powers over stock tokens.
- MONTRA's link between Elysium and HyperCore; EQAAPL's link.
- Whether HyperCore and Elysium prices come from the same market makers.
- Hyperliquid API terms of use, and its limits from Vercel's shared addresses.
- Price gaps and depth over time (one reading only).
- Effort figures are judgement, not measured.

## Docs to update if the founder agrees

`ELYSIUM_BRIEF.md` and `FEATURE_OPPORTUNITIES.md` (HyperCore status on 2026-12-11 and the off-chain second price), `montra-builder-ideas.md` (source pages now confirmed), `HANDOFF.md` (not touched here: it has an uncommitted change from elsewhere).

## Sources

- https://composites.montramarkets.xyz/docs/lending , `/docs/vaults` , `/docs/precompiles` , `/docs/security`
- https://elysium.kinetiq.xyz/docs/hypercore-market-data , `/docs/trading-on-hypercore-from-elysium` , `/docs/contract-addresses`
- https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits
- Live reads of `https://rpc.elysium.kinetiq.xyz` and `https://api.hyperliquid.xyz/info`
