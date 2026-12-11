# Krater website

The founder's design in Next.js, with real figures read from Elysium on top. **Read-only: there is no wallet, no signing and no transaction code.** Parts marked **Sample** are made up. It had one review round inside the project, and not every finding is fixed yet (`docs/REFERENCE.md`, "Website review"). Not audited.

## Run it

- `npm install`, then `npm run dev`: http://localhost:3100
- `npm run build`, then `npm start`: what visitors would see. The design system page and the "Preview ... state" switchers exist only in `npm run dev`.
- `npm test` and `npm run typecheck`.
- The server needs the `keeper/` and `deployments/` folders beside `web/`, and `npm install` run in `keeper/` too.

## How basket figures reach the page

Every current basket figure on every page comes from one answer, `/api/baskets`. Past prices and trades come from `/api/history`.

- **Slow part, every 10 minutes** (`src/server/baskets.ts`): is it a Montra basket, what one share holds, can its tokens be moved, how to sell each one, pool depth, warnings. Each basket is read on its own, so one that fails or is slow does not hold back the others.
- **Fast part, every 3 seconds** (`src/server/prices.ts`): what selling one share's tokens brings and the pool price, for all baskets at one block. It follows the routes the slow part found, so a better route is picked up at the next slow read. Nothing is read while no page is open, or only hidden ones.
- **Fewer requests** (`src/server/sharing-reader.ts`): the same read at the same block is sent once, and pool reads that start together go out as one request through Multicall3. Calls to tokens, baskets, hooks and Montra's router are never bundled: a hostile contract could change what the calls after it see.
- **Dollars** (`src/server/prices.ts`): the price of HYPE in one HYPE/USDC pool, at the same block. Left out when that pool holds too little. It is one pool's price, not an oracle.
- **Chart, 24-hour figures and activity, every 15 seconds** (`src/server/history.ts`): the basket's pool trades, mints and redeems of the last 7 days, from the chain's events. Kept in memory, so a server that just started reads the whole week once and then only the newest part. Change and chart are in HYPE, because past dollar prices are not read. When this fails, the prices above still show.

The page shows when each part was read. A frozen token or a changed amount can therefore take up to about 10 minutes to show.

## How launches reach the page

Set `KRATER_LAUNCHERS` once and restart. After that nothing needs doing: the server finds new launches and pot events on chain, and open pages ask again every 45 seconds, so a new launch or a pot event shows within about a minute and a half. Prices and values of a launch are read again every 4 minutes on the default settings. The made-up kraters on Explore hide as soon as one real launch exists (`src/site.js`). Not wired yet: launching from the site (no wallet), "closest to erupting" with real launches, search and filters over real launches, and the portfolio.

Block numbers and read times are left off the Home page while the reading is fresh; basket and launch pages show them, and an old reading says so everywhere.

## The Home page

Home is the founder's page of 2026-12-07. Its own top bar, scenes and timers start when Home opens and stop when you leave. The first site, with its Home page about launching, is archived in git as the tag `archive/first-site`. To see that page: `git show archive/first-site:web/src/ui/pages/home.js`.

- **Live:** the HYPE price, baskets tracked, 24-hour volume and trades, the basket tabs, chart, weights, value and warnings, "What just happened" and the addresses in "Check it yourself". From `/api/baskets`, `/api/history?activity=1` and, for 7 days, `/api/history/[id]`.
- **Example, marked Sample:** the fee round with the slider, and the seasons.
- A figure that cannot be read says so. It is never shown as 0.
- The addresses come from the server, which checked them against Montra's registry. Explorer links appear only when `explorer` in `src/site.js` is set; we have no explorer address we could check yet, so there are none.

Settings in `src/site.js`: `showKrater`, `showRoadmap`, `showLaunches` (next section), `homeMotion` (`false` makes the page stand still; visitors who ask their device for less motion always get that) and `explorer`.

### Planned parts

**KRATER does not exist yet. Home says its launch is coming soon (founder, 2026-12-11).** Every line must stay true.

