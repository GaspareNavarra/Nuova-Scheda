# Handoff: sezione "Anime e manga in uscita" della nuova scheda

Questo file serve a un'altra sessione di Claude Code per costruire (o riparare) la sezione anime e manga in una versione simile della nuova scheda personale di Brave. Il progetto di destinazione può essere un po' diverso da questo: **adatta i nomi di file, id e classi a quello che trovi**, ma mantieni l'architettura e le regole qui sotto, perché sono il risultato di problemi reali già risolti.

In fondo, nell'appendice, c'è il codice completo e funzionante della versione di lavoro: usalo come riferimento, non incollarlo alla cieca.

## Cosa fa, dal punto di vista di chi la usa

Due colonne affiancate, "Anime in uscita" e "Manga in uscita", ognuna con:

- un pulsante **+** che apre una ricerca. I risultati compaiono **subito con la copertina** in un menu a tendina sopra la pagina (come una select con ricerca): si scorre dentro il menu e il riquadro sotto non cambia altezza. Frecce su/giù per muoversi, Invio per scegliere, Esc o clic fuori per chiudere;
- la lista delle serie seguite, ordinate per uscita più vicina. Ogni riga ha copertina, titolo, una frase sulla prossima uscita e un "badge" a destra (prossimo episodio o volume). Le uscite dei prossimi giorni sono evidenziate col colore principale;
- la ✕ su ogni riga (visibile al passaggio del mouse) per smettere di seguire;
- la riga intera è un link: per i manga apre la pagina del volume sul sito dell'editore.

**Anime**: dati da AniList (prossimo episodio, data e ora, conto alla rovescia).

**Manga**: volumi italiani di tre editori:

- J-POP;
- Star Comics;
- Dynit, solo per gli editori diversi dai primi due: Dynit vende anche volumi J-POP e Star, che sarebbero doppioni.

Per ogni serie si vede l'ultimo volume uscito e, se annunciato, il prossimo con la data.

**Volumi posseduti** (solo manga): sotto ogni manga c'è "Segna fin dove sei arrivato". Dopo il primo clic diventa "Ho fino al vol. − N +".

- Se mancano volumi già usciti, la riga va in cima con badge `−N` e la frase "Ti mancano il 33 e il 34. Poi il 35 il 4 dicembre 2026".
- Il link apre il primo volume mancante.
- Il numero cambia **subito** al clic, con una piccola animazione, senza aspettare il server.

## Architettura

```
Estensione Brave (MV3)                     Server Node locale (localhost:3000)
  app.js ── AniList (diretto, CORS ok)       server.js  /api/manga/search, /api/manga/latest
  app.js ── fetch localhost:3000 ─────────►  jpop.js    (j-pop.it, Shopify)
                                             editori.js (starcomics.com, dynit.it)
```

### Perché i manga passano da un server locale

- I siti degli editori non mandano gli header CORS, quindi l'estensione non può leggerli direttamente.
- Brave **non concede** i nuovi `host_permissions` aggiunti a un'estensione già installata. Nella versione di lavoro c'era già il permesso per `http://localhost:3000/*`, quindi tutto passa da lì.
- Il server risponde sempre con `Access-Control-Allow-Origin: *`.
- Il server è Node **senza dipendenze** (`http`, `fs` e il `fetch` globale di Node 18+). Nella versione di lavoro è lo stesso server che serve l'oroscopo, ma può essere uno a parte.

AniList invece manda CORS e funziona direttamente dal browser con `fetch('https://graphql.anilist.co', {method:'POST', ...})`, senza permessi.

## Contratto delle API del server

### `GET /api/manga/search?q=<testo>[&src=jpop|star|dynit]`

Restituisce un array di al massimo 12 elementi:

```json
[{ "id": "Rent a Girlfriend", "title": "Rent a Girlfriend", "cover": "https://…_200x.jpg", "sub": "J-POP, ultimo volume: 35" }]
```

- Con `src` interroga **un solo** editore. La nuova scheda fa tre richieste separate e mostra i risultati man mano che arrivano: J-POP e Star rispondono in meno di mezzo secondo, Dynit in 3–5 secondi.
- Senza `src` le fa tutte insieme con `Promise.allSettled` e risponde 502 solo se falliscono tutte.

### `GET /api/manga/latest?id=<id>`

| Forma dell'id | Editore |
|---|---|
| nome della serie, es. `Rent a Girlfriend` | J-POP |
| `star:<slug>`, es. `star:blue-box` | Star Comics |
| `dynit:<serie>` | Dynit |

Risposta (in caso di errore: 502 e `{ "error": "…" }`):

```json
{
  "id": "…", "title": "…", "cover": "…", "url": "pagina del volume mostrato",
  "last": { "vol": 34, "date": "2026-08-25", "cover": "…", "url": "…" },
  "next": { "vol": 35, "date": "2026-12-04", "cover": "…", "url": "…" },
  "total": 35,
  "urls": { "1": "…", "2": "…" }
}
```

- `last` e `next` possono essere `null`.
- `urls` collega ogni numero di volume alla sua pagina e serve per aprire il primo volume mancante.

## Le fonti dati e le loro insidie

### J-POP (`jpop.js`)

- **Catalogo**: `https://j-pop.it/collections/all/products.json?limit=250&page=N`. È un negozio Shopify, con circa 20 pagine e mezzo secondo di pausa fra una e l'altra.
  - La serie si ricava dal tag `serie:<Nome>`, il numero del volume dal titolo.
  - Vanno esclusi variant, cofanetti, box set e simili.
  - Il catalogo resta in cache su disco (`data/jpop-cache.json`) per alcune ore.
- **Data di uscita**: non c'è nel catalogo. Si trova solo nella pagina del volume (`/products/<handle>`), nel testo "Data pub. 25 agosto 2026", con il mese scritto in italiano.
  - Le date già passate restano in cache per sempre; quelle future o mancanti si ricontrollano ogni 12 ore.
  - Per ogni serie si datano solo gli ultimi 3 volumi.
