/* Card Vendor Weekly: everything the page does. Loaded by index.html. */
{
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd=n=>'$'+(Math.round(n*100)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const usd0=n=>'$'+Math.round(n).toLocaleString('en-US');
let FEED=null,INV=[];
const today=new Date();today.setHours(0,0,0,0);
const parseDate=s=>{const [y,m,d]=String(s).split('-').map(Number);return new Date(y,m-1,d)};
const fmtDate=s=>parseDate(s).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
const store={get(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},del(k){try{localStorage.removeItem(k)}catch(e){}}};

/* ---------- settings ---------- */
const checks=n=>[...document.querySelectorAll(`input[name=${n}]:checked`)].map(i=>i.value);
/* percent of market this visitor usually sells at; null when blank or not usable */
function sellPct(){const v=parseFloat($('#sellpct').value);return isFinite(v)&&v>=1&&v<=150?v:null}
function settings(){const mg=parseFloat($('#margin').value);return{styles:checks('styles'),sells:checks('sells'),games:checks('games'),budget:Math.max(0,+$('#budget').value||0),margin:isFinite(mg)&&mg>0?mg:null,sellPct:sellPct(),state:$('#state').value}}
function loadSettings(){const s=store.get('cvw-settings');if(!s)return;
  for(const n of ['styles','sells','games'])document.querySelectorAll(`input[name=${n}]`).forEach(i=>i.checked=(s[n]||[]).includes(i.value));
  if(s.budget!=null)$('#budget').value=s.budget;if(s.margin)$('#margin').value=s.margin;if('sellPct' in s)$('#sellpct').value=s.sellPct??'';if(s.state)$('#state').value=s.state;}
$('#setup').addEventListener('input',()=>{store.set('cvw-settings',settings());if(FEED){renderFeed();renderMoves();renderCreators()}if(FEED)renderInvReport();});
$('#setup').addEventListener('submit',e=>e.preventDefault());

/* ---------- inventory parsing ---------- */
function parseCSV(text){
  const first=text.split('\n')[0];const delim=(first.match(/\t/g)||[]).length>(first.match(/,/g)||[]).length?'\t':',';
  const rows=[];let row=[],f='',q=false;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c=='"'){if(text[i+1]=='"'){f+='"';i++}else q=false}else f+=c}
    else if(c=='"')q=true;else if(c==delim){row.push(f);f=''}
    else if(c=='\n'||c=='\r'){if(c=='\r'&&text[i+1]=='\n')i++;row.push(f);rows.push(row);row=[];f=''}
    else f+=c}
  if(f||row.length){row.push(f);rows.push(row)}
  return rows.filter(r=>r.some(x=>String(x).trim()));
}
const H={name:/^(product ?name|name|card ?name|item|title|product|description|card)$/i,set:/^(set|set ?name|expansion|edition|group)$/i,qty:/^(qty|quantity|count|amount|copies)$/i,
  price:/(market ?price|market ?value|^market$|^price$|current ?price|tcg ?market|price ?each|unit ?price|^value$)/i,cost:/(cost|paid|purchase)/i,grade:/^(grade|graded|condition|card ?condition)$/i,
  rarity:/^rarity$/i,cat:/^(category|game|product ?line|type|product ?type)$/i,num:/^(card ?number|number|no\.?|#)$/i};
function mapRows(rows){
  const hi=rows.findIndex(r=>r.filter(c=>Object.values(H).some(re=>re.test(String(c).trim()))).length>=2);
  if(hi<0)return null;
  const hd=rows[hi].map(c=>String(c).trim());const idx={};
  for(const [k,re] of Object.entries(H)){const i=hd.findIndex((h,j)=>re.test(h)&&!Object.values(idx).includes(j));if(i>=0)idx[k]=i}
  if(idx.name==null)return null;
  const num=v=>{const n=parseFloat(String(v??'').replace(/[$,\s]/g,''));return isFinite(n)?n:null};
  const str=(r,k)=>idx[k]!=null?String(r[idx[k]]??'').trim():'';
  return rows.slice(hi+1).map(r=>({n:str(r,'name')+(str(r,'num')?' '+str(r,'num'):''),set:str(r,'set'),q:idx.qty!=null?(num(r[idx.qty])||1):1,p:idx.price!=null?num(r[idx.price]):null,
    cost:idx.cost!=null?num(r[idx.cost]):null,grade:str(r,'grade'),rarity:str(r,'rarity'),cat:str(r,'cat')})).filter(x=>x.n);
}
function parseTyped(text){
  return text.split(/\n/).map(l=>l.trim()).filter(Boolean).map(l=>{
    let q=1,p=null,s=l;
    const pm=s.match(/\$\s*([\d,]+(?:\.\d+)?)/)||s.match(/[,\s]([\d,]+\.\d{2})\s*$/);
    if(pm){p=parseFloat(pm[1].replace(/,/g,''));s=s.replace(pm[0],' ')}
    const qm=s.match(/^\s*(\d+)\s*(?:x|×|\*)?\s+/i)||s.match(/\s+(?:x|×)\s*(\d+)\s*$/i);
    if(qm){q=+qm[1];s=s.replace(qm[0],' ')}
    s=s.replace(/[,;\s]+$/,'').replace(/^[,;\s]+/,'').replace(/\s{2,}/g,' ');
    return{n:s,q,p}}).filter(x=>x.n);
}
const norm=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\betb\b/g,'elite trainer box').replace(/\bupc\b/g,'ultra premium collection').replace(/\bpc\b/g,'pokemon center').replace(/ultra-premium/g,'ultra premium').replace(/[^a-z0-9 /]/g,' ').replace(/\s+/g,' ').trim();
const SEALED=/(booster|elite trainer|tin|collection|bundle|blister|\bpack\b|\bbox\b|starter deck|battle deck|display|case|premium)/i;
function enrich(it){
  const t=norm(it.n+' '+it.set);
  it.type=/sealed/i.test(it.rarity+' '+it.cat)||SEALED.test(t)?'sealed':'single';
  it.m=(FEED?.sealed||[]).find(s=>s.keywords.every(k=>t.includes(norm(k))))||null;
  it.est=false;if(it.p==null&&it.m){it.p=it.m.market;it.est=true}
  it.graded=!!it.grade&&!/ungraded|raw|near mint|nm|lightly|moderately|heavily|damaged|lp|mp|hp|^$/i.test(it.grade);
  return it;
}

/* ---------- rules ---------- */
function decide(it,S){
  const R=FEED.rules,flip=S.styles.includes('flip'),hold=S.styles.includes('hold'),grade=S.styles.includes('grade'),p=it.p,m=it.m;
  if(p==null)return['Check','No price found. Use Price check above to look it up.'];
  const gain=it.cost?(p-it.cost)/it.cost:null;
  if(it.type==='single'){
    if(it.graded)return flip&&!hold?['Sell',`Graded (${it.grade}). Sell to a collector at a show near market.`]:['Hold',`Graded (${it.grade}). Slabs hold value better than raw cards.`];
    if(/mega hyper rare/i.test(it.rarity+' '+it.n))return['Sell',FEED.goldWarning];
    if(p<R.bulkUnder)return['Bulk lot',`Under ${usd(R.bulkUnder)} each. Sell as binder pages or bulk lots at your table.`];
    if(grade&&p>=R.gradeMinRaw)return['Grade?',`Raw ${usd(p)}. Grade only if its PSA 10 price is over ${usd(p+3*R.psaFee)} (raw + 3× the ${usd(R.psaFee)} fee) and it has sharp corners, even borders and no scratches.`];
    const t=norm(it.set+' '+it.n),vintage=(FEED.vintageSets||[]).some(v=>t.includes(norm(v)));
    if(vintage)return hold?['Hold','Older cards are still the strongest gainers.']:['Sell','Older card in demand: sell at or near market.'];
    if(flip)return['Sell','Modern single. Turn it into cash for your next flip.'];
    return['Hold','Fine to keep. Review it monthly.'];
  }
  if(m){
    if(m.trend==='down')return hold&&!flip?['Hold?',`${m.change}. ${m.note}`]:['Sell',`${m.change}. ${m.note}`];
    if(m.trend==='soft')return flip?['Sell',`${m.change}. ${m.note}`]:['Hold?',`${m.change}. Only hold if you're fine riding it down.`];
    return hold?['Hold',m.note]:(gain!=null&&gain>=.5?['Sell',`Up ${Math.round(gain*100)}% on what you paid. The price is steady, so there's no rush, but it's a solid profit to lock in.`]:['Hold',m.note]);
  }
  if(gain!=null&&gain>=.5&&flip)return['Sell',`Up ${Math.round(gain*100)}% on what you paid.`];
  return hold?['Hold','Sealed product usually holds up. Check again next week.']:['Sell','Quick-flip style: sell sealed you don\'t plan to open.'];
}
/* card show price as a share of market: the visitor's own percent from Preferences, or 80% */
const BASE_PCT=()=>+(FEED.rules.showPlay)||.8;
const showPct=()=>{const v=sellPct();return v?v/100:BASE_PCT()};
const pctTxt=v=>(+(v*100).toFixed(1))+'%';
const STALE_DAYS=4,BUY_DAYS=7;
/* a play ends at b.ends ("2026-12-21T18:00:00-05:00", or a plain date = end of that day), or 7 days after its store price was checked */
function buyOver(b){
  const now=new Date(),e=String(b.ends||'').trim();
  if(e){const d=/^\d{4}-\d{2}-\d{2}$/.test(e)?new Date(+parseDate(e)+864e5):new Date(e);if(isFinite(d)&&now>=d)return true;}
  const c=b.retailChecked||FEED.updated;return !!c&&(today-parseDate(c))/864e5>=BUY_DAYS;}
function net(p,S){const R=FEED.rules,o={};
  if(S.sells.includes('show'))o['a card show (cash)']=p*showPct();
  if(S.sells.includes('fb'))o['Facebook/Instagram (PayPal G&S)']=p-(p*R.paypalPct+R.paypalFixed);
  if(S.sells.includes('online'))o['eBay/TCGplayer (before shipping)']=p-(p*R.ebayPct+R.ebayFixed);
  if(S.sells.includes('shop'))o['a local shop']=p*R.shopPays;
  return Object.entries(o).sort((a,b)=>b[1]-a[1])[0]||['in person',p*showPct()];}

/* ---------- report ---------- */
/* restock rows: Date | Store (type badge under it) | Products (store price), tip opens under the row.
   Reads the new format (type, stores, moreStores, links[{store,url}] for raffle drawing pages,
   products[{name,retail,msrp,tcgId,links[{store,url}]}], tip) and still reads the old one (name, msrp, where, flip).
   retail = realistic price range at major retailers (e.g. "$55–$62"); MSRP shows only as a small label, or as the price when no store price was found.
   img = the store's or publisher's own photo URL of this exact product (tried first); tcgId = TCGplayer product ID (photos[] + photoNote when there's no exact match): the photo comes from TCGplayer's image server; tap it for a big photo with store buttons
   (or "Search on TCGplayer" when no store page is known). Only https links are shown. */
function prodPrice(p){
  const r=(p.retail||'').trim(),m=(p.msrp||'').trim();
  if(r&&!/^not found$/i.test(r))return `<i>${esc(r)}</i>${m?`<small>MSRP ${esc(m)}</small>`:''}`;
  if(m)return `<i>MSRP ${esc(m)}</i><small>Store price not found</small>`;
  return `<i>Price TBA</i>`;}
/* a drop is unconfirmed when status says so or its tip starts with "Unconfirmed"; unconfirmed products never show as plays */
const isUnc=d=>d.status==='unconfirmed'||/^\s*unconfirmed\b/i.test(d.tip||d.note||'');
const DROP_TYPES=['Restock','New release','Raffle','Preorder'];
const LINK_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3"/><path d="M14 4h6v6"/><path d="M20 4l-9 9"/></svg>';
function okLinks(a){return (Array.isArray(a)?a:[]).filter(l=>l&&/^https:\/\//i.test(String(l.url||'').trim())).map(l=>({store:String(l.store||'Store').trim(),url:String(l.url).trim()}));}
/* photo IDs: tcgId = this exact product; photos = TCGplayer IDs of what's inside (multi-packs, bundles) or the closest match, shown with photoNote */
function cdn(id,size){id=String(id??'').trim();return /^\d+$/.test(id)?`https://tcgplayer-cdn.tcgplayer.com/product/${id}_${size}.jpg`:'';}
function photoIds(p){const ex=String(p.tcgId??'').trim();if(/^\d+$/.test(ex))return {ids:[ex],exact:true};
  return {ids:(Array.isArray(p.photos)?p.photos:[]).map(x=>String(x).trim()).filter(x=>/^\d+$/.test(x)).slice(0,4),exact:false};}
function okImg(u){u=String(u??'').trim();return /^https:\/\/[^\s"'<>]+$/i.test(u)?u:'';}
/* one exact picture: img (the store's or publisher's own photo of this exact product) first, then the TCGplayer photo; each falls back to the next */
function exactChain(p,big){const c=[],u=okImg(p.img),ex=String(p.tcgId??'').trim();if(u)c.push(u);
  if(/^\d+$/.test(ex)){c.push(cdn(ex,big?'in_1000x1000':'200w'));if(big)c.push(cdn(ex,'400w'));}return c;}
function imgTag(chain,alt,fail,extra){if(!chain.length)return fail;
  return `<img src="${esc(chain[0])}" alt="${esc(alt)}" ${extra||''} data-alt="${esc(chain.slice(1).join(' '))}" data-fail="${esc(fail)}" onerror="imgNext(this)">`;}
function imgNext(el){const a=(el.dataset.alt||'').split(' ').filter(Boolean);if(a.length){el.dataset.alt=a.slice(1).join(' ');el.src=a[0];}else el.replaceWith(el.dataset.fail||'📦');}
function tcgImg(p,size){return cdn(photoIds(p).ids[0],size);}
function prodCell(p,d,gi,pi){
  const ec=exactChain(p,false),ph=photoIds(p),links=okLinks(p.links);
  const chain=ec.length?ec:ph.ids.slice(0,1).map(id=>cdn(id,'200w')),n=ec.length?1:ph.ids.length;
  return `<span class="pr ph"><button type="button" class="thumb" data-z="${gi}.${pi}" aria-label="${chain.length?'Bigger photo of ':'Details for '}${esc(p.name)}">`+
    imgTag(chain,'','📦','loading="lazy"')+(n>1?`<span class="pc">+${n-1}</span>`:'')+`</button>`+
    `<span>${esc(p.name)} ${prodPrice(p)}`+
    (links.length?`<span class="slinks">${links.map(l=>`<a class="slink" href="${esc(l.url)}" target="_blank" rel="noopener">${LINK_SVG}${esc(l.store)}</a>`).join('')}</span>`:'')+
    `</span></span>`;
}
let DROPS_SHOWN=[];
function dropRow(d,i){
  const dt=parseDate(d.date),type=DROP_TYPES.includes(d.type)?d.type:'New release';
  const list=Array.isArray(d.stores)?d.stores.filter(Boolean):(d.where?[d.where]:[]);
  const more=!!d.moreStores||list.length>3,stores=list.slice(0,3);
  const prods=Array.isArray(d.products)&&d.products.length?d.products:[{name:d.name,msrp:d.msrp}];
  const tip=d.tip||d.flip||'';
  const rl=okLinks(d.links);
  DROPS_SHOWN[i]={d,prods};
  return `<tr><td class="dt"><b>${esc(dt.toLocaleDateString('en-US',{month:'short',day:'numeric'}))}</b><span>${esc(dt.toLocaleDateString('en-US',{weekday:'short'}))}</span></td>`+
    `<td class="st">${stores.length?stores.map(x=>`<span>${esc(x)}</span>`).join('')+(more?'<span class="more">and most retailers</span>':''):`<span>${more?'Most retailers':'Stores TBA'}</span>`}<span class="ty ${type.split(' ')[0]}">${esc(type)}</span>${isUnc(d)?'<span class="ty Unc" style="background:#fff;color:#a03a00;border:1px dashed #c4561a;padding:1px 6px">Unconfirmed</span>':''}</td>`+
    `<td>${rl.map(l=>`<a class="rafl" href="${esc(l.url)}" target="_blank" rel="noopener">🎟️ ${rl.length>1?esc(l.store)+' drawing':'Enter drawing'} ›</a>`).join('')}`+
    `${prods.map((p,pi)=>prodCell(p,d,i,pi)).join('')}`+
    (tip?`<button type="button" class="tipb" aria-expanded="false" data-tip="${esc(tip)}">💡 Tip</button>`:'')+`</td></tr>`;
}
function openZoom(btn){
  const [gi,pi]=btn.dataset.z.split('.').map(Number),row=DROPS_SHOWN[gi];if(!row)return;
  const p=row.prods[pi]||{},z=$('#zoom'),zi=z.querySelector('.zi'),ec=exactChain(p,true),NA='Photo not available yet';
  const ph=ec.length?{ids:[],exact:true}:photoIds(p);
  zi.classList.toggle('multi',ph.ids.length>1);
  zi.innerHTML=ec.length?imgTag(ec,p.name,NA):ph.ids.length?ph.ids.map(id=>imgTag([cdn(id,'in_1000x1000'),cdn(id,'400w')],p.name,NA)).join(''):NA;
  const note=z.querySelector('.zn');note.hidden=ph.exact||!ph.ids.length;
  note.textContent=p.photoNote?String(p.photoNote):'Photo shows what’s inside, not the exact package.';
  z.querySelector('h3').textContent=p.name||'';
  z.querySelector('p').innerHTML=prodPrice(p).replace(/<small>/g,' · ').replace(/<\/small>/g,'');
  let btns=okLinks(p.links).map(l=>`<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.store)} ›</a>`);
  if(!btns.length)btns=okLinks(row.d.links).map(l=>`<a href="${esc(l.url)}" target="_blank" rel="noopener">🎟️ ${esc(l.store)} drawing ›</a>`);
  if(!btns.length)btns=[`<a href="https://www.tcgplayer.com/search/all/product?q=${encodeURIComponent(p.name||'')}" target="_blank" rel="noopener">Search on TCGplayer ›</a>`];
  z.querySelector('.zb').innerHTML=btns.join('')+'<button type="button" data-close>Close</button>';
  z.showModal();
}
function toggleTip(btn){
  const tb=btn.closest('tbody'),row=btn.closest('tr'),wasOpen=btn.getAttribute('aria-expanded')==='true';
  tb.querySelectorAll('.tiprow').forEach(r=>r.remove());
  tb.querySelectorAll('.has-tip').forEach(r=>r.classList.remove('has-tip'));
  tb.querySelectorAll('.tipb').forEach(b=>{b.setAttribute('aria-expanded','false');b.textContent='💡 Tip'});
  if(wasOpen)return;
  const tr=document.createElement('tr');tr.className='tiprow';
  tr.innerHTML=`<td colspan="3"><div class="tipbox"><b>Flip tip:</b> ${esc(btn.dataset.tip)}</div></td>`;
  row.after(tr);row.classList.add('has-tip');btn.setAttribute('aria-expanded','true');btn.textContent='✕ Hide tip';
}
document.addEventListener('click',e=>{const b=e.target.closest('#drops .tipb');if(b)toggleTip(b);const t=e.target.closest('#drops .thumb');if(t)openZoom(t);
  const z=e.target.closest('#zoom');if(z){const r=z.getBoundingClientRect();if(e.target.closest('[data-close]')||(e.target===z&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)))z.close();}});
function renderFeed(){
  const S=settings(),g=S.games.length?S.games:['pokemon'];
  $('#headline').textContent=FEED.headline||'Your weekly plan: what to sell, hold, grade and buy.';
  $('#week').textContent=`${FEED.week} · Updated ${parseDate(FEED.updated).toLocaleDateString('en-US',{month:'short',day:'numeric'})} · RI + nearby MA/CT`;
  /* out-of-date notice: no update in 4 days or more */
  {const age=Math.round((today-parseDate(FEED.updated))/864e5),old=age>=STALE_DAYS,b=$('#stale');b.hidden=!old;
   if(old){b.firstElementChild.textContent=`⚠️ This page may be out of date. The last update was ${age} days ago, so check prices and dates before you buy. Price check still uses its own daily prices.`;
     $('#headline').textContent='Your weekly plan is waiting for an update';}}
  $('#upd').textContent=parseDate(FEED.updated).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'});
  $('#area').textContent=(FEED.area||'')+'. Past dates drop off automatically.';
  $('#rule-flip').textContent=usd0(FEED.rules.minFlipProfit);$('#rule-fee').textContent=usd(FEED.rules.psaFee);
  $('#points').innerHTML=FEED.keyPoints.map(p=>`<li>${esc(p)}</li>`).join('');
  const dr=FEED.drops.filter(d=>parseDate(d.date)>=today&&g.includes(d.game));
  DROPS_SHOWN=[];$('#drops tbody').innerHTML=dr.length?dr.map(dropRow).join(''):'<tr><td colspan="3" class="muted">No upcoming restocks or releases listed this week.</td></tr>';
  renderCal();
  $('#risks').innerHTML=FEED.risks.map(r=>`<li>${esc(r)}</li>`).join('');
  $('#sources').innerHTML=FEED.sources.map(s=>/^https:\/\//.test(s.url)?`<li><a href="${esc(s.url)}" rel="noopener">${esc(s.title)}</a></li>`:`<li>${esc(s.title)}</li>`).join('');
}

/* ---------- calendar ---------- */
/* Items come from market.json: shows, drops (restocks/releases) and events (promos, prereleases, release events).
   An event may have endDate for a multi-day run (e.g. a prerelease weekend). */
const CAL={y:today.getFullYear(),m:today.getMonth(),sel:null,all:false,hide:new Set(store.get('cvw-cal-hide')||[])};
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function calItems(){
  const g=(()=>{const x=settings().games;return x.length?x:['pokemon']})(),out=[];
  (FEED.shows||[]).forEach(d=>{const a=parseDate(d.date),b=d.endDate?parseDate(d.endDate):a;
    for(let t=new Date(a);t<=b&&out.length<2000;t.setDate(t.getDate()+1))out.push({k:'show',date:iso(t),d});});
  (FEED.drops||[]).filter(d=>g.includes(d.game||'pokemon')).forEach(d=>out.push({k:'rs',date:d.date,d}));
  (FEED.events||[]).filter(d=>g.includes(d.game||'pokemon')).forEach(d=>{
    const a=parseDate(d.date),b=d.endDate?parseDate(d.endDate):a;
    for(let t=new Date(a);t<=b&&out.length<2000;t.setDate(t.getDate()+1))out.push({k:'event',date:iso(t),d});});
  return out.filter(x=>parseDate(x.date)>=today&&!CAL.hide.has(x.k));
}
function byDay(items){const m={};items.forEach(x=>(m[x.date]=m[x.date]||[]).push(x));const o={show:0,event:1,rs:2};Object.values(m).forEach(a=>a.sort((p,q)=>o[p.k]-o[q.k]));return m}
function calRange(){const all=[...(FEED.shows||[]),...(FEED.drops||[]),...(FEED.events||[])].map(d=>parseDate(d.endDate||d.date)).filter(d=>d>=today);
  const last=all.length?new Date(Math.max(...all)):today;return{y0:today.getFullYear(),m0:today.getMonth(),y1:last.getFullYear(),m1:last.getMonth()}}
function evCard(x,showDate){
  const d=x.d,dt=parseDate(x.date),when=esc(dt.toLocaleDateString('en-US',{month:'short',day:'numeric'}));
  let kind,title,rows=[],tip='';
  if(x.k==='show'){kind='Card show';title=d.name;const span=d.endDate?`${fmtDate(d.date)} – ${fmtDate(d.endDate)}`:'';
    const addr=d.address||'',where=[d.venue,addr||d.where].filter(Boolean).join(', ')||d.where;
    rows=[['When',[span||(showDate?when:''),d.time].filter(Boolean).join(', ')],['Where',where],['Drive',d.drive?d.drive+' from '+(FEED.origin||'Providence'):''],['Host',d.organizer],['Notes',d.notes]];}
  else if(x.k==='event'){kind=d.type||'Event';title=d.name;const span=d.endDate?`${fmtDate(d.date)} – ${fmtDate(d.endDate)}`:'';rows=[['When',[span||(showDate?when:''),d.time].filter(Boolean).join(', ')],['Where',d.where],['Promo',d.promo],['Host',d.organizer],['Notes',d.notes]];}
  else{const type=DROP_TYPES.includes(d.type)?d.type:'New release',st=Array.isArray(d.stores)?d.stores.filter(Boolean).slice(0,3):[];
    kind=type;const prods=Array.isArray(d.products)&&d.products.length?d.products:[{name:d.name,msrp:d.msrp}];
    title=prods.map(p=>p.name).join(' + ');rows=[['When',showDate?when:''],['Stores',st.length?st.join(', ')+(d.moreStores?' and most retailers':''):(d.moreStores?'Most retailers':'Stores TBA')],['Store price',prods.map(p=>p.retail&&!/^not found$/i.test(p.retail)?p.retail:'not found').join(' / ')],['MSRP',prods.map(p=>p.msrp||'TBA').join(' / ')]];tip=d.tip||d.flip||'';}
  const game=(x.k!=='show'&&d.game==='onepiece')?' · One Piece':'';
  /* shows and events: optional games[], tables, admission, link, source{title,url}, verified (YYYY-MM-DD), status ('unconfirmed'), isNew */
  const ok=u=>typeof u==='string'&&/^https:\/\//.test(u);
  let chips='',links='',chk='';
  if(x.k!=='rs'){
    const c=[...(Array.isArray(d.games)?d.games.map(g=>[g,'g']):[]),...(d.tables?[[/table/i.test(d.tables)?d.tables:d.tables+' tables','']]:[]),...(d.admission?[[d.admission,'']]:[])];
    chips=c.length?`<div class="chips">${c.map(([t,cl])=>`<span class="chip ${cl}">${esc(t)}</span>`).join('')}</div>`:'';
    const src=d.source&&ok(d.source.url)&&d.source.url!==d.link?d.source:null;
    links=(ok(d.link)||src)?`<div class="links">${ok(d.link)?`<a href="${esc(d.link)}" target="_blank" rel="noopener">Event page ↗</a>`:''}${src?`<a class="alt" href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.title||'Source')} ↗</a>`:''}</div>`:'';
    chk=d.verified?`<div class="chk">${d.status==='unconfirmed'?'Last seen':'Checked'} ${esc(fmtDate(d.verified))}${d.status==='unconfirmed'?' · call ahead before you go':''}</div>`:'';
  }
  const tags=(isUnc(d)?'<span class="unc">UNCONFIRMED</span>':'')+(d.isNew?'<span class="new">NEW</span>':'');
  return `<div class="ev ${x.k}"><div class="k"><span class="dot ${x.k}"></span>${esc(kind)}${game}${tags}${d.example?'<span class="ex">EXAMPLE</span>':''}</div><b class="t">${esc(title)}</b>`+chips+
    `<dl>${rows.filter(r=>r[1]).map(r=>`<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl>`+links+chk+
    (tip?`<div class="tipbox"><b>Flip tip:</b> ${esc(tip)}</div>`:'')+`</div>`;
}
function renderCal(){
  if(!FEED)return;
  const tu=FEED.tellUs&&FEED.tellUs.url;if(typeof tu==='string'&&/^(https:\/\/|mailto:)/.test(tu)){$('#cal-tell-a').href=tu;$('#cal-tell-a').textContent=FEED.tellUs.label||'Tell us';$('#cal-tell').hidden=false}
  const R=calRange(),m=byDay(calItems()),first=new Date(CAL.y,CAL.m,1),days=new Date(CAL.y,CAL.m+1,0).getDate();
  const mName=first.toLocaleDateString('en-US',{month:'long'});
  $('#cal-m').textContent=first.toLocaleDateString('en-US',{month:'long',year:'numeric'});
  $('#cal-prev').disabled=CAL.y*12+CAL.m<=R.y0*12+R.m0;$('#cal-next').disabled=CAL.y*12+CAL.m>=R.y1*12+R.m1;
  if(!CAL.sel||parseDate(CAL.sel).getMonth()!==CAL.m||parseDate(CAL.sel).getFullYear()!==CAL.y){
    const keys=Object.keys(m).filter(k=>k.startsWith(iso(first).slice(0,7))).sort();
    CAL.sel=keys.includes(iso(today))?iso(today):(keys[0]||null);if(!CAL.sel)CAL.all=true;}
  let h=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(w=>`<div class="wd">${w}</div>`).join('')+'<div></div>'.repeat(first.getDay());
  for(let i=1;i<=days;i++){const dt=new Date(CAL.y,CAL.m,i),k=iso(dt),it=m[k]||[],past=dt<today;
    const dots=it.slice(0,4).map(x=>`<span class="dot ${x.k}"></span>`).join('')+(it.length>4?'<span class="more">+'+(it.length-4)+'</span>':'');
    const lab=dt.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'})+(it.length?`, ${it.length} item${it.length>1?'s':''}`:'');
    h+=`<button type="button" class="day${past?' past':''}${+dt===+today?' today':''}${k===CAL.sel&&!CAL.all?' sel':''}" data-d="${k}" aria-label="${esc(lab)}"${past?' disabled':''}><span class="n">${i}</span><span class="dots">${dots}</span></button>`;}
  $('#cal-g').innerHTML=h;
  let L='';
  if(CAL.all||!CAL.sel){const keys=Object.keys(m).filter(k=>k.startsWith(iso(first).slice(0,7))).sort();
    L=`<h4>All of ${esc(mName)}</h4>`+(keys.length?keys.map(k=>`<div class="dh">${esc(parseDate(k).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'}))}</div>`+m[k].map(x=>evCard(x,false)).join('')).join(''):`<p class="muted small">Nothing listed for the rest of ${esc(mName)} yet.</p>`);}
  else{const it=m[CAL.sel]||[];
    L=`<h4>${esc(parseDate(CAL.sel).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'}))}</h4><button type="button" class="lk" id="cal-all">See all of ${esc(mName)}</button>`+
      (it.length?it.map(x=>evCard(x,false)).join(''):'<p class="muted small">Nothing listed this day.</p>');}
  $('#cal-list').innerHTML=L;
  $('#cal-leg').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(!CAL.hide.has(b.dataset.k))));
}
$('#cal-g').addEventListener('click',e=>{const b=e.target.closest('.day');if(!b||b.disabled)return;CAL.sel=b.dataset.d;CAL.all=false;renderCal()});
$('#cal-list').addEventListener('click',e=>{if(e.target.id==='cal-all'){CAL.all=true;renderCal()}});
$('#cal-prev').addEventListener('click',()=>{CAL.m--;if(CAL.m<0){CAL.m=11;CAL.y--}CAL.sel=null;CAL.all=false;renderCal()});
$('#cal-next').addEventListener('click',()=>{CAL.m++;if(CAL.m>11){CAL.m=0;CAL.y++}CAL.sel=null;CAL.all=false;renderCal()});
$('#cal-leg').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const k=b.dataset.k;CAL.hide.has(k)?CAL.hide.delete(k):CAL.hide.add(k);store.set('cvw-cal-hide',[...CAL.hide]);renderCal()});
function invItems(S){return INV.map(it=>{const [f,w]=decide(it,S);return{...it,f,w,v:(it.p||0)*it.q}})}
/* one buy in Top moves: store prices as bullets, then the math as bullets.
   retailStores = [{store, price (number|null), seller, stock}], retailChecked = "YYYY-MM-DD". Falls back to retailNote text. */
function buyBlock(b){
  const st=Array.isArray(b.retailStores)?b.retailStores.filter(x=>x&&x.store):[];
  const chk=b.retailChecked?` <span class="muted">(checked ${esc(fmtDate(b.retailChecked))})</span>`:'';
  const stores=st.length?`<div class="bh">Store prices${chk}</div><ul>${st.map(x=>`<li><b>${esc(x.store)}:</b> ${x.price!=null&&x.price!==''?usd(+x.price):'not found'}${x.price!=null&&x.price!==''&&x.seller?` <span class="muted">sold by ${esc(x.seller)}</span>`:''}${x.stock?` <span class="muted">· ${esc(x.stock)}</span>`:''}</li>`).join('')}</ul>`
    :(b.retailNote?`<div class="bh">Store prices</div><ul><li>${esc(b.retailNote)}</li></ul>`:'');
  const buy=b.byMsrp?`MSRP ${usd(b.base)} <span class="muted">(no store price found)</span>`:`${usd(b.base)}${b.retailRange?` <span class="muted">(stores: ${esc(b.retailRange)})</span>`:''}`;
  return `<div><b>${esc(b.name)}</b> <span class="bp">≈ ${usd(b.pr)} profit each at ${b.chan==='show'?'a show':esc(b.chanName)}</span>${b.fb!=null?`<div class="small muted">Facebook/Instagram: ${b.fb<0?'about '+usd(-b.fb)+' loss':'≈ '+usd(b.fb)+' profit'} at full market price, after PayPal fees</div>`:''}${stores}<div class="bh">The math</div><ul>`+
    `<li><b>Buy price used:</b> ${buy}</li><li><b>With ${+(R_TAX*100).toFixed(2)}% tax:</b> ${usd(b.c)}</li><li><b>TCGplayer market:</b> ${usd(b.resale)}</li><li><b>${b.chan==='show'?`Show price (${pctTxt(showPct())} of market)`:'What you keep'}:</b> ${usd(b.sale)} <span class="muted">(${Math.round(b.mg*100)}% margin)</span></li>`+
    `${b.where?`<li><b>Where:</b> ${esc(b.where)}</li>`:''}${b.note?`<li>${esc(b.note)}${b.chan==='show'&&showPct()!==BASE_PCT()?` <span class="muted">(This note assumes selling at ${pctTxt(BASE_PCT())} of market.)</span>`:''}</li>`:''}</ul></div>`;}
let R_TAX=0.07;
function renderMoves(){
  $('#rule-sell').textContent=pctTxt(showPct());
  const S=settings(),R=FEED.rules,tax=R.tax[S.state]??R.tax.Other,games=S.games.length?S.games:['pokemon'];R_TAX=tax;
  const items=invItems(S),mv=[];
  const nextShow=FEED.shows.find(d=>parseDate(d.date)>=today);
  const sell=items.filter(r=>r.f==='Sell');
  if(sell.length){const sellV=sell.reduce((a,r)=>a+r.v,0),[chan,cash]=net(sellV,S),top=[...sell].sort((a,b)=>b.v-a.v).slice(0,5);
    const showTxt=S.sells.includes('show')&&nextShow?` Next show: ${nextShow.name}, ${fmtDate(nextShow.date)} at ${nextShow.time} (${nextShow.drive}).`:'';
    mv.push({t:`Sell ${sell.length} flagged item${sell.length>1?'s':''} worth about ${usd0(sellV)}`,tags:[`≈ ${usd0(cash)} after fees`,'Low risk','This week'],
      p:`Start with ${top.map(r=>r.n).slice(0,3).join(', ')}. Of the places you sell, ${chan} keeps the most after fees.${showTxt}`,
      d:`<table class="t">${top.map(r=>`<tr><td>${esc(r.n)}${r.q>1?' ×'+r.q:''}</td><td class="r">${usd(r.v)}</td></tr>`).join('')}</table><p class="small muted">At a show, ask 90% of market and accept 80–85%. On Facebook/Instagram, list near market and take offers down to about 85%.</p>`});}
  const skips=[];
  if(S.styles.includes('flip')&&S.budget>0){
    /* main profit = selling at a card show for 80% of market; if this visitor doesn't sell at shows, the best place they do sell */
    const atShow=S.sells.includes('show')||!S.sells.length;
    const all=(FEED.buys||[]).filter(b=>games.includes(b.game)&&+(b.retail||b.msrp)>0&&+b.resale>0&&!buyOver(b)&&!isUnc(b)).map(b=>{
      const base=+(b.retail||b.msrp),c=base*(1+tax),[chanName,best]=net(b.resale,S),sale=atShow?b.resale*showPct():best,pr=sale-c;
      const fb=atShow&&S.sells.includes('fb')?b.resale-(b.resale*R.paypalPct+R.paypalFixed)-c:null;
      return{...b,base,byMsrp:!b.retail,c,sale,pr,mg:pr/c,fb,chan:atShow?'show':'other',chanName}});
    const passes=b=>!b.skip&&b.pr>=R.minFlipProfit&&(!S.margin||b.mg*100>=S.margin);
    const ok=all.filter(passes).sort((a,b)=>b.pr-a.pr);
    skips.push(...all.filter(b=>!passes(b)).sort((a,b)=>a.pr-b.pr).slice(0,3));
    const at=atShow?'at a show':'after fees';
    if(ok.length){let left=S.budget*.6;const plan=[];for(const b of ok){const n=Math.min(4,Math.floor(left/b.c));if(n>0){plan.push({...b,n});left-=n*b.c}}
      if(plan.length){const spend=plan.reduce((a,b)=>a+b.n*b.c,0),prof=plan.reduce((a,b)=>a+b.n*b.pr,0);
        mv.push({t:`Buy at retail only: ${plan.map(b=>`${b.n}× ${b.name}`).join(', ')}`,tags:[`Spend ≈ ${usd0(spend)}`,'Medium risk',`≈ ${usd0(prof)} profit ${at}`],
          p:`Sized to about 60% of your ${usd0(S.budget)} budget so you keep cash on hand.${S.margin?` Only buys that clear your ${S.margin}% margin.`:''} Sell within the week.`,
          d:`<div class="bl">${plan.map(buyBlock).join('')}</div><p class="small muted">Costs use what major New England stores actually list today, not MSRP.${atShow?` Profit assumes you sell at a show for ${pctTxt(showPct())} of market.`:''}</p>`});}
      else mv.push({t:`Worth buying, but over your budget: ${ok[0].name}`,tags:[`≈ ${usd0(ok[0].c)} each`],p:`One costs more than 60% of your ${usd0(S.budget)} budget. It makes about ${usd0(ok[0].pr)} ${at}.`,d:`<div class="bl">${buyBlock(ok[0])}</div>`});}
    else{const best=[...all].filter(b=>!b.skip).sort((a,b)=>b.mg-a.mg)[0];
      mv.push({t:'No retail buys clear a profit right now',tags:['Spend $0'],p:S.margin&&best?`Nothing on the list makes ${S.margin}% ${at} after tax. The closest is ${best.name} at about ${Math.round(best.mg*100)}%.`:`Nothing on the list makes at least ${usd0(R.minFlipProfit)} ${at} after tax.`,d:''});}
  }
  const gr=items.filter(r=>r.f==='Grade?').sort((a,b)=>b.p-a.p).slice(0,3);
  if(gr.length)mv.push({t:`Check ${gr.length} card${gr.length>1?'s':''} for grading`,tags:[`≈ ${usd0(gr.length*R.psaFee)} in fees`,'Medium risk','Slow money'],
    p:`${gr.map(r=>r.n).join(', ')}. Look up each card's PSA 10 sold price first, and send only clean cards.`,d:''});
  if(S.styles.includes('hold'))mv.push({t:'For long holds: buy steady products, not hype',tags:['Patient money'],p:(FEED.holdIdeas||[])[0]||'',d:`<ul class="small">${(FEED.holdIdeas||[]).map(h=>`<li>${esc(h)}</li>`).join('')}</ul>`});
  if(!sell.length&&S.sells.includes('show')&&nextShow)mv.push({t:`Sell at ${nextShow.name}`,tags:[fmtDate(nextShow.date),nextShow.drive],p:`Price your table with the Profit Analyzer: ask about 90% of market, and expect most sales at 80–85%.`,d:''});
  mv.push({t:'Keep the rest of your cash',tags:['Spend $0','Saves money'],p:'If nothing else here clears a profit, waiting is the best move. Watch out for preorder scams and prices driven by hype.',d:''});
  $('#moves-sub').innerHTML=`Sized for a ${esc(usd0(S.budget))} weekly budget, ${esc(S.styles.map(s=>({flip:'quick flips',hold:'long holds',grade:'grading'})[s]).join(' + ')||'mixed style')}${S.margin?`, ${esc(S.margin)}% minimum margin`:''}${S.sells.includes('show')||!S.sells.length?`, selling at ${pctTxt(showPct())} of market`:''}. <a href="#you">Change your preferences</a>${INV.length?'':' or <a href="#inventory">add your inventory</a> for sell and grade moves'}.`;
  /* Skip this week: up to 3 products that don't clear a profit, with one line on why (b.skipWhy from market.json, or worked out here) */
  const why=b=>{const price=`About ${usd0(b.c)} after tax`,m=Math.abs(b.pr),where=b.chan==='show'?'at a show':'after fees';
    if(b.pr<-.5)return`${price}, so you'd lose about ${usd0(m)} ${where}.`;
    if(b.pr<R.minFlipProfit)return b.pr<.5?`${price}, so you'd only break even ${where}.`:`${price}, for only about ${usd0(m)} profit ${where}.`;
    if(b.skip)return b.skipWhy?String(b.skipWhy):'The numbers look fine, but the risk is too high this week.';
    return`Makes about ${Math.round(b.mg*100)}%, under your ${S.margin}% minimum.`;};
  $('#skips').hidden=!skips.length;
  $('#skips').innerHTML=skips.length?`<h3>Skip this week</h3><ul>${skips.map(b=>`<li><span class="sx" aria-hidden="true">✕</span><div><b>${esc(b.name)}</b> <span class="muted">${b.byMsrp?'MSRP ':''}${usd(b.base)}</span><br>${esc(why(b))}</div></li>`).join('')}</ul>`:'';
  $('#moves').innerHTML=mv.slice(0,5).map((m,i)=>`<article class="m"><div class="n">${i+1}</div><h3>${esc(m.t)}</h3><div>${m.tags.map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div><div><p>${esc(m.p)}</p>${m.d?`<details><summary>Math and notes</summary>${m.d}</details>`:''}</div></article>`).join('');
}
function renderInvReport(){
  const S=settings(),items=invItems(S);
  const tot=items.reduce((a,r)=>a+r.v,0),sealed=items.filter(r=>r.type==='sealed').reduce((a,r)=>a+r.v,0);
  const sellV=items.filter(r=>r.f==='Sell').reduce((a,r)=>a+r.v,0),[chan,cash]=net(sellV,S);
  const known=items.filter(r=>r.cost!=null&&r.p!=null),paid=known.reduce((a,r)=>a+r.cost*r.q,0),kv=known.reduce((a,r)=>a+r.v,0);
  $('#r-title').textContent='Your inventory, item by item';
  $('#kpis').innerHTML=[[usd0(tot),'At market'],[usd0(sealed),'Sealed'],[usd0(tot-sealed),'Singles'],[usd0(sellV),`Flagged to sell (≈ ${usd0(cash)} via ${chan.split(' (')[0]})`],(known.length||!items.length)?[(kv>paid?'+':kv<paid?'−':'')+usd0(Math.abs(kv-paid)),'Gain where you entered cost']:null,[items.reduce((a,r)=>a+r.q,0),'Items']].filter(Boolean).map(([b,s])=>`<div><b>${esc(b)}</b><span class="small muted">${esc(s)}</span></div>`).join('');
  const est=items.filter(r=>r.est).length,miss=items.filter(r=>r.p==null).length;
  $('#inv-note').textContent=!items.length?'Nothing uploaded yet. Add your inventory above to fill in these numbers and see an action for each item.':`${items.length} lines read.`+(est?` ${est} price${est>1?'s':''} filled in from this week's market data.`:'')+(miss?` ${miss} item${miss>1?'s have':' has'} no price; look ${miss>1?'them':'it'} up in Price check.`:'')+' Tap an item to price it in the Profit Analyzer.';
  window.__items=items;renderInv();
}
function renderInv(){
  const items=window.__items||[],q=$('#q').value.trim().toLowerCase(),ff=$('#ff').value;
  const list=items.map((r,i)=>({...r,i})).filter(r=>(!q||(r.n+' '+r.set).toLowerCase().includes(q))&&(!ff||r.f===ff)).sort((a,b)=>b.v-a.v);
  $('#inv tbody').innerHTML=list.length?list.map(r=>`<tr data-i="${r.i}" style="cursor:pointer"><td><b>${esc(r.n)}</b>${r.set?` <span class="small muted">${esc(r.set)}</span>`:''}${r.graded?` <span class="small muted">${esc(r.grade)}</span>`:''}</td><td class="r">${r.q}</td><td class="r">${r.p!=null?usd(r.p)+(r.est?'*':''):'—'}</td><td class="r">${usd(r.v)}</td><td><span class="f f-${esc(r.f.replace(/[^A-Za-z]/g,'-'))}">${esc(r.f)}</span></td><td class="small">${esc(r.w)}</td></tr>`).join(''):(items.length?'<tr><td colspan="6" class="muted" data-l="" style="padding-inline-start:0!important">No items match.</td></tr>':'<tr><td colspan="6" class="muted" data-l="" style="padding-inline-start:0!important">No items yet. Upload a file or paste a list above.</td></tr>');
  $('#cnt').textContent=`Showing ${list.length} of ${items.length}.`+(items.some(r=>r.est)?' * price from this week\'s market data.':'');
}
$('#q').addEventListener('input',renderInv);$('#ff').addEventListener('input',renderInv);
$('#inv tbody').addEventListener('click',e=>{const tr=e.target.closest('tr[data-i]');if(!tr)return;const r=(window.__items||[])[+tr.dataset.i];if(r&&r.p!=null){pick({name:r.n,meta:(r.set||'Your inventory')+(r.q>1?` · qty ${r.q}`:''),p:r.p});$('#calc').scrollIntoView({behavior:'smooth',block:'center'})}});

/* ---------- price check ---------- */
const PRICES={},LOADING={};
function loadPrices(g){if(PRICES[g])return Promise.resolve(PRICES[g]);if(LOADING[g])return LOADING[g];
  return LOADING[g]=fetch(`prices-${g}.json`,{cache:'no-cache'}).then(r=>{if(!r.ok)throw 0;return r.json()}).then(d=>{d.idx=d.rows.map(r=>norm(r[0]+' '+d.sets[r[1]]+' '+r[2]+' '+r[3]));return PRICES[g]=d}).catch(()=>{LOADING[g]=null;return null});}
let RES=[],SEL=-1,searchCtl=null;
async function liveSingles(q,signal){
  const r=await fetch(`https://api.tcgdex.net/v2/en/cards?name=${encodeURIComponent(q)}`,{signal});if(!r.ok)throw 0;
  const list=(await r.json()).slice(0,6),out=[];
  await Promise.all(list.map(async c=>{try{const d=await (await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(c.id)}`,{signal})).json();
    const tp=d?.pricing?.tcgplayer;if(!tp)return;
    for(const [k,v] of Object.entries(tp)){if(!v||typeof v!=='object')continue;const p=v.marketPrice??v.midPrice;if(p==null)continue;
      const off=d.set?.cardCount?.official,num=d.localId?(/^\d+$/.test(d.localId)&&off?`${d.localId}/${String(off).padStart(String(d.localId).length,'0')}`:d.localId):'';
      out.push({name:d.name,num,img:d.image?d.image+'/low.webp':null,meta:`${d.set?.name||''}${k!=='normal'?' · '+k:''}`,p:+p,low:v.lowPrice??null,live:true,url:`https://www.tcgplayer.com/search/all/product?q=${encodeURIComponent(d.name+' '+(d.set?.name||''))}`})}}catch(e){}}));
  return out;
}
async function search(){
  const q=$('#sq').value.trim(),g=document.querySelector('input[name=sg]:checked').value,type=$('#stype').value;
  if(q.length<2){$('#sstat').textContent='Type at least 2 letters.';return}
  searchCtl?.abort();searchCtl=new AbortController();const sig=searchCtl.signal;
  $('#sstat').textContent='Searching…';$('#sstat').className='status';
  const toks=norm(q).split(' ').filter(Boolean);
  const data=await loadPrices(g);let daily=[];
  if(data){for(let i=0;i<data.rows.length&&daily.length<400;i++){const t=data.idx[i];if(toks.every(k=>t.includes(k))){const r=data.rows[i];if(type&&r[7]!==type)continue;daily.push(r)}}
    daily=daily.map(r=>({name:r[2]?r[0].replace(` - ${r[2]}`,''):r[0],num:r[2],img:`https://tcgplayer-cdn.tcgplayer.com/product/${r[6]}_200w.jpg`,meta:`${data.sets[r[1]]}${r[3]?' · '+r[3]:''}${r[7]==='b'?' · Sealed':''}`,p:r[4]??r[5],low:r[5],url:`https://www.tcgplayer.com/product/${r[6]}`,score:(norm(r[0]).startsWith(toks[0])?2:0)+(r[4]!=null?1:0)}))
      .sort((a,b)=>b.score-a.score||(b.p||0)-(a.p||0)).slice(0,40);}
  let live=[];
  if(g==='pokemon'&&type!=='b'){try{live=await liveSingles(q,sig)}catch(e){}}
  if(sig.aborted)return;
  RES=[...live,...daily];SEL=-1;
  const upd=data?new Date(data.updated).toLocaleDateString('en-US',{month:'short',day:'numeric'}):null;
  $('#sstat').textContent=RES.length?`${RES.length} result${RES.length>1?'s':''}.`+(upd?` Daily prices from ${upd}.`:'')+(live.length?' Live = checked just now.':''):(data?'No matches. Try fewer words, or a set name.':'The daily price list isn\'t ready yet (it builds once a day). Live lookup works for Pokémon cards only.');
  if(!data&&!RES.length)$('#sstat').className='status err';
  $('#results').innerHTML=RES.map((r,i)=>`<button type="button" class="res" data-i="${i}">${r.img?`<img class="th" loading="lazy" src="${esc(r.img)}" alt="" onerror="this.style.visibility='hidden'">`:'<span class="th"></span>'}<b>${esc(r.name)}${cno(r)}${r.live?'<span class="live">LIVE</span>':''}</b><span class="p">${r.p!=null?usd(r.p):'—'}</span><span class="meta">${esc(r.meta)}</span><span class="meta" style="text-align:right">${r.low!=null?'low '+usd(r.low):''}</span></button>`).join('');
}
function cno(r){return r.num&&!String(r.name).includes(r.num)?` <span class="cno">${esc(r.num)}</span>`:''
}
$('#sform').addEventListener('submit',e=>{e.preventDefault();search()});
document.querySelectorAll('input[name=sg]').forEach(i=>i.addEventListener('change',()=>{if($('#sq').value.trim())search()}));
$('#stype').addEventListener('change',()=>{if($('#sq').value.trim())search()});
$('#results').addEventListener('click',e=>{const b=e.target.closest('.res');if(!b)return;SEL=+b.dataset.i;document.querySelectorAll('.res').forEach(x=>x.classList.toggle('sel',x===b));pick(RES[SEL]);if(innerWidth<760)$('#calc').scrollIntoView({behavior:'smooth',block:'start'})});

/* ---------- calculator ---------- */
let CUR=null;
function pick(r){CUR=r;$('#coffer').value='';$('#cname').innerHTML=esc(r.name)+cno(r);
  const im=$('#cimg');if(r.img){im.hidden=false;im.style.visibility='';im.onerror=()=>{im.hidden=true};im.src=r.img}else{im.hidden=true;im.removeAttribute('src')}
  $('#cmeta').innerHTML=esc(r.meta||'')+(r.url&&/^https:\/\//.test(r.url)?` · <a href="${esc(r.url)}" target="_blank" rel="noopener">See on TCGplayer</a>`:'');calc();}
const pc=n=>(Math.round(n*10)/10).toLocaleString('en-US')+'%';
function rng(){let a=parseFloat($('#cmin').value),b=parseFloat($('#cmax').value);
  const okA=isFinite(a)&&a>0,okB=isFinite(b)&&b>0;if(!okA&&!okB)return null;if(!okA)a=b;if(!okB)b=a;if(a>b)[a,b]=[b,a];return{min:a,max:b};}
function calc(){const R=rng();
  if(R)store.set('cvw-range',R);
  $('#cmk').textContent=CUR&&CUR.p!=null?usd(CUR.p):'—';
  const P=CUR&&CUR.p!=null&&CUR.p>0?CUR.p:null;
  if(R){$('#scmin').innerHTML=`<b>${P?esc(usd(P*R.min/100)):'—'}</b>${esc(pc(R.min))} · min`;$('#scmax').innerHTML=`<b>${P?esc(usd(P*R.max/100)):'—'}</b>${esc(pc(R.max))} · max`;}
  else{$('#scmin').innerHTML='<b>—</b>min';$('#scmax').innerHTML='<b>—</b>max'}
  if(P&&R){$('#ceq').textContent=`${usd(P)} × ${R.min}–${R.max}% = ${usd(P*R.min/100)} to ${usd(P*R.max/100)}`}
  else{$('#ceq').textContent=CUR&&CUR.p==null?'No market price for this item.':''}
  offer(R);}
function scaleColor(f){const S=[[227,53,13],[255,203,5],[47,179,107]],t=f<=.5?f*2:(f-.5)*2,A=S[f<=.5?0:1],B=S[f<=.5?1:2];return'rgb('+A.map((v,i)=>Math.round(v+(B[i]-v)*t)).join(',')+')'}
function offer(R){const o=parseFloat($('#coffer').value),box=$('#cmp'),lab=$('#sclab'),mk=$('#mark');
  const P=CUR&&CUR.p!=null&&CUR.p>0?CUR.p:null,has=isFinite(o)&&o>0;
  if(!P||!R||!has){mk.hidden=true;lab.innerHTML=`<div class="hint">${!P?'Pick an item to see your range.':!R?'Enter your range above.':'Enter an offer to see where it lands.'}</div>`;
    box.hidden=!has;if(has)box.innerHTML='<p class="op">Pick an item with a market price first.</p>';return}
  const op=o/P*100,f=R.max>R.min?Math.min(1,Math.max(0,(op-R.min)/(R.max-R.min))):(op>=R.max?1:0),pos=(f*100).toFixed(1);
  mk.hidden=false;mk.style.left=pos+'%';
  lab.innerHTML=`<div style="left:${pos}%;transform:translateX(-${pos}%)"><b style="color:${scaleColor(f)}">${esc(usd(o))}</b><small>${esc(pc(op))} of market${op<R.min?' · below min':op>R.max?' · above max':''}</small></div>`;
  const dp=o-P*R.max/100,dq=Math.round((op-R.max)*10)/10,c=op>=R.max-1e-9?'g':op>=R.min-1e-9?'y':'rd',sg=v=>v>0.004?'+':v<-0.004?'−':'';
  box.hidden=false;box.innerHTML=`<div class="diff ${c}">${sg(dp)}${esc(usd(Math.abs(dp)))} / ${sg(dq)}${esc(pc(Math.abs(dq)))}<span>${c==='g'?'At or above your max':c==='y'?'Inside your range':'Below your min'} · vs your ${esc(pc(R.max))} max</span></div>`;}
$('#cmin').addEventListener('input',calc);$('#cmax').addEventListener('input',calc);$('#coffer').addEventListener('input',()=>offer(rng()));
{const r=store.get('cvw-range');if(r&&r.min&&r.max){$('#cmin').value=r.min;$('#cmax').value=r.max}}
calc();

/* ---------- inventory input ---------- */
const st=(t,bad)=>{$('#status').textContent=t;$('#status').className='status'+(bad?' err':'')};
function useRows(rows,label){
  if(!FEED){st('Market data hasn\'t loaded yet. Refresh the page in a moment.',true);return}
  const mapped=mapRows(rows);
  if(!mapped||!mapped.length){st('Couldn\'t find a name column. Make sure the first row has headers like "Product Name", "Quantity" and "Market Price", or paste a list instead.',true);return}
  INV=mapped.map(enrich);store.set('cvw-inv',{rows,label});
  st(`Read ${INV.length} lines from ${label}. This week's plays are updated.`);$('#clear').hidden=false;renderInvReport();renderMoves();
  $('#invrep').scrollIntoView({behavior:'smooth',block:'start'});
}
function loadXLSX(){return new Promise((ok,no)=>{if(window.XLSX)return ok();const s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';s.onload=ok;s.onerror=no;document.head.append(s)})}
async function readFile(f){
  if(!f)return;st('Reading '+f.name+'…');
  try{
    if(/\.xlsx?$/i.test(f.name)){await loadXLSX();const wb=XLSX.read(await f.arrayBuffer(),{type:'array'});useRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:false,defval:''}),f.name)}
    else useRows(parseCSV(await f.text()),f.name);
  }catch(e){st('Couldn\'t read that file. Try saving it as CSV, or paste a list instead.',true)}
}
$('#file').addEventListener('change',e=>readFile(e.target.files[0]));
const dz=$('#drop');
['dragenter','dragover'].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.add('over')}));
['dragleave','drop'].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.remove('over')}));
dz.addEventListener('drop',e=>readFile(e.dataTransfer.files[0]));
$('#go').addEventListener('click',()=>{const t=$('#paste').value.trim();
  if(!t){if(INV.length)$('#invrep').scrollIntoView({behavior:'smooth'});else st('Choose a file or paste a list first.',true);return}
  const rows=parseCSV(t);if(mapRows(rows))return useRows(rows,'your pasted spreadsheet');
  useRows([['Name','Quantity','Price'],...parseTyped(t).map(x=>[x.n,x.q,x.p??''])],'your list');});
$('#clear').addEventListener('click',()=>{INV=[];store.del('cvw-inv');$('#q').value='';$('#ff').value='';renderInvReport();$('#clear').hidden=true;$('#paste').value='';$('#file').value='';st('Cleared from this device.');renderMoves()});


/* ---------- Top Movers (movers.json, built daily by build-research.mjs) ---------- */
let MOV=null,MOVSEL=null;
const md=s=>parseDate(s).toLocaleDateString('en-US',{month:'short',day:'numeric'});
function renderMovers(){
  if(!MOV)return;
  const g=document.querySelector('input[name=cvm-g]:checked').value,t=document.querySelector('input[name=cvm-t]:checked').value;
  const L=(MOV[g]||{})[t]||{gainers:[],losers:[]};
  $('#cvm-sub').textContent=`Biggest 7-day price changes, ${md(MOV.from)} → ${md(MOV.to)} (TCGplayer market price). A card must be $${t==='sealed'?MOV.rules.minSealed:MOV.rules.minSingle}+ and moving the same way all week. Tap a bar for prices.`;
  const one=(list,up,id)=>{
    if(!list.length){$(id).innerHTML='<p class="muted small" style="margin:0">No steady movers this week.</p>';return}
    const mx=Math.max(...list.map(x=>Math.abs(x.change)));
    $(id).innerHTML=list.map((x,i)=>{const key=`${g}|${t}|${up?'u':'d'}|${i}`,on=MOVSEL===key;
      const sub=[x.set,x.printing].filter(Boolean).join(' · ');
      return `<div class="cvm-r${on?' on':''}" role="button" tabindex="0" aria-expanded="${on}" data-k="${key}"><span class="cvm-k">${i+1}</span><span class="thumb">${imgTag(exactChain({tcgId:x.productId},false),'','📦','loading="lazy"')}</span><div class="cvm-n">${esc(x.name)}</div><div class="cvm-t"><div class="cvm-f ${up?'up':'dn'}" style="width:calc(${(Math.abs(x.change)/mx*100).toFixed(1)}% - 64px)"></div><span class="cvm-v">${up?'+':'−'}${Math.abs(x.change).toLocaleString('en-US',{maximumFractionDigits:0})}%</span></div></div>`+
        (on?`<div class="cvm-d"><button type="button" class="thumb cvm-p" data-mz="${key}" aria-label="Bigger photo of ${esc(x.name)}">${imgTag(exactChain({tcgId:x.productId},true).slice(1),'','📦')}</button><div class="cvm-i"><b>${esc(x.name)}</b><div class="muted small">${esc(sub)}</div><div class="small" style="margin-top:6px">${usd(x.old)} <span class="muted">${md(MOV.from)}</span> → ${usd(x.mid)} <span class="muted">${md(MOV.mid)}</span> → <b>${usd(x.now)}</b> <span class="muted">${md(MOV.to)}</span></div><div class="row" style="margin-top:8px"><button class="btn" type="button" data-calc="${key}">Open in calculator</button><a class="small" href="${esc(x.url)}" target="_blank" rel="noopener">TCGplayer ↗</a></div></div></div>`:'');
    }).join('');
  };
  one(L.gainers||[],true,'#cvm-up');one(L.losers||[],false,'#cvm-dn');
}
/* tap the photo in an open row: same big-photo window as Restocks */
function openMoverZoom(k){
  const x=moverAt(k),z=$('#zoom'),zi=z.querySelector('.zi');if(!x)return;
  zi.classList.remove('multi');zi.innerHTML=imgTag(exactChain({tcgId:x.productId},true),x.name,'Photo not available yet');
  z.querySelector('.zn').hidden=true;z.querySelector('h3').textContent=x.name;
  z.querySelector('p').innerHTML=`${esc([x.set,x.printing].filter(Boolean).join(' · '))} · <i>${usd(x.now)}</i>`;
  z.querySelector('.zb').innerHTML=`<a href="${esc(x.url)}" target="_blank" rel="noopener">TCGplayer ›</a><button type="button" data-close>Close</button>`;
  z.showModal();
}
function moverAt(k){const [g,t,d,i]=k.split('|');return ((MOV[g]||{})[t]||{})[d==='u'?'gainers':'losers'][+i]}
for(const id of ['#cvm-up','#cvm-dn'])$(id).addEventListener('click',e=>{
  const c=e.target.closest('[data-calc]');
  if(c){const x=moverAt(c.dataset.calc);pick({name:x.name,num:x.number,meta:[x.set,x.printing].filter(Boolean).join(' · '),p:x.now,url:x.url});$('#calc').scrollIntoView({behavior:'smooth',block:'center'});return}
  const mz=e.target.closest('[data-mz]');if(mz){openMoverZoom(mz.dataset.mz);return}
  const r=e.target.closest('.cvm-r');if(!r)return;MOVSEL=MOVSEL===r.dataset.k?null:r.dataset.k;renderMovers();
});
for(const id of ['#cvm-up','#cvm-dn'])$(id).addEventListener('keydown',e=>{const r=e.target.closest('.cvm-r');if(r&&(e.key==='Enter'||e.key===' ')){e.preventDefault();r.click()}});
document.querySelectorAll('input[name=cvm-g],input[name=cvm-t]').forEach(i=>i.addEventListener('change',()=>{MOVSEL=null;renderMovers()}));
fetch('movers.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw 0;return r.json()}).then(m=>{MOV=m;
  const gs=settings().games;if(gs.length===1)document.querySelector(`input[name=cvm-g][value=${gs[0]}]`).checked=true;
  $('#movers-sec').hidden=false;renderMovers();}).catch(()=>{$('#nav-movers').hidden=true});

