// A document's pages, as latex_build (tools.ts) and `sagebrush latex render` (src/latex-cli.ts) count and shoot them:
// the preview is one tall page, so it is cut at each page break the renderer marks (\newpage, \clearpage: its
// .newpage element, render.mjs NEWPAGE) in the document's own flow, and each part between breaks is cut again into
// pages up to the page height, ending at a line bottom when possible. A part or a piece with nothing drawn in it
// (a \vspace, a break at the start or the end, two in a row) is no page: TeX drops the space at a page break and
// makes no empty page.
// Both functions are self-contained (no imports, no closure), so the CLI sends their source to the browser as it is.

/** A drawn vertical extent [top, bottom]; solid (a picture, a rule, a box, a float) when its third is true. */
export type Ink = [number, number, boolean?];
/** The page breaks and the drawn parts of a rendered `.page`, in pixels from its top: `cuts` ([end of the page before,
 * start of the next], margins included), `ink` (the vertical extents of its text and pictures), `lines` (text bottoms in order)
 * and its height `h`.
 * A break inside a box TeX doesn't split (a minipage, a \parbox, a float, a table, a box) doesn't cut the document. */
export function measurePage(page: Element): { h: number; cuts: [number, number][]; ink: Ink[]; lines: number[] } {
  const doc = page.ownerDocument, view = doc.defaultView!, r = page.getBoundingClientRect(), top = r.top;
  const BOXES = ".minipage, .parbox, .mkbox, .mbox, .float, .algorithm, table, .tex-fbox, .picture, .multicols, .footnotes, .marginpar, .bcols";
  const cuts: [number, number][] = [];
  for (const e of page.querySelectorAll(".newpage")) {
    const box = e.parentElement ? e.parentElement.closest(BOXES) : null;
    if (box && page.contains(box)) continue;
    const b = e.getBoundingClientRect(), cs = view.getComputedStyle(e);
    cuts.push([b.top - top - (parseFloat(cs.marginTop) || 0), b.bottom - top + (parseFloat(cs.marginBottom) || 0)]);
  }
  const ink: Ink[] = [];
  const add = (a: number, b: number) => { if (b - a > 0.5) ink.push([a - top, b - top]); };
  const walk = doc.createTreeWalker(page, 4 /* NodeFilter.SHOW_TEXT */);
  const range = doc.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!/\S/.test(n.nodeValue || "")) continue;
    range.selectNodeContents(n);
    for (const q of range.getClientRects()) add(q.top, q.bottom);
  }
  // A line can have several runs (bold, smaller type). Merge a run whose middle is still on that line.
  // Adjacent lines' rects can overlap a little even where the ink is well separated.
  const lines: number[] = [];
  for (const [a, b] of ink.sort((p, q) => p[0] - q[0])) {
    const last = lines.length - 1;
    if (last >= 0 && (a + b) / 2 < lines[last]) lines[last] = Math.max(lines[last], b);
    else lines.push(b);
  }
  // (pictures, rules and boxed tables count however thin: a 0.3 pt rule, an empty ruled tabular)
  //  (solid: a cut never goes through one by any amount; a float, a figure with its caption, is one too, so the two are
  //   never parted)
  for (const e of page.querySelectorAll("img, svg, canvas, hr, .rule, .imgph, .placeholder, .tex-fbox, table, .float, .algorithm")) { const q = e.getBoundingClientRect(); if (q.width > 0 || q.height > 0) ink.push([q.top - top, Math.max(q.bottom, q.top + 1) - top, true]); }
  return { h: r.height, cuts, ink, lines };
}

/** The pages of a preview `h` pixels tall, with page breaks at `cuts` (from measurePage), each page at most `ph` tall:
 * [{ y, h }] in whole pixels from the top, at most `most` of them. With `ink`, a part or a piece of one with nothing
 * drawn in it is no page; a document with nothing drawn at all is one page, as the preview shows it. */
export function pageSlices(h: number, cuts: [number, number][], ph: number, most: number, ink?: Ink[], lines: number[] = []): { y: number; h: number }[] {
  const out: { y: number; h: number }[] = [];
  if (!(most > 0)) return out;
  const drawn = (a: number, b: number) => !ink || ink.some(([s, e]) => e > a && s < b);
  const parts: [number, number][] = [];
  let at = 0;
  for (const [end, start] of [...cuts].sort((a, b) => a[0] - b[0])) {
    if (!(end >= at) || !(start <= h)) continue;
    parts.push([at, end]); at = Math.max(at, start);
  }
  parts.push([at, h]);
  const step = Math.max(1, Math.round(ph));
  let line = 0;
  for (const [a, b] of parts) {
    const A = Math.round(a), B = Math.round(b);
    for (let y = A; y < B && out.length < most;) {
      let e = Math.min(B, y + step);
      // (where the page's height ends in empty space, the cut is there: a rule or a box border after the last line stays
      //  on its page. Where it ends in ink, the latest place above it that nothing drawn crosses: a line's bottom or the
      //  top of what comes next, a raised word, a box, the line after a long gap, never cut through; with none, the last
      //  complete line's bottom; with no line ending on this page (a tall picture), the full step)
      if (e < B) {
        while (line < lines.length && lines[line] <= e) line++;
        // (adjacent lines' boxes overlap by a pixel or so, which isn't text crossing; a raised word's does by more; solid
        //  ink is crossed by any amount)
        const crosses = (p: number) => !!ink && ink.some(([s, t, solid]) => (solid ? s < p && t > p : s < p - 1.5 && t > p + 1.5));
        if (ink && crosses(e)) {
          // (a line's bottom rounds down to the next whole pixel, the top of what comes next up to the one above it)
          let best = -1, top = false;
          for (const p of lines.slice(0, line)) if (p > y + 0.5 && p <= e && p > best && !crosses(p) && drawn(y, p)) best = p;
          for (const [p] of ink) if (p > y + 0.5 && p <= e && p > best && !crosses(p) && drawn(y, p)) { best = p; top = true; }
          // (nothing drawn before the first thing it crosses, as after a \vspace taller than the page: that thing starts
          //  the next page, as TeX drops the space at a page's top)
          if (best < 0) for (const [p] of ink) if (p > y + 0.5 && p <= e && (best < 0 || p < best) && !drawn(y, p)) { best = p; top = true; }
          if (best > 0) e = top ? Math.max(y + 1, Math.floor(best)) : Math.ceil(best);
          else if (line && lines[line - 1] > y) e = Math.ceil(lines[line - 1]);
        } else if (!ink && line && lines[line - 1] > y) e = Math.ceil(lines[line - 1]);
      }
      if (e > y && drawn(y, e)) out.push({ y, h: e - y });
      y = e;
    }
  }
  if (!out.length) out.push({ y: 0, h: Math.max(1, Math.min(step, Math.round(h))) });
  return out;
}
