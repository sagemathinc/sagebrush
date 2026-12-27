// Reading a document in the preview: a link in it followed to its place, and the document printed. Its own chunk,
// /sagebrush-latex-reader.js, fetched as the page opens a file (page.ts), beside the editor's module, which every
// latex_build of an agent fetches too and which has no room for it.
import type { Editor } from "./editor";

// ---- links to a place in the document (the contents, \ref, \cite, \hyperlink): the preview goes there itself. The page's
//      address isn't what finds it: in the pane's frame that address names the frame, not the file, and a fragment in it
//      read as another file opened (a click in the contents said "This file isn't here any more.")
/** The preview's links, till `signal`. `jumped`: one is followed, before the preview goes there (page.ts: an entry in the
 *  history). What is given back: go to the element with an id; where the preview is, as its first chunk in sight and how far
 *  down that begins; and there again. */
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
  let all: Promise<() => void> | null = null;
  let deadSaid = false; // (that a link led nowhere: no longer said once another is followed)
  const onLink = (ev: MouseEvent) => {
    const a = (ev.target as Element).closest?.("a[href^='#']");
    if (!a || ev.button > 1) return;
    // (nor in a new tab: the document is only here)
    ev.preventDefault();
    let id = a.getAttribute("href")!.slice(1);
    try { id = decodeURIComponent(id); } catch {}
    if (E.find(id)) { if (deadSaid) { deadSaid = false; say(""); } jumped(id); jump(id); return; }
    deadSaid = true;
    const c = E.lastCheck(), cut = !!c && c.outcome !== "ok";
    say(!E.posCurrent() ? "This link's place isn't in the preview yet: try again when it has caught up." : cut ? "This link goes to a part of the document that the preview doesn't show." : "This link goes nowhere: the document doesn't have the place it names.");
  };
  preview.addEventListener("click", onLink, { signal }); preview.addEventListener("auxclick", onLink, { signal });
  return {
    jump, print: () => void printPreview(say, E),
    /** In its print layout, for a browser an agent drives, whose own print-to-PDF then makes the file; false puts it back. */
    printMode: (on: boolean) => { if (on) all ??= E.whole(true); else { void all?.then((done) => done()); all = null; } printMode(on); },
    place: (): [number, number] | null => { const g = E.els(), y = right.getBoundingClientRect().top, k = g.findIndex((x) => x.getBoundingClientRect().bottom > y); return k < 0 ? null : [k, topOf(g[k])]; },
    goPlace: ([k, y]: [number, number]) => { const g = E.at(k); if (g) holdAt(g, y); },
  };
}

// ---- printing
/** The print layout on, or off. */
export function printMode(on: boolean) { document.documentElement.classList.toggle("tex-print", on); slidePages(on); }

/** The preview printed alone (PRINT_CSS, while <html> has tex-print): the browser's dialog, with "Save as PDF". */
export async function printPreview(say?: (t: string) => void, E?: Editor | null) {
  // (a long document drawn whole first: drawn.ts)
  let waited = false;
  const t = setTimeout(() => { waited = true; say?.("Preparing all the pages…"); }, 300), drawn = E?.long() ? await E.whole() : null;
  clearTimeout(t);
  const html = document.documentElement;
  html.classList.add("tex-print");
  slidePages(true);
  const done = () => { html.classList.remove("tex-print"); slidePages(false); if (drawn) { drawn(); if (waited) say?.(""); } };
  window.addEventListener("afterprint", done, { once: true });
  try { window.print(); } finally { setTimeout(() => { if (html.classList.contains("tex-print")) done(); }, 0); }
}

/** A beamer document printed as beamer makes its PDF: one slide a page, the page the class's own paper (beamer.mjs
 * slideStyle's aspect-ratio, in mm: 128 x 96 mm, 160 x 90 mm for aspectratio=169, ...), no margins, while it prints;
 * any other document keeps PRINT_CSS's page. */
function slidePages(on: boolean) {
  const id = "sb-tex-slide-page";
  document.getElementById(id)?.remove();
  if (!on) return;
  const s = document.querySelector(".tex-page .tex-preview section.slide");
  const m = /aspect-ratio:\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/.exec(s?.getAttribute("style") ?? "");
  if (!m) return;
  const st = document.createElement("style");
  st.id = id;
  st.textContent = `@page { size: ${m[1]}mm ${m[2]}mm; margin: 0; }`;
  document.head.appendChild(st);
}

/** The print layout, only while <html> has tex-print: the rendered preview alone (no editor, header, banner, comments'
 * margin or file browser), on the page's own margins, with breaks kept off headings, math, floats and tables. */
export const PRINT_CSS = `
@media print {
  @page { margin: 18mm 16mm; }
  html.tex-print body > :not(:has(.tex-page)) { display: none !important; }
  html.tex-print body { background: #fff !important; }
  html.tex-print .tex-page { position: static !important; display: block !important; inset: auto !important; left: 0 !important; background: #fff !important; z-index: auto; }
  html.tex-print .tex-page > :not(.tex-main), html.tex-print .tex-left, html.tex-print .tex-right > :not(.tex-preview), html.tex-print .tex-filemenu { display: none !important; }
  html.tex-print .tex-page .tex-main, html.tex-print .tex-page .tex-right { display: block !important; overflow: visible !important; background: none !important; padding: 0 !important; border: 0 !important; }
  html.tex-print .tex-page .page { max-width: none !important; margin: 0 !important; padding: 0 !important; box-shadow: none !important; zoom: 1 !important; }
  html.tex-print .tex-preview .pc { content-visibility: visible !important; contain-intrinsic-size: none !important; }
  html.tex-print .tex-preview .ch.sync-flash { outline: none !important; }
  html.tex-print .tex-preview h1, html.tex-print .tex-preview h2, html.tex-print .tex-preview h3, html.tex-print .tex-preview h4 { break-after: avoid; page-break-after: avoid; }
  html.tex-print .tex-preview .dmath, html.tex-print .tex-preview .float, html.tex-print .tex-preview .algorithm, html.tex-print .tex-preview table.tabular, html.tex-print .tex-preview img.graphic, html.tex-print .tex-preview .titleblock, html.tex-print .tex-preview .thmhead { break-inside: avoid; page-break-inside: avoid; }
  html.tex-print .tex-preview .dmath { overflow: visible !important; }
  html.tex-print .tex-preview h1.chapter, html.tex-print .tex-preview h1.part { break-before: page; }
  html.tex-print .tex-preview section.slide { break-before: page; break-inside: avoid; margin: 0 !important; border: 0 !important; box-shadow: none !important; }
  html.tex-print .tex-preview header.slide-title { display: block !important; }
}
`;

if (!document.getElementById("sb-tex-print")) document.head.append(Object.assign(document.createElement("style"), { id: "sb-tex-print", textContent: PRINT_CSS }));
