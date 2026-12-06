# ADR 0003: Relax the Phase 0 gate; Phase 1 trades existing pools first

Status: accepted by the founder in chat, 2026-12-06.

## Decisions
1. **Phase 0 gate** is now: Montra Q7, Q9 and Q11 answered or logged as assumptions. Builder-terms answers (Q1-3, Q5, Q6, Q13, founder Q1) move to the Phase 2 gate, since Markets does not use them.
2. **Phase 1 pivot:** the keeper and value calculator target the existing hookless native-HYPE, 0.30%, tick-spacing-60 pools. A new pool is created only for a supported composite without one, and each creation needs separate founder approval for that mainnet action.

## Assumptions logged (to confirm with Montra)
- Q7: the existing pools may be what Montra's API calls "main"; unconfirmed.
- Q9: unknown who created and funds the pools; assume it may be Montra's treasury and that it can change.
- Q11: Kinetiq's public RPC applies `eth_call` state overrides; Montra's does not. Quote per asset pool and use our own RPC; re-test on the fork.
- The pair is native HYPE (address 0), not WHYPE; code must handle native-HYPE settlement.

## Consequences
- ADR 0001 tasks that create pools become conditional. Pricing and the share-value calculator come first.
- Existing pools hold real liquidity in some cases (10 of 27): the keeper must be tested against them on the fork only, with `DRY_RUN=true`.
- Still no live trading or mainnet transaction without per-action founder approval.
