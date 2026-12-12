# Kawaii: pantalla como MegaVideo + Home instantáneo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La pantalla propia de Kawaii queda idéntica a la de MegaVideo (celular y TV) y su Home se pinta desde un archivo
pequeño que publica el generador, sin esperar el catálogo.

**Architecture:** Parte A cambia el generador Python en `famili` (idiomas, tipo, archivo `home`, orden de partes, bug del
cron), en copias `*_next.py` hasta que el dueño apruebe. Parte B copia los módulos de UI de MegaVideo a Kawaii, los
alimenta con el archivo `home` (guardado en `kino.storage`) y con el historial local, y agrega la reimportación en
segundo plano cada 12 h. El contrato entre A y B es el formato del archivo `home` (Task A3).

**Tech Stack:** Plugin: JS (ESM) para Kino apiVersion 37, esbuild, `node --test`. Generador: Python 3, sqlite3,
`cryptography` (AESGCM), `requests`.

**Spec:** `docs/superpowers/specs/2026-12-11-kawaii-home-megavideo-design.md`

**Referencia:** MegaVideo 0.5.24 en `C:\dev\xuper-plugin\kino-plugin-megavideo` (de aquí se copia la UI).

## Global Constraints

- Rama `main` de `xuper-plugin/kino-plugin-kawaii`; commits como xuper-plugin (`335105665+xuper-plugin@users.noreply.github.com`), **sin** línea Co-Authored-By; push con `git -c credential.helper= -c "credential.helper=!f(){ echo username=xuper-plugin; echo password=$(gh auth token --user xuper-plugin); }; f" push`.
- Firma: `node sdk/seal.mjs --sign --repo xuper-plugin/kino-plugin-kawaii --key ~/.config/kino/xuper-plugin-author-key.pem` (authorKey `6693946b…`). Nunca `kino-author-key.pem` del repo.
- Versión del plugin: `0.1.5`.
- Tamaños de nodo en la escala de Kino (`snap`) y espaciados en la suya (`sp`), de `src/ui/shell.js`; profundidad ≤ 10.
- Colores de Kawaii (manifest `theme`): fondo `#0F0A12`, superficie `#1E1424`, acento `#FF5C9E`, highlight `#FFC2DE`.
- Todo texto visible con su `textEn` / `labelEn` / `titleEn`.
- Generador: copia `.bak` antes de editar cualquier archivo de `~/kawaii-generator`; la clave del catálogo nunca se imprime ni se escribe en archivos nuevos.
- Nada se publica en el release `catalog` sin aprobación explícita del dueño (Task A5).
- Ningún paso hace commit/push del plugin hasta Task B9; los commits intermedios son locales.

## Review Focus

- **Archivo `home` corrupto, viejo o ausente** (sha distinto, JSON inválido, filas vacías, clave equivocada): el Home sigue mostrando la copia anterior o el Home desde el catálogo local; nunca pantalla vacía ni excepción. → tests en B2.
- **Tarjeta del Home cuyo título aún no está en el catálogo local** (primera apertura, o reimportación): la página del título muestra la ficha de la tarjeta; los episodios dan un error amable, no "no encontrado". → tests en B6.
- **Reimportación cada 12 h sin red o a medias**: el catálogo viejo sigue usable, `status().usable` no cae a false, el Home no vuelve a la pantalla de progreso. → tests en B7.
- **Usuario de 0.1.4 con catálogo con `lang:0` y todo `series`**: tras actualizar, la primera revisión de 12 h reimporta y corrige. → test en B7.
- **TV sin `focusDetails`** (Kino viejo) y celular sin `immersive`: se degrada como MegaVideo (primera diapositiva fija; Spacer en vez del hero). → tests en B5.

---

## Parte A — Generador (`famili:~/kawaii-generator`)

Todos los comandos de esta parte van por `ssh famili '…'`. Antes de A1: `cd ~/kawaii-generator && for f in update_db.py generate_db.py records.py; do cp -n $f $f.bak; done`.

### Task A1: bug NOT NULL del cron (`update_db.py`)

**Files:** Modify: `famili:~/kawaii-generator/update_db.py` (upsert de `AnimeEntity`, ~línea 56-71)

