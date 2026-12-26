// A page works offline after a first visit: the site's service worker (web/sw.js) keeps it, with all it is made of, of one
// build; the notebook page has had it do so for itself. The page asks for it by itself, since on that first visit nothing
// of it went through the worker. Once it has loaded, so nothing the person waits for is later.

/** The service worker told that `path` (one of web/build.ts's PAGES) is one to keep; and started, but for `start` false: a
 * script that other pages load leaves that to them. */
export function keepOffline(path: string, start = true) {
  let sw: ServiceWorkerContainer | undefined;
  try { sw = navigator.serviceWorker; } catch { return; }
  // (on a site only: at 127.0.0.1 a program of this computer serves the page, with or without a network; nor in the
  //  desktop app, which has its files)
  if (!sw || "__TAURI_INTERNALS__" in window || "__TAURI__" in window || !(location.protocol === "https:" || location.hostname === "localhost")) return;
  const tell = () => sw.controller?.postMessage({ keepPage: path });
  const go = () => setTimeout(() => {
    // (a first visit: it takes the page over a moment later; and a newer one keeps its own)
    sw.addEventListener("controllerchange", tell);
    if (start) sw.register("/sw.js").then(tell, (e) => console.warn("service worker:", e));
    else tell();
  }, 1500);
  if (document.readyState === "complete") go(); else addEventListener("load", go, { once: true });
}
