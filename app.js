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
const SIGNS = ['ariete','toro','gemelli','cancro','leone','vergine','bilancia','scorpione','sagittario','capricorno','acquario','pesci'];
const DEFAULT_LINKS = [
  { name: 'GitHub', url: 'https://github.com', group: 'Lavoro' },
  { name: 'Claude', url: 'https://claude.ai', group: 'Lavoro' },
  { name: 'Gmail', url: 'https://mail.google.com', group: 'Personale' },
  { name: 'YouTube', url: 'https://youtube.com', group: 'Personale' },
];
let cfg = Object.assign({ name: '', start: '09:00', end: '18:00', lunchAt: '13:00', lunch: 60, sign: 'cancro', city: '', accent: '' }, store.get('cfg', {}));

/* ---- Orologio e giornata ---- */
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fmtDur = min => { const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m} min`; };
function layoutTimeline() {
  const s = toMin(cfg.start), e = toMin(cfg.end), l = toMin(cfg.lunchAt);
  const pos = m => Math.min(100, Math.max(0, (m - s) / (e - s) * 100));
  const lb = $('lunchBlock');
  lb.style.left = pos(l) + '%'; lb.style.width = (pos(l + cfg.lunch) - pos(l)) + '%';
  lb.style.display = cfg.lunch ? '' : 'none';
  $('tLunch').style.left = pos(l + cfg.lunch / 2) + '%'; $('tLunch').style.display = cfg.lunch ? '' : 'none';
  $('tStart').textContent = cfg.start; $('tEnd').textContent = cfg.end;
}
function tick() {
  const now = new Date(), h = now.getHours();
  const hh = String(h).padStart(2, '0'), mm = String(now.getMinutes()).padStart(2, '0');
  $('clock').textContent = `${hh}:${mm}`;
  $('date').textContent = now.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  const saluto = h < 5 ? 'Buonanotte' : h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera';
  $('hello').textContent = (cfg.name ? `${saluto}, ${cfg.name}.` : `${saluto}.`) + ' Oggi è';

  const day = now.getDay(), weekday = day >= 1 && day <= 5;
  const cur = h * 60 + now.getMinutes() + now.getSeconds() / 60;
  const s = toMin(cfg.start), e = toMin(cfg.end);
  let pct = 0;
  if (!weekday) { $('workLeft').textContent = 'Oggi niente lavoro'; pct = 100; }
  else if (cur < s) { $('workLeft').textContent = `Si inizia tra ${fmtDur(s - cur)}`; }
  else if (cur >= e) { $('workLeft').textContent = 'Giornata finita, stacca'; pct = 100; }
  else { pct = (cur - s) / (e - s) * 100; $('workLeft').textContent = `Mancano ${fmtDur(e - cur)}`; }
  $('workBar').style.width = pct + '%';

  // Cielo: il bagliore fa un arco da sinistra a destra durante l'orario di lavoro
  const working = weekday && cur >= s && cur < e;
  const p = working ? pct / 100 : (weekday && cur < s ? 0 : 1);
  const bs = document.body.style;
  bs.setProperty('--sun-x', (8 + p * 84) + '%');
  bs.setProperty('--sun-y', (18 - Math.sin(Math.PI * p) * 30) + '%');
  bs.setProperty('--sun-a', working ? '24%' : '9%');

  const fri = new Date(now); fri.setDate(now.getDate() + ((5 - day + 7) % 7)); fri.setHours(...cfg.end.split(':').map(Number), 0, 0);
  if (!weekday || (day === 5 && cur >= e)) $('weekend').textContent = 'Buon weekend';
  else { const ms = fri - now, d = Math.floor(ms / 864e5), rest = (ms % 864e5) / 6e4;
    $('weekend').textContent = day === 5 ? 'Il weekend è oggi pomeriggio' : `Al weekend: ${d ? d + (d === 1 ? ' giorno e ' : ' giorni e ') : ''}${fmtDur(rest)}`; }
}
layoutTimeline(); tick(); setInterval(tick, 1000);

/* ---- Link ---- */
let links = store.get('links', DEFAULT_LINKS);
// Aggiunge AnimeWorld in primo piano una sola volta (anche a chi ha già i link salvati)
if (!store.get('mig.animeworld', false)) {
  if (!links.some(l => /animeworld/i.test(l.url))) links.unshift({ name: 'AnimeWorld', url: 'https://www.animeworld.ac', group: 'Personale', pinned: true });
  store.set('links', links); store.set('mig.animeworld', true);
}
const fav = u => { try { return `https://www.google.com/s2/favicons?sz=64&domain=${new URL(u).hostname}`; } catch { return ''; } };
function pill(l) {
  const a = document.createElement('a'); a.className = 'pill' + (l.pinned ? ' star' : ''); a.href = l.url;
  a.innerHTML = `<img alt="" src="${esc(fav(l.url))}"><span>${esc(l.name)}</span>
    <button class="pin" title="${l.pinned ? 'Togli dal primo piano' : 'Metti in primo piano'}">${l.pinned ? '★' : '☆'}</button>
    <button class="x" aria-label="Rimuovi ${esc(l.name)}">✕</button>`;
  a.querySelector('.x').onclick = ev => { ev.preventDefault(); links.splice(l.i, 1); store.set('links', links); renderLinks(); };
  a.querySelector('.pin').onclick = ev => { ev.preventDefault(); links[l.i].pinned = !links[l.i].pinned; store.set('links', links); renderLinks(); };
  return a;
}
function renderLinks() {
  const box = $('links'); box.innerHTML = '';
  const all = links.map((l, i) => ({ ...l, i }));
  const pinned = all.filter(l => l.pinned);
  pinned.forEach(l => box.append(pill(l)));
  if (pinned.length) { const s = document.createElement('span'); s.className = 'sep'; box.append(s); }
  for (const g of ['Lavoro', 'Personale']) {
    const items = all.filter(l => !l.pinned && l.group === g);
    if (!items.length) continue;
    const label = document.createElement('span'); label.className = 'group'; label.textContent = g; box.append(label);
    items.forEach(l => box.append(pill(l)));
  }
  const edit = document.createElement('button'); edit.className = 'ghost';
  edit.textContent = $('linksCard').classList.contains('editing') ? 'Fine modifiche' : 'Modifica link';
  edit.onclick = () => { $('linksCard').classList.toggle('editing'); renderLinks(); };
  box.append(edit);
}
$('lAdd').onclick = () => {
  let url = $('lUrl').value.trim(); const name = $('lName').value.trim();
  if (!url) return; if (!/^https?:\/\//.test(url)) url = 'https://' + url;
  try { new URL(url); } catch { $('lUrl').focus(); return; }
  links.push({ name: name || new URL(url).hostname.replace('www.', ''), url, group: $('lGroup').value });
  store.set('links', links); $('lUrl').value = $('lName').value = ''; renderLinks();
};
renderLinks();

/* ---- Ricerca Brave con suggerimenti ---- */
(() => {
  const q = $('q'), list = $('suggest');
  let items = [], sel = -1, typed = '', timer, reqId = 0;
  const close = () => { list.hidden = true; q.setAttribute('aria-expanded', 'false'); sel = -1; };
  const go = text => { location.href = 'https://search.brave.com/search?q=' + encodeURIComponent(text); };
  function render() {
    if (!items.length) return close();
    list.innerHTML = items.map((s, i) => {
      const low = s.toLowerCase(), t = typed.toLowerCase();
      const html = low.startsWith(t) && t ? esc(s.slice(0, t.length)) + '<b>' + esc(s.slice(t.length)) + '</b>' : esc(s);
      return `<li role="option" id="sg${i}" aria-selected="${i === sel}">${html}</li>`;
    }).join('');
    list.hidden = false; q.setAttribute('aria-expanded', 'true');
    q.setAttribute('aria-activedescendant', sel >= 0 ? 'sg' + sel : '');
  }
  q.addEventListener('input', () => {
    typed = q.value; sel = -1; clearTimeout(timer);
    if (!typed.trim()) { items = []; return close(); }
    timer = setTimeout(async () => {
      const id = ++reqId;
      try {
        const d = await fetch('https://search.brave.com/api/suggest?q=' + encodeURIComponent(typed)).then(r => r.json());
        if (id !== reqId) return;
        items = (d[1] || []).slice(0, 8); render();
      } catch { items = []; close(); }
    }, 120);
  });
  q.addEventListener('keydown', e => {
    if (list.hidden || !items.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // -1 = testo digitato, 0..n-1 = suggerimenti; le frecce girano in tondo
      const n = items.length + 1;
      sel = ((sel + 1 + (e.key === 'ArrowDown' ? 1 : -1)) % n + n) % n - 1;
      q.value = sel >= 0 ? items[sel] : typed; render();
    } else if (e.key === 'Escape') { q.value = typed; close(); }
  });
  list.addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); go(items[+li.id.slice(2)]); } });
  q.addEventListener('blur', () => setTimeout(close, 100));
  $('searchForm').addEventListener('submit', e => { e.preventDefault(); if (q.value.trim()) go(q.value.trim()); });
})();

