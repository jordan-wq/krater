# Krater Eruption: launch a token and its basket, and let the krater fill up

Status: direction approved by the founder in chat, 2026-12-06; technical choices left to Claude. Date: 2026-12-06.
The five assumptions were proven on the fork. `docs/adr/0006-krater-eruption-direction.md` records the results and the exact guards, and wins where it differs from this page.

## Why
Buyers want to hold something and have it grow without doing anything. Communities want a launch that gives holders a reason to stay. Montra runs a Composites builder competition ($10,000; rules not published yet). We have not found anyone doing this on Elysium, but our search was partial (docs/PRIOR_ART.md), so we do not claim to be first.

## What it is
1. **Forge:** one form launches a Montra token (paired with HYPE) and creates a basket that holds it.
2. **The krater:** part of the token's creator fees collects in a pot contract.
3. **Eruption:** when the pot is full, it pays out slowly over 24 hours:
   - **A, feed the basket:** buy the basket's tokens and send them into the basket, so every share holds more tokens.
   - **B, deepen the pool:** add to the basket's own pool. That money can never be taken out.
4. **Launch feed:** a web page listing launches, how full each krater is, past eruptions, pool depth and warnings.

## Goals
- Works with no one holding the money: not us, not the creator.
- Holder does nothing.
- Everything shown on the page is read from the chain.

## Not doing
- No new Krater token. No lottery or random prizes. No promise of earnings or price.
- No "feed the next community" option yet (possible later).
- No mainnet deployment in this build.

## Failure even if it "works"
- Anyone can withdraw the pot.
- A trader can time an eruption and take most of it.
- The page makes a thin or empty basket look healthy.

## Approaches considered
| Approach | Trade-off |
|---|---|
| **A pot contract per community (chosen)** | No one can take the money. Needs a new contract and audit |
| Fees go to a wallet and our bot does the eruption | Fast, but someone holds the money. Breaks docs/MISSION.md |
| Fees go to holders only, basket collects them | No new money contract, but no krater, no eruption, no deeper pool |

The founder picked eruptions A and B together and left the how to Claude.

## How it works
**Pot (one per community, no owner, no upgrades, no withdraw)**
- Receives creator fees in HYPE and anyone can ask it to claim them.
- `full` threshold and the A/B split are chosen at launch and never change. Default split 50/50.
- When full, that amount is set aside and released in 24 equal slices, at most one per hour. New fees start filling the next krater.
- Anyone can trigger a slice and gets a small, capped tip for the gas.
- Each slice: half buys basket tokens and sends them to the basket; half mints shares and adds them with HYPE to the basket's hookless 0.30% pool. The pot has no function that removes liquidity.
- Each slice has a price limit. If prices moved too far, the slice waits.

**Launcher**
- Calls Montra's launch with the pot as a fee recipient, buys a little of the new token, creates the basket, and gives the first shares to the creator.
- Starting money for the pool is optional. If none, the first eruption creates the pool.

**Page (Next.js)**
- Read-only first, then the launch form.

## Must be proven on the test copy before building further
1. A contract can be a creator-fee recipient and claim HYPE fees.
2. Fees can be split between holders and the pot in one launch.
3. Sending tokens straight to a basket raises what each share holds.
4. A basket can be created with a brand-new token.
5. The pot can add locked liquidity to a hookless pool.
If any fails, stop and bring the founder a revised design.

## Known risks
- **No price source on Elysium.** The price limit uses readings the pot records itself over time. A patient attacker can still push a thin pool. Slices limit the damage; they do not remove it.
- **No trading means no eruption.** The krater may never fill.
- **Buying the community's own token with its fees** is a buyback. The founder's lawyer needs to see this.
- **Montra builder pay** may be void if the pot counts as ours (docs/OPEN_QUESTIONS.md Montra Q1).
- Montra's launch contract can be upgraded and launches can be paused.

## Constraints
- CLAUDE.md hard rules: fork only; no mainnet action without founder approval each time; no BUSL code.
- Founder has a lawyer and auditor who will review later. Nothing is called safe or audited until they have.
- This moves Forge (planned Phase 2) ahead of finishing Markets. The keeper stays paused.

## Build order
1. Prove the five points above.
2. Pot contract with failure tests.
3. Launcher.
4. Launch feed page, then the launch form.

## Left to the builder
Contract names, slice tip size, exact price-limit math, page layout.
