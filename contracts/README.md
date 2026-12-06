# Krater contracts

`KraterArbExecutor`: atomic mint/redeem arbitrage with team capital. Unaudited, not deployed, no deploy script.
Design and limits: `../docs/adr/0005-atomic-executor.md`.

## Build and test
```
git clone --depth 1 --branch v1.9.7 https://github.com/foundry-rs/forge-std lib/forge-std
forge build
forge test                                   # unit, fuzz, invariant; fork tests report as skipped
ELYSIUM_FORK=true forge test --isolate       # also fork tests, against anvil at http://127.0.0.1:8546
```
`ELYSIUM_FORK_URL` overrides the fork URL. Start a fork with
`anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901 --port 8546`.

## Roles
| Role | Can | Cannot |
|---|---|---|
| `owner` (intended: a Safe; immutable) | everything: routes, allowlist, operator, guardian, caps, pause, unpause, withdraw, rescue | change the owner (rotate signers inside the Safe) |
| `operator` (keeper hot key) | `buyAndRedeem`, `mintAndSell` | anything else |
| `guardian` | `pause`, `revokeOperator` | trade, unpause, move funds, set anything |

The constructor accepts chain ids 99901 and 99801 only and needs code at the PoolManager, factory, registry and WHYPE.
It does not check that the owner is a Safe: verify that in the deployment record.

After deployment nothing trades until the owner calls `setOperator` and `setComposite(composite, true)`. The factory is
permissionless, so review a composite's assets before allowing it.

## WHYPE proxy: the keeper must monitor it
WHYPE is an upgradeable EIP-1967 proxy. The profit check and the caps trust `WHYPE.balanceOf`, so a hostile or broken
implementation can defeat them, and a losing trade would pass. The contract cannot detect this. The keeper must watch
WHYPE (`factory.wrapped()`) for `Upgraded(address)` events, check the implementation slot before trading, stop on any
change, and get `pause()` sent by the guardian or owner (the operator key cannot pause). **Not yet implemented in the
keeper.**

## Calldata for the keeper
`abi/KraterArbExecutor.json` is the exported ABI. Use viem `encodeFunctionData` or `simulateContract` with it; no script
is needed. Regenerate after any source change:
```
forge inspect src/KraterArbExecutor.sol:KraterArbExecutor abi --json > abi/KraterArbExecutor.json
```
Parameter rules:
- `composite`: must be in `allowedComposite` and known to the factory.
- `legs`: one per asset, in `composite.assets()` order. The WHYPE leg has an empty `path`.
- `path`: ordered from native HYPE towards the asset, 1 to 3 hops. The keeper's `QuoteOk.hops` use the same order;
  each `Hop.currency` is the currency on the far side from HYPE.
- `Hop.limit`: minimum output when selling, maximum input when buying (0 when buying always reverts).
  `path[0].limit` is the leg's HYPE bound.
- `Leg.assetLimit`: minimum asset from `redeem`, or maximum asset paid to `mint` (asset wei).
- `skipMask`: send 0 unless an asset is frozen. If nonzero, every unskipped leg (WHYPE included) needs a nonzero
  `assetLimit`, set near the quoted amount: `previewRedeem` is not called, so it is the only delivery check.
- `minProfit`: must be above 0 (the contract rejects 0). Include expected gas cost; the contract cannot see it.
- `deadline`: `block.timestamp` seconds, from the head block's timestamp.
