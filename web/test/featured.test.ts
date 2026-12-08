import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { zeroAddress, type Address } from 'viem';
import snapshot from '../../deployments/composites.elysium-99901.snapshot.json';
import { poolId, sortedKey } from '../../keeper/src/pricing/poolmath.js';
import { parseSnapshot } from '../../keeper/src/snapshot.js';
import { addressIn, idFor, logosIn, order, poolIdOf, remove, safeSvg } from '../scripts/baskets.mjs';
import fixture from './fixtures/featured.json';

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

describe('the real list of baskets', () => {
  const featured = json('../src/featured.json') as typeof fixture;
  const tokens = json('../src/tokens.json') as Record<string, { symbol: string; logo: string }>;

  it('can be read, with one page for each and the right pools', () => {
    expect(parseSnapshot({ ...snapshot, composites: featured }).composites.length).toBeGreaterThan(0);
    expect(new Set(featured.map((f) => f.id)).size).toBe(featured.length);
    for (const f of featured) {
      expect(f.id).toMatch(/^[a-z0-9-]+$/);
      expect(typeof f.about).toBe('string');
      if (f.poolId !== null) expect(f.poolId).toBe(poolId(sortedKey(zeroAddress, f.composite as Address, 3000, 60)));
    }
  });

  it('every known token has its own address, symbol and picture', () => {
    const symbols = new Map(featured.flatMap((f) => f.assets).map((a) => [a.address.toLowerCase(), a.symbol]));
    for (const [address, t] of Object.entries(tokens)) {
      expect(address).toMatch(/^0x[0-9a-f]{40}$/);
      expect(symbols.get(address) ?? t.symbol).toBe(t.symbol);
      expect(existsSync(new URL(`../public/brand/tokens/${t.logo}`, import.meta.url))).toBe(true);
    }
  });
});

describe('npm run baskets', () => {
  const ids = (list: { id: string }[]) => list.map((b) => b.id);

  it('finds the address in a link', () => {
    const { composite } = fixture[0]!;
    expect(addressIn(`https://composites.montramarkets.xyz/c/${composite.toLowerCase()}?x=1`)).toBe(composite);
    for (const bad of [undefined, 'elon', composite.slice(0, 20), `${composite}00`, `${composite} ${composite}`]) expect(addressIn(bad)).toBeNull();
    expect(poolIdOf(composite)).toBe(fixture[0]!.poolId);
  });

  it('gives a second basket with the same symbol its own page', () => {
    expect([idFor('AIB', 7, []), idFor('AIB', 7, ['aib']), idFor('$QNTM', 13, []), idFor('???', 9, [])]).toEqual(['aib', 'aib-7', 'qntm', 'basket']);
  });

  it('removes and orders, and refuses a wrong name or an empty list', () => {
    expect(ids(remove(fixture, 'aib'))).toEqual(['elon', 'megacap', 'compute', 'bedrock']);
    expect(() => remove(fixture, 'nope')).toThrow('not on the site');
    expect(() => remove([fixture[0]], 'elon')).toThrow('last basket');
    expect(ids(order(fixture, ['compute', 'aib']))).toEqual(['compute', 'aib', 'elon', 'megacap', 'bedrock']);
    expect(() => order(fixture, ['compute', 'nope'])).toThrow('nope');
    expect(() => order(fixture, [])).toThrow();
  });

  it('takes only logos kept by Montra, and no SVG that could do something', () => {
    const a = `0x${'a'.repeat(40)}`;
    expect(logosIn(`{\\"${a}\\":{\\"ticker\\":\\"X\\",\\"name\\":\\"Xco\\",\\"icon\\":\\"/logos/assets/EQX.svg\\"`)).toEqual({ [a]: { name: 'Xco', icon: 'EQX.svg' } });
    expect(logosIn(`"${a}":{"ticker":"X","name":"Xco","icon":"/logos/assets/../../x.svg"`)).toEqual({});
    expect(safeSvg('<svg xmlns="http://www.w3.org/2000/svg"><use href="#a"/></svg>')).toBe(true);
    for (const bad of ['<html>', '<svg><script>1</script></svg>', '<svg onload="x()"></svg>', '<svg><image href="https://x"/></svg>']) expect(safeSvg(bad)).toBe(false);
  });
});
