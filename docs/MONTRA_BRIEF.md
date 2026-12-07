# Montra builder brief (researched 2026-12-06)

Sources: montramarkets.xyz/docs (launching, reference, build, quotes, anti-snipe, builders, builder-terms, fees, holders, keepers, events, api, rpc, contracts, composites) and composites.montramarkets.xyz docs. [U] = unverified. No Montra audits or licences are published.

## Addresses
- LaunchpadRegistry `0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7` (only printed address). `get(bytes32)` with the ASCII key right-padded; zero = unset.
- Keys: factory, router, lens, quoteRegistry, protocolVault, feeMarket, routeFiller, buybackFiller, poolManager, custodian, universalRouter, permit2, quoter, gatewayRouter, montra, compositeFactory, compositeZap. `hooks()` lists hooks; `isKnownHook(hook)`.
- WHYPE: read `Composite.wrapped()` / `CompositeFactory.wrapped()`.
- ABIs: `/docs/abis.json`, `/docs/abis/events.json`.

## Launching
- `LaunchFactory.launch(LaunchParams) payable returns (token, poolId)`. Caller becomes creator.
- LaunchParams: name, symbol, metadataURI; profile {logo, description, socials}; configId, supply, salt; feeRecipients[], feeShares[] (bps, sum 10000); firstBuyAmount, firstBuyMinOut; permit {deadline, v, r, s}.
- Value: `launchFee()` + first buy on native-HYPE configs; ERC-20 configs pull the first buy. Read fee on chain.
- Views: configCount, getConfig, getModuleSet(id).hook, predictTokenAddress, launchEnabled, LaunchLens.seedPreview.
- Supply: whole tokens, 1e9 to 1e15.
- Fee tiers 1/2/3/5/10%; protocol 0.4% in all; LP share and floors vary. Quote assets: HYPE, KNTQ, MONTRA, several stock tokens. Quote fixed for life.
- Whole supply seeded as one locked token-only position. Token has no owner, mint, tax, pause, blacklist.
- Anti-snipe: buys start up to 99% fee, falling linearly over 1-1800 s; sales and the creator's first buy exempt; premium goes to creator side. `LaunchLens.buyFeeSchedule`.
- Graduation 16.8x opening price (cosmetic). LP line 142.6x held 600 s turns on experimental LP fee.

## Builder code and pay
- ERC-8021 suffix after calldata (viem `dataSuffix`), code `^[a-z0-9][a-z0-9-]{2,31}$`, up to five codes. Or a registered launcher contract (then it is the creator and must pass fees and first buy to the user).
- Pay: 25% of the 0.4% protocol fee for 90 days per token; all builders capped at 6% of weekly protocol fees; weekly in HYPE; min 0.5 HYPE; identity checks above thresholds.
- **Self-dealing:** builder's own launches and linked addresses earn nothing. Trades by creator, fee recipients, launching wallet, anti-snipe buys and Montra contracts never count. A launch whose fees go to the builder is unpaid except a builder slot of at most 20% of the creator split. Montra can decline or end the programme on 14 days' notice.

## Fee routes and holder rewards
- Creator share: wallet, splitter (2-4 recipients, `deploySplitter`, `distribute()` open, `collect`, `rotate`), or holders (`address(1)` in feeRecipients).
- `lowerTotalFee`, `lockFee` only for single-address recipients; fees never raised. `updateRecipient` has no accept step.
- Creator fees wait in the hook: `LaunchHook.sweep(poolId)` (anyone), `claim(poolId, to)` (recipient), `harvestSeed(poolId)`.
- Holder rewards in the pair asset, streamed over 3600 s: `claimRewards()`, `claimRewards(to)`, `earned`, `pushRewards(address[])` (0.25% bounty).
- Native HYPE sent straight to a HYPE-paired launch token is paid to its holders in full at the next `distribute()`; sent to its splitter, it is split like fees. A launch cannot name another launch's token as recipient (fork, 2026-12-07).
- **Contracts are never pushed to; they must call `claimRewards()`.** Undeployed CREATE2 addresses count as wallets. Tokens held in any v4 pool (PoolManager) earn nothing [U intended]. HYPE-paired rewards arrive as native HYPE: receivers must accept it.

