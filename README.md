# Krater

Krater is a project on [Elysium](https://elysium.kinetiq.xyz/docs/connecting-to-elysium), built on [Montra](https://montramarkets.xyz/docs)'s
token launchpad and Composites (basket tokens). Krater is independent of Montra.

> **Status: in development.** Nothing is deployed, there is no KRATER token, the website is private, and there will be no
> outside audit. You can lose money. This is not financial advice.

## What is being launched first (v1)
The KRATER token and a "season" basket. After Montra's part, KRATER's trading fees are meant to go:

| Part | What it does |
|---|---|
| 80% | Buys shares of the season's basket, sent to wallets holding at least 100,000 KRATER on average |
| 10% | Buys KRATER and burns it |
| 9% | Team |
| 1% | Gas for sending shares |

Design and limits: [ADR 0008](docs/adr/0008-split-and-fast-buying.md). Open launches, where anyone launches a token with its
own basket, come later.

## What can go wrong
- KRATER and basket shares can fall, even to nothing. Little trading means few or no shares.
- The contracts cannot be changed once deployed, so a bug can lose money for good.
- The team picks each basket and its first price, and a bot writes the list of holders. A wrong or dishonest choice can
  cost holders their share.
- It depends on Montra, Uniswap v4, wrapped HYPE, the basket's tokens and the Elysium chain.

## Where it is heading
Montra makes basket tokens (Composites). Krater aims to be the layer that makes them easy to hold, buy, value and exit,
and later to borrow against. Today only a private basket explorer and unreleased contracts exist.

## Where things stand
- [docs/NOW.md](docs/NOW.md): what is left before launch, open decisions and the backlog.
- [docs/KRATER.md](docs/KRATER.md): mission, vision and design.
- [docs/REFERENCE.md](docs/REFERENCE.md): platform facts, known limits and risks.
- [docs/IDEAS.md](docs/IDEAS.md): ideas that are not approved or built.

## What is in this repo
| Path | What it is |
|---|---|
| [`contracts/`](contracts/README.md) | Solidity contracts and tests (Foundry) |
| [`keeper/`](keeper/README.md) | Pricing, basket checks, the holder list tool and a practice-mode bot (TypeScript, viem) |
| [`web/`](web/README.md) | The website (Next.js) |
| `deployments/` | Snapshots of Montra's baskets and pools. Not Krater deployments |
| `docs/` | The three docs above, decisions (`docs/adr/`), research and old notes (`docs/archive/`) |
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
```
cd web
npm ci
npm test
```
Tests that need a local copy of Elysium mainnet are skipped by default and pass at block 18668106. [contracts/README.md](contracts/README.md) and
[keeper/README.md](keeper/README.md) explain how to run them.

## Working on Krater
Read [CLAUDE.md](CLAUDE.md) and [docs/NOW.md](docs/NOW.md) first. Nothing goes to mainnet without the founder's
approval for that specific action. Never commit private keys or seed phrases.

All rights reserved, see [LICENSE](LICENSE). Third-party material is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
