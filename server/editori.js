// Volumi italiani di Star Comics e Dynit, con la stessa forma di risposta di jpop.js.
// Gli id delle serie hanno il prefisso dell'editore: "star:kaiju-no-8", "dynit:The Rising Of The Shield Hero".
// Star Comics: ricerca dall'autocomplete del sito, volumi dalla pagina della serie, data ("Data di pubblicazione")
// dalla pagina del volume. Dynit: API del negozio WooCommerce, che ha già la "Data di uscita" fra gli attributi.
// Se i siti cambiano, sono da aggiornare le regex qui sotto.
const fs = require('fs');
const http2 = require('http2');
const path = require('path');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) nuova-scheda-personale/1.0';
const CACHE_FILE = path.join(__dirname, 'data', 'editori-cache.json');
const DATE_MS = 12 * 60 * 60 * 1000;
const STAR = 'https://www.starcomics.com', DYNIT = 'https://www.dynit.it';

const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const decode = s => (s || '').replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'");
// Varianti e cofanetti non contano come volumi ("box" da solo no: c'è "Blue Box")
const isExtra = s => /variant|cofanetto|box[ -]set|bundle|limited|special[ -]edition|celebration|collector|deluxe|gadget/i.test(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);
const itDate = s => { const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null; };
const matches = (q, title) => { const ns = ' ' + norm(title); return norm(q).split(' ').every(w => ns.includes(' ' + w)); };

// Star Comics accetta solo HTTP/2 (fetch di Node usa HTTP/1.1) e chiude la connessione a chi si finge Chrome
let starSession = null;
function starRequest(p) {
  if (!starSession || starSession.closed || starSession.destroyed) {
    const s = starSession = http2.connect(STAR);
    s.on('error', () => {}); // l'errore arriva anche alle singole richieste
    s.on('goaway', () => { if (starSession === s) starSession = null; });
    s.setTimeout(30000, () => s.close());
  }
  return new Promise((resolve, reject) => {
    const req = starSession.request({ ':path': p, 'user-agent': 'NuovaScheda/1.0 (uso personale)', 'accept-language': 'it-IT', 'x-requested-with': 'XMLHttpRequest' });
    let status = 0, location = '', body = '';
    req.setEncoding('utf8');
    req.setTimeout(15000, () => req.destroy(new Error('Star Comics non risponde')));
    req.on('response', h => { status = h[':status']; location = h.location || ''; });
    req.on('data', d => { body += d; });
    req.on('error', reject);
    req.on('close', () => (status ? resolve({ status, location, body }) : reject(new Error('Star Comics ha chiuso la connessione'))));
  });
}
async function getStar(url, json) {
  let u = new URL(url), r = await starRequest(u.pathname + u.search);
  if (r.status >= 300 && r.status < 400 && r.location) {
    u = new URL(r.location, url);
    if (u.origin === STAR) r = await starRequest(u.pathname + u.search);
  }
  if (r.status !== 200) throw new Error(`www.starcomics.com ha risposto ${r.status}`);
  return json ? JSON.parse(r.body) : r.body;
}

async function get(url, json) {
  if (url.startsWith(STAR)) return getStar(url, json);
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': UA, 'Accept-Language': 'it-IT,it',
      ...(json ? { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } : { Accept: 'text/html' }) } });
    if (r.status === 403 && attempt < 2) { await sleep(1500 * (attempt + 1)); continue; } // Cloudflare di Dynit a volte blocca, poi lascia passare
    const wait = +r.headers.get('retry-after') || 2 ** (attempt + 1);
    if (r.status === 429 && attempt < 3 && wait <= 8) { await sleep(wait * 1000); continue; } // attese lunghe: meglio rinunciare che bloccare la scheda
    if (!r.ok) throw new Error(`${new URL(url).hostname} ha risposto ${r.status}`);
    return json ? r.json() : r.text();
  }
}

