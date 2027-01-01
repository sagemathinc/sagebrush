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
/** The commit a build is made from: its id, its time, and whether the files were changed since. JSON; "" where the build didn't know. */
declare const __SB_PAGE_FROM__: string | undefined;
export type From = { commit: string; at: string; changed?: boolean } | null;
export function fromOf(x: unknown): From {
  const o = x as { commit?: unknown; at?: unknown; changed?: unknown } | null;
  return o && typeof o === "object" && typeof o.commit === "string" && /^[0-9a-f]{40}$/.test(o.commit) && typeof o.at === "string" && !Number.isNaN(Date.parse(o.at)) ? { commit: o.commit, at: o.at, ...(o.changed === true ? { changed: true } : {}) } : null;
}
/** …this page's. (about.ts) */
export function pageFrom(): From { try { return fromOf(JSON.parse(typeof __SB_PAGE_FROM__ === "string" ? __SB_PAGE_FROM__ : "")); } catch { return null; } }
/** What the site has now: its page's build and what that is made from. null: it can't be read. */
export async function readFrom(): Promise<{ build: string; from: From } | null> {
  try {
    const r = await fetch(new URL("build.json", import.meta.url), { cache: "no-store" }), j = r.ok ? await r.json() : null;
    return typeof j?.build === "string" && j.build ? { build: j.build, from: fromOf(j) } : null;
  } catch { return null; }
}

const BUILD: string | null = typeof __SB_PAGE_BUILD__ === "string" ? __SB_PAGE_BUILD__ : null;
const NOTE = "A newer version of this page is ready: reload to use it";

export function pageBuild(): string | null { return BUILD; }

/** A side-panel toggle's tooltip says so too, once a newer build is ready (one drawn since then, as it's drawn: pane.ts). */
export function noteStale(b: HTMLElement) {
  if (!document.body.classList.contains("page-stale")) return;
  if (!b.dataset.titleBefore) b.dataset.titleBefore = b.title;
  b.title = `${b.dataset.titleBefore ? b.dataset.titleBefore + "\n" : ""}${NOTE}`;
}

/** Loads the page again as its Reload does: once what is open is saved, else the page stays and says why. Resolves only if
 *  it stays. */
export let reloadPage: () => Promise<unknown> = async () => location.reload();
/** Mark the page stale: the dot (CSS on body.page-stale), the toggles' tooltip, and the Reload button. `reload`: ends
 *  only if the page stays. */
function markStale(newer: string, reload: () => Promise<unknown>) {
  if (document.body.classList.contains("page-stale")) return;
  document.body.classList.add("page-stale");
  document.body.dataset.pageNewer = newer;
  for (const b of document.querySelectorAll<HTMLElement>(".sb-side-toggle")) noteStale(b);
  const r = document.getElementById("page-reload") as HTMLButtonElement | null;
  if (r) { r.hidden = false; r.title = NOTE; r.onclick = () => { r.disabled = true; void reload().catch(() => {}).then(() => { r.disabled = false; }); }; }
}

export function watchPageBuild(o: { reload?: () => Promise<unknown>; url?: string; firstMs?: number; everyMs?: number } = {}) {
  (window as any).__sbPageBuild = BUILD;
  if (!BUILD) return;
  if (o.reload) reloadPage = o.reload;
  const url = o.url ?? new URL("build.json", import.meta.url).href;
  let busy = false, last = 0;
  const check = async () => {
    if (busy || document.body.classList.contains("page-stale")) return;
    busy = true; last = Date.now();
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) return;
      const j = await r.json();
      if (typeof j?.build === "string" && j.build && j.build !== BUILD) markStale(j.build, reloadPage);
    } catch { /* offline, or no build.json: say nothing */ } finally { busy = false; }
  };
  (window as any).__sbCheckPageBuild = check;   // (tests: check now instead of waiting a minute)
  setTimeout(check, o.firstMs ?? 60_000);
  setInterval(() => { if (document.visibilityState === "visible") check(); }, o.everyMs ?? 120_000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - last > 15_000) check(); });
}
