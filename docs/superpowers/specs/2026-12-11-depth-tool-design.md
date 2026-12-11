# Depth tool: pick basket tokens by how much their pools can take

Written 2026-12-11. **Approved by the founder in chat on 2026-12-11, with the daily run on GitHub. Only the mix maths is built (unreviewed; see `docs/HANDOFF.md`).** Build plan: `docs/superpowers/plans/2026-12-11-depth-tool.md`. The approval does not cover pushing or merging. It is unaudited code that reads the chain and sends nothing. A deep pool today can be empty tomorrow. People can lose money. Not financial advice.

## Why
The founder wants baskets with the deepest pools, so bigger ideas can follow later. A basket can only be sold as well as the tokens inside it, so we choose tokens and amounts from measured depth. This also gives launch path phase 3 its "selection rules from data".

## Goals
- Measure, once a day, how much of every known basket token can be sold.
- Keep every reading.
- Suggest mixes that can take the largest sale.

## Not goals
No transactions, keys, wallet, new contract, creating of baskets, adding of liquidity, lending or website page. The tool never says a token or mix is safe or good to buy.

## Approaches
1. **Measure and weigh by depth (picked).** No money at risk. Cannot make any pool deeper.
2. **Add our own liquidity.** Deepens pools, but needs the founder's money, which can be lost. Not picked.
3. **Ask Montra and token issuers for deeper pools.** Free, not in our control. Not part of this work.

## What we already have
In `keeper/`, from the pre-flight being built in another session (not committed yet): `largestSale` and the per-part `depthHype` (the largest sale that moves the price under 5%, fees counted, in HYPE) in `src/preflight.ts`, and the HyperCore second price in `src/second-price.ts`. Already committed: route finding and sell quotes (`src/pricing/`), the frozen probe (`src/value.ts`), the token list (`deployments/composites.elysium-99901.snapshot.json`: 27 baskets, 34 tokens).

**Build only after the pre-flight is committed and merged.**

## The three parts

### 1. Measure (`npm run depth`)
For each token in the snapshot: sell depth, the route used, the pools it passes through, the second price and its gap, frozen or not, block and time. A token that fails to read is written as `unknown` with the reason, never as zero. A run that cannot reach the chain writes nothing.

Wrapped HYPE needs no sale, so it has no limit. The frozen probe today works on a basket that holds the token; tokens held by none are marked `not checked`.

### 2. Keep
One small file per day: `data/depth/YYYY-MM-DD.json`. No database. A second run on the same day does not overwrite the first.

### 3. Suggest (`npm run mixes`)
- **Which depth to trust:** the **lowest** reading of the last 14 days, and at least 7 readings. So one well-timed deposit of liquidity cannot put a token in.
- **Left out:** frozen, unknown, no route, fewer than 7 readings, or under the minimum depth.
- **The rule:** a basket can take a sale of `C` before some part's price moves 5% when every part's share of the value `w` satisfies `C × w ≤ depth`. The tool finds the largest `C` with a limit on any one part (a simple search, no outside library).
- **Shared pools:** tokens that route through the same pool (for example through HYPE and USDC) are also limited together by that pool's depth. Without this the figure is too high.
- **Output:** three mixes (any token; at most one of HYPE or KNTQ, so the two do not make up most of it; stock tokens only), each with weights, `C` in HYPE, the part that limits it, and each part's lowest and latest depth. For a chosen mix, the token amounts per share at current prices, in the ascending address order Montra requires (`docs/MONTRA_BRIEF.md`, "Composites"). Tokens that pay holder rewards are flagged; claim settings stay a human choice.

**Rough example from one reading** (dollars, not 14 days, ignores shared pools), no part over 40%: HYPE 40%, KNTQ 40%, wSPYx 8%, wNVDAx 6%, EQANT 3%, wQQQx 3% could take about $64,000. It is mostly HYPE and KNTQ, so it is not very mixed.

## Starting settings (placeholders, not calibrated)

| Setting | Start |
|---|---|
| Price move counted | 5% |
| Window, and readings needed | 14 days, 7 |
| Most of a basket in one token | 40% |
| Smallest share for a part | 1% |
| Fewest tokens in a basket | 3 |
| Smallest depth for a token to be used | 25 HYPE |

## Limits to say out loud
- A recipe never changes. When depth moves, the answer is a new basket (our seasons), not an edit.
- Depth is measured through one best route, so it may be too low where several pools exist.
- The lowest of 14 days does not stop liquidity leaving tomorrow.
- More money in a basket does not deepen any pool.
- Tokens in baskets made after the snapshot are missed until the snapshot is refreshed.

## Where it runs
**Recommended:** a daily GitHub timer, like `.github/workflows/pour-bot.yml`, that saves the day's file to a `depth-data` branch. It needs permission to write to the repository (GitHub cannot limit that to one branch), uses the plan's free minutes, and starts only once the workflow is pushed to `main`. **Other choice:** run it on the founder's computer: nothing to push, but days are missed when it is off.

## Tests and effort
Unit tests with saved readings: lowest-of-window, too few readings, unknown is not zero, the weight search (with and without the 40% limit, one token, none), shared-pool limit, ascending order and rounding of amounts. One fork run of the measurement against a pinned block. One read-only live run before the timer is switched on.

About a week (judgement, not measured): measure and keep 2 days, suggest 2 days, timer and docs 1 day.

## Left to the builder
File layout inside `keeper/src`, the exact file format, and how the report prints.

## Sources
`docs/MONTRA_BRIEF.md` (Composites), `docs/research/2026-12-11-montra-ideas-plan.md` (depth reading), `keeper/src/preflight.ts` as read on 2026-12-11. No new Montra or Elysium interface is introduced.
