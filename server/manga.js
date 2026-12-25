// Manga in uscita: volumi italiani J-POP, Star Comics e Dynit.
//   GET /api/manga/search?q=...[&src=jpop|star|dynit]  -> [{ id, title, cover, sub }]
//   GET /api/manga/latest?id=...                        -> { title, cover, url, urls, next, last }
// id senza prefisso = J-POP, oppure "star:<serie>" o "dynit:<titolo>".
// next / last = { vol, date: "AAAA-MM-GG" } (prossimo volume annunciato / ultimo già uscito).
//
// Note sulle fonti:
// - J-POP è un negozio Shopify: il catalogo si legge dalla sitemap (7 richieste, circa 15 secondi), perché da
//   dicembre 2026 products.json risponde sempre 429. Titolo e copertina stanno in <image:image>;
//   e resta in cache 24 ore in data/jpop-cache.json. La data di uscita sta solo nella pagina del prodotto
//   ("Data pub.") e si salva in data/jpop-date.json. j-pop.it risponde 429 alle raffiche e chiede di aspettare
//   un minuto: le richieste vanno in fila, distanziate, e in quel minuto non lo si interroga.
//   Con curl j-pop.it mostra la verifica Cloudflare, con fetch di Node no.
// - Star Comics accetta solo HTTP/2 (fetch di Node usa HTTP/1.1) e chiude la connessione a chi si finge Chrome. Autocomplete JSON per la ricerca, pagina /titoli-fumetti/<serie> con tutti i volumi e le date.
// - Dynit è dietro Cloudflare, che blocca fetch di Node (403) ma non curl: si passa da curl.exe.
//   L'API WooCommerce del negozio dà la "Data di uscita" di ogni prodotto. Vende anche altri editori:
//   si tengono solo quelli con Marca = Dynit. È lenta (3-5 s).

const fs = require('fs');
const path = require('path');
const http2 = require('http2');
const { execFile } = require('child_process');

