# Montra's builder ideas: collateral, vaults, Elysium precompiles

Summary in our own words of three pages the founder pasted into chat on 2026-12-11. They read like Montra's composites docs (`/docs/lending`, vaults, `/docs/precompiles`); **the source URL and date were not checked**. Montra presents all of it as ideas for builders and says it offers none of them. Verify every interface against the verified source or the chain before building.

## 1. Collateral and lending
- A share's value = for each token in `previewRedeem(1e18)`, amount times that token's price, summed. No price feed for the share, and never price a share from its own pool.
- All or nothing: if one part has no acceptable price, there is no value.
- Check `isComposite` on the factory; `indexOf` allows an accept-up-to-number rule.
- Risks: a gift raises the value inside one transaction; the weakest token sets the haircut; liquidation size is bounded by the tokens' pools; a frozen token is forfeited with `skipMask`; redeem pays WHYPE, never native HYPE; harvest before redeeming.

## 2. Vaults and strategies
- A vault takes HYPE, buys shares with `zapIn` (itself as recipient), anyone calls `harvest(claimMask())`, and it pays out with `redeem` in kind or `zapOut` in HYPE. Shares, fees and limits are the vault's own design.
- A composite never rebalances; a changing mix means moving between composites.
- Risks: a frozen token or reverting claim closes minting; the zap cannot run inside your own Uniswap v4 unlock; routes and limits are quoted off chain; the vault's keys are a power over depositors.

## 3. Elysium precompile ideas (not live)
- Planned: reading HyperCore books, oracle, mark and spot prices, balances and slippage figures (about 150 to 350 ms old, stamped with a HyperCore block, attested by the sequencer, not proven); and placing orders through an agent that can trade but never withdraw (results arrive later).
- Possible uses: value per share at book prices; a mint and redeem desk; a guard that refuses a trade when a pool strays from the book; a hedge; lending at live prices.
- Build to fail safe: nothing answers today; check freshness; keep the reads in a replaceable contract outside the composite.

## What we already have that bears on this
- The website already values a share from what it holds and shows no total when a part has no price (`web/src/server/valuation.ts`).
- The HyperCore read was not live on 2026-12-09: a call to `0x...0800` returned empty code (`docs/ELYSIUM_BRIEF.md`).
- Six stock tokens are priced from one Nest-hook pool each, upgradeable by one wallet (`docs/HANDOFF.md`).