- **ATTENZIONE, problema reale del 14/12/2026**: J-POP risponde `429` con `retry-after: 60` alle pagine dei volumi. Se il codice aspetta e riprova, la nuova scheda resta bloccata per minuti e sembra rotta: perfino il pulsante dei volumi posseduti "non va". Regole:
  - se il 429 chiede di aspettare più di 8 secondi, **non aspettare**: segna il sito come bloccato per quel tempo e usa le date in cache;
  - metti un tempo massimo a ogni `fetch` con `AbortSignal.timeout(10000)`.
- **Data di riserva**: se J-POP non dà la data, la si cerca su Dynit, dove i volumi J-POP risultano con editore "Edizioni BD".
  - Dynit spesso annuncia il prossimo volume J-POP **prima** di J-POP stesso.
  - Le date prese da Dynit **vanno salvate su disco**: quando il volume esaurisce, Dynit lo toglie e la data sparisce.
- Non falsificare lo User-Agent fingendosi un browser. Usa un UA onesto del tipo `Mozilla/5.0 (…) nuova-scheda-personale/1.0`.

### Star Comics (`editori.js`, oggetto `star`)

- **Ricerca**: `https://www.starcomics.com/ricerca-fumetti/autocomplete?q=<testo>` restituisce JSON con `{titolo, highlight, url: "/fumetto/<slug>-<N>"}`.
  - I risultati con `<small>` in `highlight` sono edizioni speciali: vanno saltati.
  - Si raggruppa per slug e si tiene il volume più alto.
- **Serie**: la pagina `/titoli-fumetti/<slug>` contiene il titolo nell'`<h1>` e i link `/fumetto/<slug>-<N>`.
- **Volume**: la pagina `/fumetto/<slug>-<N>` contiene "Data di pubblicazione: gg/mm/aaaa" e la copertina in `og:image`.
  - Va in cache su disco in `data/editori-cache.json`.
  - Nella ricerca le copertine si caricano in parallelo per le prime 6 serie, così compaiono subito.

### Dynit (`editori.js`, oggetto `dynit`)

- **API**: Store API di WooCommerce, `https://dynit.it/wp-json/wc/store/v1/products?search=<testo>&category=270&per_page=100`.
  - La data di uscita è nell'attributo `pa_data_rilascio` (gg/mm/aaaa), l'editore in `pa_marca`.
  - I nomi hanno la forma "Autore – Serie #NN".
- **Cloudflare**: senza gli header `Accept: application/json` e `X-Requested-With: XMLHttpRequest` risponde 403 o con la pagina "Just a moment". Con quegli header e un paio di tentativi in caso di 403 funziona.
- **Lentezza**: 3–5 secondi per richiesta. Va tenuto in memoria per qualche ora (cache delle promesse).
- **Editori**: escludi "Edizioni BD" (cioè J-POP), "J-POP" e "Star Comics", che sono già coperti dalle altre fonti.
- **Grafie**: Dynit scrive spesso il titolo col trattino ("Rent-A-Girlfriend"). Cerca anche quella forma.

## Lato estensione (`app.js`)

**Dati salvati** in `localStorage`:

- `rel.anime` e `rel.manga`: array di `{id, title, cover}`, più `owned` (numero) per i manga;
- `relLast.<kind>`: `{ids, items}`, l'ultima lista disegnata.

**Configurazione**: un oggetto `REL` con una voce per tipo (`anime`, `manga`), ognuna con:

- `search(q)`;
- `load(saved)`, che restituisce gli elementi pronti da disegnare `{id, title, cover, url, badge, when, fresh, sort, owned?}`;
- per i manga, `parts(q)`: le tre ricerche separate.

**`relLoad(kind)`**:

1. Se esiste, disegna **subito** l'ultima lista salvata (`relLast`), poi chiama `load` e ridisegna.
2. Le serie si caricano **tutte in parallelo** (`Promise.all`), mai una dopo l'altra.
3. Se il server locale non risponde, magari perché si sta ancora avviando dopo l'accensione del PC:
   - riprova da sola ogni 15 secondi, fino a 40 volte;
   - lascia visibile la lista vecchia invece di sostituirla con un errore.

**Errori per singola serie**: se una serie fallisce, compare la riga "Dati dell'editore non disponibili ora" e le altre restano.

**Volumi posseduti**:

- `missing = ultimoUscito − owned`;
- con `missing > 0`: frase "Ti manca/Ti mancano…", badge `−N`, riga in cima e link a `urls[owned+1]`;
- il clic su − o + aggiorna subito il DOM e ricarica la lista 600 ms dopo (un solo ricaricamento anche con clic rapidi).

**Aggiornamenti periodici**: anime e manga si ricaricano ogni 30 minuti.

**Animazioni e loader**:

- righe "scheletro" con un riflesso che scorre (`aria-busy="true"` finché non arrivano i dati);
- ingresso delle righe a cascata;
- menu dei risultati che scende;
- uscita animata quando si toglie una serie;
- tutto disattivato con `prefers-reduced-motion`.

**Regola MV3**: niente JavaScript inline nell'HTML. Tutto il codice sta in `app.js`.

## Se a casa "non funziona", controlla in quest'ordine

1. **Il server locale è acceso?** Apri `http://localhost:3000/api/manga/search?q=rent` nel browser: deve rispondere JSON. Se non risponde, il server non c'è o è su un'altra porta.
2. **Prova la risposta più lenta.** Apri `http://localhost:3000/api/manga/latest?id=Rent%20a%20Girlfriend`: deve rispondere in pochi secondi. Se resta appesa, è il problema del 429 di J-POP descritto sopra: niente attese lunghe e un tempo massimo su ogni `fetch`.
3. **Permesso nel manifest.** `manifest.json` deve avere `"http://localhost:3000/*"` in `host_permissions`. Se lo aggiungi a un'estensione già installata, Brave potrebbe ignorarlo: **rimuovi e reinstalla** l'estensione oppure usa un endpoint già permesso.
4. **Console della nuova scheda** (F12): errori CORS significano che il server non manda `Access-Control-Allow-Origin: *`. Errori CSP significano che c'è codice inline nell'HTML.
5. **Anime vuoti**: AniList funziona dal browser senza permessi. Se fallisce, controlla la query GraphQL nella console e il limite di richieste di AniList (90 al minuto).
6. **Node**: serve la versione 18 o successiva, per avere `fetch` e `AbortSignal.timeout`.
7. **Ricarica**: dopo ogni modifica, ricarica l'estensione con ↻ in `brave://extensions`.

