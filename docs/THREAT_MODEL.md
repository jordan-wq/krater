# Threat model (first draft)

| Threat | Example | Control |
|---|---|---|
| Bad arbitrage | Stale quote, thin pool, sandwich | Simulate first; min-profit margin; small size; guards on every call |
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
