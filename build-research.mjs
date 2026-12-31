// Builds three public research files for Card Vendor Weekly. Run by GitHub
// Actions right after update-prices.mjs (see .github/workflows/site.yml).
//
// movers.json  7-day top gainers and losers (Pokémon and One Piece, singles and
//              sealed). Compares today's TCGplayer market prices (prices-*.json)
//              with the prices from 7 days ago, and checks a day in between so
//              one odd sale doesn't count as a trend.
// prices-sealed.json
//              A small list of sealed products for the Claude research tasks,
//              so they don't have to open the big price files.
// feeds.json   Latest videos from the tracked YouTube creators (public channel
//              feeds), for the Claude research tasks. (Reddit blocks GitHub, so
//              it isn't read.)
//              Titles, dates, links and descriptions only. YouTube's feeds go
//              down now and then, so each channel is tried 3 times. If it still
//              fails, the last good list is used, with status "saved copy" and
//              the time it was read ("savedAt"). It's kept in price-cache/.
//
// Past prices: each day's prices are kept in price-cache/ for 10 days. TCGCSV's
// price archive is only downloaded for a day that isn't saved yet, and never twice.
//
// Needs the 7z command (preinstalled on GitHub's ubuntu runners).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const HOST = process.env.TCGCSV_HOST || 'https://tcgcsv.com';
const CACHE = 'price-cache';
const KEEP_DAYS = 10;
const UA = 'CardVendorWeekly/1.1 (GitHub Pages research feed, once daily)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const GAMES = [{ key: 'pokemon', cat: 3 }, { key: 'onepiece', cat: 68 }];
const DAY = 86400000;
const iso = d => d.toISOString().slice(0, 10);

// Movers rules (kept simple on purpose)
const RULES = {
  days: 7,             // compare with 7 days ago
  midDays: 3,          // and check the day 3 days ago
  top: 5,              // top 5 gainers and 5 losers per list
  minSingle: 15,       // singles must be worth $15+ (old or new price, whichever is higher)
  minSealed: 20,       // sealed must be worth $20+
  minChange: 1,        // and move at least $1
  lowBand: [0.5, 2],   // today's lowest listing must be 50%–200% of market
};

// The sealed list leaves out older products, to stay small. TCGplayer product IDs
// go up over time, so this keeps roughly 2024 and newer.
const SEALED_FROM_ID = 530000;

const CREATORS = [
  { name: 'Alpha Investments (Rudy)', game: 'pokemon', handle: 'AlphaInvestments69', id: 'UCTp-iVOtTrKau0skmfZlo5Q' },
  { name: 'Danny Phantump', game: 'pokemon', handle: 'DannyPhantump', id: 'UCcWWKSAKzPkwGCr7B7QJ1hA' },
  { name: 'PokeNE', game: 'pokemon', handle: 'PokeNE_Pokemon', id: 'UCmsaaIoiGBvvt22HELiqlfA' },
  { name: 'PokeBeard', game: 'pokemon', handle: 'pokebeardtcg', id: 'UCqzXp7LclD9t_uHErntQh-g' },
  { name: 'One Piece of Insight', game: 'onepiece', handle: 'OnePieceofInsight', id: 'UCkBxtWqLvEoyHtCw-y44UpA' },
];

// Seconds to wait before each try at the channels that haven't answered yet.
const FEED_WAITS = (process.env.FEED_WAITS || '0,20,60').split(',').map(Number);

async function get(url, { asText = false, tries = 3, quiet = false } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (r.ok) return asText ? r.text() : r.json();
      if (!quiet) console.warn(r.status, url);
      if (r.status === 404 || r.status === 403) return null;
    } catch (e) { if (!quiet) console.warn(e.message, url); }
    await sleep(2000 * (i + 1));
  }
  return null;
}

// ---------- movers ----------

async function download(url, file) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) return false;
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  return true;
}

// One saved day: price-cache/day-YYYY-MM-DD.json = { pokemon: {"id|sub": price}, onepiece: {...} }
const dayFile = date => path.join(CACHE, `day-${date}.json`);
function readDay(date) {
  try {
    const j = JSON.parse(fs.readFileSync(dayFile(date), 'utf8'));
    const prices = new Map(GAMES.map(g => [g.key, new Map(Object.entries(j[g.key]))]));
    return [...prices.values()].every(m => m.size) ? { date, prices } : null;
  } catch { return null; }
}
function saveDay(date, prices) {
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(dayFile(date), JSON.stringify(Object.fromEntries([...prices].map(([k, m]) => [k, Object.fromEntries(m)]))));
}
function pruneDays(today) {
  for (const f of fs.existsSync(CACHE) ? fs.readdirSync(CACHE) : []) {
    const m = f.match(/^day-(\d{4}-\d{2}-\d{2})\.json$/);
    if (m && today - new Date(m[1]) > KEEP_DAYS * DAY) fs.rmSync(path.join(CACHE, f));
  }
}