## Avvio automatico del server (Windows)

Per non dover lanciare `npm start` ogni mattina: uno script `.vbs` nella cartella Esecuzione automatica (`shell:startup`) che tiene acceso il server e lo riavvia se si ferma.

```vbs
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "C:\percorso\del\server"
Do
  started = Timer
  sh.Run "cmd /c """"C:\percorso\node.exe"" server.js >> data\server.log 2>&1""", 0, True
  If Abs(Timer - started) < 3 Then
    WScript.Sleep 60000   ' uscito subito (porta già occupata?): aspetta di più
  Else
    WScript.Sleep 10000
  End If
Loop
```

Nel server, completa lo script con:

- un gestore `uncaughtException` che scrive l'errore nel log ed esce, così lo script lo riavvia;
- un gestore `unhandledRejection` che scrive solo nel log;
- su `EADDRINUSE` (porta già occupata): un messaggio e `process.exit(0)`.

Adatta i percorsi: `where node` dice dov'è `node.exe`.

---

# Appendice: codice della versione funzionante (14/12/2026)

## Server: `jpop.js` (completo)

```js
// Volumi italiani J-POP Manga per la "nuova scheda".
// Catalogo: l'elenco prodotti del negozio Shopify di J-POP (products.json), tenuto in cache 24 ore.
// Catalogo e date sono salvati anche su disco (data/jpop-cache.json), così un riavvio non riscarica tutto:
// il negozio risponde 429 ("troppe richieste") se lo si interroga troppo spesso.
// Data di uscita: la voce "Data pub." nella pagina del volume. Se il sito cambia, sono da aggiornare
// le funzioni volumeOf/seriesOf e la regex di pubDate.
const BASE = 'https://j-pop.it';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) nuova-scheda-personale/1.0';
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
async function get(p) {
  for (let attempt = 0; ; attempt++) {
    if (Date.now() < blockedUntil) throw new Error('J-POP chiede di aspettare');
    const r = await fetch(BASE + p, { headers: { 'User-Agent': UA, 'Accept-Language': 'it-IT,it' }, signal: AbortSignal.timeout(10000) });
    if (r.status === 429) {
      const wait = +r.headers.get('retry-after') || 2 ** (attempt + 1);
      if (wait > 8 || attempt >= 3) { blockedUntil = Date.now() + Math.max(wait, 30) * 1000; throw new Error('J-POP ha risposto 429'); }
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
const seriesOf = p => { const t = (p.tags || []).find(t => /^serie:/i.test(t)); return t ? t.slice(6).trim() : null; };

let catalog = disk.catalog.length ? new Map(disk.catalog) : null, catalogAt = disk.catalogAt, loading = null;
async function loadCatalog() {
  if (catalog && Date.now() - catalogAt < CATALOG_MS) return catalog;
  if (loading) return loading;
  loading = (async () => {
    const all = [];
    for (let page = 1; page <= 60; page++) {
      if (page > 1) await sleep(500); // con calma, una pagina ogni mezzo secondo
      const { products } = await (await get(`/collections/all/products.json?limit=250&page=${page}`)).json();
      if (!products.length) break;
      for (const p of products) {
        const series = seriesOf(p);
        if (!series || isExtra(p)) continue;
        const vol = volumeOf(p);
        if (vol === null) continue;
        all.push({ series, vol, handle: p.handle, title: p.title, image: p.images?.[0]?.src || '' });
      }
    }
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
  return loading;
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
```

## Server: `editori.js` (completo)

```js
// Volumi italiani di Star Comics e Dynit, con la stessa forma di risposta di jpop.js.
// Gli id delle serie hanno il prefisso dell'editore: "star:kaiju-no-8", "dynit:The Rising Of The Shield Hero".
// Star Comics: ricerca dall'autocomplete del sito, volumi dalla pagina della serie, data ("Data di pubblicazione")
// dalla pagina del volume. Dynit: API del negozio WooCommerce, che ha già la "Data di uscita" fra gli attributi.
// Se i siti cambiano, sono da aggiornare le regex qui sotto.
const fs = require('fs');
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

async function get(url, json) {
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
```

## Server: estratto di `server.js` (risposta JSON e route dei manga)
In cima al file servono anche `const jpop = require('./jpop'); const editori = require('./editori');`. `MIME['.json']` vale `application/json; charset=utf-8`. Il resto del file (oroscopo) non riguarda questa sezione.

