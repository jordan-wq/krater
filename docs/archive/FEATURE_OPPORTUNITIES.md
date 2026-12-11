# Elysium and Montra features that could strengthen Krater

Researched 2026-12-09 from our briefs (`MONTRA_BRIEF.md`, `ELYSIUM_BRIEF.md`) and a web search. **Nothing here is built or decided.** [U] = unverified: only a third-party page or no primary source. Re-check against Kinetiq's and Montra's own docs before relying on any of it. Test used: does it fix a real liquidity, pricing, accounting or reliability gap?

## Worth doing (ranked)
| # | Feature | Gap it fixes | Status and catch |
|---|---|---|---|
| 1 | **Safe multisig** (Safe 1.3.0 is deployed on Elysium) | KRATER's admin roles and the 9% team wallet should not sit behind one key | Addresses from Kinetiq's page, confirmed on chain 2026-12-09 (`ELYSIUM_BRIEF.md`). **Creating the Safe is a mainnet transaction: the founder does it, with 2 or 3 signers, using SafeL2.** Low risk. Do before any mainnet step |
| 2 | **HyperCore price reads** (Elysium's read precompile) | The stock-token baskets are priced from one pool each | **Not live** as of 2026-12-09: no address or ABI, calls return empty [U on date, Kinetiq says "about four weeks after mainnet"]. Build the price source behind an interface, with a maximum age, and switch it on only when published |
| 3 | **Alchemy Elysium credits** (up to $10,000, 90 days) | Free-plan RPC limits slow the site and cap keeper reads | Apply: the founder submits it. Draft text in `ALCHEMY_APPLICATION.md`. Approval is not guaranteed |
| 4 | **Indexer** (Goldsky, Envio and others) for launch history and the background reader | Pages still wait on the chain; launch history needs a database | Listed in our Elysium brief. Chain logs stay the source of truth |
| 5 | **Montra builder code (ERC-8021)** | Revenue for the team once open launches run through our launcher | 25% of Montra's 0.4% protocol fee, 90 days per token, capped at 6% of weekly protocol fees. **Our own launches earn nothing.** Conflicts with "no fees for Krater in the first version" and the no-revenue-promise rule: founder's call, lawyer's note |

## Smaller or later
- **Montra API live stream (`/api/stream`)** for the activity list without polling the chain. Third party, rate limited, display only [U].
- **`pushRewards` bounty (0.25%)**: small, and Montra's own keeper competes on it. Not a reason to build.
- **Gas sponsorship and smart wallets** (Alchemy gas manager, Pimlico, EIP-7702) for holders who claim anything. Holders only hold, so only worth it if claims return.
- **Elysium's 25% of sequencer revenue for builders**: measurement and claiming are not published. Ask in the builders channel. Do not count on it.
- **Keeper lane and Timeboost**: not confirmed; one review says there are "no privileged lanes". Our 25-minute buys keep their own slippage caps whatever happens.

## Not recommended
- **Staking or mYIELD inside our app.** Montra already runs it (secondhand: stake MONTRA for 3 to 30 days, receive a basket token [U]). Rebuilding it splits liquidity and adds custody and legal questions. A read-only display of its backing is the safe version, after Montra's terms.
- **Saffron fixed yield.** Promotional source only, no link to Krater's goal.

## Questions for Montra and Kinetiq
1. What exactly is mYIELD, who controls its vault lanes and drip, and are there published terms?
2. Does the builder programme count launches made through a contract that is the creator (our launcher)?
3. When do HyperCore reads go live, and at what address and ABI?
4. How is the 25% builder share of sequencer revenue measured and claimed?
