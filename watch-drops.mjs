// watch-drops.mjs: free drop watcher for Card Vendor Weekly.
// Runs on GitHub about every 30 minutes (.github/workflows/drop-watch.yml). No Claude usage, no price downloads,
// and it never changes the site. It reads three public news feeds and, when a post looks like a Pokémon or One Piece
// store drop, opens one GitHub issue labeled "drop-alert" that mentions the owner, so the GitHub app can notify them.
// Alerts are automatic and unchecked: Claude's drop checks confirm them before anything goes on the site.
import fs from 'node:fs';

const FEEDS = [
  { id: 'cardwire', name: 'Cardwire', url: 'https://cardwire.com/feed.xml', openPost: true },
  { id: 'tcgdropradar', name: 'TCG Drop Radar', url: 'https://buttondown.com/tcgdropradar/rss', openPost: false, allPokemon: true },
  /* reports Pokémon Center stock loaded days before a queue opens; dates its posts by day only, so it gets 3 days; titles only, since most posts are guides */
  { id: 'pokepursuit', name: 'Poke Pursuit', url: 'https://blog.pokepursuittcg.com/rss.xml', titleOnly: true, hours: 72 },
];
const LABEL = 'drop-alert', STATE = 'watch-state/state.json';
const HOURS = 24;          // only alert about posts this fresh
const FAILS = 12;          // failed reads in a row (about 6 hours) before saying a feed is down
const UA = 'CardVendorWeekly-DropWatch/1.0 (GitHub Actions feed reader, every 30 minutes)';
const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const REPO = process.env.GITHUB_REPOSITORY || '', OWNER = REPO.split('/')[0], TOKEN = process.env.GITHUB_TOKEN || '';
const TEST = process.env.TEST_ALERT === 'true';