// ---- cache su disco delle pagine volume Star Comics (data + copertina) ----
let disk = { star: {} };
try { disk = { ...disk, ...JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) }; } catch {}
let saveTimer;
const saveDisk = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => {
  try { fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true }); fs.writeFileSync(CACHE_FILE, JSON.stringify(disk)); } catch {}
}, 1000); };

// ---------- Star Comics ----------
const star = {
  async search(q) {
    const list = await get(`${STAR}/ricerca-fumetti/autocomplete?q=${encodeURIComponent(q)}`, true);
    const seen = new Map();
    for (const it of list) {
      if (/<small>/i.test(it.highlight || '')) continue; // edizioni speciali
      const m = /^\/fumetto\/(.+)-(\d+)$/.exec(it.url || ''); if (!m) continue;
      const [, slug, vol] = m, title = decode(it.titolo).replace(/\s+n\.\s*\d+\s*$/i, '').trim();
      if (isExtra(slug) || !matches(q, title)) continue;
      if (!seen.has(slug) || +vol > seen.get(slug).vol) seen.set(slug, { slug, title, vol: +vol });
    }
    // L'autocomplete non ha immagini: la copertina viene dalla pagina dell'ultimo volume (poi resta in cache)
    const list2 = [...seen.values()].slice(0, 6);
    const infos = await Promise.all(list2.map(s => star.volume(`${s.slug}-${s.vol}`).catch(() => ({}))));
    return list2.map((s, i) => ({ id: 'star:' + s.slug, title: s.title, cover: infos[i].cover || '', sub: `Star Comics, ultimo volume: ${s.vol}` }));
  },
  async volume(handle) {
    const hit = disk.star[handle];
    if (hit && ((hit.date && hit.date <= today()) || Date.now() - hit.at < DATE_MS)) return hit;
    const html = await get(`${STAR}/fumetto/${handle}`);
    const date = itDate(/Data di pubblicazione:\s*(?:<[^>]*>\s*)*([\d/]+)/i.exec(html)?.[1]);
    const cover = /<meta property="og:image" content="([^"]+)"/i.exec(html)?.[1] || '';
    disk.star[handle] = { at: Date.now(), date, cover }; saveDisk();
    return disk.star[handle];
  },
  async latest(slug) {
    const html = await get(`${STAR}/titoli-fumetti/${slug}`);
    const title = decode(/<h1[^>]*>\s*([^<]+)/i.exec(html)?.[1] || slug).trim();
    const re = new RegExp(`href="/fumetto/(${slug.replace(/[-]/g, '\\-')}-(\\d+))"`, 'g');
    const vols = [...new Map([...html.matchAll(re)].map(m => [+m[2], { vol: +m[2], handle: m[1] }])).values()].sort((a, b) => a.vol - b.vol);
    if (!vols.length) throw new Error('Serie non trovata su Star Comics');
    const dated = [];
    for (const v of vols.slice(-3)) {
      const info = await star.volume(v.handle).catch(() => disk.star[v.handle] || {});
      dated.push({ ...v, date: info.date || null, image: info.cover || '', url: `${STAR}/fumetto/${v.handle}` });
    }
    return shape('star:' + slug, title, vols.map(v => ({ ...v, url: `${STAR}/fumetto/${v.handle}` })), dated);
  },
};

