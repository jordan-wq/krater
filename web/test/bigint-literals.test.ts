import { describe, expect, it } from 'vitest';
import { spellOutBigInts } from '../scripts/bigint-literals';

describe('spellOutBigInts', () => {
  it('keeps every value the same', () => {
    const code = '[10n**18n,(1n<<128n)-1n,-5n,0xFFn,1_000n,7n/2n,(()=>{switch(3n){case 3n:return 4n}})(),`${2n}n`].map(String)';
    const changed = spellOutBigInts(code);
    expect(changed).not.toMatch(/\d\s*n[^"`]/);
    expect((0, eval)(changed)).toEqual((0, eval)(code));
  });

  it('leaves text, patterns, comments and ordinary names alone', () => {
    const code = 'const a="10n",b=/10n/,c=`10n`,d1n=1;/* 10n */ // 10n';
    expect(spellOutBigInts(code)).toBe(code);
  });
});
