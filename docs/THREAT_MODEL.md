# Threat model (first draft)

| Threat | Example | Control |
|---|---|---|
| Krater pot: payout captured | Someone holds many basket shares for about 30 minutes and takes most of a feed | Not prevented. At most 2% of the share count fed at once, 20% feed share, disclosure (ADR 0006, M-2) |
| Krater pot: payouts blocked or mispriced | Filled liquidity cap, borrowed shares, pushed prices, false readings | Wide liquidity range; plain wallets only; medians and price, fee and share limits; at least two recorders. Reduced, not prevented: a real owner of a little over 9% of shares, or someone paying to push prices, can still delay payouts (ADR 0006) |
| Krater pot: bad setup | Worthless basket token, wrong splitter, empty pool, dust-sized shares | `KraterLauncher` enforces the rules in ADR 0006; trust only pots it made |
| Krater launcher: seed recovered by its sender | Push a listed token's price up, launch, buy from yourself | Last hour's cheapest recorded price. **Works only with independent recorders**; see the launcher design |
| Krater launcher: launches blocked | Next baskets' pools opened first, or false cheap readings | `skip` past 32; false readings last about an hour; disclose |
| Krater pot: money stuck for good | A basket token is frozen or its pool dies | Feeds skip it after 14 days; a stuck deepen reserve moves to feed after 30. Stuck for good only if nothing can be bought; disclose |
| KraterPour: dishonest or wrong list | The admin names itself operator and lists itself; a stolen bot key posts a false list | Not prevented. 3-day public wait for a new operator, public list that anyone can make again, admin can cancel before the sale; keep the keys apart; disclose (ADR 0007) |
| KraterPour: overpaying for shares | Nobody else sells, so a seller waits for the top price; a first price far too high; the basket crashes, and every sale that day overpays | Own selling bot; sales start at a quarter; the price moves once a day and at most doubles; 7-day wait; disclose (ADR 0008) |
| KraterPour: fees left behind | A contract calls it inside a Uniswap callback, where Montra's collecting brings in nothing without failing | Only plain wallets can start sales, post lists, burn or give idle HYPE away (fork test) |
| KraterPour: price pushed down | Someone sells far too cheaply on a quiet day so later sales buy nothing | Costs them the shares; misses raise the top price again; unspent HYPE is offered again, and after 14 days can go to holders |
| KraterPour: false parts at `wire` | The admin connects a false burn or gas contract or splitter | Split and the parts' link are checked, their code is not. Publish and check it |
| KraterBurn: trading around a purchase | Someone pushes KRATER's price up before it and sells after | At most 0.25 HYPE each, so fees cost more than it brings at launch depth (fork test). Not prevented: buying ahead of many waiting purchases |
| KraterGas: drained | Someone sends for the profit or with useless data | Pays less than the cost, only for holders not yet paid (fork test). Relies on Elysium's gas rules of today |
| KRATER bot (practice only so far) | Someone sells to the sale between the bot's purchase and sale; a false list; the timer stops unnoticed | `PourFiller` buys and sells in one transaction or does nothing; limits per purchase; own-settings check before buying and sending. Open before live: an alarm outside GitHub |
| KraterPour: payments stopped | Bot gone, dust wallets in the list, a basket nobody can make shares of | After 14 days HYPE can go to KRATER holders through Montra; minimum holding for the list. Bought but unlisted shares stay stuck if admin and bot are both gone for good |
| Bad arbitrage (bot removed) | Stale quote, thin pool, sandwich | Simulate first; min-profit margin; small size; guards on every call |
| Weird tokens in a recipe | Stock token paused, issuer blocklist, revert on balanceOf | Skip frozen/paused assets; token-integration review per recipe |
| Stranded rewards | Unmarked asset rewards | Flag `stranded` composites; never market their yield |
| Keeper key theft | Hot key drained | Low-balance hot wallet; caps; separate treasury Safe |
| Launch kit abuse | Scam launches through Forge | Disclosures; no promotion of launches; report path |
| Fee-route trap | Builder share voided by >20% Krater slot | Design per Montra's answer |
| Platform admin risk | Montra factory proxy upgrade, multisig powers; Elysium single sequencer | Disclose; monitor `Upgraded`/`AddressSet`; no assumptions of permanence |
| Fake addresses | Look-alike tokens, wrong registry | Registry-only addresses; chain-id check; `isKnownHook` |
| Rewards lost in pools | Launch tokens in v4 pools earn nothing | Account for it in Harvest design |
| Price feed manipulation | Attacker pushes a thin pool at sampling time to move a TWAP a lender relies on | Long windows; medians; liquidity minimums; confidence flag; publish limits; consumers must check freshness and confidence |
| Stale feed | Keeper stops recording | Freshness in every read; alerts; anyone can record |
| Over-claiming | "Safe", "guaranteed yield" | krater-claims skill |
