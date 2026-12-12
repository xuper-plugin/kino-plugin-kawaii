# Kawaii: pantalla como MegaVideo + Home instantáneo desde el generador

Fecha: 2026-12-11 · Repo plugin: `xuper-plugin/kino-plugin-kawaii` (rama `main`) · Generador: host ssh `famili`, `~/kawaii-generator`

## Intención

La pantalla propia de Kawaii hoy es una lista simple de filas. El dueño quiere que sea **idéntica a la de MegaVideo**
(`C:\dev\xuper-plugin\kino-plugin-megavideo`, 0.5.24), **en celular y en TV**, y que el Home **se pinte de una vez**, sin
esperar a que se descargue el catálogo completo (~2,5 MB cifrados en 5 partes). Para eso, el generador en `famili`
publica un archivo pequeño con el Home ya armado (tarjetas completas), que el plugin baja primero.

## Metas

1. Celular, igual a MegaVideo (`src/ui/home.js`, `hero.js`, `rows.js`):
   - Pill flotante "KAWAII ▾" + Buscar (ya existe en `src/ui/shell.js`).
   - Hero de borde a borde (480 dp), carrusel de hasta 5 diapositivas que pasa solo cada 6 s: etiqueta (`TENDENCIA #n`,
     `NUEVO` o `SIGUE VIENDO`), título, línea "Serie · 2026 · Acción", línea de idiomas "Latino · Castellano · Subtitulado",
     botones **Ver ahora** y **Más info**.
   - Filas en el orden de MegaVideo: Seguir viendo · **Top 10 de la semana** (números gigantes sobre el póster, arte de
     `art.js`) · **Nuevos capítulos** (con insignia del episodio) · **¿Qué te provoca?** (mosaico 2 columnas de géneros) ·
     **Estrenos** · una fila por género.
   - Línea discreta "Importando catálogo… N %" mientras baja el catálogo.
2. TV, igual a MegaVideo (`src/ui/tv.js`): la portada del título enfocado de fondo (slots `focusDetails`), su título y
   línea arriba a la izquierda, las mismas filas debajo (Top 10 a 160 dp, géneros en una fila horizontal), barra de
   navegación de TV.
3. Menú (pill en celular, "Más" en TV) con las secciones: **Inicio, Películas, Series, Explorar, Seguir viendo, Ajustes**.
   Películas/Series = la misma pantalla filtrada por tipo (como `section.js`). Explorar = el filtro de MegaVideo
   (`explore.js`: tipo, género, año/década, idioma, orden). Seguir viendo = cuadrícula del historial.
4. **Home instantáneo**: con red normal, el Home completo (hero + filas con pósters) aparece en ~1–2 s en la primera
   apertura, sin esperar las partes del catálogo, y al instante en aperturas siguientes (copia guardada).
5. Arreglar los idiomas: el catálogo publica `lang` como `0/1/2` porque `generate_db.py` espera nombres; debe salir
   `sub/lat/es`. Con eso aparecen la línea de idiomas y el orden por idioma del resolve.

## No-metas

- Logos de títulos en el hero (MegaVideo los usa si existen; la base de Kawaii no tiene logos y no hay clave de TMDB).
  Sin logo, MegaVideo muestra el título en texto: queda igual.
- Categorías de MegaVideo (Anime, Doramas, Documentales…): Kawaii es todo anime.
- Librería compartida entre los dos plugins: se copia y adapta el código.
- Cambiar el resolve, la reproducción o el formato de las partes del catálogo.

## Anti-metas (sería un fracaso aunque funcione)

- Que el Home se vea distinto de MegaVideo (espaciados, tamaños, orden de filas, textos) sin razón de datos.
- Que tocar una tarjeta del Home antes de que llegue el catálogo abra una página vacía o un error.
- Un "Top 10 de la semana" que no cambia nunca (siempre One Piece, Naruto…).
- Romper la actualización para quien tiene 0.1.4 (misma firma, mismo id).

## Restricciones

- Plugin: SDK Kino apiVersion 37, bundle con esbuild (`npm run build`), `node sdk/validate.mjs`, firma con
  `~/.config/kino/xuper-plugin-author-key.pem` (authorKey `6693946b…`), push a `main` como xuper-plugin con el token de
  `gh auth token --user xuper-plugin`. Nunca el `kino-author-key.pem` del repo.