- [ ] **Step 1: Reproducir.** Script de prueba en `/tmp/kawaii-a1.py` que copia `kawaii_animes.db` a `/tmp/a1.db`, apunta `update_db.DB_PATH` ahí y llama `upsert_delta({"series":[{"id":99999999,"n":"Prueba","t":"TV","ua":"2026-12-11"}]})`.
  Run: `python3 /tmp/kawaii-a1.py` → Expected: `sqlite3.IntegrityError: NOT NULL constraint failed: AnimeEntity.vote_average`.
- [ ] **Step 2: Arreglar.** En el dict de parámetros: `"va": 0.0`, `"bc": 0`, `"vi": 0` (el `ON CONFLICT … DO UPDATE` no cambia: sigue sin tocar esas columnas).
- [ ] **Step 3: Verificar.** Run: `python3 /tmp/kawaii-a1.py && python3 -c "import sqlite3;print(sqlite3.connect('/tmp/a1.db').execute('select views,vote_average,broadcast from AnimeEntity where id=99999999').fetchall())"` → Expected: `[(0, 0.0, 0)]`. Borrar `/tmp/a1.db` y el script.

### Task A2: idiomas y tipo (`generate_db_next.py`, `records_next.py`)

**Files:** Create: `generate_db_next.py` (copia de `generate_db.py`), `records_next.py` (copia de `records.py`); en `generate_db_next.py` cambiar `from records import` → `from records_next import`.

**Interfaces:** Produces: `lang` de servidores ∈ `{"sub","lat","es",…}`; `t:` records con `data.kind ∈ {"series","movie"}`; summary `[id, kind, genres, ok, year, lang]` con `kind` `"m"`/`"s"` igual que hoy pero correcto para películas.

- [ ] **Step 1: Test.** `test_next.py` (en `~/kawaii-generator`), con `unittest`:
  - `LANG_MAP.get("0")=="sub"`, `LANG_MAP.get("1")=="lat"`, `LANG_MAP.get("2")=="es"`, y los nombres viejos siguen (`"Latino"→"lat"`).
  - `anime_to_records({... "type":"Movie" ...})[0]["data"]["kind"] == "movie"` y con `"type":"TV"` → `"series"` (usar un anime mínimo con un episodio; ver la firma real de `anime_to_records` en `records.py`).
  Run: `python3 -m unittest test_next -v` → FAIL.
- [ ] **Step 2: Implementar.** `LANG_MAP` agrega `"0":"sub","1":"lat","2":"es"`; en `records_next.py` el `kind` sale de `type == "Movie"`; el summary usa la misma regla (revisar dónde `generate_db.py` arma `summary` ~línea 123).
- [ ] **Step 3:** Run: `python3 -m unittest test_next -v` → PASS.

### Task A3: archivo `home` (`build_home` en `generate_db_next.py`)

**Interfaces:**
- Produces: `build_home(con: sqlite3.Connection, now: datetime) -> dict` y el asset `home.json.gz.enc`; entrada en `index-v2.json`: `"home": {"url", "sha256", "iv", "bytes", "at"}` (sha256 del archivo cifrado, hex; iv hex de 12 bytes; cifrado = AESGCM(key).encrypt(iv, gzip(json), None), igual que `encrypt()` de las partes).
- Formato (contrato con B2), JSON descifrado:
  ```
  { "v": 1, "at": <epoch s>,
    "rows": [ { "id", "title", "titleEn", "ref"?, "items": [card] } ] }
  card = { "id": "<anime id str>", "kind": "series"|"movie", "title", "year"?: int, "poster": "/x.jpg",
           "backdrop"?: "/y.jpg", "genres"?: [slug], "langs"?: "LES" (subconjunto, en ese orden), "overview"?: str≤300, "badge"?: "Ep 12" }
  ```
