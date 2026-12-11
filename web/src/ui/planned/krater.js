// Home and Docs: everything about the KRATER token. On or off: `showKrater` in src/site.js.
// KRATER does not exist yet: the page says its launch is coming soon (founder, 2026-12-11). Every line must stay true.
// Keep every word about KRATER in this file.
// No buy button, no date, no address except `kraterAddress` in src/site.js. How it works: docs/adr/0008-split-and-fast-buying.md.
import { SITE } from '../../site';
import { SAMPLE } from '../shared/tags';

const address = /^0x[0-9a-fA-F]{40}$/.test(SITE.kraterAddress) ? SITE.kraterAddress : '';
const num = (n, digits = 2) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** A purchase of basket shares needs this much HYPE (ADR 0008). */
const LEAST = 0.1;
const risk = 'Less trading means less, and it can be nothing. Basket shares can lose value.';

// ------------------------------------------------------------------ hold

const step = (n, title, body) => `
  <article class="panel flow-node" role="listitem">
    <div class="flow-top"><span class="flow-step-num">0${n}</span></div>
    <h3>${title}</h3>
    ${body}
  </article>`;

const hold = () => `
  <section id="hold" class="wrap section" aria-labelledby="hold-title">
    <div class="head">
      <h2 id="hold-title">You hold. That is all you&nbsp;do.</h2>
      <p>Wallets that hold at least 100,000 KRATER on average are sent basket shares, about once a day, with the gas covered from the fees. No staking, no swapping, no claiming of shares.</p>
    </div>
    <div class="flow-grid" role="list" aria-label="How holding KRATER works">
      ${step(1, 'Trades pay a fee', '<p>KRATER trades on Montra. Every buy or sell pays a fee, and those fees arrive in HYPE. No trades, no fees.</p>')}
      ${step(2, 'Buys every 25 minutes', `
        <p>Baskets need at least ${LEAST} HYPE waiting. With less, buying waits longer.</p>
        <div class="flow-branches">
          <div class="flow-branch flow-branch-shares"><strong class="c-shares">80% → Composite buys</strong><div>Buys Season 1 basket shares for qualifying holders.</div></div>
          <div class="flow-branch flow-branch-hype"><strong class="c-hype">10% → Buy back &amp; burn</strong><div>Buys KRATER from its pool and burns it. 9% team, 1% gas.</div></div>
        </div>`)}
      ${step(3, 'A daily list &amp; 12h check', '<p>About once a day a public list records who held KRATER, how much and for how long. Anyone gets 12 hours to check it.</p>')}
      ${step(4, 'Lands in your wallet', '<p>Then the shares go straight to holders, and the 1% gas slice pays for sending them. If buying stands still for two weeks, the waiting HYPE can go to KRATER holders instead.</p>')}
    </div>
    <p class="risk flow-risk">${risk} Shares go only to wallets that held at least 100,000 KRATER on average since the last list.</p>
  </section>
`;

// ------------------------------------------------------------------ fees

// KraterPour accepts no other split (founder, 2026-12-08).
const SPLIT = [
  { id: 'composites', pct: 80, title: 'Composite buys', color: '#6EF2C4',
    text: 'Buys shares of the Season 1 basket and sends them to qualifying holders. HYPE that finds no shares at a fair price is offered again 25 minutes later.' },
  { id: 'burn', pct: 10, title: 'Buy back & burn', color: '#7DB7F0',
    text: 'Buys KRATER from its Montra pool in small amounts and burns it, so fewer exist. That is no promise about the price.' },
  { id: 'team', pct: 9, title: 'Team', color: '#8C9690',
    text: 'Pays for building and running Krater. Team wallets are left out of the share payouts.' },
  { id: 'gas', pct: 1, title: 'Gas', color: '#E2A84B',
    text: 'Covers the gas for sending shares straight to holder wallets, so nobody has to claim them.' },
];
const ROUND = { start: 2, max: 10 };
const esc = (s) => s.replace('&', '&amp;');
const part = (pct) => `<span data-amount="${pct}">${num((ROUND.start * pct) / 100)} HYPE</span>`;

