// Builds prices-pokemon.json and prices-onepiece.json from TCGCSV,
// a free daily mirror of TCGplayer prices (https://tcgcsv.com).
// Run once a day by GitHub Actions (see .github/workflows/site.yml).
import fs from 'node:fs';

const UA = 'CardVendorWeekly/1.0 (GitHub Pages price list, once daily)';
const BASE = 'https://tcgcsv.com/tcgplayer';
const GAMES = [{ key: 'pokemon', cat: 3 }, { key: 'onepiece', cat: 68 }];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, asText = false) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (r.ok) return asText ? r.text() : r.json();
      console.warn(r.status, url);
    } catch (e) { console.warn(e.message, url); }
    await sleep(3000 * (i + 1));
  }
  throw new Error('Failed: ' + url);
}

const updated = (await get('https://tcgcsv.com/last-updated.txt', true)).trim();

for (const g of GAMES) {
  const groups = (await get(`${BASE}/${g.cat}/groups`)).results || [];
  groups.sort((a, b) => String(b.publishedOn || '').localeCompare(String(a.publishedOn || '')));
  const sets = [], rows = [];
  for (const gr of groups) {
    let prods, prices;
    try {
      prods = (await get(`${BASE}/${g.cat}/${gr.groupId}/products`)).results || [];
      await sleep(150);
      prices = (await get(`${BASE}/${g.cat}/${gr.groupId}/prices`)).results || [];
      await sleep(150);
    } catch (e) { console.warn(e.message); continue; }
    const byId = new Map();
    for (const p of prices) { const a = byId.get(p.productId) || []; a.push(p); byId.set(p.productId, a); }
    let si = -1;
    for (const p of prods) {
      if (/code card/i.test(p.name)) continue;
      const ext = Object.fromEntries((p.extendedData || []).map(e => [e.name, e.value]));
      const num = ext.Number || '';
      const type = (num || ext.Rarity) ? 's' : 'b'; // s = single card, b = sealed product
      for (const pr of byId.get(p.productId) || []) {
        const mk = pr.marketPrice ?? null, lo = pr.lowPrice ?? null;
        if (mk == null && lo == null) continue;
        if (si < 0) { sets.push(gr.name); si = sets.length - 1; }
        rows.push([p.name, si, num, pr.subTypeName === 'Normal' ? '' : (pr.subTypeName || ''), mk, lo, p.productId, type]);
      }
    }
  }
  fs.writeFileSync(`prices-${g.key}.json`, JSON.stringify({ updated, game: g.key, sets, rows }));
  console.log(`${g.key}: ${rows.length} prices from ${sets.length} sets`);
}
