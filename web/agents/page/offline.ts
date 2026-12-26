// The page works offline after a first visit: the site's service worker (web/sw.js) keeps it, its scripts and the notebook
// it opens beside a chat, all of one build; the notebook page has had it do so for itself. Asked for once the page has
// loaded, so nothing the person waits for is later.

/** The service worker started, and told that this page is one to keep. */
export function keepOffline() {
  let sw: ServiceWorkerContainer | undefined;
  try { sw = navigator.serviceWorker; } catch { return; }
  // (on a site only: at 127.0.0.1 a program of this computer serves the page, with or without a network; nor in the
  //  desktop app, which has its files)
  if (!sw || "__TAURI_INTERNALS__" in window || "__TAURI__" in window || !(location.protocol === "https:" || location.hostname === "localhost")) return;
  const tell = () => sw.controller?.postMessage({ keepPage: "/agents/" });
  const start = () => setTimeout(() => {
    // (a first visit: it takes the page over a moment later; and a newer one keeps its own)
    sw.addEventListener("controllerchange", tell);
    sw.register("/sw.js").then(tell, (e) => console.warn("service worker:", e));
  }, 1500);
  if (document.readyState === "complete") start(); else addEventListener("load", start, { once: true });
}