/* ---------- reading ---------- */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', eacute: 'é', ndash: '–', mdash: '—' };
const decode = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});
const strip = h => decode(decode(String(h).replace(/<!\[CDATA\[|\]\]>/g, '')).replace(/<(script|style|nav|footer|header)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const tag = (x, t) => (x.match(new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)</${t}>`, 'i')) || [])[1] || '';
export function parseFeed(xml) {
  return [...String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(m => ({
    title: strip(tag(m[1], 'title')), link: strip(tag(m[1], 'link')),
    text: strip(tag(m[1], 'description') + ' ' + tag(m[1], 'content:encoded')), at: Date.parse(strip(tag(m[1], 'pubDate'))),
  })).filter(p => p.title && /^https:\/\/\S+$/.test(p.link) && Number.isFinite(p.at));
}
async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

/* ---------- does it look like a drop? ---------- */
const GAME = /pok[eé]mon|one piece/i;
const STORES = [['Walmart', /walmart/i], ['Target', /\bTarget\b/], ['Best Buy', /best buy/i], ['Pokémon Center', /pok[eé]mon center(?! (etb|elite))/i],
  ['GameStop', /gamestop/i], ['Costco', /costco/i], ["Sam's Club", /sam[’']?s club/i], ['Amazon', /amazon/i], ['Five Below', /five below/i], ['Barnes & Noble', /barnes (&|and) noble/i]];
const ACTION = /\b(drawings?|queues?|raffles?|lotter(y|ies)|restock(s|ed|ing)?|pre-?orders?|drops?|invit(e|es|ation|ations)|in stock|stock (is |now )?load(s|ed)|goes live|is live|live now)\b/i;
const TIME = /\b\d{1,2}(:\d\d)?\s*[ap]\.?m\b/i;
const stores = s => STORES.filter(([, re]) => re.test(s)).map(([n]) => n);
/* titles and summaries: game + store + drop word */
export function fromSummary(p) {
  const s = `${p.title}. ${p.text}`;
  return GAME.test(s) && ACTION.test(s) ? stores(s) : [];
}
/* full post: a store, a drop word and a clock time close together (skips links to older stories, which have no clock time) */
export function fromPost(text) {
  const re = new RegExp(TIME.source, 'gi'); let m;
  while ((m = re.exec(text))) {
    const near = text.slice(Math.max(0, m.index - 220), m.index + 120);
    if (ACTION.test(near) && stores(near).length) return { stores: stores(near), near };
  }
  return null;
}
export async function check(p, feed, read = get) {
  let st = fromSummary(feed.titleOnly ? { title: p.title, text: '' } : feed.allPokemon ? { ...p, text: `${p.text} Pokémon` } : p), near = '';
  if (!st.length && feed.openPost && GAME.test(`${p.title} ${p.text}`)) {
    const h = await read(p.link), hit = fromPost(strip(tag(h, 'article') || tag(h, 'main') || h));
    if (hit) { st = hit.stores; near = hit.near; }
  }
  if (!st.length) return null;
  const all = `${p.title} ${p.text} ${near}`;
  const kind = /stock (is |now )?load(s|ed)/i.test(p.title) ? 'early sign' : /\bqueues?\b/i.test(all) ? 'queue' : /\b(drawings?|raffles?|lotter)/i.test(all) ? 'drawing' : 'drop';
  return { ...p, feed: feed.name, stores: st, kind };
}

/* ---------- GitHub issues ---------- */
async function gh(path, opt = {}) {
  const r = await fetch(`${API}/repos/${REPO}${path}`, { ...opt, signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': UA, ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (!r.ok) throw new Error(`GitHub ${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
/* post text comes from other sites: no mentions, no markdown, no HTML */
export const safe = (s, n) => String(s).replace(/[\u0000-\u001f`*_~[\]<>|\\#]/g, ' ').replace(/@/g, '(at)').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const et = t => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
const mark = l => `<!-- drop-watch ${l.replace(/[<>\s]|--/g, '')} -->`;
export function issueFor(d) {
  return { labels: [LABEL], title: (stores(d.title).length ? '' : `${d.stores[0]} ${d.kind}: `) + safe(d.title, 110), body: [
    `@${OWNER} possible ${d.stores.map(s => safe(s, 30)).join(' / ')} ${d.kind}.`, '',
    `**${safe(d.title, 200)}**`, d.text ? `${safe(d.text, 300)}` : '', '',
    `[Read the post on ${d.feed}](${encodeURI(decodeURI(d.link)).replace(/[()]/g, c => (c === '(' ? '%28' : '%29'))})`, `Posted ${et(d.at)}.`, '',
    '_Automatic alert, not checked yet. Claude confirms the time and price before it goes on the site._', mark(d.link)].join('\n') };
}
const open = i => gh('/issues', { method: 'POST', body: JSON.stringify(i) });

/* ---------- run ---------- */
async function main() {
  const now = Date.now();
  let state = { seen: {}, fails: {} };
  try { const s = JSON.parse(fs.readFileSync(STATE, 'utf8')); state = { seen: s.seen || {}, fails: s.fails || {} }; } catch {}
  const past = (await gh(`/issues?labels=${LABEL}&state=all&per_page=100`)).map(i => i.body || '').join('\n');
  const report = [], would = [];
  for (const f of FEEDS) {
    let posts;
    try {
      posts = parseFeed(await get(f.url));
      if (!posts.length) throw new Error('no posts found');
      state.fails[f.id] = 0; report.push(`${f.name}: OK, ${posts.length} posts read`);
    } catch (e) {
      const n = state.fails[f.id] = (state.fails[f.id] || 0) + 1;
      report.push(`${f.name}: could not be read (${e.message})`);
      if (n === FAILS) await open({ labels: ['watcher-problem'], title: `Drop watcher can't read ${f.name}`, body: `@${OWNER} the drop watcher hasn't been able to read ${f.name} for about 6 hours. Tell Claude so it can look into it.` });
      continue;
    }
    for (const p of posts) {
      const fresh = now - p.at < (f.hours || HOURS) * 36e5, recent = now - p.at < 14 * 864e5;
      if (!(TEST ? recent : fresh)) continue;
      const done = state.seen[p.link] || past.includes(mark(p.link));
      if (done && !TEST) continue;
      try {
        const d = await check(p, f);
        if (d) would.push(`${et(p.at)}: ${issueFor(d).title}`);
        if (fresh && !done) { if (d) { await open(issueFor(d)); console.log('alert:', d.title); } state.seen[p.link] = now; }
      } catch (e) { console.warn('skipped', p.link, e.message); }
    }
  }
  if (TEST) await open({ labels: ['watcher-test'], title: 'Test alert: the drop watcher works', body: [`@${OWNER} if this popped up on your phone, drop alerts are working. You can close this.`, '', ...report.map(r => `- ${r}`), '', 'Alerts it would have sent for the past 14 days:', ...(would.length ? would.map(w => `- ${w}`) : ['- none'])].join('\n') });
  for (const [k, t] of Object.entries(state.seen)) if (now - t > 7 * 864e5) delete state.seen[k];
  fs.mkdirSync('watch-state', { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(state));
  console.log(report.join('\n'));
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) await main();
