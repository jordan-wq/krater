# Ideas

**Nothing here is approved, planned or built.** An idea moves to `KRATER.md` when the founder picks it. Montra behaviour named here must be checked against Montra's docs before any code (`CLAUDE.md`).

## From the founder, 2026-12-11

### 1. Season converter without selling and rebuying
Montra charges no contract fee on `redeem` or `mint`, and `redeem` pays the tokens themselves. On a season `Convert`: redeem the old basket, keep the tokens both baskets share, swap only the difference, then `mint` the new one. Saves pool fees and slippage.
- To check: how much the two baskets really overlap; it needs the wallet work (S4).

### 2. Single-transaction pool-vs-value keeper
Inside one Uniswap v4 `unlock`, using `mint` and `redeem` (not the zaps): mint and sell when a basket's pool trades above `previewRedeem(1e18)` value, buy and redeem when below.
- **Conflicts with an earlier decision:** the founder had the arbitrage bot removed and said not to rebuild it (code in git at `563b19f`). Needs the founder to reverse that.
- Montra does not pay for composite arbitrage, and it needs working capital.

### 3. Claim tester and auto-harvest keeper
Dry-run each claim bit, drop the ones that revert, and call `harvest` when waiting rewards are worth more than gas. Show healthy and broken claim parts on the basket pages.
- Close to module 3 in `KRATER.md`.

### 4. Basket health status
One status for each basket (minting open, pool only, which part is frozen) for the buying rounds, vaults and other apps, so nobody sends a transaction that will fail and exits know which `skipMask` bits to set.
- To check: a stored status can be out of date, so anything moving money still has to simulate first.

### 5. Community fee splitter into a multi-basket vault
For open launches: send a community's fees through a Montra fee splitter into a vault holding several baskets, for example COMPUTE and BEDROCK, or a changing seasonal mix.
- **Needs the vault's own founder yes** (it holds other people's money). Open launches are parked.
- To check: what a locked splitter allows (Montra splitters take 2 to 4 recipients).

## From the founder, 2026-12-11 (second list of 20)
*Note:* lines in italics say what already exists or what stands in the way.

### Buying and routing
6. **Multi-hop route optimiser:** compare `PoolKey[][]` paths with `zapIn` cost, counting hook fees and gas. *Part of module 1.*
7. **Round slicer:** split a large buy across blocks when price impact is too high. *`KraterPour` already sells in rounds at a rising price, so this would be in the bot.*
8. **Closed-minting auto-router:** when `zapIn` reverts, use the basket's pool or let the HYPE wait. *Part of module 1.*
9. **Dust ledger:** carry leftover `WHYPE` and token rounding amounts into the next round.
10. **Fresh slippage limits:** `maxSpend`, `minOut` and short deadlines from current quotes.

### Value and risk
11. **Single-pool guard:** flag and discount a token priced from one pool or a narrow range. *The site and `preflight` already warn about some of this.*
12. **Gift-inflation rate limiter:** cap how fast a value can rise. *`CompositeValuer` uses the middle of three readings instead; a rise cap was replaced after review.*
13. **Exit-depth borrow cap:** largest loan from the shallowest token pool. *The depth panel measures this; the lending market needs its own yes.*
14. **Upgrade and freeze watch:** watch tokens for upgrades, pauses and blocklists and warn before an exit needs `skipMask`.
15. **Factory-index allowlist:** accept baskets by `indexOf`. *We list reviewed baskets by address, because "up to a number" accepts baskets nobody checked.*

### Payouts and records
16. **Holder snapshots anyone can verify:** Merkle roots checkable from chain logs. *Already in KRATER's design (ADR 0007).*
17. **Resumable payouts:** no double pay or skipped wallet after an interruption. *`KraterPour` already pays only holders not yet paid.*
18. **Small-payout rollover:** hold tiny payouts until gas is worth it. *Would change `KraterPour`; the 100,000 minimum already limits tiny payouts.*
19. **Cost-basis event export:** clean events and CSV or JSON records. *There is no instant HYPE fallback to log.*
20. **HyperCore shadow mode:** once the precompile is live, compare it with pool quotes silently before relying on it.

### Post-quantum readiness
*Never call any of this "quantum-proof". Wallet transactions on Elysium are still signed with ECDSA, so an extra check in one contract does not protect the rest. Home-made signature checking is high risk, with no outside audit.*

21. **Hash-based one-time signer** (Lamport or Winternitz) as an optional check for treasury actions. *A one-time key must never sign twice.*
22. **Dual gate:** critical actions need normal signatures and a post-quantum proof. *The Safe is not created yet, and KRATER's contracts cannot be upgraded.*
23. **Hash commitments for round records:** keep old rounds checkable after key changes. *Round lists already have Merkle roots.*
24. **Pre-committed key rotation:** publish a recovery commitment in advance.
25. **Cross-layer hash proofs** between HyperEVM and Elysium. *Elysium's sequencer and bridge are outside our control.*

## Earlier ideas, kept (founder, 2026-12-11)
- **Changing-mix vault:** hold several baskets and rotate between them, since one basket never rebalances. Needs the vault's yes.
- **Pause vault deposits** (or buy from the pool) when a frozen token or broken claim part closes minting.
- **Minting desk:** a separate contract quoting shares for HYPE at HyperCore book value plus expected slippage. Waits for the precompile. The research advised against it (a market maker using capital).
- **HyperCore hedge:** a stock-mix vault placing hedge orders through Elysium's planned trade-only agent. Waits for both. The research advised against it.
- **Lending at live book prices:** the lending market reads `CompositeValuer` fed from HyperCore books in the same transaction. Needs the precompile and the lending yes.

Research on several of these: `docs/research/2026-12-11-montra-ideas-plan.md`.
