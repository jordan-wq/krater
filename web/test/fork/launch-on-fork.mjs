// Makes real-looking Krater launches on a LOCAL anvil fork of Elysium, so the website has something to read.
// Fork transactions only: any URL that is not loopback is refused. No private keys: a fresh random address is
// impersonated. Needs `forge build` in contracts/ first.
//
//   anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901 --port 8548
//   node test/fork/launch-on-fork.mjs [http://127.0.0.1:8548]
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  createPublicClient,
  decodeEventLog,
  encodeDeployData,
  encodeFunctionData,
  getAddress,
  http,
  keccak256,
  numberToHex,
  parseEther,
} from 'viem';

const url = process.argv[2] ?? 'http://127.0.0.1:8548';
const host = new URL(url).hostname;
if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) throw new Error('refusing: this script only talks to a local fork');

const artifact = (name) => JSON.parse(readFileSync(new URL(`../../../contracts/out/${name}.sol/${name}.json`, import.meta.url), 'utf8'));
const Launcher = artifact('KraterLauncher');
const Pot = artifact('KraterPot');

const REGISTRY = '0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7';
const LISTED = [
  '0x11265018bF2d5a99fb71EFaE73aD670203C1dF44',
  '0x437c847644ff22Cbcf0eA56896aA25504Aad93b4',
  '0x7559191F12413d122493Fe43dE6d0B4544C6579F',
  '0x8264c91CedFE6CC078116083d5a3e198c16B1898',
  '0x9039Ebd84eE2a0e198EB265E692390762995872C',
  '0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0',
].map((token) => ({ token: getAddress(token), fee: 3000, tickSpacing: 60 }));

const client = createPublicClient({ transport: http(url, { timeout: 120_000 }) });
const rpc = (method, params = []) => client.request({ method, params });
await rpc('anvil_nodeInfo'); // fails on anything that is not anvil
if ((await client.getChainId()) !== 99901) throw new Error('expected a fork with chain id 99901');
await rpc('anvil_mine');

const wallet = getAddress(`0x${randomBytes(20).toString('hex')}`);
await rpc('anvil_impersonateAccount', [wallet]);
await rpc('anvil_setBalance', [wallet, numberToHex(parseEther('1000'))]);

async function send(to, data, value = 0n) {
  const tx = { from: wallet, data, value: numberToHex(value), ...(to ? { to } : {}) };
  const gas = (BigInt(await rpc('eth_estimateGas', [tx])) * 13n) / 10n;
  const hash = await rpc('eth_sendTransaction', [{ ...tx, gas: numberToHex(gas) }]);
  const receipt = await client.waitForTransactionReceipt({ hash, pollingInterval: 200 });
  if (receipt.status !== 'success') throw new Error(`transaction reverted: ${hash}`);
  return receipt;
}
const call = (address, abi, functionName, args = []) => client.readContract({ address, abi, functionName, args });
const nextBucket = async () => {
  const { timestamp } = await client.getBlock();
  await rpc('evm_setNextBlockTimestamp', [Number((timestamp / 600n + 1n) * 600n + 5n)]);
  await rpc('anvil_mine');
};

const potCode = Pot.bytecode.object;
const deploy = await send(
  null,
  encodeDeployData({ abi: Launcher.abi, bytecode: Launcher.bytecode.object, args: [REGISTRY, keccak256(potCode), LISTED] }),
);
const launcher = getAddress(deploy.contractAddress);
console.log('launcher', launcher, 'block', deploy.blockNumber.toString());

const record = (target, abi) => send(target, encodeFunctionData({ abi, functionName: 'record' }));
for (let i = 0; i < 6; i++) {
  await record(launcher, Launcher.abi);
  await nextBucket();
}