/* ---- To-do ---- */
let todos = store.get('todos', []);
function saveTodos(added) { store.set('todos', todos); renderTodos(added); }
function updateClearDone() {
  const nDone = todos.filter(t => t.done).length;
  $('clearDone').hidden = !nDone;
  $('clearDoneTxt').textContent = nDone === 1 ? 'Togli 1 completato' : `Togli ${nDone} completati`;
}
function renderTodos(added) {
  const ul = $('todo'); ul.innerHTML = '';
  updateClearDone();
  if (!todos.length) { ul.innerHTML = '<li class="empty added" style="border:0">Niente in lista. Scrivi sopra la prima attività.</li>'; return; }
  todos.forEach((t, i) => {
    const li = document.createElement('li'); li.className = (t.done ? 'done' : '') + (added === t ? ' added' : '');
    li.innerHTML = `<input type="checkbox" class="check" ${t.done ? 'checked' : ''} aria-label="Completata"><span>${esc(t.text)}</span><button class="del" aria-label="Elimina">✕</button>`;
    // la spunta non ridisegna la lista: così la riga barrata si disegna sul testo
    li.querySelector('input').onchange = e => { t.done = e.target.checked; e.target.classList.add('ticked'); li.classList.toggle('done', t.done); store.set('todos', todos); updateClearDone(); };
    li.querySelector('.del').onclick = () => leave(li, () => { todos.splice(todos.indexOf(t), 1); saveTodos(); });
    ul.append(li);
  });
}
$('todoForm').onsubmit = e => { e.preventDefault(); const v = $('todoIn').value.trim(); if (!v) return;
  const t = { text: v, done: false }; todos.unshift(t); $('todoIn').value = ''; saveTodos(t); };
