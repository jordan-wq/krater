// F2, F9, F10: error classification, URL scrubbing, backoff, request budget, abort.
import { describe, expect, it } from "vitest";
import { createPublicClient, http } from "viem";
import { elysiumMainnet } from "../src/chains.js";
import { AbortedError, BudgetExceededError, classifyError, makeGuard, makeReader, scrubUrls, TransportError } from "../src/reader.js";
import { rpcHost } from "../src/util.js";
import { A, rateLimited, revert } from "./helpers.js";

const caught = (f: () => never): unknown => {
  try {
    return f();
  } catch (e) {
    return e;
  }
};

/** A client that talks to a fake fetch, so classification is tested against viem's real error shapes. */
function viaFetch(respond: () => Response) {
  const url = "http://rpc.invalid/secret-key-123";
  const client = createPublicClient({ ccipRead: false, chain: elysiumMainnet(url), transport: http(url, { retryCount: 0, fetchFn: (async () => respond()) as typeof fetch }) });
  return makeReader(client as never, { retries: 0 });
}
const rpcError = (code: number, message: string) => () =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code, message } }), { headers: { "content-type": "application/json" } });

describe("classification with viem's real errors", () => {
  const probe = (respond: () => Response) => viaFetch(respond).callSucceeds({ to: A(1), data: "0x" });
  it("execution reverted -> false", async () => {
    await expect(probe(rpcError(3, "execution reverted"))).resolves.toBe(false);
  });
  it("HTTP 429, 503 and a rate-limit RPC error throw, never false", async () => {
    await expect(probe(() => new Response("slow down", { status: 429 }))).rejects.toThrow(TransportError);
    await expect(probe(() => new Response("nope", { status: 503 }))).rejects.toThrow(TransportError);
    await expect(probe(rpcError(-32005, "rate limit exceeded"))).rejects.toThrow(TransportError);
  });
  it("the thrown message carries no URL path", async () => {
    const e = await probe(() => new Response("x", { status: 429 })).catch((x: Error) => x);
    expect((e as Error).message).not.toContain("secret-key-123");
  });
  it("unknown errors fail closed as transport", () => {
    expect(classifyError(new Error("something odd"))).toBe("transport");
    expect(classifyError(undefined)).toBe("transport");
    expect(classifyError(caught(revert))).toBe("revert");
    expect(classifyError(caught(rateLimited))).toBe("transport");
  });
});

describe("F9: URLs are cut to the host", () => {
  it("rpcHost and scrubUrls drop path, query and user info", () => {
    expect(rpcHost("https://user:pw@node.example:8443/v2/KEY?token=T")).toBe("node.example:8443");
    expect(rpcHost("nonsense")).toBe("[unparseable url]");
    expect(scrubUrls("URL: https://u:p@node.example/v2/KEY?x=1 failed")).toBe("URL: https://node.example failed");
  });
});

describe("F10: backoff, budget, abort", () => {
  const waits: number[] = [];
  const sleep = async (ms: number) => void waits.push(ms);
  it("retries transport errors with exponential backoff, then gives up", async () => {
    waits.length = 0;
    let n = 0;
    const g = makeGuard({ retries: 3, baseDelayMs: 100, maxDelayMs: 300, sleep });
    await expect(g.run(async () => { n++; return rateLimited(); })).rejects.toThrow(/transport error/);
    expect(n).toBe(4);
    expect(waits).toEqual([100, 200, 300]);
  });
  it("never retries a revert", async () => {
    let n = 0;
    await expect(makeGuard({ sleep }).run(async () => { n++; return revert(); })).rejects.toThrow(/reverted/);
    expect(n).toBe(1);
  });
  it("the global budget counts every attempt", async () => {
    const g = makeGuard({ maxRequests: 3, retries: 10, sleep });
    await expect(g.run(async () => rateLimited())).rejects.toThrow(BudgetExceededError);
    await expect(g.run(async () => 1)).rejects.toThrow(BudgetExceededError);
    expect(g.used()).toBe(3);
  });
  it("an aborted signal stops the call and its retries", async () => {
    const ctl = new AbortController();
    let n = 0;
    const g = makeGuard({ retries: 5, baseDelayMs: 5 });
    const p = g.run(() => { n++; ctl.abort(); return new Promise<never>(() => {}); }, ctl.signal);
    await expect(p).rejects.toThrow(AbortedError);
    await expect(g.run(async () => { n++; }, ctl.signal)).rejects.toThrow(AbortedError);
    expect(n).toBe(1);
  });
});
