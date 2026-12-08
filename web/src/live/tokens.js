// Names and logos of the tokens in the featured baskets. Chosen by address, never by symbol: anyone can make a token
// and call it NVDA. The pictures are in public/brand/tokens.
import TOKENS from '../tokens.json';
import { esc } from './html';

const known = (address) => {
  const key = String(address).toLowerCase();
  return Object.hasOwn(TOKENS, key) ? TOKENS[key] : null;
};

export const tokenName = (address) => known(address)?.name ?? '';

/** A round logo, or the first letter for a token we have none for. The name is always beside it, so screen readers skip it. */
export function tokenLogo({ address, symbol }, ring = null) {
  const token = known(address);
  const style = ring ? ` style="--ring:${ring}"` : '';
  return token
    ? `<img class="token-logo" src="/brand/tokens/${token.logo}" alt="" width="32" height="32" decoding="async"${style}>`
    : `<span class="token-logo" aria-hidden="true"${style}>${esc([...String(symbol ?? '')].find((c) => /[\p{L}\p{N}]/u.test(c))?.toUpperCase() ?? '?')}</span>`;
}
