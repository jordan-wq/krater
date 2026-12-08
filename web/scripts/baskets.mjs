// Changes which baskets the site shows: `npm run baskets` in web/. It writes src/featured.json and, for tokens we do not
// know yet, src/tokens.json and the logo. It only reads from the chain and Montra's site; nothing is sent.
// Amounts and addresses come from the chain. Montra's site only says whether it lists the basket's pool, and has the logos.
import { readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, encodeAbiParameters, getAddress, http, isAddress, keccak256, parseAbi, stringToHex, zeroAddress } from 'viem';

const REGISTRY = '0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7'; // the one fixed address, see CLAUDE.md
const CHAIN_ID = 99901;
const SITE = 'https://composites.montramarkets.xyz';
const FEATURED = new URL('../src/featured.json', import.meta.url);
const TOKENS = new URL('../src/tokens.json', import.meta.url);
const logoFile = (name) => new URL(`../public/brand/tokens/${name}`, import.meta.url);

const HELP = `
  npm run baskets                              show the list
  npm run baskets add <link or address>        add a basket, for example the link of its page on Montra
  npm run baskets remove <name>                take one away
  npm run baskets order <name> <name> ...      put these first, in this order
  npm run baskets about <name> "<text>"        change the short text under its name
`;

export const poolIdOf = (basket) =>
  keccak256(encodeAbiParameters(
    [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }],
    [zeroAddress, basket, 3000, 60, zeroAddress],
  ));

/** The part of the page address for a basket: its symbol in small letters, with its number when the name is taken. */
export function idFor(symbol, index, taken) {
  const id = symbol.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'basket';
  return taken.includes(id) ? `${id}-${index}` : id;
}

/** The address in "0x..." or in a link to the basket's page. Null when there is none, or more than one. */
export function addressIn(text) {
  const found = String(text ?? '').match(/0x[0-9a-fA-F]+/g) ?? [];
  return found.length === 1 && isAddress(found[0], { strict: false }) ? getAddress(found[0].toLowerCase()) : null;
}

export function remove(list, name) {
  if (!list.some((b) => b.id === name)) throw new Error(`"${name}" is not on the site. On the site: ${list.map((b) => b.id).join(', ')}`);
  if (list.length === 1) throw new Error('This is the last basket. Add another one first.');
  return list.filter((b) => b.id !== name);
}

export function order(list, names) {
  const first = [...new Set(names)].map((n) => list.find((b) => b.id === n) ?? n);
  const wrong = first.find((b) => typeof b === 'string');
  if (wrong !== undefined || !first.length) throw new Error(`${wrong ? `"${wrong}" is not on the site. ` : ''}On the site: ${list.map((b) => b.id).join(', ')}`);
  return [...first, ...list.filter((b) => !first.includes(b))];
}

