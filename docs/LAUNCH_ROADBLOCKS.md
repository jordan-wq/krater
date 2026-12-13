# What stops KRATER from launching

The one list of everything between today and launch: decisions, money, work and the final checklist. Tick a box only when it is really done. Every mainnet step needs the founder's approval in chat for that step.

Written 2026-12-11. **F** = founder, **C** = Claude. Prices assume about $60 per HYPE (December 2026).

## The short answer
**Not ready.** The contracts and a deploy script exist and pass tests on a local copy of the chain. What is missing:
1. **Your decisions** (section 1), mostly wallets and the first basket.
2. **The bot cannot send transactions yet** and has no always-on server. This is the biggest job.
3. **About $500 of HYPE**, plus about $30 a month.
4. **The website:** Home is ready to go public; the other pages show "In development" until each is fixed.

## 1. Decisions only the founder can make
| # | Decision | Why it blocks | State |
|---|---|---|---|
| 1 | Trading fee | Set once at launch | **3%** (2026-12-11) |
| 2 | Anti-snipe window: 0, 5, 10, 30, 60, 300, 900 or 1800 seconds | Picks the window id (0 to 7) in Montra's terms book; see `REFERENCE.md` | Open |
| 3 | Team first buy: how much HYPE | Sets the team's holding; must be declared | Buy at launch, amount open |
| 4 | Presale person: amount and how tokens reach them | An insider holding; must be declared | Open |
| 5 | First season basket, and its limits (price gap, least pool depth) | Contracts need a basket and first price | Open |
| 6 | Wallets: Safe signers, bot wallet, team wallet | The deploy script needs all three | Open |
| 7 | Where the bot runs | It must buy every 25 minutes; GitHub's hourly timer cannot | Open |
| 8 | Bot money and caps | Today 5 HYPE a buy, 10 a day: only enough for about 730 HYPE of daily trading | Open |
| 9 | Cash out and convert buttons in v1? | "Yes" means building a wallet into the site first | Open |
| 10 | Site wording | Home fixed; other pages hidden | **Done for Home** (2026-12-11) |
| 11 | Vercel paid plan, explorer address, GitHub and X links | Needed before the site is public | Open |
| 12 | Montra's answers | Said to be done, written nowhere | Paste them in or send the questions |

## 2. Money
| Item | About | Notes |
|---|---|---|
| Deploying the four contracts and the launch | **under $1** | Measured on the practice run: about 0.009 HYPE of gas |
| Creating the Safe | under $1 | |
| Bot's working HYPE | **$300** (5 HYPE) | Comes back after each sale; at risk from bugs or a stolen key |
| Gas reserve | **$120** (2 HYPE) | Starting sales, lists and burns are not paid back |
| Team first buy | **you choose** | At the market price, at launch |
| Hardware wallet for Safe signers | $80 to $150 each, optional | Recommended |
| Always-on server for the bot | **$5 to $10 a month** | |
| Vercel Pro for a public site | **about $20 a month** | Hobby is for non-commercial use |
| Montra launch fee | $0 | Read from the chain, 2026-12-11 |
| **Total to start** | **about $500 + first buy**, then about $30 a month | |

Ways to cover it: your own money, or a personal loan repaid in money (draft post in this chat). Any presale must be declared in the paper (decision 4). Not financial or legal advice.

## 3. Work to do (Claude unless marked F)
### Blocking
- [ ] **Deploy script:** written and committed (`contracts/script/`). Reviewed once by `security-auditor` (internal, not an outside audit): three medium and five low findings. Fixed: it now checks the token's creator, name, fee and predicted address (stops a look-alike token), checks the admin is a real Safe with no module or guard, refuses a second launch, and runs every check before the last step. 10 fork tests and a full practice run with a real Safe passed 2026-12-11. **Broken since 2026-12-12:** Montra switched off launching by config id, so the script's `launch(configId)` now reverts. It must move to `launchWith` (3% is tier id 2) and its fork tests must move to a block after the change. **Left:** the fixes have not been re-reviewed; find Montra's launch setting with a 3% fee and your anti-snipe window and test it; the first buy's least amount out is only checked to be above zero (low risk: the pool is made in the same transaction).
- [ ] **F:** the wallet that sends the launch becomes KRATER's creator and gets the first buy, so it must be the team wallet. It must be a plain wallet, and it must not have been used with smart-wallet code (EIP-7702).
- [ ] **3% fee checks:** ADR 0008 and `KraterBurn`'s notes assume 2%. A higher fee should only make the burn's limit safer; confirm on a fork and update the notes.
- [ ] **Second look** at the last fixes to `KraterPour` and the bot.
- [ ] **Bot live mode:** a key held only by the server (never in the repo), a server that always runs, caps, an alarm outside GitHub, a check of the filler's and zap's code before each send. Then a full practice run on a fork.
- [ ] **First basket:** run `npm run preflight` on your pick, rehearse it on a fork, add it to the site's list.
- [ ] **F:** create the Safe (2 of 3 before it controls anything; the deploy script refuses fewer), the bot wallet and the team wallet. Give Claude the **public addresses only**.
- [ ] **Website truth pass:** Home done 2026-12-11. The other pages are left out of the public site (`homeOnly` in `web/src/site.js`). Before turning one back on, read and fix it: `web/src/ui/pages/docs.js` (also "ownerless" in Terms), "no owner" in `web/src/ui/pages/krater.js`, Terms and Privacy.
- [ ] **Paper** (`marketing/KRATER_PLAIN_PAPER.md`): fill in the first buy, presale holding and wallet addresses.

### Before the site is public
- [ ] Nonce-based script rule before any wallet (`web/next.config.ts` allows inline scripts).
- [ ] Every page read once more; footer links filled or removed; old deployments stay behind the login.
- [ ] The site's rules match the contracts (100,000 minimum, 12 hours, 7 public days, new basket about every two weeks, 3 public days for a new bot, team wallets left out).
- [ ] Merge `phase-1` into `main`: this replaces the live site, so only when the rest is done.
- `showWallet` and `openLaunches` stay off.

## 4. Launch day, in order (each step approved in chat)
Full commands: `contracts/script/Krater.s.sol`.
1. [ ] `DeployKrater`: creates the four contracts. Record the addresses in `deployments/`.
2. [ ] `LaunchKrater`: launches KRATER on Montra with the 80/10/9/1 split and the team's first buy. **Only once.**
3. [ ] `SafeCallsKrater`: prints two transactions; the Safe sends them (connect, then name the first basket).
4. [ ] `CheckKrater`: confirms every connection.
5. [ ] Put KRATER's address in `web/src/site.js` and the bot's settings.
6. [ ] Start the bot live with its caps; watch the first sales and the first list.
7. [ ] Open the site.

## 5. After launch
- [ ] Alarms on, a named person who gets them, a written way to stop the bot.
- [ ] Publish all team and insider wallet addresses.
- [ ] Update `NOW.md`, ADRs and the site to what is true.

## Not blockers (founder's choices)
No outside audit and no lawyer review will happen, and we do not bring them up. Nothing may be called safe or audited. You can lose money; this is not financial advice.