- Ids de fila y reglas (valores del spec):
  | id | título / titleEn | ref | regla |
  |---|---|---|---|
  | `trend` | Top 10 de la semana / This week's Top 10 | — | con episodio `created_at` ≥ now−7 d, por `views` desc; completar con `views` de siempre; exactamente 10 |
  | `new` | Nuevos capítulos / New episodes | `browse:new` | 20 por max(`created_at`) desc; `badge` = "Ep <number>" del último |
  | `premieres` | Estrenos / Premieres | `browse:premieres` | min(`created_at`) ≥ now−60 d, más nuevos primero, 20; fila omitida si < 5 |
  | `genre.<slug>` | etiqueta de `GENRES` (los 15 de `src/data/rows.js`) | `browse:genre:<slug>` | 20 por `views` desc; omitida si < 5 |
  | `kind.<k>.trend` (`k`=`movie`/`series`) | Populares / Popular | `browse:kind:<k>` | 10 de ese tipo por `views` desc |
  | `kind.<k>.new` | Nuevos capítulos / New episodes | — | como `new`, solo ese tipo (omitida si < 5) |
  | `kind.<k>.genre.<slug>` | etiqueta del género | `browse:genre:<slug>` | hasta 6 géneros del tipo con ≥ 5 títulos, los más poblados primero, 20 por `views` |
- Solo títulos con `poster`. `genres`: los slugs que ya calcula el generador para los `t:` records (misma función). `langs`: letras según los idiomas presentes en sus players (`lat`→L, `es`→E, `sub`→S).

- [ ] **Step 1: Test** en `test_next.py` con una base en memoria (crear las tablas `AnimeEntity`, `EpisodeEntity`, `PlayerEntity` con las columnas usadas) y `now` fijo:
  - `trend` tiene 10 items; el primero es el de más `views` entre los que tienen episodio en los últimos 7 días, aunque otro sin episodios recientes tenga más `views`.
  - `new[0].badge == "Ep <último número>"`.
  - `premieres` ausente cuando hay < 5 candidatos.
  - Una película (`type="Movie"`) aparece en `kind.movie.trend` y no en `kind.series.trend`.
  - `len(gzip(json)) < 200_000` para la base real (`build_home(sqlite3.connect("file:kawaii_animes.db?mode=ro", uri=True), now)`).
  Run: `python3 -m unittest test_next -v` → FAIL.
- [ ] **Step 2: Implementar `build_home`** y su cifrado/subida dentro de `publish_fixed` (junto a las partes) y la entrada `home` en `index_v2`. Si el gzip pasa de 200 KB: recortar `overview` a 150; si sigue, quitar `overview` de las filas `genre.*` y `kind.*.genre.*`.
- [ ] **Step 3:** Run: `python3 -m unittest test_next -v` → PASS.

### Task A4: títulos del Home primero en la parte 0

**Interfaces:** Consumes: `build_home`. Produces: orden de `animes` para `pack()` = ids de todas las filas del `home` (sin repetir, en orden de aparición) y luego el resto por `id` desc.

- [ ] **Step 1: Test** en `test_next.py`: `order_for_parts(animes, home)` devuelve primero los ids del `home` y el resto conserva id desc.
- [ ] **Step 2: Implementar** `order_for_parts(animes: list, home: dict) -> list` y usarla en `main()` antes de `pack()`. Run tests → PASS.

### Task A5: dry-run, revisión y publicación (punto de aprobación)

- [ ] **Step 1:** Run: `KAWAII_CATALOG_KEY=$(grep ^KAWAII_CATALOG_KEY .env | cut -d= -f2) python3 generate_db_next.py --dry-run` → Expected: termina sin error y escribe el directorio de salida con `index-v2.json`, `home.json.gz.enc` y las partes.
- [ ] **Step 2: Revisar** con un script de un solo uso (sin imprimir la clave): descifrar `home.json.gz.enc` e imprimir por fila `id, len(items), items[0].title`; tamaño en bytes; en la parte 0 contar `lang` de los `e:` records (deben aparecer `sub`/`lat`/`es`, ningún `0`) y `kind` de los `t:` (debe haber `movie`).
- [ ] **Step 3: PARAR y pedir aprobación al dueño** con el resumen del Step 2. Sin aprobación, la Parte A termina aquí (los `_next.py` quedan listos).
- [ ] **Step 4 (con aprobación):** `mv generate_db_next.py generate_db.py && mv records_next.py records.py` (corrigiendo el import a `records`), correr `generate_db.py` sin `--dry-run` y comprobar desde el PC: `curl -sL https://github.com/xuper-plugin/kino-plugin-kawaii/releases/download/catalog/index-v2.json` trae `home`.

