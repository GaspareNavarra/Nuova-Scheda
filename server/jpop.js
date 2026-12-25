// Volumi italiani J-POP Manga per la "nuova scheda".
// Catalogo: la sitemap del negozio Shopify di J-POP (7 richieste), tenuta in cache 24 ore. Prima era products.json,
// che da dicembre 2026 risponde sempre 429. La sitemap non dice la serie: vedi seriesFinder.
// Catalogo e date sono salvati anche su disco (data/jpop-cache.json), così un riavvio non riscarica tutto:
// il negozio risponde 429 ("troppe richieste") se lo si interroga troppo spesso.
// Data di uscita: la voce "Data pub." nella pagina del volume. Se il sito cambia, sono da aggiornare
// le funzioni volumeOf/seriesOf e la regex di pubDate.
const BASE = 'https://j-pop.it';
const UA = 'NuovaScheda/1.0 (uso personale)'; // il negozio respinge chi si finge un browser
const fs = require('fs');
const path = require('path');
const CACHE_FILE = path.join(__dirname, 'data', 'jpop-cache.json');
const CATALOG_MS = 24 * 60 * 60 * 1000;
const DATE_MS = 12 * 60 * 60 * 1000;
const MESI = { gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12 };

const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Con 429 aspetta e riprova fino a 3 volte, ma solo se l'attesa è breve: se il sito chiede di aspettare di più
// (es. 60 secondi) non si aspetta, si usano le date già salvate e per quel tempo non lo si interroga più.
// Ogni richiesta ha un tempo massimo, così un sito lento non blocca la nuova scheda.
let blockedUntil = 0;
// Il catalogo (patient) invece aspetta e riprende dalla stessa pagina.
async function get(p, patient) {
  for (let attempt = 0; ; attempt++) {
    if (patient && attempt < 10 && Date.now() < blockedUntil) await sleep(blockedUntil - Date.now() + 1000);
    if (Date.now() < blockedUntil) throw new Error('J-POP chiede di aspettare');
    const r = await fetch(BASE + p, { headers: { 'User-Agent': UA, 'Accept-Language': 'it-IT,it' }, signal: AbortSignal.timeout(10000) });
    if (r.status === 429) {
      const wait = +r.headers.get('retry-after') || 2 ** (attempt + 1);
      if (wait > 8 || attempt >= 3) { blockedUntil = Date.now() + Math.max(wait, 30) * 1000; if (patient && attempt < 10) continue; throw new Error('J-POP ha risposto 429'); }
      await sleep(wait * 1000); continue;
    }
    if (!r.ok) throw new Error(`J-POP ha risposto ${r.status}`);
    return r;
  }
}

// ---- cache su disco ----
let disk = { catalogAt: 0, catalog: [], dates: {}, announced: {} };
try { disk = { ...disk, ...JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) }; } catch {}
let saveTimer;
const saveDisk = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => {
  try { fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true }); fs.writeFileSync(CACHE_FILE, JSON.stringify(disk)); } catch {}
}, 1000); };

