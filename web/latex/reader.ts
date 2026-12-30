// Reading a document in the preview: a link in it followed to its place. Its own chunk, /sagebrush-latex-reader.js, fetched
// as the page opens a file (page.ts), beside the editor's module, which every latex_build of an agent fetches too.
import type { Editor } from "./editor";

/** The preview's links to a place in the document (the contents, \ref, \cite, \hyperlink), till `signal`: the preview goes
 *  there itself. `jumped`: one is followed, before the preview goes there (page.ts: an entry in the history). What is given
 *  back: go to the element with an id; where the preview is, as its first group in sight and how far down that begins; and
 *  there again. */
export function links(E: Editor, jumped: (id: string) => void, signal: AbortSignal) {
  const { right, preview, say } = E;
  const topOf = (e: Element) => e.getBoundingClientRect().top - right.getBoundingClientRect().top;
  // `e` kept `y` below the preview's top while what comes into sight above it is laid out at its own height, until the
  // person moves the preview, or for half a second
  let holding = 0;
  const holdAt = (e: Element, y: number) => {
    const n = ++holding, t = performance.now();
    const f = () => {
      if (n !== holding || signal.aborted || !e.isConnected || performance.now() - t > 500) return;
      const d = topOf(e) - y;
      if (Math.abs(d) >= 1) right.scrollTop += d;
      requestAnimationFrame(f);
    };
    f();
  };
  for (const e of ["wheel", "pointerdown", "touchstart", "keydown"]) right.addEventListener(e, () => { holding++; }, { passive: true, signal });
  const jump = (id: string) => { const e = E.find(id); if (e) holdAt(e, 8); };
  // (that a link led nowhere: no longer said once another is followed; what else is said since stays)
  let dead = "";
  const undead = () => { if (dead && right.closest(".tex-page")?.querySelector(".tex-status")?.textContent === dead) say(""); dead = ""; };
  const onLink = (ev: MouseEvent) => {
    const a = (ev.target as Element).closest?.("a[href^='#']");
    if (!a || ev.button > 1) return;
    // (nor in a new tab: the document is only here)
    ev.preventDefault();
    let id = a.getAttribute("href")!.slice(1);
    try { id = decodeURIComponent(id); } catch {}
    if (E.find(id)) { undead(); jumped(id); jump(id); return; }
    const c = E.lastCheck(), cut = !!c && (c.outcome !== "ok" || c.problems.some((p: any) => p.kind === "toolong"));
    say(dead = !E.posCurrent() ? "This link's place isn't in the preview yet: try again when it has caught up." : cut ? "This link goes to a part of the document that the preview doesn't show." : "This link goes nowhere: the document doesn't have the place it names.");
  };
  preview.addEventListener("click", onLink, { signal }); preview.addEventListener("auxclick", onLink, { signal });
  return {
    jump,
    place: (): [number, number] | null => { const g = E.els(), k = g.findIndex((x) => topOf(x) + x.offsetHeight > 0); return k < 0 ? null : [k, topOf(g[k])]; },
    goPlace: ([k, y]: [number, number]) => { const g = E.els()[k]; if (g) holdAt(g, y); },
  };
}
