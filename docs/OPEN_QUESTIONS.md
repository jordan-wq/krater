# Open questions

## For Montra (blocks Phases 1-2)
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

### Phase 0 findings (2026-12-06, see docs/gates/phase-0.md)
- Q7/Q9 context: 19 of 27 composites already have a hookless native-HYPE, 0.30%, tick-spacing-60 v4 pool; 10 hold liquidity. Who created and funds them? Is Krater expected to add pools or only trade them?
- Q11: Kinetiq's public RPC accepted an `eth_call` balance override; Montra's RPC not retested.

### Montra API check (2026-12-06, `GET /api/composites`, comparison only, never for addresses)
- The API's `pool.poolId` matched our computed hookless native-HYPE 0.30% id for all 16 snapshot composites it gave a pool for; none differed. It listed 20 composites, one of them not in our snapshot (KAEL, a second one).
- `premiumBps` negative means pool price below Montra's value (checked on COMPUTE: 0.756361 vs 0.759068 = -36).
- Only 4 pools showed meaningful depth (COMPUTE, ELON, MEGACAP, BEDROCK, all `byMontra`: about 20-25 HYPE depth, 53-83 HYPE 24h volume, -29 to -64 bps). Single reading, not a trend.
- Montra reports no unpriced assets, including stock tokens we cannot price. Ask what source it uses (responses carry a `hypercore` value for at least one composite).

### Montra website check (2026-12-06)
- The site shows a pool for only 4 composites (COMPUTE, ELON, MEGACAP, BEDROCK) and "No pool" for the rest, although empty v4 pools exist for others. This replaces the earlier "19 of 27 have a pool" as the working view. Pool ids: `deployments/montra-site-pools.2026-12-06.json`.
- The site shows each asset's price route. EQANT and EQMU go through Ramses CL and Nest pools, which the keeper and executor do not support. The website does show their prices since 2026-12-08: the Nest pools are inside Uniswap's own PoolManager (`web/src/server/usdc-pools.ts`). Open: who can change Nest's hook code, and may we show the companies' logos (lawyer). Founder decision: whether to add venues whose addresses are not in the registry, Kinetiq or Uniswap lists.
- Other contracts already mint-and-sell and buy-and-redeem atomically on these pools (seen in the activity list; 2 transactions checked on chain).

## For Kinetiq
1. HyperCore upgrade date; where addresses, ABIs and gas schedule will be published.
2. Keeper-lane limits, registrar pricing and SLA.
3. Mainnet challenge period and force-inclusion delay.
4. DA committee size; who holds upgrade keys; timelocks.
5. How the 25% builder share is measured, paid and claimed; do keeper transactions count?
6. Keeper lane and Timeboost effects on arbitrage ordering.
7. Can a contract own a HyperCore account?
8. Oracle plans before the precompile.

## For the founder
1. Montra builder code name.
2. Treasury Safe signers.
3. Starting keeper capital and caps.
4. Legal counsel for the token.