**Home only (`homeOnly` in `src/site.js`, on since 2026-12-11).** Home is the only open page. `next.config.ts` swaps every other page, the sample kraters, their table and the made-up wallet history for `src/ui/pages/in-development.js`, so their words are not in the files visitors download. Set it to `false` on your own computer to work on those pages. Home's "How it is built" part (in `src/ui/pages/home.js`, KRATER's lines in `krater.js`) lists what is live, built and planned.

The words and code are three files in `src/ui/planned/`: `krater.js` (headline, holding, fees, seasons, what people must trust, its FAQ in Docs), `launches.js` (open launches, coming soon) and `roadmap.js`. Two more switches in `src/site.js` stay `false` until the real thing is built: `showWallet` (wallet button and Portfolio) and `openLaunches` (sending the launch form).

**To leave them out of the site, not just hide them:** set `showKrater`, `showRoadmap` and `showLaunches` to `false` in `src/site.js` and build again. `next.config.ts` then puts an empty file in their place, so the text is not in the files visitors download. Their menu links go too, and the headline becomes "See what is inside."

**If the site goes public before the checklist is done, set `showKrater` and `showRoadmap` to `false`.** Then check the result from `web/` after the build; this should print nothing:

`grep -rlE "KRATER|Season 1|Buy back" .next/static .next/server/app`

A public site must also not keep older versions open: earlier Vercel deployments still contain the text and must stay behind the login.

## Change the baskets

In a terminal, in the `web` folder:

```
npm run baskets                                  show the list
npm run baskets add <link of its Montra page>    add one
npm run baskets remove aib                       take one away
npm run baskets order compute elon               put these first
npm run baskets about aib "Seven AI tokens."     change the short text
```

It saves the list in `src/featured.json`. Look at it with `npm run dev`, then commit and merge to `main`: the site changes a few minutes later. No other file needs an edit, and the tests do not depend on the list.

`add` reads the basket from the chain, checks that Montra's factory made it, adds its pool if Montra's site lists it, and fetches missing logos from Montra's site (only Montra's own, and no SVG with a script or outside link). Two baskets can have the same symbol, so use the link and not the name. A token with no pool we can read shows "No usable price", and its basket has no total: look at the page before you merge. Each basket makes the first load slower and uses more of the node's plan.

## Change things

