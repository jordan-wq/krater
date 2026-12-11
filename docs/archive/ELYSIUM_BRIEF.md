# Elysium builder brief (researched 2026-12-06)

Sources: elysium.kinetiq.xyz docs (building, contract addresses, blocks/fees/ordering, security/DA, bridging, HyperCore market data, trading on HyperCore, connecting), Chainstack, Dwellir, Alchemy, QuickNode, Kann Audits, Uniswap deployments. [U] = unverified.

## Status
HyperCore read precompile and ElysiumCoreWriter were due around 2026-12-07; not confirmed live, no addresses or ABIs published. Re-check before any HyperCore work. Checked 2026-12-09: the contract-addresses page lists no HyperCore read or CoreWriter address, and a call to 0x...0800 on the live RPC still returns empty code.

## Deploying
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

## Testnet (chain 99801), checked 2026-12-09
- RPC `https://testnet-rpc.elysium.kinetiq.xyz` (public, shared, not for production; answered: chain 99801, block about 35.2 million, same Nitro build as mainnet). Alchemy testnet endpoint needs a key. Explorer `https://testnet.elysium.kinetiq.xyz/explorer` (opened in the browser pane 2026-12-09: blocks, transactions and HyperEVM deposits, no faucet link on it; a plain fetch gets HTTP 429). The docs page gives `https://elysium.kinetiq.xyz/testnet-explorer`, which we did not open. Settles to HyperEVM testnet (998). Kinetiq says "same stack as mainnet; only the endpoints and deployed addresses differ".
- **Faucet (found 2026-12-09, in the explorer's menu):** `https://testnet.elysium.kinetiq.xyz/faucet`. It asks you to connect a wallet and gives testnet HYPE for gas; it also links Quicknode's HyperEVM testnet faucet (`https://faucet.quicknode.com/hyperliquid/testnet`, to bridge HYPE in) and Hyperliquid's testnet drip for mock USDC. The docs pages do not mention it. **No testnet addresses are published.** Probed the mainnet addresses on the testnet RPC: Multicall3, Permit2, CreateX and the Safe 1.3.0 contracts (SafeL2, singleton, proxy factory) **have code at the mainnet addresses**. WHYPE, USDC, Uniswap v4 (PoolManager, PositionManager, Quoter, StateView, UniversalRouter) and Montra's registry **have no code there**.
- So the Krater contracts and the site cannot run on the testnet as they are: they need Uniswap v4 pools and Montra. Use the mainnet fork for those tests. The testnet is useful for the Safe (a practice multisig before the real one) and for anything that needs only Multicall3, Permit2 or CreateX.
- Fork it for read-only work: `anvil --fork-url https://testnet-rpc.elysium.kinetiq.xyz --chain-id 99801 --port 8547`, then `cast rpc anvil_mine --rpc-url http://127.0.0.1:8547` once. The keeper defines the chain as `elysiumTestnetChain` (`keeper/src/chains.ts`); Foundry has the alias `elysium_testnet` in `contracts/foundry.toml`.

## Blocks, fees, ordering
- Target 100-200 ms blocks, 300 Mgas/s. Fees in HYPE, low.
- One sequencer (Conduit), priority-fee ordering, no public mempool. Keeper lane and Timeboost will change ordering later.
- Delayed inbox on HyperEVM allows forced inclusion; transactions there are visible early (about a quarter of observed sandwiches came via it).
- `block.number` is an approximate HyperEVM height: use `ArbSys(100).arbBlockNumber()`. Timestamps repeat across blocks. 10k-block log ranges cover minutes.
- Receipts ~300 ms; safe/finalized lag up to ~15 min. Withdrawals to HyperEVM: about a day per Montra docs; other sources say up to 5.5 days [U].

## Bridging
- HYPE moves 1:1 natively. Canonical ERC-20 route via Arbitrum gateways (auto-deploy on first deposit; gateway assignment permanent).
- Mirror route for Elysium-native tokens: `ElysiumBridgeFactory.createL2Wallet(token)`, then `ElysiumMirrorFactory.createAndRegisterL1Mirror(...)` on HyperEVM. Name/symbol/decimals are the pairing key; resolve with `expectedL1Mirror(token)`. Keep token metadata immutable.
- HyperCore route via `HyperCoreDepositWallet` (factory on HyperEVM `0x9aD2639eB48FD7dd0f6F310F04aF5A9f7937cf6c`); spot deployment needs a ticker auction.
- No fee-on-transfer or rebasing tokens on any route. Retryables can expire. Look-alike tokens exist.

## HyperCore (when live)
- Read precompile: books, oracle/mark/spot prices, balances, positions, depth and slippage aggregates; 150-350 ms old; sequencer-attested, enforce max age.
- Write: bind a HyperCore account on ElysiumCoreWriter, name a registrar (Kinetiq's or your own keeper), approve a trade-only agent, emit intents; optional callbacks paid from a HYPE escrow; idempotent by nonce; nothing atomic across layers.

## Incentives
- 25% of sequencer revenue to builders whose apps drive blockspace; measurement and claiming not published (ask in the Elysium Ecosystem Builders Telegram).
- Alchemy: up to $10k credits for 90 days. No grants found.

## Infra
- RPCs: public `https://rpc.elysium.kinetiq.xyz`, Alchemy (recommended; debug, bundler, gas manager, webhooks; no trace), Chainstack, others.
- Indexers: Goldsky, Envio, Allium, Substreams, GoldRush, Codex, Bitquery.
- Oracles: none. Use time-weighted pool prices until the precompile ships.
- AA: Pimlico (EntryPoint v0.6-v0.8, EIP-7702). Multisig: Safe, Palmera.
- Audit firms listed: Cantina, Pashov Audit Group, Zero Cool.

## Trust model
Single sequencer; permissioned validation (BoLD planned); DA committee size disputed (possibly one server at launch); upgrade keys and timelocks undocumented; bridge contracts upgradeable.