- Kino descarta nodos fuera de su escala de tamaños/espaciados (`snap`, `sp` en `shell.js`) y tiene límite de
  profundidad 10; MegaVideo ya respeta eso: copiar sus nodos tal cual.
- Kino 0.9.98 (Redmi) tiene `kino.catalog.importFile`; versiones viejas usan la ruta manual (ya implementada en 0.1.4).
- Generador: Python 3 en `famili`, sin git. **Hacer copia `.bak` de cada archivo antes de editarlo.** El cron
  (`0 6,18 * * *`) corre `update_db.py`, que llama a `generate_db.py` y republica el release `catalog`.
- La clave del catálogo (`KAWAII_CATALOG_KEY`) no se imprime, no se commitea y no sale de `famili`/el vault.

## Enfoques considerados

1. **Copiar la UI de MegaVideo a Kawaii + archivo `home` del generador con tarjetas completas** — elegido. Da la
   pantalla idéntica y el Home instantáneo; el costo es tocar el generador.
2. Copiar solo la UI y armar el Top 10 con "Recientes" en el plugin — descartado: el Top 10 mentiría y el Home seguiría
   esperando la parte 0 del catálogo.
3. Librería de UI compartida entre plugins — descartado: no existe infraestructura para compartir y es otro proyecto.

El dueño eligió el 1 y pidió que el archivo del Home viva en `famili` para no esperar la descarga.

## Diseño

### A. Generador (`famili:~/kawaii-generator`)

**A1. Idiomas.** En `generate_db.py` el mapeo usa el valor de `PlayerEntity.language`, que en la base es `'0'|'1'|'2'`
(0 = Sub, 1 = Latino, 2 = Castellano, según el esquema de `DownloadedEpisodeEntity`). Mapear `{"0":"sub","1":"lat","2":"es"}`
además de los nombres actuales. Efecto: `e:` records con `lang` real y la columna `lang` del summary correcta.

**A2. Archivo `home`.** Nuevo asset `home.json.gz.enc` en el release `catalog`: JSON → gzip → AES-256-GCM con la misma
clave y el mismo formato que las partes (IV de 12 bytes aleatorio, tag al final). El `index-v2.json` lo nombra:

```json
"home": { "url": ".../home.json.gz.enc", "sha256": "<hex del cifrado>", "iv": "<hex>", "bytes": 41234, "at": 1765500000 }
```

Contenido descifrado:

```json
{
  "v": 1, "at": 1765500000,
  "rows": [
    { "id": "trend",     "title": "Top 10 de la semana", "titleEn": "This week's Top 10", "items": [ <card>, ... ] },
    { "id": "new",       "title": "Nuevos capítulos",    "titleEn": "New episodes",       "ref": "browse:new",       "items": [...] },
    { "id": "premieres", "title": "Estrenos",            "titleEn": "Premieres",          "ref": "browse:premieres", "items": [...] },
    { "id": "genre.accion", "title": "Acción", "titleEn": "Action", "ref": "browse:genre:accion", "items": [...] }
  ]
}
```

`<card>` = `{ "id": "<anime id>", "kind": "series"|"movie", "title", "year", "poster": "/x.jpg", "backdrop": "/y.jpg",
"genres": ["accion", ...], "langs": "LES" (letras presentes: L=lat, E=es, S=sub), "overview": "<≤300 chars>",
"badge"?: "Ep 12" }`. Rutas TMDB relativas como en los `t:` records (el plugin arma la URL con `img()`). Los slugs de
género son los 15 de `src/data/rows.js` (`GENRES`).

Reglas de las filas (llamada del diseñador; el dueño puede corregir):
- **trend (Top 10 de la semana)**: títulos con al menos un `EpisodeEntity.created_at` en los últimos 7 días, ordenados
  por `AnimeEntity.views` desc; si son menos de 10, se completa con los de más `views` de siempre. Exactamente 10.
  *Por qué no la resta real de vistas*: `views` no se actualiza nunca (el sync no lo trae: `update_db.py` lo inserta
  `None` y no lo actualiza en conflicto). Si el payload del sync trae un campo de vistas, se puede pasar a la resta de
  7 días guardando instantáneas; queda como mejora posterior.