---

## Parte B — Plugin (`C:\dev\kino-plugin-kawaii`)

Tests: `npm test` (node --test con `test/preload.mjs` como shim de `kino`). Los tests nuevos van en `test/*.test.mjs` siguiendo `test/sync.test.mjs` (partes cifradas reales con `node:crypto`, `kino.fetch` simulado).

### Task B1: arte y marco con los colores de Kawaii

**Files:** Create: `scripts/render-ui-art.mjs` (copia de MegaVideo, colores de Kawaii), `src/ui/art.js` (generado), `src/ui/brand.js` (de MegaVideo sin el wordmark: Kawaii usa el texto "KAWAII" del pill). Modify: `src/ui/shell.js` (secciones), `src/ui/caps.js` (igual a MegaVideo si difiere).

**Interfaces:** Produces: `scrimDown()`, `scrimRight()`, `scrimTop()`, `numberArt(n) -> {url, aspect} | null` (de `brand.js`); `SECTIONS` = `home` Inicio/Home, `kind.m` Películas/Movies, `kind.s` Series/Series, `explore` Explorar/Explore, `seen` Seguir viendo/Continue watching; `navSection(name)` acepta `nav.(home|explore|menu|seen|kind.[ms])`; `isSection(id)` incluye `menu`.

- [ ] **Step 1:** En `render-ui-art.mjs` cambiar el color de página `#0B0A10` → `#0F0A12` y el contorno de los números al acento apagado de Kawaii `#8A5A75` (llamada del plan: el `#6E6690` de MegaVideo pasado al tono rosado); correr `node scripts/render-ui-art.mjs` → escribe `src/ui/art.js`.
- [ ] **Step 2: Test** `test/ui.test.mjs`: `numberArt(1).url` empieza con `data:image/png;base64,`; `numberArt(11) === null`; `navSection("nav.kind.m") === "kind.m"`; `navSection("nav.cat.1") === null`.
- [ ] **Step 3:** `npm test` → PASS. Commit local `ui: arte y secciones como MegaVideo`.

### Task B2: bajar y guardar el archivo `home`

**Files:** Create: `src/catalog/home.js`. Test: `test/homefile.test.mjs`.

**Interfaces:**
- Consumes: `getCatalogKey()`, el índice guardado (`kawaii:index`) de `src/catalog/sync.js`; exportar desde `sync.js` `readIndex() -> object|null` (parse de `kawaii:index`) y `fetchIndexNow() -> Promise<object>` (lo que hoy hace `fetchIndex` + guardar `index`/`indexAt`).
- Produces:
  - `ensureHomeFile({ timeoutMs = 4000 } = {}) -> Promise<boolean>`: si `readIndex()?.home` existe y su `sha256` ≠ `kawaii:homeSha`, baja, verifica sha, descifra, gunzip, valida y guarda en `kawaii:homeFile` (JSON) y `kawaii:homeSha`. true si cambió. Cualquier fallo: deja lo guardado y devuelve false (log con `kino.log`).
  - `readHomeFile() -> HomeFile | null` (síncrona, memo en memoria).
  - `validHomeFile(doc) -> HomeFile | null`: exige `v===1`, `rows` arreglo; descarta filas sin `id` string / `title` string / `items` arreglo; descarta tarjetas sin `id` string, `title` string o `poster` string; filas que quedan vacías se descartan; null si no queda ninguna fila.
  - `homeCard(id) -> card | null`: la tarjeta cruda del archivo para ese id (para B6).

- [ ] **Step 1: Tests:** archivo válido se guarda y `readHomeFile().rows.length` coincide; sha distinto → false y lo anterior sigue; JSON basura → `validHomeFile` null y lo anterior sigue; tarjeta sin poster se descarta; mismo sha → no hace fetch (contar llamadas a `kino.fetch`).
- [ ] **Step 2:** Implementar. **Step 3:** `npm test` → PASS. Commit local.

### Task B3: datos del Home (`src/data/home.js`, `src/data/rows.js`)

