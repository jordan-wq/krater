// Loading errors of snapshot.ts, the on-chain verification of a snapshot, and the CLI's argument handling.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { main, parseSnapshotArgs } from "../src/cli.js";
import { loadSnapshot, parseSnapshot, verifySnapshot } from "../src/snapshot.js";
import { A, fakeReader, rateLimited } from "./helpers.js";

const REAL = fileURLToPath(new URL("../../deployments/composites.elysium-99901.snapshot.json", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "krater-snap-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());
const file = (name: string, text: string) => {
  const p = join(dir, name);
  writeFileSync(p, text);
  return p;
};
/* eslint-disable @typescript-eslint/no-explicit-any */
const mutate = (f: (s: any) => unknown) => {
  const s = JSON.parse(readFileSync(REAL, "utf8"));
  f(s);
  return s;
};

describe("loadSnapshot", () => {
  it("loads the real file", () => {
    expect(loadSnapshot(REAL).composites.length).toBeGreaterThan(20);
  });
  it("names a missing file and bad JSON", () => {
    expect(() => loadSnapshot(join(dir, "nope.json"))).toThrow(/cannot read .*ENOENT/);
    expect(() => loadSnapshot(file("bad.json", "{"))).toThrow(/not JSON/);
  });
  it.each<[string, (s: any) => unknown, RegExp]>([
    ["chain id", (s) => (s.chainId = 99801), /chainId is 99801/],
    ["factory", (s) => (s.factory = "0x1234"), /factory is not an address/],
    ["no composites", (s) => (s.composites = []), /non-empty/],
    ["composite address", (s) => (s.composites[0].composite = "x"), /composite is not an address/],
    ["duplicate", (s) => s.composites.push(s.composites[0]), /listed twice/],
    ["claimMask", (s) => (s.composites[0].claimMask = "-1"), /claimMask/],
    ["no assets", (s) => (s.composites[0].assets = []), /non-empty/],
    ["decimals negative", (s) => (s.composites[0].assets[0].decimals = -1), /decimals/],
    ["decimals fraction", (s) => (s.composites[0].assets[0].decimals = 1.5), /decimals/],
    ["decimals string", (s) => (s.composites[0].assets[0].decimals = "18"), /decimals/],
  ])("rejects bad %s", (_n, f, msg) => {
    expect(() => parseSnapshot(mutate(f))).toThrow(msg);
  });
});

describe("verifySnapshot (on chain)", () => {
  const snap = loadSnapshot(REAL);
  const key = `${snap.factory.toLowerCase()}:isComposite`;
  it("refuses a snapshot whose factory is not the registry's", async () => {
    await expect(verifySnapshot(fakeReader(), snap, A(0xbad))).rejects.toThrow(/not the registry's compositeFactory/);
  });
  it("rejects entries the factory does not know", async () => {
    const odd = snap.composites[1]!.address;
    const res = await verifySnapshot(fakeReader({ handlers: { [key]: (c) => c.args![0] !== odd } }), snap, snap.factory);
    expect(res.rejected.map((x) => x.info.address)).toEqual([odd]);
    expect(res.composites).toHaveLength(snap.composites.length - 1);
  });
  it("a transport error aborts instead of rejecting or accepting", async () => {
    await expect(verifySnapshot(fakeReader({ handlers: { [key]: () => rateLimited() } }), snap, snap.factory)).rejects.toThrow(/429/);
  });
});

describe("cli", () => {
  it("has no default target", () => {
    expect(() => parseSnapshotArgs([], {})).toThrow(/no target/);
    expect(parseSnapshotArgs([], { KEEPER_TARGET: "rpc" }).target).toBe("rpc");
    expect(parseSnapshotArgs(["--target", "fork"], { KEEPER_TARGET: "rpc" }).target).toBe("fork");
    expect(() => parseSnapshotArgs(["--target", "mainnet"], {})).toThrow(/unknown target/);
  });
  it.each([["--sizes", "0"], ["--sizes", "-1"], ["--sizes", "abc"], ["--composite", "x"], ["--frok", "1"]])("rejects %s %s", (a, b) => {
    expect(() => parseSnapshotArgs(["--target", "fork", a, b], {})).toThrow();
  });
  it("rejects a flag without a value", () => {
    expect(() => parseSnapshotArgs(["--target"], {})).toThrow(/needs a value/);
  });
  it("exit codes: usage 0, unknown command 2, failure 1 with a one-line reason", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await main([], {})).toBe(0);
    expect(await main(["trade"], {})).toBe(2);
    expect(await main(["snapshot"], {})).toBe(1);
    expect(await main(["snapshot", "--target", "fork", "--file", join(dir, "nope.json")], {})).toBe(1);
    expect(await main(["snapshot", "--target", "fork"], { DRY_RUN: "false" })).toBe(1);
    expect(err.mock.calls.map((c) => String(c[0])).join("\n")).toMatch(/no target[\s\S]*cannot read[\s\S]*DRY_RUN=false/);
  });
  it("never prints the RPC URL path when the endpoint fails", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await main(["snapshot", "--target", "rpc"], { ELYSIUM_RPC_URL: "http://127.0.0.1:1/v2/SECRETKEY" })).toBe(1);
    expect(err.mock.calls.length).toBeGreaterThan(0);
    expect([...err.mock.calls, ...out.mock.calls].join("\n")).not.toContain("SECRETKEY");
  }, 30_000);
});
