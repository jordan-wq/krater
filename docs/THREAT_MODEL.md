# Threat model (first draft)

| Threat | Example | Control |
|---|---|---|
| Krater pot: payout captured | Someone holds many basket shares for about 30 minutes and takes most of a feed | Not prevented. At most 2% of the share count fed at once, 20% feed share, disclosure (ADR 0006, M-2) |
| Krater pot: payouts blocked or mispriced | Filled liquidity cap, borrowed shares, pushed prices, false readings | Wide liquidity range; plain wallets only; medians and price, fee and share limits; at least two recorders. Reduced, not prevented: a real owner of a little over 9% of shares, or someone paying to push prices, can still delay payouts (ADR 0006) |
| Krater pot: bad setup | Worthless basket token, wrong splitter, empty pool, dust-sized shares | `KraterLauncher` enforces the rules in ADR 0006; trust only pots it made |
| Krater launcher: seed recovered by its sender | Push a listed token's price up, launch, buy from yourself | Last hour's cheapest recorded price. **Works only with independent recorders**; see the launcher design |
| Krater launcher: launches blocked | Next baskets' pools opened first, or false cheap readings | `skip` past 32; false readings last about an hour; disclose |
| Krater pot: money stuck for good | A basket token is frozen or its pool dies | Feeds skip it after 14 days; a stuck deepen reserve moves to feed after 30. Stuck for good only if nothing can be bought; disclose |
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