```js
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(obj));
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');

  // Volumi italiani J-POP per la nuova scheda (vedi jpop.js)
  if (url.pathname === '/api/jpop/search') {
    try { return sendJson(res, 200, await jpop.search(url.searchParams.get('q') || '')); }
    catch (err) { return sendJson(res, 502, { error: err.message }); }
  }
  if (url.pathname === '/api/jpop/latest') {
    try { return sendJson(res, 200, await jpop.latest(url.searchParams.get('id') || '')); }
    catch (err) { return sendJson(res, 502, { error: err.message }); }
  }

  // Manga italiani da J-POP, Star Comics e Dynit (id "star:..." / "dynit:...", senza prefisso = J-POP)
  if (url.pathname === '/api/manga/search') {
    const q = url.searchParams.get('q') || '';
    const SRC = { jpop: () => jpop.search(q), star: () => editori.star.search(q), dynit: () => editori.dynit.search(q) };
    const src = url.searchParams.get('src'); // una fonte sola: la nuova scheda le chiede separate, così Dynit (lento) non frena le altre
    if (SRC[src]) {
      try { return sendJson(res, 200, await SRC[src]()); } catch (err) { return sendJson(res, 502, { error: err.message }); }
    }
    const parts = await Promise.allSettled(Object.values(SRC).map(f => f()));
    const hits = parts.flatMap(p => p.status === 'fulfilled' ? p.value : []);
    if (!hits.length && parts.every(p => p.status === 'rejected')) return sendJson(res, 502, { error: parts[0].reason.message });
    return sendJson(res, 200, hits.slice(0, 12));
  }
  if (url.pathname === '/api/manga/latest') {
    const id = url.searchParams.get('id') || '';
    try {
      const [, pre, key] = /^(star|dynit):(.*)$/.exec(id) || [];
      if (pre) return sendJson(res, 200, await editori[pre].latest(key));
      const l = await jpop.latest(id, vol => editori.dynit.jpopDate(id, vol));
      if (!l.next) { // J-POP non ha ancora la scheda del prossimo volume: guardo se Dynit lo annuncia già
        const a = await editori.dynit.announced(l.title, l.last?.vol ?? 0).catch(() => null);
        if (a) { jpop.remember(id, a.vol, a.date); l.next = { vol: a.vol, date: a.date, cover: a.image, url: a.url }; l.urls[a.vol] = a.url; if (a.image) l.cover = a.image; l.url = a.url; }
      }
      return sendJson(res, 200, l);
    } catch (err) { return sendJson(res, 502, { error: err.message }); }
  }
```

## Estensione: aiuti generici in cima ad `app.js`
Le chiavi in localStorage hanno il prefisso `ns.`.

```js
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Mette il contenuto al posto del segnaposto (aria-busy). Solo la prima volta lo fa entrare in scena,
// un elemento dopo l'altro; gli aggiornamenti periodici cambiano il contenuto senza animazioni.
function fill(el, html, className) {
  const first = el.getAttribute('aria-busy') === 'true';
  if (className !== undefined) el.className = className;
  el.innerHTML = html;
  el.removeAttribute('aria-busy');
  el.classList.remove('refreshing');
  if (first) {
    [...el.children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 10)));
    el.classList.add('enter');
    setTimeout(() => el.classList.remove('enter'), 1200);
  }
}
// Fa uscire un elemento con un'animazione breve, poi esegue il resto
const leave = (el, then) => {
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return then();
  el.classList.add('leaving'); setTimeout(then, 220);
};
const skelRows = n => Array.from({ length: n }, (_, i) => `<li class="sk-row" aria-hidden="true"><span class="sk sk-cover"></span><span class="sk-lines"><span class="sk sk-line" style="width:${[60, 45, 70][i % 3]}%"></span><span class="sk sk-line" style="width:${[85, 75, 65][i % 3]}%"></span></span></li>`).join('');
const store = {
  get(k, d) { try { const v = localStorage.getItem('ns.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ns.' + k, JSON.stringify(v)); } catch {} }
};
```

## Estensione: sezione anime e manga di `app.js`
`links` e `animeWorldBase` riguardano i link fissati della versione di lavoro: se nel progetto di destinazione non ci sono, togli `animeWorldBase` e usa il link di AniList (`https://anilist.co/anime/<id>`).