/** Names and logos on a Montra page, by token address. Only logos Montra keeps itself, not pictures from strangers. */
export function logosIn(page) {
  const found = {};
  for (const [, address, name, icon] of page.replaceAll('\\"', '"')
    .matchAll(/"(0x[0-9a-f]{40})":\{"ticker":"[^"]*","name":"([^"]{1,40})","icon":"\/logos\/assets\/([\w.-]+\.(?:svg|png))"/g)) found[address] = { name, icon };
  return found;
}

export const safeSvg = (text) => /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(text) && !/<script|<foreignObject|<!ENTITY|javascript:|\son\w+\s*=|(?:href|src)\s*=\s*["']?\s*(?!#)[^"'\s#]/i.test(text);

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const save = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
const plain = (s) => String(s).replace(/[^\x20-\x7e]/g, '?').slice(0, 64);

async function fetchOk(path) {
  const r = await fetch(`${SITE}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`Montra's site answered ${r.status}`);
  return r;
}

/** Everything about a basket, read from the chain. */
async function readBasket(composite) {
  const chain = createPublicClient({ transport: http(process.env.KRATER_RPC_URL || 'https://rpc.elysium.kinetiq.xyz', { retryCount: 5, retryDelay: 500 }) });
  if (await chain.getChainId() !== CHAIN_ID) throw new Error('The node is not on Elysium.');
  const abi = parseAbi([
    'function get(bytes32) view returns (address)', 'function isComposite(address) view returns (bool)', 'function indexOf(address) view returns (uint256)',
    'function assets() view returns (address[])', 'function claimMask() view returns (uint256)',
    'function name() view returns (string)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)',
  ]);
  const ask = (address, functionName, args = []) => chain.readContract({ address, abi, functionName, args });
  const factory = await ask(REGISTRY, 'get', [stringToHex('compositeFactory', { size: 32 })]);
  if (!(await ask(factory, 'isComposite', [composite]))) throw new Error(`${composite} is not a basket made with Montra. Use the link of the basket's page, not of a token.`);
  const assets = [];
  for (const address of await ask(composite, 'assets')) assets.push({ address, symbol: plain(await ask(address, 'symbol')), decimals: await ask(address, 'decimals') });
  return {
    name: plain(await ask(composite, 'name')), symbol: plain(await ask(composite, 'symbol')), index: Number(await ask(factory, 'indexOf', [composite])),
    composite, claimMask: String(await ask(composite, 'claimMask')), assets,
  };
}

async function addTokens(assets, page) {
  const tokens = read(TOKENS);
  const logos = logosIn(page);
  for (const a of assets) {
    const key = a.address.toLowerCase();
    if (tokens[key]) continue;
    const found = logos[key];
    if (!found) { console.log(`  ${a.symbol}: no logo on Montra's site. The page shows its first letter.`); continue; }
    try {
      const bytes = Buffer.from(await (await fetchOk(`/logos/assets/${found.icon}`)).arrayBuffer());
      const good = found.icon.endsWith('.png') ? bytes.subarray(1, 4).toString() === 'PNG' : safeSvg(bytes.toString('utf8'));
      if (!good || bytes.length > 200_000) throw new Error('the picture did not pass the check');
      writeFileSync(logoFile(found.icon), bytes);
      tokens[key] = { symbol: a.symbol, name: `${plain(found.name)} token`, logo: found.icon };
      console.log(`  ${a.symbol}: logo and name added (${tokens[key].name}).`);
    } catch (e) {
      console.log(`  ${a.symbol}: no logo, ${e.message}. The page shows its first letter.`);
    }
  }
  save(TOKENS, tokens);
}

function show(list) {
  console.log('\nBaskets on the site, in this order:');
  for (const b of list) console.log(`  ${b.id.padEnd(12)} ${b.name} (${b.assets.map((a) => a.symbol).join(', ')})${b.poolId ? '' : '  no listed pool, so no pool price'}`);
}

async function main([command, ...args]) {
  const list = read(FEATURED);
  if (!command) { show(list); console.log(HELP); return; }
  let next;
  if (command === 'add') {
    const composite = addressIn(args[0]);
    if (!composite) throw new Error('Give the link of the basket\'s page on Montra, or its address (0x and 40 characters).');
    const old = list.find((b) => b.composite.toLowerCase() === composite.toLowerCase());
    if (old) throw new Error(`This basket is already on the site as "${old.id}".`);
    console.log('Reading the basket from the chain. This takes a few seconds.');
    const info = await readBasket(composite);
    const page = await (await fetchOk(`/c/${composite.toLowerCase()}`)).text();
    const poolId = poolIdOf(composite);
    // The site's own list decides which pools count (the founder's rule).
    const listed = page.toLowerCase().includes(poolId);
    const id = idFor(info.symbol, info.index, list.map((b) => b.id));
    const { name, symbol, index, claimMask, assets } = info;
    next = [...list, { id, about: '', name, symbol, index, composite, poolId: listed ? poolId : null, claimMask, assets }];
    console.log(`Found "${name}" (${symbol}), number ${index} on Montra.`);
    await addTokens(assets, page);
    if (!listed) console.log('  Montra\'s site shows no pool for it that we can read, so the page has no pool price and no chart.');
    if (next.length > 8) console.log(`  ${next.length} baskets: each one makes the first load slower and uses more of the Alchemy plan.`);
  } else if (command === 'remove') next = remove(list, args[0]);
  else if (command === 'order') next = order(list, args);
  else if (command === 'about') {
    if (!list.some((b) => b.id === args[0]) || args.length !== 2) throw new Error('Use: npm run baskets about <name> "<text>"');
    next = list.map((b) => (b.id === args[0] ? { ...b, about: args[1] } : b));
  } else throw new Error(`I do not know "${command}".\n${HELP}`);
  save(FEATURED, next);
  show(next);
  console.log('\nSaved. Look at it with `npm run dev`. The real site changes after you commit and merge to main.');
}

if (import.meta.main) main(process.argv.slice(2)).catch((e) => { console.error(`\nNothing was changed in the list. ${e.shortMessage ?? e.message}`); process.exitCode = 1; });
