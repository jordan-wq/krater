# ADR 0008: KRATER's fee split

**Superseded the same day by `0008-split-and-fast-buying.md`**, which has what was built. Kept as the first decision note. Its "not built" and 10,000 minimum lines are out of date.

**Status: decided by the founder, 2026-12-08. Not built in full, not tested in this shape, no lawyer's answer.** KRATER does not exist.

## Decision
After Montra's part, KRATER's trading fees go:

| Part | Goes to | Built? |
|---|---|---|
| 80% | Season basket shares for qualifying holders, through `KraterPour` | Contract built. It holds no percentages: it takes what its fee slot pays |
| 10% | Buy KRATER back and burn it | **No** |
| 9% | Team | A fee slot, set at launch |
| 1% | Gas for sending shares | **No.** Which wallet gets the slot is open |

This is what the website already says. It replaces the split of 2026-12-07 in ADR 0007 and the season design (35% HYPE for holders, 35% basket shares, 10% basket pool, 20% team). The 60/20/20 split for tokens launched later is not changed.

## What it changes
- **Wallets under the minimum (10,000 KRATER on average) get nothing**, apart from HYPE that a sale could not spend. Before, every holder earned HYPE.
- **No money goes to the season basket's pool.** Claiming and cashing out were designed to work without that pool.
- **Montra's four fee slots are all used:** shares, burn, team, gas. No slot pays holders in HYPE.

## Open before any code is trusted
1. **Does the fallback still work?** `KraterPour` sends unspent HYPE, and idle HYPE, to the KRATER token to be paid to holders. Every fork test of that had a holder slot in the split. Without one it is **untested**. If the token refused the HYPE, it would wait for later rounds, and `giveIdle` would fail.
2. **Is 1% enough for gas?** The bot opens a round when sending costs up to 5% of it. The gas slice is 1.25% of what a round gets. At 0.5 gwei and 1,000 holders, 5% means rounds of 0.8 HYPE and 1.25% means about 3.2 HYPE. The bot's rule has to change, or someone pays the difference.
3. **Will Montra accept a 1% and a 10% slot like this at launch?** Untested.
4. **The burn contract:** only buys and burns, protected against people trading just ahead of it, failure-path tests, security review.
5. **Lawyer:** the buyback and burn, and the words on the site (`docs/TOKEN_PLAN.md`).
