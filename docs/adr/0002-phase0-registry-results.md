# ADR 0002: Phase 0 results (read-only, 2026-12-06)

Status: partial. Gate not closed.

## Method
Read-only `eth_call` through viem against the public RPC `https://rpc.elysium.kinetiq.xyz`. No transactions, no keys. Script lived in the session scratchpad (not committed).

## Results
- Chain ID 99901 confirmed. Head block about 18,652,138.
- Registry `0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7` resolved all 17 keys (none zero).
- `poolManager` from the registry equals the PoolManager in the Elysium brief (`0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1`). Still to cross-check against Uniswap's own deployment registry.
- `compositeFactory` `0x8263E6DA770ee872c48A57E934Fc633f519205ab`, `compositeZap` `0x8D92c4691A737840C7555Fc00FbbB84df5190490`.
- `CompositeFactory.count()` = 27.

| Key | Address |
|---|---|
| factory | 0x38D3ef3A06D18fA3286Fb5dEAfe611be725fcD15 |
| router | 0xc6E9a8E1a99023B67067B8A3605403b8d7B3A157 |
| lens | 0xb4c202910C40C3A83F6C55683460790AaEc487d4 |
| quoteRegistry | 0x91756E3174d58482FbE59E1162573A69519c60Eb |
| universalRouter | 0xA13f7611115752DEB2B13813BDDE16A5073e4b45 |
| quoter | 0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5 |
| montra | 0x063F7Cc5339f92a5FD7BaF3D22233044FdA1F327 |

Other keys (protocolVault, feeMarket, routeFiller, buybackFiller, custodian, permit2, gatewayRouter) resolved too; re-run the script to list them.

Note: the registry's `universalRouter` differs from the Universal Router 2.2.0 in the Elysium brief (`0x1B34...`). Montra's is likely its own deployment. Use the registry value for Montra flows and flag it for the Uniswap-registry check.

## Update: toolchain, fork, composites (founder approved Foundry install in chat)
- Foundry 1.10.1 (forge, cast, anvil) installed to `~/.foundry/bin` via the official `foundryup` (attestation verified). Add it to PATH in new shells.
- `anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901` runs and serves chain 99901 (forked at about block 18,654,099). Fork mode is the only mode used; no transaction was sent to mainnet.
- All 27 composites enumerated from the factory's `CompositeCreated` logs (the event is the only way to list addresses: `indexOf(address)` returns a 1-based index). Oldest is block 17,260,350, newest 18,639,563.
- Recipes by size: 1 asset (#13, #16, #20), 2 (#2, #6, #7, #17, #21, #22, #23), 3 (#1, #3, #8, #9, #10, #24), 4 (#4, #26), 5 (#11, #14, #25, #27), 6 (#15), 7 (#5, #18), 8 (#19), 12 (#12).
- `claimMask` is non-zero for 14 of 27 (#1, 6, 8, 9, 10, 11, 12, 14, 15, 22, 23, 24, 26, 27): these need `harvest` support. #12 (TLB) has 12 assets and mask 2943.
- Look-alikes: symbol "AI" is #18 and #19; "AIB" is #5 and #7; "DEEPFI" is #20, #22 and #23. Never key anything by symbol or name; use the factory address and `indexOf`.
- `previewRedeem(1e18)` works on the public RPC (checked on #1 BEDROCK).
- **State overrides:** the Kinetiq public RPC accepted `eth_call` with a balance override and applied it. Montra's RPC does not (brief). Anvil rejected my test call's parameters, so re-test it properly on the fork. This only matters for zap quoting.

Full table (address, assets, mask per composite) is reproducible from `CompositeCreated`; add `deployments/composites.json` when the keeper needs it.

## Not done yet
- Cross-check PoolManager against Uniswap's deployment registry.
- Per-composite recipe detail (asset addresses and units) and which have a v4 pool vs HYPE.
- Montra and Kinetiq questions not yet sent (founder sends).

## Founder decision flagged by product-lead
EXECUTION_PLAN's Phase 0 gate asks for builder-terms answers, but Markets does not use them. Proposed gate: Montra Q7, Q9, Q11 answered or logged as assumptions. See ADR 0001.
