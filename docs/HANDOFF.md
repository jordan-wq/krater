# Where Krater stands

**Last updated: 2026-12-06.** Start here. Update this file after every major change (rule in `CLAUDE.md`).
If it disagrees with the code or `git log`, trust those and fix this file.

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
| E3 Launcher | Not started. Do not start before the founder says so |
| E4 Web page | Not started. Same |
| E5 Launch form and recorder | Not started |
| E6 Lawyer, outside auditor, mainnet | Not started |

Gates: `docs/EXECUTION_PLAN.md`. Nothing is deployed or audited.

## E2: done and left
- Done: `contracts/src/KraterPot.sol`. Last run: 66 unit and invariant tests and 24 fork tests passed, 0 failed.
- Second review: no new critical or high problem, three fixes only partial. Details, known limits and launcher rules are in ADR 0006.
- Guard-removal check on the final code: 81 protections or steps removed or altered one at a time. Tests missed 3. One has a test now. The other two are a hook check that the pool checks also cover, and a failed-tip check that plain wallets should never trigger.
- Left: nothing inside E2. The launcher (E3) waits on the founder decisions below.

## Founder decisions
- Launches are for individuals as well as communities. Write and design for both.
- Fee split: **60% token holders, 20% feed, 20% deepen.**
- The arbitrage bot and its contract were removed. They are in git at `563b19f`. Do not rebuild them.
- Perps and the "Pi" name were dropped. Tokenized stock baskets moved to a separate chat.
- Use Montra's site for composite pool ids, not our own derived list. Contract addresses still come only from the sources in `CLAUDE.md`.

## Waiting on the founder
- Who gets the first basket shares? (needed before the launcher)
- Does the creator or Krater get any of the fees? Today neither does. See `docs/OPEN_QUESTIONS.md`, Montra 1, for the 20% rule.

## Git
Branch `phase-1` on `jordan-wq/krater` (private). The pot, the bot removal and these docs were pushed on 2026-12-06 as `ef422df`.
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
- Fork: `anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901 --port 8546`, then `cast rpc anvil_mine --rpc-url http://127.0.0.1:8546` once, or every call fails with "Excess blob gas not set".
- Testnet: Elysium testnet is chain 99801, `https://testnet-rpc.elysium.kinetiq.xyz` (answered on 2026-12-06). Montra's registry address from mainnet has no code there, and we found no Montra testnet deployment, so the full launch flow needs the mainnet fork.
- Contracts: from `contracts/`, `ELYSIUM_FORK=true forge test --isolate`. `lib/forge-std` is git-ignored; see `contracts/README.md`.
- Keeper: from `keeper/`, `npx vitest run`.

## Founder's standing points
- Explain things in plain words, about a 10th grade reading level.
- The founder has a lawyer and an auditor who will review later. Nothing is called safe or audited until they have.
- No mainnet transaction, deployment or launch without approval in chat for that specific action.
