# Collateral building blocks: what to build and what not to

Written 2026-12-11. **A plan only. Not approved, nothing built.** It tests a proposal the founder pasted from another assistant: a share valuer, lending risk settings, a liquidator and a swappable price source. No Krater contract is deployed. No outside audit or lawyer review will happen, so nothing here may be called safe or audited. People can lose money with any of it. Not financial advice.

Companion research, same day: `docs/research/2026-12-11-montra-ideas-plan.md` ("the research" below).

## The short answer

| Piece | Verdict | Effort (judgement, not measured) |
|---|---|---|
| A. `CompositeValuer` contract | **Do not build** | |
| B. Lending risk settings per basket | **Do not build** | |
| C. `Liquidator.sol` contract | **Do not build.** Montra's zap already does the job | |
| C, the useful part: holder exit helper | **Build now**, as part of S4 | 3 to 5 days, plus the wallet work |
| D. `ITokenPrices` on chain (pools or signed feed) | **Do not build** | |
| D, HyperCore read adapter | **Later**, only if a new contract needs a price | Unknown |
| Depth panel on basket pages (not called "collateral") | **Build next**, after the pre-flight is merged | 1 to 2 days |
| Lending market, or handing a valuer to a lender | **Do not build** | |

## Where the proposal and the research disagree

| Proposal | Research, and this plan |
|---|---|
| Deploy a share valuer | Do not deploy a share value contract: someone else's lenders would lose money on our numbers |
| Call the panel "collateral readiness" | Our values are for display, not for lending. The word "collateral" says the opposite |
| Later: our own lending market, or hand the valuer to a lender | No to both |
| A signed off-chain price feed | A second price only warns. It never replaces our value. A signed feed would give one Krater key the power to cause other people's liquidations |
| "Single pool = 0" as the fail-safe | Right instinct, but then most of what we list has no value at all (below) |

They agree on: price a share from what it holds, never from its own pool; no total if a part has no price; show how much the pools can take; help holders leave properly.

## What was checked today

**Montra's docs** (`composites.montramarkets.xyz/docs/` `lending`, `security`, `vaults`, `precompiles`, `contracts`, `integrate`, `build`, read through a fetch tool, two pages cut short). Proposal A is close to Montra's own sample `CompositeValuer` with its `ITokenPrices.usdPrice` (dollars per whole token, 18 decimals, 0 = none). If anything like it is ever written, write it from scratch: Montra publishes no licence. `isComposite` is documented as `indexOf != 0`.

**Fork checks** at block 18668106 against Montra's live contracts, with a throwaway test kept outside the repo (a stand-in launch token, and a mock token that can freeze):

| Claim | Result |
|---|---|
| A gift raises share value at once | **True.** Sending 100 wrapped HYPE took one share from 0.2 to 50.2 wrapped HYPE in the same step |
| `previewRedeem` reverts during a call on the basket | **True** (seen from inside `redeem`) |
| A frozen token blocks a plain `redeem` | **True** |
| `zapOut` with `skipMask` gets out anyway | **True**, and it unwrapped the HYPE part to native HYPE |
| A broken claim leg makes `harvest` revert | **True.** The exit above still worked with that leg broken |
| `redeem` pays wrapped HYPE, not native HYPE | **True** |
| `zapOut` collects waiting rewards first | **False.** 9.882 HYPE out without a harvest, 10.154 with one first. The research listed this as unverified |
| `indexOf` of ELON, MEGACAP, a non-basket | 2, 3, 0 (27 baskets at that block) |

Not checked today: `zapOut` through two or more pools, or through a Nest hook pool; HyperCore status (the research checked it today: not live); verified source of Montra's contracts. A web search found no lending market on Elysium, which is not proof there is none.

## A. `CompositeValuer`

**We have.** The same sum, off chain and stricter: `keeper/src/value.ts` (`previewRedeem`, amounts checked against balances, frozen probe, no total if any part is unpriced, confidence levels) and `web/src/server/valuation.ts`. It prices in HYPE from executable quotes, not from a spot price.

**Missing.** An on-chain price for each token (none exists on Elysium), a rise limit, a contract. Nobody who would call it.

**If it were ever written:**

```solidity
interface ITokenPrices { function price(address token) external view returns (uint256); } // 0 = none
interface ICompositeValuer {
    function valuePerShare(address composite) external view returns (uint256); // reverts if any part is 0
    function poke(address composite) external; // moves the stored value the rise limit compares against
}
```

