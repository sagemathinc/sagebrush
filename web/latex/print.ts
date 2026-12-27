// Printing the preview, or saving it as a PDF: the document alone, all of it. In the chunk that draws the preview
// (drawn.ts), so it is there as soon as there is something to print.

/** `whole`: all of a long document drawn, until the function it gives back is called (drawn.ts); `long`: part of it isn't. */
export function printing(whole: (now?: boolean) => Promise<() => void>, long: () => boolean) {
  // (here, not as this file loads: the page's own module takes a constant from drawn.ts, and would have all of this with it)
  if (!document.getElementById("sb-tex-print")) document.head.append(Object.assign(document.createElement("style"), { id: "sb-tex-print", textContent: PRINT_CSS }));
  const layout = (on: boolean) => { document.documentElement.classList.toggle("tex-print", on); slidePages(on); };
  let all: Promise<() => void> | null = null;
  return {
    /** In its print layout, for a browser an agent drives, whose own print-to-PDF then makes the file; false puts it back. */
    printMode(on: boolean) { const was = all; all = on ? whole(true) : null; void was?.then((done) => done()); layout(on); },
    /** The browser's dialog, with "Save as PDF": at once, or, of a long document, once all of it is drawn. */
    async print(say: (t: string) => void) {
      let waited = false, drawn: (() => void) | null = null;
      if (long()) {
        const t = setTimeout(() => { waited = true; say("Preparing all the pages…"); }, 300);
        drawn = await whole(); clearTimeout(t);
      }
      layout(true);
      let over = false;
      const done = () => { if (over) return; over = true; layout(false); drawn?.(); if (waited) say(""); };
      window.addEventListener("afterprint", done, { once: true });
      try { window.print(); } finally { setTimeout(() => { if (document.documentElement.classList.contains("tex-print")) done(); }, 0); }
    },
  };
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