const fees = () => `
  <section id="fees" class="wrap section fees" aria-labelledby="fees-title">
    <div class="panel fee-instrument">
      <div class="fee-top"><span class="label">Fee split</span>${SAMPLE}</div>
      <div class="fee-stack">
        ${SPLIT.map((p, i) => `
          <button type="button" class="fee-bar${i === 0 ? ' on' : ''}" data-part="${p.id}" aria-pressed="${i === 0}" style="--c:${p.color};--w:${p.pct}%">
            <span class="f-pct">${p.pct}%</span><span class="f-name">${esc(p.title)}</span><span class="f-val">${part(p.pct)}</span>
          </button>`).join('')}
      </div>
      <p class="caption">Select any bar to inspect how that share works.</p>
    </div>
    <div class="fees-text">
      <h2 id="fees-title">Where the fees&nbsp;go.</h2>
      <p>Montra takes its part up front. The rest is split four ways.</p>
      <ul class="parts">${SPLIT.map((p, i) => `
        <li style="--c:${p.color}"><button type="button" data-part="${p.id}" aria-expanded="${i === 0}" aria-controls="part-${p.id}">
          <span class="pct">${p.pct}%</span><span class="p-title">${esc(p.title)}</span><span class="amount">${part(p.pct)}</span></button>
          <div class="part-text" id="part-${p.id}"${i === 0 ? '' : ' data-closed'}><p>${p.text}</p></div></li>`).join('')}
      </ul>
      <div class="round">
        <label for="round-size">An example ${SAMPLE} <output id="round-out" for="round-size">${num(ROUND.start, 1)} HYPE of fees</output></label>
        <input id="round-size" type="range" min="0" max="${ROUND.max}" step="0.1" value="${ROUND.start}" aria-describedby="round-note" />
        <p id="round-note" aria-live="polite">This is an example, not a forecast.</p>
      </div>
      <p class="risk">${risk}</p>
    </div>
  </section>
`;

function bindFees(sec) {
  const buttons = [...sec.querySelectorAll('[data-part]')];
  const pick = (id) => {
    for (const b of buttons) {
      const on = b.dataset.part === id;
      if (b.classList.contains('fee-bar')) {
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on);
      } else {
        b.setAttribute('aria-expanded', on);
        sec.querySelector(`#part-${b.dataset.part}`).toggleAttribute('data-closed', !on);
      }
    }
  };
  buttons.forEach((b) => b.addEventListener('click', () => pick(b.dataset.part)));

  const range = sec.querySelector('#round-size');
  const out = sec.querySelector('#round-out');
  const note = sec.querySelector('#round-note');
  const update = () => {
    const v = Number(range.value);
    range.style.setProperty('--fill', `${(v / ROUND.max) * 100}%`);
    out.textContent = `${num(v, 1)} HYPE of fees`;
    range.setAttribute('aria-valuetext', out.textContent);
    sec.querySelectorAll('[data-amount]').forEach((a) => { a.textContent = `${num((v * a.dataset.amount) / 100)} HYPE`; });
    note.textContent = v === 0 ? 'No trading, so there is nothing to split.'
      : (v * SPLIT[0].pct) / 100 < LEAST ? `Too little for composite buys yet. That part waits until it reaches ${LEAST} HYPE.`
      : 'This is an example, not a forecast.';
  };
  range.addEventListener('input', update);
  update();
}

// ------------------------------------------------------------------ seasons

const SEASONS = [
  { name: 'Example season A', inside: [['Token A', 45], ['Token B', 35], ['Token C', 20]] },
  { name: 'Example season B', inside: [['Token D', 40], ['Token B', 25], ['Token E', 35]] },
];
const COLORS = { 'Token A': '#7DB7F0', 'Token B': '#6EF2C4', 'Token C': '#F3ECE0', 'Token D': '#E2A84B', 'Token E': '#2E8F76' };
const CHOICES = [
  ['keep', 'Keep', 'Your old shares stay yours. Each one still holds the same tokens.'],
  ['cash', 'Cash out', 'Sell the shares, or redeem them for the tokens inside. Fees and price moves apply.'],
  ['convert', 'Convert', 'Cash out and buy the new basket in one go. You pay fees on the way out and on the way in.'],
];
const layers = (inside) => inside.map(([n, w]) => `<div class="chamber-layer" style="height:${w}%;background:${COLORS[n]}"></div>`).join('');
const tokens = (inside) => inside.map(([n, w]) => `<li><i style="background:${COLORS[n]}"></i>${n} <span>${w}%</span></li>`).join('');

