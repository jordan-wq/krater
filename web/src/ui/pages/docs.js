// Docs, FAQ, Terms and Privacy: /docs, /terms, /privacy
import { SITE } from '../../site';
import { SHOW_DEV_TOOLS } from '../dev-only';
import krater from '../planned/krater';
import { state } from '../shared/state';
import { esc } from '../shared/text';

export function renderDocsView() {
  const sec = state.docsSection;
  const q = state.docsSearch.trim().toLowerCase();

  const navItems = [
    { id: 'overview', label: 'Overview' },
    { id: 'contracts', label: 'Contract addresses' },
    { id: 'audit', label: 'Audit status' },
    { id: 'fees', label: 'Fee table' },
    { id: 'companies', label: 'Company names and logos' },
    { id: 'faq', label: 'FAQ' },
    { id: 'terms', label: 'Terms (Draft)' },
    { id: 'privacy', label: 'Privacy (Draft)' }
  ];

  const faqs = [
    ...(krater ? krater.faq : []),
    ...(SITE.openLaunches ? [] : [{ q: 'Can I launch my own token?', a: 'Soon. Open launches are coming: anyone will be able to launch a token with its own basket. There is no date yet, and an outside audit comes first. The answers about launches here describe how that will work.' }]),
    { q: 'Can the creator pull the locked liquidity?', a: 'No. Half of the launch seed locks into the basket pool in a contract with no function to take it out. A creator may still get part of the seed back by trading if nobody independent records prices. See Risks.' },
    { q: 'Why did my launch fail?', a: 'Most failed launches happen because fewer than 4 of the last 6 price periods were recorded, a token price moved past your limit, or a smart wallet was used instead of an EOA wallet. A failed launch spends only gas.' },
    { q: 'Are stock tokens real shares of Tesla, SpaceX, or Nvidia?', a: 'No. Stock tokens are third-party tokens that track stock prices. Their issuers can freeze or change them, and none of those companies endorse Krater.' },
    { q: 'Does Krater represent the companies whose logos are shown?', a: 'No. Krater does not represent them and is not connected to them. The names and logos only show which token is which. See Company names and logos.' },
    { q: 'How long does an eruption take?', a: 'About a day or longer. Small baskets can take longer, and payouts wait when prices look wrong. Paying slowly keeps each buy small.' },
    { q: 'Is Krater part of Montra?', a: 'No. Krater is built on top of Montra on Elysium, and is independent of Montra.' }
  ];

  const filteredFaqs = q ? faqs.filter(f => (f.q + ' ' + f.a).toLowerCase().includes(q)) : faqs;

  const contractsList = [
    ...(krater ? [krater.contract] : []),
    { name: 'KraterLauncher', addr: 'Comes with open launches' },
    { name: 'KraterPot (one for each launch)', addr: 'Comes with open launches' }
  ];

  let bodyHtml = '';
  if (sec === 'overview') {
    bodyHtml = `
        <div class="space-y-4">
          <h2 class="font-display text-3xl font-normal text-parchment">Krater <em class="italic">documentation</em></h2>
          <p class="text-sm text-parchment/85 leading-relaxed">
            Krater shows what Montra baskets on Elysium hold, what they cost and how they have done.
          </p>
          <p class="text-sm text-parchment/85 leading-relaxed">
            <strong class="text-mint">Open launches are coming soon.</strong> In one transaction, anyone will be able to launch a token paired with a basket holding that token, HYPE, and optional stock tokens.
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div class="sharp-well p-4 space-y-1">
              <div class="text-xs text-ash">Audit status</div>
              <div class="text-base font-semibold text-amberMuted">Not audited</div>
              <div class="text-xs text-ash">No outside firm has checked our contracts yet.</div>
            </div>
            <div class="sharp-well p-4 space-y-1">
              <div class="text-xs text-ash">Krater &amp; creator cut of open launches</div>
              <div class="text-base font-semibold text-mint tnum">0% / 0%</div>
              <div class="text-xs text-ash">Post-Montra fees split 60% holders, 20% Feed, 20% Deepen.</div>
            </div>
          </div>
        </div>
      `;
  } else if (sec === 'contracts') {
    bodyHtml = `
        <div class="space-y-4">
          <h2 class="font-display text-3xl font-normal text-parchment">Contract <em class="italic">addresses</em></h2>
          <p class="text-xs text-ash">Only trust addresses shown here. Anything else is not ours.</p>
          <div class="divide-y divide-ash/15">
            ${contractsList.map(c => `
              <div class="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div class="text-sm font-medium text-parchment">${c.name}</div>
                  <div class="tnum text-xs text-ash">${c.addr}</div>
                </div>
                ${c.addr.startsWith('0x') ? `<button type="button" data-copy="${c.addr}" data-copy-label="${c.name} copied." class="px-3 h-9 rounded-lg bg-obsidian border border-ash/25 hover:border-mint text-xs font-medium text-parchment self-start sm:self-auto">Copy</button>` : ''}
              </div>
            `).join('')}
          </div>
        </div>
      `;
  } else if (sec === 'audit') {
    bodyHtml = `
        <div class="space-y-4">
          <div class="inline-flex items-center px-3 py-1 rounded bg-amberMuted/15 border border-amberMuted/45 text-amberMuted text-xs font-semibold">Not audited</div>
          <h2 class="font-display text-3xl font-normal text-parchment">Audit <em class="italic">status</em></h2>
          <p class="text-sm text-parchment/85 leading-relaxed">
            Krater smart contracts have <strong>not been audited</strong> yet. Do not deposit money you cannot afford to lose. When an independent review is completed, the full report and commit hash will be linked here.
          </p>
        </div>
      `;
  } else if (sec === 'fees') {
    bodyHtml = `
        <div class="space-y-4">
          <h2 class="font-display text-3xl font-normal text-parchment">Fee <em class="italic">table</em></h2>
          <p class="text-sm text-ash">For tokens started through open launches, coming soon. Split per 100 HYPE traded, for each fee tier. Whoever triggers a payout gets a tip of 0.5% of what it spends, at most 0.005 HYPE. Trading basket shares costs a separate 0.30% pool fee.</p>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse tnum min-w-[520px]">
              <thead>
                <tr class="border-b border-ash/20 text-ash">
                  <th class="py-2.5 pr-3">Fee tier</th>
                  <th class="py-2.5 px-3 text-right">Montra (20%)</th>
                  <th class="py-2.5 px-3 text-right">Holders (60% rest)</th>
                  <th class="py-2.5 px-3 text-right">Feed (20% rest)</th>
                  <th class="py-2.5 pl-3 text-right">Deepen (20% rest)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15">
                ${[1, 2, 3, 5].map(t => {
                const m = t * 0.2;
                const rest = t - m;
                return `
                    <tr>
                      <td class="py-3 pr-3 font-semibold text-parchment">${t}%${t === 2 ? ' (default)' : ''}</td>
                      <td class="py-3 px-3 text-right text-ash">${m.toFixed(2)} HYPE</td>
                      <td class="py-3 px-3 text-right text-mint font-medium">${(rest * 0.6).toFixed(2)} HYPE</td>
                      <td class="py-3 px-3 text-right text-parchment">${(rest * 0.2).toFixed(2)} HYPE</td>
                      <td class="py-3 pl-3 text-right text-sky">${(rest * 0.2).toFixed(2)} HYPE</td>
                    </tr>
                  `;
              }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
  } else if (sec === 'faq') {
    bodyHtml = `
        <div class="space-y-4">
          <h2 class="font-display text-3xl font-normal text-parchment">Frequently asked <em class="italic">questions</em></h2>
          ${filteredFaqs.length === 0 ? `<p class="text-sm text-ash">No FAQ entries match "${esc(state.docsSearch)}".</p>` : `
            <div class="divide-y divide-ash/15">
              ${filteredFaqs.map(f => `
                <div class="py-4 space-y-1.5">
                  <h3 class="font-display text-lg font-normal text-parchment">${f.q}</h3>
                  <p class="text-sm text-ash leading-relaxed">${f.a}</p>
                </div>
              `).join('')}
            </div>
          `}
        </div>
      `;
  } else if (sec === 'companies') {
    bodyHtml = `
        <div class="space-y-4">
          <h2 class="font-display text-3xl font-normal text-parchment">Company names <em class="italic">and logos</em></h2>
          <p class="text-sm text-parchment/85 leading-relaxed">
            <strong class="text-parchment">Krater does not represent any company whose name or logo is shown on this site.</strong> We are not connected to, sponsored by or endorsed by these companies. The same goes for the people who run them, the companies that issue the tokens, and Montra.
          </p>
          <p class="text-sm text-parchment/85 leading-relaxed">
            Names and logos belong to their owners. We show them only so that you can see which token is which.
          </p>
          <p class="text-sm text-parchment/85 leading-relaxed">
            The tokens are made by others. A token with a company’s name or logo is not a share in that company, and the company did not make it for Krater.
          </p>
        </div>
      `;
  } else if (sec === 'terms') {
    bodyHtml = `
        <div class="space-y-4">
          <div class="inline-flex items-center px-3 py-1 rounded bg-amberMuted/15 border border-amberMuted/45 text-amberMuted text-xs font-semibold">Draft for lawyer</div>
          <h2 class="font-display text-3xl font-normal text-parchment">Terms of <em class="italic">Use</em></h2>
          <p class="text-sm text-parchment/85 leading-relaxed">
            This website is an interface to ownerless smart contracts on Elysium. By using it, you confirm you are legally permitted to use on-chain software in your jurisdiction, you understand the contracts are not audited, and you accept full responsibility for your wallet and transactions.
          </p>
          <p class="text-sm text-ash leading-relaxed">
            Krater is independent of Montra and is not endorsed by Montra or any issuer of stock tokens. Krater does not represent any company whose name or logo is shown on this site. Names and logos belong to their owners. Nothing on this site is investment, tax, or legal advice.
          </p>
        </div>
      `;
  } else if (sec === 'privacy') {
    bodyHtml = `
        <div class="space-y-4">
          <div class="inline-flex items-center px-3 py-1 rounded bg-amberMuted/15 border border-amberMuted/45 text-amberMuted text-xs font-semibold">Draft for lawyer</div>
          <h2 class="font-display text-3xl font-normal text-parchment">Privacy <em class="italic">Policy</em></h2>
          <p class="text-sm text-parchment/85 leading-relaxed">
            Krater does not ask for your name, email address, or account signup. Public blockchain data—such as wallet addresses and transactions you submit to Elysium—is permanently visible on-chain.
          </p>
          <p class="text-sm text-ash leading-relaxed">
            Your browser asks this website’s server for chain data, and the server reads it from an Elysium RPC provider. No personal data is sold or used for advertising.
          </p>
        </div>
      `;
  }

  return `
      <div class="space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Docs &amp; <em class="italic">FAQ</em></h1>
            <p class="text-sm text-ash mt-1">Contracts, fee math, audit status, and plain-language answers.</p>
          </div>
          <div class="sm:w-64">
            <label for="docs-search-input" class="sr-only">Search docs and FAQ</label>
            <input id="docs-search-input" type="search" value="${state.docsSearch.replace(/"/g, '&quot;')}" placeholder="Search FAQ..." class="w-full h-11 px-3.5 rounded-lg bg-basalt border border-ash/30 text-sm text-parchment placeholder:text-ash focus:border-mint" />
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <!-- Side Navigation -->
          <aside class="lg:col-span-3 card-surface p-3 space-y-1">
            ${navItems.map(item => `
              <button type="button" data-docs-sec="${item.id}" class="w-full text-left px-3.5 h-10 rounded-lg text-sm font-medium transition-colors ${sec === item.id ? 'bg-obsidian text-mint border border-mint/35' : 'text-ash hover:text-parchment'}">
                ${item.label}
              </button>
            `).join('')}
            ${SHOW_DEV_TOOLS ? `
            <div class="pt-2 mt-2 border-t border-ash/15">
              <button type="button" data-nav="404" class="w-full text-left px-3.5 h-10 rounded-lg text-xs text-ash hover:text-sky transition-colors">
                Preview 404 page →
              </button>
            </div>
            ` : ''}
          </aside>

          <!-- Doc Content -->
          <section class="lg:col-span-9 card-surface p-6 sm:p-8">
            ${bodyHtml}
          </section>
        </div>
      </div>
    `;
}

export function bindDocs({ mainEl, renderApp }) {
  // Round 4: Docs controls
  mainEl.querySelectorAll('[data-docs-sec]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.docsSection = btn.dataset.docsSec;
      state.route = 'docs';
      renderApp();
    });
  });
  const docsSearch = document.getElementById('docs-search-input');
  if (docsSearch) {
    docsSearch.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      state.docsSearch = e.target.value;
      state.docsSection = 'faq';
      renderApp();
      const again = document.getElementById('docs-search-input');
      if (again) { again.focus(); again.setSelectionRange(pos, pos); }
    });
  }
}