```js
/* ---- Anime (AniList) e manga (MangaDex) in uscita ---- */
const relFmt = sec => {
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
  return d ? `${d}g ${h}h` : h ? `${h}h ${m}m` : `${m} min`;
};
const relAgo = ms => {
  const h = Math.floor(ms / 3.6e6), d = Math.floor(h / 24);
  return h < 1 ? 'uscito ora' : h < 24 ? `uscito ${h === 1 ? "un'ora" : h + ' ore'} fa` : d === 1 ? 'uscito ieri' : `uscito ${d} giorni fa`;
};
const animeWorldBase = () => (links.find(l => /animeworld/i.test(l.url))?.url || 'https://www.animeworld.ac').replace(/\/+$/, '');

const anilist = (query, variables) => fetch('https://graphql.anilist.co', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
  body: JSON.stringify({ query, variables }),
}).then(r => r.json()).then(j => { if (j.errors) throw new Error(j.errors[0].message); return j.data; });

// Volumi italiani J-POP: passano dal server locale dell'oroscopo (legge il negozio j-pop.it)
const LOCAL = 'http://localhost:3000';
const jp = path => fetch(LOCAL + '/api/manga' + path) // J-POP, Star Comics e Dynit
  .catch(() => { throw new Error('server locale spento'); })
  .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'J-POP ' + r.status); return j; });
// Giorni da oggi a una data "2026-08-25" (negativo = nel passato)
const daysTo = iso => { const t = new Date(); t.setHours(0, 0, 0, 0); const [y, m, d] = iso.split('-').map(Number); return Math.round((new Date(y, m - 1, d) - t) / 864e5); };
const fmtDay = iso => new Date(iso + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
function jpWhen(l) {
  if (l.next) {
    const n = daysTo(l.next.date);
    const quando = n === 0 ? 'esce oggi' : n === 1 ? 'esce domani' : `esce il ${fmtDay(l.next.date)}, tra ${n} giorni`;
    return `Vol. ${l.next.vol} ${quando}`;
  }
  if (l.last) {
    const n = -daysTo(l.last.date);
    return n === 0 ? 'Uscito oggi' : n === 1 ? 'Uscito ieri' : n < 30 ? `Uscito ${n} giorni fa` : `Uscito il ${fmtDay(l.last.date)}, prossimo non ancora annunciato`;
  }
  return 'Data di uscita non indicata';
}

const REL = {
  anime: {
    key: 'anime', list: 'animeList',
    empty: 'Nessun anime seguito. Aggiungine uno con +.',
    async search(q) {
      const d = await anilist(`query($q:String){Page(perPage:6){media(search:$q,type:ANIME,sort:POPULARITY_DESC){id title{romaji english} coverImage{medium} status seasonYear}}}`, { q });
      return d.Page.media.map(m => ({ id: m.id, title: m.title.english || m.title.romaji, cover: m.coverImage.medium,
        sub: [m.seasonYear, m.status === 'RELEASING' ? 'in corso' : m.status === 'NOT_YET_RELEASED' ? 'in arrivo' : 'concluso'].filter(Boolean).join(', ') }));
    },
    async load(saved) {
      if (!saved.length) return [];
      const d = await anilist(`query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:ANIME){id title{romaji english} coverImage{medium} status episodes nextAiringEpisode{episode airingAt timeUntilAiring}}}}`, { ids: saved.map(s => s.id) });
      return d.Page.media.map(m => {
        const n = m.nextAiringEpisode, title = m.title.english || m.title.romaji;
        return { id: m.id, title, cover: m.coverImage.medium,
          url: `${animeWorldBase()}/search?keyword=${encodeURIComponent(m.title.romaji)}`,
          badge: n ? `Ep. ${n.episode}` : '',
          when: n ? (n.timeUntilAiring < 86400 ? `Esce tra ${relFmt(n.timeUntilAiring)}, alle ${new Date(n.airingAt * 1000).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`
                    : `Esce ${new Date(n.airingAt * 1000).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'short' })}, tra ${relFmt(n.timeUntilAiring)}`)
              : m.status === 'FINISHED' ? 'Serie conclusa' : 'Data del prossimo episodio non annunciata',
          fresh: !!n && n.timeUntilAiring < 86400,
          sort: n ? n.airingAt : Infinity };
      }).sort((a, b) => a.sort - b.sort);
    },
  },
  manga: {
    key: 'manga', list: 'mangaList',
    empty: 'Nessun manga seguito. Aggiungi con + le serie che leggi (J-POP, Star Comics, Dynit).',
    async search(q) { return jp('/search?q=' + encodeURIComponent(q)); },
    // Una richiesta per editore: i risultati veloci (J-POP, Star) arrivano prima di Dynit, che è lento
    parts: q => ['jpop', 'star', 'dynit'].map(src => jp(`/search?src=${src}&q=${encodeURIComponent(q)}`).catch(() => [])),
    async load(saved) {
      const out = [];
      await Promise.all(saved.map(async s => { // tutte insieme: Dynit risponde in qualche secondo
        try {
          const l = await jp('/latest?id=' + encodeURIComponent(s.id));
          const nextIn = l.next ? daysTo(l.next.date) : null, lastAgo = l.last ? -daysTo(l.last.date) : null;
          const lastVol = l.last ? Math.floor(l.last.vol) : 0;
          const owned = Number.isFinite(s.owned) ? s.owned : null;
          const missing = owned === null ? 0 : lastVol - owned;
          const item = { id: s.id, title: l.title, cover: l.cover, url: l.url || '',
            badge: l.next ? `Vol. ${l.next.vol}` : l.last ? `Vol. ${l.last.vol}` : '',
            when: jpWhen(l),
            fresh: (nextIn !== null && nextIn <= 7) || (lastAgo !== null && lastAgo <= 3),
            // prima i volumi in arrivo (dal più vicino), poi quelli già usciti (dal più recente)
            sort: l.next ? nextIn : l.last ? 1e6 + lastAgo : 1e9,
            owned: { have: owned, max: l.next ? Math.floor(l.next.vol) : lastVol, last: lastVol } };
          if (missing > 0) { // volumi già usciti che non hai: vanno in cima
            const from = owned + 1;
            item.when = (missing === 1 ? `Ti manca il ${lastVol}` : missing === 2 ? `Ti mancano il ${from} e il ${lastVol}` : `Ti mancano ${missing} volumi, dal ${from} al ${lastVol}`)
              + (l.next ? `. Poi il ${l.next.vol} ${daysTo(l.next.date) <= 1 ? 'a breve' : 'il ' + fmtDay(l.next.date)}` : '');
            item.badge = `−${missing}`; item.fresh = true; item.sort = -1e6 - missing;
            item.url = l.urls?.[from] || item.url;
          }
          out.push(item);
        } catch (e) {
          if (e.message === 'server locale spento') throw e;
          out.push({ id: s.id, title: s.title, cover: s.cover, url: '', badge: '', when: "Dati dell'editore non disponibili ora", fresh: false, sort: 1e9 });
        }
      }));
      return out.sort((a, b) => a.sort - b.sort);
    },
  },
};

function relRender(kind, items, errMsg) {
  const cfgK = REL[kind], ul = $(cfgK.list);
  if (errMsg) { fill(ul, `<li class="muted">${esc(errMsg)}</li>`); return; }
  if (!items.length) { fill(ul, `<li class="muted">${cfgK.empty}</li>`); return; }
  fill(ul, items.map(i => `<li><${i.url ? 'a' : 'div'} class="rel-item${i.fresh ? ' fresh' : ''}"${i.url ? ` href="${esc(i.url)}" target="_blank"` : ''}>
      <img class="cover" alt="" src="${esc(i.cover || '')}" loading="lazy">
      <span class="rel-info"><span class="rel-title">${esc(i.title)}</span><span class="rel-when">${esc(i.when)}</span>${i.owned ? `
        <span class="rel-own" data-id="${esc(i.id)}" data-max="${i.owned.max}" data-last="${i.owned.last}">${i.owned.have === null
          ? `<button type="button" data-own="set">Segna fin dove sei arrivato</button>`
          : `Ho fino al vol. <button type="button" data-own="-1" aria-label="Un volume in meno">−</button><b>${i.owned.have}</b><button type="button" data-own="1" aria-label="Un volume in più">+</button>`}</span>` : ''}</span>
      <span class="rel-badge">${esc(i.badge)}</span>
      <button class="rel-del" data-id="${esc(i.id)}" title="Smetti di seguire" aria-label="Smetti di seguire ${esc(i.title)}">✕</button></${i.url ? 'a' : 'div'}></li>`).join(''));
  ul.querySelectorAll('img.cover').forEach(img => img.onerror = () => { img.removeAttribute('src'); });
}
// Una tantum: i manga aggiunti prima (MangaDex/MangaWorld) si ritrovano su J-POP per titolo; quelli che J-POP non pubblica vengono tolti
async function migrateToJpop() {
  if (store.get('mig.jpop', false)) return;
  const next = [];
  for (const s of store.get('rel.manga', [])) {
    const f = (await jp('/search?q=' + encodeURIComponent(String(s.title).replace(/scan ita/i, ''))))[0];
    if (f && !next.some(n => n.id === f.id)) next.push({ id: f.id, title: f.title, cover: f.cover });
  }
  store.set('rel.manga', next); store.set('mig.jpop', true);
}
let relOwnT;
async function relLoad(kind) {
  if (kind === 'manga') { try { await migrateToJpop(); } catch {} }
  const saved = store.get('rel.' + kind, []);
  // Subito l'ultima lista vista (stesse serie), poi la si aggiorna quando arrivano i dati nuovi
  const last = store.get('relLast.' + kind, null);
  if (last && last.ids === saved.map(s => s.id).join('|') && !$(REL[kind].list).querySelector('.rel-item')) relRender(kind, last.items);
  try {
    const items = await REL[kind].load(saved);
    store.set('relLast.' + kind, { ids: saved.map(s => s.id).join('|'), items });
    relRender(kind, items);
    relLoad.tries = 0;
  }
  catch {
    if (kind === 'anime') return relRender(kind, null, 'AniList non risponde. Riprova più tardi.');
    // Il server locale può essere ancora in avvio (subito dopo l'accensione): si riprova da soli ogni 15 secondi
    const retry = (relLoad.tries = (relLoad.tries || 0) + 1) <= 40;
    if (retry) setTimeout(() => relLoad('manga'), 15000);
    // se c'è già una lista (anche dell'ultima volta) la si lascia, invece di sostituirla con l'errore
    if (!$(REL.manga.list).querySelector('.rel-item'))
      relRender(kind, null, retry ? 'Il server sul PC si sta avviando: carico i manga tra pochi secondi.' : 'Manga non disponibili: il server sul PC sembra spento.');
  }
}
document.querySelectorAll('.rel-col').forEach(col => {
  const kind = col.dataset.kind, box = col.querySelector('.rel-search'), input = box.querySelector('input'),
        results = box.querySelector('.rel-results'), addBtn = col.querySelector('.rel-add');
  let t, req = 0;
  const toggle = open => { box.hidden = !open; addBtn.setAttribute('aria-expanded', String(open));
    if (open) input.focus(); else { clearTimeout(t); req++; input.value = ''; results.innerHTML = ''; box.classList.remove('loading'); } };
  addBtn.onclick = () => toggle(box.hidden);
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') toggle(false);
    if (e.key === 'ArrowDown') { e.preventDefault(); results.querySelector('button')?.focus(); }
  });
  // Frecce su/giù fra i risultati, Esc chiude, come una select
  results.addEventListener('keydown', e => {
    const btns = [...results.querySelectorAll('button')], i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[Math.min(i + 1, btns.length - 1)]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); i <= 0 ? input.focus() : btns[i - 1].focus(); }
    if (e.key === 'Escape') toggle(false);
  });
  // Clic fuori dalla ricerca (e dal +) la chiude
  document.addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && !addBtn.contains(e.target)) toggle(false); });
  input.addEventListener('input', () => {
    clearTimeout(t); const q = input.value.trim();
    if (q.length < 2) { req++; results.innerHTML = ''; box.classList.remove('loading'); return; } // req++ annulla le ricerche ancora in corso
    t = setTimeout(async () => {
      const id = ++req; results.innerHTML = skelRows(3); box.classList.add('loading');
      try {
        // Più fonti: ogni gruppo di risultati compare appena arriva, nell'ordine delle fonti
        const parts = REL[kind].parts ? REL[kind].parts(q) : [REL[kind].search(q)];
        const got = parts.map(() => null);
        const draw = () => {
          if (id !== req) return;
          const found = got.flatMap(g => g || []), pending = got.some(g => g === null);
          const focused = document.activeElement && results.contains(document.activeElement) ? +document.activeElement.dataset.i : -1;
          results.innerHTML = found.map((f, i) => `<li><button data-i="${i}"><img class="cover" alt="" src="${esc(f.cover || '')}">
            <span class="rel-info"><span class="rel-title">${esc(f.title)}</span><span class="rel-when">${esc(f.sub)}</span></span></button></li>`).join('')
            + (pending ? (found.length ? '<li class="muted pending">Cerco anche negli altri editori…</li>' : skelRows(3))
              : found.length ? '' : '<li class="muted">Nessun risultato. Prova con il titolo originale o in inglese.</li>');
          results.querySelectorAll('img.cover').forEach(img => img.onerror = () => { img.removeAttribute('src'); });
          results.querySelectorAll('button').forEach(b => b.onclick = () => {
            const f = found[+b.dataset.i], saved = store.get('rel.' + kind, []);
            if (!saved.some(s => s.id === f.id)) saved.push({ id: f.id, title: f.title, cover: f.cover });
            store.set('rel.' + kind, saved); toggle(false);
            // segnaposto in fondo alla lista mentre arrivano i dati della nuova serie, poi la serie entra in scena
            const list = $(REL[kind].list);
            list.querySelector(':scope > .muted')?.remove();
            list.insertAdjacentHTML('beforeend', skelRows(1));
            relLoad(kind).then(() => list.querySelector(`.rel-del[data-id="${CSS.escape(String(f.id))}"]`)?.closest('li')?.classList.add('added'));
          });
          if (focused >= 0) results.querySelector(`button[data-i="${focused}"]`)?.focus(); // non perdere la selezione da tastiera
        };
        await Promise.all(parts.map((p, i) => p.then(r => { got[i] = r; draw(); })));
      } catch (err) {
        if (id !== req) return;
        console.warn('Ricerca ' + kind, err);
        results.innerHTML = `<li class="muted">Ricerca non riuscita (${esc(err.message || err)}). Riprova tra poco.</li>`;
      } finally {
        if (id === req) box.classList.remove('loading');
      }
    }, 300);
  });
  $(REL[kind].list).addEventListener('click', e => {
    const own = e.target.closest('[data-own]');
    if (own) { // volumi che hai: "Segna" parte dall'ultimo uscito, poi − / +
      e.preventDefault();
      const box = own.parentElement, saved = store.get('rel.' + kind, []), s = saved.find(x => String(x.id) === box.dataset.id);
      if (!s) return;
      s.owned = own.dataset.own === 'set' ? +box.dataset.last : Math.max(0, Math.min(+box.dataset.max, (s.owned ?? +box.dataset.last) + +own.dataset.own));
      store.set('rel.' + kind, saved);
      // subito il numero nuovo (che "salta", così si vede che ha preso il clic), poi si ricalcola il resto con i dati dell'editore
      box.innerHTML = `Ho fino al vol. <button type="button" data-own="-1" aria-label="Un volume in meno">−</button><b class="bump">${s.owned}</b><button type="button" data-own="1" aria-label="Un volume in più">+</button>`;
      clearTimeout(relOwnT); relOwnT = setTimeout(() => relLoad(kind), 600); // clic rapidi su + o −: un solo ricaricamento
      return;
    }
    const del = e.target.closest('.rel-del'); if (!del) return;
    e.preventDefault();
    leave(del.closest('li'), () => {
      store.set('rel.' + kind, store.get('rel.' + kind, []).filter(s => String(s.id) !== del.dataset.id));
      relLoad(kind);
    });
  });
  relLoad(kind);
});
setInterval(() => { relLoad('anime'); relLoad('manga'); }, 30 * 60 * 1000);
```