/* ---------- Creator Takes (market.json "creators") ---------- */
function renderCreators(){
  const S=settings(),g=S.games.length?S.games:['pokemon'];
  const list=(FEED.creators||[]).filter(c=>g.includes(c.game||'pokemon'));
  $('#creators-sec').hidden=!list.length;$('#nav-creators').hidden=!list.length;
  const calls=['buy','hold','sell','avoid','watch'];
  $('#ct-list').innerHTML=list.map(c=>{const call=String(c.call||'').toLowerCase();
    return `<div class="ct"><div class="ct-h"><b>${esc(c.name)}</b><span class="muted small">${c.date?md(c.date)+' · ':''}<span class="opn">OPINION</span></span></div>
    <div style="margin-top:6px">${calls.includes(call)?`<span class="call ${call}">${call.toUpperCase()}</span>`:''}${(c.tags||[]).map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div>
    <p>${esc(c.take)}</p>${/^https:\/\//.test(c.url||'')?`<a class="small" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.linkLabel||'Watch the video')} ↗</a>`:''}</div>`}).join('');
  const dis=FEED.creatorsDisagree;$('#ct-dis').hidden=!(dis&&list.length);$('#ct-dis-t').textContent=dis||'';
}

/* ---------- Month in Review (market.json "monthReview", written on the last Monday of the month) ---------- */
function renderMonth(){
  const m=FEED.monthReview,secs=((m&&m.sections)||[]).filter(s=>s&&s.title&&(s.items||[]).length);
  $('#month-sec').hidden=!secs.length;$('#nav-month').hidden=!secs.length;if(!secs.length)return;
  $('#mr-sub').textContent=`${m.month}${m.updated?' · Written '+md(m.updated):''}. A look back at the whole month.`;
  $('#mr-list').innerHTML=secs.map(s=>`<div class="card brief"><h3>${esc(s.title)}</h3><ul class="small">${s.items.map(i=>`<li>${esc(i.text)}${/^https:\/\//.test(i.url||'')?` <a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.source||'Source')} ↗</a>`:''}</li>`).join('')}</ul></div>`).join('');
}

/* ---------- section menu: highlight where you are, show that it scrolls ---------- */
{const nav=document.querySelector('nav.secs'),bar=nav.querySelector('.wrap'),links=[...bar.querySelectorAll('a')];
 const edges=()=>{nav.classList.toggle('more-l',bar.scrollLeft>4);nav.classList.toggle('more-r',bar.scrollLeft+bar.clientWidth<bar.scrollWidth-4)};
 bar.addEventListener('scroll',edges,{passive:true});addEventListener('resize',edges);edges();
 let cur=null;
 const setOn=a=>{if(a===cur)return;cur=a;links.forEach(l=>l.classList.toggle('on',l===a));if(a){a.setAttribute('aria-current','true');links.forEach(l=>{if(l!==a)l.removeAttribute('aria-current')});
   const x=a.offsetLeft-bar.offsetLeft-(bar.clientWidth-a.offsetWidth)/2;bar.scrollTo({left:Math.max(0,x),behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})}};
 const spy=()=>{const y=nav.getBoundingClientRect().bottom+12;let best=null;
   for(const a of links){if(a.hidden)continue;const t=document.querySelector(a.getAttribute('href'));if(!t||t.closest('[hidden]'))continue;if(t.getBoundingClientRect().top<=y+40)best=a}
   if(innerHeight+scrollY>=document.documentElement.scrollHeight-4){const vis=links.filter(a=>!a.hidden);best=vis[vis.length-1]}
   setOn(best||links[0])};
 let raf=0;addEventListener('scroll',()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(spy)},{passive:true});
 links.forEach(a=>a.addEventListener('click',()=>setTimeout(()=>{cur=null;spy()},600)));
 spy();}

/* ---------- all-sections menu (button left of the bar) ---------- */
{const btn=$('#menu-open'),box=$('#secmenu'),list=$('#secmenu-list'),shade=$('#mshade'),bar=document.querySelector('nav.secs .wrap');
 const info={'#moves-sec':['🎯','What to buy, sell or skip'],'#updates':['📰',"The week's big news"],'#movers-sec':['📈','Biggest 7-day price changes'],'#creators-sec':['🎥','What YouTubers are saying'],'#price':['🔍','Look up any card or box'],'#drops-sec':['🛒','Store drops and new releases'],'#shows-sec':['📅','Calendar of shows and promos'],'#month-sec':['🗓️','How the whole month went'],'#you':['⚙️','Your setup answers'],'#inventory':['📦','Upload your list for flags']};
 const close=(focus)=>{box.hidden=true;shade.hidden=true;btn.setAttribute('aria-expanded','false');if(focus)btn.focus()};
 const open=()=>{const links=[...bar.querySelectorAll('a')].filter(a=>{if(a.hidden)return false;const t=document.querySelector(a.getAttribute('href'));return t&&!t.closest('[hidden]')});
   const cur=bar.querySelector('a.on');
   list.innerHTML=links.map(a=>{const h=a.getAttribute('href'),[ic,d]=info[h]||['•',''],on=a===cur;
     return `<a href="${h}" class="${on?'on':''}"${on?' aria-current="true"':''}><span class="ic" aria-hidden="true">${ic}</span><span>${esc(a.textContent)}${d?`<small>${esc(d)}</small>`:''}</span>${on?'<span class="here">You are here</span>':''}</a>`}).join('');
   box.hidden=false;shade.hidden=false;btn.setAttribute('aria-expanded','true');(list.querySelector('a.on')||list.querySelector('a'))?.focus({preventScroll:true})};
 btn.addEventListener('click',()=>box.hidden?open():close(true));
 shade.addEventListener('click',()=>close(false));
 list.addEventListener('click',e=>{if(e.target.closest('a'))close(false)});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!box.hidden)close(true)});}

/* ---------- boot ---------- */
loadSettings();
fetch('market.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw 0;return r.json()}).then(f=>{FEED=f;
  const saved=store.get('cvw-inv');if(saved&&saved.sample)store.del('cvw-inv');else if(saved&&saved.rows){INV=(mapRows(saved.rows)||[]).map(enrich);if(INV.length){$('#clear').hidden=false;st(`Showing your last upload (${saved.label}).`)}}
  renderInvReport();
  renderFeed();renderMoves();renderCreators();renderMonth();
}).catch(()=>{$('#week').textContent='Couldn\'t load this week\'s market data. Refresh the page, or check that market.json sits next to index.html.'});
}

/* ---------- Help sheet ---------- */
{const d=document.getElementById('help'),o=document.getElementById('help-open');
o.addEventListener('click',()=>{if(d.showModal)d.showModal();else d.setAttribute('open','')});
document.getElementById('help-close').addEventListener('click',()=>d.close?d.close():d.removeAttribute('open'));
d.addEventListener('click',e=>{if(e.target===d)d.close()});
d.addEventListener('close',()=>o.focus());}
