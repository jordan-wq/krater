import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { launcherAbi, potAbi } from '../src/server/abis';

const built = (name: string) => new URL(`../../contracts/out/${name}.sol/${name}.json`, import.meta.url);

describe.skipIf(!existsSync(built('KraterLauncher')))('the copied ABIs', () => {
  it.each([
    ['KraterLauncher', launcherAbi],
    ['KraterPot', potAbi],
  ] as const)('match the build of %s', (name, copy) => {
    const abi = JSON.parse(readFileSync(built(name), 'utf8'), (k, v) => (k === 'internalType' ? undefined : v)).abi;
    for (const entry of copy) expect(abi).toContainEqual(entry);
  });
});
