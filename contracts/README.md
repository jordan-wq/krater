# Krater contracts

- `KraterPot`: the fee pot, one per launched token. Design and limits: `../docs/adr/0006-krater-eruption-direction.md`.
- `KraterLauncher`: makes the token, basket, locked pool and pot in one transaction. Design, review and limits:
  `../docs/superpowers/specs/2026-12-06-krater-launcher-design.md`.
- `KraterPour`: buys basket shares with 80% of KRATER's fees, every 25 minutes, and sends them to the people who held KRATER, about
  once a day. Design and limits: `../docs/adr/0008-split-and-fast-buying.md`. What must be trusted: `../docs/adr/0007-krater-pour.md`.
- `KraterBurn`: buys KRATER with 10% of the fees, in small amounts, and burns it. No owner.
- `KraterGas`: pays back the gas for sending shares, from 1% of the fees. No owner.
- `FeeSlot`: the part those three share, which brings their fees in.
- `PourFiller`: makes basket shares and sells them to a running `KraterPour` sale in one transaction, or does nothing. No owner, holds nothing.

Unaudited, not deployed. Deploy steps: `script/Krater.s.sol` (four steps, each refuses to send without `--broadcast` and `KRATER_CONFIRM=yes`; read-only checks between them). Practice-run on a fork 2026-12-11; fork tests in `test/fork/KraterDeploy.fork.t.sol`. Reviewed once inside the project; its fixes are not re-reviewed. The sending wallet must be a plain wallet and becomes KRATER's creator; `KRATER_SALT` has no default.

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
| `wire` | the admin, once | connects it to KRATER, right after the launch. Accepts only the 80/10/9/1 split and its own `KraterBurn` and `KraterGas` |
| `lowerMinHolding` | the admin | lets smaller holders in from the next list on. It can never go up again |
| `proposeOperator`, `useNextOperator` | the admin, then anyone after 3 days | the next operator. Zero removes it at once |
| `proposeBasket`, `useNextBasket` | the admin, then anyone after 7 days | the next season's basket and its first price |
| `collect` | anyone | brings waiting fees in |
| `startSale` | any plain wallet, every 25 minutes | collects, and offers all waiting HYPE for basket shares. Needs `minBudget` |
| `sell(id, shares)` | anyone, during the sale | sells basket shares to it at `priceOf(id)` |
| `open` | the operator, a plain wallet | posts a holder list for all shares bought since the last one |
| `cancel` | the admin, within the 12 hours | drops a wrong list; its shares and time go to the next one |
| `send` | anyone, after the 12 hours | sends holders their shares. Through `KraterGas.send` the gas is paid back |
| `giveIdle` | any plain wallet | gives waiting HYPE to holders after 14 days without working sales |

`KraterBurn.buyAndBurn()`: any plain wallet, every 25 minutes. `collect()` on either helper: anyone.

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
