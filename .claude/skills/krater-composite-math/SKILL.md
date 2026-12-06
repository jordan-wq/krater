---
name: krater-composite-math
description: Use when calculating composite share value, arbitrage profit, mint/redeem amounts, or designing managed composites.
---
- Share value = sum over assets of (`previewRedeem(shares)[i]` priced in HYPE via that asset's sell quote for that amount), minus pool fees and price impact. Use executable quotes, not mid prices.
- Mint cost = sum of buy quotes for `previewMint(shares)` amounts (rounded up) plus WHYPE wrapping.
- Buy-and-redeem when pool price × (1 + fees) < redeem value; mint-and-sell when mint cost < pool price × (1 − fees). Require the margin after gas.
- Mint harvests first: value per share can change between quote and send. Re-quote in the same block.
- Recipes fix token amounts, not weights: weights drift with prices.
- Managed composites cannot change a recipe: they redeem the old composite and mint a new one. Model slippage of the full migration and protect users with limits.
- Rounding: mint rounds up, redeem rounds down. Never assume exact proportions.
