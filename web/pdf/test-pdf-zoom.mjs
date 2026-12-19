// ci: web-runner order=491 runner=bun
// The PDF viewer's zoom rules (web/pdf/zoom.ts), no browser. Replaces test-workspace-preview.mjs's browser check "a
// 72-point page at Fit width: Zoom in doesn't shrink it", which compared two canvas widths measured in a live layout
// and flaked when a scrollbar came or went between them (#13505). Here the same assertion holds at every viewer width,
// scrollbar or not: a small page's Fit width is past MAX_ZOOM, and Zoom in from it never draws the page smaller.
//   bun web/pdf/test-pdf-zoom.mjs
import { fitScale, MAX_ZOOM, MIN_ZOOM, shownWidth, STEP, zoomStep } from "./zoom.ts";

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; if (!c) { failures++; console.log("FAIL " + msg + (detail !== undefined ? "  " + JSON.stringify(detail) : "")); } };

// (the browser check's assertion, at every viewer width from a phone's to a wide monitor's, each with and without a
//  15 px scrollbar taking width: a 72 x 72 point page at Fit width, then Zoom in)
{
  const bad = [];
  for (let view = 200; view <= 2400; view += 7) {
    for (const bar of [0, 15]) {
      const fit = fitScale(view - bar, 72), w0 = shownWidth(72, fit), w1 = shownWidth(72, zoomStep(fit, STEP));
      if (!(w0 > 0 && w1 >= w0)) bad.push({ view, bar, w0, w1 });
    }
  }
  ok(bad.length === 0, "a 72-point page at Fit width: Zoom in doesn't shrink it, at every viewer width", bad.slice(0, 5));
  // (the panel #13505 failed in: about 840 px wide (the canvas was 829 px), where that page's fit is past the largest
  //  zoom: the case the rule exists for, Zoom in staying at the fit)
  ok(fitScale(837, 72) > MAX_ZOOM && shownWidth(72, zoomStep(fitScale(837, 72), STEP)) === shownWidth(72, fitScale(837, 72)), "in #13505's 837 px viewer a 72-point page's fit is past MAX_ZOOM, and Zoom in keeps it", fitScale(837, 72));
}

// (the rest of the rule, both ways)
{
  // an ordinary page (612 pt, US Letter) in an 800 px viewer: Zoom in grows by a step; Zoom out shrinks by one
  const fit = fitScale(800, 612);
  ok(zoomStep(fit, STEP) > fit && Math.abs(zoomStep(fit, STEP) - fit * STEP) < 1e-12, "an ordinary page: Zoom in is one step larger", [fit, zoomStep(fit, STEP)]);
  ok(zoomStep(fit, 1 / STEP) < fit, "an ordinary page: Zoom out is smaller");
  // clamped at the ends
  ok(zoomStep(5.5, STEP) === MAX_ZOOM, "Zoom in stops at MAX_ZOOM", zoomStep(5.5, STEP));
  ok(zoomStep(0.3, 1 / STEP) === MIN_ZOOM, "Zoom out stops at MIN_ZOOM", zoomStep(0.3, 1 / STEP));
  ok(zoomStep(MAX_ZOOM, STEP) === MAX_ZOOM && zoomStep(MIN_ZOOM, 1 / STEP) === MIN_ZOOM, "at an end, a step that way stays");
  // a very wide page (7200 pt): its Fit width is below MIN_ZOOM; Zoom out there never grows it
  const wide = fitScale(800, 7200);
  ok(wide < MIN_ZOOM && zoomStep(wide, 1 / STEP) <= wide, "a 7200-point page at Fit width: Zoom out doesn't grow it", [wide, zoomStep(wide, 1 / STEP)]);
  ok(shownWidth(7200, wide) <= 800 - 8, "…and Fit width fits it within the viewer", shownWidth(7200, wide));
  // a 14400-point strip: still at least a pixel wide; Fit width never zero
  // (14400 x 10 points in a 400 px viewer: 0.27 px high unrounded, drawn as a pixel)
  ok(shownWidth(10, fitScale(400, 14400)) === 1 && shownWidth(14400, fitScale(400, 14400)) >= 1, "a 14400 x 10 point strip at Fit width: at least a pixel high, never zero", shownWidth(10, fitScale(400, 14400)));
  ok(fitScale(0, 72) > 0 && fitScale(8, 72) > 0, "Fit width is never zero or negative, even in a viewer with no room");
}

console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: the PDF viewer's zoom rules, ${checks} checks`);
process.exit(failures ? 1 : 0);