$('clearDone').onclick = () => {
  const gone = [...$('todo').querySelectorAll('li.done')];
  gone.forEach(li => li.classList.add('leaving'));
  setTimeout(() => { todos = todos.filter(t => !t.done); saveTodos(); }, gone.length && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 220 : 0);
};
renderTodos();

/* ---- Meteo (Open-Meteo, senza chiave) ---- */
const WMO = c => c === 0 ? ['☀️', 'Sereno'] : c <= 2 ? ['🌤️', 'Poco nuvoloso'] : c === 3 ? ['☁️', 'Nuvoloso'] : c <= 48 ? ['🌫️', 'Nebbia']
  : c <= 57 ? ['🌦️', 'Pioviggine'] : c <= 67 ? ['🌧️', 'Pioggia'] : c <= 77 ? ['❄️', 'Neve'] : c <= 82 ? ['🌧️', 'Rovesci'] : ['⛈️', 'Temporale'];
async function coords() {
  if (cfg.city) {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=it&name=${encodeURIComponent(cfg.city)}`).then(r => r.json());
    if (!r.results?.length) throw new Error('city');
    return { lat: r.results[0].latitude, lon: r.results[0].longitude, place: r.results[0].name };
  }
  const cached = store.get('geo', null);
  if (cached) return cached;
  const p = await new Promise((ok, ko) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(ok, ko, { timeout: 8000 }) : ko());
  const g = { lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2), place: '' };
  store.set('geo', g); return g;
}
async function loadWeather() {
  try {
    const g = await coords();
    const w = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${g.lat}&longitude=${g.lon}&current=temperature_2m,apparent_temperature,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4`).then(r => r.json());
    const [ico, txt] = WMO(w.current.weather_code);
    $('wPlace').textContent = g.place || '';
    const days = w.daily.time.slice(1).map((d, i) => `<div><b>${new Date(d).toLocaleDateString('it-IT', { weekday: 'short' })}</b><br>${WMO(w.daily.weather_code[i + 1])[0]}<br>${Math.round(w.daily.temperature_2m_max[i + 1])}° <span class="muted">${Math.round(w.daily.temperature_2m_min[i + 1])}°</span></div>`).join('');
    fill($('weather'), `<div class="w-now"><span class="temp">${Math.round(w.current.temperature_2m)}°</span><span class="ico">${ico}</span></div>
      <div style="margin-top:6px">${txt}, percepita ${Math.round(w.current.apparent_temperature)}°</div>
      <div class="muted">Oggi tra ${Math.round(w.daily.temperature_2m_min[0])}° e ${Math.round(w.daily.temperature_2m_max[0])}°</div>
      <div class="days">${days}</div>`, '');
  } catch (e) {
    fill($('weather'), e.message === 'city'
      ? 'Non trovo questa città. Correggila nelle impostazioni.'
      : 'Posizione non disponibile. Scrivi la tua città nelle impostazioni.', 'muted');
  }
}
loadWeather();

