// Reading a document in the preview: a link in it followed to its place. Its own chunk,
// /sagebrush-latex-reader.js, fetched as the page opens a file (page.ts), beside the editor's module, which every
// latex_build of an agent fetches too and which has no room for it.
import type { Editor } from "./editor";

// ---- links to a place in the document (the contents, \ref, \cite, \hyperlink): the preview goes there itself. The page's
//      address isn't what finds it: in the pane's frame that address names the frame, not the file, and a fragment in it
//      read as another file opened (a click in the contents said "This file isn't here any more.")
/** The preview's links, till `signal`. `jumped`: one is followed, before the preview goes there (page.ts: an entry in the
 *  history, after the shown one noted where the preview is: its first chunk in sight and how far down that begins). */
export function links(E: Editor, jumped: (id: string) => void, signal: AbortSignal) {
  const { right, say } = E;
  const topOf = (e: Element) => e.getBoundingClientRect().top - right.getBoundingClientRect().top;
  // `e` kept `y` below the preview's top while what comes into sight above it is laid out at its own height, until the
  // person moves the preview, or for half a second
  let holding = 0;
  let pending: ResizeObserver | undefined;
  const cancel = () => { holding++; pending?.disconnect(); pending = undefined; };
  signal.addEventListener("abort", cancel);
  const holdAt = (e: Element, y: number) => {
    cancel();
    // A history move in Source has no preview geometry yet. Start the
    // settling interval only when it is visible, for the latest move.
    if (!right.clientHeight) {
      pending = new ResizeObserver(() => { if (right.clientHeight) holdAt(e, y); });
      pending.observe(right);
      return;
    }
    const n = holding, t = performance.now();
    const f = () => {
      if (n !== holding || signal.aborted || !e.isConnected || performance.now() - t > 500) return;
      const d = topOf(e) - y;
      if (Math.abs(d) >= 1) right.scrollTop += d;
      requestAnimationFrame(f);
    };
    f();
  };
  for (const e of ["wheel", "pointerdown", "touchstart", "keydown"]) right.addEventListener(e, cancel, { passive: true, signal });
  const jump = (id: string) => { const e = E.find(id); if (e) holdAt(e, 8); };
  const place = (): [number, number] | null => { const g = E.els(), top = right.getBoundingClientRect().top, k = g.findIndex((x) => x.getBoundingClientRect().bottom > top); return k < 0 ? null : [k, topOf(g[k])]; };
  let deadSaid = false; // (that a link led nowhere: no longer said once another is followed)
  const follow = (id: string) => {
    try { id = decodeURIComponent(id); } catch {}
    if (E.find(id)) { if (deadSaid) { deadSaid = false; say(""); } history.replaceState({ ...(history.state ?? {}), sbTexPlace: place() }, ""); jumped(id); jump(id); return; }
    deadSaid = true;
    const c = E.lastCheck(), cut = !!c && (c.outcome !== "ok" || c.problems.some((p: any) => p.kind === "toolong" || p.kind === "toolarge"));
    say(!E.posCurrent() ? "This link's place isn't in the preview yet: try again when it has caught up." : cut ? "This link goes to a part of the document that the preview doesn't show." : "This link goes nowhere: the document doesn't have the place it names.");
  };
  return {
    jump, follow,
    /** Back or Forward came to an entry of this file: where the preview was then, or the place its address names. */
    landed() {
      const at = history.state?.sbTexPlace, g = Array.isArray(at) ? E.els()[at[0]] : null;
      if (g) holdAt(g, at[1]);
      else if (!at && location.hash) { let id = location.hash.slice(1); try { id = decodeURIComponent(id); } catch {} jump(id); }
    },
  };
}