## Estensione: HTML della sezione in `index.html`

```html
  <section class="panel releases">
    <div class="rel-cols">
      <div class="rel-col" data-kind="anime">
        <div class="panel-head"><h2>Anime in uscita</h2>
          <button class="icon-action rel-add" title="Aggiungi un anime" aria-label="Aggiungi un anime" aria-expanded="false">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          </button></div>
        <div class="rel-search" hidden><input class="txt" placeholder="Cerca un anime, es. One Piece" aria-label="Cerca un anime"><ul class="rel-results"></ul></div>
        <ul class="rel-list" id="animeList" aria-busy="true"><li class="sr-only">Sto caricando gli anime.</li>
          <li class="sk-row"><span class="sk sk-cover"></span><span class="sk-lines"><span class="sk sk-line" style="width:62%"></span><span class="sk sk-line" style="width:85%"></span></span></li>
          <li class="sk-row"><span class="sk sk-cover"></span><span class="sk-lines"><span class="sk sk-line" style="width:48%"></span><span class="sk sk-line" style="width:78%"></span></span></li>
          <li class="sk-row"><span class="sk sk-cover"></span><span class="sk-lines"><span class="sk sk-line" style="width:70%"></span><span class="sk sk-line" style="width:66%"></span></span></li></ul>
      </div>
      <div class="rel-col" data-kind="manga">
        <div class="panel-head"><h2>Manga in uscita</h2>
          <button class="icon-action rel-add" title="Aggiungi un manga" aria-label="Aggiungi un manga" aria-expanded="false">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          </button></div>
        <div class="rel-search" hidden><input class="txt" placeholder="Cerca un manga (J-POP, Star Comics, Dynit)" aria-label="Cerca un manga"><ul class="rel-results"></ul></div>
        <ul class="rel-list" id="mangaList" aria-busy="true"><li class="sr-only">Sto caricando i manga.</li>
          <li class="sk-row"><span class="sk sk-cover"></span><span class="sk-lines"><span class="sk sk-line" style="width:55%"></span><span class="sk sk-line" style="width:88%"></span></span></li>
          <li class="sk-row"><span class="sk sk-cover"></span><span class="sk-lines"><span class="sk sk-line" style="width:66%"></span><span class="sk sk-line" style="width:72%"></span></span></li>
          <li class="sk-row"><span class="sk sk-cover"></span><span class="sk-lines"><span class="sk sk-line" style="width:44%"></span><span class="sk sk-line" style="width:80%"></span></span></li></ul>
      </div>
    </div>
  </section>
```

