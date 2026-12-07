# Krater website

The founder's design in Next.js, with real figures read from Elysium on top. **Read-only: there is no wallet, no signing and no transaction code.** Parts marked **Sample** are made up. It had one review round inside the project, and not every finding is fixed yet (`docs/HANDOFF.md`, "Website review"). Not audited.

## Run it

- `npm install`, then `npm run dev`: http://localhost:3100
- `npm run build`, then `npm start`: what visitors would see. The design system page and the "Preview ... state" switchers exist only in `npm run dev`.
- `npm test` and `npm run typecheck`.
- The server needs the `keeper/` and `deployments/` folders beside `web/`, and `npm install` run in `keeper/` too.

## How launches reach the page

Set `KRATER_LAUNCHERS` once and restart. After that nothing needs doing: the server finds new launches and pot events on chain, and open pages ask again every 45 seconds, so a new launch or a pot event shows within about a minute and a half. Prices and values of a launch are read again every 4 minutes on the default settings. The made-up kraters on Home and Explore hide as soon as one real launch exists (`src/site.js`). Not wired yet: launching from the site (no wallet), "closest to erupting" with real launches, search and filters over real launches, and the portfolio.

Block numbers and read times are left off the Home page; basket and launch pages show them, and an old reading says so everywhere.

## Change things

