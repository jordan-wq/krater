// How it works: /how-it-works
import { renderStateBadge } from '../shared/cards';
import { state } from '../shared/state';
import { renderVesselSVG } from '../shared/vessel';

export function renderHowItWorksView() {
  const chapters = [
    {
      id: 'launch', num: '01', title: 'Launch',
      fill: 10, vState: 'filling', eruptHour: 0,
      vesselCaption: 'Seed: 4+ HYPE · Half to basket, half to locked pool',
      body: 'A creator picks a token name, a basket mix (their token, HYPE, and optional stock tokens), and a seed of at least 4 HYPE. All in one transaction, half the seed fills the basket and half locks into the basket’s trading pool. The creator receives zero tokens from the launch itself.'
    },
    {
      id: 'trade', num: '02', title: 'Trade',
      fill: 42, vState: 'filling', eruptHour: 0,
      vesselCaption: 'Example: 4.2 of 10 HYPE · Fees flowing from Montra trades',
      body: 'People buy and sell the token on Montra. Every trade pays the fixed trading fee chosen at launch (1%, 2%, 3%, or 5%). '
    },
    {
      id: 'fill', num: '03', title: 'Fill',
      fill: 82, vState: 'filling', eruptHour: 0,
      vesselCaption: 'Example: 8.2 of 10 HYPE · 60% holders, 40% krater',
      body: 'After Montra takes its 20% share of the fee, 60% goes straight to token holders to claim anytime, and 40% pours into the krater vessel. Neither Krater nor the creator takes a cut.'
    },
    {
      id: 'erupt', num: '04', title: 'Erupt',
      fill: 100, vState: 'full', eruptHour: 0,
      vesselCaption: 'Example: 10.0 of 10 HYPE · Ready to erupt over 24h+',
      body: 'The krater is full when it holds half of what the launch seed was (10 HYPE in this example). Anyone can then start an eruption. Instead of dumping everything in one block, the contract pays out slowly, over about a day or longer, checking recent price readings before each slice.'
    },
    {
      id: 'feed', num: '05', title: 'Feed',
      fill: 100, vState: 'erupting', eruptHour: 10,
      vesselCaption: 'Example: Hour 10 of 24 · Feed stream buying basket assets',
      body: 'Half of every eruption is FEED. It buys more of the underlying assets directly into the basket without minting new basket shares—so every existing share holds slightly more of the underlying mix.'
    },
    {
      id: 'deepen', num: '06', title: 'Deepen',
      fill: 100, vState: 'erupting', eruptHour: 20,
      vesselCaption: 'Example: Hour 20 of 24 · Deepen stream locking pool liquidity',
      body: 'The other half is DEEPEN. It adds permanent liquidity to the basket’s trading pool. Over time, repeated eruptions make the basket easier to trade with less slippage.'
    }
  ];

  const activeCh = chapters[state.howStep] || chapters[0];

  const permissions = [
    { action: 'Launch a token + basket', creator: 'Yes', team: 'Yes (same as anyone)', holders: 'Yes', anyone: 'Yes' },
    { action: 'Withdraw locked pool liquidity', creator: 'No', team: 'No', holders: 'No', anyone: 'No' },
    { action: 'Change fee split or raise fee', creator: 'No', team: 'No', holders: 'No', anyone: 'No' },
    { action: 'Claim 60% holder fee share', creator: 'Only if holding', team: 'Only if holding', holders: 'Yes', anyone: 'No' },
    { action: 'Trigger eruption when vessel is full', creator: 'Yes', team: 'Yes', holders: 'Yes', anyone: 'Yes' },
    { action: 'Pause, upgrade, or freeze the launch contracts', creator: 'No', team: 'No (ownerless)', holders: 'No', anyone: 'No' }
  ];

  const glossary = [
    { term: 'Krater', def: 'The ownerless smart contract pot that collects 40% of post-Montra trading fees until it holds half the launch seed and can erupt.' },
    { term: 'Seed', def: 'The HYPE put in at launch (minimum 4 HYPE). Half buys the initial basket holdings and half locks into the trading pool.' },
    { term: 'Basket share', def: 'A token representing a proportional slice of everything held inside the basket (the new token, HYPE, and any stock tokens).' },
    { term: 'Real value vs. pool price', def: 'Real value is what the assets inside one share are worth right now. Pool price is what the basket’s pool charges right now.' },
    { term: 'Feed', def: 'Half of each eruption. Buys more tokens into the basket without creating new shares.' },
    { term: 'Deepen', def: 'The other half of each eruption. Adds permanent liquidity to the basket’s trading pool.' },
    { term: 'Locked liquidity', def: 'Pool liquidity held by the contract with no withdrawal function. Its HYPE value still moves with market prices.' },
    { term: 'Price recorder', def: 'A wallet that records prices on-chain. Krater needs readings in at least 4 of the last 6 ten-minute periods. At least two independent recorders must run before open launches start.' },
    { term: 'Stock token', def: 'A third-party token tracking a stock or index (like EQTSLA or wSPYx). It is not the real stock, and its issuer can freeze it.' }
  ];

  return `
      <div class="space-y-14">
        <!-- Header -->
        <section class="max-w-2xl space-y-3">
          <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">How <em class="italic">open launches</em> work</h1>
          <p class="text-base text-parchment/80 leading-relaxed">
            <strong class="text-mint">Coming soon.</strong> Click or step through each stage to watch the Vessel move from launch seed to 24-hour eruption.
          </p>
        </section>

        <!-- Scrolling Story with Pinned Vessel -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <!-- Pinned Vessel Panel -->
          <div class="lg:col-span-5 lg:sticky lg:top-28 card-surface p-6 flex flex-col items-center gap-4">
            <div class="w-full flex items-center justify-between">
              <span class="font-display italic text-sm text-ash">Stage ${activeCh.num} of 06</span>
              ${renderStateBadge(activeCh.vState, activeCh.eruptHour)}
            </div>
            <div class="w-full max-w-[300px] sm:max-w-[340px] [&>svg]:w-full [&>svg]:h-auto">
              ${renderVesselSVG({ fillPct: activeCh.fill, state: activeCh.vState, size: 420, eruptHour: activeCh.eruptHour })}
            </div>
            <div class="w-full bg-obsidian/70 rounded-lg p-3.5 border border-ash/20 space-y-1 text-center">
              <div class="font-display text-xl font-normal text-parchment">${activeCh.title}</div>
              <div class="tnum text-xs text-mint">${activeCh.vesselCaption}</div>
            </div>
            <div class="w-full flex gap-2">
              <button type="button" id="how-prev-btn" ${state.howStep === 0 ? 'disabled' : ''} class="flex-1 h-10 rounded-lg bg-obsidian border border-ash/30 text-xs font-medium text-parchment disabled:opacity-40">Previous</button>
              <button type="button" id="how-next-btn" ${state.howStep === chapters.length - 1 ? 'disabled' : ''} class="flex-1 h-10 rounded-lg bg-accent text-obsidian font-semibold text-xs disabled:opacity-40">Next stage</button>
            </div>
          </div>

          <!-- 6 Story Chapters -->
          <div class="lg:col-span-7 space-y-4">
            ${chapters.map((ch, idx) => `
              <button type="button" data-how-step="${idx}" class="w-full text-left card-surface-interactive p-5 sm:p-6 space-y-2 ${state.howStep === idx ? 'border-mint/55' : ''}">
                <div class="flex items-baseline gap-3">
                  <span class="font-display italic text-xl ${state.howStep === idx ? 'text-accent' : 'text-ash'}">${ch.num}</span>
                  <h2 class="font-display text-2xl font-normal text-parchment">${ch.title}</h2>
                </div>
                <p class="text-sm text-parchment/85 leading-relaxed">${ch.body}</p>
              </button>
            `).join('')}
          </div>
        </section>

        <div class="greek-key-divider" aria-hidden="true"></div>

        <!-- Who can do what -->
        <section class="space-y-4" aria-labelledby="how-perms-heading">
          <div>
            <h2 id="how-perms-heading" class="font-display text-3xl sm:text-4xl font-normal text-parchment">Who can do <em class="italic">what</em></h2>
            <p class="text-sm text-ash mt-1">For open launches. Their contracts have no owner key, and nobody can change the rules after a launch.</p>
          </div>
          <div class="card-surface overflow-x-auto">
            <table class="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr class="border-b border-ash/20 text-ash">
                  <th class="py-3.5 px-5">Action</th>
                  <th class="py-3.5 px-3">Creator</th>
                  <th class="py-3.5 px-3">Krater team</th>
                  <th class="py-3.5 px-3">Holders</th>
                  <th class="py-3.5 px-5">Anyone</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15">
                ${permissions.map(p => {
                const fmt = val => `<span class="${val.startsWith('Yes') ? 'text-mint font-medium' : val.startsWith('No') ? 'text-ash' : 'text-parchment'}">${val}</span>`;
                return `
                    <tr>
                      <td class="py-3.5 px-5 font-medium text-parchment">${p.action}</td>
                      <td class="py-3.5 px-3">${fmt(p.creator)}</td>
                      <td class="py-3.5 px-3">${fmt(p.team)}</td>
                      <td class="py-3.5 px-3">${fmt(p.holders)}</td>
                      <td class="py-3.5 px-5">${fmt(p.anyone)}</td>
                    </tr>
                  `;
              }).join('')}
              </tbody>
            </table>
          </div>
        </section>

        <!-- Plain-English Glossary -->
        <section class="space-y-4" aria-labelledby="how-glossary-heading">
          <h2 id="how-glossary-heading" class="font-display text-3xl sm:text-4xl font-normal text-parchment">Plain-English <em class="italic">glossary</em></h2>
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            ${glossary.map(g => `
              <div class="card-surface p-5 space-y-1.5">
                <h3 class="font-display text-lg font-normal text-parchment">${g.term}</h3>
                <p class="text-xs sm:text-sm text-ash leading-relaxed">${g.def}</p>
              </div>
            `).join('')}
          </div>
        </section>
      </div>
    `;
}

export function bindHowItWorks({ mainEl, renderApp }) {
  // Round 3: How It Works controls
  mainEl.querySelectorAll('[data-how-step]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.howStep = Number(btn.dataset.howStep);
      renderApp();
    });
  });
  const howPrev = document.getElementById('how-prev-btn');
  if (howPrev) howPrev.addEventListener('click', () => { state.howStep = Math.max(0, state.howStep - 1); renderApp(); });
  const howNext = document.getElementById('how-next-btn');
  if (howNext) howNext.addEventListener('click', () => { state.howStep = Math.min(5, state.howStep + 1); renderApp(); });
}
