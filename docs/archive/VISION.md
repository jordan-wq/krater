# Krater vision: the operating layer for Montra Composites

From the founder, 2026-12-11, reworded and checked against the repo that day. This is the direction. It approves no build, spend or mainnet action that was waiting for its own yes.

## In one line
Montra makes the baskets. Krater (`usekrater.xyz`) makes them easy to **hold, buy, value, harvest, exit, vault and borrow against** on Elysium (99901).

Krater builds on Montra's composites and their Uniswap v4 pools. It does not make copies of them or competing pools.

When choosing work, ask: does this make a Montra basket easier to use? And the mission's test (`docs/MISSION.md`): who does it help, who could it hurt?

## What exists today
No contract is deployed. Nothing is audited, and no outside audit or lawyer review is planned. People can lose money.

| Piece | Real state |
|---|---|
| Basket explorer | Five baskets (ELON, MEGACAP, COMPUTE, BEDROCK, AIB): weights, HYPE and dollar prices, 24h and 7d charts, one-pool and old-reading warnings, no total when a price is missing. On the site behind the team login, not public |
| Exit depth panel, `CompositeValuer` | Built. The panel is not live. The valuer has no price source |
| KRATER, "just hold" | Built, not deployed, token not launched. Details below |
| Open launches (`KraterPot`, `KraterLauncher`) | Built, kept for after KRATER |
| Practice tools | `pour-bot` (cannot send), `preflight` basket check |
| Infrastructure | Alchemy credits received (founder), node not switched to them. Mainnet Safe designed, not created: 1-of-1 first, 2-of-3 before it controls anything or holds funds |
| Testing | Unit and local fork tests, failure cases, removing protections one at a time, reviews inside the project |

### KRATER as built (ADR 0007, ADR 0008)
- Fees after Montra's part: 80% basket shares for holders, 10% buy back and burn, 9% team, 1% gas for sending.
- Shares are bought every 20 to 30 minutes and sent about once a day. Anyone can check the holder list for 12 hours first.
- Only wallets averaging at least 100,000 KRATER get shares.
- HYPE that buys nothing is offered again. After 14 days without a good day, anyone can send it to holders through Montra's rewards. There is no instant HYPE fallback.
- The season basket changes about every two weeks. Holders can keep, cash out or convert their old shares (tried on a fork; no Krater button yet).

## The four modules, in order

### 1. Cheaper-way buying (picked, starts 2026-12-12)
**Goal:** get more shares per HYPE, from the basket's pool or by minting with `zapIn`, and show the pool-vs-mint gap on the site.
- Work sits in `pour-bot` and the filler. `PourFiller` only mints, so pool buying needs a new or changed filler. `KraterPour` does not change.
- Routes (`PoolKey[][]`), `maxSpend` and `deadline` are worked out off chain.
- If a broken or frozen part closes minting, buy from the pool; otherwise the HYPE waits.
- First measure how often the pool is really cheaper. The share pools are small.

### 2. Value and exit depth
**Goal:** an honest value per share, and how much can really be sold.
- Have: `CompositeValuer` (factory check, reviewed list of baskets, `previewRedeem(1e18)`, every part priced or no value; lending value is the middle of the last three readings and never above the current one) and the depth panel.
- Missing: a price source behind `ITokenPrices`, a weakest-token haircut, putting the panel live.

### 3. Exit engine (later used for liquidations)
**Goal:** one clear way out, for holders at season end (cash out or convert) and for a lender later.
1. `harvest` the claim parts that work, so waiting rewards are not left behind.
2. Leave by `zapOut` (HYPE, with a minimum for each part) or `redeem` (the tokens themselves).
3. Unwrap `WHYPE`. For a frozen part use `skipMask` and say first that its share is lost.
- Have: nothing as one flow. `KraterPot` still harvests with the full mask. Needs the wallet work of S4.

### 4. Vaults and the HyperCore edge
**Goal:** hold several baskets in one place, and use Elysium's book prices once they exist.
- Vault (`CompositeVault` pattern): in by `zapIn`, rewards by `harvest`, out by `redeem` or `zapOut`. **Needs its own founder yes:** it holds other people's money, and the research advised against it.
- HyperCore adapter (`QuoteGuard`, book-price source): **on hold (founder).** The read precompile was not live on 2026-12-11. When built: a replaceable contract that checks how fresh the data is and fails closed.

**Borrowing against baskets** uses modules 2 and 3 (plan steps C1 to C3). The lending market itself also needs its own founder yes.

## Rules for every module
`CLAUDE.md` is the authority. The ones that shape this design:
1. Never price a share from its own pool. Check the basket is Montra's and on our reviewed list; one missing part price means no value.
2. `zapIn` and `zapOut` open their own Uniswap v4 `unlock`. Inside an `unlock`, use `mint` and `redeem`.
3. `redeem` pays `WHYPE`, never native HYPE.
4. A broken part must not block the rest (`claimMask`, `skipMask`), and losing a share of the basket is said plainly.
5. Nothing relies on an Elysium feature that is not live.
6. Check each interface against Montra's docs before writing code.

## Tests before a module counts as done (local Elysium fork)
The founder's list was cut off after the third item.
- A part priced at zero means no value.
- No value can be read while the basket is in the middle of a mint or redeem.
- Gifting tokens into a basket cannot quickly raise the value a lender would use.
- (Rest to come from the founder.)

## Where the detail lives
Next steps and current state: `docs/NEXT_PLAN.md`, `docs/HANDOFF.md`, `docs/NOW.md`. Lending order: `docs/EXECUTION_PLAN.md`. Where an older plan points another way, this file is the direction; where a status here disagrees with the code, trust the code.