// ---------- Dynit ----------
// Nome prodotto: "Autore / Autore – Titolo serie #03"
const dynitParse = p => {
  const name = decode(p.name), titlePart = name.split(/\s+[–-]\s+/).pop();
  const m = /^(.*?)\s*#\s*(\d+)\s*$/.exec(titlePart);
  if (!m || isExtra(name)) return null;
  return { series: m[1].trim(), vol: +m[2], url: p.permalink,
    brand: p.attributes?.find(a => a.taxonomy === 'pa_marca')?.terms?.[0]?.name || '', image: p.images?.[0]?.thumbnail || p.images?.[0]?.src || '',
    date: itDate(p.attributes?.find(a => a.taxonomy === 'pa_data_rilascio')?.terms?.[0]?.name) };
};
// Il negozio Dynit vende anche altri editori: "Marca" dice di chi è il volume (J-POP = "Edizioni BD").
// Da Dynit si prende tutto tranne J-POP e Star Comics, che hanno già la loro fonte.
const COVERED = ['edizioni bd', 'j pop', 'star comics'];
// L'API Dynit è lenta (circa 3 secondi a richiesta): le risposte restano in memoria 6 ore
const dynitMemo = new Map(), DYNIT_MS = 6 * 60 * 60 * 1000;
function dynitRaw(q) {
  const k = norm(q), hit = dynitMemo.get(k);
  if (hit && Date.now() - hit.at < DYNIT_MS) return hit.p;
  const p = get(`${DYNIT}/wp-json/wc/store/v1/products?search=${encodeURIComponent(q)}&category=270&per_page=100`, true)
    .then(list => list.map(dynitParse).filter(Boolean));
  dynitMemo.set(k, { at: Date.now(), p });
  p.catch(() => dynitMemo.delete(k)); // gli errori non restano in cache
  return p;
}
const dynitFind = async (q, brand) => (await dynitRaw(q))
  .filter(v => brand ? norm(v.brand) === norm(brand) : !COVERED.includes(norm(v.brand)));
const dynit = {
  // Per le serie J-POP: il negozio Dynit spesso annuncia il prossimo volume prima di quello J-POP
  // Volumi J-POP (Edizioni BD) che Dynit vende, con la data di uscita
  async jpopVols(series) {
    const dashed = norm(series).replace(/ /g, '-'); // Dynit scrive spesso "Rent-A-Girlfriend"
    const found = (await Promise.all([series, dashed].map(q => dynitFind(q, 'Edizioni BD').catch(() => [])))).flat();
    return found.filter(v => norm(v.series) === norm(series));
  },
  async jpopDate(series, vol) {
    return (await this.jpopVols(series)).find(v => v.vol === vol && v.date)?.date ?? null;
  },
  async announced(series, afterVol) {
    const t = today();
    return (await this.jpopVols(series))
      .filter(v => v.vol > afterVol && v.date && v.date > t)
      .sort((a, b) => a.vol - b.vol)[0] || null;
  },
  async search(q) {
    const seen = new Map();
    for (const v of await dynitFind(q)) {
      if (!matches(q, v.series)) continue;
      const s = seen.get(v.series);
      if (!s || v.vol > s.vol) seen.set(v.series, v);
    }
    return [...seen.values()].map(v => ({ id: 'dynit:' + v.series, title: v.series, cover: v.image,
      sub: `${v.brand && norm(v.brand) !== 'dynit' ? v.brand : 'Dynit'}, ultimo volume: ${v.vol}` }));
  },
  async latest(series) {
    const vols = [...new Map((await dynitFind(series)).filter(v => norm(v.series) === norm(series)).map(v => [v.vol, v])).values()].sort((a, b) => a.vol - b.vol);
    if (!vols.length) throw new Error('Serie non trovata su Dynit');
    return shape('dynit:' + series, series, vols, vols.slice(-3));
  },
};

// Stessa forma di jpop.latest: ultimo uscito, prossimo annunciato, link di tutti i volumi
function shape(id, title, vols, dated) {
  const t = today();
  const out = dated.filter(v => v.date && v.date <= t).pop() || null;
  const next = dated.find(v => v.date && v.date > t) || null;
  const pick = v => v && { vol: v.vol, date: v.date, cover: v.image, url: v.url };
  const shown = next || out || dated[dated.length - 1];
  return { id, title, cover: shown.image || '', url: shown.url, last: pick(out), next: pick(next), total: vols.length,
    urls: Object.fromEntries(vols.map(v => [v.vol, v.url])) };
}

module.exports = { star, dynit };