Fixes the proposal needs:
- **"Index up to N" is a weak rule.** Anyone can create a basket, so it accepts every unreviewed basket with a low number. List reviewed addresses instead. `isComposite` plus `indexOf` is the same check twice.
- **A rise limit makes the contract hold state.** Someone must keep calling `poke`, the first stored value is trusted, and a stopped poker leaves the value stale.
- **The gift threat is narrower than stated.** Gifted tokens are really in the basket and can be redeemed, so a lender is not lent against nothing. The harm is to someone who borrowed shares (their debt jumps), or when the gifted token's price is also being pushed. With few shares outstanding, the giver gets most of the gift back, so it costs little.
- Use HYPE, not dollars, unless a lender needs dollars. Dollars add one more price that can fail.

**Failure cases.** One part unpriced, one `balanceOf` reverting or a call mid-redeem: the valuer reverts, so a lender **cannot liquidate** exactly when something is wrong. A frozen token is still counted by `previewRedeem` although a redeem has to leave it behind, so the value is too high.

**Tests it would need.** Zero price reverts; mid-call reverts; gift against the rise limit; frozen part; rounding down; unlisted basket refused.

**Verdict: do not build.** Order: none.

## B. Lending risk settings per basket

**We have.** Per-token depth (the pre-flight being built in `keeper/src/preflight.ts`: `Facts.legs[].depthHype`, the largest sale within 5%), frozen and harvest probes, confidence levels.
**Missing.** A lending market to hold settings, history of prices and depth (we have one reading), and any rule for who changes them.

**Interface if ever needed:** `{ collateralFactorBps, borrowCapHype }` per basket address, set by an admin. That admin can drain lenders by setting them wrong.

**Correction.** The cap does not come from the shallowest pool. It comes from the part with the smallest *depth divided by its share of the value*: `cap = min over parts of depth_i / weight_i`. A deep pool holding 90% of the value can bind before a shallow one holding 1%. Parts that trade through the same pool move each other, so the figure is too high for them.

**Failure cases.** Liquidity can be pulled right after the cap is set; four stock tokens take only about $150 before moving 5%; stock markets close; issuers and one hook owner can change tokens and pools; no factor survives a token going to zero.

**Verdict: do not build.** Show the facts (panel below), set no lending numbers.

## C. Liquidator, and the holder exit helper

### `Liquidator.sol`: do not build
There is no debt to liquidate. And Montra's `zapOut` already redeems, skips frozen tokens, unwraps HYPE, sells each part with its own floor and sends unrouted parts in kind. A Krater contract in between would add a place for people's approvals and funds with nothing gained.

### Exit helper: build now
**We have.** Fork proof of claim, `zapOut`, convert and in-kind redeem (`contracts/test/fork/KraterSeasons.fork.t.sol`); the zap's `Sell` layout; sell quotes whose `hops` are meant for route building (`keeper/src/pricing/types.ts`); frozen and reward probes (`value.ts`); a saved fingerprint check of the zap's code (`keeper/src/codehashes.ts`).
**Missing.** The plan function, the wallet and button, tests of multi-pool and Nest routes.

**Interface** (new `keeper/src/exit.ts`; no keys, sends nothing):

```ts
planExit(basket, holder, shares, { slippageBps, deadlineSec }): Promise<{
  harvest: { mask: bigint; yourGainHype: bigint | null } | null; // separate first transaction
  skipMask: bigint;
  forfeited: { symbol: string; amount: bigint }[];  // lost for good
  inKind: string[];                                  // no route: arrives as the token
  expectedHype: bigint | null;
  calls: { to: Address; data: Hex; why: string }[];  // harvest?, approve exact shares, zapOut
  fallback: { to: Address; data: Hex };              // plain redeem: no zap, no pools; pays wrapped HYPE
  warnings: string[];
  problems: string[];                                // any entry: offer no calls except the fallback
}>
```

Zap address from Montra's registry; money goes only to the holder.

**Failure cases**

| Case | Behaviour |
|---|---|
| Waiting rewards | Offer `harvest` first. Say your gain is only your part of the basket; skip when gas costs more |
| A claim leg reverts | Try each bit alone, leave out the failing ones, never block the exit |
| Frozen token | Set its bit, floor 0, require a separate "I lose this part for good" tick |
| A `balanceOf` reverts | Previews revert. Work out each kept part as balance × shares ÷ supply |
| No route for a part | It arrives in kind. Say so before signing |
| Thin pool | Show the price move; never a zero floor on a routed part; short deadline |
| Price moves before sending | `zapOut` reverts on the floor; plan again |
| Zap code changed | No zap calls; fallback only |
| RPC read fails | No plan. Never guess |

