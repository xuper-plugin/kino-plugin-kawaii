# Notas

- Plantilla: kinotvapp/kino-plugin-archive (sdk/, contract.json, kino.d.ts). Layout calcado de Megavideo (src/ui, src/data, src/std, src/catalog).
- Manifest: sin "telemetry"/"consumes"/"recommends"/byteSource/homeWidget (no aplican). setup sin inputs. settings solo indexStatus (sin audio). secrets.constKey.seal = placeholder invalido "TODO-SEAL-constKey": sellar con node sdk/seal.mjs; luego firmar (--sign --repo kinotvapp/kino-plugin-kawaii).
- Los stubs de src/ui, src/data, src/std aun no los importa plugin.js.
- Sin commit/push.