const seasons = () => `
  <section id="seasons" class="wrap section seasons" aria-labelledby="seasons-title">
    <div class="seasons-intro">
      <h2 id="seasons-title">The rules stay.<br>The basket changes.</h2>
      <p>It starts with Season 1. About every two weeks a new basket takes over. Each new one is public for at least 7 days before it is used.</p>
      <button class="btn" type="button" id="season-swap">Change the season</button>
    </div>
    <fieldset class="choices"><legend>What do you do with your old shares?</legend>
      ${CHOICES.map(([id, label, text], i) => `<label><input type="radio" name="season-choice" value="${id}"${i === 0 ? ' checked' : ''}><span class="c-label">${label}</span><span class="c-text">${text}</span></label>`).join('')}
    </fieldset>
    <div class="seasons-chambers">
      <figure class="panel chamber-card cup-now">
        <div class="chamber-head"><span class="label">Basket in use</span>${SAMPLE}</div>
        <div class="chamber-glass"><div class="chamber-liquid">${layers(SEASONS[0].inside)}</div></div>
        <figcaption class="chamber-meta"><strong id="season-name">${SEASONS[0].name}</strong><ul id="season-list">${tokens(SEASONS[0].inside)}</ul></figcaption>
      </figure>
      <figure class="panel chamber-card cup-old drained">
        <div class="chamber-head"><span class="label">Old shares</span>${SAMPLE}</div>
        <div class="chamber-glass"><div class="chamber-liquid">${layers(SEASONS[0].inside)}</div></div>
        <figcaption class="chamber-meta"><strong>Your old shares</strong><p id="old-state" aria-live="polite">None yet. Change the season to see them.</p></figcaption>
      </figure>
    </div>
  </section>
`;

const OLD_WORDS = { keep: 'Still the same tokens as before.', cash: 'Gone. You have what they sold for, or the tokens.', convert: 'Now shares of the new basket, less fees.' };

function bindSeasons(sec, moving) {
  const now = sec.querySelector('.cup-now');
  const old = sec.querySelector('.cup-old');
  const text = sec.querySelector('#old-state');
  const timers = new Set();
  const later = (fn, ms) => {
    if (!moving) return fn();
    const t = setTimeout(() => { timers.delete(t); fn(); }, ms);
    timers.add(t);
  };
  let at = 0;
  let busy = false;
  let changed = false;
  const fill = (cup, inside) => { cup.querySelector('.chamber-liquid').innerHTML = layers(inside); };
  const choice = () => sec.querySelector('input:checked').value;
  const apply = () => {
    if (!changed) return;
    const picked = choice();
    old.classList.toggle('drained', picked !== 'keep');
    if (picked === 'keep') fill(old, SEASONS[1 - at].inside);
    if (picked === 'convert') later(() => {
      if (choice() !== 'convert' || busy) return;
      fill(old, SEASONS[at].inside);
      old.classList.remove('drained');
    }, 750);
    text.textContent = OLD_WORDS[picked];
  };
  sec.querySelectorAll('input').forEach((r) => r.addEventListener('change', () => { if (!busy) apply(); }));
  sec.querySelector('#season-swap').addEventListener('click', () => {
    if (busy) return;
    busy = true;
    const before = SEASONS[at];
    at = 1 - at;
    const after = SEASONS[at];
    now.classList.add('drained');
    old.classList.add('drained');
    later(() => {
      changed = true;
      fill(old, before.inside);
      fill(now, after.inside);
      sec.querySelector('#season-name').textContent = after.name;
      sec.querySelector('#season-list').innerHTML = tokens(after.inside);
      text.textContent = OLD_WORDS.keep;
      void now.getBoundingClientRect();
      now.classList.remove('drained');
      old.classList.remove('drained');
    }, 750);
    later(() => { busy = false; if (choice() !== 'keep') apply(); }, 1550);
  });
  return () => timers.forEach(clearTimeout);
}

