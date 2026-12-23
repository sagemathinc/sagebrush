// The PDF viewer's zoom (web/pdf/view.ts): the scale that fits a page's width in the viewer, and a step of Zoom in or
// Zoom out from the scale shown. Pure, so its rules are tested without a browser (test-pdf-zoom.mjs).

/** The least and largest zoom a step reaches, and one step's factor. */
export const MIN_ZOOM = 0.25, MAX_ZOOM = 6, STEP = 1.25;

/** The scale that fits a page `pageWidth` points wide in a viewer `viewWidth` pixels wide (less its 8 px of padding).
 * No least scale: a page wider than the viewer at MIN_ZOOM is still fitted to it, never left to scroll across. */
export const fitScale = (viewWidth: number, pageWidth: number): number => Math.max(1e-9, (viewWidth - 8) / pageWidth);

/** One step from the scale shown (`now`) by `factor` (above 1: Zoom in; below: Zoom out). It goes the way asked or
 * stays, never the other way: Fit width may be past MAX_ZOOM (a small page) or below MIN_ZOOM (a very wide one), and
 * Zoom in there must not shrink the page, nor Zoom out grow it. */
export function zoomStep(now: number, factor: number): number {
  return factor > 1 ? Math.max(now, Math.min(MAX_ZOOM, now * factor)) : Math.min(now, Math.max(MIN_ZOOM, now * factor));
}

/** A page's width on screen at `scale`, as the viewer sizes its canvas: whole pixels, at least one. */
export const shownWidth = (pageWidth: number, scale: number): number => Math.max(1, Math.round(pageWidth * scale));

/** The scale a drawing uses: in Fit width, Fit width's measured now (the viewer's width can have changed); else the
 * zoom chosen, as it is (a step already kept it within its bounds, and a small page's fit past MAX_ZOOM stays). */
export const drawScale = (mode: "fit" | "zoom", fit: () => number, zoom: number): number => (mode === "fit" ? fit() : zoom);

/** The scale a step starts from: in Fit width, the scale shown (Fit width measured again can differ, once a scrollbar
 * took some of the width, and a step from it could shrink what's shown); measured only if nothing is shown yet; else
 * the zoom chosen. */
export const stepFrom = (mode: "fit" | "zoom", shownScale: number, fit: () => number, zoom: number): number => (mode === "fit" ? shownScale || fit() : zoom);