const DATA_DIR = path.join(__dirname, 'data');
const JPOP_CACHE = path.join(DATA_DIR, 'jpop-cache.json');
const JPOP_DATES = path.join(DATA_DIR, 'jpop-date.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const UA_VERO = 'NuovaScheda/1.0 (uso personale)'; // J-POP e Star Comics respingono chi si finge Chrome
const DAY = 864e5;
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = msg => console.log(`[${new Date().toLocaleString('it-IT')}] manga: ${msg}`);

// ---------- utilità ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', ndash: '–', mdash: '—', rsquo: '’', hellip: '…' };
const decode = s => String(s)
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n] ?? m);
// per confrontare i titoli: minuscolo, senza accenti né punteggiatura
const norm = s => decode(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const matches = (q, text) => { const t = norm(text); return norm(q).split(' ').every(w => t.includes(w)); };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dmyToIso = s => { const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null; };
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const itToIso = s => { // "13 maggio 2025"
  const m = /(\d{1,2})\s+([a-z]+)\s+(\d{4})/i.exec(s || ''); if (!m) return dmyToIso(s);
  const mi = MESI.indexOf(m[2].toLowerCase()); return mi < 0 ? null : `${m[3]}-${String(mi + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
};
// "BLUE BOX" -> "Blue Box" (i negozi scrivono tutto maiuscolo)
const nice = s => { s = decode(s).trim(); return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-–(/:!.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : s; };

// Dai volumi con data: prossimo = il primo con data futura, ultimo = il più alto già uscito
function nextLast(vols) {
  const t = today(), dated = vols.filter(v => v.date).sort((a, b) => a.vol - b.vol);
  const next = dated.find(v => v.date > t) || null;
  const past = dated.filter(v => v.date <= t);
  const last = past.length ? past[past.length - 1] : null;
  return { next: next && { vol: next.vol, date: next.date }, last: last && { vol: last.vol, date: last.date } };
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// piccola cache in memoria con scadenza
const memo = new Map();
async function cached(key, ttl, fn) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.val;
  const val = await fn();
  memo.set(key, { at: Date.now(), val });
  return val;
}

// ---------- J-POP ----------
const JPOP = 'https://www.j-pop.it';
// Le richieste a j-pop.it passano una alla volta, con una pausa fra l'una e l'altra. Dopo un 429 non lo si interroga
// per il tempo che chiede: il catalogo (patient) aspetta e riprende dalla stessa pagina, il resto rinuncia subito.
let jpopQueue = Promise.resolve(), jpopBlockedUntil = 0;
async function jpopFetch(url, as = 'text', patient = false) {
  for (let attempt = 0; ; attempt++) {
    const job = jpopQueue.then(async () => {
      if (Date.now() < jpopBlockedUntil) return null;
      const r = await fetch(url, { headers: { 'User-Agent': UA_VERO, 'Accept-Language': 'it-IT' }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { jpopBlockedUntil = Date.now() + (+r.headers.get('retry-after') || 60) * 1000; return null; }
      if (!r.ok) throw new HttpError(502, `J-POP ha risposto ${r.status}`);
      return { body: await (as === 'json' ? r.json() : r.text()) };
    });
    const pause = () => (Date.now() < jpopBlockedUntil ? null : wait(1200));
    jpopQueue = job.then(pause, pause);
    const res = await job;
    if (res) return res.body;
    if (!patient || attempt >= 10) throw new HttpError(503, 'J-POP chiede di aspettare un minuto');
    await wait(Math.max(0, jpopBlockedUntil - Date.now()) + 1000);
  }
}

// "ON & OFF - TRA VITA E UFFICIO VOL.3" -> { stem: "ON & OFF - TRA VITA E UFFICIO", vol: 3, extra: "" }
// "... VOL.3 - DELUXE CON BOOKLET" -> extra "DELUXE CON BOOKLET" (variant, non conta come volume della serie)
function parseVol(title) {
  const t = decode(title).trim();
  const m = /^(.*?\S)(?:\s+(?:vol\.?|n\.|#)\s*|\s*(?:vol\.|n\.|#)\s*|\s+)(\d{1,3}(?:\.\d)?)(?:\s*[-–:]\s*(.+)|\s*\((.+)\))?$/i.exec(t);
  if (!m) return { stem: t, vol: 1, extra: '' };
  return { stem: m[1].replace(/\s*[-–,:]\s*$/, ''), vol: parseFloat(m[2]), extra: (m[3] || m[4] || '').trim() };
}
const jpopKey = stem => norm(stem).replace(/ /g, '-');

let catalog = null, catalogLoading = null, catalogRetryAt = 0;
function loadCatalogFromDisk() {
  try { catalog = JSON.parse(fs.readFileSync(JPOP_CACHE, 'utf8')); } catch { catalog = null; }
}
async function downloadCatalog() {
  log('scarico il catalogo J-POP...');
  const old = new Map((catalog?.items || []).map(i => [i.h, i])); // la sitemap non dice preordine e messa in vendita: valgono quelli già noti
  const index = await jpopFetch(`${JPOP}/sitemap.xml`, 'text', true);
  const maps = [...index.matchAll(/<loc>([^<]*\/sitemap_products_[^<]*)<\/loc>/g)].map(m => decode(m[1])).filter(u => /^https:\/\/(www\.)?j-pop\.it\//.test(u));
  const items = [];
  for (const u of maps) {
    const xml = await jpopFetch(u, 'text', true);
    for (const [, block] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const h = (/<loc>[^<]*\/products\/([^<]+)<\/loc>/.exec(block) || [])[1]; if (!h) continue;
      const o = old.get(h);
      const t = decode((/<image:title>([^<]*)</.exec(block) || [])[1] || '').trim() || o?.t || h.replace(/-/g, ' ').toUpperCase();
      items.push({ t, h, img: decode((/<image:loc>([^<]*)</.exec(block) || [])[1] || '') || o?.img || '', serie: o?.serie || '', pre: !!o?.pre, pub: o?.pub || '' });
    }
  }
  if (items.length < Math.max(100, old.size / 2)) throw new Error(`sitemap incompleta: ${items.length} prodotti`);
  catalog = { fetchedAt: new Date().toISOString(), items };
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(JPOP_CACHE, JSON.stringify(catalog)); } catch {}
  log(`catalogo J-POP pronto: ${items.length} prodotti`);
  return catalog;
}
async function getCatalog() {
  if (!catalog) loadCatalogFromDisk();
  const fresh = catalog && Date.now() - new Date(catalog.fetchedAt) < DAY;
  if (fresh) return catalog;
  if (catalog && Date.now() < catalogRetryAt) return catalog;
  if (!catalogLoading) {
    catalogLoading = downloadCatalog().finally(() => { catalogLoading = null; });
    catalogLoading.catch(e => { catalogRetryAt = Date.now() + 15 * 60e3; log('aggiornamento catalogo fallito: ' + e.message); });
  }
  if (catalog) return catalog; // vecchio ma usabile, intanto si aggiorna
  return catalogLoading;
}
// raggruppa il catalogo per serie (titolo senza numero di volume)
function jpopSeries(cat) {
  const groups = new Map();
  for (const it of cat.items) {
    const p = parseVol(it.t), key = jpopKey(p.stem);
    if (!key) continue;
    let g = groups.get(key);
    if (!g) groups.set(key, g = { key, title: nice(p.stem), serie: it.serie, vols: [] });
    g.vols.push({ ...it, vol: p.vol, extra: p.extra });
  }
  return groups;
}
let seriesCache = { at: null, map: null };
const jpopGroups = cat => (seriesCache.at === cat.fetchedAt ? seriesCache.map : (seriesCache = { at: cat.fetchedAt, map: jpopSeries(cat) }).map);
const mainVols = g => { const m = g.vols.filter(v => !v.extra); return (m.length ? m : g.vols).sort((a, b) => a.vol - b.vol); };

async function jpopSearch(q) {
  const groups = jpopGroups(await getCatalog());
  const out = [];
  for (const g of groups.values()) {
    if (!matches(q, g.title)) continue;
    const vols = mainVols(g), top = vols[vols.length - 1];
    out.push({ id: g.key, title: g.title, cover: top.img, sub: vols.length > 1 ? `J-POP, ${vols.length} volumi` : 'J-POP', n: vols.length });
  }
  // prima i titoli che iniziano con la ricerca, poi le serie più lunghe
  const nq = norm(q);
  return out.sort((a, b) => (norm(b.title).startsWith(nq) - norm(a.title).startsWith(nq)) || b.n - a.n).slice(0, 8).map(({ n, ...r }) => r);
}
// Data di pubblicazione dalla pagina del prodotto. Quelle passate non cambiano più, le altre si ricontrollano ogni 12 ore
const jpopDates = (() => { try { return JSON.parse(fs.readFileSync(JPOP_DATES, 'utf8')); } catch { return {}; } })();
async function jpopDate(handle) {
  const hit = jpopDates[handle];
  if (hit && ((hit.date && hit.date <= today()) || Date.now() - hit.at < DAY / 2)) return hit.date;
  try {
    const m = /Data pub\.<\/th>\s*<td>\s*([^<]+?)\s*<\/td>/i.exec(await jpopFetch(`${JPOP}/products/${handle}`));
    jpopDates[handle] = { at: Date.now(), date: m ? itToIso(m[1]) : null };
    fs.writeFile(JPOP_DATES, JSON.stringify(jpopDates), () => {});
  } catch (e) { if (!hit) throw e; } // il sito non risponde: vale la data già nota
  return jpopDates[handle].date;
}
async function jpopLatest(id) {
  const groups = jpopGroups(await getCatalog());
  const g = groups.get(id);
  if (!g) throw new HttpError(404, 'Serie J-POP non trovata');
  const vols = mainVols(g);
  // le date servono solo per gli ultimi volumi: si leggono le ultime due pagine prodotto
  const tail = vols.slice(-2);
  for (const v of tail) v.date = await jpopDate(v.h); // se il sito non risponde: errore, non una data sbagliata
  for (const v of tail) if (!v.date && !v.pre && v.pub) v.date = v.pub; // senza data: quando è stato messo in vendita
  const top = vols[vols.length - 1];
  const urls = Object.fromEntries(vols.map(v => [Math.floor(v.vol), `${JPOP}/products/${v.h}`]));
  return { title: g.title, cover: top.img, url: `${JPOP}/products/${top.h}`, urls, ...nextLast(tail) };
}

// ---------- Star Comics ----------
const STAR = 'https://www.starcomics.com';
let starSession = null;
function starRequest(p) {
  if (!starSession || starSession.closed || starSession.destroyed) {
    const s = starSession = http2.connect(STAR);
    s.on('error', () => {}); // l'errore arriva anche alle singole richieste
    s.on('goaway', () => { if (starSession === s) starSession = null; });
    s.setTimeout(30000, () => s.close());
  }
  return new Promise((resolve, reject) => {
    const req = starSession.request({ ':path': p, 'user-agent': UA_VERO, 'accept-language': 'it-IT', 'x-requested-with': 'XMLHttpRequest' });
    let status = 0, location = '', body = '';
    req.setEncoding('utf8');
    req.setTimeout(15000, () => req.destroy(new Error('Star Comics non risponde')));
    req.on('response', h => { status = h[':status']; location = h.location || ''; });
    req.on('data', d => { body += d; });
    req.on('error', reject);
    req.on('close', () => (status ? resolve({ status, location, body }) : reject(new Error('Star Comics ha chiuso la connessione'))));
  });
}
async function starFetch(p, as = 'text') {
  let r = await starRequest(p);
  if (r.status >= 300 && r.status < 400 && r.location) {
    const to = new URL(r.location, STAR + p);
    if (to.origin === STAR) r = await starRequest(to.pathname + to.search);
  }
  if (r.status === 404) throw new HttpError(404, 'Serie Star Comics non trovata');
  if (r.status !== 200) throw new HttpError(502, `Star Comics ha risposto ${r.status}`);
  return as === 'json' ? JSON.parse(r.body) : r.body;
}
// dalla pagina di un volume: la serie a cui appartiene e la copertina
function starVolumeInfo(volPath) {
  return cached('stv:' + volPath, 7 * DAY, async () => {
    const html = await starFetch(volPath);
    const serie = (/href="\/titoli-fumetti\/([^"?#]+)"/.exec(html) || [])[1] || null;
    const cover = (/<img src="([^"]+)"[^>]*class="immagine-fumetto-dettaglio/.exec(html) || [])[1] || '';
    return { serie, cover: cover && STAR + cover };
  });
}
async function starSearch(q) {
  const list = await starFetch('/ricerca-fumetti/autocomplete?q=' + encodeURIComponent(q), 'json');
  // un risultato per serie: il titolo senza "n. 12"; prima le serie con volumi numerati (le serie vere),
  // poi romanzi, artbook e calendari. Come volume di riferimento si preferisce quello normale, non la variant.
  const bySeries = new Map();
  for (const it of list) {
    if (!it.url) continue;
    const title = decode(it.titolo), name = title.replace(/\s+n\.\s*\d+.*$/i, '').trim();
    const g = bySeries.get(name) || { url: it.url, numbered: 0 };
    if (/\bn\.\s*\d+/i.test(title)) { g.numbered++; if (/-\d+$/.test(it.url)) g.url = it.url; }
    bySeries.set(name, g);
  }
  const ranked = [...bySeries].sort((a, b) => b[1].numbered - a[1].numbered).map(([name, g]) => [name, g.url]);
  const found = await Promise.all(ranked.slice(0, 6).map(async ([name, url]) => {
    try { const i = await starVolumeInfo(url); return i.serie && { id: 'star:' + i.serie, title: nice(name), cover: i.cover, sub: 'Star Comics' }; }
    catch { return null; }
  }));
  const seen = new Set();
  return found.filter(f => f && !seen.has(f.id) && seen.add(f.id));
}
async function starLatest(slug) {
  const html = await cached('sts:' + slug, 3 * 3600e3, () => starFetch('/titoli-fumetti/' + encodeURIComponent(slug)));
  const title = nice((/<title>\s*Star Comics \|\s*([^<]+)</.exec(html) || [])[1] || slug);
  const vols = [];
  for (const block of html.split('fumetto-card').slice(1)) {
    const href = (/href="(\/fumetto\/[^"]+)"/.exec(block) || [])[1];
    const name = decode((/title="([^"]+)"/.exec(block) || [])[1] || '');
    const img = (/<img src="([^"]+)"/.exec(block) || [])[1];
    const date = dmyToIso((/(\d{2}\/\d{2}\/\d{4})/.exec(block) || [])[1]);
    const m = /\bn\.\s*(\d+)\s*$/i.exec(name); // solo i volumi della serie regolare, niente variant e cofanetti
    if (href && m) vols.push({ vol: +m[1], date, url: STAR + href, img: img ? STAR + img : '' });
  }
  if (!vols.length) throw new HttpError(404, 'Nessun volume trovato per questa serie');
  vols.sort((a, b) => a.vol - b.vol);
  const nl = nextLast(vols);
  const pick = vol => vols.find(v => v.vol === vol);
  const ref = pick((nl.next || nl.last || vols[vols.length - 1]).vol);
  return { title, cover: (nl.last ? pick(nl.last.vol) : ref).img, url: ref.url,
    urls: Object.fromEntries(vols.map(v => [v.vol, v.url])), ...nl };
}

// ---------- Dynit (via curl, per Cloudflare) ----------
const DYNIT = 'https://www.dynit.it';
function curlJson(url) {
  return new Promise((resolve, reject) => {
    const bin = process.platform === 'win32' ? 'curl.exe' : 'curl';
    execFile(bin, ['-s', '-f', '--max-time', '25', '-A', UA, '-H', 'Accept: application/json', url], { maxBuffer: 20e6, windowsHide: true }, (err, out) => {
      if (err) return reject(new HttpError(502, "Dati dell'editore non disponibili ora"));
      try { resolve(JSON.parse(out)); } catch { reject(new HttpError(502, 'Risposta di Dynit non valida')); }
    });
  });
}
const attr = (p, name) => p.attributes?.find(a => a.name === name)?.terms?.[0]?.name || '';
// "Kasumi Yasuda – Fool Night #12" -> { stem: "Fool Night", vol: 12 }
function dynitParse(p) {
  const name = decode(p.name).replace(/^.*?\s+–\s+/, '');
  const m = /^(.*?)\s*#(\d+)\s*$/.exec(name);
  return m ? { stem: m[1].trim(), vol: +m[2] } : { stem: name.trim(), vol: null };
}
function dynitQuery(q) {
  return cached('dyq:' + norm(q), 3 * 3600e3, async () => {
    const list = await curlJson(`${DYNIT}/wp-json/wc/store/v1/products?search=${encodeURIComponent(q)}&per_page=100`);
    return list.filter(p => /dynit/i.test(attr(p, 'Marca')) && p.categories?.some(c => c.slug === 'manga'))
      .map(p => ({ ...dynitParse(p), date: dmyToIso(attr(p, 'Data di uscita')), url: p.permalink, img: p.images?.[0]?.thumbnail || '' }));
  });
}
async function dynitSearch(q) {
  const out = new Map();
  for (const it of await dynitQuery(q)) {
    if (it.vol === null) continue; // cofanetti e box
    const g = out.get(it.stem) || { id: 'dynit:' + it.stem, title: it.stem, cover: it.img, n: 0, top: 0 };
    g.n++; if (it.vol > g.top) { g.top = it.vol; g.cover = it.img || g.cover; }
    out.set(it.stem, g);
  }
  return [...out.values()].slice(0, 6).map(g => ({ id: g.id, title: g.title, cover: g.cover, sub: g.n > 1 ? `Dynit, ${g.n} volumi` : 'Dynit' }));
}
async function dynitLatest(stem) {
  const vols = (await dynitQuery(stem)).filter(v => v.vol !== null && norm(v.stem) === norm(stem)).sort((a, b) => a.vol - b.vol);
  if (!vols.length) throw new HttpError(404, 'Serie Dynit non trovata');
  const nl = nextLast(vols);
  const pick = vol => vols.find(v => v.vol === vol);
  const ref = pick((nl.next || nl.last || vols[vols.length - 1]).vol);
  return { title: stem, cover: (nl.last ? pick(nl.last.vol) : ref).img, url: ref.url,
    urls: Object.fromEntries(vols.map(v => [v.vol, v.url])), ...nl };
}

// ---------- API ----------
const SOURCES = { jpop: jpopSearch, star: starSearch, dynit: dynitSearch };
async function search(q, src) {
  q = (q || '').trim();
  if (q.length < 2) return [];
  if (src) { if (!SOURCES[src]) throw new HttpError(400, 'Editore sconosciuto: ' + src); return SOURCES[src](q); }
  const parts = await Promise.all(Object.values(SOURCES).map(f => f(q).catch(() => [])));
  return parts.flat();
}
function latest(id) {
  if (!id) throw new HttpError(400, 'Manca id');
  if (id.startsWith('star:')) return starLatest(id.slice(5));
  if (id.startsWith('dynit:')) return dynitLatest(id.slice(6));
  return jpopLatest(id);
}

// Gestisce /api/manga/*; restituisce false se l'indirizzo non è suo
async function handle(url, sendJson, res) {
  if (!url.pathname.startsWith('/api/manga/')) return false;
  try {
    if (url.pathname === '/api/manga/search') sendJson(res, 200, await search(url.searchParams.get('q'), url.searchParams.get('src')));
    else if (url.pathname === '/api/manga/latest') sendJson(res, 200, await latest(url.searchParams.get('id')));
    else sendJson(res, 404, { error: 'Indirizzo sconosciuto' });
  } catch (e) {
    if (!e.status) log(e.stack || e.message);
    sendJson(res, e.status || 502, { error: e.status ? e.message : "Dati dell'editore non disponibili ora" });
  }
  return true;
}

// all'avvio prepara il catalogo J-POP, così la prima ricerca è veloce
function warmUp() { getCatalog().catch(e => log('catalogo J-POP non scaricato: ' + e.message)); }

module.exports = { handle, warmUp, _test: { parseVol, nextLast, itToIso, dynitParse } };