// Le varianti, i cofanetti e le edizioni speciali non contano come "prossimo volume"
const isExtra = p => /variant|cut-price|cofanetto|box|bundle|limited|special|gadget|standee/i.test(p.handle + ' ' + p.title);
const volumeOf = p => { const m = /(?:vol\.?\s*)?(\d+(?:\.\d+)?)\s*$/i.exec(p.title.trim()); return m ? parseFloat(m[1]) : null; };
const decode = s => s.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
// "CHOUJIN X VOL.14" -> "CHOUJIN X"
const stemOf = title => title.trim().replace(/[\s\-–,:]*(?:vol\.?\s*)?\d+(?:\.\d+)?\s*$/i, '').trim();
const nice = t => t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s\-–(/:!.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : t;
// Il nome della serie è anche l'id di quelle seguite, quindi non deve cambiare: vale quello del catalogo già noto
// (stesso volume, poi stesso titolo senza numero); solo per le serie nuove si usa il titolo.
function seriesFinder(known) {
  const byHandle = new Map(), byStem = new Map();
  // a parità di titolo vince la serie con più volumi (il negozio a volte scrive lo stesso nome in due modi)
  for (const [series, vols] of [...(known || [])].sort((a, b) => a[1].length - b[1].length)) for (const v of vols) { byHandle.set(v.handle, series); byStem.set(norm(stemOf(v.title)), series); }
  return (handle, title) => {
    const stem = stemOf(title), key = norm(stem);
    if (byHandle.has(handle)) return byHandle.get(handle);
    if (!byStem.has(key)) byStem.set(key, nice(stem));
    return byStem.get(key);
  };
}


let catalog = disk.catalog.length ? new Map(disk.catalog) : null, catalogAt = disk.catalogAt, loading = null;
async function loadCatalog() {
  if (catalog && Date.now() - catalogAt < CATALOG_MS) return catalog;
  if (loading) return catalog || loading; // vecchio ma usabile, intanto si aggiorna
  loading = (async () => {
    const all = [], seriesOf = seriesFinder(catalog);
    const index = await (await get('/sitemap.xml', true)).text();
    const maps = [...index.matchAll(/<loc>([^<]*\/sitemap_products_[^<]*)<\/loc>/g)].map(m => new URL(decode(m[1])));
    for (const u of maps) {
      await sleep(1200); // con calma
      const xml = await (await get(u.pathname + u.search, true)).text();
      for (const [, block] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
        const handle = /<loc>[^<]*\/products\/([^<]+)<\/loc>/.exec(block)?.[1];
        const title = decode(/<image:title>([^<]*)</.exec(block)?.[1] || '').trim();
        if (!handle || !title || isExtra({ handle, title })) continue;
        const vol = volumeOf({ title });
        if (vol === null) continue;
        const series = seriesOf(handle, title);
        if (series) all.push({ series, vol, handle, title, image: decode(/<image:loc>([^<]*)</.exec(block)?.[1] || '') });
      }
    }
    if (all.length < 100) throw new Error('sitemap di J-POP incompleta');
    const bySeries = new Map();
    for (const v of all) {
      if (!bySeries.has(v.series)) bySeries.set(v.series, []);
      bySeries.get(v.series).push(v);
    }
    for (const list of bySeries.values()) list.sort((a, b) => a.vol - b.vol);
    catalog = bySeries; catalogAt = Date.now();
    disk.catalog = [...bySeries]; disk.catalogAt = catalogAt; saveDisk();
    return catalog;
  })().finally(() => { loading = null; });
  loading.catch(() => {});
  return catalog || loading;
}

const small = src => src ? src.replace(/(\.\w+)(\?|$)/, '_200x$1$2') : '';

async function search(q) {
  const cat = await loadCatalog(), nq = norm(q);
  if (!nq) return [];
  const words = nq.split(' ');
  const hits = [];
  for (const [series, vols] of cat) {
    const ns = ' ' + norm(series + ' ' + vols[0].title);
    if (!words.every(w => ns.includes(' ' + w))) continue; // ogni parola deve iniziare una parola del titolo
    const last = vols[vols.length - 1];
    hits.push({ id: series, title: series, cover: small(last.image),
      sub: `J-POP, ultimo volume: ${last.vol}`,
      score: norm(series).startsWith(nq) ? 0 : 1 });
  }
  return hits.sort((a, b) => a.score - b.score || a.title.localeCompare(b.title)).slice(0, 8).map(({ score, ...h }) => h);
}

// Le date già passate non cambiano più: restano in cache per sempre. Quelle future o mancanti si ricontrollano ogni 12 ore.
async function pubDate(handle) {
  const hit = disk.dates[handle], today = new Date().toISOString().slice(0, 10);
  if (hit && ((hit.date && hit.date <= today) || Date.now() - hit.at < DATE_MS)) return hit.date;
  const html = await (await get('/products/' + handle)).text();
  const text = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  const m = /Data pub\.?\s*(\d{1,2})\s+([a-z]+)\s+(\d{4})/i.exec(text);
  const date = m && MESI[m[2].toLowerCase()] ? `${m[3]}-${String(MESI[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
  disk.dates[handle] = { at: Date.now(), date }; saveDisk();
  return date;
}

// Ultimo volume uscito e, se annunciato, il prossimo (con data di uscita)
// Date annunciate da altre fonti (Dynit): restano salvate anche quando il sito toglie il volume
function remember(series, vol, date) {
  disk.announced = disk.announced || {};
  if (disk.announced[series + '#' + vol] !== date) { disk.announced[series + '#' + vol] = date; saveDisk(); }
}

// dateOf(vol): fonte di riserva per i volumi di cui J-POP non dà la data (la usa server.js con Dynit)
async function latest(series, dateOf) {
  const cat = await loadCatalog();
  const vols = cat.get(series);
  if (!vols) throw new Error('Serie non trovata su J-POP');
  const today = new Date().toISOString().slice(0, 10);
  const tail = vols.slice(-3); // gli ultimi tre bastano a trovare "uscito" e "in arrivo"
  const dated = [];
  for (const v of tail) {
    let date = await pubDate(v.handle).catch(() => disk.dates[v.handle]?.date ?? null);
    if (!date && dateOf) { date = await dateOf(v.vol).catch(() => null); if (date) remember(series, v.vol, date); }
    if (!date) date = disk.announced?.[series + '#' + v.vol] ?? null;
    dated.push({ ...v, date });
  }
  const out = dated.filter(v => v.date && v.date <= today).pop() || null;
  const next = dated.find(v => v.date && v.date > today) || null;
  const pick = v => v && { vol: v.vol, date: v.date, cover: small(v.image), url: `${BASE}/products/${v.handle}` };
  const shown = next || out || vols[vols.length - 1];
  return { id: series, title: series, cover: small(shown.image), url: `${BASE}/products/${shown.handle}`, last: pick(out), next: pick(next), total: vols.length,
    urls: Object.fromEntries(vols.map(v => [v.vol, `${BASE}/products/${v.handle}`])) }; // per aprire il primo volume che manca
}

module.exports = { search, latest, remember };