const profile = { logo: '', description: '', socials: { telegram: '', twitter: '', discord: '', website: '', extra: '' } };
async function launch({ name, symbol, basketName, basketSymbol, seed, picks }) {
  const request = {
    name,
    symbol,
    metadataURI: '',
    profile,
    basketName,
    basketSymbol,
    configId: 21n,
    salt: `0x${randomBytes(32).toString('hex')}`,
    seed,
    tokenBps: 3000n,
    tokenMinOut: 0n,
    picks: Array.from({ length: picks }, (_, i) => ({ index: BigInt(i), bps: 1000n, minOut: 0n })),
    skip: 0n,
  };
  const receipt = await send(launcher, encodeFunctionData({ abi: Launcher.abi, functionName: 'launch', args: [request, potCode] }), seed + parseEther('1'));
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== launcher.toLowerCase()) continue;
    const e = decodeEventLog({ abi: Launcher.abi, data: log.data, topics: log.topics });
    if (e.eventName === 'Launched') return { ...e.args, block: receipt.blockNumber };
  }
  throw new Error('no Launched event');
}

const first = await launch({
  name: 'Krater Test',
  symbol: 'KT',
  basketName: 'Krater Test Basket',
  basketSymbol: 'KTB',
  seed: parseEther('10'),
  picks: 2,
});
console.log('basket', first.basket, 'pot', first.pot);

// Fill the pot with a gift, set it aside, then record an hour of prices on it and on the launcher.
const threshold = await call(first.pot, Pot.abi, 'threshold');
await send(first.pot, '0x', threshold);
await send(first.pot, encodeFunctionData({ abi: Pot.abi, functionName: 'ignite' }));
// Push the launch more than 8000 blocks back, so the event index has something old enough to save.
await rpc('anvil_mine', [numberToHex(8100), numberToHex(0)]);
for (let i = 0; i < 6; i++) {
  await record(first.pot, Pot.abi);
  await record(launcher, Launcher.abi);
  await nextBucket();
}

async function erupt(side) {
  let shares = (await call(first.basket, [{ type: 'function', name: 'totalSupply', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' }], 'totalSupply')) / 50n;
  let why;
  for (let i = 0; i < 40; i++, shares = (shares * 8n) / 10n) {
    try {
      await send(first.pot, encodeFunctionData({ abi: Pot.abi, functionName: 'erupt', args: [side, shares, 0n] }));
      console.log(side === 0 ? 'fed' : 'deepened', 'with', shares.toString(), 'shares');
      return;
    } catch (e) {
      why = e;
    }
  }
  throw why;
}
await erupt(0);
await erupt(1);

// A second launch left filling, with a name that tries to be HTML and to turn the text around.
const second = await launch({
  name: '<script>alert(1)</script> ‮evil token with a very long name indeed',
  symbol: '<b>‮X',
  basketName: '<img src=x onerror=alert(1)>',
  basketSymbol: 'HOSTILE',
  seed: parseEther('4'),
  picks: 0,
});
await send(second.pot, '0x', parseEther('0.5'));
console.log('second basket', second.basket, 'pot', second.pot);

// A third launch: full and set aside, but with too few readings, so its payouts wait.
const third = await launch({ name: 'Quiet Test', symbol: 'QT', basketName: 'Quiet Test Basket', basketSymbol: 'QTB', seed: parseEther('4'), picks: 1 });
await send(third.pot, '0x', await call(third.pot, Pot.abi, 'threshold'));
await send(third.pot, encodeFunctionData({ abi: Pot.abi, functionName: 'ignite' }));
console.log('third basket', third.basket, 'pot', third.pot);

// Six more periods with gaps, so that the reading periods are not all alike: the launcher gets 4 of 6 (enough), the
// third pot 3 of 6 (not enough), the first pot all of them and one in the period now running.
await nextBucket();
for (let i = 0; i < 6; i++) {
  await record(first.pot, Pot.abi);
  if ([0, 1, 3, 4].includes(i)) await record(launcher, Launcher.abi);
  if ([0, 2, 4].includes(i)) await record(third.pot, Pot.abi);
  await nextBucket();
}
await record(first.pot, Pot.abi);

console.log(`\nKRATER_RPC_URL=${url}\nKRATER_LAUNCHERS=${launcher}@${deploy.blockNumber}`);
