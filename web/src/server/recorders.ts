// Which of the last ten-minute periods have a price reading, for the launcher's token list and for each pot.
// The contracts have no view for this, so the readings are decoded from storage. The slots come from
// `forge inspect <contract> storageLayout`; test/fork/check-fork.test.ts checks them against cheapest() and references().
import { encodeAbiParameters, keccak256, numberToHex, type Address, type Hex } from 'viem';
import { mapLimit } from '../../../keeper/src/util.js';
import { launcherAbi } from './abis';
import { pin, type Chain } from './chain';
import { defaultDeps, settings, type Deps } from './deps';
import { launchIndex, withIndex } from './launches';
import { readText } from './text';
import type { Envelope, ReadingRow, Recorders } from './types';

const BUCKET = 600n;
const LOOKBACK = 6n;
const NEEDED = 4;
const RING = 8n;
/** Each pot costs about 8 calls, so only the newest are read. */
const POTS_SHOWN = 24;

/** KraterLauncher: `mapping(uint256 => Reading[8]) readings`, one slot per reading, `bucket` in its low 64 bits. */
const LAUNCHER_READINGS_SLOT = 2n;
/** KraterPot: `Reading[8] readings`, 17 slots per reading (bucket and minSupply, then 8 + 8 prices). */
const POT_READINGS_SLOT = 27n;
const POT_READING_SLOTS = 17n;

export const launcherSlot = (index: bigint, ring: bigint): Hex => {
  const base = BigInt(
    keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }], [index, LAUNCHER_READINGS_SLOT])),
  );
  return numberToHex(base + ring, { size: 32 });
};

export const potSlot = (ring: bigint): Hex => numberToHex(POT_READINGS_SLOT + ring * POT_READING_SLOTS, { size: 32 });

async function row(
  c: Chain,
  holder: Address,
  slot: (ring: bigint) => Hex,
  symbol: string,
  address: Address,
  block: bigint,
  time: number,
): Promise<ReadingRow> {
  const current = BigInt(time) / BUCKET;
  const wanted = Array.from({ length: Number(LOOKBACK) + 1 }, (_, i) => current - LOOKBACK + BigInt(i));
  const has = await Promise.all(
    wanted.map(async (b) => {
      const word = await c.reader.storageAt(holder, slot(b % RING), { blockNumber: block });
      return BigInt.asUintN(64, BigInt(word)) === b;
    }),
  );
  const periods = has.slice(0, -1);
  return { symbol, address, periods, current: has.at(-1)!, ready: periods.filter(Boolean).length >= NEEDED };
}

export async function recorders(deps: Deps = defaultDeps): Promise<Envelope<Recorders>> {
  const s = settings(deps);
  if ('broken' in s) return s.broken;
  const { config } = s;
  // Token readings matter for new launches, which go to the current (last) launcher. Pots of every launcher are shown.
  const current = config.launchers.at(-1);
  if (!current) {
    const data: Recorders = { needed: NEEDED, launcher: [], pots: [], potsTotal: 0 };
    return { state: 'not-deployed', network: config.network, read: null, error: null, data };
  }
  const index = await launchIndex(deps, config);
  if (!index.data) return { ...index, data: null };
  const launches = [...index.data.launches].reverse();
  const launcher = current.address;

  const answer = await deps.cached(
    `recorders:${config.network}:${config.rpcUrl}:${launcher}:${config.dataDir}`,
    config.cacheSeconds.recorders * 1000,
    config.network,
    async () => {
      const c = await deps.chain('rest');
      const { block, read } = await pin(c);
      const at = { address: launcher, abi: launcherAbi, blockNumber: block } as const;
      const length = Number(await c.reader.read({ ...at, functionName: 'listLength' }));
      const listed = await mapLimit([...Array(length).keys()], 3, async (i) => {
        const [token] = (await c.reader.read({ ...at, functionName: 'list', args: [BigInt(i)] })) as [Address, number, number];
        const symbol = await readText(c.reader, token, 'symbol', block);
        return row(c, launcher, (r) => launcherSlot(BigInt(i), r), symbol, token, block, read.time);
      });
      const pots = await mapLimit(launches.slice(0, POTS_SHOWN), 3, async (l): Promise<ReadingRow> => {
        try {
          return await row(c, l.pot, potSlot, await readText(c.reader, l.basket, 'symbol', block), l.basket, block, read.time);
        } catch {
          return { symbol: 'Not read', address: l.basket, periods: null, current: false, ready: false };
        }
      });
      return { read, data: { needed: NEEDED, launcher: listed, pots, potsTotal: launches.length } satisfies Recorders };
    },
    { version: String(launches.length) },
  );
  return withIndex(index, answer);
}