// Finds the prices for `target` (or up to 2 days earlier) and returns
// { date, prices: Map(game -> Map("productId|subType" -> marketPrice)) }.
// Saved days are used first, so an archive is downloaded once at most.
async function loadArchive(target, tmp) {
  for (let back = 0; back <= 2; back++) {
    const saved = readDay(iso(new Date(target.getTime() - back * DAY)));
    if (saved) return saved;
  }
  for (let back = 0; back <= 2; back++) {
    const date = iso(new Date(target.getTime() - back * DAY));
    const file = path.join(tmp, `prices-${date}.7z`);
    if (!(await download(`${HOST}/archive/tcgplayer/prices-${date}.ppmd.7z`, file))) continue;
    const out = path.join(tmp, date);
    execFileSync('7z', ['x', '-y', `-o${out}`, file], { stdio: 'ignore' });
    const prices = new Map();
    for (const g of GAMES) {
      const m = new Map();
      const dir = path.join(out, date, String(g.cat));
      if (fs.existsSync(dir)) {
        for (const group of fs.readdirSync(dir)) {
          const f = path.join(dir, group, 'prices');
          if (!fs.existsSync(f)) continue;
          let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
          for (const p of j.results || []) {
            if (p.marketPrice != null) m.set(`${p.productId}|${p.subTypeName || 'Normal'}`, p.marketPrice);
          }
        }
      }
      prices.set(g.key, m);
    }
    if ([...prices.values()].some(m => !m.size)) continue;
    saveDay(date, prices);
    console.log(`Downloaded the ${date} price archive and saved it.`);
    return { date, prices };
  }
  return null;
}

function buildLists(game, todayFile, old, mid) {
  const j = JSON.parse(fs.readFileSync(todayFile, 'utf8'));
  const lists = { singles: [], sealed: [] };
  for (const [name, si, num, sub, mk, lo, pid, type] of j.rows) {
    if (mk == null) continue;
    // Thin or odd listings: skip when today's lowest listing is far from the market price.
    if (lo == null || lo < mk * RULES.lowBand[0] || lo > mk * RULES.lowBand[1]) continue;
    const key = `${pid}|${sub || 'Normal'}`;
    const was = old.get(key), m = mid.get(key);
    if (was == null || m == null || was <= 0) continue;
    const sealed = type === 'b';
    const min = sealed ? RULES.minSealed : RULES.minSingle;
    if (Math.max(was, mk) < min || Math.abs(mk - was) < RULES.minChange) continue;
    const up = mk > was;
    // Steady move, not one odd sale: the price must move the same way in both
    // halves of the week (7 days ago -> 3 days ago -> today).
    if (up ? !(was < m && m < mk) : !(was > m && m > mk)) continue;
    (sealed ? lists.sealed : lists.singles).push({
      name, set: j.sets[si], number: num || undefined, printing: sub || undefined,
      productId: pid, old: was, mid: m, now: mk,
      change: +(((mk - was) / was) * 100).toFixed(1),
      url: `https://www.tcgplayer.com/product/${pid}`,
    });
  }
  const pick = arr => ({
    gainers: arr.filter(x => x.change > 0).sort((a, b) => b.change - a.change).slice(0, RULES.top),
    losers: arr.filter(x => x.change < 0).sort((a, b) => a.change - b.change).slice(0, RULES.top),
  });
  return { singles: pick(lists.singles), sealed: pick(lists.sealed) };
}

// Small sealed list for the research tasks: current market price, lowest listing and
// 7-day change. Leaves out cases, displays, older
// Pokémon products and anything under $15.
function buildSealed(updated, old) {
  const out = {
    updated, note: 'Recent sealed products worth $15+ on TCGplayer (via TCGCSV). change7 = % change in 7 days, null if unknown.',
    columns: ['name', 'set', 'market', 'low', 'productId', 'change7'],
  };
  for (const g of GAMES) {
    const j = JSON.parse(fs.readFileSync(`prices-${g.key}.json`, 'utf8'));
    out[g.key] = j.rows.filter(r => r[7] === 'b' && r[4] >= 15 && !/\b(case|display)\b/i.test(r[0]) && (g.key === 'onepiece' || r[6] >= SEALED_FROM_ID))
      .map(([name, si, , sub, mk, lo, pid]) => {
        const was = old?.get(g.key)?.get(`${pid}|${sub || 'Normal'}`);
        return [name, j.sets[si], mk, lo, pid, was > 0 ? +(((mk - was) / was) * 100).toFixed(1) : null];
      });
  }
  // One product per line, so it can be searched line by line.
  const list = k => `"${k}": [\n${out[k].map(r => JSON.stringify(r)).join(',\n')}\n]`;
  fs.writeFileSync('prices-sealed.json', `{\n${['updated', 'note', 'columns'].map(k => `"${k}": ${JSON.stringify(out[k])}`).join(',\n')},\n${GAMES.map(g => list(g.key)).join(',\n')}\n}\n`);
  console.log(`prices-sealed.json: ${GAMES.map(g => `${out[g.key].length} ${g.key}`).join(', ')}`);
}