- **new (Nuevos capítulos)**: 20 títulos por fecha de su episodio más reciente desc; `badge` = "Ep <número>" del último.
- **premieres (Estrenos)**: 20 títulos cuyo primer episodio se creó en los últimos 60 días, más nuevos primero; si son
  menos de 5, la fila no va.
- **genre.<slug>**: los 15 géneros, 20 títulos cada uno por `views` desc. Un género con menos de 5 títulos no va.
- Solo títulos con póster; el hero usa los que además tienen `backdrop`.

Tamaño esperado: ~360 tarjetas → ~40–70 KB gzip. Límite duro: 200 KB cifrado (si se pasa, recortar overview a 150 y
luego quitarlo de las filas de género).

**A3. Orden de las partes.** Los títulos que aparecen en el archivo `home` van primero en la parte 0 (luego el resto por
id desc, como hoy). Así, a los pocos segundos de abrir Kawaii por primera vez, cualquier tarjeta del Home ya tiene su
página y episodios completos.

**A4. Publicación.** `home.json.gz.enc` se sube con los demás assets en `publish_fixed` (la que se usa). `--dry-run`
escribe todo a un directorio local sin subir, para verificar.

**A6. Tipo película.** `records.py` pone `kind: "series"` a todo; la base tiene 226 `Movie` (y 1979 TV, 124 ONA,
32 OVA, 36 Special). `type == "Movie"` → `"movie"`, el resto `"series"`; igual en las tarjetas del archivo `home` y en la
columna `kind` del summary.

**A7. Filas por tipo en el archivo `home`** (para que Películas y Series se pinten al instante igual que Inicio): además
de las filas de Inicio, filas con id `kind.movie.*` y `kind.series.*`: `trend` (las 10 con más `views` de ese tipo,
"Populares"), `new` del tipo y hasta 6 géneros del tipo con ≥5 títulos. Llamada del diseñador.

**A5. Bug de `update_db.py`.** El upsert de `AnimeEntity` pasa `None` a columnas `NOT NULL` (`views`, `vote_average`,
`broadcast`) para títulos nuevos: SQLite falla con "NOT NULL constraint failed" y el cron se cae justo cuando hay
novedades. Usar `0` en el INSERT de un título nuevo (el `ON CONFLICT` sigue sin tocarlos).

### B. Plugin

**B1. Bajar el Home primero.** Al abrir la pantalla (y en `home()`): leer `index-v2.json` (ya se lee), si trae `home` y su
`sha256` difiere del guardado, bajarlo (timeout 4 s), verificar sha, descifrar con `catalogKey`, gunzip, validar forma
(filas con `id`/`title`/`items`, tarjetas con `id`/`title`/`poster`) y guardarlo en `kino.storage` (`kawaii:home`). Esto
pasa **antes** de importar partes y no depende de ellas. Fallo = se queda la copia anterior; sin copia, el Home de hoy
(filas desde el catálogo local) como respaldo.

**B2. Datos del Home** (`src/data/home.js`, modelo de MegaVideo `data/home.js`): `rows` del archivo `home` convertidas a
tarjetas de Kino (`card()` con `ref: "s:<id>"`, `img()` para póster w342 y backdrop w1280) + la fila **Seguir viendo**
desde el historial local + `fresh` (para el hero `NUEVO` si no hay `trend`) + `genre`/`lang` por tarjeta para la línea del
hero. Ids de fila mapeados a los que esperan los módulos de MegaVideo (`home.1` = trend, `home.4` = new, `home.5` =
premieres) o los módulos se ajustan a los ids nuevos: decisión del constructor, pero el orden y el aspecto finales deben
ser los de MegaVideo.

**B3. UI** — copiar de MegaVideo y adaptar: `ui/hero.js`, `ui/rows.js`, `ui/home.js`, `ui/tv.js`, `ui/section.js`,
`ui/menu.js`, `ui/brand.js`, `ui/art.js` (scrims y números), `ui/caps.js`/`ui/shell.js` (secciones del menú:
Inicio, Películas, Series, Explorar, Seguir viendo) y `explore.js`. Mood tiles = 6 géneros de anime con los colores de
MegaVideo: Acción, Comedia, Romance, Isekai, Fantasía, Misterio (llamada del diseñador). Textos en español con `textEn`.