**Files:** Modify: `src/data/home.js` (reescribir al modelo de MegaVideo `data/home.js`), `src/data/rows.js`. Test: `test/homedata.test.mjs`.

**Interfaces:**
- Produces (forma que esperan los módulos de UI copiados en B4/B5):
  ```
  HomeData = { at, src: "file"|"catalog", seenAt, rows: [{ id, title, titleEn, ref?, items: [KinoCard] }],
               fresh: [KinoCard], genre: { [cardId]: slug }, lang: { [cardId]: "LES" } }
  ```
  `KinoCard` = `card()` de `rows.js` (`ref: "s:<id>"`, `img()` w342 / w1280) + `badges?: ["Ep 12"]`.
- Mapeo de ids del archivo a los que leen los módulos de MegaVideo: `trend`→`home.1`, `new`→`home.4`, `premieres`→`home.5`, `genre.<slug>`→`cat.<slug>`; `kind.movie.*`→`sec.m.*`, `kind.series.*`→`sec.s.*` (así `section.js` encuentra `sec.m.genre.*`). Fila `seen` y `sec.seen` desde el historial (B8).
- `fresh`: con archivo = items de `home.4` con backdrop; sin archivo = recientes del catálogo con backdrop.
- `readHome() -> HomeData|null`, `homeStale() -> boolean` (true si no hay datos, `at` > 10 min, cambió `kawaii:homeSha`, cambió el historial, o `src==="catalog"` y ya hay archivo), `loadHome() -> Promise<HomeData>`, `resetHome()`.
- Sin archivo y con catálogo usable: las filas de hoy (`homeRows()` de `rows.js`: Recientes + géneros) mapeadas a `cat.<slug>` y Recientes a `recent`.
- `rows.js` agrega `homeFileCard(c) -> KinoCard` (de una tarjeta del archivo: `img(poster,"w342")`, `img(backdrop,"w1280")`, `badge`→`badges`).

- [ ] **Step 1: Tests:** con archivo guardado, `loadHome()` da `home.1` con 10 items y `ref` `s:<id>`, `genre[id]` = primer slug, `lang[id]` = `langs`; sin archivo y con catálogo, da filas `cat.*`; `homeStale()` true tras cambiar `kawaii:homeSha`.
- [ ] **Step 2:** Implementar. **Step 3:** `npm test` → PASS. Commit local.

### Task B4: UI del celular (hero, filas, home)

**Files:** Create: `src/ui/hero.js`, Modify: `src/ui/rows.js`, `src/ui/home.js` — copiados de MegaVideo y adaptados. Create: `src/genres.js` con `nameOf(slug, es) -> string` a partir de `GENRES` de `rows.js`.

**Adaptaciones (lo único que cambia respecto a MegaVideo):**
- `lineOf` usa `data.genre[id]` como slug (`nameOf(slug)`), tipo `Serie`/`Película`, y `langLine` con las letras L/E/S.
- `MOODS` = `[["accion","Adrenalina","Adrenaline"],["comedia","Para reír","To laugh"],["romance","Romance","Romance"],["isekai","Isekai","Isekai"],["fantasia","Fantasía","Fantasy"],["misterio","Misterio","Mystery"]]`; la tile abre `browse:genre:<slug>`.
- Sin logos (`data.logo` ausente: MegaVideo ya cae al título en texto).
- `importingRows(state)` igual que MegaVideo.

- [ ] **Step 1: Tests** `test/screen.test.mjs` (ampliar): con HomeData de archivo, el árbol del celular tiene un `PageView` con key `hero5`, la primera diapositiva tiene la etiqueta `TENDENCIA #1`, hay un nodo key `top10` con 10 celdas, un `GridView` `moodsGrid` con 6 tiles, y el orden de keys es `top10` → `rail-home_4` → `moods` → `rail-home_5`; sin `home.1` las diapositivas dicen `NUEVO`; con ctx sin `immersive` el hero sigue (igual que MegaVideo).
- [ ] **Step 2:** Copiar e implementar. **Step 3:** `npm test` → PASS. Commit local.

### Task B5: TV, secciones, menú y Explorar