/* ---- Oroscopo di oggi, dal server locale (localhost:3000) ---- */
const HORO_APP = 'https://zodiac-online-20.vercel.app';
const cap = s => s[0].toUpperCase() + s.slice(1);
async function loadHoro() {
  try {
    const r = await fetch('http://localhost:3000/api/oroscopo?segno=' + cfg.sign);
    if (!r.ok) throw 0;
    const s = await r.json();
    const dots = n => `<span class="dots" role="img" aria-label="${n} su 5">` + Array.from({ length: 5 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('') + '</span>';
    const vote = s.vote && String(s.vote).replace('.5', '½'); // 8.5 -> 8½
    const ratings = Object.entries(s.ratings).filter(([, n]) => n !== null).map(([k, n]) => `<span>${cap(k)}</span>${dots(n)}`).join('');
    const aff = Object.entries(s.affinity || {}).filter(([, v]) => v).map(([k, v]) => `${esc(k)} <b>${esc(cap(v))}</b>`).join(', ');
    fill($('horo'), `<div>
        <div class="sign">${esc(s.sign)}, ${esc(s.day.toLowerCase())}</div>
        ${s.word ? `<div class="word">${esc(s.word)}</div>` : ''}
        ${vote ? `<div class="vote">Voto <b>${esc(vote)}</b>${s.rank ? `, ${esc(s.rank)}° segno di oggi` : ''}</div>` : ''}
        <div class="ratings">${ratings}</div>
      </div>
      <div><div class="horo-text">${esc(s.text)}</div>
        ${s.advice ? `<p class="horo-extra"><b>Il consiglio:</b> ${esc(s.advice)}</p>` : ''}
        ${aff ? `<p class="horo-extra">Affinità: ${aff}</p>` : ''}
        <a class="link-btn" style="display:inline-block;margin-top:8px" href="${HORO_APP}/" target="_blank">Apri l'app dell'oroscopo</a></div>`, 'horo-grid');
    loadHoro.tries = 0;
  } catch {
    // Subito dopo l'accensione il server locale può non essere ancora partito: si riprova da soli
    const retry = (loadHoro.tries = (loadHoro.tries || 0) + 1) <= 40;
    if (retry) setTimeout(loadHoro, 15000);
    fill($('horo'), `<span>${retry ? "L'oroscopo non risponde ancora: il server sul PC si sta avviando, riprovo da solo tra pochi secondi."
      : "L'oroscopo non è raggiungibile. Il server sul PC sembra spento."} <a href="${HORO_APP}/" target="_blank">Apri l'app</a>.</span>`, 'muted');
    return;
  }
}
loadHoro();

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

/* ---- Impostazioni ---- */
$('sSign').innerHTML = SIGNS.map(s => `<option value="${s}">${s[0].toUpperCase() + s.slice(1)}</option>`).join('');
/* Colore principale: '' = arancio predefinito (con le sue varianti chiaro/scuro definite nel CSS) */
const ACCENTS = [['#d9622b', 'Arancio'], ['#2f6fdb', 'Blu'], ['#1f9d74', 'Verde'], ['#7a4fd6', 'Viola'], ['#d6457a', 'Rosa'], ['#c8372d', 'Rosso']];
const DEFAULT_ACCENT = ACCENTS[0][0];
let draftAccent = '';
// Favicon: sole che sorge sull'orizzonte, nel colore principale
function setFavicon(color) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='16' fill='${color}'/>`
    + `<path d='M16 40a16 16 0 0 1 32 0z' fill='#fff'/><rect x='10' y='44' width='44' height='5' rx='2.5' fill='#fff'/></svg>`;
  $('favicon').href = 'data:image/svg+xml,' + encodeURIComponent(svg);
}
function applyAccent(color) {
  const r = document.documentElement.style;
  setFavicon(color || DEFAULT_ACCENT);
  if (!color) { ['--accent', '--accent-soft', '--on-accent'].forEach(p => r.removeProperty(p)); return; }
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const [R, G, B] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(c => c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  const lum = .2126 * R + .7152 * G + .0722 * B;
  r.setProperty('--accent', dark ? `color-mix(in srgb, ${color} 80%, white)` : color); // in scuro un filo più chiaro, come l'arancio
  r.setProperty('--accent-soft', `color-mix(in srgb, ${color} ${dark ? 18 : 20}%, var(--paper))`);
  r.setProperty('--on-accent', lum > .35 || dark ? '#16110e' : '#fff');
}
function markSwatch(color) {
  $('sAccent').value = color || DEFAULT_ACCENT;
  $('swatches').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === (color || DEFAULT_ACCENT))));
}
function previewAccent(color) { draftAccent = color.toLowerCase() === DEFAULT_ACCENT ? '' : color.toLowerCase(); applyAccent(draftAccent); markSwatch(draftAccent); }
$('swatches').innerHTML = ACCENTS.map(([c, n]) => `<button type="button" data-c="${c}" style="--c:${c}" title="${n}" aria-label="${n}"></button>`).join('');
$('swatches').onclick = e => { const b = e.target.closest('button'); if (b) previewAccent(b.dataset.c); };
$('sAccent').oninput = e => previewAccent(e.target.value);
$('sAccentReset').onclick = () => previewAccent(DEFAULT_ACCENT);
$('settings').addEventListener('close', () => { if ($('settings').returnValue !== 'ok') applyAccent(cfg.accent); }); // Annulla o Esc: torna al colore salvato
// Clic fuori dal pannello = Annulla. Si guarda dove è iniziato il clic, così selezionare testo
// dentro un campo e rilasciare fuori non chiude il pannello.
(() => {
  const dlg = $('settings');
  const outside = e => { const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
  let downOutside = false;
  dlg.addEventListener('pointerdown', e => { downOutside = e.target === dlg && outside(e); });
  dlg.addEventListener('click', e => { if (downOutside && e.target === dlg && outside(e)) dlg.close(''); downOutside = false; });
})();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyAccent(cfg.accent));
applyAccent(cfg.accent);

$('openSettings').onclick = () => {
  $('sName').value = cfg.name; $('sStart').value = cfg.start; $('sEnd').value = cfg.end; $('sLunchAt').value = cfg.lunchAt;
  $('sLunch').value = cfg.lunch; $('sSign').value = cfg.sign; $('sCity').value = cfg.city;
  draftAccent = cfg.accent; markSwatch(cfg.accent);
  $('settings').returnValue = '';
  $('settings').showModal();
};
$('sSave').onclick = () => {
  const cityChanged = cfg.city !== $('sCity').value.trim();
  cfg = { name: $('sName').value.trim(), start: $('sStart').value || '09:00', end: $('sEnd').value || '18:00',
          lunchAt: $('sLunchAt').value || '13:00', lunch: Math.max(0, +$('sLunch').value || 0),
          sign: $('sSign').value, city: $('sCity').value.trim(), accent: draftAccent };
  store.set('cfg', cfg); layoutTimeline(); tick(); loadHoro(); if (cityChanged) loadWeather();
};
