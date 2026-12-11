# Token plan (draft, needs legal review)

## Venue: Montra
- One-transaction launch; 100% of supply goes into one permanently locked pool position. No owner, mint, tax, pause or blacklist.
- The team holds only what it buys at launch (first buy, disclosed). Development is funded from the creator share of trading fees, routed to a team Safe or a fee splitter.
- Launching KRATER through Krater Forge earns **no** builder share (Montra's self-dealing rule).

## Utility ideas (choose with counsel)
- Curator bonds for managed composites, slashed for breaking stated rules.
- Keeper bonds for rebalancing and harvest jobs.
- Fee discounts on Forge and Index when paid in KRATER.
- Votes on flagship basket recipes and rebalance rules.

## KRATER's own fees: 80/10/9/1 (founder, 2026-12-08)
After Montra's part: 80% basket shares for holders, 10% buy back and burn, 9% team, 1% gas for sending. Built and tested locally, not deployed (`docs/adr/0008-split-and-fast-buying.md`). **The lawyer must answer about the buy back and burn, and about sending shares, before any of it goes live or public.** Never describe the burn as a return or a reason for the price to rise.

## Proposed by the founder: buy back and burn KRATER from other launches (2026-12-07)
This is about the fees of launches by others, later. KRATER's own fees are above.

**Probably replaced:** later the same day the founder preferred giving KRATER holders basket shares (`docs/superpowers/specs/2026-12-07-krater-seasons-design.md`). The same 10% cannot do both.

**Not built, not reviewed by a lawyer, not announced.** New split of a launch's trading fees, after Montra's part:

| | Now in the code | Proposed |
|---|---|---|
| Token holders | 60% | 50% |
| KRATER buyback and burn | none | 10% |
| Feed | 20% | 20% |
| Deepen | 20% | 20% |

Example: 100 HYPE of buys on a 2% launch leaves 1.6 HYPE to split. Holders get 0.80 instead of 0.96, and 0.16 buys KRATER.

To settle before building:
- **Lawyer:** is it allowed, and what may we say about it? Never describe it as a return or a reason for the price to rise.
- **KRATER does not exist yet.** Either launches made before it keep 60/20/20, or the 10% waits in a contract. The first is simpler and holds no one's money.
- **Montra:** does a 10% slot that buys KRATER keep our builder pay? Their limit for a builder's slot is 20% of the creator split, but "linked address" is not defined (`docs/OPEN_QUESTIONS.md`, Montra 1).
- **Work:** a third fee recipient in `KraterLauncher`, a new contract that can only buy and burn KRATER, protection against people trading just ahead of its buys, failure-path tests and a security review.
- **Honest wording:** part of every launch's fees would then benefit KRATER holders. The site now says Krater takes no cut; that must change on the day this goes live, not before.

## Avoid without legal sign-off
Revenue share, buybacks marketed as returns, "stake to earn" yields, presales, airdrop promises.

## Order
**Changed by the founder on 2026-12-07:** KRATER and its first season basket come first, and launches for everyone later. Its job on day one is the season basket, so claiming basket shares must work on launch day (`docs/superpowers/specs/2026-12-07-krater-seasons-design.md`). It pays holders from fees, so it needs the legal sign-off above first. Before: only after Krater Markets and Forge were live.
