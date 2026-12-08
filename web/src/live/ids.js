import featured from '../featured.json'; // changed with `npm run baskets`
// The baskets /api/baskets serves. Also decides which /basket/<id> addresses exist.
export const BASKET_IDS = featured.map((f) => f.id);

export const isAddress = (value) => typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);
