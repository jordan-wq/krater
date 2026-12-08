import { encodeFunctionData, getAddress, parseAbi, parseEther, zeroHash, type Address, type Hex, type PublicClient } from "viem";
import { describe, expect, it } from "vitest";
import { POUR, TransferStore, makeList } from "../src/holders-cli.js";
import { plan, writeNote, type BotConfig, type Plan } from "../src/pour-bot.js";
import { on, setup, tokenAbi } from "./pour-setup.js";

// Sends exactly what the bot plans, from the operator's address, on a fork.
describe.skipIf(!on)("KRATER bot against a fork", () => {
  it("runs a whole round: holders only hold", { timeout: 600_000 }, async () => {
    // Basket "Elon": two stock tokens with plain HYPE pools. The price is only a first guess, as it will be at launch.
    const { c, send, call, move, team, admin, operator, x, y, small, pour, filler, token, basket, fromBlock } = await setup(1, parseEther(process.env.TEST_BASKET_PRICE ?? "0.15"), parseEther("100"));
    const cfg: BotConfig = { pour, filler, fromBlock, exclude: [team], step: 5000n, maxBuy: parseEther("5"), maxDay: parseEther("10"), maxGasPrice: 10n ** 12n };
    let saved: string | undefined;
    const cache = { read: () => saved, write: (s: string) => void (saved = s) };
    const think = async (o: Partial<BotConfig> = {}) => {
      const p = await plan(c as unknown as PublicClient, { ...cfg, cache, ...o });
      console.log(JSON.stringify({ ...p, steps: p.steps.map((s) => `${s.name}: ${s.detail}`) }, (_, v) => (typeof v === "bigint" ? String(v) : v)));
      return p;
    };
    const act = async (p: Plan) => {
      expect(p.alerts).toEqual([]);
      for (const s of p.steps) console.log("gas", s.name, (await send(operator, s.to, s.data, s.value)).gasUsed);
    };
    const names = (p: Plan) => p.steps.map((s) => s.name);
    const later = async (seconds: number) => {
      await c.increaseTime({ seconds });
      await c.mine({ blocks: 1 });
    };
    const balance = (of: Address, who: Address) => c.readContract({ address: of, abi: tokenAbi, functionName: "balanceOf", args: [who] });

    const all = await balance(token, team);
    await move(team, x, all / 2n);
    await move(team, y, all / 4n);
    await move(team, basket, all / 100n); // a contract: earns HYPE that nobody can push to it
    await move(team, small, 9_000n * 10n ** 18n); // too little for shares, not for HYPE
    const crowd = Array.from({ length: 60 }, (_, i) => `0x${(Date.now() * 100 + i).toString(16).padStart(40, "5")}` as Address);
    for (const a of crowd) await move(team, a, 2_000_000n * 10n ** 18n);
    const nonce = await c.getTransactionCount({ address: x });
    await later(3600);

    let p: Plan;
    // The operator's own money must not decide anything here.
    expect((await think({ bot: team })).alerts.join()).toMatch(/not the contract's operator/);
    p = await think({ maxGasPrice: 1n });
    expect(p.alerts.join()).toMatch(/gas price/);
    expect(p.steps).toEqual([]);
    p = await think();
    expect(names(p)).toContain("open");
    await act(p);

    // The list is public now.
    p = await think();
    expect(names(p)).not.toContain("open");
    expect(p.notes.join()).toMatch(/the posted list is right/);
    expect((await think({ exclude: [], maxGasPrice: 1n })).alerts.join()).toMatch(/WRONG LIST/); // also when gas is dear
    const { root } = (await c.readContract({ address: pour, abi: POUR, functionName: "round", args: [0n] })) as { root: Hex };
    expect((await think({ exclude: [], trust: [{ id: 0n, root }] })).alerts).toEqual([]);
    expect((await think({ exclude: [], trust: [{ id: 0n, root: zeroHash }] })).urgent).toBe(true);
    // C-1: a store that was tampered with, but adds up, changes nothing.
    const store = new TransferStore(getAddress(token), fromBlock);
    await store.upTo(c as unknown as PublicClient, await c.getBlockNumber(), 5000n);
    const s = JSON.parse(store.save(await c.getBlockNumber())) as { logs: unknown[][] };
    const extra = String(10n ** 24n);
    s.logs.push([team, x, extra, String(fromBlock)]);
    saved = JSON.stringify(s);
    expect((await think()).notes.join()).toMatch(/the posted list is right/);
    // A round trip that cancels out, inside the period. This fooled the first version.
    s.logs.splice(-1, 1, [y, x, extra, String(await c.getBlockNumber())], [x, y, extra, String(await c.getBlockNumber())]);
    saved = JSON.stringify(s);
    expect((await think()).notes.join()).toMatch(/the posted list is right/);

    // The sale: too early first, then the bot says when, and by then it pays.
    await later(3610);
    p = await think();
    expect(names(p)).not.toContain("fill");
    expect(p.waitUntil).toBeDefined();
    await later(Number(p.waitUntil! - (await c.getBlock()).timestamp) + 5);
    expect((await think({ maxDay: 0n })).alerts.join()).toMatch(/daily limit/);
    p = await think();
    // A small limit buys less, not nothing. Its gas weighs more, so it may need a slightly better price.
    const little = await think({ maxBuy: parseEther("0.25") });
    const buy = little.steps.find((s) => s.name === "fill");
    if (buy) expect(buy.value).toBeLessThanOrEqual(parseEther("0.25"));
    else expect(little.waitUntil).toBeGreaterThan(0n);
    expect(names(p)).toEqual(["fill"]);
    expect(names(p)).not.toContain("push HYPE"); // later: quotes get old
    const without = await think({ filler: undefined });
    expect(without.alerts.join()).toMatch(/no filler/);
    expect(names(without)).not.toContain("fill");
    // Nothing is bought for a list that is not ours.
    const other = await think({ exclude: [] });
    expect(other.alerts.join()).toMatch(/WRONG LIST/);
    expect(names(other)).not.toContain("fill");
    const shares = await balance(basket, operator);
    const before = await c.getBalance({ address: operator });
    await act({ ...p, steps: p.steps.filter((s) => s.name === "fill") });
    const gain = (await c.getBalance({ address: operator })) - before;
    console.log("bot's gain on the sale, HYPE wei", gain);
    expect(gain).toBeGreaterThanOrEqual(0n); // after gas
    expect(await balance(basket, operator)).toBe(shares); // none left over

    // Sending: only those still missing.
    p = await think();
    expect(names(p)).toContain("send shares");
    const old = await think({ exclude: [] });
    expect(names(old)).not.toContain("send shares");
    expect(old.alerts).toEqual([]); // too late to act: a note
    expect(old.notes.join()).toMatch(/WRONG LIST/);
    await act({ ...p, steps: p.steps.filter((s) => s.name === "send shares") });
    const [gotX, gotY] = [await balance(basket, x), await balance(basket, y)];
    expect(Number(gotX) / Number(gotY)).toBeCloseTo(2, 1);
    expect(await balance(basket, small)).toBe(0n);
    for (const a of crowd) expect(await balance(basket, a)).toBeGreaterThan(0n);
    expect(names(await think())).not.toContain("send shares");

    // The HYPE half. x never sends a transaction after the setup.
    const hype = await c.getBalance({ address: small });
    const hypeX = await c.getBalance({ address: x });
    for (let i = 0; i < 4; i++) {
      p = await think();
      await act({ ...p, steps: p.steps.filter((s) => ["distribute", "push HYPE"].includes(s.name)) });
      await later(3700);
    }
    expect(await c.getBalance({ address: x })).toBeGreaterThan(hypeX);
    expect(await c.getTransactionCount({ address: x })).toBe(nonce); // x only held
    expect(await c.getBalance({ address: small })).toBe(hype); // too little to push yet: it keeps adding up at Montra

    // A false list with a note that fits it is still noticed, because the bot uses its own settings.
    await send(team, pour, "0x", parseEther("1"));
    const bad = await makeList(c as unknown as PublicClient, { pour, fromBlock, exclude: [team, x], step: 5000n });
    await call(operator, "open", [BigInt(bad.round), BigInt(bad.periodStart), BigInt(bad.periodEnd), bad.root, BigInt(bad.totalWeight), BigInt(bad.minHolding), writeNote(fromBlock, [team, x])]);
    expect((await think()).alerts.join()).toMatch(/WRONG LIST/);
    await send(admin, pour, encodeFunctionData({ abi: parseAbi(["function cancel(uint256)"]), functionName: "cancel", args: [1n] }));
    expect(names(await think())).toContain("open");
  });
});
