# Where Krater stands

**Last updated: 2026-12-11 (night).** Start here. Update this file after every major change (rule in `CLAUDE.md`).
If it disagrees with the code or `git log`, trust those and fix this file.

## Start here (2026-12-11 night)
**Founder: v1 is just launching KRATER; everything else is v2.** Read `docs/KRATER_V1_FOCUS.md` first: what is left before launch, the decisions waiting, the backlog and the state of GitHub. Where older text below disagrees with it, it wins. Note two things it found: pull request 12 records a 3% fee decision that older lines here (2%) do not have, and there is no deploy script.

## Earlier: where we stopped (2026-12-09 night)
**Done today, all committed on `phase-1`, nothing pushed (40 commits ahead of `origin/phase-1`):** merged `main` into `phase-1`; sanity check (tests green, no secrets, site text matches contracts); website review items fixed (old figures, Risks claims, token addresses, fake samples, a script rule that still allows inline scripts); what the Nest USDC-pool hooks are (one wallet can change them, EQNVDA differs); research on Elysium and Montra features (`docs/FEATURE_OPPORTUNITIES.md`); own chain reader steps 1 to 3 (off by default, see "Own reader"); Elysium testnet facts. Fork tests need anvil pinned to block 18668106.

**Zap code check (2026-12-11).** Montra's build guide (https://composites.montramarkets.xyz/docs/build) was compared with our code by reading it. The one gap found, no saved fingerprint for the zap, is closed in the pour bot (`assertZapCode`, pin in `keeper/src/codehashes.ts`): other code means an alert and no sale. Unit tests, the bot's fork test and a `security-auditor` review (nothing above low) were done. Left open: the check runs when the bot plans, while `PourFiller` reads the zap from the registry again at execution, so recheck before any live send; a future proxy zap would also need its proxy slots checked (today's zap has none); a changed zap is only noticed during a sale.

**Basket check before naming it (2026-12-11).** `npm run preflight -- --target rpc --basket 0x...` in `keeper/` (read-only): two prices per part (our pools and HyperCore's public API), what each pool takes within 5%, and a first price or a refusal. Unit tests pass; tried live on ELON and MEGACAP (sources within about 1%) and on COMPUTE (within about 2.2%). Tokens sold through Nest USDC pools are priced with the website's method, moved to `keeper/src/usdc-pools.ts` so there is one copy; the check also quotes buying through them, warns about them, and refuses one with no second price. A `security-auditor` review (static, not an audit) found the buying quotes were never compared and thin pools or failed lookups still passed; all five findings are fixed with tests. Not stopped on purpose: a "low" confidence quote, since the minimum pool depth is a founder choice. The fixes were not re-reviewed; no fork test (a fork cannot copy HyperCore); the 3% gap limit and book limits are placeholders the founder has not chosen; slow on baskets with many tokens.

**Collateral and lending are now planned (founder, 2026-12-11).** Steps C1 to C3 in `docs/EXECUTION_PLAN.md`, the founder's version rather than the research's. C1 has its share-value contract (`contracts/src/CompositeValuer.sol`: unit and fork tests, two internal reviews, not deployed, not audited). It has no price source to read. The exit depth panel is built (`web/src/server/depth.ts`, `web/src/live/depth-panel.js`): one internal review, its fixes not re-reviewed, production build passed before the push, not live. It takes 15% of the site's chain-request limit (the baskets, launches and rest shares each went down), and five baskets do not all fit in one quarter hour, so a later one can show "used up its chain reads" for a while. The founder said not to build the HyperCore adapter yet. The founder's next plan is in `docs/NEXT_PLAN.md` (work on part of it starts 2026-12-12).

**Waiting on the founder** (the full ordered path is `docs/KRATER_LAUNCH_PATH.md`). **Founder, 2026-12-10: no outside audit and no lawyer review.** Details and what on the site becomes untrue: phase 7 there. Older lines in this file and the plans that wait on a lawyer or auditor are overtaken by this
1. Create the Safe on mainnet. **Designed 2026-12-10, founder chose 1-of-1 first, to be created later** (`docs/superpowers/specs/2026-12-10-mainnet-safe-design.md`; design not yet approved). Needs from the founder: a wallet (hardware wallet recommended) and its public address only, a little HYPE on Elysium for gas, and approval in chat for the transaction. Claude's condition: go to 2-of-3 before the Safe becomes `KraterPour` admin or holds funds. Addresses: `docs/ELYSIUM_BRIEF.md`.
2. Alchemy credits: **the founder reports we got them** (said in chat, after applying 2026-12-09). Amount and terms not recorded yet. The node has not been changed to use them yet.
3. Builder code (earns on others' launches only): wanted or not? It clashes with "no fees in the first version".
4. Reader step 4: where the sync job runs and which database (Vercel timer plus a free database, GitHub Actions, or a small server).
5. Say whether to show "can be changed by one wallet, no delay" next to the one-pool warning (declined for now).
6. PR 12 (3% fee plan) is open and was not read in this session.
7. Untracked and left alone on purpose: `marketing/` (another session), `.claude/launch.json`, `docs/mockups/`.

**Parked:** Elysium testnet (founder, 2026-12-09: ignore for now). The faucet is at `https://testnet.elysium.kinetiq.xyz/faucet`; Krater cannot run there (no Uniswap v4 or Montra). Mantra/mYIELD in-app staking: not recommended, see the feature doc.

**Still open in the code:** the launch-form wording and unmarked pretend wallet (skipped by request); a nonce-based script rule before any wallet; the two EQTSLA-sensitive launcher fork tests only pass at the pinned block; HyperCore price reads are not live (second price source for the one-pool baskets); the saved-events file is never pruned.

## What we are building
Krater Eruption: a person or a community launches a Montra token and a basket holding it. Trading fees are split between token holders and a
pot (the krater). A full pot pays out slowly: part buys tokens into the basket ("feed"), part becomes locked liquidity in the
basket's pool ("deepen"). Why and how: `docs/adr/0006-krater-eruption-direction.md`.
Original design: `docs/superpowers/specs/2026-12-06-krater-eruption-design.md`.

## Stages
| Stage | State |
|---|---|
| E1 Prove the idea on a fork | Done |
| E2 Pot contract | Built, tested and reviewed inside the project. No outside audit |
| E3 Launcher | Built, fork-tested and reviewed inside the project. No outside audit. In `main` |
| E4 Web page | **We are here.** On usekrater.xyz since 2026-12-07, behind the login: real figures for the five featured baskets, with token logos (see "Logos, AI Boom and the missing prices"), endpoints for launches and price readings (tried on a local fork), one file per page, and easier settings. **The founder's new Home page is live since 2026-12-07** (see "New Home page"). Reviewed once inside the project; **some findings are still open** (see "Website review"). No wallet. Sample parts stay marked |
| S1 to S5 KRATER and its season basket | **Next (founder, 2026-12-07).** S1 fork test done, on `phase-1`. S2 (lawyer and Montra questions) **done per the founder, 2026-12-09; Montra's answers are not recorded here yet**. S3b (shares for holders, buy back and burn, gas paid) rebuilt on 2026-12-08 for the 80/10/9/1 split and tested locally, with its bot in practice mode, no outside audit |
| E5 Launch form and recorder | Not started. Waits until after KRATER |
| E6 Lawyer, outside auditor, mainnet | Not started |

Gates: `docs/EXECUTION_PLAN.md`. No contract is deployed and nothing is audited.

## Website hosting (set up 2026-12-07)
- Founder decision: the site is **not public yet**, only for the team.
- Vercel project `krater` (account `mcnuttjordan561-2288`, Hobby plan). Vercel Authentication covers **all** deployments, custom domain included. Do not turn it off without the founder's say.
- `usekrater.xyz` and `www.usekrater.xyz`. Registrar and DNS: GoDaddy. Records: `@` A `216.198.79.1` and `64.29.17.1`; `www` CNAME `5c28bbce67262960.vercel-dns-017.com`.
- Live version: `0cecc2c` or later (the new Home page, merged 2026-12-07). Vercel reports it ready, and signed-out visitors get the login on every address of the project. The first site (`20efa9e`) is archived as the git tag `archive/first-site`. Connected to GitHub `jordan-wq/krater` at the founder's request (production branch `main`). The project's root directory is `web`, so a manual `vercel deploy --prod` must run from the repo root, not from `web/`. A push or merge to `main` that builds replaces the live site; pushes to other branches get previews behind the same login.
- Checked 2026-12-07: signed in, `/`, `/explore`, `/launch` and `/risks` load; signed out, the three addresses redirect to the Vercel login.
- **How live figures came to Vercel (2026-12-07; the speeds here are from before the speed work below).** The build now makes the file lists Vercel needs, and the last basket reading is kept in Vercel's shared cache (new package `@vercel/functions`, pinned to 3.4.3). Checked on the preview https://krater-8ja5n7cq4-mcnuttjordan561-2288.vercel.app: the first basket read took 44 seconds (Vercel allows 300), later ones about a second or less, a refresh finished after the visitor had their answer, and signed-out visitors get the login. The endpoints and page addresses were checked there; Home and Explore were looked at in a browser from a local build. Why it is slow: of about 55 seconds, 17 are checks that the Montra contracts are the real ones and the rest is the free node's limit (about 25 calls in a burst; asking faster gets refused). The last reading is now kept between versions of the site for 7 days and shown at once, marked old, while a new one is read. A node with an API key would shorten the read itself (`KRATER_RPC_URL`; founder's call). COMPUTE showed no total value because EQANT and EQMU had no price. Launch history still needs a small database before `KRATER_LAUNCHERS` is set there (`web/README.md`, "Before putting it online"). Founder's call.
- Before going public: Vercel's Hobby plan is for non-commercial use, so check whether Krater needs Pro.

## E2: done and left
- Done: `contracts/src/KraterPot.sol`. Test counts are under E3.
- Second review: no new critical or high problem, three fixes only partial. Details, known limits and launcher rules are in ADR 0006.
- Guard-removal check on the final pot: 100 changes, tests without the fork missed 3. Two overlap with other checks (a hook check, and a failed-tip check plain wallets should never trigger). A fork test covers the third, rounding of feed amounts.
- Added later: a frozen or broken token no longer has to lock the money. Reviewed twice; only low points are left (ADR 0006, "Frozen tokens"). 270 bytes of room are left in the contract.

## E3: done and left
- Done: `contracts/src/KraterLauncher.sol`. At fork block 18668106 all 141 contract tests passed (80 unit and invariant, 61 fork).
- **Fork block must be pinned to 18668106 (checked 2026-12-08, no contract changes).** At the live chain (block 20598602) the same two tests, `attack_launchAtAPushedUpPrice` and `oneHonestReadingAnHourIsEnough`, fail with `PoolTooThin(EQTSLA)` on their *control* launch: the EQTSLA pool is now too shallow for a 20 HYPE, 70%-EQTSLA basket, so it is a market change, not a test bug, and a bigger push would not help. Pinned: 220 passed, 0 failed, 0 skipped (all suites, `--isolate`). The launcher's EQTSLA listing should be re-checked before any deploy (see item 5 under speed work).
- Guard-removal check on the launcher: 70 protections or steps changed one at a time. The tests missed 1, which a corrected test now catches.
- Three review rounds inside the project. The last confirmed the final price rule. Findings and what stays open are in the launcher design.
- **Most important open point:** the "locked" seed is only protected against a creator trading part of it back if independent people record prices. Two recorders at random times are a condition for deployment, and the page must show real current values, not the seed. Details: the launcher design.
- Left for later stages: recorders and keepers (E5), the web page (E4), a deploy script, checking the token list and Elysium's gas limit per transaction again before deploying.

## Secrets and copying (checked 2026-12-07)
- A pattern search of all git history and the browser files found no keys or passwords. The repository is private and only the founder has access. Not a full security audit.
- `LICENSE` says all rights reserved, in the name "Krater". **For the lawyer:** the legal owner's name and the wording.
- The Vercel project has one "automation bypass" secret (made 2026-12-07, not in git) that skips the login. The founder was told to delete it if unused.
- Search engines are asked not to list the site (`allowSearchEngines` in `web/src/site.js`).

## Founder decisions
- **Vision (founder, 2026-12-11):** Krater is the operating layer for Montra Composites. `docs/VISION.md` has it, with what is really built. It approves nothing that was waiting for its own yes.
- **Docs first (founder, 2026-12-11):** a strict Montra and Elysium doc-adherence rule is now in `CLAUDE.md`. Its Montra invariants were checked against `composites.montramarkets.xyz/docs` that day. Existing code has not been reviewed against the rule. Open: `ITokenPrices` is only a sample interface, and the keeper prices parts with executable sell quotes.
- Launches are for individuals as well as communities. Write and design for both.
- **KRATER's own fees (founder, 2026-12-08): 80% basket shares, 10% buy back and burn, 9% team, 1% gas. The season's basket is bought every 20 to 30 minutes, always; shares are sent about once a day.** Built, see "KRATER's contracts" below and ADR 0008. It replaces the splits named in older lines here.
- Fee split of launches by others: **60% token holders, 20% feed, 20% deepen.** This is what the code does. On 2026-12-07 the founder proposed 50% holders, 10% KRATER buyback and burn, 20% feed, 20% deepen: not built, needs a lawyer and Montra's answer first (`docs/TOKEN_PLAN.md`).
- Goal (founder, 2026-12-07): **what each basket share holds must grow over time from fees.** That is what feed does, so feed stays. A deepen-only pot was discussed and does not meet this. The feed and deepen parts may change (suggested to the founder: 30% feed, 10% deepen); not decided. Before mainnet, look again at ADR 0006 M-2 (a large holder for about 30 minutes can take most of what is fed in that time).
- **Direction (founder, 2026-12-07): whoever holds the KRATER token gets a share in our own composite, which is replaced by a new one from time to time.** Draft design with the open decisions, lawyer questions and first test: `docs/superpowers/specs/2026-12-07-krater-seasons-design.md`. Nothing is built for the site, and the lawyer comes before any announcement.
- **Order (founder, 2026-12-07): launch only KRATER and its basket first, and open launches to everyone later.** The pot and launcher are kept for that later step. Steps S1 to S5: `docs/EXECUTION_PLAN.md`. S1 is done: hold, earn, claim as shares, cash out and convert all worked on a fork using only Montra's contracts, at about 0.6% each way (results in the design). **Holders only hold (founder, same day): half of their part comes as HYPE and half as basket shares, sent to their wallets, on launch day.** Receipts were dropped. See "KraterPour" below and ADR 0007. The founder also wants a public roadmap: draft in `docs/ROADMAP_DRAFT.md`, **not to be published before the lawyer answers**. Next: S2, the lawyer and Montra, and the bot.
- First basket shares: locked in the basket's pool for good. The person launching pays for them and cannot get that money back.
- No fees for the creator or for Krater in the first version.
- The arbitrage bot and its contract were removed. They are in git at `563b19f`. Do not rebuild them.
- Perps and the "Pi" name were dropped. Stock tokens are back in scope for launch baskets (next line); other stock-basket ideas are in a separate chat.
- Baskets may hold the new token, HYPE, stock tokens and other approved tokens. The page will have featured baskets.
- Use Montra's site for composite pool ids, not our own derived list. Contract addresses still come only from the sources in `CLAUDE.md`.

## Waiting on the founder
- **A server for KRATER's bot** (see "KRATER's contracts"), and the lawyer's answer about the buy back and burn.
- **The block explorer's address.** `elysium.kinetiq.xyz` answers our checks with a bot test, so we could not confirm it. Once someone has looked, put it in `explorer` in `web/src/site.js` and the addresses on Home become links.
- Website: feedback on the live pages. Still needed for E4: a wallet and the launch form (E5). Settings and how to change the site: `web/README.md`. Launcher design: `docs/superpowers/specs/2026-12-06-krater-launcher-design.md`.

## Speed, then more tokens (founder started the speed work on 2026-12-07)
The founder wants speed first, then more tokens such as Amazon.
1. A node with an API key: done. The founder's Alchemy address (free plan) is in Vercel as the secret `KRATER_RPC_URL`, and the public node as `KRATER_RPC_FALLBACK_URL`, for Production and Preview (2026-12-07). The address never goes in the repo. The key was pasted in a chat; the founder chose to keep it.
2. **Done, live, not independently reviewed:** bundled pool reads (Multicall3, accepted only if its code hash is the published one), prices every 3 seconds at one block for the whole site, slow checks every 10 minutes, baskets shown one by one, contract checks side by side (`concurrency` in `keeper/src/registry.ts`, default 1, so the keeper behaves as before). Measured once on the public node with nothing saved: first basket after about 20 seconds, all four after about 30 (about 57 before). On Alchemy from the founder's computer, two runs: about 9 and 15 seconds, no refusals. Tests: website 69 passed and 3 skipped, keeper 169 passed and 20 skipped. Checked on the private preview of `36b4702` (https://krater-jtcd64ld6-mcnuttjordan561-2288.vercel.app): the first answer, with two baskets, took 2.6 seconds, all four were there within about 6, and later answers took 0.1 to 0.2 seconds. Some price updates took 6 seconds instead of 3 there; the fix (`PRICES_EARLY_MS` in `web/src/server/baskets.ts`) is in the commit after it. Not tried since: a local fork with launches. How it works: `web/README.md`.
3. A small database filled by a background reader. Pages then never wait for the chain, and it is also what launch history needs on Vercel.
4. More baskets on the site: Montra's factory now counts 33, our snapshot has 27. Make a new snapshot. All of them on the free node would be far too slow, so after 1 to 3.
5. More tokens for launches. Read on 2026-12-07 (block 19539367): EQAMZN, EQAAPL, EQGOOG, EQMETA and EQMSFT have a plain 0.3% HYPE pool with **no liquidity at the current price**; EQMU, EQNVDA and EQANT have no usable HYPE pool. (They do have USDC pools with a hook, found on 2026-12-08, but the launcher cannot use those.) The launcher needs a pool that takes a 10 HYPE buy within about 5%. No contract change is needed once a pool is deep enough: the list is set when the launcher is deployed. Ask Montra how these tokens are bought today and whether pools are planned.

### Basket prices, chart and activity (asked for by the founder, built 2026-12-07)
**In `main` and live since 2026-12-07, not independently reviewed.** Website tests then: 80 passed, 4 skipped; build passes. Looked at in a browser from a local build: ELON, COMPUTE and BEDROCK pages and Explore, and BEDROCK at phone width. Checked by script on the private preview of `0051860` (https://krater-gc27swmti-mcnuttjordan561-2288.vercel.app): all four baskets have prices over 7 days and 40 activity rows, the first history answer took about 3 seconds and later ones under half a second, and signed-out visitors are redirected to the login. The preview's pages were not looked at in a browser.
- **Dollars** beside the HYPE figures, from one HYPE/USDC pool (about 14,500 HYPE of virtual reserve). Shown as "about" and left out if the pool falls under 1,000 HYPE. The limit is our guess.
- **24-hour change, volume and trades, a chart (24 hours and 7 days) and an activity list** (bought, sold, minted, redeemed), from chain events. Change and chart are in HYPE. No database: a new server copy reads the week once (about 12 seconds in two local runs, including the contract checks), then only the newest part. How it works: `web/README.md`.
- The parameters of Montra's `Minted` and `Redeemed` events were worked out from real events, not from published source. Ask Montra to confirm.
- Volume counts every trade, also bots that mint and sell in one transaction.
- **EQANT and EQMU** had no price here at first, because only plain pools were searched. Solved on 2026-12-08, see below.
- **Elysium's own HyperCore price reads:** the docs say about four weeks after mainnet, with no address or ABI published. Check again.

### Logos, AI Boom and the missing prices (asked for by the founder, built 2026-12-08)
**In `main` and live since 2026-12-08 (`1ba74dc`), not independently reviewed.** Vercel reports it ready, and signed-out visitors still get the login. The live pages themselves were not looked at. Nothing in `keeper/` or `contracts/` changed. Website tests: 107 passed, 6 skipped; build passes. Looked at in a browser from a local build at 1440 and 375 pixels: Home, Explore and the AIB page.
- **EQANT, EQMU, EQMSFT, EQGOOG, EQMETA, EQAMZN and EQNVDA now have prices.** They trade against USDC in pools inside Uniswap's own PoolManager. Montra's site names the pool for six of them. It names none for EQNVDA: we found that pool on chain, and its hook has exactly the same code as the other six. One reading on 2026-12-08: COMPUTE about $44.63 (Montra about $45), AIB about $97.04 (Montra about $100). Ours is what a sale would bring after fees, so it is a little lower.
- **The limits:** each price comes from one pool. The pools run code by others (Nest). That code is a small forwarder, so it can probably be changed; we did not read what it forwards to. A quote counts only within 5% under the pool's own price. The pages warn about it. This is for showing a value, not for trading.
- **AIB "AI Boom" is the fifth basket.** Made by someone outside Montra, only about $78 in it on 2026-12-08, and buying about 0.07 HYPE of shares (about $4) moves its price 2%. The pages say so. 
- **Changing the baskets is one command** (founder's wish, 2026-12-08): `npm run baskets` in `web/` adds, removes and orders them, for any basket made with Montra, also ones not in our snapshot. The list with everything the website needs is `web/src/featured.json`; the website no longer reads the site-pools file. EQAAPL has a price too, its pool is named on Montra's site. How to use it: `web/README.md`.
- **Token logos, amounts and values** on Home, Explore and the basket pages. The pictures come from Montra's site and belong to the companies. **The founder says the lawyer allows them** if the docs say that we do not represent the companies (2026-12-08; we have no written copy). That text is in the site's Docs under "Company names and logos", in the FAQ and the draft Terms, and in short on Home and the basket pages. Do not remove it while logos are shown.
- **Cost:** a price read is 6 requests instead of 4, so Alchemy's free plan covers about 5 hours a day with a page open instead of about 7 (estimate).

### What the Nest hooks are (read on chain 2026-12-08, block ~20.6M; no source code was available, so this is from storage and calls only)
- Each USDC-pool hook is a tiny proxy (same 203 bytes of code in all eight we looked at) that forwards to an implementation set in the standard EIP-1967 slot. It is a UUPS contract (it has `upgradeToAndCall`) managed by OpenZeppelin `AccessManaged`; its `authority()` is `0x7ea6ecbb533cb34aca1ca427cf60bf05caa3e8cb` (checked for EQANT and EQNVDA only).
- **It can be changed.** Role 4 in that access manager may call `upgradeToAndCall`. Today one holder has it: `0xeaf38993240ab0a5d4823eb8410bd11bb6c23ca5`, a plain wallet (no code), with **no execution delay**. An earlier holder (`0xfd93...cb06`) was revoked at block 7593953. So one key can swap the hook's code at once. Not checked: who holds the admin role (0), and the guardian role (2). The 86,400 s delay seen is the target admin delay (changing which role may call what), not a delay on upgrades.
- **Seven hooks share one implementation, EQNVDA's does not.** EQANT, EQMU, EQMSFT, EQGOOG, EQMETA, EQAMZN and the eighth listed hook point to `0xbb17...2ddf` (20,403 bytes). EQNVDA's hook `0x005a...bde3` points to `0x6dbc540577afc158c6f7759f5016088b9d00d565` (14,093 bytes). The function lists are almost the same (the shared one has one extra selector, `0x8c8b5709`, unknown). Earlier notes said the EQNVDA hook has "exactly the same code": true for the proxy, **not** for what it runs. Treat EQNVDA as less established.
- What this means for the price: the "one pool, code by others" warning is right and now has a reason. The existing guard still holds in part: a quote counts only if within 5% of the pool's own price kept by Uniswap's contract, which the hook cannot change on its own. Not a replacement for a second source.

## Own reader, steps 1 to 3 (2026-12-09)
`keeper/src/event-sync.ts` saves chain events with a cursor, reorg detection, gap reporting and a flood limit. `keeper/src/event-store-sqlite.ts` keeps them in a SQLite file (Node's built-in `node:sqlite`). `web/src/server/basket-events.ts` saves the five baskets' trades, mints and redeems. On the fork the saved copy equals the live history exactly (348 items). Tests: 13 + 11 in `keeper/test`, one fork test in `web/test/fork`. **Not used by the website yet**, no outside review; reorg and a killed job are not tried on a fork. **Step 3 is built and off by default:** set `KRATER_EVENTS_DB` and run `npm run sync-events` in `web/`; history answers then come from the file when it is fresh and complete, else from the chain. The file is never pruned. The script has not been run to completion on a fork. Next: step 4, where it runs (founder's call). The database and host are still the founder's call; `node:sqlite` needs a recent Node, and Vercel's is unchecked.

## Alchemy credits (2026-12-09)
The founder applied to Alchemy's Elysium credit program on 2026-12-09 (up to $10,000, approval is Alchemy's call, answer expected within about 5 business days). Draft text: `docs/ALCHEMY_APPLICATION.md`. The usage estimate given was rough: about 8 million requests a month now, 20 to 30 million at launch scale (not measured). **Result (founder, in chat): credits received.** Amount and terms not recorded; `docs/FEATURE_OPPORTUNITIES.md` not updated yet.

## Sanity check (2026-12-09, after merging `main` into `phase-1`)
- Contracts: 246 passed, 0 failed (with fork tests, anvil pinned to block 18668106). Keeper: 188 passed, 22 skipped, typecheck clean. Website: 109 passed, 4 skipped, typecheck and build clean.
- No secrets or key files in tracked files. No hardcoded addresses in `contracts/src`; the keeper holds only code hashes. No "audited", "guaranteed" or "risk-free" claims in the website.
- Site text for KRATER (80/10/9/1, 100,000 minimum, baskets every two weeks, buys every 25 minutes) matches the contracts and ADR 0008. The 60/20/20 split on the site is for launches by others and is correct.
- Not covered: the website's open review items (see "Website review"), the EQTSLA pool being too thin on the live chain (see E3), PR 12 (3% fee plan, open, not read here), and the one-wallet upgrade power over the Nest hooks. No outside audit; nothing here is deployed.

## Website review (2026-12-07, paused by the founder to commit)
Three reviews inside the project (security, bug testing, code) of `web/src/server`, `web/src/live` and `web/app/api`. The fixes have **not** had a second look.

Fixed:
- Visitors can no longer use up the chain reads by opening many list pages: each launch is read once and shared, and each kind of read has its own limit.
- One launch that cannot be read leaves a gap instead of taking the list down.
- Flooding a pot with tiny or empty events can no longer break the list, grow the file without end or push eruptions out of the history.
- A restarted test chain no longer leaves launches that do not exist. A second node cannot change the saved history, and is asked which chain it is on first.
- During an outage a new launch is no longer called "not a Krater launch". A hanging node no longer holds a page when there is an older answer.
- "May be spent now" is 0 while payouts cannot happen. The basket cache setting works. A bad setting no longer crashes the basket addresses. Error texts no longer show node addresses.

Done 2026-12-09 (checked in a local build; not independently reviewed): items 1, 2, 4, 5, 6, 7 (partly) and 8 (partly) of the earlier list.
- Old figures: a good answer older than three poll periods with nothing newer is shown as old, and a tab coming back redraws at once (`web/src/live/store.js`).
- Risks page: removed the claims the site did not meet (three confirmations, countdown/volume wording, "Who holds shares" breakdown, country reminder); the large-holder risk now says it cannot be prevented.
- Basket tables show a short address under each token and "Not a featured token" for tokens we do not know. "Not every token has a price" and "Not read" were reworded.
- Explore: the made-up kraters stay hidden while another page of launches loads.
- **Scripts rule (partly):** `next.config.ts` now allows scripts, connections, images and fonts only from the site itself (checked: home, Explore and a basket page load, no violations). It still has `'unsafe-inline'` for scripts, so it does **not** stop an injected inline script. **Before a wallet is added, replace it with a per-visit code (nonce) set in middleware.**
- Tests: `web/test/live-store.test.ts` (4 tests) covers the store. `views.js`, `live.js` and the other live files still have none.
- Left out on purpose (founder, 2026-12-09): the "Launched ... on Krater" text and the unmarked pretend wallet in the launch form.

## Website code layout (2026-12-07)
The one large page file was split: `web/src/ui/pages/` has one file per page, `web/src/ui/shared/` the common pieces, `web/src/ui/engine.js` starts the site (the folder was `web/src/preview/`). Which file to edit: `web/README.md`. Old and new code drew identical pages in a temporary comparison test (not kept); tests, typecheck and build passed. The page files themselves were not reviewed in full. `web/src/live/views.js` was not split.

### Launch words, mint and the top bar (asked for by the founder, built 2026-12-08)
**In `main` and live behind the login since 2026-12-08 (https://github.com/jordan-wq/krater/pull/8, `525caea`), not independently reviewed.** Vercel reports the version with both pull requests ready, and signed-out visitors still get the login. The live pages themselves were not looked at. The founder wants the site to speak as if we have launched, because the public will only see it once we have.
- **The site now says things that are not true yet. `docs/LAUNCH_CHECKLIST.md` must be done before anyone outside the team can see it.** This replaces the older notes that KRATER is marked "Planned".
- Open launches are "coming soon" in the top bar, the headline, their own section, the roadmap, Explore, Launch, How it works and Docs.
- The pretend wallet, Portfolio and the pretend launch are switched off, because without the "Preview" banner they looked real. "Not audited", the risk lines and the Sample marks stay.
- Terracotta is gone. Mint is the main colour, sky blue the second one in charts. The top picture was recoloured from the original (in git).
- Top bar: one logo on all pages, larger and level with the name, links in the middle.
- The roadmap still promises an outside audit before any contract of ours holds people's tokens. So KRATER's payouts need that audit first.

### New Home page (founder chose it 2026-12-07, built the same day)
**Merged and live through https://github.com/jordan-wq/krater/pull/3 (`0cecc2c`), not independently reviewed.** The founder's page is now Home, with live figures. How it works, what is live and what is an example: `web/README.md`, "The Home page".
- KRATER, roadmap and launches are **on** in `web/src/site.js`. That is only for the team behind the login. **Before the site is public: `docs/LAUNCH_CHECKLIST.md`, or switch `showKrater` and `showRoadmap` off.** Off leaves the text out of the build; tried on 2026-12-07 with all three off: none of the words searched for was left in the built files.
- The first site was archived at the founder's request: git tag `archive/first-site`. Its Home page about launching (`/launch-home` for a short while) was then taken off the site. Explore, the launch form and the other pages stay.
- Words that were untrue or promised too much were corrected: the list is in the pull request.
- Tests: website 96 passed, 6 skipped; typecheck and build pass. Looked at in a browser from a local build with real data at 375, 768, 1280 and 1440 pixels. Prices, weights, volume, trades and addresses compared with the API. Also tried: less motion, keyboard, readings that fail or get old, settings on and off, and all other pages opened from Home.
- Private preview of `90c9630` checked the same day (https://krater-git-claude-home-live-0373c4-mcnuttjordan561-2288.vercel.app): live figures at 1440 and 375 pixels, no errors, and signed-out visitors get the login there and on usekrater.xyz.
- Not tried: a real phone, Safari or Firefox, and a screen reader.
- What went to `main` with it from `phase-1`: basket dollars, charts and activity (`0051860`), the KRATER season docs and fork tests, `KraterPour` with its list tool and practice bot (`b404bac`) and `PourFiller` (`5c74d27`). Nothing is deployed on chain by a merge. The bot's GitHub timer starts to exist on `main`, but every run is skipped until the repository variable `KRATER_POUR` is set.
- The main checkout has uncommitted edits by another session to the old `home.js`, `how-it-works.js` and `state.js`. They are not in this branch and will clash: the old `home.js` is gone, and the new one is another page.

## KRATER's contracts: 80/10/9/1, buying every 25 minutes, burn, gas paid (2026-12-08)
Asked for by the founder and built the same day, merged into `main` the same day through https://github.com/jordan-wq/krater/pull/9 (`d994c83`). **Not deployed on chain, no outside audit, the lawyer has not answered.** Design, limits and settings: ADR 0008.
- `KraterPour` (rewritten) buys basket shares every 25 minutes and hands them to a daily holder list. `KraterBurn` buys KRATER and burns it. `KraterGas` pays back the gas for sending shares.
- Tests: all 246 contract tests pass with the fork. Keeper: 188 pass without the fork, and the fork tests of the bot and the holder list pass. The keeper's other fork tests were not run again; their code did not change. Website: 109 pass, 4 skipped, the build passes. The "You hold" part was looked at in a browser at 1440 and 375 pixels; one sentence in it changed after that.
- Reviewed twice inside the project. No high finding; everything found was fixed or is said in ADR 0008. **The last fixes were not looked at again.**
- **For the founder to know:** buying needs 0.1 HYPE waiting, else it waits longer. One burn is at most 0.25 HYPE, about 14 a day; more waits. Buying pauses for about 12 to 24 hours when a season changes. Launch with Montra's 2% fee.
- **Minimum holding is now 100,000 KRATER on average (founder, 2026-12-08, was 10,000).** Set when the contract is deployed; it can be lowered later, never raised. Wallets under it get no shares, and there is no HYPE part any more. Changed in the docs, the site's words and the fork test. Why: ADR 0008.
- **Baskets change about every two weeks (founder, 2026-12-08, was three months).** The contract does not enforce it: the admin must propose each basket at least 7 days before. Buying pauses for 12 to 24 hours each time, about 4 to 7% of the time (ADR 0008). Not planned yet: who picks and makes about 26 baskets a year.
- **Waiting on the founder:** where the bot runs. GitHub's hourly timer is too slow; it needs a small server that always runs. It stays in practice mode until then, and its live mode is separate work.

## KraterPour: shares for people who only hold (2026-12-07)
**The first version. Its split, rounds and HYPE payouts were replaced the next day, see above.**
Founder's decision, built the same day: `contracts/src/KraterPour.sol` and the holder list tool in `keeper/src/holders*.ts`. Design, limits and what people must trust: ADR 0007. **In `main`, not deployed, no outside audit.**
- Tests: 48 unit tests for it (random sequences included), 5 fork tests with Montra's live contracts (plus the filler's), and one fork test in which the contract accepts a list made by the tool.
- On the fork, two holders who never sent a transaction got HYPE and basket shares. The round paid 0.16% above what the shares cost to make.
- **Minimum holding (founder, same day):** only wallets that held at least a set average amount get shares. Smaller ones still earn HYPE. It can be lowered later, never raised.
- KRATER must launch with Montra's standard 1 billion supply, and the bot's wallet must be a plain wallet.
- Reviewed three times by the security-auditor. No high or medium finding is open in the contract; the rest was fixed or disclosed, see ADR 0007. This is not an outside audit.
- **Founder's choices (2026-12-07):** 70% of the fees after Montra's part to holders, half of that as basket shares; 10% pool, 20% team. Minimum holding 10,000 KRATER (100,000 since 2026-12-08), rounds from 0.1 HYPE, 12 hours to check a list, 6 hours of sale, team wallets left out.
- **Bot:** `keeper/src/pour-bot.ts`, practice mode only, no key. It is meant to run on GitHub's free timer (`.github/workflows/pour-bot.yml`, on `main` now, and off until the contract's address is set). A whole round passed on a fork. Reviewed twice; findings fixed, the last fixes not re-reviewed. The free timer may run out of free minutes, and then its alarm stops too.
- **PourFiller:** `contracts/src/PourFiller.sol` makes shares and sells them to a round in one transaction, or does nothing. No owner. 12 unit tests and 1 fork test. The internal review found no way to lose more than gas. No outside audit. In `main`, not deployed.
- **Next for it:** an alarm outside GitHub, a check of the filler's code by the bot, a re-review of the bot, then the live mode (needs the founder's approval, a wallet the founder makes, and caps), outside audit, lawyer.

## Launcher facts (fork, block 18668106)
- Launches took 9.5M to 11.4M gas, pot included. Seeds of 4, 10 and 20 HYPE were tested through to payouts on both sides, the 10 HYPE one with all 8 assets. Payouts after larger launches are untested.
- Listed tokens: EQTSLA, EQSPCX, wNVDAx, wSPYx, wQQQx, KNTQ. Other stock tokens in Montra's baskets have no direct HYPE pool, so the pot cannot buy them. About 90 HYPE buys out the EQTSLA pool.
- The 2% limit makes feeds slow on small baskets: a 4 HYPE seed allowed about 0.04 HYPE at once.

## Git
Branch `phase-1` on `jordan-wq/krater` (private). Merged into `main` on 2026-12-06 through https://github.com/jordan-wq/krater/pull/1 (pot, bot removal, docs). `phase-1` was kept. Since then `phase-1` has the website preview (`6d0988e`), the launcher and pot change (`428058a`), the live-data website (`8561fda`) and the Vercel changes (`62438b7` and later). All were pushed on 2026-12-07. Merged into `main` on 2026-12-07 through https://github.com/jordan-wq/krater/pull/2 (`20efa9e`). `phase-1` was kept. Since then `phase-1` has `0051860` (basket prices, charts and activity, the KRATER season docs and fork tests) and the `KraterPour` contract with its list tool and practice bot, pushed. The new Home page is on `claude/home-live-0373c4`, made from `phase-1` at `5c74d27`; merged into `main` with these commits on 2026-12-07 through https://github.com/jordan-wq/krater/pull/3 (`0cecc2c`). `phase-1` was kept and does not have the new Home page.
`marketing/` is another session's work and was left uncommitted. Ask the founder before each commit and push.

## What else is in the repo
| Piece | State |
|---|---|
| `keeper/src` registry, reader, pricing, value, snapshot | Kept for the launch feed page. Fixes from its second review not re-reviewed |
| `contracts/test/fork/ForkBase.sol`, `ForkTrader.sol`, `MontraLaunch.sol` | Fork helpers for swaps and real Montra launches |
| `deployments/*.json` | Snapshot from 2026-12-06. Re-check before use |

## Market notes (2026-12-06)
- Montra announced a $10,000 competition for Composite builders. Rules and deadline were not published.
- Montra's site showed a pool for only 4 baskets: COMPUTE, ELON, MEGACAP, BEDROCK.

## Running things
- Foundry is in `~/.foundry/bin` (`/c/Users/mcnut/.foundry/bin` in Git Bash); add it to PATH.
- Fork: `anvil --fork-url https://rpc.elysium.kinetiq.xyz --fork-block-number 18668106 --chain-id 99901 --port 8546` (pin the block, see E3), then `cast rpc anvil_mine --rpc-url http://127.0.0.1:8546` once, or every call fails with "Excess blob gas not set".
- Testnet (checked 2026-12-09): chain 99801 is up at `https://testnet-rpc.elysium.kinetiq.xyz`, no faucet or addresses published. Multicall3, Permit2, CreateX and Safe 1.3.0 exist at the mainnet addresses; Uniswap v4, WHYPE, USDC and Montra do not exist there, so our contracts and the site cannot run on it. Details, fork command and Foundry alias `elysium_testnet`: `docs/ELYSIUM_BRIEF.md`, "Testnet". Useful for a practice Safe. Nothing is deployed there.
- Contracts: from `contracts/`, `ELYSIUM_FORK=true forge test --isolate`. `lib/forge-std` is git-ignored; see `contracts/README.md`.
- Keeper: from `keeper/`, `npx vitest run`.
- Website: from `web/`, `npm test`, `npm run typecheck`, `npm run build`, `npm start`. The website reuses `keeper/src`.

## Founder's standing points
- Explain things in plain words, about a 10th grade reading level.
- **No outside audit and no lawyer review will happen (founder, 2026-12-10; replaces the earlier plan).** So nothing is ever called safe or audited. The founder's wording: you can always lose money, and this is not financial advice.
- No mainnet transaction, deployment or launch without approval in chat for that specific action.
