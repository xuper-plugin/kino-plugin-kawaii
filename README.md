# Kawaii Animes

<img src="previews/1.jpg" width="280" alt="Kawaii Animes en Kino">

Plugin de [Kino](https://kinotvapp.github.io/kino-plugins/) con un catálogo de anime en latino, castellano y subtitulado.

## Qué trae

- **Pantalla propia** con Inicio, Películas, Series, Explorar (para filtrar) y Seguir viendo.
- **El catálogo queda en tu aparato:** se descarga la primera vez, y por eso buscar es rápido. Después el plugin revisa solo si hay uno más
  nuevo. La búsqueda se activa cuando termina la primera descarga.
- **Varios servidores por episodio** en el menú **Servidor**.

## Instalar

En Kino toca **Plugins ▸ Agregar plugins** y busca «Kawaii Animes», o toca **+** y pega la dirección de este repositorio. En la TV, la tienda está en
**Ajustes ▸ Plugins**.

Kino instala junto con él [Kino Resolver](https://github.com/xuper-plugin/kino-plugin-kino-resolver), que abre los servidores de video. Necesita Kino 0.9.96 o más nuevo.

Al instalar, Kino muestra en rojo que puede reproducir video desde cualquier servidor que indique.

## Desarrollo

El código está en `src/` y `npm run build` lo empaqueta en `plugin.js`. `npm test` corre las pruebas y `node sdk/validate.mjs .` revisa el
manifiesto.

El catálogo viene cifrado con una clave sellada para este repositorio: el plugin solo funciona instalado desde aquí.

No es un plugin oficial ni aloja video. Licencia Apache-2.0 (ver `LICENSE` y `NOTICE`).
