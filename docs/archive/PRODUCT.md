# Product

**Current focus (founder, 2026-12-06): Krater Eruption**, the first version of Forge. Markets is paused. See
`docs/adr/0006-krater-eruption-direction.md`.

## Krater Eruption (building now)
1. **Forge:** one form launches a HYPE-paired Montra token and a basket that holds it.
2. **The krater:** a pot contract per launched token collects part of the token's trading fees. It has no owner and no withdraw.
   Default split of the fees left after Montra's part: 60% token holders, 20% feed, 20% deepen (founder, 2026-12-06).
3. **Eruption:** a full pot pays out slowly, about a day or longer. By default half of the pot buys basket tokens and sends them into the basket,
   and half becomes liquidity in the basket's pool that no one can remove. Slices wait when prices look wrong.
4. **Launch feed:** a page showing launches, how full each krater is, past eruptions, pool depth and warnings, all read
   from the chain.

Not promised: earnings, a price, or that a krater ever fills. A feed pays whoever holds basket shares at that moment.

## The suite
| # | Product | What it does | Holds user funds? |
|---|---|---|---|
| 1 | Krater Markets (paused) | Hookless Uniswap v4 pools for Montra Composites, kept near share value by a mint/redeem arbitrage keeper that also harvests rewards | No (keeper uses team capital) |
| 2 | Krater Forge (first, as Krater Eruption) | Launch kit for individuals and communities on Montra's factory: token plus basket, fee splits, the krater pot, builder code | The pot holds trading fees; no one can withdraw them |
| 3 | Krater Harvest | Reward auto-compounder: claims holder rewards inside a vault and reinvests | Yes |
| 4 | Krater Index | Managed composites: periodically redeem the old recipe and mint a new one | Yes |
| 5 | Krater Agents | AI-agent connector: read-only MCP plus capped, permissioned launches | No |
| 6 | Krater Feed | Elysium price and liquidity feed: time-averaged prices, depth and freshness for Montra tokens and composite share values, on-chain and by API | No |

Start with 2. The launch feed page reuses the Markets keeper's reading and pricing code. Markets, Feed and the rest wait for a founder decision. Krater Eruption has no Krater token.

**Changed 2026-12-07 (founder):** the KRATER token and its season basket come first, and open launches (2) later. Draft: `docs/superpowers/specs/2026-12-07-krater-seasons-design.md`.

## Krater Feed (Phase 1b, paused)
Elysium has no oracle, and lending, managed composites and other apps will need one. Krater Feed starts as the keeper's own pricing and grows into a public good.
- **Off-chain feed first:** the keeper's pricing service publishes per token: spot quote, time-weighted price, depth (price impact for set sizes, from executable quotes), last update time and a confidence flag. Composite share value comes from the asset feeds. Expose it as a free read API.
- **On-chain recorder second:** an ownerless contract that records pool readings (price and liquidity from v4 `StateView`) at most every N seconds. Anyone can record; the keeper does it routinely. Contracts read a time-weighted or median price over a window, its freshness, and a liquidity figure.
- **Manipulation defences:** long windows; median of samples with outlier rejection; minimum liquidity before a price is "valid"; a confidence flag consumers must check; never price from a single small pool. Montra pools carry Montra's hook, so a recording hook can't be added to them: sampling must be external.
- **Later:** cross-check against HyperCore prices through the read precompile, for tokens listed there, once it ships.
- **Prior art:** Troy's PriceHistory (BUSL: do not copy) and Liquid Reserve's 30-minute v4 TWAP oracle (MIT, review before reuse).
- **Honesty:** publish the method, the windows and the known weaknesses. Never call it manipulation-proof.

## Krater Markets (Phase 1, paused)
- Trade the existing pools first. On 2026-12-06, 19 of 27 composites already had a hookless v4 pool paired with native HYPE (address 0), fee 0.30%, tick spacing 60; 10 held liquidity (ADR 0002, `deployments/`). Create our own pool of that shape only for a supported composite that has none, and only after founder approval for that mainnet action. Montra's launch hook cannot be used.
- Share value = what `previewRedeem` returns, priced through each asset's Montra pool quote (via Krater Feed). No oracle exists on Elysium yet.
- Arbitrage: pool price below value → buy shares, `redeem`, sell assets. Above value → buy assets, `mint`, sell shares.
- Guards: profit after gas and fees must exceed a set margin; simulate every route with `eth_call`; skip assets in anti-snipe windows; size below `PartialFillRejected` limits; skip composites with frozen or stranded assets.
- Call `harvest` when the expected reward gain exceeds gas.
- Publish a public status page: pools, gaps closed, keeper uptime.

## Krater Forge (Phase 2)
- Web app that calls `LaunchFactory.launch` with the ERC-8021 builder code (or through a registered launcher contract).
- Defaults: anti-snipe on, a fee split between holders and the krater pot, a clear creator disclosure, a starter basket.
- Builder share is void for launches whose fees route to Krater beyond a 20% slot, and for Krater's own token. Design around that (see OPEN_QUESTIONS).

## Out of scope until later gates
Krater Harvest, Krater Index, HyperCore hedging (precompile not live).

Collateral and lending moved into the plan by the founder on 2026-12-11: see "Collateral and lending" in `docs/EXECUTION_PLAN.md`. The lending market itself is the last step and needs its own go-ahead.