## Estensione: CSS della sezione

```css
  .rel-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; }
  @media (max-width: 860px) { .rel-cols { grid-template-columns: 1fr; } }
  .rel-search { position: relative; margin-bottom: 10px; }
  .rel-search .txt { width: 100%; }
  /* Risultati come menu a tendina sopra il contenuto: scorre da solo, il riquadro non cambia altezza */
  .rel-results { list-style: none; margin: 0; padding: 6px; position: absolute; z-index: 20; top: calc(100% + 6px); left: 0; right: 0;
    max-height: 320px; overflow: auto; overscroll-behavior: contain;
    background: var(--surface); border: 1px solid var(--line); border-radius: 16px; box-shadow: 0 14px 34px #00000029; }
  .rel-results:empty { display: none; }
  .rel-results li button { width: 100%; display: flex; align-items: center; gap: 10px; text-align: left; padding: 7px 8px; border: 0; border-radius: 12px; background: none; }
  .rel-results li button:hover, .rel-results li button:focus-visible { background: var(--accent-soft); }
  .rel-results .muted { padding: 6px 8px; }
  .rel-list { list-style: none; margin: 0; padding: 0; max-height: 330px; overflow: auto; }
  .rel-item { position: relative; display: flex; align-items: center; gap: 12px; padding: 8px 10px; margin: 0 -10px; border-radius: 14px; text-decoration: none; }
  .rel-item:hover { background: var(--paper); }
  .cover { width: 38px; height: 54px; flex: none; border-radius: 8px; object-fit: cover; background: var(--sunk); }
  .rel-results .cover { width: 28px; height: 40px; border-radius: 6px; }
  .rel-info { flex: 1; min-width: 0; }
  .rel-title { display: block; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rel-when { font-size: 13px; color: var(--muted); }
  .rel-item.fresh .rel-when { color: var(--accent); font-weight: 600; }
  .rel-badge { flex: none; font-family: var(--display); font-weight: 700; font-size: 20px; font-variation-settings: "wdth" 80; color: var(--muted); font-variant-numeric: tabular-nums; }
  .rel-item.fresh .rel-badge { color: var(--accent); }
  .rel-own { display: flex; align-items: center; gap: 6px; margin-top: 4px; font-size: 12px; color: var(--muted); }
  .rel-own b { min-width: 2ch; text-align: center; color: var(--ink); font-variant-numeric: tabular-nums; }
  .rel-own button { border: 1px solid color-mix(in srgb, var(--ink) 14%, transparent); background: var(--paper); color: var(--ink);
    border-radius: 999px; height: 22px; min-width: 22px; padding: 0 8px; font: inherit; line-height: 1; cursor: pointer; }
  .rel-own button:hover { border-color: var(--accent); color: var(--accent); }
  .rel-del { opacity: 0; border: 0; background: none; color: var(--muted); width: 26px; height: 26px; border-radius: 50%; flex: none; }
  .rel-item:hover .rel-del, .rel-del:focus-visible { opacity: 1; }
  .rel-del:hover { color: var(--ink); background: color-mix(in srgb, var(--ink) 8%, transparent); }
```

