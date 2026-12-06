// Prints the code hashes for src/codehashes.ts, read from a local anvil fork of 99901. Read-only (eth_getCode, eth_call).
//   ELYSIUM_FORK_URL=http://127.0.0.1:8546 npx tsx scripts/derive-codehashes.ts
import { forkUrl } from "../src/chains.js";
import { makeReader, readOnlyClient } from "../src/reader.js";
import { resolveRegistry } from "../src/registry.js";
import { isLocalUrl } from "../src/util.js";

const url = forkUrl();
if (!isLocalUrl(url)) throw new Error("ELYSIUM_FORK_URL must be a local fork");
const client = readOnlyClient(url);
const reader = makeReader(client as never);
const resolved = await resolveRegistry(reader, { codehashPins: {}, slotPins: null });
console.log(`head block of the fork: ${await reader.blockNumber()}`);
for (const [name, hash] of Object.entries(resolved.codehashes)) {
  const a = name.startsWith("hook:") ? "" : ` // ${(resolved.addresses as Record<string, string>)[name] ?? ""}`;
  console.log(`  ${JSON.stringify(name)}: "${hash}",${a}`);
}
console.log("ERC-1967 slots (implementation,admin,beacon), non-empty only:");
for (const [name, v] of Object.entries(resolved.slots)) if (/[1-9a-f]/.test(v.replace(/0x/g, ""))) console.log(`  ${JSON.stringify(name)}: ${v}`);
