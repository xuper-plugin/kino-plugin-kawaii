// Kawaii's welcome (as MegaVideo's): an invitation to support the server (Ko-fi or Cafecito), voluntary: no payment is required.
// The first visit shows it once; "Ingresar" stores kino.storage "supporter" = { at } and opens Kawaii.
export const KOFI = "https://ko-fi.com/xuperplugins";
export const CAFECITO = "https://cafecito.app/xuperpluginx";
export const BLOCKED = { es: "Abre Kawaii Animes desde el menú de Kino para empezar.", en: "Open Kawaii Animes from Kino's menu to start." };

/** The app's language is Spanish (anything but English). */
export const isEs = () => { try { return !/^en/i.test(String(kino.lang || "")); } catch { return true; } };
/** Whether the person already went past the welcome. */
export const isSupporter = () => { try { return !!kino.storage.get("supporter"); } catch { return false; } };
export const enter = () => kino.storage.set("supporter", JSON.stringify({ at: Date.now() }));

const T = {
  es: {
    title: "Kawaii Animes es especial",
    body: "A diferencia de otros plugins, Kawaii Animes funciona con un servidor propio que busca, revisa y mantiene al día miles de animes y sus capítulos para que siempre encuentres un servidor que cargue. Ese servidor cuesta dinero cada mes.",
    pitch: "Apoyar es voluntario: si Kawaii te sirve, con lo que quieras, desde 1 dólar, nos ayudas a mantenerlo vivo para ti y para todos.",
    support: "¿Quieres apoyar?",
    kofi: "☕ Apoyar en Ko-fi", cafecito: "☕ Apoyar en Cafecito", scan: "O escanea el código con tu celular:",
    enter: "Ingresar", enterHint: "Puedes entrar ahora, apoyes o no.",
  },
  en: {
    title: "Kawaii Animes is special",
    body: "Unlike other plugins, Kawaii Animes runs on its own server that searches, checks and keeps thousands of anime and their episodes up to date so you can always find a server that loads. That server costs money every month.",
    pitch: "Support is voluntary: if Kawaii is useful to you, any amount from 1 dollar helps keep it alive for you and everyone.",
    support: "Want to support?",
    kofi: "☕ Support on Ko-fi", cafecito: "☕ Support on Cafecito", scan: "Or scan the code with your phone:",
    enter: "Enter", enterHint: "You can come in now, whether you support or not.",
  },
};

/** The welcome screen (pure view): phone and TV, D-pad friendly (every action is a button; the page scrolls). */
export function paywallView(ctx) {
  const tv = ctx && ctx.device === "tv";
  const w = isEs() ? T.es : T.en;
  // TV: no Ko-fi/Cafecito buttons (links do not open there); the text, "Ingresar" on top (focused) and the QR codes for the phone
  const tvKids = [
    { type: "Text", key: "pwSupport", style: "h4", bold: true, textAlign: "center", text: T.es.support, textEn: T.en.support },
    { type: "Text", key: "pwPitch", style: "p", textAlign: "center", text: T.es.pitch, textEn: T.en.pitch },
    { type: "ElevatedButton", key: "pwEnter", autofocus: true, labelText: T.es.enter, labelTextEn: T.en.enter, onPressed: "pwEnter" },
    { type: "Text", key: "pwScan", style: "caption", color: "muted", textAlign: "center", text: w.scan },
    { type: "Row", key: "pwQrs", mainAxisAlignment: "center", gap: 24, children: [
      { type: "Column", key: "pwQrK", crossAxisAlignment: "center", gap: 4, children: [
        { type: "QrImage", key: "pwQr", value: KOFI, size: "medium" },
        { type: "Text", key: "pwUrl", style: "caption", color: "muted", text: "Ko-fi" }] },
      { type: "Column", key: "pwQrC", crossAxisAlignment: "center", gap: 4, children: [
        { type: "QrImage", key: "pwQr2", value: CAFECITO, size: "medium" },
        { type: "Text", key: "pwUrl2", style: "caption", color: "muted", text: "Cafecito" }] }] },
  ];
  const children = [
    { type: "Text", key: "pwMark", style: "h3", bold: true, color: "primary", textAlign: "center", text: "KAWAII", textEn: "KAWAII" },
    { type: "Text", key: "pwTitle", style: "h2", bold: true, textAlign: "center", text: T.es.title, textEn: T.en.title },
    { type: "Text", key: "pwBody", style: "p", textAlign: "center", text: T.es.body, textEn: T.en.body },
    { type: "Card", key: "pwSupportCard", variant: "outlined", children: [{ type: "Column", key: "pwSupportIn", padding: 16, gap: 12, crossAxisAlignment: "center", children: [
      { type: "Text", key: "pwSupport", style: "h4", bold: true, textAlign: "center", text: T.es.support, textEn: T.en.support },
      { type: "Text", key: "pwPitch", style: "p", textAlign: "center", text: T.es.pitch, textEn: T.en.pitch },
      { type: "ElevatedButton", key: "pwKofi", labelText: T.es.kofi, labelTextEn: T.en.kofi, onPressed: "pwKofi" },
      { type: "ElevatedButton", key: "pwCafecito", labelText: T.es.cafecito, labelTextEn: T.en.cafecito, onPressed: "pwCafecito" },
    ] }] },
    { type: "ElevatedButton", key: "pwEnter", labelText: T.es.enter, labelTextEn: T.en.enter, onPressed: "pwEnter" },
    { type: "Text", key: "pwEnterHint", style: "caption", color: "muted", textAlign: "center", text: T.es.enterHint, textEn: T.en.enterHint },
  ];
  return { type: "Scaffold",
    appBar: { type: "AppBar", title: "Kawaii Animes", mergeWithKinoBar: true, dense: true,
      leading: { type: "IconButton", icon: "close", onPressed: "close_screen", labelText: "Cerrar", labelTextEn: "Close" } },
    body: { type: "SingleChildScrollView", key: "paywall", children: [{ type: "Column", key: "pwCol", crossAxisAlignment: "center", padding: 24, gap: 16, children: tv ? tvKids : children }] } };
}