## Estensione: CSS di scheletri e animazioni
Usa le variabili `--accent`, `--accent-soft`, `--ink`, `--muted`, `--paper`, `--sunk`, `--line`, `--ease`, `--display`: mappale su quelle del progetto di destinazione.

```css
  .sk { position: relative; overflow: hidden; display: block; background: var(--sunk); border-radius: 8px; }
  .sk::after { content: ""; position: absolute; inset: 0; translate: -100% 0;
    background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--accent) 16%, transparent) 50%, transparent);
    animation: sweep 1.5s var(--ease) infinite; }
  @keyframes sweep { to { translate: 100% 0; } }
  .sk-line { height: 10px; border-radius: 99px; }
  .sk-line + .sk-line { margin-top: 8px; }
  .sk-row { display: flex; align-items: center; gap: 12px; padding: 8px 0; }
  .sk-row .sk-lines { flex: 1; }
  .sk-cover { width: 38px; height: 54px; flex: none; }
  .rel-results .sk-row { padding: 7px 8px; }
  .rel-results .sk-cover { width: 28px; height: 40px; border-radius: 6px; }
  .sk-card { padding: 9px 0; }
  .sk-temp { width: 110px; height: 60px; border-radius: 14px; }
  .sk-days { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 16px; }
  .sk-days .sk { height: 66px; border-radius: 14px; }
  .sk-word { width: 150px; height: 26px; margin: 10px 0 14px; }
  .horo-band .sk { background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

  /* Ricerca in corso: una linea che scorre sotto il campo */
  .rel-search.loading::after { content: ""; position: absolute; left: 10px; right: 10px; bottom: 0; height: 2px; border-radius: 2px;
    background: linear-gradient(90deg, transparent, var(--accent), transparent) 0 0 / 40% 100% no-repeat;
    animation: scan 1.1s var(--ease) infinite; }
  @keyframes scan { from { background-position: -40% 0; } to { background-position: 140% 0; } }
  .pending { display: flex; align-items: center; gap: 8px; }
  .pending::before { content: ""; width: 12px; height: 12px; border-radius: 50%; flex: none;
    border: 2px solid color-mix(in srgb, var(--accent) 25%, transparent); border-top-color: var(--accent); animation: spin .8s linear infinite; }

  /* ---- Arrivo dei dati: dal segnaposto al contenuto, uno dopo l'altro ---- */
  .enter > * { animation: arrive .45s var(--ease) both; animation-delay: calc(var(--i, 0) * 45ms); }
  @keyframes arrive { from { opacity: 0; transform: translateY(6px); filter: blur(3px); } }
  .refreshing { opacity: .55; transition: opacity .2s; }
  .rel-list { transition: opacity .25s; }

  /* ---- Risposte alle azioni ---- */
  .rel-results, .suggest:not([hidden]) { animation: drop .2s var(--ease); transform-origin: top center; }
  .rel-search:not([hidden]) { animation: drop .2s var(--ease); }
  @keyframes drop { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
  .rel-add svg { transition: rotate .25s var(--ease); }
  .rel-add[aria-expanded="true"] svg { rotate: 45deg; }
  dialog[open] { animation: pop .25s var(--ease); }
  dialog[open]::backdrop { animation: fade .25s ease; }
  @keyframes pop { from { opacity: 0; transform: translateY(10px) scale(.97); } }
  @keyframes fade { from { opacity: 0; } }
  .leaving { animation: leave .22s ease forwards; pointer-events: none; }
  @keyframes leave { to { opacity: 0; transform: translateX(14px); } }
  .added { animation: arrive .35s var(--ease) both; }
  .check { transition: background .15s, border-color .15s; }
  .check.ticked:checked { animation: tick .28s var(--ease); }
  @keyframes tick { 50% { transform: scale(1.18); } }
  /* La riga barrata si disegna da sinistra a destra */
  ul.todo li span { background: linear-gradient(currentColor, currentColor) 0 55% / 0 1px no-repeat; transition: background-size .3s var(--ease), color .3s; }
  ul.todo li.done span { text-decoration: none; background-size: 100% 1px; }
  .rel-own b { display: inline-block; }
  .rel-own b.bump { animation: tick .25s var(--ease); }

  @media (prefers-reduced-motion: reduce) {
    .sk::after, .rel-search.loading::after { animation: none; }
    .enter > *, .rel-results, .suggest:not([hidden]), .rel-search:not([hidden]), dialog[open], dialog[open]::backdrop,
    .added, .check.ticked:checked, .rel-own b.bump { animation: none; }
    .leaving { animation-duration: .01s; }
    ul.todo li span, .rel-add svg { transition: none; }
  }
```
