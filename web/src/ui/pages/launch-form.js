// Launch form: /launch
import { sampleTag } from '../../live/html';
import { SITE } from '../../site';
import { SHOW_DEV_TOOLS } from '../dev-only';
import { AVAILABLE_TOKENS, KRATERS } from '../sample-data';
import { renderStateBadge, renderWeightBar } from '../shared/cards';
import { showToast } from '../shared/popups';
import { state } from '../shared/state';
import { esc, escapedLaunch } from '../shared/text';
import { renderVesselSVG } from '../shared/vessel';

const LAUNCH_FAILURE_INFO = {
  readings: {
    title: 'Not enough price readings yet',
    detail: 'Only 2 of the last 6 ten-minute periods have price readings for EQTSLA. Krater needs at least 4 of 6 before launching a basket.',
    next: 'Wait 10 to 20 minutes for recorders to post fresh readings, or remove EQTSLA from your basket.'
  },
  price: {
    title: 'Price moved during launch',
    detail: 'One of the basket tokens moved more than your 2.0% price limit while your transaction was waiting to confirm.',
    next: 'Review the updated share quote in Step 6 and submit the launch again.'
  },
  thin: {
    title: 'Pool too thin for this mix',
    detail: 'The KNTQ pool does not have enough depth right now to fill 25% of your basket without heavy slippage.',
    next: 'Lower that token weight to 5–10%, remove it from the basket, or reduce your HYPE seed.'
  },
  seed: {
    title: 'Seed too large for this mix',
    detail: 'A first buy this large pushes the new token’s price up too far for the basket’s pool.',
    next: 'Lower your HYPE seed, or give the new token a smaller part of the basket.'
  },
  smart_wallet: {
    title: 'Smart wallet not supported',
    detail: 'Your connected address is a contract wallet. This version of Krater only supports standard externally owned (EOA) wallets for launches.',
    next: 'Switch to a standard EOA wallet, move your seed HYPE there, and try again.'
  },
  blocked: {
    title: 'Next basket address blocked',
    detail: 'Someone already opened a pool for the next basket address at a bad price.',
    next: 'Try again and skip past the blocked address. The launch can skip up to 32, and each one costs more gas.'
  }
};

function getLaunchWeightsArray() {
  const L = state.launch;
  const sym = esc((L.symbol || 'NEW').trim().toUpperCase().slice(0, 8) || 'NEW');
  const list = [
    { sym, pct: L.newTokenPct, color: '#7DB7F0' },
    { sym: 'HYPE', pct: L.hypePct, color: '#8C9690' }
  ];
  L.extras.forEach(ex => {
    const meta = AVAILABLE_TOKENS.find(t => t.sym === ex.sym);
    list.push({ sym: ex.sym, pct: ex.pct, color: meta ? meta.color : '#6EF2C4' });
  });
  return list;
}

function rebalanceLaunchWeights(changedKey, newVal) {
  const L = state.launch;
  if (changedKey === 'newToken') {
    const clamped = Math.max(20, Math.min(50, newVal));
    const maxAllowed = 100 - 10 - (L.extras.length * 5);
    L.newTokenPct = Math.min(clamped, maxAllowed);
  } else if (changedKey === 'hype') {
    const maxAllowed = 100 - L.newTokenPct - (L.extras.length * 5);
    L.hypePct = Math.max(10, Math.min(maxAllowed, newVal));
  } else {
    const idx = L.extras.findIndex(e => e.sym === changedKey);
    if (idx >= 0) {
      const othersMin = (L.extras.length - 1) * 5;
      const maxAllowed = 100 - L.newTokenPct - 10 - othersMin;
      L.extras[idx].pct = Math.max(5, Math.min(maxAllowed, newVal));
    }
  }

  // Rebalance so total === 100 while respecting minimums
  let total = L.newTokenPct + L.hypePct + L.extras.reduce((s, e) => s + e.pct, 0);
  let diff = 100 - total;

  // First adjust HYPE if changedKey !== 'hype'
  if (diff !== 0 && changedKey !== 'hype') {
    const nextHype = Math.max(10, L.hypePct + diff);
    diff -= (nextHype - L.hypePct);
    L.hypePct = nextHype;
  }
  // Next adjust extras (other than changedKey)
  if (diff !== 0) {
    for (let i = 0; i < L.extras.length && diff !== 0; i++) {
      if (L.extras[i].sym === changedKey) continue;
      const nextP = Math.max(5, L.extras[i].pct + diff);
      diff -= (nextP - L.extras[i].pct);
      L.extras[i].pct = nextP;
    }
  }
  // Finally adjust newTokenPct if still off
  if (diff !== 0 && changedKey !== 'newToken') {
    const nextN = Math.max(20, Math.min(50, L.newTokenPct + diff));
    diff -= (nextN - L.newTokenPct);
    L.newTokenPct = nextN;
  }
}

