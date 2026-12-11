# The path to launching KRATER, in order

Written 2026-12-10. Ties together `docs/EXECUTION_PLAN.md` (S1 to S5), `docs/LAUNCH_CHECKLIST.md` (what must be true before the site is public) and `docs/HANDOFF.md`. Update the boxes as things happen. Every mainnet action needs the founder's approval in chat for that action. Rough progress for engineering, outside audits not counted: about 60 to 65% (judgment, not measured).

**Who:** F = founder, C = Claude. **Gate** = what must be true before the next phase.

## 0. Decisions only the founder can make
- [ ] F: KRATER's fee, 2% or 3% (PR 12 records 3% on 2026-12-08, never merged), and the anti-snipe window.
- [ ] F: cash out and convert buttons in v1, or not (decides whether v1 needs a wallet).
- [ ] F: the bot's working money and its per-buy and daily limits.
- [ ] F: reader hosting and database (`docs/superpowers/specs/2026-12-09-own-reader-design.md`, step 4).
- [ ] F: builder code or not (earns on others' launches only; clashes with "no fees first version").
- [ ] F: Alchemy plan (credits need pay-as-you-go: check expiry, set a spending cap and alerts first).
- [ ] F: PR 12 (3% fee plan): read and decide.

## 1. Wallets and the Safe
- [ ] F: a wallet for the first Safe signer; give C the **public address only**. Some HYPE on Elysium for gas.
- [ ] F: create the Safe (design: `docs/superpowers/specs/2026-12-10-mainnet-safe-design.md`), then C reads it back from the chain.
- [ ] F: go to 2-of-3 (C's condition) before the Safe becomes `admin` or holds funds.
- [ ] F: a plain wallet for the bot's operator (the contract needs one that is not a contract) and the gas tank; per-trade and daily caps chosen.
- **Gate:** Safe verified on chain and recorded in `deployments/`.

## 2. Montra answers (S2)
- [ ] C drafts, F sends: how the builder terms treat a contract that is the creator; confirm the `Minted` and `Redeemed` event parameters; confirm the holder-rewards route and the standard 1 billion supply for KRATER; whether pools are planned for the stock tokens; what mYIELD is and who controls it.
- **Gate:** written answers, F decides. (No lawyer review at all, per the founder, 2026-12-10.)

## 3. Season 1 basket (S3)
- [ ] C: selection rules from data; basket rehearsed on a fork; its pool and how it is filled.
- [ ] F: approves the list and any spending.
- [ ] C: re-check the token list and pool depth right before deploy (EQTSLA was too thin on 2026-12-09).

## 4. Contracts ready to deploy
- [ ] C: write the deploy script. **There is none yet** (checked 2026-12-11).
- [ ] C: deploy script and constructor settings checked against ADR 0007 and 0008 (80/10/9/1, 100,000 KRATER minimum, 12 hours, 6 hours of sale, buys every 25 minutes).
- [ ] C: full rehearsal on a fork, all failure paths, then `security-auditor` re-review of any change.
- [ ] C: fork tests run at the pinned block (18668106) and once more at a current block, with the difference explained.
- **Gate:** read phase 7 (no outside audit).

## 5. The bot, for real (S3b)
- [ ] C: move it off GitHub's hourly timer to an always-on server (it must buy every 25 minutes); an alarm outside GitHub; the filler code check; re-review of the last fixes.
- [ ] F: approves live mode (`DRY_RUN` false), the wallet and the caps. Never before.
- **Gate:** a full practice run on a fork against current data, with no failed step.

## 6. Site (S4) and going public (see `LAUNCH_CHECKLIST.md`)
- [ ] C: KRATER page shows real figures (what each holder was sent, cash out, convert); risks page matches reality.
- [ ] C: a per-visit-code script rule before any wallet (`web/next.config.ts` still allows inline scripts).
- [ ] F: Vercel plan (Hobby is non-commercial), the explorer address in `web/src/site.js`, GitHub and X links.
- [ ] F and C: every box in `LAUNCH_CHECKLIST.md`. Keep the login on until then.

## 7. No outside audit and no lawyer review (founder's decision, 2026-12-10)
**There will be no outside audit and no lawyer review.** Consequences, so nobody forgets them:
- The contracts that will hold people's tokens (`KraterPour`, `KraterBurn`, `KraterGas`, `PourFiller`) are unaudited and cannot be changed once deployed. A bug can lose money for good.
- Nobody has checked the token, its fees or the buy back against securities or other law.
- Nothing may ever be called safe, audited or guaranteed (`CLAUDE.md`). The project's own tests and `security-auditor` reviews of anything that moves funds still apply; they are not an outside audit.
- Wording the founder wants: **you can always lose money, and this is not financial advice.**
- **Open, before the site is public:** the site still promises an outside audit ahead of any contract holding people's tokens (roadmap and open-launch answers) and mentions outside audits as a team-share use, and its Terms and Privacy pages are labelled "Draft for lawyer". Those lines would no longer be true. Not changed yet: the founder's instruction on changing the site is being confirmed.

## 8. Launch (S5), each step approved in chat
1. [ ] Deploy `KraterPour`, `KraterBurn`, `KraterGas` (and `PourFiller`) with the Safe as admin.
2. [ ] Launch KRATER on Montra with the fee route pointing at the pot; read its address from Montra's registry; set `kraterAddress` in `web/src/site.js`.
3. [ ] Name and open Season 1's basket and its pool (a new basket is public for 7 days before use).
4. [ ] Start the bot live with the caps; watch the first rounds.
5. [ ] Switch the site's flags and open the site (`LAUNCH_CHECKLIST.md`).

## 9. After launch
- [ ] Monitoring and alarms on, a named person who gets them, a written way to pause.
- [ ] Update `HANDOFF.md`, ADRs and every "not audited" line to what is true.
