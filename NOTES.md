# Notas

- Plantilla: kinotvapp/kino-plugin-archive (sdk/, contract.json, kino.d.ts). Código en src/, `npm run build` genera plugin.js.
- Catálogo: src/catalog/sync.js lee `index-v2.json` del release `catalog`. Con Kino 0.9.97+ importa cada parte con
  `kino.catalog.importFile`; en un Kino anterior (todos los publicados hoy) baja, verifica, descifra e inserta cada parte él
  mismo, por tramos de ≤12 s por paso. src/catalog/records.js documenta el formato de los registros (lo usa el generador).
- Reproducción: los episodios son páginas embed. resolve() las pasa por el resolutor instalado (`consumes` por rol
  "resolver"; `bundles` instala xuper-plugin/kino-plugin-kino-resolver junto con Kawaii) y ofrece los demás servidores
  del mismo idioma como copias perezosas (`:alt<n>`, n = índice + 1 en la lista ordenada). Sin resolutor devuelve `embed`.
- Firma: Kino fija la clave del autor en la primera instalación. Firmar SIEMPRE con la misma clave que la versión publicada
  (`node sdk/seal.mjs --sign --repo xuper-plugin/kino-plugin-kawaii --key <pem>`), o Kino rechaza la actualización.
- Probar en el emulador (Kino debug): `adb shell setprop debug.kino.ui phone` para la UI de celular, y el sideload de
  `com.arkiv.player.debug.PluginSideloadProbe` (ver kino-app/app/src/debug) para instalar la copia local sin publicar.