**B4. Historial ("Seguir viendo").** Como MegaVideo (`noteSeen`): cuando `resolve` da un stream, guardar
`{id, kind, s, e, at}` (máx. el de MegaVideo `SEEN_MAX`) y mostrar la fila / hero `SIGUE VIENDO` con la insignia del
episodio.

**B5. Antes de que llegue el catálogo.** `details(ref)` de un título que aún no está en el catálogo local responde con la
tarjeta del archivo `home` (título, sinopsis, póster, portada, año, géneros). `episodes(ref)` en ese caso lanza
`kino.error("unavailable", …, { userMessage: "Preparando el catálogo, intenta en unos segundos." })`. Con A3 esto dura
segundos.

**B7. Mantener el catálogo al día** (llamada del diseñador). Hoy `step()` no vuelve a leer el índice después de la
primera importación, así que el Home (que cambia dos veces al día) mostraría títulos que el teléfono no tiene, y el
arreglo de idiomas no llegaría a quien ya importó. Regla nueva: al abrir la pantalla, si pasaron ≥12 h desde la última
lectura, leer `index-v2.json`; si su `head` cambió, bajar el `home` nuevo y reimportar las partes **en segundo plano,
sin borrar el catálogo actual** (las partes hacen upsert; `status().usable` sigue en true y el Home no vuelve a la
pantalla de progreso; la línea "Actualizando catálogo…" como en MegaVideo). Títulos que ya no están en la base: se
quitan al terminar la reimportación (los ids que no vinieron en ninguna parte). Para 0.1.4 esto fuerza una
reimportación la primera vez, que trae los idiomas y tipos corregidos. Costo: hasta ~2,5 MB cada 12 h por usuario; la
importación incremental (chunks) queda fuera de este trabajo.

**B6. Versión** 0.1.5, firmada con la clave de xuper-plugin, `validate` ✓, tests verdes.

### C. Verificación

- Tests unitarios: forma del archivo `home` (validación y rechazo de basura), datos del Home desde el archivo, hero
  (TENDENCIA/NUEVO/SIGUE VIENDO), Top 10 con exactamente 10, `details` con respaldo del archivo, historial.
- Generador: `--dry-run` en `famili`; revisar `home.json` descifrado (filas, tamaño, idiomas `sub/lat/es` en una parte).
- Emulador `kino_phone` con Kino debug: celular (`setprop debug.kino.ui phone`) y TV (sin el setprop el emulador es TV);
  capturas lado a lado con MegaVideo en ambos modos.
- Redmi (Kino 0.9.98 release): instalar 0.1.5 desde `main`, primera apertura en limpio: Home completo en ≤2 s antes de
  "Catálogo al día"; tocar una tarjeta del Top 10 en los primeros segundos; reproducir un episodio.
- Publicar el release del catálogo con el `home` **solo con aprobación del dueño** (reemplaza el release `catalog`).

### D. Orden de salida (llamada del diseñador)

1. A5 (bug del cron) se aplica de inmediato en `update_db.py` (con `.bak`): es un arreglo y no publica nada distinto.
2. A1–A4, A6, A7 se escriben en una copia (`generate_db_next.py`, `records_next.py`); el cron sigue usando los
   originales, así nada se publica sin aprobación. Se prueban con `--dry-run`.
3. Con aprobación del dueño: se renombran sobre los originales y se corre una publicación a mano. Es segura para 0.1.4
   (ignora `home`, no reimporta; el reordenamiento de A3 solo cambia qué títulos van en la parte 0).
4. Después, el plugin 0.1.5 a `main`.

## Lo que queda al constructor

- Mapeo exacto de ids de fila a los módulos copiados (B2), mientras el resultado sea el de MegaVideo.
- Qué `AnimeEntity.type` cuenta como película (`movie`) vs serie; hoy los `t:` ya traen `kind`: usar la misma regla.
- Detalles del cacheo de árboles (`sectionTree`) y del temporizador de carga, copiando MegaVideo.

## Avisos aparte (no se tocan sin pedirlo)

- El crontab de `famili` tiene `KAWAII_CATALOG_KEY` en texto plano; conviene que lo lea del `.env`.
