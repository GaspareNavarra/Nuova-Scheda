# Nuova scheda personale: setup su un nuovo PC

> **Per Claude Code:** l'utente ti ha chiesto di leggere questo file. Esegui la sezione
> [Procedura di setup](#procedura-di-setup) dall'inizio, un passo alla volta, verificando ogni
> risultato prima di andare avanti. I passi segnati con 👤 li deve fare l'utente nel browser:
> guidalo e aspetta che ti confermi. Parla in italiano.
> I percorsi sono relativi alla cartella che contiene questo file (`nuova-scheda\`) e alla cartella
> sorella `Oroscopo web 2.0\`. Sul PC di casa il percorso completo sarà diverso da quello di lavoro:
> ricavalo, non copiarlo da qui.

> **Versione di casa (28/11/2026), vale più del resto del file:**
> - Il server non è più in `Oroscopo web 2.0`: è dentro questa cartella, in `server\` (`server.js` per l'oroscopo, `manga.js` per J-POP, Star Comics e Dynit).
>   Stessi endpoint, porta 3000, nessuna dipendenza npm. Per avviarlo usa `server\avvia-server.vbs`, da copiare in Esecuzione automatica (`shell:startup`).
> - Non modificare altri progetti, nemmeno `Zodiac Online 2.0`, l'app dell'oroscopo: è solo un riferimento.
> - Oroscopo (25/12/2026): onlyoroscopo.com non è più WordPress, l'API `wp-json` non esiste più. `server.js` legge la pagina del segno e ne estrae i dati dallo script in fondo.
>   Endpoint: `/api/oroscopo?segno=cancro`. L'app Vercel non è più usata come riserva dei dati, ma il link della card deve portare lì (scelta dell'utente).
> - Jira e orari di lavoro sono stati tolti. La barra mostra la giornata 00-24.
> - Dynit passa da `curl.exe`, perché Cloudflare blocca fetch di Node. J-POP passa da fetch di Node, perché Cloudflare blocca curl.

---

## Cos'è

Un'estensione per **Brave** (Manifest V3, va bene qualsiasi browser Chromium) che sostituisce la nuova scheda con:

- orologio, saluto, data e barra della giornata di lavoro (orari e pausa pranzo configurabili), conto alla rovescia al weekend
- sfondo con un "sole" che si sposta durante l'orario di lavoro
- ricerca Brave con suggerimenti
- link a pillola: Lavoro / Personale, con stella per tenerli in primo piano (AnimeWorld è in primo piano di default)
- lista "Da fare"
- meteo con Open-Meteo (dalla posizione o dalla città impostata)
- oroscopo (segno di default: Cancro)
- **anime in uscita** con AniList (il click apre la ricerca su AnimeWorld) e **manga in uscita**: volumi italiani J-POP, Star Comics e Dynit, con il contatore "ho fino al vol. N"
- impostazioni (ingranaggio in alto a destra): nome, orari, segno, città, colore principale (6 colori + selettore, predefinito arancio `#d9622b`)

Il riquadro "Appunti" è stato tolto apposta: l'utente usa il Blocco note. Lo stile è conservato in `stile-appunti.html` per una futura app di note.

## File e dipendenze

| Percorso | Cosa fa |
|---|---|
| `nuova-scheda\manifest.json` | Manifest MV3, versione 1.3.2. `chrome_url_overrides.newtab = index.html`, permesso `geolocation` |
| `nuova-scheda\index.html`, `app.js` | Pagina e logica (MV3: niente script inline né `onclick=` nell'HTML) |
| `nuova-scheda\stile-appunti.html` | Solo riferimento di stile, non usato dalla pagina |
| `Oroscopo web 2.0\` | **Server locale Node** su `http://localhost:3000`: serve oroscopo e manga. Node ≥ 18, **nessuna dipendenza npm** |
| `Oroscopo web 2.0\data\` | Cache rigenerabili: `jpop-cache.json`, `editori-cache.json`, `latest.json` e un file al giorno |
| Esecuzione automatica: `nuova-scheda-server.vbs` | Avvia il server nascosto all'accesso a Windows |

Endpoint del server usati dalla scheda:
- `/api/oroscopo`
- `/api/manga/search?q=[&src=jpop|star|dynit]`
- `/api/manga/latest?id=`: id senza prefisso = J-POP, oppure `star:...` o `dynit:...`

Il server risponde con `Access-Control-Allow-Origin: *`.

Servizi esterni, nessuno richiede chiavi:
- AniList: `graphql.anilist.co`, chiamato direttamente dalla pagina
- Open-Meteo
- suggerimenti di Brave Search
- `zodiac-online-20.vercel.app`: riserva dell'oroscopo solo come link (dalla pagina Vercel non si può leggere, vedi Note)
- dal server: j-pop.it, starcomics.com, dynit.it

## Dati dell'utente

Tutto sta nel `localStorage` dell'estensione con il prefisso `ns.`:

| Chiave | Contenuto |
|---|---|
| `ns.cfg` | Impostazioni |
| `ns.links` | Link |
| `ns.todos` | Da fare |
| `ns.geo` | Posizione |
| `ns.rel.anime`, `ns.rel.manga` | Serie seguite e volumi posseduti |
| `ns.relLast.*` | Cache delle liste |
| `ns.mig.*` | Migrazioni una tantum |

**I dati non viaggiano con i file**: un'estensione installata su un nuovo PC parte vuota, con i link predefiniti.
Per portarli c'è il backup facoltativo `ns-backup.json`: vedi il passo 5 per l'import, e l'Appendice per l'export dal PC di lavoro.

---

## Procedura di setup

### 1. Controlli preliminari
1. Verifica che ci siano tutte e due le cartelle, `nuova-scheda` e `Oroscopo web 2.0`.
   Se manca il server, oroscopo e manga non funzionano: chiedi all'utente di copiarla.
2. Se le cartelle arrivano da zip, mail o cloud, togli il blocco "scaricato da Internet":
   `Get-ChildItem -Recurse <cartella> | Unblock-File`.
3. Verifica che Brave sia installato. Se l'utente usa un altro browser Chromium, la procedura è la stessa: `chrome://extensions`, `edge://extensions`.
4. Verifica Node: `node --version` deve dare **≥ 18**, e trova il percorso con `(Get-Command node).Source`.
   Se manca, **chiedi prima all'utente** e poi installalo, ad esempio con `winget install OpenJS.NodeJS.LTS`.
   Python non serve e sul PC di lavoro non c'era.

### 2. Server locale (oroscopo e manga)
1. Avvialo per prova: `Start-Process -WindowStyle Hidden -FilePath <node.exe> -ArgumentList 'server.js' -WorkingDirectory '<percorso>\Oroscopo web 2.0'`.
2. Controlla che risponda: `Invoke-WebRequest http://localhost:3000/api/oroscopo -UseBasicParsing` deve dare 200 con JSON.
   Se la porta 3000 è occupata, trova il processo e chiedi all'utente come procedere. La porta è fissa anche in `manifest.json` e in `app.js`.
3. Avvio automatico: crea `nuova-scheda-server.vbs` nella cartella Esecuzione automatica, che si trova con `[Environment]::GetFolderPath('Startup')`.
   Usa i percorsi **di questo PC**:
   ```vbs
   ' Avvia in background il server dell'oroscopo (:3000) usato dalla nuova scheda
   Set sh = CreateObject("WScript.Shell")
   sh.CurrentDirectory = "<percorso completo>\Oroscopo web 2.0"
   sh.Run """<percorso completo di node.exe>"" server.js", 0, False
   ```
   Prima di eseguirlo, ferma il server avviato al punto 1 (processo `node.exe` con `server.js` nella riga di comando). Poi verifica con `cscript //nologo "<vbs>"` e di nuovo con la richiesta a `/api/oroscopo`.
4. La prima ricerca dei manga J-POP scarica il catalogo, che richiede circa 2 minuti, poi resta in cache 24 ore.
   Se `data\jpop-cache.json` è stato copiato insieme alla cartella, la ricerca è subito veloce.
   **Non** fare ricerche a raffica su j-pop.it: risponde 429.

### 3. Installazione dell'estensione
👤 Guida l'utente:
1. Apre `brave://extensions`.
2. Attiva **Modalità sviluppatore**, in alto a destra.
3. Clicca **Carica estensione non pacchettizzata** e sceglie la cartella `nuova-scheda`. Dagli tu il percorso completo da incollare.
4. Apre una nuova scheda. Se Brave chiede se mantenere la pagina modificata dall'estensione: **Sì / Mantieni**.
5. Se in fondo alla pagina compare il riquadro "Personalizza Brave" con una banda grigia: lo toglie dal pannello Personalizza.
   È una funzione di Brave e la pagina non può rimuoverlo. In alternativa: `brave://flags`, cerca "footer".
6. Alla prima apertura il browser chiede la posizione per il meteo: va concessa. In alternativa si scrive la città nelle impostazioni.

### 4. Jira
Versione di casa (dal 27/11/2026): la card Jira e gli orari di lavoro sono stati tolti. La barra in alto mostra la giornata intera, da 00:00 a 24:00. Salta questo passo.

### 5. Dati (facoltativo)
Se nella cartella c'è `ns-backup.json`, esportato dal PC di lavoro come spiegato nell'Appendice:
👤 l'utente apre una nuova scheda, poi F12 → Console, e incolla questo comando sostituendo `<JSON>` con il contenuto del file:
```js
Object.entries(<JSON>).forEach(([k, v]) => localStorage.setItem(k, v)); location.reload();
```
Il JSON contiene stringhe già serializzate: vanno salvate così come sono.

### 6. Verifica finale
Chiedi all'utente di confermare che vede:
- orologio e barra della giornata
- meteo
- oroscopo, che **richiede il server**
- anime: aggiungine uno con +
- manga: aggiungine uno con + e controlla che la ricerca trovi le serie J-POP, Star Comics e Dynit

Se non hai modo di vedere la pagina, fatti mandare uno screenshot. Lo Strumento di cattura li salva in `Immagini\Screenshots`.

---

## Risoluzione problemi

| Sintomo | Causa / soluzione |
|---|---|
| Oroscopo: "non è raggiungibile" e manga: "il server dell'oroscopo sul PC è spento" | Server non avviato: rifai il passo 2 |
| Manga: "Dati dell'editore non disponibili ora" | Dynit è dietro Cloudflare e a volte risponde 403, oppure è lento (3-5 s). Riprova più tardi |
| "Accesso a ... non concesso" | Qualcuno ha aggiunto host in `host_permissions` dopo l'installazione: Brave non li concede, vedi Note |
| Le modifiche ai file non si vedono | ↻ sull'estensione in `brave://extensions`. Dopo modifiche al server va riavviato il processo node |
| Link di AnimeWorld non funziona | AnimeWorld cambia dominio ogni tanto: aggiorna il link dalla pagina (Modifica link) |

## Note tecniche (errori già fatti, da non ripetere)

- **Brave non concede `host_permissions` aggiunti dopo l'installazione** e rifiuta anche `chrome.permissions.request` sugli `optional_host_permissions`.
  Per una nuova API esterna:
  - usane una che risponde con CORS `*` (come AniList, che infatti non è nel manifest apposta)
  - oppure passa dal server su `localhost:3000`, che manda già `Access-Control-Allow-Origin: *`
- L'oroscopo letto direttamente da Vercel **non funziona** in Brave, perché Vercel non manda l'header CORS. L'utente ha chiesto di tornare al server locale.
  Per farlo funzionare senza server bisognerebbe aggiungere CORS all'app Vercel, ma il suo progetto non è in queste cartelle.
- MV3: niente script inline né gestori `onclick=` nell'HTML, tutto il JS sta in `app.js`.
- Nelle stringhe JS gli apostrofi italiani rompono le stringhe tra apici singoli: usare doppi apici, template string o `\'`.
  Preferire lo strumento Edit alle sostituzioni via script (si erano persi dei backslash nelle regex).
- MangaDex e MangaWorld sono stati abbandonati: copertine protette, mancano i volumi ufficiali italiani, ci sono solo scan. Panini è stato escluso su scelta dell'utente.
- Brave avviato in modalità headless per i test non ha prodotto nulla di utile: per verificare la pagina servono gli screenshot dell'utente.
- Mai scrivere email o token dell'utente nei file.

## Idee in sospeso (non chieste come lavoro da fare)
- App di note con lo stile di `stile-appunti.html`.
- Oroscopo senza server locale, aggiungendo CORS all'app Vercel.
- Scorciatoie da tastiera: `/` per la ricerca, `T` per un nuovo "da fare".

## Stato al 26/11/2026 (PC di lavoro)
- ✅ Tutto funzionante sul PC di lavoro, l'utente ha confermato con "perfetto".
- Versione nel manifest: 1.3.2. `app.js` e `index.html` sono cambiati anche dopo e la versione non è stata aggiornata, ma non incide su nulla.
- I dati (link, da fare, serie seguite) restano nel browser di lavoro, a meno di fare l'export descritto qui sotto.

---

## Appendice: export dei dati dal PC di lavoro

👤 Sul PC di lavoro: apri una nuova scheda, poi F12 → Console, e incolla:
```js
copy(JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('ns.') && !k.startsWith('ns.relLast')))))
```
Poi salva quello che è stato copiato negli appunti in `nuova-scheda\ns-backup.json` e porta la cartella a casa.

## Due versioni, due rami (25/12/2026)
- `lavoro`: versione del PC di lavoro (orari di lavoro, pausa pranzo, weekend). Va lasciata com'è: si portano solo le correzioni tecniche.
- `main`: versione del PC di casa. **Non unire i due rami** (niente merge): si copiano solo le singole correzioni.
- Sul PC di lavoro, la prima volta: `git fetch`, poi `git switch lavoro`. Da lì in poi basta `git pull`.