**Files:** Create: `src/ui/tv.js`, `src/ui/section.js`, `src/ui/menu.js`, `src/explore.js` — copiados de MegaVideo. Modify: `src/catalog/sync.js` (facetas).

**Adaptaciones:**
- `section.js`: solo `kind.m`/`kind.s`/`seen` (sin `cat.*`); `sectionData` para un tipo usa las filas `sec.m.*`/`sec.s.*` de B3 y las de Inicio filtradas por `kind` (regla `MIN_ROW = 3` de MegaVideo).
- `menu.js`: íconos `home`, `movie`, `tv`, `filter_list`, `bookmark` + Ajustes.
- `explore.js`: filtros tipo (Todo/Películas/Series), género (los 15 slugs), año/década, idioma (L/E/S), orden (Nuevos/Año/A-Z). Sin categorías. Fuente: facetas guardadas por `applySummary` en `kawaii:facets` = `{ [id]: [kindLetter, genres[], year, langLetters] }` (el summary ya trae `[id, kind, genres, ok, year, lang]`); los resultados se arman con `cards(ids)`.
- `sync.js` exporta `getFacets() -> object`.

- [ ] **Step 1: Tests:** TV con `caps:["focusDetails"]` → nodo `tvBackdrop` con `focusSlot:"backdrop"` y las filas con `titleCard` con `focusData`; TV sin caps → `tvTitle` de la primera diapositiva fija; `sectionTree(ctx, data, "kind.m")` solo tiene tarjetas `kind:"movie"`; menú lista 5 secciones + Ajustes; explore con filtro `g:"isekai"` devuelve solo ids con ese género en las facetas.
- [ ] **Step 2:** Copiar e implementar. **Step 3:** `npm test` → PASS. Commit local.

### Task B6: `screen`, eventos y respaldo antes del catálogo (`src/plugin.js`)

**Files:** Modify: `src/plugin.js`. Test: `test/screen.test.mjs`, `test/content.test.mjs`.

**Interfaces:**
- `screen(arg)`: si hay `readHomeFile()` o el catálogo es usable → `sectionTree(ctx, readHome(), section)` (menú → `menuView`, ruta `explore` → árbol de Explorar), con `homeLoad` cuando `homeStale()`, y el temporizador `syncTick` mientras importa o reimporta; si no hay ni archivo ni catálogo usable → `progressView` de hoy, pero el primer `syncTick` llama `ensureHomeFile()` antes de `step()` y, si lo consigue, devuelve `{ state: { homeLoad: true } }` para pasar al Home.
- `screenEvent`: los casos de MegaVideo `HOME_TICK` (→ `loadHome()`), `HOME_RETRY`, `nav.*`/`nav` (TV) con `navigate()`, `ex*` de Explorar, `close_screen`; `syncTick` y `refreshCatalog` como hoy.
- `details(ref)`: si no hay `t:` local, devuelve la ficha desde `homeCard(id)` (title, poster w500, backdrop w1280, genres, year, overview) o null si tampoco.
- `episodes(ref)`: si no hay `t:` local y `homeCard(id)` existe → `throw kino.error("unavailable", "catalog not yet imported", { userMessage: "Preparando el catálogo, intenta en unos segundos." })`.
- `home()` (filas del Home de Kino): las de `readHome()` si hay datos, si no `[]`.

- [ ] **Step 1: Tests:** primera apertura sin catálogo pero con archivo guardado → el árbol es el Home (no la barra de progreso); `details("s:<id del archivo>")` sin catálogo → título y overview de la tarjeta; `episodes` del mismo → error `unavailable` con ese `userMessage`; `nav.kind.m` → estado `section:"kind.m"`.
- [ ] **Step 2:** Implementar. **Step 3:** `npm test` → PASS. Commit local.

### Task B7: revisión cada 12 h y reimportación en segundo plano (`src/catalog/sync.js`)

