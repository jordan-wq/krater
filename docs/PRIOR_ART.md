# Prior art on Elysium (researched 2026-12-06)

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

## Patterns to reuse
- Resolve contracts by name from the registry at startup; check chain id 99901 and that the registry has code; allow only `isKnownHook` pools; read configs from chain.
- Builder code as ERC-8021 suffix.
- Contract as fee recipient with an open `claim()` and fixed payouts; `owed` balances for recipients that can't receive HYPE.
- Fixed, capped fee splits; fee increases delayed, cuts immediate.
- Keepers: permissionless bounty in the call; `check`/`quote` views simulated with eth_call; bot passes the price it saw and reverts on drift; per-call and daily caps; DRY_RUN and run-once modes; guardian that can only pause; one nonce manager per wallet.
- Own pools beside Montra's pool, not wrapping its hook.
- Agents: owner-set allowlists and caps; agent cannot withdraw; MCP read-only or spend-capped.
- Tests: unit vs fork split; fork tests on live Montra pools; invariants and mutation tests; audit PoCs kept as regression tests.
- Deploys: dry run, `CONFIRM=yes`, frozen compiler inputs, tx records, Sourcify/Blockscout verification.

## Pitfalls
- Montra pools reject partial fills (`PartialFillRejected`); size arbitrage accordingly.
- Small pools are cheap to move; never a sole price source.
- Stale oracle reads can return 0.
- Target+selector allowlists don't check arguments; pin recipients.
- Rate limits: Montra RPC ~20 sends/min per IP, 10 per account; Elysium public RPC batches ≤ 4.
- `firstBuyMinOut = 0` means no slippage floor.
- Verified source can be older than repo code.
