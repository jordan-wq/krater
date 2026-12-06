# Product

## The suite
| # | Product | What it does | Holds user funds? |
|---|---|---|---|
| 1 | Krater Markets | Hookless Uniswap v4 pools for Montra Composites, kept near share value by a mint/redeem arbitrage keeper that also harvests rewards | No (keeper uses team capital) |
| 2 | Krater Forge | Community launch kit on Montra's factory: fair defaults, fee splits, optional starter composite, builder code | No |
| 3 | Krater Harvest | Reward auto-compounder: claims holder rewards inside a vault and reinvests | Yes |
| 4 | Krater Index | Managed composites: periodically redeem the old recipe and mint a new one | Yes |
| 5 | Krater Agents | AI-agent connector: read-only MCP plus capped, permissioned launches | No |
| 6 | Krater Feed | Elysium price and liquidity feed: time-averaged prices, depth and freshness for Montra tokens and composite share values, on-chain and by API | No |

Start with 1 and 2, building Krater Feed alongside Markets (the keeper needs the same prices). Then the token. Then 3, 4, 5.

## Krater Feed (Phase 1b)
Elysium has no oracle, and lending, managed composites and other apps will need one. Krater Feed starts as the keeper's own pricing and grows into a public good.
- **Off-chain feed first:** the keeper's pricing service publishes per token: spot quote, time-weighted price, depth (price impact for set sizes, from executable quotes), last update time and a confidence flag. Composite share value comes from the asset feeds. Expose it as a free read API.
- **On-chain recorder second:** an ownerless contract that records pool readings (price and liquidity from v4 `StateView`) at most every N seconds. Anyone can record; the keeper does it routinely. Contracts read a time-weighted or median price over a window, its freshness, and a liquidity figure.
- **Manipulation defences:** long windows; median of samples with outlier rejection; minimum liquidity before a price is "valid"; a confidence flag consumers must check; never price from a single small pool. Montra pools carry Montra's hook, so a recording hook can't be added to them: sampling must be external.
- **Later:** cross-check against HyperCore prices through the read precompile, for tokens listed there, once it ships.
- **Prior art:** Troy's PriceHistory (BUSL: do not copy) and Liquid Reserve's 30-minute v4 TWAP oracle (MIT, review before reuse).
- **Honesty:** publish the method, the windows and the known weaknesses. Never call it manipulation-proof.

## Krater Markets (Phase 1)
- Trade the existing pools first. On 2026-12-06, 19 of 27 composites already had a hookless v4 pool paired with native HYPE (address 0), fee 0.30%, tick spacing 60; 10 held liquidity (ADR 0002, `deployments/`). Create our own pool of that shape only for a supported composite that has none, and only after founder approval for that mainnet action. Montra's launch hook cannot be used.
- Share value = what `previewRedeem` returns, priced through each asset's Montra pool quote (via Krater Feed). No oracle exists on Elysium yet.
- Arbitrage: pool price below value → buy shares, `redeem`, sell assets. Above value → buy assets, `mint`, sell shares.
- Guards: profit after gas and fees must exceed a set margin; simulate every route with `eth_call`; skip assets in anti-snipe windows; size below `PartialFillRejected` limits; skip composites with frozen or stranded assets.
- Call `harvest` when the expected reward gain exceeds gas.
- Publish a public status page: pools, gaps closed, keeper uptime.

## Krater Forge (Phase 2)
- Web app that calls `LaunchFactory.launch` with the ERC-8021 builder code (or through a registered launcher contract).
- Defaults: anti-snipe on, a fee split that includes a community treasury the community controls, a clear creator disclosure, optional starter composite.
- Builder share is void for launches whose fees route to Krater beyond a 20% slot, and for Krater's own token. Design around that (see OPEN_QUESTIONS).

## Out of scope until later gates
Krater Harvest, Krater Index, HyperCore hedging (precompile not live), lending.
