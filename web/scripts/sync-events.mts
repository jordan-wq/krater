// Fills the saved-events file the site reads (KRATER_EVENTS_DB). Run from web/:  npm run sync-events [-- --once]
// Read-only against the chain: only eth_getLogs and block reads. Safe to stop and start at any time; a repeat run saves
// the same rows. Prints one line per run. Design: docs/superpowers/specs/2026-12-09-own-reader-design.md.
import { SqliteEventStore } from '../../keeper/src/event-store-sqlite.js';
import { syncBaskets } from '../src/server/basket-events';
import { connect, pin } from '../src/server/chain';
import { readConfig } from '../src/server/config';
import { WINDOW_BLOCKS } from '../src/server/history';

const config = readConfig();
if (!config.eventsDb) {
  console.error('Set KRATER_EVENTS_DB to the file to fill, e.g. KRATER_EVENTS_DB=.data/events.db');
  process.exit(1);
}
const once = process.argv.includes('--once');
const store = new SqliteEventStore(config.eventsDb);
const c = (await connect(config)).index;
const say = (r: Awaited<ReturnType<typeof syncBaskets>>) =>
  r.map((x) => `${x.status} from ${x.from ?? '-'} to ${x.to ?? '-'} rows ${x.written}${x.dropped ? ` dropped ${x.dropped}` : ''}${x.reorg ? ' REORG' : ''}${x.gaps.length ? ` GAPS ${x.gaps.map((g) => `${g.from}-${g.to}: ${g.error}`).join('; ')}` : ''}`).join(' | ');

let stop = false;
process.on('SIGINT', () => { stop = true; });
do {
  try {
    const { block } = await pin(c);
    const start = block > WINDOW_BLOCKS ? block - WINDOW_BLOCKS : 0n;
    let results = await syncBaskets(c, c.logs, store, block, start);
    // Some plans allow only a few blocks per request (Alchemy's free one: 10): try the second node, as the site does.
    if (results.some((r) => r.status === 'partial') && c.logsBackup) results = await syncBaskets(c, c.logsBackup, store, block, start);
    console.log(`${new Date().toISOString()} head ${block} ${say(results)}`);
  } catch (e) {
    console.error(`${new Date().toISOString()} failed: ${(e as Error).message.split('\n')[0]}`);
  }
  if (!once && !stop) await new Promise((r) => setTimeout(r, 30_000));
} while (!once && !stop);
store.close();
