# Krater

Krater is a launch kit for individuals and communities on [Elysium](https://elysium.kinetiq.xyz/docs/connecting-to-elysium), built on
[Montra](https://montramarkets.xyz/docs). Anyone will be able to launch a token together with a basket that holds it, and
part of the token's trading fees will go back into that basket.

> **Status: in development.** Nothing is deployed, there is no Krater token, and no outside auditor has reviewed the code.
> Do not use it with real money.

## How it is meant to work
1. **Launch.** A person or a community launches a Montra token and a basket (a Montra Composite) that holds it.
2. **Fill.** Montra keeps its part of the trading fees. The rest is split: 60% to token holders, 40% to a pot called the krater.
3. **Erupt.** When the pot is full, it pays out slowly, over about a day or longer:
   - half buys the basket's tokens and adds them to the basket;
   - half becomes liquidity in the basket's own trading pool, and the pot has no way to remove it.

The pot contract has no owner and no withdraw function. Anyone with a plain wallet can trigger a payout for a small tip.

## What can go wrong
- A pot may never fill. Nothing here promises a price, a return or earnings.
- Payouts into the basket go to whoever holds shares at the time. Someone can buy a large part of the basket about 30 minutes
  before a payout and take most of it.
- Payouts can be delayed, for example by someone who owns a little over 9% of the basket.
- The pot needs independent, honest price recorders.
- If a basket token is frozen or its pool dies, payouts are held up for weeks. If nothing in the basket can be bought, the money is stuck for good. No one can rescue it.
- It depends on Montra, Uniswap v4, wrapped HYPE and the Elysium chain.

The full list, with test results and review findings, is in [ADR 0006](docs/adr/0006-krater-eruption-direction.md).

## Progress
| Stage | State |
|---|---|
| 1. Prove the idea on a copy of Elysium mainnet | Done |
| 2. Pot contract | Built, tested and reviewed internally |
| 3. Launcher: token, basket and pot in one transaction | Built and tested on a fork, reviewed inside the project, not audited |
| 4. Web page showing launches and pots | Started, not online yet. Review findings still open |
| 5. Launch form and price recorders | Not started |
| 6. Legal review, outside audit, mainnet | Not started |

Current details: [docs/HANDOFF.md](docs/HANDOFF.md).

## What is in this repo
| Path | What it is |
|---|---|
| [`contracts/`](contracts/README.md) | `KraterPot` and its tests (Solidity, Foundry) |
| [`keeper/`](keeper/README.md) | Read-only basket pricing tools (TypeScript, viem). They send no transactions |
| `deployments/` | Snapshot of Montra baskets and pools from 2026-12-06. Not Krater deployments |
| `docs/` | [Mission](docs/MISSION.md), [product](docs/PRODUCT.md), [plan](docs/EXECUTION_PLAN.md), [threat model](docs/THREAT_MODEL.md), decisions (`docs/adr/`) and research |
| `.claude/`, `CLAUDE.md` | Instructions, agents and skills for Claude Code |

## Run the tests
You need Node 22 or newer and [Foundry](https://getfoundry.sh). No wallet or private key is needed.

```
cd contracts
git clone --depth 1 --branch v1.9.7 https://github.com/foundry-rs/forge-std lib/forge-std
forge test
```
```
cd keeper
npm ci
npx vitest run
```
Tests that need a local copy of Elysium mainnet are skipped by default. [contracts/README.md](contracts/README.md) and
[keeper/README.md](keeper/README.md) explain how to run them.

## Working on Krater
Read [CLAUDE.md](CLAUDE.md) and [docs/HANDOFF.md](docs/HANDOFF.md) first. Nothing goes to mainnet without the founder's approval for
that specific action. Never commit private keys or seed phrases.

All rights reserved, see [LICENSE](LICENSE). Third-party material is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
