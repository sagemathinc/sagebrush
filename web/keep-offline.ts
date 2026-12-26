// A page works offline after a first visit: the site's service worker (web/sw.js) keeps it, with all it is made of, of one
// build; the notebook page has had it do so for itself. The page asks for it by itself, since on that first visit nothing
// of it went through the worker. Once it has loaded, so nothing the person waits for is later.

/** What is to be kept once there is a worker to do it. Written down as it's opened, for its frame, or its tab, may be closed
 * before that: whichever page of the site is open then says it, else the next one. */
const WAIT = "sb-keep-offline";
const waiting = (): string[] => { try { const l = JSON.parse(localStorage.getItem(WAIT) ?? "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
/** What is written down told to the service worker: now, once there is one, and as another page of the site (a frame of this
 * one, a second tab) writes more down. */
export function tellWaiting(sw: ServiceWorkerContainer) {
  const tell = () => {
    if (!sw.controller) return;
    for (const p of waiting()) sw.controller.postMessage({ keepPage: p });
    try { localStorage.removeItem(WAIT); } catch {}
  };
  // (a first visit: it takes the page over a moment later; and a newer one keeps its own)
  sw.addEventListener("controllerchange", tell);
  addEventListener("storage", (e) => { if (e.key === WAIT && e.newValue) setTimeout(tell, 1500); });
  tell();
}
/** The service worker told that `path` (one of web/build.ts's PAGES) is one to keep; and started, but for `start` false: a
 * script that other pages load leaves that to them. */
export function keepOffline(path: string, start = true) {
  let sw: ServiceWorkerContainer | undefined;
  try { sw = navigator.serviceWorker; } catch { return; }
  // (on a site only: at 127.0.0.1 a program of this computer serves the page, with or without a network; nor in the
  //  desktop app, which has its files)
  if (!sw || "__TAURI_INTERNALS__" in window || "__TAURI__" in window || !(location.protocol === "https:" || location.hostname === "localhost")) return;
  // (also with a worker there: it may have come after this page was asked for, and the page may be closed at once)
  try { localStorage.setItem(WAIT, JSON.stringify([...new Set([...waiting(), path])])); } catch {}
  const go = () => setTimeout(() => {
    const told = () => { sw.controller?.postMessage({ keepPage: path }); tellWaiting(sw); };
    if (start) sw.register("/sw.js").then(told, (e) => console.warn("service worker:", e));
    else told();
  }, 1500);
  if (document.readyState === "complete") go(); else addEventListener("load", go, { once: true });
}