**Tests** (unit with a fake reader, then fork): normal; waiting rewards, with and without harvest; reverting claim; frozen token with `skipMask` and no zero floors elsewhere; no route; WHYPE part arrives as native HYPE by zap and wrapped by fallback; two-pool route (the hop order for selling is untested); a Nest hook route (whether the zap can use one is untested; AIB depends on it); wrong zap code; read failure.

**Order and effort.** Plan function and tests 3 to 5 days. The button after the wallet and the per-visit script rule (launch path phase 6). Anything that moves funds gets a `security-auditor` review. A plain wallet flow is still unaudited.

## D. Replaceable price source

**We have.** `PriceSource` in TypeScript, already swappable: best executable route, shortfall against mid, "low" on single or disagreeing routes. The research adds a second price from HyperCore's public API, which only warns (being built as `keeper/src/second-price.ts`). `KraterPot` and `KraterLauncher` keep their own readings for their own limits; those are not a price source for others.
**Missing.** An on-chain price anyone should borrow against.

| Option | Why not |
|---|---|
| Spot price from pools | Can be pushed inside one transaction |
| Pool prices averaged over time (Krater Feed idea, `PRODUCT.md`) | Resists one-transaction pushes, not a patient push of a pool that costs about $150 to move 5% |
| Signed off-chain feed | One key decides liquidations; needs an always-on signer; a stolen key is a drain |
| "Single pool = 0" | At least six stock tokens have one pool each, so AIB and COMPUTE would have no value. The other three were not counted |
| HyperCore precompile | Not live: no address, no interface. Does not cover MONTRA or KRATER, and is attested by the sequencer, not proven |

**Verdict.** No contract now. HyperCore adapter **later**, when Kinetiq publishes it *and* a new Krater contract truly needs a price; keep it separate and replaceable, with a maximum age, and refuse rather than guess.

`PRODUCT.md` still describes Krater Feed as a public good that lenders would need. This plan does not change that; decision 5 below should.

## Rollout, corrected

1. **Pre-flight** (being built in another session, not planned here). Already first in the research.
2. **Depth panel** on basket pages, without a valuer. Title: "How much can be sold". Per token: "About X HYPE can be sold before the price moves 5%", with the time of the reading and "unknown" when it cannot be quoted. Optionally the basket figure from the formula in B. One line under it: "One reading. Pools change. You can lose money. Not financial advice." No score, no "ready", no green tick. Reuse `largestSale` from the pre-flight (move it to `pricing/depth.ts`), read it in the website's slow, cached pass, and check the request budget first. 1 to 2 days.
3. **Exit helper** (C). The plan function does not depend on step 2 and can be built alongside it.
4. Lending: not in the roadmap.

## The proposed fork tests

| Proposed test | Where it belongs |
|---|---|
| Zero price reverts | Valuer only. Off chain, "no price, no total" is covered in `keeper/test/value*.test.ts` (not re-run today) |
| `previewRedeem` reverts mid-call | Montra behaviour, checked today |
| A gift cannot raise borrow power | Valuer only. Today a gift does raise value at once |
| Frozen exit with `skipMask` | Exit helper |
| Reverting claim leg | Exit helper |
| WHYPE delivery and unwrap | Exit helper |

## What would reopen lending

All of these, not one: an on-chain price from somewhere we do not run; pools that can absorb a liquidation, measured over weeks; a named lender who asks and takes the risk; and review. The founder has ruled out an outside audit, so a contract of ours holding lenders' money stays a no.

## Founder decisions

1. Confirm: no valuer contract, no risk settings, no liquidator contract, no signed feed, no lending. (Recommended: yes.)
2. Build the exit plan function before the KRATER launch? (Recommended: yes.)
3. Show the depth panel, under that name, at 5%? (Recommended: yes, after the pre-flight is merged.)
4. Add to the Risks page: "Krater's values are for display, not for lending." (Recommended: yes.)
5. Narrow Krater Feed in `PRODUCT.md` so it is no longer pitched for lenders? (Recommended: yes.)
6. If another protocol asks to use our numbers for lending, answer no? (Recommended: yes.)

## Approaches considered

1. **The proposal as pasted** (valuer, panel, helper, then lending). Most to show; ends in contracts that put lenders' money behind thin pools, unaudited.
2. **Facts and exits only** (this plan): depth panel and exit helper, no new contract. Less to show; adds no new way to lose other people's money. **Recommended; the founder has not picked.**
3. **Nothing beyond the research** (pre-flight, second price, exit helper; no panel). Cheapest; visitors cannot see how little some pools take.