async function buildMovers() {
  const files = GAMES.map(g => `prices-${g.key}.json`);
  if (!files.every(f => fs.existsSync(f))) { console.warn('movers: no prices files, skipped'); return; }
  const updated = JSON.parse(fs.readFileSync(files[0], 'utf8')).updated;
  const today = new Date(updated || Date.now());
  saveDay(iso(today), new Map(GAMES.map(g => [g.key, new Map(
    JSON.parse(fs.readFileSync(`prices-${g.key}.json`, 'utf8')).rows.filter(r => r[4] != null).map(r => [`${r[6]}|${r[3] || 'Normal'}`, r[4]]))])));
  pruneDays(today);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tcgcsv-'));
  try {
    const old = await loadArchive(new Date(today.getTime() - RULES.days * DAY), tmp);
    const mid = await loadArchive(new Date(today.getTime() - RULES.midDays * DAY), tmp);
    buildSealed(updated, old?.prices);
    if (!old || !mid) { console.warn('movers: archive not available, skipped'); return; }
    const out = {
      updated: iso(today), from: old.date, mid: mid.date, to: iso(today),
      source: { title: 'TCGplayer market prices via TCGCSV', url: 'https://tcgcsv.com' },
      priceType: 'TCGplayer market price (estimate from recent sales)',
      rules: RULES,
    };
    for (const g of GAMES) out[g.key] = buildLists(g.key, `prices-${g.key}.json`, old.prices.get(g.key), mid.prices.get(g.key));
    fs.writeFileSync('movers.json', JSON.stringify(out));
    console.log(`movers.json: ${out.from} -> ${out.to} (checked ${out.mid})`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// ---------- creator feeds ----------

const decode = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const tag = (xml, t) => { const m = xml.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? decode(m[1]).trim() : ''; };

async function channelId(c) {
  if (c.id) return c.id;
  const html = await get(`https://www.youtube.com/@${c.handle}`, { asText: true, quiet: true });
  const m = html && (html.match(/"channelId":"(UC[\w-]{22})"/) || html.match(/channel\/(UC[\w-]{22})/));
  return m ? m[1] : null;
}

// Reads one channel. Returns its recent videos, or null if YouTube didn't answer
// properly (an outage can be an error page or an empty feed).
async function readChannel(c, since) {
  const id = await channelId(c);
  if (!id) return null;
  const xml = await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, { asText: true, quiet: true, tries: 1 });
  if (!xml || !xml.includes('<entry>')) return null;
  return xml.split('<entry>').slice(1).map(e => ({
    title: tag(e, 'title'),
    published: tag(e, 'published').slice(0, 10),
    url: (e.match(/<link rel="alternate" href="([^"]+)"/) || [])[1] || '',
    description: tag(e, 'media:description').slice(0, 800),
  })).filter(v => v.published >= since).slice(0, 8);
}

// The last good list for each channel: { handle: { savedAt, videos } }
const FEED_COPY = path.join(CACHE, 'feeds-last-good.json');
function readFeedCopy() {
  try { return JSON.parse(fs.readFileSync(FEED_COPY, 'utf8')) || {}; } catch { return {}; }
}

const FEED_NOTE = 'Every channel listed here is tracked. "ok" = read at "updated". "saved copy" = YouTube did not answer, so these are the videos as of "savedAt" and newer ones may be missing. "feed not reachable" = no videos to show.';

async function buildFeeds() {
  const now = new Date().toISOString();
  const since = iso(new Date(Date.now() - 30 * DAY));
  const fresh = new Map();
  for (const wait of FEED_WAITS) {
    const left = CREATORS.filter(c => !fresh.has(c.handle));
    if (!left.length) break;
    await sleep(wait * 1000);
    for (const c of left) {
      const videos = await readChannel(c, since).catch(() => null);
      if (videos) fresh.set(c.handle, videos);
      await sleep(500);
    }
  }
  const copy = readFeedCopy();
  const creators = CREATORS.map(c => {
    const base = { name: c.name, game: c.game, channel: `https://www.youtube.com/@${c.handle}` };
    const videos = fresh.get(c.handle);
    if (videos) { copy[c.handle] = { savedAt: now, videos }; return { ...base, status: 'ok', videos }; }
    const last = copy[c.handle];
    if (last) return { ...base, status: 'saved copy', savedAt: last.savedAt, videos: last.videos.filter(v => v.published >= since) };
    return { ...base, status: 'feed not reachable', videos: [] };
  });
  fs.writeFileSync('feeds.json', JSON.stringify({ updated: now, note: FEED_NOTE, creators }, null, 1));
  console.log('feeds.json:', creators.map(c => `${c.name} ${c.status} (${c.videos.length})`).join(', '));
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(FEED_COPY, JSON.stringify(copy));
}

await buildMovers().catch(e => console.warn('movers failed:', e.message));
await buildFeeds().catch(e => console.warn('feeds failed:', e.message));
