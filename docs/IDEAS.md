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

## Earlier ideas, kept (founder, 2026-12-11)
- **Changing-mix vault:** hold several baskets and rotate between them, since one basket never rebalances. Needs the vault's yes.
- **Pause vault deposits** (or buy from the pool) when a frozen token or broken claim part closes minting.
- **Minting desk:** a separate contract quoting shares for HYPE at HyperCore book value plus expected slippage. Waits for the precompile. The research advised against it (a market maker using capital).
- **HyperCore hedge:** a stock-mix vault placing hedge orders through Elysium's planned trade-only agent. Waits for both. The research advised against it.
- **Lending at live book prices:** the lending market reads `CompositeValuer` fed from HyperCore books in the same transaction. Needs the precompile and the lending yes.

Research on several of these: `docs/research/2026-12-11-montra-ideas-plan.md`.
