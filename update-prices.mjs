// Builds prices-pokemon.json and prices-onepiece.json from TCGCSV,
// a free daily mirror of TCGplayer prices (https://tcgcsv.com).
// Run by GitHub Actions on every site build (see .github/workflows/site.yml).
//
// TCGCSV updates once a day and asks for one download a day, so the last good
// download is kept in price-cache/ (saved between builds by the workflow):
//   - same TCGCSV timestamp as the saved copy: reuse it, download nothing
//   - newer timestamp: download once, then replace the saved copy
//   - download fails: publish the saved copy (the site shows its real date)
import fs from 'node:fs';

const UA = 'CardVendorWeekly/1.1 (GitHub Pages price list, once daily)';
const HOST = process.env.TCGCSV_HOST || 'https://tcgcsv.com';
const BASE = `${HOST}/tcgplayer`;
const CACHE = 'price-cache';
const GAMES = [{ key: 'pokemon', cat: 3 }, { key: 'onepiece', cat: 68 }];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const RETRY = +(process.env.RETRY_MS || 3000);

async function get(url, asText = false) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (r.ok) return asText ? await r.text() : await r.json();
      console.warn(r.status, url);
    } catch (e) { console.warn(e.message, url); }
    await sleep(RETRY * (i + 1));
  }
  throw new Error('Failed: ' + url);
}

// The saved copy, or null when any file is missing or damaged.
function readSaved() {
  try {
    const files = GAMES.map(g => {
      const text = fs.readFileSync(`${CACHE}/prices-${g.key}.json`, 'utf8');
      const j = JSON.parse(text);
      if (!j.updated || !j.rows?.length) throw new Error('empty saved copy');
      return { key: g.key, text, updated: j.updated };
    });
    if (new Set(files.map(f => f.updated)).size > 1) return null;
    return { updated: files[0].updated, files };
  } catch { return null; }
}
const publish = files => { for (const f of files) fs.writeFileSync(`prices-${f.key}.json`, f.text); };

async function download(updated) {
  const files = [];
  for (const g of GAMES) {
    const groups = (await get(`${BASE}/${g.cat}/groups`)).results || [];
    groups.sort((a, b) => String(b.publishedOn || '').localeCompare(String(a.publishedOn || '')));
    const sets = [], rows = [];
    let failed = 0;
    for (const gr of groups) {
      let prods, prices;
      try {
        prods = (await get(`${BASE}/${g.cat}/${gr.groupId}/products`)).results || [];
        await sleep(150);
        prices = (await get(`${BASE}/${g.cat}/${gr.groupId}/prices`)).results || [];
        await sleep(150);
      } catch (e) {
        console.warn(e.message);
        // Stop early instead of hammering a site that is down.
        if (++failed > Math.max(3, groups.length * 0.05)) throw new Error(`${g.key}: too many sets failed`);
        continue;
      }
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
    if (!rows.length) throw new Error(`${g.key}: no prices came back`);
    files.push({ key: g.key, text: JSON.stringify({ updated, game: g.key, sets, rows }) });
    console.log(`${g.key}: ${rows.length} prices from ${sets.length} sets`);
  }
  return files;
}

const saved = readSaved();
try {
  const updated = (await get(`${HOST}/last-updated.txt`, true)).trim();
  if (!isFinite(new Date(updated))) throw new Error('Unreadable TCGCSV date: ' + updated.slice(0, 80));
  if (saved && saved.updated === updated) {
    publish(saved.files);
    console.log(`Prices from ${updated} are already saved. Nothing downloaded.`);
  } else {
    const files = await download(updated);
    publish(files);
    fs.mkdirSync(CACHE, { recursive: true });
    for (const f of files) fs.writeFileSync(`${CACHE}/prices-${f.key}.json`, f.text);
    console.log(`Downloaded prices from ${updated} and saved a copy.`);
  }
} catch (e) {
  if (!saved) throw e;
  publish(saved.files);
  console.warn(`::warning::Price download failed (${e.message}). Using the saved copy from ${saved.updated}.`);
}
