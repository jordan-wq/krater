import { encodeFunctionData, type Address, type PublicClient } from "viem";
import { describe, expect, it } from "vitest";
import { makeList } from "../src/holders-cli.js";
import { on, setup, tokenAbi } from "./pour-setup.js";

describe.skipIf(!on)("holder list against a fork", () => {
  it("the contract accepts the list this package makes", { timeout: 300_000 }, async () => {
    const { c, send, call, move, team, operator, x, y, small, pour, token, basket, fromBlock } = await setup(0, 500n * 10n ** 18n, 5n * 10n ** 18n);
    const all = await c.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [team] });
    await move(team, x, all / 2n);
    await move(team, basket, all / 100n); // a basket holding KRATER must not be on the list
    await move(team, small, 9_000n * 10n ** 18n); // under the minimum of 10,000
    await c.increaseTime({ seconds: 3600 });
    await move(x, y, all / 4n);
    await c.increaseTime({ seconds: 3600 });
    await c.mine({ blocks: 1 });

    // The shares Montra locks in every basket belong to 0xdead: enough for a test sale on a fork.
    const dead = "0x000000000000000000000000000000000000dEaD" as Address;
    await c.setBalance({ address: dead, value: 10n ** 20n });
    const lot = 10n ** 14n; // the first price above is far too high, so that this little is enough for a list
    await send(dead, basket, encodeFunctionData({ abi: tokenAbi, functionName: "approve", args: [pour, lot] }));
    await call(operator, "startSale", []);
    await call(dead, "sell", [0n, lot]);

    const args = { pour, fromBlock, exclude: [team], step: 5000n };
    const list = await makeList(c as unknown as PublicClient, args);
    expect(list.holders.map((h) => h.address.toLowerCase()).sort()).toEqual([x, y].map((a) => a.toLowerCase()).sort());
    expect(list.excluded.map((e) => e.why)).toEqual(expect.arrayContaining(["tokens in pools", "a Montra basket", "named with --exclude"]));
    const w = (a: Address) => Number(list.holders.find((h) => h.address.toLowerCase() === a.toLowerCase())!.weight);
    expect(w(x) / w(y)).toBeCloseTo(3, 1); // twice as much for half the time, then the same

    await call(operator, "open", [BigInt(list.round), BigInt(list.periodStart), BigInt(list.periodEnd), list.root, BigInt(list.totalWeight), BigInt(list.minHolding), "test"]);
    const again = await makeList(c as unknown as PublicClient, { ...args, round: 0n });
    expect(again.matchesChain).toBe(true);
    expect(again.root).toBe(list.root);
    expect((await makeList(c as unknown as PublicClient, { ...args, round: 0n, exclude: [] })).matchesChain).toBe(false);

    await c.increaseTime({ seconds: 3700 });
    await call(team, "send", [0n, list.holders.map((h) => h.address), list.holders.map((h) => BigInt(h.weight)), list.holders.map((h) => h.proof)]);
    const got = await Promise.all([x, y].map((a) => c.readContract({ address: basket, abi: tokenAbi, functionName: "balanceOf", args: [a] })));
    expect(got[0]! + got[1]!).toBeGreaterThanOrEqual(lot - 2n);
    expect(Number(got[0]) / Number(got[1])).toBeCloseTo(3, 1);
  });
});