**Interfaces:**
- Produces: `checkForUpdate({ now = Date.now() } = {}) -> Promise<boolean>`: si pasaron ≥ 12 h desde `kawaii:checkedAt` (o nunca), `fetchIndexNow()`, guarda `checkedAt`, llama `ensureHomeFile()`; si `ix.head` ≠ `kawaii:seq` y ya había catálogo, marca `kawaii:reimport` = `"1"` y `kawaii:importPart` = `"0"` **sin** borrar `seq` (sigue usable). Devuelve true si empezó una reimportación.
- `step()`: si `kawaii:reimport` está puesto, importa las partes igual que la primera vez (upsert sobre lo que hay) y anota los ids vistos en `kawaii:seenIds`; al terminar, quita del catálogo los `t:` cuyo id no se vio (y sus `t:<id>:k*`/`e:<id>:*`: usar `kino.catalog.remove` por prefijo si existe en la API, si no por la lista de ids de la última importación guardada en `kawaii:allIds`), reconstruye listas/facetas desde los summaries, pone `seq = head`, borra `reimport`.
- `status()`: con `reimport` → `{ ready:false, usable:true, importing:true, updating:true, label:"Actualizando catálogo…" }`.
- `screen` (B6) llama `checkForUpdate()` sin bloquear el dibujo: en el `syncTick`/primer `HOME_TICK`, nunca dentro de `screen()`.

- [ ] **Step 1: Tests** (`test/sync.test.mjs`): tras importar, avanzar el reloj 13 h con `head` nuevo → `checkForUpdate()` true y `status().usable` sigue true; `step()` hasta el final → `seq` = nuevo head y un título que no vino ya no está en el catálogo; sin red (`fetch` lanza) → false y nada cambia; catálogo con `lang:0` (fixture estilo 0.1.4) → después de la reimportación los `e:` traen `lat`.
- [ ] **Step 2:** Implementar. **Step 3:** `npm test` → PASS. Commit local.

### Task B8: historial "Seguir viendo"

**Files:** Create: `src/data/seen.js`. Modify: `src/plugin.js` (`resolve`), `src/data/home.js`.

**Interfaces:** `noteSeen({ id, kind, season, number })` guarda al frente de `kawaii:seen` `{id, kind, s, e, at}` (máx. 40, sin repetir id); `seenList() -> Entry[]`. `resolve` lo llama cuando devuelve stream o `embed`. HomeData agrega fila `seen` (y `sec.seen`) con `badges: ["T<s> · E<e>"]`, y el hero usa `SIGUE VIENDO` como MegaVideo (`historySlides`).

- [ ] **Step 1: Tests:** dos resoluciones del mismo anime dejan una sola entrada con el último episodio; `loadHome()` con historial → `rows[0].id === "seen"` y el hero `tag === "SIGUE VIENDO"`.
- [ ] **Step 2:** Implementar. **Step 3:** `npm test` → PASS. Commit local.

### Task B9: versión, firma, prueba en aparatos y publicación

- [ ] **Step 1:** `kino-plugin.json` → `"version": "0.1.5"` y el bloque `screen` con los mismos campos que el de MegaVideo (`menuOpens: "screen"`, `opensFrom: ["menu","settings"]`, `settingsButton`, `settingsIn: "both"`; `label` "Kawaii", ícono el actual); `npm run build`; firmar (Global Constraints); `node sdk/validate.mjs . --repo xuper-plugin/kino-plugin-kawaii` → `✓ Kino would accept this plugin`; `grep authorKey kino-plugin.json` → `6693946b…`; `npm test` → 0 fail.
- [ ] **Step 2: Emulador celular** (`setprop debug.kino.ui phone`, sideload con el `PluginSideloadProbe`): capturas de Kawaii y MegaVideo lado a lado; mismo orden de bloques, hero, Top 10 con números, mosaico.
- [ ] **Step 3: Emulador TV** (`setprop debug.kino.ui ""` y reiniciar Kino): fondo del título enfocado cambia al mover el foco; filas debajo.
- [ ] **Step 4: Redmi** (requiere el release de A5 publicado): borrar datos de Kawaii (desinstalar/instalar desde `main` después del push), medir desde abrir hasta ver el hero (≤ 2 s con wifi), tocar una tarjeta del Top 10 antes de "Catálogo al día", reproducir un episodio y confirmar que aparece en Seguir viendo.
- [ ] **Step 5:** Commit `0.1.5 — pantalla como MegaVideo, Home instantáneo` y push a `main` (Global Constraints).
