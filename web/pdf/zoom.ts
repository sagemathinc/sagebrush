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
