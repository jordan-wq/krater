import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient } from "viem";
import { describe, expect, it } from "vitest";
import { elysiumMainnet } from "../src/chains.js";
import { READ_METHODS, readOnlyClient, readOnlyTransport } from "../src/reader.js";
import { assertDryRun } from "../src/runtime.js";

// Anchored to this file, so the checks cannot silently scan nothing when run from another directory.
const ROOT = fileURLToPath(new URL("..", import.meta.url));

function walk(d: string): string[] {
  return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
}
const sources = () => [...walk(join(ROOT, "src")), ...walk(join(ROOT, "scripts"))];

const BANNED =
  /privateKey|privateKeyToAccount|mnemonicToAccount|hdKeyToAccount|createWalletClient|walletActions|signTransaction|signMessage|signTypedData|signAuthorization|eth_sign|personal_sign|sendTransaction|sendRawTransaction|sendCalls|wallet_sendCalls|sendBundle|writeContract|deployContract|mnemonic|\bPRIVATE_KEY\b/i;
// node:sqlite is a local file database (event-store-sqlite.ts): no signing, no network. Added 2026-12-09.
const ALLOWED_IMPORTS = new Set(["viem", "node:fs", "node:path", "node:url", "node:sqlite"]);

describe("read-only guarantees", () => {
  it("scans a non-empty source tree", () => {
    expect(sources().length).toBeGreaterThanOrEqual(12);
  });
  it("src and scripts contain no signing, wallet or send code", () => {
    for (const f of sources()) expect(readFileSync(f, "utf8"), f).not.toMatch(BANNED);
  });
  it("src and scripts import only from the allowlist (no viem/accounts, no other libraries)", () => {
    let seen = 0;
    for (const f of sources()) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/\brequire\s*\(|\bimport\s*\(/);
      for (const m of text.matchAll(/(?:\bfrom|^\s*import)\s+["']([^"']+)["']/gm)) {
        const spec = m[1]!;
        seen++;
        expect(spec.startsWith("./") || spec.startsWith("../") || ALLOWED_IMPORTS.has(spec), `${f}: ${spec}`).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(20);
  });
  it("package.json depends on nothing that could sign beyond viem itself", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { dependencies?: object; devDependencies?: object; optionalDependencies?: object; peerDependencies?: object };
    expect(Object.keys(pkg.dependencies ?? {})).toEqual(["viem"]);
    expect(Object.keys(pkg.devDependencies ?? {}).sort()).toEqual(["@types/node", "fast-check", "tsx", "typescript", "vitest"]);
    expect(pkg.optionalDependencies).toBeUndefined();
    expect(pkg.peerDependencies).toBeUndefined();
  });
  it("the transport refuses every method outside the named read list, before any network use", async () => {
    expect([...READ_METHODS].sort()).toEqual(["eth_blockNumber", "eth_call", "eth_chainId", "eth_estimateGas", "eth_gasPrice", "eth_getBlockByNumber", "eth_getCode", "eth_getLogs", "eth_getStorageAt"]);
    const url = "http://127.0.0.1:1"; // nothing listens here
    const client = createPublicClient({ chain: elysiumMainnet(url), transport: readOnlyTransport(url, { retryCount: 0 }) });
    for (const method of ["eth_sendRawTransaction", "eth_sendTransaction", "eth_sign", "anvil_setCode", "anvil_impersonateAccount", "eth_accounts"]) {
      await expect(client.request({ method, params: [] } as never)).rejects.toThrow(/read-only allowlist|unknown/i);
    }
  });
  it("chain clients are built in one place only, with CCIP-Read off", () => {
    const users = sources().filter((f) => /createPublicClient\s*\(/.test(readFileSync(f, "utf8")));
    expect(users.map((f) => f.slice(ROOT.length).replaceAll("\\", "/"))).toEqual(["src/reader.ts"]);
    const text = readFileSync(users[0]!, "utf8");
    expect(text.match(/createPublicClient\s*\(/g)).toHaveLength(1);
    expect(text).toMatch(/createPublicClient\(\{[^}]*ccipRead: false/);
    expect(readOnlyClient("http://127.0.0.1:1").ccipRead).toBe(false);
  });
  it("DRY_RUN defaults to true and any other value refuses", () => {
    expect(() => assertDryRun({})).not.toThrow();
    expect(() => assertDryRun({ DRY_RUN: "true" })).not.toThrow();
    expect(() => assertDryRun({ DRY_RUN: "false" })).toThrow(/refusing/);
    expect(() => assertDryRun({ DRY_RUN: "0" })).toThrow(/refusing/);
  });
});
