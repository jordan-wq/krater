# Execution plan

Estimates are guesses for one founder with Claude Code, not commitments.

| Phase | Work | Lead agents | Gate | Guess |
|---|---|---|---|---|
| 0 Prove it | Toolchain; anvil fork of 99901; resolve registry; list composites; send Montra and Kinetiq the open questions | montra-integrator, elysium-chain-engineer | Montra Q7, Q9, Q11 answered or logged as assumptions (builder terms move to the Phase 2 gate; relaxed by founder 2026-12-06, ADR 0003) | 1 week |
| 1 Krater Markets | Pool creation script; value calculator; arb keeper in dry run; harvest job; status page | solidity-engineer, keeper-engineer, qa-engineer | Fork tests pass for every failure case; auditor review; dry run shows real opportunities | 3-4 weeks |
| 1b Krater Feed | Off-chain price/depth/confidence API from the keeper's pricing; then an ownerless on-chain recorder with TWAP/median reads | oracle-engineer, solidity-engineer, security-auditor | Manipulation tests on fork (pushing a thin pool) show the confidence flag trips; auditor review of the recorder | 2-3 weeks |
| 2 Krater Forge | Launch web app; builder code; fee-split defaults; starter composite | launch-kit-engineer, montra-integrator | Testnet or fork launches work end to end; Montra approves builder registration | 3-4 weeks |
| 3 Token | Token plan with lawyer; launch through Forge on Montra; utility switched on | token-and-compliance, product-lead | Legal sign-off; founder decision | external |
| 4 Krater Harvest | Compounder vault | solidity-engineer, security-auditor | External audit | 4+ weeks |
| 5 Krater Index | Managed composites | solidity-engineer, security-auditor | External audit | 4+ weeks |
| 6 Krater Agents | Read-only MCP, then capped launch tool | launch-kit-engineer | Spend caps tested | 2 weeks |

## Phase 0 checks
- Resolve `compositeFactory`, `compositeZap`, `router`, `lens`, `factory` from the registry on a fork.
- Read `count()` and enumerate composites; record recipes and `claimMask`.
- Confirm the Uniswap v4 PoolManager address from Uniswap's registry.
- Test whether your RPC supports `eth_call` state overrides (Montra's RPC does not; zap quoting needs them).
