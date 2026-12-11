import { describe, expect, it } from 'vitest';
import { depthPanel } from '../src/live/depth-panel.js';
import { exitDepth } from '../src/server/depth';

const part = (symbol: string, valueHype: number | null, takesHype: number | null, isHype = false, pools = [symbol]) => ({ symbol, valueHype, takesHype, isHype, pools });
const ready = (data: unknown) => ({ phase: 'ready', data, read: { block: '5', time: 1_800_000_000 }, old: false });

describe('how much of a basket could be sold at once', () => {
  it('is set by the part whose pool takes the fewest shares', () => {
    // A: 10 / 0.1 = 100 shares. B: 30 / 0.6 = 50 shares. A share is worth 0.7.
    const d = exitDepth([part('A', 0.1, 10), part('B', 0.6, 30)]);
    expect(d.thinnest).toBe('B');
    expect(d.shares).toBeCloseTo(50);
    expect(d.sharesHype).toBeCloseTo(35);
  });
  it('does not count HYPE itself as a pool', () => {
    const d = exitDepth([part('WHYPE', 5, null, true), part('A', 0.1, 10)]);
    expect(d.thinnest).toBe('A');
    expect(d.sharesHype).toBeCloseTo(510);
  });
  it('shows no limit when any part could not be measured or priced', () => {
    for (const bad of [part('B', 0.5, null), part('B', null, 10), part('B', 0, 10)]) {
      expect(exitDepth([part('A', 0.1, 10), bad])).toMatchObject({ thinnest: null, shares: null, sharesHype: null });
    }
  });
  it('gives no figure for the whole basket when parts sell through one pool', () => {
    const d = exitDepth([part('A', 0.1, 10, false, ['a', 'usdc']), part('B', 0.6, 30, false, ['b', 'usdc'])]);
    expect(d).toMatchObject({ thinnest: 'B', sharedPool: true, shares: null, sharesHype: null });
    const html = depthPanel(ready(d), '/u');
    expect(html).toMatch(/same pool/);
    expect(html).toMatch(/thinnest part is B/);
    expect(html).not.toMatch(/shares \(/);
  });
  it('is zero when a pool takes nothing near its price', () => {
    expect(exitDepth([part('A', 0.1, 0)])).toMatchObject({ thinnest: 'A', shares: 0, sharesHype: 0 });
  });
});

describe('the exit depth panel', () => {
  const data = exitDepth([part('A', 0.1, 10), part('B', 0.6, 30)]);
  it('names each part, the thinnest one, and says what it is not', () => {
    const html = depthPanel(ready(data), '/api/depth/x');
    expect(html).toContain('Exit <em class="italic">depth</em>');
    expect(html).toMatch(/A<[\s\S]*10 HYPE/);
    expect(html).toMatch(/thinnest part is B/);
    expect(html).toMatch(/not financial advice/i);
    expect(html).toMatch(/You can lose money/);
    expect(html).toMatch(/Krater offers no lending/);
    expect(html).not.toMatch(/safe|guaranteed|risk-free/i);
  });
  it('says what the figure is: money lost against the pool price, from a quote', () => {
    const html = depthPanel(ready(data), '/u');
    expect(html).toMatch(/5% less than/);
    expect(html).not.toMatch(/price moves/);
    expect(html).toMatch(/quote, not a test sale/);
    expect(html).toMatch(/redeemed/);
    expect(html).toMatch(/not reviewed/);
    expect(html).not.toMatch(/up to an hour old/);
  });
  it('shows a first reading that is still running as measuring, not as failed', () => {
    expect(depthPanel({ phase: 'failed', message: 'still being read, try again shortly' }, '/u')).toMatch(/Measuring/);
  });
  it('shows no limit, and says so, when a part is unmeasured', () => {
    const html = depthPanel(ready(exitDepth([part('A', 0.1, null)])), '/api/depth/x');
    expect(html).toContain('not measured');
    expect(html).toMatch(/no limit is shown/);
  });
  it('says so while measuring and when it failed, with no figures', () => {
    expect(depthPanel({ phase: 'loading' }, '/api/depth/x')).toMatch(/Measuring/);
    const failed = depthPanel({ phase: 'failed', message: '<b>node down</b>' }, '/api/depth/x');
    expect(failed).toMatch(/could not be measured/);
    expect(failed).not.toContain('<b>node');
  });
  it('rounds down, so it never claims more than was measured', () => {
    const html = depthPanel(ready(exitDepth([part('A', 0.1549, 18.4169)])), '/u');
    expect(html).toMatch(/18 HYPE/);
    expect(html).toMatch(/about 110 shares \(about 18 HYPE/);
    expect(depthPanel(ready(exitDepth([part('A', 1, 0.0567)])), '/u')).toMatch(/0\.056 HYPE/);
  });
  it('escapes token names', () => {
    expect(depthPanel(ready(exitDepth([part('<img>', 1, 1)])), '/u')).not.toContain('<img>');
  });
});
