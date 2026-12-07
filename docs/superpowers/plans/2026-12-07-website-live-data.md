# Website live data: plan

**Goal:** the website shows real chain data for four Montra baskets, and has the endpoints Krater launches will need.
**Executed by:** one session, in this order, in the shared folder. No commits without the founder's OK.
**Design inputs:** `docs/adr/0006-krater-eruption-direction.md`, `docs/superpowers/specs/2026-12-06-krater-launcher-design.md`.

## Rules
- Read-only. The browser talks only to our own `/api/*`. The RPC address stays on the server.
- A number that could not be read is `null` with a reason. It is never 0, a guess or a sample number.
- Sample and live numbers never share a total, a table or a style without a label.
- Names from the chain are cleaned on the server and go through `esc()` on the page.

## Endpoints
Every answer has the same outside:
`{ state, network, read: { block, time } | null, error: string | null, data }`

| `state` | Means | HTTP |
|---|---|---|
| `ok` | Read recently | 200 |
| `stale` | The last read failed or is old; `data` is the last good one, with its own block and time | 200 |
| `not-deployed` | No launcher address is set | 200 |
| `unavailable` | Nothing could be read | 503 |

`network` is `elysium` or `local-fork`. A fork is never shown as the real chain.

| Endpoint | `data` |
|---|---|
| `GET /api/baskets` | ELON, MEGACAP, COMPUTE, BEDROCK |
| `GET /api/baskets/[id]` | One of them |
| `GET /api/launches?offset&limit` | Launches by the configured launcher, newest first, at most 24 at once |
| `GET /api/launches/[basket]` | One launch. 400 for a bad address, 404 if our launcher did not make it |
| `GET /api/recorders` | For each listed token, which of the last 6 full ten-minute periods have a reading |

## Where each number comes from
| Number | Source |
|---|---|
| What a share holds | `previewRedeem`, checked against balances (`keeper/src/value.ts`) |
| Value | What selling those tokens would bring now, after fees, from executable quotes. `null` if any token has no price |
| Pool price | StateView `getSlot0`, pool ids from Montra's site list; for launches, the fixed pool the launcher opens |
| Gap | (pool price - value) / value |
| Pool depth | HYPE that moves the pool price up 2%, checked with a real quote |
| Pot fill, size, reserves | `filling()`, `threshold()`, `sides()`, `available()` |
| State | `erupting` or `waiting` if money is set aside (by whether readings suffice), else `full`, else `filling` |
| Seed, sender, locked amounts at launch | `Launched` event |
| Locked pool value now | Liquidity held by the launcher and the pot, at the current price |
| Creator's shares | `balanceOf` of the sending wallet only. Other wallets they own cannot be seen |
| Reading periods | Storage slots. The contracts have no view for them |

**Not available yet, so not shown:** 24h volume, price history, basket age, number of holders, and who the recorders are
(`record()` leaves no event).

## Reuse of `keeper/src`
Import `reader`, `registry`, `pricing/onchain`, `value`, `snapshot`, `sitepools` directly. Not `runtime.ts`: its 50-block limit is about
6 seconds at today's block speed, too short for a web read, so the website builds the same parts with a longer limit.
`eth_getLogs` is not on the keeper's allowlist. The website gets its own client that can call only that.

## Caching and RPC budget
One shared read per item: baskets 60 s, launches 30 s, recorders 60 s. Many visitors cause one read. After a failure the next try waits
15 s. Hard limit of 20,000 requests an hour, then the last good answer shows as `stale`. Unknown addresses cause no RPC calls.

## History
Scan the launcher's and its pots' events from the launcher's deployment block. Everything older than 8,000 blocks (about 15 minutes, the
longest finality delay in the Elysium brief) is saved to a file; the newest part is read again each time. Ranges halve when the RPC refuses.
**For the founder before hosting:** a file only works on a normal server. Serverless hosting needs a small database or an indexer.

## Order
1. Server core: settings, cache, chain access, text cleaning. Tests: single read for many callers, stale after failure, hostile names.
2. Baskets and their endpoints. Check against an independent `cast` read at the same block.
3. Event index. Tests: range halving, restart from file, tail re-read, foreign address ignored.
4. Launch and recorder endpoints. Tests: not deployed, RPC failure, hostile names, unknown address, unpriceable token.
5. Run against a launch made on a local anvil fork, with a filled and partly paid-out pot.
6. Pages: featured baskets, basket page, launches, launch page, network status, banner and sample labels; loading, stale and failed states.
7. Build, type check, desktop and phone, `web/README.md`, the website lines of `docs/HANDOFF.md`.

## Most likely to go wrong
- One basket token has no price: show its amount, "no price", and no total. COMPUTE is expected to be in this state.
- The RPC fails halfway: keep the last good answer with its old time, never a mix.
- The page is pointed at a fork or the wrong launcher: label the first, refuse the second.
- A token named `<img onerror=...>` or with invisible direction-changing characters.
- The first read after a start takes tens of seconds: show loading, not an error.

## Changes made while building
- Build uses webpack with Next's file tracing off (`web/next.config.ts`).
- Several launchers (`KRATER_LAUNCHERS`), a backup RPC, and read limits and cache times as settings.
- Common site wording and settings moved to `web/src/site.js`.
- Current behaviour and hosting limits: `web/README.md`.