## Composites
- `CompositeFactory.create(name, symbol, assets[] ascending, units[], claimMask)`; 1-16 assets; units ≥ 1e6; 1e15 share-wei locked at 0xdEaD; reverts `RewardNotHeld` if a claim leg's reward token is not in the recipe (WHYPE for HYPE rewards). `isComposite`, `indexOf`, `count`.
- `mint(shares, to, maxIn[])` rounds up, harvests first, takes WHYPE. `redeem(shares, to, skipMask, minOut[])` rounds down, no harvest, never paused. `harvest(mask)` open, one failing leg reverts all. Views: previewMint, previewRedeem, assets, claimMask, wrapped.
- Zap V3: `zapIn(Buy)`, `zapOut(Sell)`, no fee, paths ≤ 3 pools. Struct fields as used by Montra's composites site (2026-12-07, worked on a fork): `contracts/test/fork/KraterSeasons.fork.t.sol`. Cannot trade a composite that is inside another. Quoting needs `eth_call` state overrides, which Montra's RPC refuses.
- Events: CompositeCreated, Minted, Redeemed, Harvested, ZappedIn, ZappedOut, SweepFailed.
- Frozen asset: set its bit in skipMask with minOut 0; slice forfeited to others. A reverting balanceOf breaks previews.
- No owner, fee, pause or upgrade. Recipes immutable. No audit. Rewards for unmarked assets are stranded (API flags `stranded`).
- Composite arbitrage is not a paid keeper job. Montra's treasury provides liquidity to its own composites' pools.

## Keepers
- Paid: `FeeMarket.take` / `RouteFiller.fill` hub sales (price decays from +3% to 1% under reference, 3% for memes/stocks); `pushRewards` 0.25% bounty (~78k gas + ~30k per wallet).
- Unpaid upkeep: sweep, collectProtocol, allocate, deliver, distribute, harvestSeed.
- Montra's own keeper competes on everything; first valid transaction wins.

## Uniswap v4
- Montra pools: fee `0x800000` (dynamic), tickSpacing 200, hook low bits `0x38EC`, empty hookData.
- `LaunchRouter.quoteExactIn(PoolKey, zeroForOne, amountIn)` via eth_call; `swapExactIn(ExactIn)`; or Universal Router V4_SWAP (deployed version needs `minHopPriceX36`).
- Reverts: PartialFillRejected, DonationsLocked, PastOpening.
- Lens: tokenView, poolView, feeBreakdown, graduationProgress, buyFeeSchedule, creatorClaimable, earnedMany, rewardView.
- Composite pools: standard hookless v4 vs HYPE, 0.30%, tick spacing 60 suggested. Site routes hookless 0.01/0.05/0.30/1% plus named hooks. Which pool is "main" [U].

## Indexing
- Trades from PoolManager `Swap` plus `FeeAccrued` (match by tx, pool, direction). Buyer cost = Swap quote amount + FeeAccrued.fee.
- API `https://api.montramarkets.xyz` (GET, no key, rate limited; SSE `/api/stream`; composites routes incl. `premiumBps` [U sign]).
- RPC `https://rpc.montramarkets.xyz`: no websockets/filters; 6000 weighted req/min; batches ≤ 50; log ranges 10k blocks (100k with contract + topic).

## Admin and risk
- Registry owned by a Governor Safe (2-of-3 per mYIELD page [U for all]). Factory is an upgradeable proxy, admin unnamed. Launches pausable. Multisig controls vault lanes, drip, taker, reporters; guardian can pause sales. Tokens and composites are admin-less clones.
