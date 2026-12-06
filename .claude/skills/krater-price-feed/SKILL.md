---
name: krater-price-feed
description: Use when designing, building, testing or describing Krater Feed or any Krater code that turns pool state into a price.
---
1. Inputs: Uniswap v4 `StateView` (slot0 price, liquidity) for Montra and hookless pools; executable quotes for depth. Resolve pools via Montra's registry and Uniswap's official addresses.
2. Montra pools have Montra's hook: no recording hook can be added, so sample externally. Anyone may record; enforce a minimum interval.
3. Reads return price, window used, sample count, last update, a liquidity figure and a confidence flag. Consumers must check freshness and confidence.
4. Defences: long windows; median of samples with outlier rejection; minimum liquidity for validity; reject single-block jumps beyond a bound; never one small pool alone.
5. Composite share value = sum of asset feed values for `previewRedeem(1e18)` amounts, with depth-adjusted haircuts.
6. Tests: fork tests that push a thin pool and confirm the confidence flag trips and the median holds; staleness tests; ring buffer wraparound.
7. Later: compare with HyperCore read-precompile prices once live and published.
8. Publish the method and limits. Never claim manipulation-proof.
