# Krater contracts

- `KraterPot`: the fee pot, one per launched token. Design and limits: `../docs/adr/0006-krater-eruption-direction.md`.
- `KraterLauncher`: makes the token, basket, locked pool and pot in one transaction. Design, review and limits:
  `../docs/superpowers/specs/2026-12-06-krater-launcher-design.md`.
- `KraterPour`: buys basket shares with part of KRATER's fees and sends them to the people who held KRATER. Design, limits and
  what must be trusted: `../docs/adr/0007-krater-pour.md`.
- `PourFiller`: makes basket shares and sells them to a `KraterPour` round in one transaction, or does nothing. No owner, holds nothing.

Unaudited, not deployed, no deploy script.

## KraterPot in short
| Call | Who | What |
|---|---|---|
| `wire` | the deployer, once | sets the launch, the basket and one HYPE pool per asset |
| `collect` | anyone | brings waiting creator fees in |
| `ignite` | anyone, when full, at most once per 24 hours | sets everything in the pot aside for paying out |
| `record` | any plain wallet | stores price and share-count readings for the current 10 minutes |
| `erupt(side, shares, skip)` | any plain wallet | pays out part of a slice for a small tip. `skip` is 0, or a mask of tokens a feed could not buy for 14 days |
| `redirect` | anyone | moves a deepen reserve stuck for 30 days to the feed side |

A plain wallet is not a contract and has no EIP-7702 code.

`erupt` needs readings in at least 4 of the last 6 full 10-minute buckets, so something must call `record` regularly.
To size a call, simulate `erupt` with `eth_call` and lower `shares` until it stops reverting.

## KraterLauncher in short
| Call | Who | What |
|---|---|---|
| `record` | any plain wallet | stores the listed tokens' prices for the current 10 minutes |
| `launch(request, potCode)` | any plain wallet | does everything or nothing. `potCode` is `KraterPot`'s creation code |
| `sendFees(basket)` | anyone | sends the locked liquidity's trading fees to that launch's pot |

Baskets with listed tokens need readings in at least 4 of the last 6 full 10-minute periods. Set `minOut` values from an `eth_call`
of the launch. The launcher has only fork tests: without `ELYSIUM_FORK=true` they are skipped.

## KraterPour in short
| Call | Who | What |
|---|---|---|
| `wire` | the admin, once | connects it to KRATER, right after the launch |
| `lowerMinHolding` | the admin | lets smaller holders in from the next list on. It can never go up again |
| `proposeOperator`, `useNextOperator` | the admin, then anyone after 3 days | the next operator. Zero removes it at once |
| `proposeBasket`, `useNextBasket` | the admin, then anyone after 7 days | the next season's basket and its first price |
| `collect` | anyone | brings waiting fees in |
| `open` | the operator, a plain wallet | posts a holder list, collects, and sets all waiting HYPE aside for it. Needs `minBudget` |
| `cancel` | the admin, before the sale | drops a wrong list |
| `sell(id, shares)` | anyone, during the sale | sells basket shares to the round at `priceOf(id)` |
| `settle`, `send`, `giveIdle` | anyone (`giveIdle`: plain wallets only) | ends a sale, sends holders their shares, gives HYPE to holders after 14 idle days |

The list comes from `../keeper/src/holders-cli.ts`.

## Build and test
```
git clone --depth 1 --branch v1.9.7 https://github.com/foundry-rs/forge-std lib/forge-std
forge build
forge test                                   # unit, fuzz, invariant; fork tests report as skipped
ELYSIUM_FORK=true forge test --isolate       # also fork tests, against anvil at http://127.0.0.1:8546
```
`ELYSIUM_FORK_URL` overrides the fork URL. Start a fork with
`anvil --fork-url https://rpc.elysium.kinetiq.xyz --fork-block-number 18668106 --chain-id 99901 --port 8546`. Pin the block: the launcher fork tests depend on the EQTSLA pool's depth at that block, and at the live chain (20598602 on 2026-12-08) the pool is too thin for them.
