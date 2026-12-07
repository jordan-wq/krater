// src/server/valuation.ts recognises the keeper's reasons by their wording. This fails when the keeper changes it.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('the wording it looks for still exists in the keeper', () => {
  const keeper = ['value.ts', 'reader.ts', 'pricing/onchain.ts', 'pricing/errors.ts']
    .map((f) => readFileSync(new URL(`../../keeper/src/${f}`, import.meta.url), 'utf8'))
    .join('\n');
  for (const words of ['balance formula', 'no route fills', 'routes diverge by', 'transport error', 'timed out', 'time budget', 'request budget', 'stale quote', 'could not be read']) {
    expect(keeper.toLowerCase(), words).toContain(words);
  }
});
