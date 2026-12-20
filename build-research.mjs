// Builds two public research files for Card Vendor Weekly. Run daily by
// GitHub Actions right after update-prices.mjs (see .github/workflows/site.yml).
//
// movers.json  7-day top gainers and losers (Pokémon and One Piece, singles and
//              sealed). Compares today's TCGplayer market prices (prices-*.json)
//              with TCGCSV's free daily price archive from 7 days ago, and checks
//              a day in between so one odd sale doesn't count as a trend.
// feeds.json   Latest videos from the tracked YouTube creators (public channel
//              feeds) and top weekly Reddit posts, for the Claude research tasks.
//              Titles, dates, links and descriptions only.
//
// Needs the 7z command (preinstalled on GitHub's ubuntu runners).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const UA = 'CardVendorWeekly/1.0 (GitHub Pages research feed, once daily)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const GAMES = [{ key: 'pokemon', cat: 3 }, { key: 'onepiece', cat: 68 }];
const DAY = 86400000;
const iso = d => d.toISOString().slice(0, 10);

// Movers rules (kept simple on purpose)
const RULES = {
  days: 7,             // compare with 7 days ago
  midDays: 3,          // and check the day 3 days ago
  top: 5,              // top 5 gainers and 5 losers per list
  minSingle: 5,        // singles must be worth $5+ (old or new price)
  minSealed: 20,       // sealed must be worth $20+
  minChange: 1,        // and move at least $1
  lowBand: [0.5, 2],   // today's lowest listing must be 50%–200% of market
};

const CREATORS = [
  { name: 'Alpha Investments (Rudy)', game: 'pokemon', handle: 'AlphaInvestments' },
  { name: 'Danny Phantump', game: 'pokemon', handle: 'DannyPhantump', id: 'UCcWWKSAKzPkwGCr7B7QJ1hA' },
  { name: 'PokeNE', game: 'pokemon', handle: 'PokeNE_Pokemon', id: 'UCmsaaIoiGBvvt22HELiqlfA' },
  { name: 'One Piece of Insight', game: 'onepiece', handle: 'OnePieceofInsight', id: 'UCkBxtWqLvEoyHtCw-y44UpA' },
];
const SUBREDDITS = ['PokemonTCG', 'PokeInvesting', 'OnePieceTCG'];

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

// Finds the archive for `target` (or up to 2 days earlier) and returns
// { date, prices: Map(game -> Map("productId|subType" -> marketPrice)) }.
async function loadArchive(target, tmp) {
  for (let back = 0; back <= 2; back++) {
    const date = iso(new Date(target.getTime() - back * DAY));
    const file = path.join(tmp, `prices-${date}.7z`);
    if (!(await download(`https://tcgcsv.com/archive/tcgplayer/prices-${date}.ppmd.7z`, file))) continue;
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

async function buildMovers() {
  const files = GAMES.map(g => `prices-${g.key}.json`);
  if (!files.every(f => fs.existsSync(f))) { console.warn('movers: no prices files, skipped'); return; }
  const updated = JSON.parse(fs.readFileSync(files[0], 'utf8')).updated;
  const today = new Date(updated || Date.now());
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tcgcsv-'));
  try {
    const old = await loadArchive(new Date(today.getTime() - RULES.days * DAY), tmp);
    const mid = await loadArchive(new Date(today.getTime() - RULES.midDays * DAY), tmp);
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

// ---------- creator and Reddit feeds ----------

const decode = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const tag = (xml, t) => { const m = xml.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? decode(m[1]).trim() : ''; };

async function channelId(c) {
  if (c.id) return c.id;
  const html = await get(`https://www.youtube.com/@${c.handle}`, { asText: true, quiet: true });
  const m = html && (html.match(/"channelId":"(UC[\w-]{22})"/) || html.match(/channel\/(UC[\w-]{22})/));
  return m ? m[1] : null;
}

async function creatorFeed(c, since) {
  const id = await channelId(c);
  const base = { name: c.name, game: c.game, channel: `https://www.youtube.com/@${c.handle}` };
  if (!id) return { ...base, status: 'channel not reachable', videos: [] };
  const xml = await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, { asText: true, quiet: true });
  if (!xml) return { ...base, status: 'feed not reachable', videos: [] };
  const videos = xml.split('<entry>').slice(1).map(e => ({
    title: tag(e, 'title'),
    published: tag(e, 'published').slice(0, 10),
    url: (e.match(/<link rel="alternate" href="([^"]+)"/) || [])[1] || '',
    description: tag(e, 'media:description').slice(0, 800),
  })).filter(v => v.published >= since).slice(0, 8);
  return { ...base, status: 'ok', videos };
}

async function redditFeed(sub) {
  const j = await get(`https://www.reddit.com/r/${sub}/top.json?t=week&limit=10`, { tries: 1, quiet: true });
  if (!j || !j.data) return { subreddit: sub, status: 'not reachable', posts: [] };
  return {
    subreddit: sub, status: 'ok',
    posts: j.data.children.map(({ data: d }) => ({
      title: d.title, score: d.score, comments: d.num_comments,
      date: iso(new Date(d.created_utc * 1000)),
      url: `https://www.reddit.com${d.permalink}`,
      flair: d.link_flair_text || undefined,
    })),
  };
}

async function buildFeeds() {
  const since = iso(new Date(Date.now() - 30 * DAY));
  const creators = [];
  for (const c of CREATORS) { creators.push(await creatorFeed(c, since)); await sleep(500); }
  const reddit = [];
  for (const s of SUBREDDITS) { reddit.push(await redditFeed(s)); await sleep(1000); }
  fs.writeFileSync('feeds.json', JSON.stringify({ updated: new Date().toISOString(), creators, reddit }, null, 1));
  console.log('feeds.json:', creators.map(c => `${c.name} ${c.status} (${c.videos.length})`).join(', '),
    '|', reddit.map(r => `r/${r.subreddit} ${r.status}`).join(', '));
}

await buildMovers().catch(e => console.warn('movers failed:', e.message));
await buildFeeds().catch(e => console.warn('feeds failed:', e.message));