function applyStarterPack(packId) {
  const L = state.launch;
  L.pack = packId;
  if (packId === 'elon') {
    L.newTokenPct = 30;
    L.hypePct = 20;
    L.extras = [
      { sym: 'EQTSLA', pct: 25 },
      { sym: 'EQSPCX', pct: 25 }
    ];
  } else if (packId === 'megacap') {
    L.newTokenPct = 25;
    L.hypePct = 15;
    L.extras = [
      { sym: 'wNVDAx', pct: 20 },
      { sym: 'wSPYx', pct: 20 },
      { sym: 'wQQQx', pct: 20 }
    ];
  } else if (packId === 'simple') {
    L.newTokenPct = 40;
    L.hypePct = 60;
    L.extras = [];
  }
}

export function renderLaunchView() {
  const L = escapedLaunch();
  const weights = getLaunchWeightsArray();
  const totalWeight = weights.reduce((s, w) => s + w.pct, 0);
  const seedNum = Number(L.seedHype) || 0;
  const halfSeed = seedNum / 2;
  const seedValid = seedNum >= 4;
  const allChecked = L.checks.c1 && L.checks.c2 && L.checks.c3;
  const canLaunch = seedValid && totalWeight === 100 && allChecked && L.name.trim() && L.symbol.trim() && L.basketName.trim();

  const feeTotal = L.feePct;
  const montraPart = feeTotal * 0.2;
  const afterMontra = feeTotal - montraPart;
  const holdersPart = afterMontra * 0.6;
  const feedPart = afterMontra * 0.2;
  const deepenPart = afterMontra * 0.2;

  // State preview switcher bar at top so reviewers can inspect progress, success, and all 6 failure states
  const stateBar = !SHOW_DEV_TOOLS ? '' : `
      <div class="card-surface p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div class="text-xs text-ash">Preview launch states:</div>
        <div class="flex flex-wrap gap-1.5">
          ${[
          { id: 'form', label: 'Form' },
          { id: 'progress', label: 'In progress' },
          { id: 'success', label: 'Success' },
          { id: 'error:readings', label: 'Fail: Price readings' },
          { id: 'error:price', label: 'Fail: Price moved' },
          { id: 'error:thin', label: 'Fail: Thin pool' },
          { id: 'error:seed', label: 'Fail: Seed too large' },
          { id: 'error:smart_wallet', label: 'Fail: Smart wallet' },
          { id: 'error:blocked', label: 'Fail: Address blocked' }
        ].map(btn => {
          const active = btn.id.startsWith('error:')
            ? (L.phase === 'error' && L.errorType === btn.id.split(':')[1])
            : L.phase === btn.id;
          return `<button type="button" data-launch-phase="${btn.id}" class="px-2.5 h-8 rounded-lg text-xs font-medium transition-colors ${active ? 'bg-accent text-obsidian font-semibold' : 'bg-obsidian border border-ash/25 text-ash hover:text-parchment'}">${btn.label}</button>`;
        }).join('')}
        </div>
      </div>
    `;

  if (L.phase === 'progress') {
    const steps = [
      { title: '1. Checking price readings', desc: 'Confirming 4 of last 6 periods for every asset in your basket.' },
      { title: '2. Creating token and basket', desc: `Deploying ${L.symbol.toUpperCase()} and ${L.basketName} in one transaction.` },
      { title: '3. Seeding basket and locking pool', desc: `Splitting ${seedNum.toFixed(2)} HYPE half to the basket and half to locked liquidity.` }
    ];
    return `
        <div class="space-y-6">
          ${stateBar}
          <div class="max-w-xl mx-auto card-surface p-8 space-y-6 text-center">
            <div class="flex justify-center">${renderVesselSVG({ fillPct: 48, state: 'filling', size: 96 })}</div>
            <div>
              <h1 class="font-display text-2xl font-normal">Launching ${L.name} (${L.symbol.toUpperCase()})</h1>
              <p class="text-sm text-ash mt-1">Example. No transaction is being sent.</p>
            </div>
            <div class="space-y-3 text-left">
              ${steps.map((st, idx) => `
                <div class="p-3.5 rounded-lg bg-obsidian border ${idx <= L.progressStep ? 'border-mint/45' : 'border-ash/20'} flex items-start gap-3">
                  <span class="w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${idx < L.progressStep ? 'bg-mint text-obsidian' : idx === L.progressStep ? 'bg-accent text-obsidian' : 'bg-basalt text-ash'}">${idx < L.progressStep ? '✓' : idx + 1}</span>
                  <div>
                    <div class="text-sm font-medium text-parchment">${st.title}</div>
                    <div class="text-xs text-ash mt-0.5">${st.desc}</div>
                  </div>
                </div>
              `).join('')}
            </div>
            <div class="flex justify-center gap-3 pt-2">
              <button type="button" data-launch-phase="success" class="px-5 h-11 rounded-lg bg-accent hover:bg-accentHover text-obsidian font-semibold text-sm">Simulate confirmation</button>
              <button type="button" data-launch-phase="form" class="px-5 h-11 rounded-lg bg-obsidian border border-ash/30 text-parchment text-sm font-medium">Back to form</button>
            </div>
          </div>
        </div>
      `;
  }

  if (L.phase === 'success') {
    const shareText = `Launched ${L.name} (${L.symbol.toUpperCase()}) with the ${L.basketName} basket on Krater. 60% of fees go to holders, 40% fill the krater.`;
    return `
        <div class="space-y-6">
          ${stateBar}
          <div class="max-w-2xl mx-auto space-y-6">
            <div class="card-surface p-6 sm:p-8 text-center space-y-4">
              <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-mint/15 border border-mint/45 text-mint text-xs font-semibold">
                Sample result. Nothing was sent
              </div>
              <h1 class="font-display text-3xl font-normal">Your krater is ready</h1>
              <p class="text-sm text-ash max-w-md mx-auto">
                ${L.name} (${L.symbol.toUpperCase()}) and ${L.basketName} would now be live. ${halfSeed.toFixed(2)} HYPE filled the basket and ${halfSeed.toFixed(2)} HYPE is locked in the pool.
              </p>
            </div>

            <!-- Share card -->
            <div class="card-surface p-6 border-sky/45 space-y-5">
              <div class="flex flex-col sm:flex-row items-center gap-5">
                ${renderVesselSVG({ fillPct: 0, state: 'filling', size: 96 })}
                <div class="flex-1 text-center sm:text-left space-y-2 w-full">
                  <div class="font-display text-xl font-normal text-parchment">${L.name} (${L.symbol.toUpperCase()})</div>
                  <div class="text-xs text-ash">Basket: ${L.basketName} (${L.basketSymbol.toUpperCase()}) · ${L.feePct}% fee · 60% holders / 40% krater</div>
                  ${renderWeightBar(weights, true)}
                </div>
              </div>
              <div class="flex flex-wrap gap-3 pt-4 border-t border-ash/20">
                <button type="button" id="launch-open-new-krater" class="px-5 h-11 rounded-lg bg-accent hover:bg-accentHover text-obsidian font-semibold text-sm">
                  Open ${L.symbol.toUpperCase()} krater page
                </button>
                <button type="button" data-copy="${shareText.replace(/"/g, '&quot;')}" data-copy-label="Share text copied." class="px-5 h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium">
                  Copy share card text
                </button>
                <button type="button" data-launch-phase="form" class="px-4 h-11 rounded-lg text-ash hover:text-parchment text-sm">
                  Launch another
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
  }

  if (L.phase === 'error') {
    const err = LAUNCH_FAILURE_INFO[L.errorType] || LAUNCH_FAILURE_INFO.readings;
    return `
        <div class="space-y-6">
          ${stateBar}
          <div class="max-w-xl mx-auto card-surface p-6 sm:p-8 border-amberMuted/50 space-y-5">
            <div class="flex items-center gap-4">
              ${renderVesselSVG({ fillPct: 0, state: 'waiting', size: 96 })}
              <div class="space-y-1">
                <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-amberMuted/15 border border-amberMuted/45 text-amberMuted text-xs font-semibold">Launch did not complete</span>
                <h1 class="font-display text-2xl font-normal text-parchment">${err.title}</h1>
              </div>
            </div>
            <p class="text-sm text-parchment/90 leading-relaxed">${err.detail}</p>
            <div class="bg-obsidian rounded-lg p-4 border border-ash/20 space-y-1">
              <div class="text-xs font-semibold text-mint uppercase tracking-wider">What to do next</div>
              <p class="text-sm text-parchment/90">${err.next}</p>
            </div>
            <div class="text-xs text-ash bg-obsidian/60 px-3.5 py-2.5 rounded-lg border border-ash/20">
              <strong class="text-parchment">A failed launch spends only gas.</strong> Your ${seedNum.toFixed(2)} HYPE seed stayed in your wallet.
            </div>
            <div class="flex flex-wrap gap-3 pt-1">
              <button type="button" data-launch-phase="form" class="px-5 h-11 rounded-lg bg-accent hover:bg-accentHover text-obsidian font-semibold text-sm">
                Fix and try again
              </button>
              <button type="button" data-nav="status" class="px-5 h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium">
                Check Network status
              </button>
            </div>
          </div>
        </div>
      `;
  }

  const ready = canLaunch && SITE.openLaunches;

  // DEFAULT PHASE: 6-step numbered form (left) + sticky live preview (right)
  return `
      <div class="space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Launch a token + <em class="italic font-normal">basket</em></h1>
            <p class="text-sm text-ash mt-1">${SITE.openLaunches ? '' : '<strong class="text-mint">Open launches are coming soon.</strong> Try the form now: nothing is sent. '}One transaction on Elysium. No Krater fee, no creator fee, and no owner key.</p>
          </div>
        </div>

        ${stateBar}

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <!-- Left: 6 Numbered Steps -->
          <div class="lg:col-span-7 space-y-6">

            <!-- 1. Identity -->
            <section class="card-surface p-5 sm:p-6 space-y-4" aria-labelledby="launch-step-1">
              <div class="flex items-center gap-3">
                <span class="w-7 h-7 rounded-full bg-accent text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">1</span>
                <h2 id="launch-step-1" class="font-display text-lg font-normal">Identity</h2>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="l-name" class="block text-xs font-medium text-ash mb-1.5">Token name</label>
                  <input id="l-name" data-launch-field="name" type="text" value="${L.name.replace(/"/g, '&quot;')}" maxlength="32" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment focus:border-mint" />
                </div>
                <div>
                  <label for="l-symbol" class="block text-xs font-medium text-ash mb-1.5">Token symbol</label>
                  <input id="l-symbol" data-launch-field="symbol" type="text" value="${L.symbol.replace(/"/g, '&quot;')}" maxlength="10" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment uppercase focus:border-mint" />
                </div>
                <div>
                  <label for="l-bname" class="block text-xs font-medium text-ash mb-1.5">Basket name</label>
                  <input id="l-bname" data-launch-field="basketName" type="text" value="${L.basketName.replace(/"/g, '&quot;')}" maxlength="32" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment focus:border-mint" />
                </div>
                <div>
                  <label for="l-bsym" class="block text-xs font-medium text-ash mb-1.5">Basket symbol</label>
                  <input id="l-bsym" data-launch-field="basketSymbol" type="text" value="${L.basketSymbol.replace(/"/g, '&quot;')}" maxlength="10" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment uppercase focus:border-mint" />
                </div>
              </div>
              <div>
                <label for="l-desc" class="block text-xs font-medium text-ash mb-1.5">Short description</label>
                <textarea id="l-desc" data-launch-field="description" rows="2" maxlength="160" class="w-full p-3 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment focus:border-mint">${L.description}</textarea>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="l-web" class="block text-xs font-medium text-ash mb-1.5">Website (optional)</label>
                  <input id="l-web" data-launch-field="website" type="url" value="${L.website.replace(/"/g, '&quot;')}" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment focus:border-mint" />
                </div>
                <div>
                  <label for="l-x" class="block text-xs font-medium text-ash mb-1.5">X handle (optional)</label>
                  <input id="l-x" data-launch-field="xHandle" type="text" value="${L.xHandle.replace(/"/g, '&quot;')}" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment focus:border-mint" />
                </div>
              </div>
            </section>

            <!-- 2. Basket -->
            <section class="card-surface p-5 sm:p-6 space-y-5" aria-labelledby="launch-step-2">
              <div class="flex items-center justify-between gap-3">
                <div class="flex items-center gap-3">
                  <span class="w-7 h-7 rounded-full bg-accent text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">2</span>
                  <h2 id="launch-step-2" class="font-display text-lg font-normal">Basket mix</h2>
                </div>
                <span class="tnum text-xs font-semibold ${totalWeight === 100 ? 'text-mint' : 'text-amberMuted'}">Total: ${totalWeight}%</span>
              </div>

              <!-- Starter packs -->
              <div class="space-y-2">
                <div class="text-xs text-ash">Starter packs</div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  ${[
                  { id: 'elon', label: 'Tesla + SpaceX', sub: 'EQTSLA + EQSPCX' },
                  { id: 'megacap', label: 'Nvidia + S&P 500 + Nasdaq-100', sub: 'wNVDAx + wSPYx + wQQQx' },
                  { id: 'simple', label: 'Just my token + HYPE', sub: 'No stock tokens' },
                  { id: 'custom', label: 'Custom mix', sub: 'Pick up to 6 extra tokens' }
                ].map(p => `
                    <button type="button" data-launch-pack="${p.id}" class="text-left p-3 rounded-lg border transition-colors ${L.pack === p.id ? 'bg-obsidian border-sky text-parchment' : 'bg-obsidian/60 border-ash/25 text-ash hover:border-ash/50'}">
                      <div class="text-sm font-semibold text-parchment">${p.label}</div>
                      <div class="text-xs text-ash mt-0.5">${p.sub}</div>
                    </button>
                  `).join('')}
                </div>
              </div>

              <!-- Rules reminder -->
              <div class="text-xs text-ash bg-obsidian px-3.5 py-2.5 rounded-lg border border-ash/20">
                Rules: New token <strong class="text-parchment">20–50%</strong> · HYPE <strong class="text-parchment">at least 10%</strong> · Each other token <strong class="text-parchment">at least 5%</strong> (up to 6 others).
              </div>

              <!-- Linked sliders -->
              <div class="space-y-4">
                <div class="space-y-1.5">
                  <div class="flex justify-between text-sm">
                    <label for="slider-new" class="font-medium text-parchment">${(L.symbol || 'NEW').toUpperCase()} (new token)</label>
                    <span class="tnum font-semibold text-sky">${L.newTokenPct}%</span>
                  </div>
                  <input id="slider-new" data-weight-slider="newToken" type="range" min="20" max="50" value="${L.newTokenPct}" class="krater-range w-full" />
                </div>

                <div class="space-y-1.5">
                  <div class="flex justify-between text-sm">
                    <label for="slider-hype" class="font-medium text-parchment">HYPE</label>
                    <span class="tnum font-semibold text-parchment">${L.hypePct}%</span>
                  </div>
                  <input id="slider-hype" data-weight-slider="hype" type="range" min="10" max="80" value="${L.hypePct}" class="krater-range w-full" />
                </div>

                ${L.extras.map(ex => `
                  <div class="space-y-1.5">
                    <div class="flex justify-between items-center text-sm">
                      <label for="slider-${ex.sym}" class="font-medium text-parchment">${ex.sym}</label>
                      <div class="flex items-center gap-3">
                        <span class="tnum font-semibold text-mint">${ex.pct}%</span>
                        <button type="button" data-remove-extra="${ex.sym}" class="text-xs text-ash hover:text-redMuted py-1 px-1.5">Remove</button>
                      </div>
                    </div>
                    <input id="slider-${ex.sym}" data-weight-slider="${ex.sym}" type="range" min="5" max="65" value="${ex.pct}" class="krater-range w-full" />
                  </div>
                `).join('')}
              </div>

              <!-- Add available tokens -->
              <div class="space-y-2 pt-2 border-t border-ash/15">
                <div class="text-xs text-ash">Add tokens (${L.extras.length} of 6 used)</div>
                <div class="flex flex-wrap gap-2">
                  ${AVAILABLE_TOKENS.map(tok => {
                  const added = L.extras.some(e => e.sym === tok.sym);
                  return `
                      <button type="button" data-toggle-token="${tok.sym}" class="px-3 h-9 rounded-lg text-xs font-medium border transition-colors ${added ? 'bg-mint/15 border-mint/50 text-mint' : 'bg-obsidian border-ash/25 text-parchment hover:border-ash/50'}">
                        ${added ? '✓ ' : '+ '}${tok.sym}
                      </button>
                    `;
                }).join('')}
                </div>
              </div>
            </section>

            <!-- 3. Seed -->
            <section class="card-surface p-5 sm:p-6 space-y-4" aria-labelledby="launch-step-3">
              <div class="flex items-center gap-3">
                <span class="w-7 h-7 rounded-full bg-accent text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">3</span>
                <h2 id="launch-step-3" class="font-display text-lg font-normal">Seed HYPE</h2>
              </div>

              <div class="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                <div class="flex-1">
                  <label for="l-seed" class="block text-xs font-medium text-ash mb-1.5">Amount in HYPE (minimum 4)</label>
                  <input id="l-seed" data-launch-field="seedHype" type="number" min="4" step="0.5" value="${L.seedHype}" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border ${seedValid ? 'border-ash/30' : 'border-redMuted'} text-sm tnum text-parchment focus:border-mint" />
                </div>
                <div class="flex gap-1.5">
                  ${[4, 10, 25, 50].map(amt => `
                    <button type="button" data-seed-preset="${amt}" class="px-3 h-11 rounded-lg bg-obsidian border border-ash/25 hover:border-mint text-xs font-medium tnum text-parchment">${amt}</button>
                  `).join('')}
                </div>
              </div>
              ${!seedValid ? `<p class="text-xs text-redMuted">Minimum seed is 4 HYPE.</p>` : ''}

              <!-- Half / Half diagram -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div class="bg-obsidian rounded-lg p-3.5 border border-mint/35">
                  <div class="text-xs text-mint font-medium">Half to the basket (50%)</div>
                  <div class="tnum font-display text-lg font-normal text-parchment mt-1">${halfSeed.toFixed(2)} HYPE</div>
                  <div class="text-xs text-ash mt-0.5">Buys the starting mix for ${L.basketName}</div>
                </div>
                <div class="bg-obsidian rounded-lg p-3.5 border border-sky/45">
                  <div class="text-xs text-sky font-medium">Half to the pool (50%)</div>
                  <div class="tnum font-display text-lg font-normal text-parchment mt-1">${halfSeed.toFixed(2)} HYPE</div>
                  <div class="text-xs text-ash mt-0.5">Locked liquidity the contract cannot remove</div>
                </div>
              </div>

              <p class="text-xs text-amberMuted bg-amberMuted/10 border border-amberMuted/35 rounded-lg px-3.5 py-2.5">
                This money is spent. Krater has no button to get it back.
              </p>
            </section>

            <!-- 4. Fees -->
            <section class="card-surface p-5 sm:p-6 space-y-4" aria-labelledby="launch-step-4">
              <div class="flex items-center gap-3">
                <span class="w-7 h-7 rounded-full bg-accent text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">4</span>
                <h2 id="launch-step-4" class="font-display text-lg font-normal">Trading fee</h2>
              </div>
              <div class="grid grid-cols-4 gap-2" role="group" aria-label="Select token trading fee">
                ${[1, 2, 3, 5].map(pct => `
                  <button type="button" data-launch-fee="${pct}" class="h-11 rounded-lg text-sm font-semibold tnum border transition-colors ${L.feePct === pct ? 'bg-accent border-accent text-obsidian' : 'bg-obsidian border-ash/25 text-parchment hover:border-ash/50'}">${pct}%${pct === 2 ? ' (default)' : ''}</button>
                `).join('')}
              </div>
              <div class="bg-obsidian rounded-lg p-4 border border-ash/20 space-y-2">
                <div class="text-xs text-ash">Fixed 60 / 20 / 20 split after Montra's 20% share (per 100 HYPE traded):</div>
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tnum">
                  <div><span class="text-ash block">Montra</span><strong class="text-parchment">${montraPart.toFixed(2)} HYPE</strong></div>
                  <div><span class="text-mint block">Holders (60%)</span><strong class="text-mint">${holdersPart.toFixed(2)} HYPE</strong></div>
                  <div><span class="text-parchment block">Feed (20%)</span><strong class="text-parchment">${feedPart.toFixed(2)} HYPE</strong></div>
                  <div><span class="text-sky block">Deepen (20%)</span><strong class="text-sky">${deepenPart.toFixed(2)} HYPE</strong></div>
                </div>
              </div>
            </section>

            <!-- 5. Anti-snipe -->
            <section class="card-surface p-5 sm:p-6 space-y-3" aria-labelledby="launch-step-5">
              <div class="flex items-center justify-between gap-3">
                <div class="flex items-center gap-3">
                  <span class="w-7 h-7 rounded-full bg-accent text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">5</span>
                  <h2 id="launch-step-5" class="font-display text-lg font-normal">Anti-snipe</h2>
                </div>
                <span class="px-2.5 py-0.5 rounded bg-mint/15 border border-mint/45 text-mint text-xs font-semibold">Always on</span>
              </div>
              <p class="text-sm text-parchment/85">
                Buyers pay an extra fee that starts at up to 99% and falls to zero over the first ${L.antiSnipeSec} seconds. It makes rushing in at launch expensive.
              </p>
              <div class="flex gap-2">
                ${[60, 300, 900].map(sec => `
                  <button type="button" data-launch-snipe="${sec}" class="px-3.5 h-10 rounded-lg text-xs font-semibold tnum border transition-colors ${L.antiSnipeSec === sec ? 'bg-obsidian border-mint text-mint' : 'bg-obsidian/60 border-ash/25 text-ash hover:text-parchment'}">${sec}s${sec === 60 ? ' (default)' : ''}</button>
                `).join('')}
              </div>
            </section>

            <!-- 6. Review -->
            <section class="card-surface p-5 sm:p-6 space-y-5" aria-labelledby="launch-step-6">
              <div class="flex items-center gap-3">
                <span class="w-7 h-7 rounded-full bg-accent text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">6</span>
                <h2 id="launch-step-6" class="font-display text-lg font-normal">Review &amp; launch</h2>
              </div>

              <div class="bg-obsidian rounded-lg p-4 border border-ash/20 space-y-2 text-sm tnum">
                <div class="flex justify-between"><span class="text-ash">Total seed</span><span class="font-semibold text-parchment">${seedNum.toFixed(2)} HYPE</span></div>
                <div class="flex justify-between"><span class="text-ash">To ${L.basketName} basket</span><span>${halfSeed.toFixed(2)} HYPE</span></div>
                <div class="flex justify-between"><span class="text-ash">To locked liquidity pool</span><span>${halfSeed.toFixed(2)} HYPE</span></div>
                <div class="flex justify-between"><span class="text-ash">Price limit (max move)</span><span>2.0%</span></div>
                <div class="flex justify-between"><span class="text-ash">Token trade fee</span><span>${L.feePct}% (60/20/20 after Montra)</span></div>
                <div class="flex justify-between"><span class="text-ash">Anti-snipe window</span><span>${L.antiSnipeSec} seconds</span></div>
              </div>

              <div class="text-sm font-medium text-parchment bg-obsidian/80 border border-ash/30 rounded-lg px-4 py-3">
                You receive no tokens from the launch itself.
              </div>

              <!-- 3 Plain Checkboxes -->
              <div class="space-y-3">
                <label class="flex items-start gap-3 text-sm text-parchment/90 cursor-pointer">
                  <input type="checkbox" data-launch-check="c1" ${L.checks.c1 ? 'checked' : ''} class="mt-0.5 w-5 h-5 shrink-0 accent-accent" />
                  <span>I understand my ${seedNum.toFixed(2)} HYPE seed is spent and cannot be taken back.</span>
                </label>
                <label class="flex items-start gap-3 text-sm text-parchment/90 cursor-pointer">
                  <input type="checkbox" data-launch-check="c2" ${L.checks.c2 ? 'checked' : ''} class="mt-0.5 w-5 h-5 shrink-0 accent-accent" />
                  <span>I understand I receive no tokens or basket shares from the launch itself.</span>
                </label>
                <label class="flex items-start gap-3 text-sm text-parchment/90 cursor-pointer">
                  <input type="checkbox" data-launch-check="c3" ${L.checks.c3 ? 'checked' : ''} class="mt-0.5 w-5 h-5 shrink-0 accent-accent" />
                  <span>I understand the contracts are not audited yet and have no owner.</span>
                </label>
              </div>

              <button type="button" id="launch-submit-btn" ${ready ? '' : 'disabled'} class="w-full h-12 rounded-lg font-semibold text-sm sm:text-base transition-colors ${ready ? 'bg-accent hover:bg-accentHover text-obsidian' : 'bg-obsidian border border-ash/20 text-ash/60 cursor-not-allowed'}">
                ${!SITE.openLaunches ? 'Open launches are coming soon' : canLaunch ? `Launch ${L.symbol.toUpperCase()} + ${L.basketSymbol.toUpperCase()} (${seedNum.toFixed(2)} HYPE)` : 'Check all three boxes above to launch'}
              </button>
              <p class="text-xs text-ash text-center">A failed launch spends only gas.</p>
            </section>
          </div>

          <!-- Right: Sticky Live Preview + Pre-launch Checks -->
          <aside class="lg:col-span-5 lg:sticky lg:top-20 space-y-5">
            <!-- Live Preview Card -->
            <div class="card-surface p-5 space-y-4">
              <div class="flex items-center justify-between">
                <span class="text-xs uppercase tracking-wider text-ash">Live preview</span>
                <span class="tnum text-xs px-2 py-0.5 rounded border border-ash/25 text-ash">${L.feePct}% fee</span>
              </div>
              <div class="flex items-start gap-3">
                <div class="w-10 h-10 rounded-lg bg-obsidian border border-ash/30 flex items-center justify-center shrink-0">
                  <span class="font-display font-normal text-xs text-sky">${(L.symbol || 'NEW').slice(0, 2).toUpperCase()}</span>
                </div>
                <div class="min-w-0">
                  <div class="font-display font-normal text-base text-parchment break-words">${L.name || 'Untitled Token'} <span class="font-sans text-xs text-ash">${(L.symbol || 'NEW').toUpperCase()}</span></div>
                  <div class="text-xs text-ash truncate">Basket: ${L.basketName || 'Untitled Basket'} (${(L.basketSymbol || 'BSK').toUpperCase()})</div>
                </div>
              </div>
              <div class="flex items-center gap-4 bg-obsidian rounded-lg p-3 border border-ash/15">
                ${renderVesselSVG({ fillPct: 0, state: 'filling', size: 96 })}
                <div class="space-y-1">
                  ${renderStateBadge('filling')}
                  <div class="tnum text-sm font-semibold text-parchment">0.0 of ${halfSeed.toFixed(1)} HYPE</div>
                  <div class="text-xs text-ash">Fills from ${L.symbol.toUpperCase()} trades</div>
                </div>
              </div>
              <div>
                <div class="text-xs text-ash mb-1.5">Starting basket mix</div>
                ${renderWeightBar(weights, true)}
              </div>
              <div class="grid grid-cols-2 gap-2 pt-3 border-t border-ash/15 text-xs tnum">
                <div><span class="text-ash block">Starting pool depth</span><strong class="text-parchment">${halfSeed.toFixed(2)} HYPE</strong></div>
                <div><span class="text-ash block">Anti-snipe</span><strong class="text-parchment">${L.antiSnipeSec}s on</strong></div>
              </div>
            </div>

            <!-- Pre-launch checks card -->
            <div class="card-surface p-5 space-y-3">
              <h3 class="font-display text-sm font-normal text-parchment">Pre-launch checks ${sampleTag()}</h3>
              <p class="text-[11px] text-ash">Nothing here is checked yet: there is no wallet connection.</p>
              <ul class="space-y-2.5 text-xs">
                <li class="flex items-start justify-between gap-2">
                  <span class="text-parchment">Wallet type supported</span>
                  <span class="text-mint font-medium shrink-0">✓ Standard EOA</span>
                </li>
                <li class="flex items-start justify-between gap-2">
                  <span class="text-parchment">Enough HYPE for seed</span>
                  <span class="${seedNum <= 18.4 && seedValid ? 'text-mint' : 'text-amberMuted'} font-medium tnum shrink-0">${seedNum <= 18.4 && seedValid ? '✓ 18.40 HYPE' : 'Needs ' + seedNum.toFixed(1) + ' HYPE'}</span>
                </li>
                <li class="flex items-start justify-between gap-2">
                  <span class="text-parchment">Price readings ready</span>
                  <span class="text-mint font-medium tnum shrink-0">✓ 4 of last 6 periods</span>
                </li>
                <li class="flex items-start justify-between gap-2">
                  <span class="text-parchment">Pools deep enough</span>
                  <span class="${seedNum <= 40 ? 'text-mint' : 'text-amberMuted'} font-medium shrink-0">${seedNum <= 40 ? '✓ Pass' : 'Large seed warning'}</span>
                </li>
              </ul>
            </div>
          </aside>
        </div>
      </div>
    `;
}

// Tokens of a basket that the launch form offers.
export function mixTokens(basket) {
  const symbols = (basket.holdings || []).map(h => h.symbol);
  return AVAILABLE_TOKENS.filter(t => symbols.includes(t.sym));
}

export function startMix(basket, navigate) {
  const tokens = mixTokens(basket);
  if (tokens.length === 0) return;
  const share = Math.floor(50 / tokens.length);
  state.launch.phase = 'form';
  state.launch.pack = 'custom';
  state.launch.newTokenPct = 30;
  state.launch.hypePct = 20;
  state.launch.extras = tokens.map((t, i) => ({ sym: t.sym, pct: i === 0 ? 50 - share * (tokens.length - 1) : share }));
  showToast('Loaded the basket tokens that a launch can use.');
  navigate('launch');
}

export function bindLaunch({ mainEl, renderApp, navigate }) {
  // Round 2: Launch flow controls
  mainEl.querySelectorAll('[data-launch-phase]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.launchPhase;
      if (val.startsWith('error:')) {
        state.launch.phase = 'error';
        state.launch.errorType = val.split(':')[1];
      } else {
        state.launch.phase = val;
        if (val === 'progress') state.launch.progressStep = 1;
      }
      renderApp();
    });
  });
  mainEl.querySelectorAll('[data-launch-field]').forEach(inp => {
    inp.addEventListener('input', (e) => {
      const field = inp.dataset.launchField;
      const pos = e.target.selectionStart;
      state.launch[field] = field === 'seedHype' ? e.target.value : e.target.value;
      renderApp();
      const again = mainEl.querySelector(`[data-launch-field="${field}"]`);
      if (again) {
        again.focus();
        if (again.type !== 'number' && typeof pos === 'number') {
          try { again.setSelectionRange(pos, pos); } catch (_) {}
        }
      }
    });
  });
  mainEl.querySelectorAll('[data-launch-pack]').forEach(btn => {
    btn.addEventListener('click', () => {
      applyStarterPack(btn.dataset.launchPack);
      renderApp();
    });
  });
  mainEl.querySelectorAll('[data-weight-slider]').forEach(sl => {
    sl.addEventListener('input', (e) => {
      const key = sl.dataset.weightSlider;
      state.launch.pack = 'custom';
      rebalanceLaunchWeights(key, Number(e.target.value));
      renderApp();
      const again = mainEl.querySelector(`[data-weight-slider="${key}"]`);
      if (again) again.focus();
    });
  });
  mainEl.querySelectorAll('[data-toggle-token]').forEach(btn => {
    btn.addEventListener('click', () => {
      const sym = btn.dataset.toggleToken;
      const idx = state.launch.extras.findIndex(e => e.sym === sym);
      state.launch.pack = 'custom';
      if (idx >= 0) {
        const freed = state.launch.extras[idx].pct;
        state.launch.extras.splice(idx, 1);
        state.launch.hypePct += freed;
      } else if (state.launch.extras.length < 6) {
        state.launch.extras.push({ sym, pct: 5 });
        rebalanceLaunchWeights(sym, 5);
      } else {
        showToast('You can add up to 6 extra tokens.');
      }
      renderApp();
    });
  });
  mainEl.querySelectorAll('[data-remove-extra]').forEach(btn => {
    btn.addEventListener('click', () => {
      const sym = btn.dataset.removeExtra;
      const idx = state.launch.extras.findIndex(e => e.sym === sym);
      if (idx >= 0) {
        const freed = state.launch.extras[idx].pct;
        state.launch.extras.splice(idx, 1);
        state.launch.hypePct += freed;
        state.launch.pack = 'custom';
        renderApp();
      }
    });
  });
  mainEl.querySelectorAll('[data-seed-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.launch.seedHype = Number(btn.dataset.seedPreset);
      renderApp();
    });
  });
  mainEl.querySelectorAll('[data-launch-fee]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.launch.feePct = Number(btn.dataset.launchFee);
      renderApp();
    });
  });
  mainEl.querySelectorAll('[data-launch-snipe]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.launch.antiSnipeSec = Number(btn.dataset.launchSnipe);
      renderApp();
    });
  });
  mainEl.querySelectorAll('[data-launch-check]').forEach(cb => {
    cb.addEventListener('change', (e) => {
      state.launch.checks[cb.dataset.launchCheck] = e.target.checked;
      renderApp();
    });
  });
  const submitLaunchBtn = document.getElementById('launch-submit-btn');
  if (submitLaunchBtn) {
    submitLaunchBtn.addEventListener('click', () => {
      state.launch.phase = 'progress';
      state.launch.progressStep = 1;
      renderApp();
    });
  }
  const openNewKraterBtn = document.getElementById('launch-open-new-krater');
  if (openNewKraterBtn) {
    openNewKraterBtn.addEventListener('click', () => {
      const L = state.launch;
      const rawSym = (L.symbol || 'NEW').toUpperCase();
        const sym = esc(rawSym);
        const newId = 'custom-' + (rawSym.toLowerCase().replace(/[^a-z0-9]/g, '') || 'new');
      if (!KRATERS.some(x => x.id === newId)) {
        KRATERS.unshift({
          id: newId,
          name: esc(L.name || 'New Token'),
          symbol: sym,
          basketName: esc(L.basketName || 'New Basket'),
          basketSymbol: esc((L.basketSymbol || 'BSK').toUpperCase()),
          category: 'project',
          state: 'filling',
          fillCurrent: 0.0,
            fillTarget: (Number(L.seedHype) || 4) / 2,
          eruptHour: 0,
          waitReason: '',
          feePct: L.feePct,
          feeLabel: '60% holders · 40% krater',
          weights: getLaunchWeightsArray(),
          valuePerShare: 1.00,
          poolPrice: 1.00,
          gapPct: 0.0,
          poolDepthHype: (Number(L.seedHype) || 4) / 2,
          vol24hHype: 0.0,
          lastEruption: 'Never',
          ageHours: 0,
          ageLabel: 'Just now',
          isNew: true,
          warnings: ['Thin pool', 'Few holders']
        });
      }
      state.activeKraterId = newId;
      state.kraterPreviewState = 'live';
      state.kraterTab = 'history';
      navigate('krater');
    });
  }
}
