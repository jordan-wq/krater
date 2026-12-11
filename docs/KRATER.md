# Krater: what we are building, and why

One of three docs: this one (direction), `NOW.md` (what is next), `REFERENCE.md` (facts and risks). Older detail is in `docs/archive/`.

## Mission
Krater exists to bring relief to the trenches and to help communities build their own and each other's communities. The technology serves that, on a foundation of morals and ethics.

Commitments (founder to confirm):
1. **Community first.** A feature that profits from harming holders does not ship.
2. **Honesty.** Claim only what works today. Say what can go wrong.
3. **No hidden insiders.** Team wallets and token holdings are declared.
4. **Safe money.** No operator can take user funds. Exits work without us.
5. **Open.** Core contracts and the SDK are open source.
6. **No promises of price or returns.**

Test for every decision: who does this help in the trenches, who could it hurt, and would we be comfortable explaining it to them?

Where we do not meet a commitment yet: KRATER's contracts have an admin and a bot operator who pick the basket and write the holder list (commitment 4), and the repository is private with all rights reserved (commitment 5).

## Vision (founder, 2026-12-11)
Montra makes the baskets. Krater (`usekrater.xyz`) is the operating layer that makes them easy to **hold, buy, value, harvest, exit, vault and borrow against** on Elysium (99901). Krater builds on Montra's composites and their Uniswap v4 pools, and does not make copies of them or competing pools.

The direction approves no build, spend or mainnet action that was waiting for its own yes.

## v1: launch KRATER. Everything else is v2 (founder, 2026-12-11)
One token on Montra and a "season" basket. Not built into anything live: nothing is deployed and KRATER does not exist.

- Fees after Montra's part: 80% basket shares for holders, 10% buy back and burn, 9% team, 1% gas for sending.
- Holders only hold. Wallets averaging at least 100,000 KRATER get shares; smaller ones get nothing. The minimum can be lowered later, never raised.
- Shares are bought every 20 to 30 minutes and sent about once a day. Anyone can check the holder list for 12 hours first.
- HYPE that buys nothing is offered again. After 14 days without a good day, anyone can send it to holders through Montra's rewards.
- The first basket is used at once. Later ones are public for 7 days first, about every two weeks. Holders can keep, cash out or convert old shares (tried on a fork; no Krater button).
- Launch with Montra's standard 1 billion supply. The trading fee (2% or 3%) is **not settled** (`NOW.md`).

Full design and limits: `docs/adr/0007-krater-pour.md` and `docs/adr/0008-split-and-fast-buying.md`.

## v2: the four modules, in order
1. **Cheaper-way buying.** More shares per HYPE, from the basket's pool or by minting with `zapIn`, and a pool-vs-mint gap on the site. Work sits in `pour-bot` and the filler (`PourFiller` only mints); `KraterPour` does not change. Routes, `maxSpend` and `deadline` are worked out off chain. If a broken or frozen part closes minting, buy from the pool, else the HYPE waits. First measure how often the pool is really cheaper.
2. **Value and exit depth.** `CompositeValuer` (built: factory check, reviewed list, `previewRedeem(1e18)`, every part priced or no value; lending value is the middle of the last three readings, never above the current one) and the exit depth panel (built, not live). Missing: a price source behind `ITokenPrices`, a weakest-token haircut.
3. **Exit engine,** later also for liquidations. `harvest` the parts that work (`zapOut` does not collect waiting rewards), then `zapOut` or `redeem`, unwrap `WHYPE`, and for a frozen part use `skipMask` and say first that its share is lost.
4. **Vaults and the HyperCore edge.** Vault: in by `zapIn`, rewards by `harvest`, out by `redeem` or `zapOut`. **Needs its own founder yes:** it holds other people's money, and the research advised against it. HyperCore adapter (`QuoteGuard`, book prices): **on hold (founder)**; when built, a replaceable contract that checks freshness and fails closed.

**Borrowing against baskets** (founder put it in the plan, over the research advice): C1 valuer and panel (in progress), C2 exit helper (module 3), C3 an isolated lending market with `Liquidator` and per-basket limits, or giving the valuer to an existing lender. **C3 needs its own founder yes.** Before C3: never liquidate on the steady value alone (a fall counts at once), a part with no price would block liquidations, and frozen parts are still counted.

### Further v2 ideas (founder's, kept; none approved to build)
- **Changing-mix vault:** hold several baskets (or their contents) and rotate between them, since one basket never rebalances. Part of module 4, so it needs the vault's yes.
- **Pause vault deposits** (or buy from the pool) when a frozen token or broken claim part closes minting.
- **Minting desk:** a separate contract quoting shares for HYPE at HyperCore book value plus expected slippage, minting and redeeming in kind underneath. Waits for the precompile; the research advised against it (it is a market maker using capital).
- **HyperCore hedge:** a vault with a stock-mix basket placing hedge orders through Elysium's planned trade-only agent. Waits for the precompile and agent; the research advised against it.
- **Lending at live book prices:** the lending market reads `CompositeValuer` fed from HyperCore books in the same transaction. Needs the precompile and C3's yes.

Research on these: `docs/research/2026-12-11-montra-ideas-plan.md`.

### Fork tests before any module is deployed
- A part with no price means no value.
- No value can be read while the basket is mid-mint or mid-redeem.
- Gifting tokens into a basket cannot quickly raise the value a lender would use.
- A frozen token exits with `skipMask`; a broken claim part does not block the rest; `redeem` pays `WHYPE` and it is unwrapped.
- The founder's pasted list was cut off after the third item; more may come.

## Parked
- **Open launches (Krater Eruption).** A person or community launches a token and a basket holding it; part of the trading fees fills a pot that slowly buys into the basket ("feed") and adds locked liquidity ("deepen"). Split in the code: 60% holders, 20% feed, 20% deepen; no fee for creator or Krater. `KraterPot` and `KraterLauncher` are built (ADR 0006, `docs/superpowers/specs/2026-12-06-krater-launcher-design.md`). Missing: launch form, price recorders (at least two independent ones are a deployment condition), wallet. Founder's goal: what each basket share holds grows over time from fees. Proposed, not decided: 10% of these fees buys and burns KRATER, or feed 30 / deepen 10.
- **Paused earlier:** arbitrage markets (the bot was removed; do not rebuild it), price feed, compounder, index, agent connector.

## Founder's standing points
- Explain things in plain words, about a 10th grade reading level.
- **No outside audit and no lawyer review will happen** (2026-12-10). Nothing is ever called safe or audited. Wording: you can always lose money, and this is not financial advice.
- The site is not public yet, only for the team.
- Launches are for individuals as well as communities.
- Baskets may hold the new token, HYPE, stock tokens and other approved tokens.

## Words and look
- Never call the burn or buy back a return or a reason for the price to rise. No presale, airdrop or revenue-share promises, no "stake to earn".
- Company logos may be shown only with the text saying we do not represent the companies (founder says the lawyer allowed it; no written copy).
- Name: Krater, the Greek bowl for blending wine. Colours: Obsidian `#0C0F0E`, Basalt `#1A201E`, Parchment `#F3ECE0`, Mint `#6EF2C4` (main), sky blue second in charts, Ash `#8C9690`, Deep green `#1A6B52`. Terracotta was dropped. Type: Unbounded (headings), Inter (body).
