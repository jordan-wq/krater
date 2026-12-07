import { describe, expect, it } from "vitest";
import { stringToHex } from "viem";
import { PINNED, REGISTRY } from "../src/pinned.js";
import { assertSameResolution, resolveRegistry as resolve, StartupCheckError } from "../src/registry.js";
import type { Reader } from "../src/reader.js";
import { keccak256 } from "viem";
import { startRecheckTimer } from "../src/runtime.js";
import { A, fakeReader, type Handler } from "./helpers.js";

const keyAddr: Record<string, `0x${string}`> = {
  poolManager: PINNED.poolManager, quoter: A(0x11), lens: A(0x12), router: A(0x13), quoteRegistry: A(0x14), compositeFactory: A(0x15),
};
function good(over: Record<string, Handler> = {}) {
  const h: Record<string, Handler> = {
    [`${REGISTRY.toLowerCase()}:get`]: (c) => {
      const k = Object.keys(keyAddr).find((n) => stringToHex(n, { size: 32 }) === c.args![0]);
      return k ? keyAddr[k] : "0x0000000000000000000000000000000000000000";
    },
    [`${REGISTRY.toLowerCase()}:hooks`]: () => [A(0x99)],
    [`${keyAddr.quoter!.toLowerCase()}:poolManager`]: () => PINNED.poolManager,
    [`${keyAddr.router!.toLowerCase()}:poolManager`]: () => PINNED.poolManager,
    [`${PINNED.stateView.toLowerCase()}:poolManager`]: () => PINNED.poolManager,
    [`${keyAddr.compositeFactory!.toLowerCase()}:wrapped`]: () => PINNED.whype,
    [`${keyAddr.compositeFactory!.toLowerCase()}:count`]: () => 27n,
    ...over,
  };
  return h;
}

const resolveRegistry = (r: Reader) => resolve(r, { codehashPins: {}, slotPins: {} });

describe.each([1, 6])("startup checks (acceptance 1), %i at a time", (concurrency) => {
  const resolveRegistry = (r: Reader) => resolve(r, { codehashPins: {}, slotPins: {}, concurrency });
  it("passes with a consistent registry and resolves addresses from it", async () => {
    const r = await resolveRegistry(fakeReader({ handlers: good() }));
    expect(r.addresses.quoter).toBe(keyAddr.quoter);
    expect(r.hooks.has(A(0x99).toLowerCase())).toBe(true);
  });
  it("refuses on the wrong chain id", async () => {
    await expect(resolveRegistry(fakeReader({ chainId: 1, handlers: good() }))).rejects.toThrow(/chain id is 1/);
  });
  it("refuses when the registry has no code", async () => {
    await expect(resolveRegistry(fakeReader({ code: { [REGISTRY.toLowerCase()]: "0x" }, handlers: good() }))).rejects.toThrow(/no code at registry/);
  });
  it("refuses when a required key is unset", async () => {
    const h = good();
    const orig = h[`${REGISTRY.toLowerCase()}:get`]!;
    h[`${REGISTRY.toLowerCase()}:get`] = (c) => (c.args![0] === stringToHex("lens", { size: 32 }) ? "0x0000000000000000000000000000000000000000" : orig(c));
    await expect(resolveRegistry(fakeReader({ handlers: h }))).rejects.toThrow(/"lens" is unset/);
  });
  it("refuses when the registry's PoolManager differs from the pinned one", async () => {
    const h = good();
    keyAddr.poolManager = A(0xbad);
    try { await expect(resolveRegistry(fakeReader({ handlers: h }))).rejects.toThrow(StartupCheckError); }
    finally { keyAddr.poolManager = PINNED.poolManager; }
  });
  it("refuses when StateView points at another PoolManager", async () => {
    const h = good({ [`${PINNED.stateView.toLowerCase()}:poolManager`]: () => A(0xdead1) });
    await expect(resolveRegistry(fakeReader({ handlers: h }))).rejects.toThrow(/stateView.poolManager/);
  });
  it("refuses when WHYPE from the factory differs from the pinned one", async () => {
    const h = good({ [`${keyAddr.compositeFactory!.toLowerCase()}:wrapped`]: () => A(0x77) });
    await expect(resolveRegistry(fakeReader({ handlers: h }))).rejects.toThrow(/WHYPE/);
  });
});

describe("startup checks: code pins, hooks, factory, re-check, second RPC (F8)", () => {
  it("refuses a code hash that differs from the pin, and accepts a matching one", async () => {
    await expect(resolve(fakeReader({ handlers: good() }), { codehashPins: { quoter: keccak256("0x6001") }, slotPins: {} })).rejects.toThrow(/quoter .* code hash/);
    await expect(resolve(fakeReader({ handlers: good() }), { codehashPins: { quoter: keccak256("0x60") }, slotPins: {} })).resolves.toBeTruthy();
  });
  it("the default pins are enforced (fake code does not match them)", async () => {
    await expect(resolve(fakeReader({ handlers: good() }))).rejects.toThrow(/code hash/);
  });
  it("refuses a hook without code, an empty hook list, a duplicate and a factory with no composites", async () => {
    await expect(resolveRegistry(fakeReader({ handlers: good(), code: { [A(0x99).toLowerCase()]: "0x" } }))).rejects.toThrow(/hook .* has no code/);
    const hooks = `${REGISTRY.toLowerCase()}:hooks`;
    await expect(resolveRegistry(fakeReader({ handlers: good({ [hooks]: () => [] }) }))).rejects.toThrow(/empty/);
    await expect(resolveRegistry(fakeReader({ handlers: good({ [hooks]: () => [A(0x99), A(0x99)] }) }))).rejects.toThrow(/duplicates/);
    await expect(resolveRegistry(fakeReader({ handlers: good({ [`${keyAddr.compositeFactory!.toLowerCase()}:count`]: () => 0n }) }))).rejects.toThrow(/count/);
  });
  it("a second RPC that reports other code or other addresses is refused", async () => {
    const a = await resolveRegistry(fakeReader({ handlers: good() }));
    const b = await resolveRegistry(fakeReader({ handlers: good(), code: { [keyAddr.lens!.toLowerCase()]: "0x6001" } }));
    expect(() => assertSameResolution(a, b, "second RPC")).toThrow(/codehash lens differs/);
    const c = await resolveRegistry(fakeReader({ handlers: good({ [`${REGISTRY.toLowerCase()}:hooks`]: () => [A(0x98)] }) }));
    expect(() => assertSameResolution(a, c, "second RPC")).toThrow(/hooks differs/);
    expect(() => assertSameResolution(a, a, "second RPC")).not.toThrow();
  });
  it("the re-check timer reports a failing check and can be stopped", async () => {
    let n = 0;
    const errors: unknown[] = [];
    const stop = startRecheckTimer({ recheck: async () => { n++; throw new StartupCheckError("changed"); } }, 5, (e) => errors.push(e));
    await new Promise((r) => setTimeout(r, 60));
    stop();
    const after = n;
    await new Promise((r) => setTimeout(r, 30));
    expect(errors.length).toBeGreaterThan(0);
    expect(n).toBe(after);
  });
});
