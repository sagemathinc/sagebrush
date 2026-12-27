// A newer build of this page (the prototype's page-version.ts; William, Dec 19: "Please a UI indicator about this too.
// Maybe a subtle hint on the left panel toggle, since that's the stable element on the page (always visible)").
// - web/build.ts stamps each build: __SB_PAGE_BUILD__ in agents.js (the page's own files' content hash), and the same id
//   in build.json beside it. Without the define (another build), the check is off.
// - The page fetches build.json (no cache) a minute after load, every 2 minutes while visible, and when the tab comes
//   back. A different id puts `page-stale` on <body>: a small dot on every side-panel toggle, the toggles' tooltip says
//   so, and a "Reload" button appears beside the brand. Nothing reloads by itself (a chat or an edit may be in
//   progress).
// - window.__sbPageBuild is this page's id, so tests can prove which build they are running.
declare const __SB_PAGE_BUILD__: string | undefined;

const BUILD: string | null = typeof __SB_PAGE_BUILD__ === "string" ? __SB_PAGE_BUILD__ : null;
const NOTE = "A newer version of this page is ready: reload to use it";

export function pageBuild(): string | null { return BUILD; }

/** A side-panel toggle's tooltip says so too, once a newer build is ready (one drawn since then, as it's drawn: pane.ts). */
export function noteStale(b: HTMLElement) {
  if (!document.body.classList.contains("page-stale")) return;
  if (!b.dataset.titleBefore) b.dataset.titleBefore = b.title;
  b.title = `${b.dataset.titleBefore ? b.dataset.titleBefore + "\n" : ""}${NOTE}`;
}

/** Mark the page stale: the dot (CSS on body.page-stale), the toggles' tooltip, and the Reload button. `leave`: what was
 *  typed is saved first; what can't be, the browser asks about as the page goes. */
function markStale(newer: string, leave: () => Promise<unknown>) {
  if (document.body.classList.contains("page-stale")) return;
  document.body.classList.add("page-stale");
  document.body.dataset.pageNewer = newer;
  for (const b of document.querySelectorAll<HTMLElement>(".sb-side-toggle")) noteStale(b);
  const r = document.getElementById("page-reload") as HTMLButtonElement | null;
  if (r) { r.hidden = false; r.title = NOTE; r.onclick = () => { r.disabled = true; void leave().catch(() => {}).then(() => { r.disabled = false; location.reload(); }); }; }
}

export function watchPageBuild(o: { leave?: () => Promise<unknown>; url?: string; firstMs?: number; everyMs?: number } = {}) {
  (window as any).__sbPageBuild = BUILD;
  if (!BUILD) return;
  const url = o.url ?? new URL("build.json", import.meta.url).href;
  let busy = false, last = 0;
  const check = async () => {
    if (busy || document.body.classList.contains("page-stale")) return;
    busy = true; last = Date.now();
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) return;
      const j = await r.json();
      if (typeof j?.build === "string" && j.build && j.build !== BUILD) markStale(j.build, o.leave ?? (async () => {}));
    } catch { /* offline, or no build.json: say nothing */ } finally { busy = false; }
  };
  (window as any).__sbCheckPageBuild = check;   // (tests: check now instead of waiting a minute)
  setTimeout(check, o.firstMs ?? 60_000);
  setInterval(() => { if (document.visibilityState === "visible") check(); }, o.everyMs ?? 120_000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - last > 15_000) check(); });
}
