// A document's pages, as latex_build (tools.ts) and `sagebrush latex render` (src/latex-cli.ts) count and shoot them:
// the preview is one tall page, so it is cut at each page break the renderer marks (\newpage, \clearpage: its
// .newpage element, render.mjs NEWPAGE), and each part between breaks is cut again into pages of the page height, ph.
// Self-contained (no imports, no closure), so the CLI can send its source to the browser page as it is.

/** The pages of a preview `h` pixels tall, with page breaks at `cuts` (each [end of the page before, start of the next],
 * in pixels from the preview's top), each page at most `ph` tall: [{ y, h }], from the top, at most `most`. A part with
 * nothing in it (two breaks in a row) is no page, as TeX makes none. */
export function pageSlices(h: number, cuts: [number, number][], ph: number, most: number): { y: number; h: number }[] {
  const out: { y: number; h: number }[] = [];
  const parts: [number, number][] = [];
  let at = 0;
  for (const [end, start] of [...cuts].sort((a, b) => a[0] - b[0])) {
    if (!(end >= at) || !(start <= h)) continue;
    parts.push([at, end]); at = Math.max(at, start);
  }
  parts.push([at, h]);
  for (const [a, b] of parts) {
    if (b - a < 1) continue;
    for (let y = a; y < b && out.length < most; y += ph) out.push({ y: Math.round(y), h: Math.round(Math.min(ph, b - y)) });
  }
  if (!out.length) out.push({ y: 0, h: Math.max(1, Math.round(Math.min(ph, h))) });
  return out;
}