// ------------------------------------------------------------------ for home.js and roadmap.js

export default {
  nav: [['hold', 'Just hold'], ['fees', 'Fees'], ['seasons', 'Seasons']],
  title: ['Just hold.', 'The basket <em>comes</em> to you.'],
  heroTag: '<a class="tag tag-soon tag-large" href="#hold">KRATER launch · Coming soon</a>',
  // For "How it is built" on Home. Sources: docs/KRATER.md, docs/adr/0007-krater-pour.md, docs/adr/0008-split-and-fast-buying.md.
  build: {
    card: `
      <article class="panel build-card">
        <p class="when"><span class="tag tag-built">Built and tested · Not launched</span></p>
        <h3>KRATER’s contracts</h3>
        <ul>
          <li><b>KraterPour</b> takes in the 80%, offers it for basket shares about every 25 minutes, and runs the daily holder list with its 12-hour check.</li>
          <li><b>KraterBurn</b> buys KRATER from its Montra pool in small amounts and burns it.</li>
          <li><b>KraterGas</b> pays the gas for sending shares to holders.</li>
          <li><b>PourFiller</b> makes basket shares with Montra’s mint and sells them to the pour.</li>
          <li>A holder-list tool, a practice-mode bot and a deploy script.</li>
        </ul>
        <p class="build-note">Tested on a local copy of Elysium, including tests that make things go wrong on purpose. The bot cannot send transactions yet, and nothing is deployed.</p>
      </article>`,
    parts: `
      <div><dt>Montra launches</dt><dd>KRATER will launch on Montra. Each trade pays a fee; Montra takes its part and KRATER’s contracts get the rest.</dd></div>
      <div><dt>Safe</dt><dd>The admin wallet in KRATER’s design. It needs 2 of 3 signers before it controls anything.</dd></div>`,
  },
  heroText: 'Every KRATER trade pays a fee. After Montra’s part, 80% buys basket shares for holders and 10% buys back and burns KRATER.',
  risk,
  render: () => hold() + fees() + seasons(),
  roadmap: {
    now: ['First · Season 1', 'KRATER &amp; Season 1 basket', 'KRATER launches on Montra. Its trading fees buy Season 1 basket shares for holders.'],
    then: ['Then · Season 2', 'The next basket', 'About every two weeks a new basket takes over. Each one is public for at least 7 days before it starts.'],
  },
  checkRow: `<div><dt>KRATER</dt><dd>The token. A KRATER with any other address is not ours.</dd><dd class="addr">${address
    ? `<code>${address}</code>`
    : 'No address is published yet. Anything sold as KRATER before it is shown here is not ours.'}</dd></div>`,
  contract: { name: 'KRATER token', addr: address || 'Not published yet' },
  faq: [
    { q: 'What is KRATER?', a: 'A token that trades on Montra. After Montra’s part, 80% of its trading fees buys basket shares for wallets that hold at least 100,000 KRATER on average, 10% buys back and burns KRATER, 9% goes to the team and 1% pays for gas. Less trading means less, and it can be nothing.' },
    { q: 'What do I have to do to get basket shares?', a: 'Hold KRATER. Shares go to wallets that held at least 100,000 KRATER on average since the last list, and a list is made about once a day. There is nothing to stake or claim.' },
  ],
  trust: `
    <div class="trust"><h3>What you have to trust</h3>
      <p><b>The list.</b> For basket shares, our bot writes the list of who held KRATER. The contract cannot tell a right list from a wrong one, and a wrong one could send shares to the wrong wallets. So every list is public for 12 hours before any share is sent. We can cancel a wrong one in that time, and we want other people to check it too.</p>
      <p><b>Us.</b> The team’s admin wallet can name a new bot after 3 public days, and so a list that pays itself. Everyone can see it, but the contract does not stop it. The admin also picks each basket and its first price.</p>
      <p><b>The code.</b> It cannot be changed once it runs, so a mistake stays. It has had no outside audit.</p></div>`,
  /** Returns what to call when leaving the page. */
  bind(root, moving) {
    bindFees(root.querySelector('#fees'));
    return bindSeasons(root.querySelector('#seasons'), moving);
  },
};
