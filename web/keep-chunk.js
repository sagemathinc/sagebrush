// A file of the site that a page uses, Plotly's or the PDF preview's, is kept by the service worker as it passes through it
// (web/sw.js, ONCE).  One asked for before it controls the page (a first visit) goes past it: it is told the name once it
// does, as web/notebook/worker-kernel.js does with the library's chunks (that file imports nothing, so it has its own).
/** Called before `names` are asked for; what it returns is called once they were used. */
export function keepChunks(...names) {
  let sw;
  // (reading it throws in an opaque origin: a sandboxed frame)
  try { sw = navigator.serviceWorker; } catch {}
  if (!sw || sw.controller) return () => {};
  return () => {
    const tell = () => sw.controller?.postMessage({ keep: names });
    if (sw.controller) tell();
    else sw.addEventListener("controllerchange", tell, { once: true });
  };
}
