// Portfolio: /portfolio
import { sampleZone } from '../../live/html';
import { SHOW_DEV_TOOLS } from '../dev-only';
import { KRATERS } from '../sample-data';
import { renderWeightBar } from '../shared/cards';
import { showToast } from '../shared/popups';
import { state } from '../shared/state';
import { renderVesselSVG } from '../shared/vessel';

function renderPortfolioView() {
  const mode = state.portfolioPreview;
  const stateSwitcher = !SHOW_DEV_TOOLS ? '' : `
      <div class="card-surface p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <span class="text-xs text-ash">Preview portfolio state:</span>
        <div class="flex flex-wrap gap-1.5" role="group" aria-label="Preview portfolio state">
          ${[
          { id: 'filled', label: 'Filled wallet' },
          { id: 'empty', label: 'Connected (empty)' },
          { id: 'disconnected', label: 'Not connected' }
        ].map(m => `
            <button type="button" data-portfolio-mode="${m.id}" class="px-3 h-8 rounded-lg text-xs font-medium ${mode === m.id ? 'bg-terracotta text-obsidian font-semibold' : 'bg-obsidian border border-ash/25 text-ash hover:text-parchment'}">${m.label}</button>
          `).join('')}
        </div>
      </div>
    `;

  if (mode === 'disconnected') {
    return `
        <div class="space-y-6">
          <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Your <em class="italic">portfolio</em></h1>
          ${stateSwitcher}
          <div class="max-w-lg mx-auto card-surface p-8 text-center space-y-5">
            <div class="flex justify-center">${renderVesselSVG({ fillPct: 25, state: 'filling', size: 96 })}</div>
            <div class="space-y-1.5">
              <h2 class="font-display text-2xl font-normal text-parchment">Connect a wallet to see your holdings</h2>
              <p class="text-sm text-ash">View token balances, claimable holder fees, basket share contents, and kraters you launched. No projected earnings are shown.</p>
            </div>
            <button type="button" id="portfolio-connect-btn" class="px-6 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">
              Connect wallet
            </button>
          </div>
        </div>
      `;
  }

  if (mode === 'empty') {
    return `
        <div class="space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Your <em class="italic">portfolio</em></h1>
              <p class="text-xs text-ash mt-1 tnum">Wallet: ${state.walletAddress} · Sample preview</p>
            </div>
          </div>
          ${stateSwitcher}
          <div class="max-w-lg mx-auto card-surface p-8 text-center space-y-5">
            <div class="flex justify-center">${renderVesselSVG({ fillPct: 0, state: 'filling', size: 96 })}</div>
            <div class="space-y-1.5">
              <h2 class="font-display text-2xl font-normal text-parchment">No Krater holdings yet</h2>
              <p class="text-sm text-ash">This wallet holds no Krater tokens, basket shares, or launched kraters on Elysium.</p>
            </div>
            <div class="flex flex-wrap justify-center gap-3">
              <button type="button" data-nav="explore" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">Explore kraters</button>
              <button type="button" data-nav="launch" class="px-5 h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium">Launch a token</button>
            </div>
          </div>
        </div>
      `;
  }

  // Filled state
  const holdings = [
    { id: 'olive', name: 'Olive Cat', sym: 'OLIVE', bal: '420.0', valHype: 18.90, claimable: state.claimedRewards.olive ? 0 : 0.42 },
    { id: 'marble', name: 'Marble Protocol', sym: 'MRBL', bal: '115.0', valHype: 8.05, claimable: state.claimedRewards.marble ? 0 : 0.18 },
    { id: 'agora', name: 'Agora Commons', sym: 'AGORA', bal: '60.0', valHype: 5.70, claimable: state.claimedRewards.agora ? 0 : 0.09 }
  ];
  const totalClaimable = holdings.reduce((s, h) => s + h.claimable, 0);

  const basketHoldings = [
    { kraterId: 'olive', name: 'Olive Grove', sym: 'GROVE', shares: 4.20, valPerShare: 1.42, weights: KRATERS[0].weights },
    { kraterId: 'marble', name: 'Quarry Index', sym: 'QRY', shares: 2.50, valPerShare: 2.18, weights: KRATERS[1].weights }
  ];

  const launchedByMe = [KRATERS[0], ...KRATERS.filter(k => k.id.startsWith('custom-'))];

  return `
      <div class="space-y-8">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Your <em class="italic">portfolio</em></h1>
            <p class="text-xs text-ash mt-1 tnum">Wallet: ${state.walletAddress} · Actual balances only, no projected earnings</p>
          </div>
          <button type="button" data-nav="launch" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm self-start sm:self-auto">
            Launch a token
          </button>
        </div>

        ${stateSwitcher}

        <!-- Summary Totals -->
        <section class="grid grid-cols-1 sm:grid-cols-3 gap-6 border-b border-ash/20 pb-6">
          <div class="space-y-1">
            <div class="text-xs text-ash">Token holdings value</div>
            <div class="kpi-figure text-3xl text-parchment">32.65 HYPE</div>
            <div class="text-xs text-ash">Across 3 tokens</div>
          </div>
          <div class="space-y-1">
            <div class="text-xs text-ash">Basket shares value</div>
            <div class="kpi-figure text-3xl text-parchment">11.41 HYPE</div>
            <div class="text-xs text-ash">2 baskets held</div>
          </div>
          <div class="space-y-1">
            <div class="text-xs text-ash">Holder rewards ready to claim</div>
            <div class="kpi-figure text-3xl text-mint">${totalClaimable.toFixed(2)} HYPE</div>
            <div class="text-xs text-ash">From past trades already settled</div>
          </div>
        </section>

        <!-- 1. Token Holdings & Claimable Rewards -->
        <section class="card-surface overflow-hidden">
          <div class="p-5 border-b border-ash/15 flex items-center justify-between gap-3">
            <h2 class="font-display text-xl font-normal text-parchment">Token holdings &amp; <em class="italic">holder rewards</em></h2>
            <span class="text-xs text-ash">60% of post-Montra fees go to holders</span>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse min-w-[560px]">
              <thead>
                <tr class="border-b border-ash/20 text-ash">
                  <th class="py-3 px-5">Token</th>
                  <th class="py-3 px-3 text-right">Balance</th>
                  <th class="py-3 px-3 text-right">Value</th>
                  <th class="py-3 px-3 text-right">Ready to claim</th>
                  <th class="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15 tnum">
                ${holdings.map(h => `
                  <tr>
                    <td class="py-3.5 px-5 font-medium text-parchment">
                      <button type="button" data-open-krater="${h.id}" class="hover:text-mint transition-colors text-left">${h.name} <span class="text-ash text-xs">${h.sym}</span></button>
                    </td>
                    <td class="py-3.5 px-3 text-right">${h.bal} ${h.sym}</td>
                    <td class="py-3.5 px-3 text-right">${h.valHype.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-3 text-right font-semibold ${h.claimable > 0 ? 'text-mint' : 'text-ash'}">${h.claimable.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-5 text-right">
                      ${h.claimable > 0
                      ? `<button type="button" data-claim-reward="${h.id}" class="px-3.5 h-9 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-xs">Claim ${h.claimable.toFixed(2)} HYPE</button>`
                      : `<span class="text-xs text-ash">Claimed</span>`
                    }
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </section>

        <!-- 2. Basket Shares & What They Hold -->
        <section class="space-y-4">
          <h2 class="font-display text-2xl font-normal text-parchment">Basket shares &amp; <em class="italic">what they hold</em></h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            ${basketHoldings.map(bh => {
            const totalV = bh.shares * bh.valPerShare;
            return `
                <article class="card-surface p-5 space-y-4">
                  <div class="flex items-start justify-between gap-3">
                    <div>
                      <h3 class="font-display text-xl font-normal text-parchment">${bh.name} <span class="font-sans text-xs text-ash">${bh.sym}</span></h3>
                      <div class="text-xs text-ash tnum mt-0.5">${bh.shares.toFixed(2)} shares · ${bh.valPerShare.toFixed(2)} HYPE/share</div>
                    </div>
                    <div class="kpi-figure text-2xl text-parchment">${totalV.toFixed(2)} HYPE</div>
                  </div>
                  ${renderWeightBar(bh.weights, false)}
                  <div class="grid grid-cols-2 gap-2 text-xs tnum bg-obsidian/65 p-3 rounded-lg border border-ash/15">
                    ${bh.weights.map(w => `
                      <div class="flex justify-between gap-2">
                        <span class="text-ash">${w.sym} (${w.pct}%)</span>
                        <span class="text-parchment">${((totalV * w.pct) / 100).toFixed(2)} HYPE</span>
                      </div>
                    `).join('')}
                  </div>
                  <button type="button" data-open-krater="${bh.kraterId}" class="w-full h-10 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-xs font-medium text-parchment hover:text-mint">
                    Open ${bh.name} krater
                  </button>
                </article>
              `;
          }).join('')}
          </div>
        </section>

        <!-- 3. Kraters I Launched + 4. Recent Activity -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section class="lg:col-span-6 card-surface p-5 space-y-4">
            <h2 class="font-display text-xl font-normal text-parchment">Kraters <em class="italic">I launched</em></h2>
            <div class="divide-y divide-ash/15">
              ${launchedByMe.map(k => `
                <div class="py-3 flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3 min-w-0">
                    ${renderVesselSVG({ fillPct: Math.round((k.fillCurrent / k.fillTarget) * 100), state: k.state, size: 28 })}
                    <div class="min-w-0">
                      <div class="text-sm font-semibold text-parchment truncate">${k.name} (${k.symbol})</div>
                      <div class="text-xs text-ash tnum">${k.fillCurrent.toFixed(1)}/${k.fillTarget.toFixed(0)} HYPE · Pool ${k.poolDepthHype.toFixed(1)} HYPE</div>
                    </div>
                  </div>
                  <button type="button" data-open-krater="${k.id}" class="px-3 h-9 rounded-lg bg-obsidian border border-ash/25 hover:border-mint text-xs font-medium text-parchment shrink-0">Open</button>
                </div>
              `).join('')}
            </div>
          </section>

          <section class="lg:col-span-6 card-surface p-5 space-y-4">
            <h2 class="font-display text-xl font-normal text-parchment">Recent <em class="italic">activity</em></h2>
            <div class="divide-y divide-ash/15">
              ${state.portfolioActivity.map(act => `
                <div class="py-3 flex items-start justify-between gap-3 text-xs">
                  <div class="space-y-0.5">
                    <span class="px-2 py-0.5 rounded bg-obsidian border border-ash/20 text-[11px] font-medium text-mint">${act.type}</span>
                    <div class="text-sm text-parchment mt-1">${act.desc}</div>
                  </div>
                  <div class="text-right shrink-0 tnum text-ash">
                    <div>${act.time}</div>
                    <button type="button" data-copy="${act.tx}" data-copy-label="Tx hash copied." class="text-mint hover:underline mt-0.5">${act.tx}</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </section>
        </div>
      </div>
    `;
}

export const renderPortfolioPage = () => state.portfolioPreview === 'disconnected'
  ? renderPortfolioView()
  : sampleZone('No wallet is connected. This portfolio is made up.', renderPortfolioView());

export function bindPortfolio({ mainEl, renderApp, updateNavHighlights }) {
  // Round 3: Portfolio controls
  mainEl.querySelectorAll('[data-portfolio-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.portfolioPreview = btn.dataset.portfolioMode;
      renderApp();
    });
  });
  const portfolioConnectBtn = document.getElementById('portfolio-connect-btn');
  if (portfolioConnectBtn) {
    portfolioConnectBtn.addEventListener('click', () => {
      state.walletConnected = true;
      state.portfolioPreview = 'filled';
      updateNavHighlights();
      showToast(`Connected sample wallet ${state.walletAddress}.`);
      renderApp();
    });
  }
  mainEl.querySelectorAll('[data-claim-reward]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.claimReward;
      state.claimedRewards[id] = true;
      state.portfolioActivity.unshift({
        type: 'Claim',
        desc: `Claimed holder fee rewards from ${id.toUpperCase()}`,
        time: 'Just now',
        tx: '0x5f12...8b9a'
      });
      showToast('Holder rewards claimed (sample preview).');
      renderApp();
    });
  });
}