| To change | Edit |
|---|---|
| Name in the top bar, top banner, menu, bottom links, GitHub and X addresses, refresh speed, launches per page | `src/site.js` |
| Which Montra baskets are shown, their order and the short text | `npm run baskets`, see "Change the baskets" below |
| Token names and logos | `src/tokens.json`, by token address, and the pictures in `public/brand/tokens`. `npm run baskets add` fills these in. A token that is not there gets its first letter |
| Tokens sold through USDC | `LISTED` in `src/server/usdc-pools.ts`. Their pools run code by others, so a quote counts only when it is at most 5% under the pool's own price and not above it |
| Colours and fonts | `tailwind.config.ts`, the top of `app/globals.css` and the top of `app/home.css`. Mint is the main colour, sky blue (`#7DB7F0`) the second one in charts. The cup has its own in `src/ui/shared/vessel.js` |
| Logo next to the name | `src/ui/shared/mark.js` |
| Home page | `src/ui/pages/home.js`; KRATER, roadmap and launch parts in `src/ui/planned/`; live figures `src/live/home-views.js` (how they are drawn) and `home-data.js` (how they are worked out); looks `app/home.css`; moving water `src/ui/shared/scene.js` |
| Explore page | `src/ui/pages/explore.js`; its list of made-up kraters is `src/ui/shared/kraters-table.js` |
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
| `KRATER_RPC_FALLBACK_URL` | none | A second node, used when the first does not answer. Nothing it says about launches is saved. Needed for charts and activity when the first node allows only small event reads (Alchemy's free plan: 10 blocks) |
| `KRATER_RPC_PARALLEL` | 3 (8 on a local fork) | Calls at once. Raise it only for a node that allows it |
| `KRATER_RPC_REQUESTS_PER_HOUR` | 20000 | A ceiling on reads, split between baskets (40%), newest launches (35%), older launches and price readings (15%) and the list of launches (10%), and handed out per 15 minutes |
| `KRATER_CACHE_PRICES_SECONDS` | 3 | How often basket prices are read while someone is looking. Pages ask at the pace in `src/site.js` (`priceSeconds`) |
| `KRATER_CACHE_BASKETS_SECONDS` | 600 | How long the slow part of a basket is reused |
| `KRATER_CACHE_HISTORY_SECONDS` | 15 | How often basket trades are read while someone is looking. At least 5 |
| `KRATER_EVENTS_DB` | empty | A SQLite file filled by `npm run sync-events` (in `web/`; add `-- --once` for one run). When set, and the file is fresh (within about 3 minutes) and covers the whole week, trades and activity come from it instead of the chain. Empty or any problem: the chain is read as before. Never pruned |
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
| `/api/baskets`, `/api/baskets/[id]` | What one share holds, its value, pool price, gap, pool depth, warnings. Prices are from the block in `read`, the rest from `checked`. A basket still being read is an entry with `pending`. Also the pool's id (`poolId`), and in the list the checked addresses of Montra's registry and Uniswap's pool contract (`contracts`) |
| `/api/history` | For each basket: pool price 24 hours ago, 24-hour volume and trades, and the last day's prices. With `?activity=1` also each basket's newest 40 trades, mints and redeems |
| `/api/history/[id]` | The same for one basket, with 7 days of prices and the newest 40 trades, mints and redeems |
| `/api/launches?offset=&limit=` | Launches made by the configured launchers. Each has its own block and time, and one that cannot be read is an empty entry with a reason |
| `/api/launches/[basket]` | One launch: pot, state, reserves, eruption history, creator's holding, warnings |
| `/api/recorders` | Whether price readings are fresh enough |

Code: `src/server/` (reads the chain, never imported by the browser), `app/api/` (the addresses above), `src/live/` (draws the answers). The reading code of `keeper/src` is reused, so a change there can change the website.

## Testing against launches

`test/fork/launch-on-fork.mjs` creates launches on a local anvil copy of Elysium and prints the settings to use. Then `npx vitest run test/fork`. `BASKETS_LIVE=true npx vitest run test/baskets.live` reads the real baskets.

## Before putting it online

- **Copyright line and search engines:** `copyright` and `allowSearchEngines` in `src/site.js`. Set the second to `true` when the site should be found.
- **Browser protections** are in `next.config.ts` (`HEADERS`). There is no rule yet for which scripts may run; add one before the site gets a wallet.
- **Vercel:** the basket figures work on a private preview (2026-12-07). They need no disk: the last reading is kept in Vercel's shared cache (`src/server/cache.ts`), so a new copy of the server does not start from nothing. A new version of the site shows the reading of the one before, marked old, until its own prices are in. Only a site with no reading from the last 7 days makes its first visitor wait. When the shape of `Detail` (`src/server/baskets.ts`) changes, raise `SHARED_SHAPE` there. Prices are not kept there: each copy of the server reads its own, and a page never goes back to an earlier block.
- **Launch history still needs a disk** (`KRATER_DATA_DIR`), which Vercel does not have. Before setting `KRATER_LAUNCHERS` there, add a small database or an indexer. A normal server with a disk (`npm start`) works as it is.
- The read ceiling counts per copy of the server. Vercel can run several, so the real total can be higher.
- The build uses webpack, not Turbopack. Next's file tracer, which tells Vercel what each endpoint needs, crashes on big-number code, so the build writes `10n` as `BigInt("10")` in server code (`scripts/bigint-literals.mjs`).
- On the public node a server with nothing saved showed the first basket after about 20 seconds and all four baskets of then after about 30 (one run, 2026-12-07; about 57 before). Each price read takes 6 requests for five baskets (measured 2026-12-08; 4 before the tokens sold through USDC). One launch cost about 66 reads before bundling; not measured since. When the ceiling is reached, older figures stay up, marked old. With many launches use a paid node and a higher ceiling.
- Values come from pool prices. Someone can push a small pool up or down, and the page only warns about it.
- Alchemy's free plan (30 million units a month) covers about 150 hours a month with a page open, about 5 hours a day, at one price read every 3 seconds. An estimate from its listed prices (26 units a contract read, 20 a block), for one copy of the server.
- The "thin pool" line (`THIN_POOL_HYPE` in `src/server/config.ts`) is a placeholder number.
