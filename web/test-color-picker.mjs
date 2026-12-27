// ci: checks.3 order=159 runner=bun
// The color picker's arithmetic (web/color-picker.ts): CSS colors read as RGB (hex short and long, with alpha
// dropped, rgb() and hsl() in their comma and space forms, percentages), what isn't a color refused, and HSV to RGB
// and back. (Names need a browser's canvas: test-widgets-more and board/test-ink-draw read them on the page.)
//   bun web/test-color-picker.mjs
import { hsvToRgb, parseColor, rgbToHsv, toHex, SWATCHES } from "./color-picker.ts";

let checks = 0;
const fails = [];
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const hexOf = (s) => { const c = parseColor(s); return c ? toHex(c) : null; };

for (const [s, want] of [
  ["#abc", "#aabbcc"], ["#ABCD", "#aabbcc"], ["#1f77b4", "#1f77b4"], ["#1F77B480", "#1f77b4"], ["  #00ff00 ", "#00ff00"],
  ["rgb(255, 0, 0)", "#ff0000"], ["rgba(0,128,255,0.5)", "#0080ff"], ["rgb(0 128 255 / 50%)", "#0080ff"], ["rgb(100%, 50%, 0%)", "#ff8000"],
  ["rgb(300, -5, 12)", "#ff000c"], ["hsl(0, 100%, 50%)", "#ff0000"], ["hsl(120deg 100% 25%)", "#008000"], ["hsl(240, 100%, 50%)", "#0000ff"],
  ["hsla(-120, 100%, 50%, .3)", "#0000ff"], ["hsl(60 0% 50%)", "#808080"],
]) check(hexOf(s) === want, `${JSON.stringify(s)} is ${want}: ${hexOf(s)}`);
for (const s of ["", "#12", "#12345", "#1234567", "#ggg", "rgb(1,2)", "rgb(a,b,c)", "hsl(1, 2, 3)", "url(x)", "red; x", "javascript:1", null, undefined, 7])
  check(parseColor(s) === null, `${JSON.stringify(s)} is not a color: ${JSON.stringify(parseColor(s))}`);

// HSV: the corners, a gray keeping the hue it had, and every palette color back to itself
check(toHex(hsvToRgb({ h: 0, s: 1, v: 1 })) === "#ff0000" && toHex(hsvToRgb({ h: 120, s: 1, v: 1 })) === "#00ff00" && toHex(hsvToRgb({ h: 240, s: 1, v: 1 })) === "#0000ff", "hues at full saturation and brightness");
check(toHex(hsvToRgb({ h: 200, s: 0, v: 1 })) === "#ffffff" && toHex(hsvToRgb({ h: 200, s: 1, v: 0 })) === "#000000", "white and black, whatever the hue");
check(rgbToHsv({ r: 128, g: 128, b: 128 }, 210).h === 210 && rgbToHsv({ r: 0, g: 0, b: 0 }, 33).h === 33, "a gray keeps the hue it had");
const h = rgbToHsv({ r: 0, g: 0, b: 255 });
check(h.h === 240 && h.s === 1 && h.v === 1, "blue is 240°, full: " + JSON.stringify(h));
for (const c of SWATCHES) check(toHex(hsvToRgb(rgbToHsv(parseColor(c)))) === c, `${c} round-trips through HSV`);
check(new Set(SWATCHES).size === SWATCHES.length && SWATCHES.length % 12 === 8, "the palette: no color twice, rows of twelve and the grays");

console.log(`${checks - fails.length}/${checks} checks passed`);
for (const f of fails) console.log("FAIL", f);
process.exit(fails.length ? 1 : 0);
