# Reference: platforms, code and risks

One of three docs: `KRATER.md` (direction), `NOW.md` (what is next), this one (facts and risks). Facts carry the date they were checked. Re-check anything time-sensitive before relying on it.

Contents: Montra, Elysium, our code and site, prior art, threat model, open questions.

## Montra (researched 2026-12-06)

Sources: montramarkets.xyz/docs (launching, reference, build, quotes, anti-snipe, builders, builder-terms, fees, holders, keepers, events, api, rpc, contracts, composites) and composites.montramarkets.xyz docs. [U] = unverified. No Montra audits or licences are published.

### Addresses
- LaunchpadRegistry `0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7` (only printed address). `get(bytes32)` with the ASCII key right-padded; zero = unset.
- Keys: factory, router, lens, quoteRegistry, protocolVault, feeMarket, routeFiller, buybackFiller, poolManager, custodian, universalRouter, permit2, quoter, gatewayRouter, montra, compositeFactory, compositeZap. `hooks()` lists hooks; `isKnownHook(hook)`.
- WHYPE: read `Composite.wrapped()` / `CompositeFactory.wrapped()`.
- ABIs: `/docs/abis.json`, `/docs/abis/events.json`.

### Launching
- **Launch by config id stopped on 2026-12-12** (montramarkets.xyz/docs/launch-with, read 2026-12-13). Every row is switched off: `launch(params)` reverts `ConfigDisabled`. Checked on the live chain (block 24049430): configs 2, 22 and 37 read `enabled = false`.
- Now: `LaunchFactory.launchWith(LaunchParams p, Choice c) payable` on the same factory, with `p.configId = 0` (anything else reverts `InvalidConfigId`). `Choice {address quote; uint8 epoch; uint8 shape; uint8 tier; uint8 window; int24 openTick; uint24 slackTicks; bytes32 ext}` (ABI `/docs/abis/LaunchFactory.json`). quote is the zero address for HYPE; ext must be zero.
- The terms book is the factory's `terms()` (live: 0xc2085DbDFf6b356ed3ACDe98348cf76b5f7A4cC3, ABI `/docs/abis/LaunchTerms.json`). Read `EPOCH()` (0 now; never hard-code), `menuOf(quote)` (opening tick, shape, tiers, windows), `tierIdOf`, `windowIdOf`, `predictToken(sender, salt, shapeId)` (replaces `predictTokenAddress` for these launches) and `preview(choice, supply, creator, feeRecipients)` (the terms, opening and seed it would land on; reverts where the launch would).
- Book errors: `OpeningMoved` (opening moved more than slackTicks; Montra's site sends 200, about 2%), `WrongEpoch`, `ShapeMoved`, `TierNotOffered`, `WindowNotOffered`, `SupplyNotOffered`, `NotListed`, `QuotePaused`, `QuoteRetired`, `BookPaused`, `UnknownExtension`. Factory: `ConfigDisabled`, `InvalidConfigId`, `ChoiceMismatch`, `LaunchesPaused`, `QuoteNotEnabled`.
- `TokenLaunched.configId` for a launch by choice is a key, not a row: `TERM_BASE | epoch<<24 | shape<<16 | tier<<8 | window`, at or over 2^40.
- LaunchParams unchanged: name, symbol, metadataURI; profile {logo, description, socials}; configId, supply, salt; feeRecipients[], feeShares[] (bps, sum 10000); firstBuyAmount, firstBuyMinOut; permit {deadline, v, r, s}. Value: `launchFee()` + first buy when paired with HYPE.
- **HYPE in the book (live chain, block 24049430, 2026-12-13):** shape 0, supply 1e9 to 1e15 whole tokens, opening tick 166400 (the old rows started at 169800; Montra can move openings for new launches). Tiers by id: 0 = 1%, 1 = 2%, 2 = 3% (floor 1.3%, protocol 0.4%, LP 0.5%: the same split as old config 2), 3 = 5%, 4 = 10%. Anti-snipe windows by id, all starting at 99%: 0 none, 1 = 5 s, 2 = 10 s, 3 = 30 s, 4 = 60 s, 5 = 300 s, 6 = 900 s, 7 = 1800 s. Graduation 28,200 ticks and LP line 49,600 ticks past the opening, as before. Same hook (`isKnownHook`), and the keeper's pinned code hashes still match.
- Quote assets: 54 in the book (2026-12-13), each with the same five tiers. Listed among them: HYPE, KNTQ, MONTRA, kHYPE, USDC, UBTC, UETH, USOL, EQ and Backed stock tokens, two 3x leveraged tokens, launches such as PURR and NEST, and the composites BEDROCK, MEGACAP, COMPUTE and ELON (MM, Montq, AI, AIB and HOPE are listed but paused). A token's quote is fixed for life; Montra's share of fees in a quote it does not recommend is not sold or used for buybacks.
- Whole supply seeded as one locked token-only position. Token has no owner, mint, tax, pause, blacklist.
- Anti-snipe: buys start up to 99% fee, falling linearly over 1-1800 s; sales and the creator's first buy exempt; premium goes to creator side. `LaunchLens.buyFeeSchedule`.
- Graduation 16.8x opening price (cosmetic). LP line 142.6x held 600 s turns on experimental LP fee.

### Builder code and pay
- ERC-8021 suffix after calldata (viem `dataSuffix`), code `^[a-z0-9][a-z0-9-]{2,31}$`, up to five codes. Or a registered launcher contract (then it is the creator and must pass fees and first buy to the user).
- Pay: 25% of the 0.4% protocol fee for 90 days per token; all builders capped at 6% of weekly protocol fees; weekly in HYPE; min 0.5 HYPE; identity checks above thresholds.
- **Self-dealing:** builder's own launches and linked addresses earn nothing. Trades by creator, fee recipients, launching wallet, anti-snipe buys and Montra contracts never count. A launch whose fees go to the builder is unpaid except a builder slot of at most 20% of the creator split. Montra can decline or end the programme on 14 days' notice.

### Fee routes and holder rewards
- Creator share: wallet, splitter (2-4 recipients, `deploySplitter`, `distribute()` open, `collect`, `rotate`), or holders (`address(1)` in feeRecipients).
- `lowerTotalFee`, `lockFee` only for single-address recipients; fees never raised. `updateRecipient` has no accept step.
- Creator fees wait in the hook: `LaunchHook.sweep(poolId)` (anyone), `claim(poolId, to)` (recipient), `harvestSeed(poolId)`.
- Holder rewards in the pair asset, streamed over 3600 s: `claimRewards()`, `claimRewards(to)`, `earned`, `pushRewards(address[])` (0.25% bounty).
- Native HYPE sent straight to a HYPE-paired launch token is paid to its holders in full at the next `distribute()`; sent to its splitter, it is split like fees. A launch cannot name another launch's token as recipient (fork, 2026-12-07).
- **Contracts are never pushed to; they must call `claimRewards()`.** Undeployed CREATE2 addresses count as wallets. Tokens held in any v4 pool (PoolManager) earn nothing [U intended]. HYPE-paired rewards arrive as native HYPE: receivers must accept it.

### Composites
- `CompositeFactory.create(name, symbol, assets[] ascending, units[], claimMask)`; 1-16 assets; units ≥ 1e6; 1e15 share-wei locked at 0xdEaD; reverts `RewardNotHeld` if a claim leg's reward token is not in the recipe (WHYPE for HYPE rewards). `isComposite`, `indexOf`, `count`.
- `mint(shares, to, maxIn[])` rounds up, harvests first, takes WHYPE. `redeem(shares, to, skipMask, minOut[])` rounds down, no harvest, never paused. `harvest(mask)` open, one failing leg reverts all. Views: previewMint, previewRedeem, assets, claimMask, wrapped.
- Zap V3: `zapIn(Buy)`, `zapOut(Sell)`, no fee, paths ≤ 3 pools. Struct fields as used by Montra's composites site (2026-12-07, worked on a fork): `contracts/test/fork/KraterSeasons.fork.t.sol`. Cannot trade a composite that is inside another. Quoting needs `eth_call` state overrides, which Montra's RPC refuses.
- Events: CompositeCreated, Minted, Redeemed, Harvested, ZappedIn, ZappedOut, SweepFailed.
- Frozen asset: set its bit in skipMask with minOut 0; slice forfeited to others. A reverting balanceOf breaks previews.
- No owner, fee, pause or upgrade. Recipes immutable. No audit. Rewards for unmarked assets are stranded (API flags `stranded`).
- Composite arbitrage is not a paid keeper job. Montra's treasury provides liquidity to its own composites' pools.

### Keepers
- Paid: `FeeMarket.take` / `RouteFiller.fill` hub sales (price decays from +3% to 1% under reference, 3% for memes/stocks); `pushRewards` 0.25% bounty (~78k gas + ~30k per wallet).
- Unpaid upkeep: sweep, collectProtocol, allocate, deliver, distribute, harvestSeed.
- Montra's own keeper competes on everything; first valid transaction wins.

### Uniswap v4
- Montra pools: fee `0x800000` (dynamic), tickSpacing 200, hook low bits `0x38EC`, empty hookData.
- `LaunchRouter.quoteExactIn(PoolKey, zeroForOne, amountIn)` via eth_call; `swapExactIn(ExactIn)`; or Universal Router V4_SWAP (deployed version needs `minHopPriceX36`).
- Reverts: PartialFillRejected, DonationsLocked, PastOpening.
- Lens: tokenView, poolView, feeBreakdown, graduationProgress, buyFeeSchedule, creatorClaimable, earnedMany, rewardView.
- Composite pools: standard hookless v4 vs HYPE, 0.30%, tick spacing 60 suggested. Site routes hookless 0.01/0.05/0.30/1% plus named hooks. Which pool is "main" [U].

### Indexing
- Trades from PoolManager `Swap` plus `FeeAccrued` (match by tx, pool, direction). Buyer cost = Swap quote amount + FeeAccrued.fee.
- API `https://api.montramarkets.xyz` (GET, no key, rate limited; SSE `/api/stream`; composites routes incl. `premiumBps` [U sign]).
- RPC `https://rpc.montramarkets.xyz`: no websockets/filters; 6000 weighted req/min; batches ≤ 50; log ranges 10k blocks (100k with contract + topic).

### Admin and risk
- Registry owned by a Governor Safe (2-of-3 per mYIELD page [U for all]). Factory is an upgradeable proxy, admin unnamed. Launches pausable. Multisig controls vault lanes, drip, taker, reporters; guardian can pause sales. Tokens and composites are admin-less clones.

## Elysium (researched 2026-12-06)

Sources: elysium.kinetiq.xyz docs (building, contract addresses, blocks/fees/ordering, security/DA, bridging, HyperCore market data, trading on HyperCore, connecting), Chainstack, Dwellir, Alchemy, QuickNode, Kann Audits, Uniswap deployments. [U] = unverified.

### Status
HyperCore read precompile and ElysiumCoreWriter were due around 2026-12-07; not confirmed live, no addresses or ABIs published. Re-check before any HyperCore work. Checked 2026-12-09: the contract-addresses page lists no HyperCore read or CoreWriter address, and a call to 0x...0800 on the live RPC still returns empty code.

### Deploying
- Stock ArbOS 61. Solidity/Vyper unchanged; Foundry, Hardhat, viem, ethers work.
- Define chains 99901 (mainnet) and 99801 (testnet) yourself; viem's `elysiumTestnet` is Vulcan Forged (1338).
- Verify on Blockscout: `forge verify-contract --verifier blockscout` against `elysium.kinetiq.xyz/api`.
- Unsupported: blob txs; HyperEVM precompiles (0x800…) and CoreWriter (0x3333…) return empty and break decoding; `trace_*` (use `debug_*`). Plain transfer gas ≈ 21,140.

| Contract | Address |
|---|---|
| WHYPE | 0xbA876237B0F021A6c6D852d6c26E107997cC5E81 |
| USDC | 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65 |
| Multicall3 | 0xcA11bde05977b3631167028862bE2a173976CA11 |
| Permit2 | 0x000000000022D473030F116dDEE9F6B43aC78BA3 |
| CreateX | 0xba5Ed099633D3B313e4D5F7bdc1305d3c28ba5Ed |
| Uniswap v4 PoolManager | 0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1 |
| v4 PositionManager | 0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518 |
| v4 Quoter | 0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5 |
| v4 StateView | 0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE |
| Universal Router 2.2.0 | 0x1B341FDD55d56F8E08409A2C25DDFad93Eb03C1a |

Safe 1.3.0 is deployed. From Kinetiq's contract-addresses page, each confirmed to have code on chain on 2026-12-09 (SafeL2 reports `VERSION()` = "1.3.0"). Kinetiq says to deploy a Safe behind **SafeL2**:

| Safe contract | Address |
|---|---|
| SafeL2 (use this one) | 0x3E5c63644E683549055b9Be8653de26E0B4CD36E |
| Safe singleton | 0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552 |
| Proxy factory | 0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2 |
| MultiSend | 0xA238CBeb142c10Ef7Ad8442C6D1f9E89e07e7761 |
| Fallback handler | 0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4 |

Re-verify every address against its official source before use.

### Testnet (chain 99801), checked 2026-12-09
- RPC `https://testnet-rpc.elysium.kinetiq.xyz` (public, shared, not for production; answered: chain 99801, block about 35.2 million, same Nitro build as mainnet). Alchemy testnet endpoint needs a key. Explorer `https://testnet.elysium.kinetiq.xyz/explorer` (opened in the browser pane 2026-12-09: blocks, transactions and HyperEVM deposits, no faucet link on it; a plain fetch gets HTTP 429). The docs page gives `https://elysium.kinetiq.xyz/testnet-explorer`, which we did not open. Settles to HyperEVM testnet (998). Kinetiq says "same stack as mainnet; only the endpoints and deployed addresses differ".
- **Faucet (found 2026-12-09, in the explorer's menu):** `https://testnet.elysium.kinetiq.xyz/faucet`. It asks you to connect a wallet and gives testnet HYPE for gas; it also links Quicknode's HyperEVM testnet faucet (`https://faucet.quicknode.com/hyperliquid/testnet`, to bridge HYPE in) and Hyperliquid's testnet drip for mock USDC. The docs pages do not mention it. **No testnet addresses are published.** Probed the mainnet addresses on the testnet RPC: Multicall3, Permit2, CreateX and the Safe 1.3.0 contracts (SafeL2, singleton, proxy factory) **have code at the mainnet addresses**. WHYPE, USDC, Uniswap v4 (PoolManager, PositionManager, Quoter, StateView, UniversalRouter) and Montra's registry **have no code there**.
- So the Krater contracts and the site cannot run on the testnet as they are: they need Uniswap v4 pools and Montra. Use the mainnet fork for those tests. The testnet is useful for the Safe (a practice multisig before the real one) and for anything that needs only Multicall3, Permit2 or CreateX.
- Fork it for read-only work: `anvil --fork-url https://testnet-rpc.elysium.kinetiq.xyz --chain-id 99801 --port 8547`, then `cast rpc anvil_mine --rpc-url http://127.0.0.1:8547` once. The keeper defines the chain as `elysiumTestnetChain` (`keeper/src/chains.ts`); Foundry has the alias `elysium_testnet` in `contracts/foundry.toml`.

### Blocks, fees, ordering
- Target 100-200 ms blocks, 300 Mgas/s. Fees in HYPE, low.
- One sequencer (Conduit), priority-fee ordering, no public mempool. Keeper lane and Timeboost will change ordering later.
- Delayed inbox on HyperEVM allows forced inclusion; transactions there are visible early (about a quarter of observed sandwiches came via it).
- `block.number` is an approximate HyperEVM height: use `ArbSys(100).arbBlockNumber()`. Timestamps repeat across blocks. 10k-block log ranges cover minutes.
- Receipts ~300 ms; safe/finalized lag up to ~15 min. Withdrawals to HyperEVM: about a day per Montra docs; other sources say up to 5.5 days [U].

### Bridging
- HYPE moves 1:1 natively. Canonical ERC-20 route via Arbitrum gateways (auto-deploy on first deposit; gateway assignment permanent).
- Mirror route for Elysium-native tokens: `ElysiumBridgeFactory.createL2Wallet(token)`, then `ElysiumMirrorFactory.createAndRegisterL1Mirror(...)` on HyperEVM. Name/symbol/decimals are the pairing key; resolve with `expectedL1Mirror(token)`. Keep token metadata immutable.
- HyperCore route via `HyperCoreDepositWallet` (factory on HyperEVM `0x9aD2639eB48FD7dd0f6F310F04aF5A9f7937cf6c`); spot deployment needs a ticker auction.
- No fee-on-transfer or rebasing tokens on any route. Retryables can expire. Look-alike tokens exist.

### HyperCore (when live)
- Read precompile: books, oracle/mark/spot prices, balances, positions, depth and slippage aggregates; 150-350 ms old; sequencer-attested, enforce max age.
- Write: bind a HyperCore account on ElysiumCoreWriter, name a registrar (Kinetiq's or your own keeper), approve a trade-only agent, emit intents; optional callbacks paid from a HYPE escrow; idempotent by nonce; nothing atomic across layers.

### Incentives
- 25% of sequencer revenue to builders whose apps drive blockspace; measurement and claiming not published (ask in the Elysium Ecosystem Builders Telegram).
- Alchemy: up to $10k credits for 90 days. No grants found.

### Infra
- RPCs: public `https://rpc.elysium.kinetiq.xyz`, Alchemy (recommended; debug, bundler, gas manager, webhooks; no trace), Chainstack, others.
- Indexers: Goldsky, Envio, Allium, Substreams, GoldRush, Codex, Bitquery.
- Oracles: none. Use time-weighted pool prices until the precompile ships.
- AA: Pimlico (EntryPoint v0.6-v0.8, EIP-7702). Multisig: Safe, Palmera.
- Audit firms listed: Cantina, Pashov Audit Group, Zero Cool.

### Trust model
Single sequencer; permissioned validation (BoLD planned); DA committee size disputed (possibly one server at launch); upgrade keys and timelocks undocumented; bridge contracts upgradeable.

## Our code and site

### Open points in the code
**Zap code check (2026-12-11).** Montra's build guide (https://composites.montramarkets.xyz/docs/build) was compared with our code by reading it. The one gap found, no saved fingerprint for the zap, is closed in the pour bot (`assertZapCode`, pin in `keeper/src/codehashes.ts`): other code means an alert and no sale. Unit tests, the bot's fork test and a `security-auditor` review (nothing above low) were done. Left open: the check runs when the bot plans, while `PourFiller` reads the zap from the registry again at execution, so recheck before any live send; a future proxy zap would also need its proxy slots checked (today's zap has none); a changed zap is only noticed during a sale.

**Basket check before naming it (2026-12-11).** `npm run preflight -- --target rpc --basket 0x...` in `keeper/` (read-only): two prices per part (our pools and HyperCore's public API), what each pool takes within 5%, and a first price or a refusal. Unit tests pass; tried live on ELON and MEGACAP (sources within about 1%) and on COMPUTE (within about 2.2%). Tokens sold through Nest USDC pools are priced with the website's method, moved to `keeper/src/usdc-pools.ts` so there is one copy; the check also quotes buying through them, warns about them, and refuses one with no second price. A `security-auditor` review (static, not an audit) found the buying quotes were never compared and thin pools or failed lookups still passed; all five findings are fixed with tests. Not stopped on purpose: a "low" confidence quote, since the minimum pool depth is a founder choice. The fixes were not re-reviewed; no fork test (a fork cannot copy HyperCore); the 3% gap limit and book limits are placeholders the founder has not chosen; slow on baskets with many tokens.

**Collateral and lending are now planned (founder, 2026-12-11).** Steps C1 to C3 in `KRATER.md`, the founder's version rather than the research's. C1 has its share-value contract (`contracts/src/CompositeValuer.sol`: unit and fork tests, two internal reviews, not deployed, not audited). It has no price source to read. The exit depth panel is built (`web/src/server/depth.ts`, `web/src/live/depth-panel.js`): one internal review, its fixes not re-reviewed, production build passed before the push, not live. It takes 15% of the site's chain-request limit (the baskets, launches and rest shares each went down), and five baskets do not all fit in one quarter hour, so a later one can show "used up its chain reads" for a while. The founder said not to build the HyperCore adapter yet. The founder's next plan is in `KRATER.md` (work on part of it starts 2026-12-12).

**Still open in the code:** the launch-form wording and unmarked pretend wallet (skipped by request); a nonce-based script rule before any wallet; the two EQTSLA-sensitive launcher fork tests only pass at the pinned block; HyperCore price reads are not live (second price source for the one-pool baskets); the saved-events file is never pruned.

### Website hosting (set up 2026-12-07)

- Founder decision: the site is **not public yet**, only for the team.
- Vercel project `krater` (account `mcnuttjordan561-2288`, Hobby plan). Vercel Authentication covers **all** deployments, custom domain included. Do not turn it off without the founder's say.
- `usekrater.xyz` and `www.usekrater.xyz`. Registrar and DNS: GoDaddy. Records: `@` A `216.198.79.1` and `64.29.17.1`; `www` CNAME `5c28bbce67262960.vercel-dns-017.com`.
- Live version: `0cecc2c` or later (the new Home page, merged 2026-12-07). Vercel reports it ready, and signed-out visitors get the login on every address of the project. The first site (`20efa9e`) is archived as the git tag `archive/first-site`. Connected to GitHub `jordan-wq/krater` at the founder's request (production branch `main`). The project's root directory is `web`, so a manual `vercel deploy --prod` must run from the repo root, not from `web/`. A push or merge to `main` that builds replaces the live site; pushes to other branches get previews behind the same login.
- Checked 2026-12-07: signed in, `/`, `/explore`, `/launch` and `/risks` load; signed out, the three addresses redirect to the Vercel login.
- **How live figures came to Vercel (2026-12-07; the speeds here are from before the speed work below).** The build now makes the file lists Vercel needs, and the last basket reading is kept in Vercel's shared cache (new package `@vercel/functions`, pinned to 3.4.3). Checked on the preview https://krater-8ja5n7cq4-mcnuttjordan561-2288.vercel.app: the first basket read took 44 seconds (Vercel allows 300), later ones about a second or less, a refresh finished after the visitor had their answer, and signed-out visitors get the login. The endpoints and page addresses were checked there; Home and Explore were looked at in a browser from a local build. Why it is slow: of about 55 seconds, 17 are checks that the Montra contracts are the real ones and the rest is the free node's limit (about 25 calls in a burst; asking faster gets refused). The last reading is now kept between versions of the site for 7 days and shown at once, marked old, while a new one is read. A node with an API key would shorten the read itself (`KRATER_RPC_URL`; founder's call). COMPUTE showed no total value because EQANT and EQMU had no price. Launch history still needs a small database before `KRATER_LAUNCHERS` is set there (`web/README.md`, "Before putting it online"). Founder's call.
- Before going public: Vercel's Hobby plan is for non-commercial use, so check whether Krater needs Pro.

### Website review (2026-12-07, paused by the founder to commit)

Three reviews inside the project (security, bug testing, code) of `web/src/server`, `web/src/live` and `web/app/api`. The fixes have **not** had a second look.

Fixed:
- Visitors can no longer use up the chain reads by opening many list pages: each launch is read once and shared, and each kind of read has its own limit.
- One launch that cannot be read leaves a gap instead of taking the list down.
- Flooding a pot with tiny or empty events can no longer break the list, grow the file without end or push eruptions out of the history.
- A restarted test chain no longer leaves launches that do not exist. A second node cannot change the saved history, and is asked which chain it is on first.
- During an outage a new launch is no longer called "not a Krater launch". A hanging node no longer holds a page when there is an older answer.
- "May be spent now" is 0 while payouts cannot happen. The basket cache setting works. A bad setting no longer crashes the basket addresses. Error texts no longer show node addresses.

Done 2026-12-09 (checked in a local build; not independently reviewed): items 1, 2, 4, 5, 6, 7 (partly) and 8 (partly) of the earlier list.
- Old figures: a good answer older than three poll periods with nothing newer is shown as old, and a tab coming back redraws at once (`web/src/live/store.js`).
- Risks page: removed the claims the site did not meet (three confirmations, countdown/volume wording, "Who holds shares" breakdown, country reminder); the large-holder risk now says it cannot be prevented.
- Basket tables show a short address under each token and "Not a featured token" for tokens we do not know. "Not every token has a price" and "Not read" were reworded.
- Explore: the made-up kraters stay hidden while another page of launches loads.
- **Scripts rule (partly):** `next.config.ts` now allows scripts, connections, images and fonts only from the site itself (checked: home, Explore and a basket page load, no violations). It still has `'unsafe-inline'` for scripts, so it does **not** stop an injected inline script. **Before a wallet is added, replace it with a per-visit code (nonce) set in middleware.**
- Tests: `web/test/live-store.test.ts` (4 tests) covers the store. `views.js`, `live.js` and the other live files still have none.
- Left out on purpose (founder, 2026-12-09): the "Launched ... on Krater" text and the unmarked pretend wallet in the launch form.

### Speed, then more tokens (founder started the speed work on 2026-12-07)

The founder wants speed first, then more tokens such as Amazon.
1. A node with an API key: done. The founder's Alchemy address (free plan) is in Vercel as the secret `KRATER_RPC_URL`, and the public node as `KRATER_RPC_FALLBACK_URL`, for Production and Preview (2026-12-07). The address never goes in the repo. The key was pasted in a chat; the founder chose to keep it.
2. **Done, live, not independently reviewed:** bundled pool reads (Multicall3, accepted only if its code hash is the published one), prices every 3 seconds at one block for the whole site, slow checks every 10 minutes, baskets shown one by one, contract checks side by side (`concurrency` in `keeper/src/registry.ts`, default 1, so the keeper behaves as before). Measured once on the public node with nothing saved: first basket after about 20 seconds, all four after about 30 (about 57 before). On Alchemy from the founder's computer, two runs: about 9 and 15 seconds, no refusals. Tests: website 69 passed and 3 skipped, keeper 169 passed and 20 skipped. Checked on the private preview of `36b4702` (https://krater-jtcd64ld6-mcnuttjordan561-2288.vercel.app): the first answer, with two baskets, took 2.6 seconds, all four were there within about 6, and later answers took 0.1 to 0.2 seconds. Some price updates took 6 seconds instead of 3 there; the fix (`PRICES_EARLY_MS` in `web/src/server/baskets.ts`) is in the commit after it. Not tried since: a local fork with launches. How it works: `web/README.md`.
3. A small database filled by a background reader. Pages then never wait for the chain, and it is also what launch history needs on Vercel.
4. More baskets on the site: Montra's factory now counts 33, our snapshot has 27. Make a new snapshot. All of them on the free node would be far too slow, so after 1 to 3.
5. More tokens for launches. Read on 2026-12-07 (block 19539367): EQAMZN, EQAAPL, EQGOOG, EQMETA and EQMSFT have a plain 0.3% HYPE pool with **no liquidity at the current price**; EQMU, EQNVDA and EQANT have no usable HYPE pool. (They do have USDC pools with a hook, found on 2026-12-08, but the launcher cannot use those.) The launcher needs a pool that takes a 10 HYPE buy within about 5%. No contract change is needed once a pool is deep enough: the list is set when the launcher is deployed. Ask Montra how these tokens are bought today and whether pools are planned.

### What the Nest hooks are (read on chain 2026-12-08, block ~20.6M; no source code was available, so this is from storage and calls only)

- Each USDC-pool hook is a tiny proxy (same 203 bytes of code in all eight we looked at) that forwards to an implementation set in the standard EIP-1967 slot. It is a UUPS contract (it has `upgradeToAndCall`) managed by OpenZeppelin `AccessManaged`; its `authority()` is `0x7ea6ecbb533cb34aca1ca427cf60bf05caa3e8cb` (checked for EQANT and EQNVDA only).
- **It can be changed.** Role 4 in that access manager may call `upgradeToAndCall`. Today one holder has it: `0xeaf38993240ab0a5d4823eb8410bd11bb6c23ca5`, a plain wallet (no code), with **no execution delay**. An earlier holder (`0xfd93...cb06`) was revoked at block 7593953. So one key can swap the hook's code at once. Not checked: who holds the admin role (0), and the guardian role (2). The 86,400 s delay seen is the target admin delay (changing which role may call what), not a delay on upgrades.
- **Seven hooks share one implementation, EQNVDA's does not.** EQANT, EQMU, EQMSFT, EQGOOG, EQMETA, EQAMZN and the eighth listed hook point to `0xbb17...2ddf` (20,403 bytes). EQNVDA's hook `0x005a...bde3` points to `0x6dbc540577afc158c6f7759f5016088b9d00d565` (14,093 bytes). The function lists are almost the same (the shared one has one extra selector, `0x8c8b5709`, unknown). Earlier notes said the EQNVDA hook has "exactly the same code": true for the proxy, **not** for what it runs. Treat EQNVDA as less established.
- What this means for the price: the "one pool, code by others" warning is right and now has a reason. The existing guard still holds in part: a quote counts only if within 5% of the pool's own price kept by Uniswap's contract, which the hook cannot change on its own. Not a replacement for a second source.

### E2: done and left

- Done: `contracts/src/KraterPot.sol`. Test counts are under E3.
- Second review: no new critical or high problem, three fixes only partial. Details, known limits and launcher rules are in ADR 0006.
- Guard-removal check on the final pot: 100 changes, tests without the fork missed 3. Two overlap with other checks (a hook check, and a failed-tip check plain wallets should never trigger). A fork test covers the third, rounding of feed amounts.
- Added later: a frozen or broken token no longer has to lock the money. Reviewed twice; only low points are left (ADR 0006, "Frozen tokens"). 270 bytes of room are left in the contract.

### E3: done and left

- Done: `contracts/src/KraterLauncher.sol`. At fork block 18668106 all 141 contract tests passed (80 unit and invariant, 61 fork).
- **Fork block must be pinned to 18668106 (checked 2026-12-08, no contract changes).** At the live chain (block 20598602) the same two tests, `attack_launchAtAPushedUpPrice` and `oneHonestReadingAnHourIsEnough`, fail with `PoolTooThin(EQTSLA)` on their *control* launch: the EQTSLA pool is now too shallow for a 20 HYPE, 70%-EQTSLA basket, so it is a market change, not a test bug, and a bigger push would not help. Pinned: 220 passed, 0 failed, 0 skipped (all suites, `--isolate`). The launcher's EQTSLA listing should be re-checked before any deploy (see item 5 under speed work).
- Guard-removal check on the launcher: 70 protections or steps changed one at a time. The tests missed 1, which a corrected test now catches.
- Three review rounds inside the project. The last confirmed the final price rule. Findings and what stays open are in the launcher design.
- **Most important open point:** the "locked" seed is only protected against a creator trading part of it back if independent people record prices. Two recorders at random times are a condition for deployment, and the page must show real current values, not the seed. Details: the launcher design.
- Left for later stages: recorders and keepers (E5), the web page (E4), a deploy script, checking the token list and Elysium's gas limit per transaction again before deploying.

### Own reader, steps 1 to 3 (2026-12-09)

`keeper/src/event-sync.ts` saves chain events with a cursor, reorg detection, gap reporting and a flood limit. `keeper/src/event-store-sqlite.ts` keeps them in a SQLite file (Node's built-in `node:sqlite`). `web/src/server/basket-events.ts` saves the five baskets' trades, mints and redeems. On the fork the saved copy equals the live history exactly (348 items). Tests: 13 + 11 in `keeper/test`, one fork test in `web/test/fork`. **Not used by the website yet**, no outside review; reorg and a killed job are not tried on a fork. **Step 3 is built and off by default:** set `KRATER_EVENTS_DB` and run `npm run sync-events` in `web/`; history answers then come from the file when it is fresh and complete, else from the chain. The file is never pruned. The script has not been run to completion on a fork. Next: step 4, where it runs (founder's call). The database and host are still the founder's call; `node:sqlite` needs a recent Node, and Vercel's is unchecked.

### Alchemy credits (2026-12-09)

The founder applied to Alchemy's Elysium credit program on 2026-12-09 (up to $10,000, approval is Alchemy's call, answer expected within about 5 business days). Draft text: `docs/archive/ALCHEMY_APPLICATION.md`. The usage estimate given was rough: about 8 million requests a month now, 20 to 30 million at launch scale (not measured). **Result (founder, in chat): credits received.** Amount and terms not recorded; `docs/archive/FEATURE_OPPORTUNITIES.md` not updated yet.

### Launcher facts (fork, block 18668106)

- Launches took 9.5M to 11.4M gas, pot included. Seeds of 4, 10 and 20 HYPE were tested through to payouts on both sides, the 10 HYPE one with all 8 assets. Payouts after larger launches are untested.
- Listed tokens: EQTSLA, EQSPCX, wNVDAx, wSPYx, wQQQx, KNTQ. Other stock tokens in Montra's baskets have no direct HYPE pool, so the pot cannot buy them. About 90 HYPE buys out the EQTSLA pool.
- The 2% limit makes feeds slow on small baskets: a 4 HYPE seed allowed about 0.04 HYPE at once.

### Secrets and copying (checked 2026-12-07)

- A pattern search of all git history and the browser files found no keys or passwords. The repository is private and only the founder has access. Not a full security audit.
- `LICENSE` says all rights reserved, in the name "Krater". **For the lawyer:** the legal owner's name and the wording.
- The Vercel project has one "automation bypass" secret (made 2026-12-07, not in git) that skips the login. The founder was told to delete it if unused.
- Search engines are asked not to list the site (`allowSearchEngines` in `web/src/site.js`).

### Market notes (2026-12-06)

- Montra announced a $10,000 competition for Composite builders. Rules and deadline were not published.
- Montra's site showed a pool for only 4 baskets: COMPUTE, ELON, MEGACAP, BEDROCK.

### Running things

- Foundry is in `~/.foundry/bin` (`/c/Users/mcnut/.foundry/bin` in Git Bash); add it to PATH.
- Fork: `anvil --fork-url https://rpc.elysium.kinetiq.xyz --fork-block-number 18668106 --chain-id 99901 --port 8546` (pin the block, see E3), then `cast rpc anvil_mine --rpc-url http://127.0.0.1:8546` once, or every call fails with "Excess blob gas not set".
- Testnet (checked 2026-12-09): chain 99801 is up at `https://testnet-rpc.elysium.kinetiq.xyz`, no addresses published (faucet: see "Testnet" above). Multicall3, Permit2, CreateX and Safe 1.3.0 exist at the mainnet addresses; Uniswap v4, WHYPE, USDC and Montra do not exist there, so our contracts and the site cannot run on it. Details, fork command and Foundry alias `elysium_testnet`: "Testnet" above. Useful for a practice Safe. Nothing is deployed there.
- Contracts: from `contracts/`, `ELYSIUM_FORK=true forge test --isolate`. `lib/forge-std` is git-ignored; see `contracts/README.md`.
- Keeper: from `keeper/`, `npx vitest run`.
- Website: from `web/`, `npm test`, `npm run typecheck`, `npm run build`, `npm start`. The website reuses `keeper/src`.

## Prior art (researched 2026-12-06)

Mostly from READMEs and project sites, not code review. Nothing here is audited.

| Project | What it does | Licence | Reuse? |
|---|---|---|---|
| [Troy Protocol](https://github.com/troy-protocol/troy-protocol) | v4 hooks (Hermes gap-closing, Poseidon oracle pricing), PriceHistory TWAP store, TroyGate, Mandate agent accounts, read-only MCP | BUSL-1.1 (interfaces MIT) | Ideas only; interfaces OK |
| [Liquid Reserve](https://github.com/packrvnner/liquid-reserve) | Locked reserve, fee splitter, hookless v4 vaults, 30-min TWAP oracle, 48h timelock | MIT | Yes, with review |
| [Limits](https://github.com/patrick734/Limits) | Limit/stop orders on Montra coins with fill bounties; fork tests | None shown | Ideas only |
| [backend-random](https://github.com/0xtrend/backend-random) | Creator-fee splitter, prize pool with guardian veto, capped operator | None stated | Ideas only |
| [CorePad](https://github.com/CorePad-team/corepad-contracts) | Testnet launchpad graduating to HyperCore; invariant and mutation tests | Not stated | Ideas only |
| [Isle](https://github.com/isle-cli/isle) | CLI + MCP for Montra launches: registry by name, chain check, isKnownHook, configs from chain, ERC-8021 code, spend cap | MIT | Best reference for Montra access |
| [montra-launcher](https://github.com/blockfile/montra-launcher) | Launch console with first buy; DRY_RUN default; keystore | Not stated | Ideas only |
| [hyper-evm-lib](https://github.com/hyperliquid-dev/hyper-evm-lib) | HyperEVM CoreWriter/precompile helpers and simulator | MIT | Not confirmed for Elysium |

Not read (rate-limited): montra-strategy, cerberus, Stakepool, Gate, moontra, EYLMM, MontraID. None of the read repos call Composites, `claimRewards` or harvest: get those ABIs from Montra.

### Arca (arcaindex.xyz, read 2026-12-07)
Closest to the KRATER season plan. Everything here is what its own site says; nothing was checked on chain.
- ARCA trades on Montra. Creator fees are claimed each round (about hourly): 90% buys ten tokenized US stocks on Solana, 9% buys back and burns ARCA, 1% gas.
- Receipt tokens for the stocks are minted on Elysium and sent to top holders by balance and time held. Receipts can be sent back for HYPE. 6 rounds and about $6,400 delivered at that time.
- Difference from our design: a dev wallet claims the fees and the stocks sit in a Solana vault. Ours has a contract nobody can withdraw from in place of the wallet, and a Montra basket that people can redeem themselves. Ours is not deployed.
- Same aim as ours: people only hold and are sent assets. So our differences are who holds the money, how the buying price is set and what can be checked (ADR 0007).

### Patterns to reuse
- Resolve contracts by name from the registry at startup; check chain id 99901 and that the registry has code; allow only `isKnownHook` pools; read configs from chain.
- Builder code as ERC-8021 suffix.
- Contract as fee recipient with an open `claim()` and fixed payouts; `owed` balances for recipients that can't receive HYPE.
- Fixed, capped fee splits; fee increases delayed, cuts immediate.
- Keepers: permissionless bounty in the call; `check`/`quote` views simulated with eth_call; bot passes the price it saw and reverts on drift; per-call and daily caps; DRY_RUN and run-once modes; guardian that can only pause; one nonce manager per wallet.
- Own pools beside Montra's pool, not wrapping its hook.
- Agents: owner-set allowlists and caps; agent cannot withdraw; MCP read-only or spend-capped.
- Tests: unit vs fork split; fork tests on live Montra pools; invariants and mutation tests; audit PoCs kept as regression tests.
- Deploys: dry run, `CONFIRM=yes`, frozen compiler inputs, tx records, Sourcify/Blockscout verification.

### Pitfalls
- Montra pools reject partial fills (`PartialFillRejected`); size arbitrage accordingly.
- Small pools are cheap to move; never a sole price source.
- Stale oracle reads can return 0.
- Target+selector allowlists don't check arguments; pin recipients.
- Rate limits: Montra RPC ~20 sends/min per IP, 10 per account; Elysium public RPC batches ≤ 4.
- `firstBuyMinOut = 0` means no slippage floor.
- Verified source can be older than repo code.

## Threat model (first draft)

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

## Open questions (ask; never guess)

### For Montra (blocks Phases 1-2)
1. If Forge launches send a fee slot over 20% to a Krater-controlled community treasury, is the builder share void? What counts as a "linked address"?
2. How does launcher-contract registration work, and can one launcher serve several Krater products?
3. Is a token launched through Forge, where Krater is not the creator, still Krater's "own launch"?
4. Current `launchFee()` and factory deployment block? Will addresses be published as static values?
5. Factory proxy admin, timelock, hook owner and guardian powers?
6. Are launch tokens in other v4 pools meant to forfeit rewards? Could a whitelisted claimer be added?
7. Which composite pool counts as "main" in the API? Can a Krater pool be listed? What is the `premiumBps` sign?
8. Is there a Composites builder competition, and its rules? Any keeper support or grants for composite arbitrage, compounding or rebalancing?
9. Will Montra add treasury liquidity to Krater's composite pools?
10. Audits and licences planned for Launch and Composites? SDK timing?
11. Will Montra's RPC support eth_call state overrides?
12. Any plans for managed or rebalancing composites (to avoid competing)?
13. Rules for AI-agent launches?

#### Phase 0 findings (2026-12-06, see docs/gates/phase-0.md)
- Q7/Q9 context: 19 of 27 composites already have a hookless native-HYPE, 0.30%, tick-spacing-60 v4 pool; 10 hold liquidity. Who created and funds them? Is Krater expected to add pools or only trade them?
- Q11: Kinetiq's public RPC accepted an `eth_call` balance override; Montra's RPC not retested.

#### Montra API check (2026-12-06, `GET /api/composites`, comparison only, never for addresses)
- The API's `pool.poolId` matched our computed hookless native-HYPE 0.30% id for all 16 snapshot composites it gave a pool for; none differed. It listed 20 composites, one of them not in our snapshot (KAEL, a second one).
- `premiumBps` negative means pool price below Montra's value (checked on COMPUTE: 0.756361 vs 0.759068 = -36).
- Only 4 pools showed meaningful depth (COMPUTE, ELON, MEGACAP, BEDROCK, all `byMontra`: about 20-25 HYPE depth, 53-83 HYPE 24h volume, -29 to -64 bps). Single reading, not a trend.
- Montra reports no unpriced assets, including stock tokens we cannot price. Ask what source it uses (responses carry a `hypercore` value for at least one composite).

#### Montra website check (2026-12-06)
- The site shows a pool for only 4 composites (COMPUTE, ELON, MEGACAP, BEDROCK) and "No pool" for the rest, although empty v4 pools exist for others. This replaces the earlier "19 of 27 have a pool" as the working view. Pool ids: `deployments/montra-site-pools.2026-12-06.json`.
- The site shows each asset's price route. EQANT and EQMU go through Ramses CL and Nest pools, which the keeper and executor do not support. The website does show their prices since 2026-12-08: the Nest pools are inside Uniswap's own PoolManager (`web/src/server/usdc-pools.ts`). Open: who can change Nest's hook code. Founder decision: whether to add venues whose addresses are not in the registry, Kinetiq or Uniswap lists.
- Other contracts already mint-and-sell and buy-and-redeem atomically on these pools (seen in the activity list; 2 transactions checked on chain).

### For Kinetiq
1. HyperCore upgrade date; where addresses, ABIs and gas schedule will be published.
2. Keeper-lane limits, registrar pricing and SLA.
3. Mainnet challenge period and force-inclusion delay.
4. DA committee size; who holds upgrade keys; timelocks.
5. How the 25% builder share is measured, paid and claimed; do keeper transactions count?
6. Keeper lane and Timeboost effects on arbitrage ordering.
7. Can a contract own a HyperCore account?
8. Oracle plans before the precompile.

Also to ask Montra: confirm the `Minted` and `Redeemed` event parameters, the holder-rewards route, whether pools are planned for the stock tokens, and what mYIELD is. The founder's own open decisions are in `NOW.md`.