| To change | Edit |
|---|---|
| Name in the top bar, top banner, menu, bottom links, GitHub and X addresses, refresh speed, launches per page | `src/site.js` |
| Which Montra baskets are shown, and their order | `src/featured.json` (`id` is the basket symbol in small letters, `index` its number in Montra's factory; a new one must be in `deployments/composites.elysium-99901.snapshot.json`) |
| Colours and fonts | `tailwind.config.ts` and the top of `app/globals.css` |
| Home page | `src/ui/pages/home.js` |
| Explore page | `src/ui/pages/explore.js`; its list of made-up kraters is `src/ui/shared/kraters-table.js` (also shown on Home) |
| Launch form | `src/ui/pages/launch-form.js` |
| Portfolio, How it works, Risks | `src/ui/pages/portfolio.js`, `how-it-works.js`, `risks.js` |
| Docs, FAQ, Terms, Privacy | `src/ui/pages/docs.js` |
| A made-up krater's page | `src/ui/pages/krater.js` |
| One basket, one real launch, Network status | `src/ui/pages/basket.js`, `launch-detail.js`, `status.js` for the page around the figures; the figures are `src/live/views.js` |
| "Nothing here" page | `src/ui/pages/not-found.js` |
| The top bar and bottom bars | `src/ui/Shell.tsx` (words and links are in `src/site.js`) |
| The cup drawing, krater cards, pop-up boxes | `src/ui/shared/vessel.js`, `cards.js`, `popups.js` |
| The invented launches | `src/ui/sample-data.js` |
| Chain connection, launcher addresses, cache times | server settings, below |

Run `npm run build` again after changing a file.

## Where things live

| Folder | What is in it |
|---|---|
| `app/` | Next.js: which addresses exist, the page frame, styles, and the `/api` endpoints |
| `src/ui/` | The website in the browser. `pages/` has one file per page, `shared/` the pieces several pages use, `engine.js` starts the site and picks the page |
| `src/live/` | Draws the real figures from `/api` into the pages |
| `src/server/` | Reads the chain. Never sent to the browser |
| `public/`, `scripts/`, `test/` | Images, build helper, tests |

Pages are HTML written as text. Anything a person can type must go through `esc()`, and anything made up must be marked Sample. A button is wired by the `bind...` function in the same file as the page that draws it; a new one needs a line in `engine.js`.

## Server settings

Set these in `web/.env.local` (git-ignored) or in the host's settings, then restart. All are optional. Never start a name with `NEXT_PUBLIC_`: that would send it to visitors' browsers.

| Setting | Default | What it does |
|---|---|---|
| `KRATER_RPC_URL` | the public Elysium node | The node the server reads from. A paid node is faster. A local address is shown as "Local test chain" |
| `KRATER_NETWORK` | worked out from the address | `elysium` or `local-fork`. Set it when you run your own real node on this computer, or a test copy somewhere else |
| `KRATER_RPC_FALLBACK_URL` | none | A second node, used when the first does not answer. Nothing it says about launches is saved |
| `KRATER_RPC_PARALLEL` | 3 (8 on a local fork) | Calls at once. Raise it only for a node that allows it |
| `KRATER_RPC_REQUESTS_PER_HOUR` | 20000 | A ceiling on reads, split between baskets (40%), newest launches (35%), older launches and price readings (15%) and the list of launches (10%), and handed out per 15 minutes |
| `KRATER_CACHE_BASKETS_SECONDS` | 120 | How long the basket figures are reused |
| `KRATER_CACHE_INDEX_SECONDS` | 30 | How long the list of launches and pot events is reused. Cheap to read |
| `KRATER_CACHE_LAUNCHES_SECONDS` | 240 | How long the figures of one launch are reused. Also read again as soon as its pot has a new event |
| `KRATER_CACHE_RECORDERS_SECONDS` | 300 | How long the price reading status is reused |
| `KRATER_LAUNCHERS` | empty | `address@deploymentBlock`, comma separated, oldest first, the current one last |
| `KRATER_DATA_DIR` | `.data` | Where launch history is saved |

**When a launcher is deployed**, add it to `KRATER_LAUNCHERS`. When a newer one is deployed later (for example with more stock tokens), add it at the end and **keep the old ones**, or their launches disappear from the site. Take the address from our own deployment record.

## Endpoints

All answer `{ state, network, read: { block, time }, error, data }`. `state` is `ok`, `stale` (an older answer, with its own block), `not-deployed` or `unavailable` (HTTP 503).

| Address | Gives |
|---|---|
| `/api/baskets`, `/api/baskets/[id]` | What one share holds, its value, pool price, gap, pool depth, warnings |
| `/api/launches?offset=&limit=` | Launches made by the configured launchers. Each has its own block and time, and one that cannot be read is an empty entry with a reason |
| `/api/launches/[basket]` | One launch: pot, state, reserves, eruption history, creator's holding, warnings |
| `/api/recorders` | Whether price readings are fresh enough |

Code: `src/server/` (reads the chain, never imported by the browser), `app/api/` (the addresses above), `src/live/` (draws the answers). The reading code of `keeper/src` is reused, so a change there can change the website.

## Testing against launches

`test/fork/launch-on-fork.mjs` creates launches on a local anvil copy of Elysium and prints the settings to use. Then `npx vitest run test/fork`. `BASKETS_LIVE=true npx vitest run test/baskets.live` reads the real baskets.

## Before putting it online

- **Vercel:** the basket figures work on a private preview (2026-12-07). They need no disk: the last reading is kept in Vercel's shared cache (`src/server/cache.ts`), so a new copy of the server does not start from nothing. A new version of the site shows the reading of the one before, marked old, until its own is done (about a minute). Only a site with no reading from the last 7 days makes its first visitor wait. When the shape of `Basket` changes, raise `SHARED_SHAPE` there.
- **Launch history still needs a disk** (`KRATER_DATA_DIR`), which Vercel does not have. Before setting `KRATER_LAUNCHERS` there, add a small database or an indexer. A normal server with a disk (`npm start`) works as it is.
- The read ceiling counts per copy of the server. Vercel can run several, so the real total can be higher.
- The build uses webpack, not Turbopack. Next's file tracer, which tells Vercel what each endpoint needs, crashes on big-number code, so the build writes `10n` as `BigInt("10")` in server code (`scripts/bigint-literals.mjs`).
- On the public node a first basket read takes about a minute. One launch costs about 66 reads and the four baskets about 190 (measured on a local fork). When the ceiling is reached, older figures stay up, marked old. With many launches use a paid node and a higher ceiling.
- Values come from pool prices. Someone can push a small pool up or down, and the page only warns about it.
- If one of the four featured baskets cannot be read, all four stay on their last reading, marked old.
- The "thin pool" line (`THIN_POOL_HYPE` in `src/server/config.ts`) is a placeholder number.
