// Oroscopo di oggi di un segno, dalla pagina di onlyoroscopo.com (stessa logica della versione di casa).
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const HORO_FILE = path.join(DATA_DIR, 'oroscopo.json');
const SOURCE = segno => `https://onlyoroscopo.com/oroscopo-giornaliero-${segno}/`;
const CHECK_EVERY_MS = 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000; // se il sito mostra ancora il giorno prima (es. subito dopo mezzanotte)
const SIGNS = ['ariete', 'toro', 'gemelli', 'cancro', 'leone', 'vergine', 'bilancia', 'scorpione', 'sagittario', 'capricorno', 'acquario', 'pesci'];
const log = msg => console.log(`[${new Date().toLocaleString('it-IT')}] ${msg}`);

// ---------- oroscopo ----------
// Da dicembre 2026 il sito non è più WordPress. I dati stanno nello script in fondo alla pagina, come oggetto
// JavaScript: oroscopo:$R[15]={titolo:"...",dettagli:$R[21]={...},...}. Qui lo si converte in JSON, senza eseguirlo.
function readObject(html, key) {
  const start = html.search(new RegExp('\\b' + key + ':\\$R\\[\\d+\\]=\\{'));
  if (start < 0) throw new Error('dati non trovati nella pagina: il sito è cambiato?');
  const src = html.slice(html.indexOf('{', start));
  const token = /"(?:\\.|[^"\\])*"|\$R\[\d+\]=?|[A-Za-z_$][\w$]*(?=:)|void 0|![01]|[^]/g;
  let out = '', depth = 0;
  for (const [t] of src.matchAll(token)) {
    if (t[0] === '"' && t.length > 1) out += t.replace(/\\(x[0-9a-f]{2}|[^])/gi, (m, e) => (e.length === 3 ? '\\u00' + e.slice(1) : m));
    else if (t.startsWith('$R[')) out += t.endsWith('=') ? '' : 'null';
    else if (t === 'void 0') out += 'null';
    else if (t === '!0' || t === '!1') out += t === '!0';
    else if (/^[\w$]+$/.test(t) && !/^\d$/.test(t) && t.length > 1) out += JSON.stringify(t);
    else out += t;
    if (t === '{' || t === '[') depth++;
    if ((t === '}' || t === ']') && --depth === 0) break;
  }
  return JSON.parse(out);
}

function parseSign(html, segno) {
  const o = readObject(html, 'oroscopo');
  const sez = o.dettagli?.sezioni || {};
  const text = (o.paragrafi || []).join('\n\n');
  if (!o.titolo || !text) throw new Error('oroscopo incompleto: il sito è cambiato?');
  return {
    sign: segno,
    day: o.titolo, // "Venerdì 25 dicembre"
    ratings: { amore: sez.amore?.stelle ?? null, lavoro: sez.lavoro?.stelle ?? null, fortuna: sez.fortuna?.stelle ?? null },
    vote: o.classifica?.voto ?? null,     // da 1 a 10, anche mezzi voti
    rank: o.classifica?.posizione ?? null, // posizione tra i 12 segni
    text,
    advice: o.dettagli?.consiglio || null,
    word: o.parola || null,
    affinity: o.affinita || null, // { amore, amicizia, lavoro }
    link: SOURCE(segno),
    fetchedAt: new Date().toISOString(),
  };
}

// Un segno alla volta, solo quando serve. L'ultima copia resta su disco per quando il sito non risponde.
const horo = (() => {
  try { return Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(HORO_FILE, 'utf8')).signs).filter(([, s]) => s.fetchedAt)); } catch { return {}; }
})();
const inflight = {};
const isToday = s => s.day.toLowerCase() === new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }).toLowerCase();
const isFresh = s => s && Date.now() - new Date(s.fetchedAt) < (isToday(s) ? CHECK_EVERY_MS : RETRY_MS);
function refreshHoro(segno) {
  return inflight[segno] ??= (async () => {
    const r = await fetch(SOURCE(segno), { headers: { 'User-Agent': 'NuovaScheda/1.0 (uso personale)' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`onlyoroscopo ha risposto ${r.status}`);
    horo[segno] = parseSign(await r.text(), segno);
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(HORO_FILE, JSON.stringify({ signs: horo }, null, 2)); } catch {}
    log(`oroscopo aggiornato: ${segno}, ${horo[segno].day}`);
  })().finally(() => { delete inflight[segno]; });
}

// Oroscopo del segno; se il sito non risponde, l'ultima copia salvata
async function get(segno) {
  let warning;
  if (!isFresh(horo[segno])) {
    try { await refreshHoro(segno); } catch (e) { warning = e.message; log('errore aggiornamento oroscopo: ' + warning); }
  }
  if (!horo[segno]) throw new Error(warning);
  return { ...horo[segno], warning };
}

module.exports = { get, SIGNS };
