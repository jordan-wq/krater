# Before the website is public

**The website speaks as if KRATER has launched (founder, 2026-12-08). Today that is not true.** Only the team can see the site, behind Vercel's login. Keep the login on, and share no preview or bypass link, until every box is ticked. If the site must open earlier, set `showKrater` and `showRoadmap` to `false` in `web/src/site.js`.

The build stops if `allowSearchEngines` is on while `showKrater` is on and `kraterAddress` is empty. Nothing in the code checks the login: that is up to us.

## True on chain
- [ ] KRATER is launched on Montra, and its address, read from Montra's registry, is in `kraterAddress` in `web/src/site.js`.
- [ ] The fee split is decided and live. The site says 80% basket shares, 10% buy back and burn, 9% team, 1% gas. `KraterPour` is built for 35/35/10/20.
- [ ] Buying back and burning KRATER works. **Not built today.**
- [ ] Shares are sent to holders with gas paid from the 1%. **Not built today.**
- [ ] Season 1's basket is chosen and public, and the bot runs for real.
- [ ] The rules on the site match the contract: 10,000 KRATER on average, 12 hours to check a list, 7 public days for a new basket, 3 public days for a new bot, team wallets left out.

## Allowed
- [ ] The lawyer has answered about KRATER, its fees, the buy back, and these words. Terms and Privacy are no longer drafts.
- [ ] `KraterPour` has had its outside audit. The site promises one before any contract of ours holds people's tokens, and `docs/EXECUTION_PLAN.md` (E6) asks for it. Then update every "not audited" line to what the audit really covered.

## On the site
- [ ] Every page read once more, line by line, against what is live.
- [ ] GitHub and X links filled in, or taken out of `footerLinks`.
- [ ] Older Vercel deployments stay behind the login.

## Stays off until it is real
- `showWallet`: the wallet button and Portfolio are made-up examples.
- `openLaunches`: the launch form is a try-out. While this is `false`, pages say "coming soon" and the form cannot be sent. Setting it to `true` does not make it work: it needs stage E5 first.
