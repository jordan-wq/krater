# Before the website is public

The full ordered path to launching KRATER is `docs/KRATER_LAUNCH_PATH.md`. This file is its phase 6.

**The website speaks as if KRATER has launched (founder, 2026-12-08). Today that is not true.** Only the team can see the site, behind Vercel's login. Keep the login on, and share no preview or bypass link, until every box is ticked. If the site must open earlier, set `showKrater` and `showRoadmap` to `false` in `web/src/site.js`.

The build stops if `allowSearchEngines` is on while `showKrater` is on and `kraterAddress` is empty. Nothing in the code checks the login: that is up to us.

## True on chain
- [ ] KRATER is launched on Montra, and its address, read from Montra's registry, is in `kraterAddress` in `web/src/site.js`.
- [ ] The fee split is live: 80% basket shares, 10% buy back and burn, 9% team, 1% gas. Decided on 2026-12-08, and `KraterPour` accepts no other. It is set when KRATER launches on Montra.
- [ ] Buying back and burning KRATER works live. Built and tested on a fork (`KraterBurn`), **not deployed**.
- [ ] Shares are sent to holders with gas paid from the 1%. Built and tested on a fork (`KraterGas`), **not deployed**.
- [ ] Season 1's basket is chosen and public, and the bot runs for real, on a server that is always on. The site says buying happens every 25 minutes; GitHub's hourly timer cannot do that.
- [ ] The rules on the site match the contract: 100,000 KRATER on average, 12 hours to check a list, 7 public days for a new basket, a new basket about every two weeks, 3 public days for a new bot, team wallets left out.

## Allowed
**Founder, 2026-12-10: no lawyer review and no outside audit.** The two boxes below will not be ticked. Before the site is public, the lines that promise either must be corrected (see `KRATER_LAUNCH_PATH.md`, phase 7).
- [ ] The lawyer has answered about KRATER, its fees, the buy back, and these words. Terms and Privacy are no longer drafts.
- [ ] `KraterPour`, `KraterBurn`, `KraterGas` and `PourFiller` have had their outside audit. The site promises one before any contract of ours holds people's tokens, and `docs/EXECUTION_PLAN.md` (E6) asks for it. Then update every "not audited" line to what the audit really covered.

## On the site
- [ ] Every page read once more, line by line, against what is live.
- [ ] GitHub and X links filled in, or taken out of `footerLinks`.
- [ ] Older Vercel deployments stay behind the login.

## Stays off until it is real
- `showWallet`: the wallet button and Portfolio are made-up examples.
- `openLaunches`: the launch form is a try-out. While this is `false`, pages say "coming soon" and the form cannot be sent. Setting it to `true` does not make it work: it needs stage E5 first.
