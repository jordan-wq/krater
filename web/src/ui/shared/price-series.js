// Made-up price history for the sample charts on Home and the sample krater page.

export function generateKraterChartData(k, range) {
  // Deterministic realistic series seeded by token id so each token has its own distinct chart
  let seed = 0;
  for (let i = 0; i < k.id.length; i++) seed += k.id.charCodeAt(i) * (i + 7);
  const pts = range === '24H' ? 12 : range === '7D' ? 14 : 15;
  const labels24 = ['00:00','02:00','04:00','06:00','08:00','10:00','12:00','14:00','16:00','18:00','20:00','Now'];
  const labels7d = ['Nov 30','Nov 30 PM','Dec 1','Dec 1 PM','Dec 2','Dec 2 PM','Dec 3','Dec 3 PM','Dec 4','Dec 4 PM','Dec 5','Dec 5 PM','Dec 6','Now'];
  const labels30d = ['Nov 8','Nov 10','Nov 12','Nov 14','Nov 16','Nov 18','Nov 20','Nov 22','Nov 24','Nov 26','Nov 28','Nov 30','Dec 2','Dec 4','Now'];
  const labels = range === '24H' ? labels24 : range === '7D' ? labels7d : labels30d;

  const baseVal = k.valuePerShare;
  const basePool = k.poolPrice;
  const baseTok = Math.max(0.012, Number((baseVal * 0.032).toFixed(4)));
  const rows = [];

  for (let i = 0; i < pts; i++) {
    const t = i / (pts - 1);
    const wave1 = Math.sin((i + seed) * 0.85) * 0.055;
    const wave2 = Math.cos((i * 1.3 + seed) * 0.6) * 0.03;
    const drift = (1 - t) * (seed % 2 === 0 ? -0.09 : 0.06);
    const val = i === pts - 1 ? baseVal : Number((baseVal * (1 + drift + wave1 * 0.65)).toFixed(3));
    const pool = i === pts - 1 ? basePool : Number((val * (1 + (k.gapPct / 100) * 0.65 + wave2)).toFixed(3));
    const tok = i === pts - 1 ? baseTok : Number((baseTok * (1 + drift * 1.4 + wave1 * 1.3 + wave2)).toFixed(4));
    const gap = val > 0 ? Number((((pool - val) / val) * 100).toFixed(1)) : 0;
    rows.push({ label: labels[i], val, pool, tok, gap });
  }
  return rows;
}
