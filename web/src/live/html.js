// Escaping and number formatting for the live views. Every string from /api goes through esc():
// token names and symbols are chosen by strangers.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

export function num(n) {
  const size = Math.abs(n);
  if (size !== 0 && size < 0.01) return n.toLocaleString('en-US', { maximumSignificantDigits: 3 });
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: size >= 100 ? 2 : 4 });
}

/** "12.34 HYPE", or the words for a figure that could not be read. Never 0 in place of a gap. */
export const hype = (n, missing = 'Not read') => (isNum(n) ? `${num(n)} HYPE` : missing);

/** "about $9.20", or nothing: dollars are only ever an extra beside the HYPE figure. */
export function usd(n, hypeUsd) {
  if (!isNum(n) || !isNum(hypeUsd)) return '';
  const d = n * hypeUsd;
  const digits = d !== 0 && Math.abs(d) < 1 ? { maximumSignificantDigits: 3 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return `about $${d.toLocaleString('en-US', digits)}`;
}

/** A decimal string from the API, shortened for display. */
export function amount(value) {
  if (typeof value !== 'string' || !/^\d+(\.\d+)?$/.test(value)) return 'Not read';
  const n = Number(value);
  if (n !== 0 && n < 0.000001) return n.toExponential(3);
  return n.toLocaleString('en-US', { maximumSignificantDigits: n >= 1000 ? 9 : 6 });
}

export const shortAddr = (a) => `${a.slice(0, 6)}...${a.slice(-4)}`;

export const blockNo = (block) => (/^\d+$/.test(String(block)) ? BigInt(block).toLocaleString('en-US') : 'unknown');

export function when(seconds) {
  if (!isNum(seconds)) return 'time unknown';
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return 'time unknown';
  return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Day, hour and minute, for charts and lists. */
export const shortWhen = (seconds) => (isNum(seconds)
  ? new Date(seconds * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : 'time unknown');

export const readAt = (read) => (read ? `block ${blockNo(read.block)}, ${when(read.time)}` : 'an unknown block');

/** Marks made-up content so it cannot pass for a live figure. */
export const sampleTag = (label = 'Sample') => `<span class="sample-tag">${label}</span>`;

// `standIn` marks examples that only fill the space until real launches exist.
export const sampleZone = (note, body, { standIn = false } = {}) => `
  <div class="sample-zone"${standIn ? ' data-stand-in' : ''}>
    <p class="sample-note">${sampleTag()} <span>${note}</span></p>
    ${body}
  </div>
`;
