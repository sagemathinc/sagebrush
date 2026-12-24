import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// Base graphics as drawn (lib/_rill/graphics.py): what the corpus can't see, the page the host is shown. Each
// annotation reaches the SVG (its text in the drawing, its kind in the description), a layout's plots are panels of
// one page, and curve() reserves its points before it builds them (design/rill.md §8.5).
const CLI = join(__dirname, "..", "src", "cli.js");

function run(py: string) {
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: 300000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop()!);
}

const SHOW = `
import json, _rill, _graphics
shown = []
_graphics.host_display = lambda o: shown.append(o._repr_mimebundle_())
_rill.host_shows_figures()
s = _rill.session(); s.write_out = lambda t: None
def figures(src):
    shown.clear()
    assert _rill.run_cell(src) == 0, _rill.cell_error()
    return [(b["image/svg+xml"], b["text/plain"]) for b in shown]
`;

test("R graphics: every annotation reaches the page the host is shown", () => {
  const got = run(SHOW + `
svg, desc = figures('plot(1:3); text(2, 2, "UNIQTEXT"); mtext("UNIQMTEXT", adj = 0); axis(1, at = 2, labels = "UNIQAXISONE"); axis(2, at = 2, labels = "UNIQAXISTWO"); axis(3, at = 2, labels = "UNIQAXISTHREE"); title(sub = "UNIQSUB"); rect(1, 1, 2, 2); polygon(c(1, 2, 2), c(1, 1, 2), col = "red"); segments(1, 1, 3, 3); arrows(1, 3, 3, 1)')[0]
print(json.dumps({"svg": svg, "desc": desc}))
`);
  for (const word of ["UNIQTEXT", "UNIQMTEXT", "UNIQAXISONE", "UNIQAXISTWO", "UNIQAXISTHREE", "UNIQSUB"]) assert.ok(got.svg.includes(word), word);
  // (the description names the first items and counts the rest: the rectangle, then the polygon, segments and arrow)
  assert.match(got.desc, /text "UNIQSUB", 1 bars, 3 more;/, got.desc);
});

test("R graphics: par(mfrow) puts the plots on one page, a new page once it is full", () => {
  const got = run(SHOW + `
pages = figures("par(mfrow = c(1, 2)); plot(1:2); plot(2:3); plot(3:4)")
print(json.dumps([d for _, d in pages]))
`);
  assert.equal(got.length, 2, JSON.stringify(got));
  assert.match(got[0], /^Figure with 2 plots/);
  assert.match(got[1], /^Plot/);
});

test("R graphics: curve() reserves its points before building them; refused, nothing is held", () => {
  const got = run(SHOW + `
from _rill import mem
mem.SMALL_BYTES = 0
assert _rill.run_cell("f <- function(x) x") == 0
# (2 MB: room for each cell's parse and a small curve, not for 150001 points' (about 38 MB); so the refusal is
# curve's own, and the small curve shows the cell itself was admitted)
mem._allowance = lambda: (2_000_000 - mem.open_bytes(), None)
out = []
for src in ("length(curve(f, 0, 1, n = 11L)$x)", "length(curve(f, 0, 1, n = 150001L)$x)", "length(curve(f, 0, 1, n = 11L)$x)"):
    st = _rill.run_cell(src)
    err = _rill.cell_error()
    out.append([st, (err[0] if err else "")[:22], mem.open_bytes()])
print(json.dumps(out))
`);
  // (admitted, refused with R's allocation error, admitted again: nothing held after the refusal)
  assert.deepEqual(got, [[0, "", 0], [1, "cannot allocate vector", 0], [0, "", 0]]);
});

test("R graphics: annotations draw as R's do (styles, borders, NA breaks, margins, layout and usr kept)", () => {
  const got = run(SHOW + `
import re
def one(src):
    return figures(src)[-1]
out = {}
svg, desc = one('plot(1:5, type = "n"); segments(1, 1, 4, 4, lwd = 5); arrows(1, 4, 4, 1, code = 0); arrows(1, 2, 4, 2, code = 3)')
out["lwd"] = 'stroke-width="5"' in svg
out["arrows"] = re.findall(r'(\\d+ arrows?|\\d+ segments)', desc)
svg, desc = one('plot(1:5, type = "n"); rect(1, 1, 2, 2, border = "red"); rect(3, 3, 4, 4, col = "blue", border = NA); polygon(c(1, 2, 2, NA, 4, 5, 5), c(1, 1, 2, NA, 1, 1, 2), col = "red", border = FALSE)')
out["border"] = ['stroke="#FF0000"' in svg, len(re.findall(r'<rect[^>]*fill="#0000FF"[^>]*stroke=', svg)), desc.count("filled region")]
svg, desc = one('plot(1:4); text(2:3, 2:3, c(11, NA)); text(3, 3, "HIDE", col = 0)')
out["text"] = ['>NA<' in svg, bool(re.search(r'fill="transparent"[^>]*>HIDE<', svg))]
svg, desc = one('plot(1:4, type = "n"); mtext("LINE", line = 1); plot(1:5, xlab = "xOLD"); title(xlab = "xNEW")')
ys = [float(y) for y in re.findall(r'<text x="[^"]*" y="([^"]*)"[^>]*>LINE<', figures('plot(1:4, type = "n"); mtext("LINE", line = 1)')[0][0])]
out["margins"] = [0 < ys[0] < 61, "xOLD" in svg and "xNEW" in svg]
pages = figures('par(mfcol = c(2, 1)); plot(1:3); plot(2:4); par(mfrow = c(1, 2)); dev.off()')
boxes = re.findall(r'data-box="([^ ]*) ([^ ]*)', pages[-1][0])
out["layout"] = [boxes[0][0] == boxes[1][0], boxes[0][1] != boxes[1][1]]
svg, desc = one('plot(1:5, type = "n"); text(3, 3, "OLD"); par(usr = c(1, 100, 1, 100)); text(50, 50, "NEW")')
old = [float(v) for v in re.search(r'x="([^"]*)" y="([^"]*)"[^>]*>OLD<', svg).groups()]
new = [float(v) for v in re.search(r'x="([^"]*)" y="([^"]*)"[^>]*>NEW<', svg).groups()]
out["usr"] = abs(old[0] - new[0]) < 10 and abs(old[1] - new[1]) < 10
svg, desc = one('plot(1:5, type = "n"); axis(1, at = c(2, 4), labels = c("UNIQA", "UNIQB")); axis(3, at = 2, labels = FALSE)')
out["axis"] = ["UNIQA" in svg and "UNIQB" in svg, bool(re.search(r'v-7\\.2', svg))]
svg, desc = one('invisible(tryCatch(plot(1:4, type = "z"), error = function(e) 0)); box()')
out["box"] = desc.startswith("Plot: box")
# (a tick outside the window isn't drawn, nor its label; the axis line stays inside the window)
svg, desc = one('plot(1:4, xlab = "", ylab = ""); axis(3, at = c(0.8, 2, 4.2), labels = c("UNIQQ", "UNIQZ", "UNIQW"))')
line = re.search(r'<path d="M([0-9.]+) [0-9.]+H([0-9.]+)M[0-9.]+ [0-9.]+v-7\\.2"', svg)
frame = re.search(r'<rect x="([0-9.]+)" y="[0-9.]+" width="([0-9.]+)"[^>]*fill="none"', svg)
out["clipped"] = ["UNIQZ" in svg, "UNIQQ" in svg or "UNIQW" in svg, line is not None and frame is not None
                  and float(line.group(1)) >= float(frame.group(1)) - 0.01 and float(line.group(2)) <= float(frame.group(1)) + float(frame.group(2)) + 0.01]
# (NaN breaks a polygon as NA does; NA margin text and axis labels aren't drawn)
svg, desc = one('plot(1:10, type = "n"); polygon(c(2, 3, 3, NaN, 6, 7, 7), c(2, 2, 3, NaN, 2, 2, 3), col = "red", border = FALSE); mtext(c("UNIQM", NA)); axis(3, at = c(2, 3), labels = c("UNIQL", NA))')
out["nan"] = [desc.count("filled region"), "UNIQM" in svg and "UNIQL" in svg, ">NA<" in svg]
# (data past 1e250 is still drawn, its axes ticked)
svg, desc = one('plot(1:2, c(1e251, 2e251))')
out["huge"] = "e+251" in svg
# (adj's vertical value: c(0.5, 0) puts the baseline at y, c(0.5, 1) the top, a capital's height lower; R 4.5.3 draws
# them 8.62 points apart; an unmodelled fraction is refused, never drawn at the nearest)
svg, desc = one('plot(1:4, type = "n"); text(2, 2, "UNIQLO", adj = c(0.5, 0)); text(2, 2, "UNIQHI", adj = c(0.5, 1))')
lo = float(re.search(r'y="([^"]*)"[^>]*>UNIQLO<', svg).group(1)); hi = float(re.search(r'y="([^"]*)"[^>]*>UNIQHI<', svg).group(1))
try:
    one('plot(1:4); text(2, 2, "A", adj = c(0.5, 0.3))'); refused = False
except Exception as e:
    refused = "vertical adjustment" in str(e)
out["vadj"] = [round(hi - lo, 1), refused]
print(json.dumps(out))
`);
  assert.deepEqual(got, {
    lwd: true, arrows: ["1 segments", "1 segments", "1 arrow"], border: [true, 0, 2], text: [false, true], margins: [true, true],
    layout: [true, true], usr: true, axis: [true, true], box: true, clipped: [true, false, true], nan: [2, true, false], huge: true, vadj: [8.6, true],
  });
});

test("R graphics: hist(), barplot() and boxplot() refuse what they don't draw, and draw R's greys and labels", () => {
  const got = run(SHOW + `
out = {}
for src in ('plot(1:10, log = "y"); boxplot(1:5, add = TRUE)', 'boxplot(1:3, yaxs = "i")', 'boxplot(1:3, pars = list(boxwex = 0.5))', 'boxplot(1:3, pars = c(ylim = 3))',
            'boxplot(1:3, 4:6, width = 1)', 'boxplot(1:3, varwidth = TRUE)', 'boxplot(1:3, axes = FALSE)',
            'boxplot(1:3, las = 1)', 'boxplot(1:3, horizontal = NA)', 'boxplot(1:3, outline = NA)', 'boxplot(1:3, log = "y")',
            'boxplot(len ~ supp, ToothGrowth, drop = TRUE)', 'boxplot(len ~ supp, ToothGrowth, na.action = NULL, sep = "-")', 'boxplot(as.Date("2025-01-01") + 1:5, plot = FALSE)', 'hist(as.Date("2025-01-01") + 0:5, plot = FALSE)',
            'barplot(1:3, width = NULL)',
            'barplot(1:2, space = c(0, 1, 2))', 'boxplot(1:4, 5:8, names = "A")', 'layout(matrix(1:2, 2), heights = as.Date(c("2026-01-01", "2026-01-02")))', 'plot(1:3); abline(as.Date("2026-01-01"))',
            'hist(1:10, breaks = TRUE, plot = FALSE)', 'do.call(hist, list(1:200 / 7, plot = FALSE))',
            'hist(1:5, breaks = c(0, 2, 5), freq = TRUE)', 'hist(1:3, breaks = c(-Inf, 2, Inf))'):
    out[src] = _rill.run_cell(src) != 0 and "t support" in _rill.cell_error()[0]
svg = figures('barplot(matrix(1:6, 3))')[0][0]
out["greys"] = [c in svg.lower() for c in ("#4d4d4d", "#aeaeae", "#e6e6e6")] == [True] * 3
svg = figures('boxplot(mpg ~ cyl, data = mtcars)')[0][0]
out["labels"] = ">mpg<" in svg and ">cyl<" in svg
out["no title"] = "Histogram of" not in figures('hist(1:3, main = NULL)')[0][0] and "Histogram of" in figures('hist(1:3)')[0][0]
out["defaults"] = len(figures('boxplot(1:5, add = FALSE, notch = FALSE, at = NULL)')) == 1
print(json.dumps(out))
`);
  for (const [src, refused] of Object.entries(got)) assert.equal(refused, true, src);
});

test("R graphics: matrix columns recycle the line, point and colour vectors independently", () => {
  const got = run(SHOW + `
import re
svg, desc = figures('matplot(1:3, matrix(1:12, 3), type = "o", lty = c(2, 1, 3), pch = c(16, 15), col = c("red", "blue", "green"))')[0]
paths = re.findall(r'<path [^>]*stroke="#[A-F0-9]{6}"[^>]*>', svg)
marks = re.findall(r'<(circle|rect) [^>]*fill="#([A-F0-9]{6})"', svg)
svg, _ = figures('plot(1:3, type = "n"); matlines(matrix(1:6, 3), lty = 2); matpoints(matrix(1:6, 3), pch = 16)')[0]
print(json.dumps([paths, marks, svg.count('stroke-dasharray='), svg.count('<circle ')]))
`);
  assert.equal(got[0].length, 4);
  assert.match(got[0][0], /stroke="#FF0000".*stroke-dasharray="4,4"/);
  assert.doesNotMatch(got[0][1], /stroke-dasharray/);
  assert.match(got[0][2], /stroke="#00FF00".*stroke-dasharray="1,3"/);
  assert.match(got[0][3], /stroke="#FF0000".*stroke-dasharray="4,4"/);
  assert.deepEqual(got[1], [["circle", "FF0000"], ["rect", "0000FF"], ["circle", "00FF00"], ["rect", "FF0000"]]
    .flatMap(pair => [pair, pair, pair]));
  assert.deepEqual(got.slice(2), [2, 6]);
});

test("R graphics: layout order and spans, log positions, legend keys and styled titles reach the SVG", () => {
  const got = run(SHOW + `
import re
pages = figures('layout(matrix(c(2, 1, 3, 3), 2, byrow = TRUE)); plot(1:3); plot(1:3); plot(1:3); plot(1:3)')
boxes = [list(map(float, box.split())) for box in re.findall(r'data-box="([^"]+)"', pages[0][0])]
svg, _ = figures('plot(c(1, 10, 100), 1:3, log = "x", main = "HEAD", sub = "CAPTION", xlab = "LABEL", font.main = 4, cex.main = 2, col.main = "red", col.sub = "blue", col.lab = "green"); legend("topright", "HIDDEN", plot = FALSE); legend("bottomleft", "KEY", pch = 16, lty = 2, col = "red"); title("MORE", col.main = "blue", font.main = 1, cex.main = 1.5)')[0]
xs = [float(x) for x in re.findall(r'<circle cx="([^"]+)"', svg)]
print(json.dumps([len(pages), boxes, xs, svg]))
`);
  const [pages, [first, second, third], xs, svg] = got;
  assert.equal(pages, 2);
  assert.ok(first[0] > second[0] && first[1] === second[1]);
  assert.ok(third[1] > first[1] && third[2] > first[2] + second[2]);
  assert.equal(xs.length, 4);
  assert.ok(Math.abs(xs[0] + xs[2] - 2 * xs[1]) < 0.05);
  assert.match(svg, />100<\/text>/);
  assert.match(svg, /font-weight="bold" font-style="italic"><text [^>]*font-size="24"[^>]*fill="#FF0000">HEAD/);
  assert.match(svg, /fill="#0000FF">CAPTION/);
  assert.match(svg, /fill="#00FF00">LABEL/);
  assert.match(svg, /font-size="18"[^>]*fill="#0000FF">MORE/);
  assert.doesNotMatch(svg, /HIDDEN/);
  assert.match(svg, /stroke="#FF0000"[^>]*stroke-dasharray="4,4"/);
  assert.match(svg, />KEY<\/text>/);
});

test("R graphics: plot methods draw the groups and frequencies, qqline goes through both quantiles", () => {
  const got = run(SHOW + `
pages = []
def capture(fig):
    pages.append(s.graphics_page)
    shown.append(fig._repr_mimebundle_())
_graphics.host_display = capture
out = {}
svg, desc = figures('plot(factor(c("Alpha", "Beta", "Alpha")))')[0]
out["bars"] = ["Alpha" in svg, "Beta" in svg, desc.count("1 bars")]
figures('plot(table(c("10", "2", "10", "-4")))')
out["spikes"] = pages[-1].items[0][1]
svg, desc = figures('d <- data.frame(grp = factor(c("East", "West", "West")), score = 3:5); plot(score ~ grp, data = d)')[0]
out["groups"] = ["East" in svg, "West" in svg, "x (grp)" in desc, "y (score)" in desc, desc.count("1 bars")]
svg, desc = figures('v <- c(3, 10, NA, 5, 8); qqnorm(v); qqline(v, col = "red")')[0]
out["line"] = pages[-1].items[-1][1]
out["normal"] = ["Theoretical Quantiles" in svg, "Sample Quantiles" in svg, "#FF0000" in svg]
svg, desc = figures('qqnorm(v, datax = TRUE); qqline(v, datax = TRUE, probs = c(0.1, 0.9), qtype = 8, lty = 2)')[0]
out["swapped"] = pages[-1].items[-1][1]
out["dashed"] = 'stroke-dasharray=' in svg
status = _rill.run_cell("plot(table(1:2, 2:1))")
out["mosaic"] = [status, _rill.cell_error()[0] if status else ""]
print(json.dumps(out))
`);
  assert.deepEqual(got.bars, [true, true, 2]);
  assert.deepEqual(got.spikes, [[-4, 0, -4, 1], [2, 0, 2, 1], [10, 0, 10, 2]]);
  assert.deepEqual(got.groups, [true, true, true, true, 2]);
  assert.deepEqual(got.normal, [true, true, true]);
  assert.equal(got.dashed, true);
  // From R 4.5.3's qnorm(p) and quantile(v, p, na.rm = TRUE, type = t), exchanging axes for datax.
  for (const [line, a, b] of [[got.line, 6.5, 2.965204437011204], [got.swapped, -2.3800243360114015, 0.3661575901556002]]) {
    assert.equal(line[0], "ab");
    assert.ok(Math.abs(line[1] - a) < 1e-12 && Math.abs(line[2] - b) < 1e-12, JSON.stringify(line));
  }
  assert.equal(got.mosaic[0], 1);
  assert.match(got.mosaic[1], /doesn't support .*mosaic plot.* yet/);
});

test("R graphics: boxplot()'s positions, notches, whisker ends and overlays are drawn where R draws them", () => {
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
def items(src):
    figures(src)
    return pages[-1].items
at = items('boxplot(1:5, 2:9, at = c(1, 4))')
one = items('boxplot(1:20, notch = TRUE)')
flat = items('boxplot(1:20, notch = TRUE, horizontal = TRUE)')
over = items('plot(1:10); boxplot(list(a = 1:5, b = 2:9), at = c(5, 7), add = TRUE, main = "UNIQHI")')
svg = figures('plot(1:10); boxplot(1:5, at = 5, add = TRUE, main = "UNIQHI")')[0][0]
segs = lambda its: [[round(e, 3) for q in i[1] for e in q] for i in its if i[0] == "xy" and i[2] == "l"]
poly = lambda its: [[round(e, 3) for e in v] for i in its if i[0] == "polygon" for v in i[1:3]]
print(json.dumps([[i[1] for i in at if i[0] == "rect"], segs(at)[:5], poly(one), segs(one)[0], poly(flat) == poly(one)[::-1],
                  [i[1] for i in over if i[0] == "rect"], [i[2:4] for i in over if i[0] == "axis"], "UNIQHI" in svg]))
`);
  // (R 4.5.3's own drawing, read from the coordinates in its pdf(compress = FALSE) output)
  assert.deepEqual(got, [
    [[[0.6, 2, 1.4, 4]], [[3.6, 3.5, 4.4, 7.5]]],
    [[0.6, 3, 1.4, 3], [1, 1, 1, 2], [0.8, 1, 1.2, 1], [1, 5, 1, 4], [0.8, 5, 1.2, 5]],
    [[0.8, 1.2, 1.2, 1.1, 1.2, 1.2, 0.8, 0.8, 0.9, 0.8], [5.5, 5.5, 6.967, 10.5, 14.033, 15.5, 15.5, 14.033, 10.5, 6.967]],
    [0.9, 10.5, 1.1, 10.5], true,
    [[[4.6, 2, 5.4, 4]], [[6.6, 3.5, 7.4, 7.5]]], [[[5, 7], ["a", "b"]]], false,
  ]);
});

test("R graphics: titles sit where R's do, and matplot() draws its columns in order, each line before its symbols", () => {
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
def items(src, kind):
    figures(src)
    return [i for i in pages[-1].items if i[0] == kind]
def out(i):
    # (points from the plot region to the baseline; a main title's place is found when it is drawn)
    page = pages[-1]
    return page.line_in * 72 * (graphics._main_line(page, i[1][0], page.cex * i[6]) if i[3] is None else i[3])
titles = lambda size: [[i[1][0], i[2], round(out(i), 1), i[6], i[7]] for i in items(
    'plot(1:3); title(main = "M", sub = "S", xlab = "X", ylab = "Y", cex.main = %s)' % size, "mtext")]
columns = items('matplot(cbind(1:2, 2:1, 2:3), type = "o", col = c("red", "blue", "green"), lty = 1, pch = 0)', "xy")
block = [out(items('plot(1:3); title(main = "%s")' % t, "mtext")[0]) for t in ("A", r"A\\nB", r"A\\nB\\nC")]
# (to 14 digits: the last ones depend on how the steps are added up, in R's axTicks() too)
wide = [[float("%.13e" % t) for t in graphics._drawn_ticks(*(items("plot(c(%s))" % w, "xy") and pages[-1].usr[2:]))] for w in ("0, 1.2e308", "0, 3e307", "-4e307, 9e307")]
def above(before, size):
    # (the same, read from the page: from the frame's upper side to the text)
    svg = figures("%s; plot(1:3, main = 'UNIQ', cex.main = %s)" % (before, size))[-1][0]
    frame = re.search(r'<rect x="[^"]*" y="([^"]*)"[^>]*fill="none"', svg)
    return float(frame[1]) - float(re.search(r'<text[^>]* y="([^"]*)"[^>]*>UNIQ<', svg)[1])
import re
margins = [[round(above(b, k), 1) for k in (1, 2)] for b in (
    "par(mar = c(5, 4, 1, 2))", "par(mar = c(5, 4, 2, 2))", "par(mar = c(5, 4, 8, 2))", "par(mex = 2)", "par(mfrow = c(2, 2))")]
print(json.dumps([titles(0.5), titles(2)[0], [i[3]["col"] for i in columns], [round(b) for b in block], wide, margins]))
`);
  // (a main title above the plot region with margins of 1, 2 and 8 lines, mex = 2 and four plots on a page, at sizes 1 and 2,
  // in points of R 4.5.3's pdf(). In a layout R rounds the text to 10 and 20 points; Rill draws 9.96 and 19.92)
  const above = [[2.89, -1.42], [10.09, 5.78], [53.29, 48.98], [54.73, 50.42], [20.91, 17.32]];
  above.forEach((row, k) => row.forEach((want, i) => assert.ok(Math.abs(got[5][k][i] - want) <= 0.1, `${got[5][k]} for ${row}`)));
  got.pop();
  // (side, points from the plot to the baseline, size and font, in R 4.5.3's pdf(): a main title of 6 points is 27.4 out
  // and one of 24 points 20.9; sub, xlab and ylab are on mtext()'s lines 4, 3 and 3)
  assert.deepEqual(got, [
    [["M", 3, 27.4, 0.5, 2], ["S", 1, 57.6, 1, 1], ["X", 1, 43.2, 1, 1], ["Y", 2, 43.2, 1, 1]],
    ["M", 3, 20.9, 2, 2],
    ["#FF0000", "#0000FF", "#00FF00"],
    [24, 16, 7],  // (the last line of a title of one, two and three lines: 24.5, 15.9 and 7.2 in R)
    // (R 4.5.3's axTicks(2) for windows near the largest double)
    [[0, 2e307, 4e307, 6e307, 8e307, 1e308, 1.2e308], [0, 5e306, 1e307, 1.5e307, 2e307, 2.5e307, 3e307],
      [-4e307, -2e307, 0, 2e307, 4e307, 6e307, 8e307]],
  ]);
});

test("R graphics: boxplot()'s boxes with pars =, the names of numbers, and hist()'s count axis are R's", () => {
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
def boxes(src):
    figures(src)
    return [[round(v, 3) for v in q] for i in pages[-1].items if i[0] == "rect" for q in i[1]]
def words(src, side):
    figures(src)
    return list((pages[-1].xaxis if side == 1 else pages[-1].yaxis)[1])
print(json.dumps([boxes(c) for c in (
    'boxplot(rep(list(1:5), 3), at = c(1, 2, 4), pars = list())', 'boxplot(rep(list(1:5), 4), at = c(9, 6.2, 10, 2.5), pars = NULL)',
    'boxplot(list(1:5, 2:9), at = c(1, 3), pars = list(main = "M"))', 'plot(1:10); boxplot(list(1:5, 2:9), at = c(2, 6), add = TRUE, pars = list())',
    'boxplot(list(1:5, 2:9), at = c(1, 3))', 'boxplot(1:5, at = 3, pars = list())')]
    + [[words('boxplot(list(1:3, 4:6), names = c(%s))' % n, 1) for n in ("1/3, 2", "1e5, 1e-5")]]
    + [[words('boxplot(swiss)', 1), words('boxplot(swiss, horizontal = TRUE)', 2), words('boxplot(attitude)', 1),
        words('par(mfrow = c(1, 2)); boxplot(iris[1:4])', 1), words('boxplot(as.list(1:40))', 1)]]))
`);
  // (left, bottom, right, top in R 4.5.3's pdf(compress = FALSE))
  assert.deepEqual(got, [
    [[0.56, 2, 1.44, 4], [1.56, 2, 2.44, 4], [3.56, 2, 4.44, 4]],
    [[8.456, 2, 9.544, 4], [5.656, 2, 6.744, 4], [9.456, 2, 10.544, 4], [1.956, 2, 3.044, 4]],
    [[0.2, 2, 1.8, 4], [2.2, 3.5, 3.8, 7.5]],
    [[0.4, 2, 3.6, 4], [4.4, 3.5, 7.6, 7.5]],
    [[0.6, 2, 1.4, 4], [2.6, 3.5, 3.4, 7.5]],
    [[2.8, 2, 3.2, 4]],
    [["0.333333333333333", "2"], ["1e+05", "1e-05"]],
    // (the names R draws: one that would come too close to the one before is left out)
    [["Fertility", "Agriculture", "Education", "Catholic"], ["Fertility", "Examination", "Catholic"],
      ["rating", "complaints", "learning", "raises", "critical", "advance"], ["Sepal.Length", "Petal.Width"],
      ["1", "3", "5", "7", "9", "12", "15", "18", "21", "24", "27", "30", "33", "36", "39"]],
  ]);
});

test("R graphics: legend()'s title, its text in whole points, and columns between two corners are drawn as R draws them", () => {
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
def keys(args):
    figures('par(mar = c(0, 0, 0, 0)); plot(1:10, type = "n"); legend(%s)' % args)
    page = pages[-1]
    x0, x1, y0, y1 = page.usr
    px = lambda x: round((x - x0) / (x1 - x0) * 504, 1)
    py = lambda y: (y - y0) / (y1 - y0) * 504
    text = [[i[1][0][2], round(12 * i[3], 2), round(py(i[1][0][1]) - 0.359 * 12 * i[3], 1)] for i in page.items if i[0] == "text"]
    return text, [px(i[1][0][k]) for i in page.items if i[0] == "rect" for k in (0, 2)], [px(i[1][0][0]) for i in page.items if i[0] == "xy" and i[2] == "l"]
print(json.dumps([[keys('"topleft", "a", title = "T"' + more)[0] for more in ("", ", cex = 5", ", y.intersp = 3", ", cex = 8.49 / 12", ", cex = 8.51 / 12")],
                  keys('c(3, 4), c(4, 8), c("a", "b"), title = "A long title over it", fill = 2')[1][:2],
                  keys('c(2, 9), c(4, 8), c("a", "b", "c"), ncol = 3, fill = 2:4, lty = 1, pch = 1')]))
`);
  // (in points from R 4.5.3's pdf(compress = FALSE): each text's size and baseline; a box's left and right side; the
  // third column between two corners has no place, and nothing of it is drawn)
  assert.deepEqual(got[0], [
    [["T", 12, 489.6], ["a", 12, 470.9]], [["T", 60, 432], ["a", 60, 338.5]], [["T", 12, 489.6], ["a", 12, 427.7]],
    [["T", 8, 493.8], ["a", 8, 480.8]], [["T", 9, 493.8], ["a", 9, 480.3]],
  ]);
  assert.deepEqual(got[1], [122.4, 174.2]);
  assert.deepEqual([got[2][0].map((k) => k[0]), got[2][1].slice(2).filter((_, i) => i % 2 === 0), got[2][2]], [["a", "b"], [81.3, 202.3], [82.4, 203.4]]);
});

test("R graphics: legend()'s boxes, lines and symbols are drawn at R's places and sizes", () => {
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
def keys(args):
    figures('par(mar = c(0, 0, 0, 0)); plot(1:10, type = "n"); legend("topleft", %s)' % args)
    page = pages[-1]
    x0, x1, y0, y1 = page.usr
    points = lambda x, y: [round((x - x0) / (x1 - x0) * 504, 2), round((y - y0) / (y1 - y0) * 504, 2)]
    return [[c for q in (zip(i[1][0][::2], i[1][0][1::2]) if i[0] == "rect" else i[1]) for c in points(*q[:2])]
            for i in page.items if i[0] in ("rect", "xy", "text")]
print(json.dumps([keys(a) for a in ('c("a", "b"), fill = 2:3', '"a", lty = 1, pch = 0, seg.len = 4',
                                    '"a", lty = 1, pch = 0, seg.len = 4, merge = FALSE')]
                 + [(figures('plot(table(c(1, 2, 2)))'), [i[4] for i in pages[-1].items if i[0] == "segments"])[1]]))
`);
  // (in points, from the coordinates in R 4.5.3's pdf(compress = FALSE), text by its left edge and middle: a character
  // is 10.8 wide and 14.4 high; the box of a fill 8.64 by 7.2; a merged line starts 0.7 characters further left, its
  // symbol in the middle, else at its right end)
  assert.deepEqual(got, [
    [[0, 460.8, 42.31, 504], [10.8, 486, 19.44, 493.2], [30.24, 489.6], [10.8, 471.6, 19.44, 478.8], [30.24, 475.2]],
    [[0, 475.2, 69.31, 504], [3.24, 489.6, 46.44, 489.6], [24.84, 489.6], [57.24, 489.6]],
    [[0, 475.2, 76.87, 504], [10.8, 489.6, 54, 489.6], [54, 489.6], [64.8, 489.6]],
    [2],  // (plot(table()) draws its spikes 1.50 wide, where a line of width 1 is 0.75)
  ]);
});

test("R graphics: empty groups, a lone box, borders, symbol outlines and legend keys are drawn as R draws them", () => {
  const got = run(SHOW + `
svg = lambda src: figures(src)[-1][0]
out = {}
for k, src in {"empty": 'boxplot(list(a = 1:3, b = numeric(0)))', "notch": 'boxplot(list(a = 1:9, b = NA_real_), notch = TRUE)',
               "level": 'd <- data.frame(y = 1:2, g = factor(c("a", "a"), levels = c("a", "zed"))); plot(y ~ g, d)'}.items():
    s = svg(src)
    out[k] = [s.count("#D3D3D3") + s.count("#d3d3d3"), ">b<" in s or ">zed<" in s, ">1.5<" in s.split('text-anchor="end"')[0]]
out["lone"] = ">UNIQ<" in svg('boxplot(1:3, names = "UNIQ")')
red = svg('boxplot(list(a = 1:9, b = c(2:6, 30)), border = "red")')
out["border"] = [red.count('stroke="#FF0000"') + red.count('stroke="#ff0000"'), 'stroke-width="3"' in red, "stroke-dasharray" in red]
out["none"] = "<circle" in svg('boxplot(c(2:6, 30), border = NA)')
out["lwd"] = [svg('plot(1:3, pch = %d, lwd = 7)' % p).count('stroke-width="7"') for p in (1, 3, 16, 19)]
out["legend"] = [svg('plot(1:3, type = "n"); legend("top", c("a", "b"), %s)' % a).count(b) for a, b in (
    ('pch = 1:2, lwd = 7, lty = 0', 'stroke-width="7"'), ('text.col = "#123456", title = "T"', 'fill="#123456"'),
    ('fill = c("#123456", NA)', 'fill="#123456"'))]
out["na"] = ">NA<" in svg('plot(1:3); legend("top", c("a", NA), lty = 1)')
out["table"] = [svg('plot(table(c(%s)))' % v).count("<rect") for v in ('"a", "b"', "1, 2")]
print(json.dumps(out))
`);
  // One box, the empty group's name under its place, and no numbers on the groups' axis.
  for (const k of ["empty", "notch", "level"]) assert.deepEqual(got[k], [1, true, false], k);
  assert.equal(got.lone, false, "a lone box has no name under it, whatever names = is");
  assert.deepEqual(got.border, [12, true, true], "the border's colour on every line; the median 3 wide; dashed whiskers");
  assert.equal(got.none, false, "border = NA draws no outliers");
  assert.deepEqual(got.lwd, [3, 3, 0, 3], "lwd is the outline's width; pch 16 has no outline");
  assert.deepEqual(got.legend, [2, 3, 1], "lwd on symbols; the title in text.col; no box for an NA fill");
  assert.equal(got.na, false, "an NA label isn't drawn");
  assert.deepEqual(got.table, [1, 2], "names that aren't numbers: no box around the plot");
});

test("R graphics: symbols have R's shapes and sizes, and a line of width 0 is as thin as R's svg() draws it", () => {
  const got = run(SHOW + `
import re
from _rill import graphics as g
class P:
    map = staticmethod(lambda x, y: (0.0, 0.0))
def drawn(pch, cex, lwd=1, bg="#0000FF"):
    s = _graphics.Points([0], [0], **g._symbol(pch, cex, lwd, "#FF0000", bg)).svg(P)
    n = {k: float(v) for k, v in re.findall(r' (r|x|width)="([-0-9.]+)"', s)}
    d = re.search(r' d="([^"]*)"', s)
    # (how far it reaches to the right, up and down, y down)
    if d:
        xy = [[float(v) for v in q.split()] for q in re.findall(r"[ML](-?[0-9.]+ -?[0-9.]+)", d.group(1))]
        box = [max(x for x, _ in xy), -min(y for _, y in xy), max(y for _, y in xy)] if pch != 3 else [
            float(re.search(r"H([0-9.]+)", d.group(1)).group(1)), -xy[1][1], float(re.search(r"V([0-9.]+)", d.group(1)).group(1))]
    else:
        box = [n["r"]] * 3 if "r" in n else [n["x"] + n["width"], -n["x"], n["x"] + n["width"]]
    fill, line = re.search(r' fill="([^"]*)"', s).group(1), re.search(r' stroke="([^"]*)" stroke-width="([^"]*)"', s)
    return [box, fill, list(line.groups()) if line else None]
PCH = [0, 1, 2, 3, 4, 5, 6, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]
svg = lambda src: figures(src)[-1][0]
thin = [svg('plot(1:3, type = "n"); %s' % s).count('stroke-width="0.01"') for s in (
    "lines(1:3, lwd = 0)", "abline(h = 2, lwd = 0)", "abline(0, 1, lwd = 0)", "segments(1, 1, 2, 2, lwd = 0)", "points(1:3, lwd = 0)",
    "points(1:3, pch = 16, lwd = 0)", "lines(1:3)")]
key = [svg('plot(1:3, type = "n"); legend("top", "a", pch = 22%s)' % a).count('fill="#0000FF" stroke="') for a in (', pt.bg = "blue"', "")]
print(json.dumps({"ten": {p: drawn(p, 10) for p in PCH}, "small": [drawn(p, 0.5)[0][0] for p in (1, 20)],
                  "wide": [drawn(p, 1, 7)[2] for p in PCH], "nobg": [drawn(21, 1, bg=b)[1] for b in (None, g._BACKGROUND)],
                  "stroke": [g._stroke(w) for w in (0, 0.005, 0.0099, 0.01, 0.0101, 0.02, 1, 7)], "thin": thin, "key": key}))
`);
  // (R 4.5.3's pdf(), 12-point text, cex = 10: how far each symbol reaches right, up and down from its point, in points)
  const [square, circle, up, down] = [[27, 27, 27], [27, 27, 27], [36.36, 41.99, 20.99], [36.36, 20.99, 41.99]];
  const same = (v: number) => [v, v, v];
  const reach: Record<string, number[]> = {
    0: square, 1: circle, 2: up, 3: same(38.18), 4: same(27), 5: same(38.18), 6: down, 15: square, 16: circle, 17: up, 18: same(27),
    19: circle, 20: same(18), 21: circle, 22: same(23.93), 23: same(33.84), 24: up, 25: down,
  };
  for (const [pch, want] of Object.entries(reach)) {
    const [box, fill, line] = got.ten[pch], k = Number(pch);
    // (a triangle is 1% wider than R's: the renderer's own shape)
    want.forEach((w, i) => assert.ok(Math.abs(box[i] - w) <= (w === 36.36 ? 0.4 : 0.02), `pch ${pch}: ${box} for ${want}`));
    assert.equal(fill, k <= 6 ? "none" : k <= 20 ? "#FF0000" : "#0000FF", `pch ${pch}'s fill`);
    assert.deepEqual(line, k >= 15 && k <= 18 ? null : ["#FF0000", "1"], `pch ${pch}'s border`);
  }
  assert.deepEqual(got.small, [1.35, 0.9], "a symbol's size goes with cex");
  assert.deepEqual(got.wide, Object.keys(reach).map((k) => (+k >= 15 && +k <= 18 ? null : ["#FF0000", "7"])));
  assert.deepEqual(got.nobg, ["none", "transparent"], "no bg, no fill");
  assert.deepEqual(got.stroke, [0.01, 0.01, 0.01, 0.01, 0.0101, 0.02, 1, 7], "R's svg() draws no line thinner than lwd = 0.01's");
  assert.deepEqual(got.thin, [1, 1, 1, 1, 3, 0, 0]);
  assert.deepEqual(got.key, [1, 0], "legend(pt.bg =) fills the key's symbol");
});

test("R graphics: labels of passed-on arguments and values, and arguments that only show in the drawing, as in R", () => {
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
def page(src):
    figures(src)
    return pages[-1]
figures('x <- c(1, 3, 2); y <- c(4, 6, 9); h <- function(...) plot(...); g <- function(a, b) h(a, b); f <- factor(c("a", "b")); '
        'd <- data.frame(v = c(1, 2, 3, 5), g = factor(c("a", "b", "a", "b"))); plot(1)')
labels = [[p.xlab, p.ylab] for p in map(page, (
    'do.call(plot, list(c(1, 3, 2), c(4, 6, 9)))', 'do.call(plot, list(1:3, c(4L, 6L, 9L)))',
    'do.call("plot", list(c(TRUE, FALSE), c(1.5, 1e10)))', 'do.call(plot, list(quote(x), y))', 'h(x, y)', 'g(x, y)',
    'h(x + 1, y)', 'plot(table(c(1, 1, 2)))', 'h(table(x))', 'matplot(y = matrix(1:6, 3))',
    'plot(f, 1:2, horizontal = TRUE)', '(function(...) qqplot(...))(x, y)', '(function(...) matplot(...))(x, y)',
    'plot(v ~ g, d, horizontal = TRUE)', 'boxplot(v ~ g, d, pars = list(xlab = "X", main = "M"))'))]
kinds = lambda p, kind: [i for i in p.items if i[0] == kind]
pch = [i[3]["pch"] for i in kinds(page('(function(m, pch = NULL) matplot(m, pch = pch))(matrix(1:4, 2))'), "xy")]
legend = lambda a: page('plot(1:3, type = "n"); legend("top", c("a", "b"), %s)' % a)
fills = [i[2] for i in kinds(legend('fill = c(2, NA)'), "rect")][1:]
inks = [i[4] for i in kinds(legend('text.col = NA, title.col = NA, title = "T"'), "text")]
boxes = [[i[2] for i in kinds(page(src), "rect")] for src in ('boxplot(1:4, col = NULL)', 'boxplot(1:4)', 'plot(f, 1:2, col = NULL)')]
print(json.dumps([labels, pch, fills, inks, boxes]))
`);
  // (R 4.5.3's own labels, read from the text in its pdf(compress = FALSE) output)
  assert.deepEqual(got[0], [
    ["c(1, 3, 2)", "c(4, 6, 9)"], ["1:3", "c(4L, 6L, 9L)"], ["c(TRUE, FALSE)", "c(1.5, 1e+10)"], ["x", "c(4, 6, 9)"], ["x", "y"], ["a", "b"],
    ["x + 1", "y"], ["", "table(c(1, 1, 2))"], ["x", "table(x)"], ["x[, 1L]", "matrix(1:6, 3)"],
    ["y", "x"], ["x", "y"], ["x", "y"], ["v", "g"], ["g", "v"],
  ]);
  assert.deepEqual(got[1], ["1", "2"], "matplot(pch = NULL) is its default, the columns' numbers");
  assert.deepEqual(got[2], ["#DF536B", null], "an NA fill leaves the key's box empty, its border drawn");
  assert.deepEqual(got[3], [null, null, null], "an NA text colour is the page's ink");
  assert.deepEqual(got[4], [[null], ["#d3d3d3"], [null, null]], "col = NULL leaves the boxes unfilled");
});

test("R graphics: the drawing functions' warnings have R's words", () => {
  const got = run(SHOW + `
out = []
s.write_err = lambda t: None
for src in ('plot(c(0, 1, 10), c(-1, 2, 30), log = "xy")', 'boxplot(1:4, notch = TRUE)', 'boxplot(c(1:4, 50), notch = TRUE, outline = FALSE)',
            'boxplot(list(a = 1:9, b = NA_real_, c = 2:6), notch = TRUE)', 'try(plot(-1:-3, log = "y"), silent = TRUE)'):
    s.last_warnings = []
    assert _rill.run_cell(src) == 0, _rill.cell_error()
    out.append([m for _, m in s.last_warnings])
print(json.dumps(out))
`);
  // (R 4.5.3's conditionMessage() of each statement's warnings; the corpus rows draw the same plots under suppressWarnings())
  const notch = "some notches went outside hinges ('box'): maybe set notch=FALSE";
  assert.deepEqual(got.slice(0, 4), [
    ["1 x value <= 0 omitted from logarithmic plot", "1 y value <= 0 omitted from logarithmic plot"], [notch], [notch], [notch],
  ]);
  assert.equal(got[4][0], "3 y values <= 0 omitted from logarithmic plot");
});

test("R graphics: labels, category axes and NULL colours are drawn as R draws them", () => {
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
def page(src):
    figures(src)
    return pages[-1]
D = 'd <- data.frame(x = 1:3, y = 4:6, f = factor(c("a", "b", "a"))); v <- c(1.5, 2); w <- c(2, 9); '
labels = [[p.xlab or "", p.ylab or ""] for p in (page(D + c) for c in (
    'plot(d$f, 1:3, xlab = "XX")', 'plot(d$f, 1:3, ylab = "YY")', 'plot(d$f, 1:3, xlab = "XX", horizontal = TRUE)',
    'plot(d$f, 1:3, horizontal = TRUE)', 'plot(d$f, 1:3, xlab = NULL)', 'plot(y ~ f, d, xlab = "XX", ylab = "YY")',
    'plot(y ~ f, d, xlab = "XX", horizontal = TRUE)', 'plot(y ~ f, d, ylab = "YY", horizontal = TRUE)', 'plot(y ~ f, d, xlab = NULL)',
    'plot(y ~ x, d, xlab = NULL)', 'plot(y ~ x, d, ylab = NULL)', 'plot(x ~ x, d)', 'plot(x ~ x, d, xlab = NULL, ylab = NULL)', 'plot(w ~ v, xlab = NULL)', 'plot(4:1)'))]
none = [len(page(c).items) for c in ('plot(1:3, col = NULL)', 'plot(1:3, type = "l", col = NULL)',
                                     'plot(1:3, type = "n"); points(1:3, col = NULL); lines(1:3, col = NULL)')]
rows = len(page(D + 'plot(y ~ x, d, subset = NULL, xlim = c(0, 4), ylim = c(0, 4))').items[0][1])
axis = [page('plot(1:3); axis(3, at = 1:3, labels = %s)' % l).items[-1][3] for l in ('c(NA, NA, NA)', 'c(TRUE, FALSE, NA)', 'c(FALSE, TRUE)', 'logical(0)')]
import re
numbers = lambda svg: re.findall(r'text-anchor="middle"[^>]*>([^<]*)<', svg)
bars = [numbers(figures(c)[0][0]) for c in ('plot(factor(c("a", "b", "a")))', 'barplot(1:3)', 'barplot(c(u = 1, v = 2))')]
names = []
for c in ('barplot(1:3, names.arg = c("a", NA, "c"))', 'barplot(1:3, names.arg = NA)', 'barplot(1:3, names.arg = "a")',
          'barplot(1:3, names.arg = c(TRUE, FALSE, TRUE))', 'barplot(1:3, names.arg = c(FALSE, TRUE, TRUE))', 'barplot(1:4, names.arg = TRUE)',
          'barplot(matrix(1:4, 2), beside = TRUE, names.arg = c("a", NA))', 'barplot(matrix(1:4, 2), beside = TRUE, names.arg = c(TRUE, TRUE))'):
    names.append([[round(t, 6) for t in page(c).items[-1][2]], page(c).items[-1][3]])
for c in ('boxplot(list(1:3, 4:6), names = c("a", NA))', 'boxplot(list(1:3, 4:6), names = c(TRUE, FALSE))', 'boxplot(list(1:3, 4:6), names = c(NA, TRUE))',
          'boxplot(list(1:3, 4:6), names = c(TRUE, TRUE), at = c(1, 4))'):
    names.append(list(page(c).xaxis))
names.append(page('plot(table(c("a", NA), useNA = "ifany"))').xaxis[1])
fills = [[i[2] for i in page(c).items if i[0] == "rect"] for c in (
    'barplot(matrix(1:4, 2), beside = TRUE, col = c("#010000", "#020000", "#030000"))', 'barplot(matrix(1:4, 2), col = c("#010000", "#020000", "#030000"))',
    'barplot(matrix(c(1, NA, 2, 3), 2), beside = TRUE, col = c("#010000", "#020000", "#030000", "#040000"))')]
greys = [i[2] for i in page('barplot(matrix(1:4, 2), beside = TRUE)').items if i[0] == "rect"]
s.write_err = lambda t: None
s.last_warnings = []
_rill.run_cell('try(plot(numeric(0)), silent = TRUE)')
print(json.dumps([labels, none, rows, axis, bars, [m for _, m in s.last_warnings], names, fills, greys]))
`);
  // (the labels, axes and colours read from R 4.5.3's pdf(compress = FALSE) output of the same calls)
  assert.deepEqual(got[0], [
    ["XX", "y"], ["x", "YY"], ["XX", "x"], ["y", "x"], ["", "y"], ["XX", "YY"], ["y", "XX"], ["YY", "f"], ["", "y"],
    ["1:3", "y"], ["x", "4:6"], ["Index", "x"], ["Index", "1:3"], ["c(1.5, 2)", "w"], ["Index", "4:1"],
  ]);
  assert.deepEqual(got[1], [0, 0, 0], "col = NULL draws nothing");
  assert.equal(got[2], 0, "subset = NULL keeps no row");
  assert.deepEqual(got[3], [["", "", ""], ["1", "2", "3"], ["", "", ""], ["1", "2", "3"]], "the first logical label decides for all");
  assert.deepEqual(got[4], [["a", "b"], [], ["u", "v"]], "the bars' axis has names only");
  const [lo, hi] = ["no non-missing arguments to min; returning Inf", "no non-missing arguments to max; returning -Inf"];
  assert.deepEqual(got[5], [lo, hi, lo, hi]);
  assert.deepEqual(got[6], [
    [[0.7, 3.1], ["a", "c"]], [[], []], [[1.9], ["a"]], [[0.7, 1.9, 3.1], ["0.7", "1.9", "3.1"]], [[], []], [[2.5], ["2.5"]], [[2], ["a"]],
    [[2, 5], ["2", "5"]], [[1], ["a"]], [[1, 2], ["1", "2"]], [[], []], [[1, 4], ["1", "4"]], ["a", ""],
  ], "names under bars and boxes: none for NA, the positions for TRUE");
  const [one, two, three, four] = ["#010000", "#020000", "#030000", "#040000"];
  assert.deepEqual(got[7], [[one, two, three, one], [one, two, one, two], [one, three, four]], "colours go over all the bars side by side");
  assert.deepEqual(got[8].slice(0, 2), got[8].slice(2), "the default greys start again in each group");
});

test("R graphics: a notebook cell whose first plot has no room leaves nothing to the next cell", () => {
  const got = run(SHOW + `
s.write_err = lambda t: None
out = []
for src in ('par(mar = c(40, 1, 1, 1)); plot(1:3)', 'plot(1:3); points(1:3)', 'lines(1:3)', 'par(mar = c(40, 1, 1, 1)); plot(1:3)',
            'stopifnot(par("mar") == c(5.1, 4.1, 4.1, 2.1)); par(mfrow = c(1, 2)); plot(1:3)', 'plot(1:3)'):
    shown.clear()
    status = _rill.run_cell(src)
    out.append([_rill.cell_error()[0] if status else "", len(shown)])
print(json.dumps(out))
`);
  assert.deepEqual(got, [["figure margins too large", 0], ["", 1], ["plot.new has not been called yet", 0], ["figure margins too large", 0], ["", 1], ["", 1]]);
});

test("R graphics: ticks, greys and wide windows at the limits of what R draws", () => {
  // (each number a little inside and outside, read from R 4.5.3: axis()'s ticks from
  // pdf(compress = FALSE), the greys from gray.colors(n), the wide window's ticks from axTicks(2))
  const got = run(SHOW + `
from _rill import graphics as g, plots
ticks = []
for w in ("0, 10", "-5, 1", "100, 110"):
    lo, hi = (float(v) for v in w.split(","))
    row = []
    for k in ("1.192e-7", "1.193e-7"):
        for at in ("%r - %s * %r" % (lo, k, hi - lo), "%r + %s * %r" % (hi, k, hi - lo)):
            seen = []
            add = g._add
            g._add = lambda sess, page, item: (seen.append(item), add(sess, page, item))
            figures("plot(1:2); par(usr = c(%s, 0, 1)); axis(1, at = c(%r, %s))" % (w, lo + (hi - lo) / 2, at))
            g._add = add
            row.append(len([i for i in seen if i[0] == "axis"][-1][2]))
    ticks.append(row)
wide = figures("plot(c(0, 1.6e308, 8e307))")[0][0]
import re
# (a given tick outside by exactly 2^-23 of the width: R's PDF output has the tick and no label; at 1.19e-7 it has both)
edge = [re.findall(">(LO|MID|HI)<", figures(
    'plot(1:2); par(usr = c(0, 1, 0, 1)); axis(3, at = c(-%s, 0.5, 1 + %s), labels = c("LO", "MID", "HI"))' % (d, d))[0][0])
    for d in ("2^-23", "1.19e-7")]
print(json.dumps([ticks, [plots._greys(n) for n in (1, 3, 24)], re.findall(r">([0-9.]+e[+]307|[0-9.]+e[+]308|0[.]0e[+]00)<", wide), "nan" in wide or "inf" in wide, edge]))
`);
  assert.deepEqual(got[4], [["MID"], ["LO", "MID", "HI"]]);
  assert.deepEqual(got[0], [[2, 2, 1, 1], [2, 2, 1, 1], [2, 2, 1, 1]], "a given tick is drawn up to 2^-23 of the window outside it");
  assert.deepEqual(got[1], [["#4d4d4d"], ["#4d4d4d", "#aeaeae", "#e6e6e6"],
    ["#4d4d4d", "#5a5a5a", "#666666", "#707070", "#7a7a7a", "#828282", "#8a8a8a", "#919191", "#989898", "#9f9f9f", "#a5a5a5", "#ababab",
      "#b1b1b1", "#b6b6b6", "#bcbcbc", "#c1c1c1", "#c6c6c6", "#cbcbcb", "#d0d0d0", "#d4d4d4", "#d9d9d9", "#dddddd", "#e1e1e1", "#e6e6e6"]]);
  assert.deepEqual(got[2], ["0.0e+00", "5.0e+307", "1.0e+308", "1.5e+308"]);
  assert.equal(got[3], false);
});

const LINES = SHOW + `
from _rill import graphics as g, plots
def segments(src):
    """The lines drawn on the last plot of src, each end as fractions of the plot region, and the last page."""
    pages, new_page = [], g._new_page
    g._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
    try:
        figures("graphics.off()")
        figures(src)
    finally:
        g._new_page = new_page
    x0, x1, y0, y1 = pages[-1].usr0
    return [[f for x, y in zip(p.xs, p.ys) for f in ((x - x0) / (x1 - x0), (y - y0) / (y1 - y0))]
            for p in g._panel(pages[-1]).primitives if type(p).__name__ == "Line"], pages[-1]
`;

test("R graphics: type b's segments end where R's do, whatever the layout and the margins", () => {
  // (the first segment's ends in R 4.5.3's svg(), as fractions of the plot region)
  const R: Record<string, number[]> = {
    "1": [0.0455, 0.28544, 0.26006, 0.71456], "par(mfrow = c(2, 2))": [0.05488, 0.30417, 0.2507, 0.69584],
    "par(mfrow = c(3, 3))": [0.06148, 0.31737, 0.24408, 0.68262], "par(mfrow = c(1, 2))": [0.04649, 0.28745, 0.25904, 0.71255],
    "par(mar = c(12, 12, 4, 4))": [0.0488, 0.29206, 0.25675, 0.70794], "par(mar = c(1, 1, 1, 1))": [0.04381, 0.28207, 0.26175, 0.71793],
    'par(pty = "s")': [0.04571, 0.28585, 0.25985, 0.71415], "layout(matrix(1:4, 2))": [0.05488, 0.30417, 0.2507, 0.69584],
    "par(oma = c(3, 3, 3, 3))": [0.04798, 0.29041, 0.25758, 0.7096],
  };
  const got = run(LINES + `
print(json.dumps([segments(s + '; plot(1:5, c(2, 4, 3, 5, 1), type = "b")')[0][0] for s in json.loads(r"""${JSON.stringify(Object.keys(R))}""")]))
`);
  Object.entries(R).forEach(([src, want], k) => want.forEach((w, i) =>
    assert.ok(Math.abs(got[k][i] - w) < 5e-5, `${src}: ${got[k]} for ${want}`)));
});

test("R graphics: type b leaves out what is shorter than two gaps, and draws equal distances alike", () => {
  const got = run(LINES + `
limits = []
for before, cex in (("1", 1), ("par(mfrow = c(2, 2))", 0.83), ("par(mfrow = c(3, 3))", 0.66), ("par(mar = c(12, 12, 4, 4))", 1)):
    for dx, dy in ((1, 0), (0, 1), (0.6, 0.8)):
        row = []
        for k in (1 - 1e-6, 1 - 1e-9, 1 + 1e-9, 1 + 1e-6):
            plot = '%s; plot(1:2, type = "n"); par(usr = c(0, 1, 0, 1)); ' % before
            w, h = segments(plot)[1].pin
            n = 0.2 * cex * k
            row.append(len(segments(plot + 'lines(c(0.3, %r), c(0.3, %r), type = "b")' % (0.3 + dx * n / w, 0.3 + dy * n / h))[0]))
        limits.append(row)
even = [len(segments('plot(seq(0, %s, by = %s), rep(1, 27), type = "b", xlim = c(0, %s))' % (80 * s, 3 * s, 80 * s))[0]) for s in (0.1, 1, 10)]
# (points exactly two gaps apart in each region: the window is the region in inches)
exact = []
for before, cex in (("1", 1), ("par(mfrow = c(2, 2))", 0.83), ("par(mfrow = c(3, 3))", 0.66), ("par(mar = c(12, 12, 4, 4))", 1)):
    plot = '%s; plot(1:2, type = "n"); ' % before
    w, h = segments(plot)[1].pin
    at = ", ".join(repr(0.2 * cex * i) for i in range(6))
    exact.append([len(segments(plot + 'par(usr = c(0, %r, 0, %r)); lines(%s, type = "b")' % (w, h, xy))[0])
                  for xy in ("c(%s), rep(0.5, 6)" % at, "rep(0.5, 6), c(%s)" % at)])
# (a repeated point, and short segments where the numbers are large: the first and the last have no segment)
large = [len(segments(src)[0]) for src in (
    'plot(1:2, type = "n"); lines(c(1e16, 1e16), c(1, 1), type = "b")',
    'plot(c(0, 0.0374, 1), c(1e12, 1e12, 1e12 + 3), type = "b")', 'plot(c(0, 1e308, 1.01e308), c(1, 2, 2), type = "b")')]
print(json.dumps([limits, even, exact, large]))
`);
  assert.deepEqual(got[3], [0, 1, 1]);
  // (R 4.5.3's pdf(): none at 1 - 1e-6 and 1 - 1e-9 times two gaps, one at 1 + 1e-9 and 1 + 1e-6)
  assert.deepEqual(got[0], Array(12).fill([0, 0, 1, 1]));
  // (exactly two gaps apart: R draws 16, 13 and 16 of these 26, by its rounding; design/rill.md, section 14)
  assert.deepEqual(got[1], [26, 26, 26]);
  assert.deepEqual(got[2], Array(4).fill([5, 5]));
});

test("R graphics: symbols and text shrink with par(mfrow), par(mfcol) and layout() as R's do, mtext() doesn't", () => {
  const got = run(SHOW + `
import re
def sizes(before):
    svg = figures(before + """; plot(c(1, 2, 3), c(1, 2, 3), main = "MAIN", xlab = "XLAB", ylab = "YLAB", sub = "SUB")
points(2, 1.5, cex = 2); matpoints(2, 1.2, pch = "Q"); text(2, 2.5, "TEXT"); text(1.5, 2.5, "BIG", cex = 2); mtext("MTEXT")
axis(4, at = 2, labels = "AXIS"); legend("topleft", "KEY", pch = 1); title(main = "OWN", cex.main = 2)""")[-1][0]
    size = {w: float(s) for s, w in re.findall(r'<text [^>]*font-size="([0-9.]+)"[^>]*>([^<]*)<', svg)}
    return [sorted(set(float(r) for r in re.findall(r'<circle [^>]*r="([0-9.]+)"', svg))),
            [size.get(w) for w in ("XLAB", "YLAB", "SUB", "Q", "TEXT", "AXIS", "KEY", "BIG", "MTEXT", "MAIN", "OWN")]
            + [float(s) for s in re.findall(r'<g font-size="([0-9.]+)"><text [^>]*>1.0<', svg)]]
print(json.dumps([sizes(s) for s in ("1", "par(mfrow = c(1, 2))", "par(mfrow = c(2, 2), mar = c(4, 4, 2, 1))",
    "par(mfcol = c(2, 2), mar = c(4, 4, 2, 1))", "layout(matrix(1:4, 2))", "par(mfrow = c(3, 3), mar = c(4, 4, 2, 1))", "par(mfcol = c(3, 1))")]))
`);
  // (R 4.5.3's pdf(): radii 2.70, 2.24 and 1.78, twice that at cex = 2; text of 12, 10 and 8 points, whole points
  // there; mtext() 12 in each)
  const factors = [1, 1, 0.83, 0.83, 0.83, 0.66, 0.66], radius: Record<string, number> = { 1: 2.7, 0.83: 2.24, 0.66: 1.78 };
  factors.forEach((f, k) => {
    const [radii, text] = got[k];
    assert.equal(radii.length, 2, `${k}: ${radii}`);
    [radius[f], 2 * radius[f]].forEach((r, i) => assert.ok(Math.abs(radii[i] - r) <= 0.011, `${k}: ${radii}`));
    const want = [...Array(7).fill(12 * f), 24 * f, 12, 14 * f, 24 * f, 10.5 * f];
    want.forEach((w, i) => assert.ok(Math.abs(text[i] - w) < 0.011, `${k}: ${text} for ${want}`));
  });
});

test("R graphics: an arrow shorter than 1/1000 inch keeps its shaft and has no head, whatever the layout and the margins", () => {
  const got = run(SHOW + `
import re
from _rill import graphics as g
pages, new_page = [], g._new_page
g._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
seen, warn = [], s.warn
s.warn = lambda m, *a: seen.append(m)
def drawn(before, dx, dy, code=2):
    plot = before + '; plot(1:2, type = "n"); par(usr = c(0, 1, 0, 1)); '
    figures("graphics.off()"); figures(plot)
    w, h = pages[-1].pin
    seen.clear()
    svg = figures(plot + 'arrows(0.3, 0.3, %r, %r, code = %d, col = "red", lwd = 2)' % (0.3 + dx / w, 0.3 + dy / h, code))[-1][0]
    paths = re.findall(r'<path d="([^"]*)" stroke="#FF0000" stroke-width="2" stroke-linecap="round"', svg)
    # (the strokes: a shaft, and two for a head)
    return [sum(d.count("M") for d in paths), len(seen)]
R = ("1", "par(mfrow = c(2, 2))", "par(mfrow = c(3, 3), mar = c(4, 4, 2, 1))", "par(mar = c(12, 12, 4, 4))")
print(json.dumps([[[drawn(b, *d) for d in ((n, 0), (0, n))] for n in (0.000999, 0.001001)] for b in R]
                 + [[drawn("1", n, 0, code) for code in (0, 1, 2, 3)] for n in (0, 1e-9, 0.0005)]))
`);
  // (strokes and warnings, as in R 4.5.3's pdf())
  for (const k of [0, 1, 2, 3]) assert.deepEqual(got[k], [[[1, 1], [1, 1]], [[3, 0], [3, 0]]], `region ${k}`);
  for (const k of [4, 5, 6]) assert.deepEqual(got[k], [[1, 0], [1, 1], [1, 1], [1, 1]], `length ${k}`);
});

test("R graphics: each arrow shorter than 1/1000 inch gives a warning, and length = 0 gives neither warning nor head", () => {
  const got = run(SHOW + `
import re
W = "  zero-length arrow is of indeterminate angle and so skipped\\n"
def warned(src):
    return _rill.run_cases([["x", "plot(1:2); " + src]])[0]["stderr"].count(W)
def strokes(src):
    svg = figures('plot(1:2, type = "n"); ' + src)[-1][0]
    return sum(d.count("M") for d in re.findall(r'<path d="([^"]*)" stroke="#FF0000"', svg))
A = ["arrows(c(1, 1.5), 1, c(1, 1.5), 1%s)", "arrows(c(1, 1.2, 1.5), 1, c(1, 1.4, 1.5), 1%s)", "arrows(1, 1, 1, 1%s)", "arrows(1, 1, 2, 2%s)"]
heads = ["", ", length = 1e-300"] + [", length = 0, code = %d" % k for k in (1, 2, 3)]
print(json.dumps([[[warned(a % h), strokes(a % (h + ', col = "red"'))] for a in A] for h in heads]))
`);
  // (warnings and strokes in R 4.5.3's pdf(): two short arrows; a long one between two short; one short; one long)
  const some = [[2, 2], [2, 5], [1, 1], [0, 3]], none = [[0, 2], [0, 3], [0, 1], [0, 1]];
  assert.deepEqual(got, [some, some, none, none, none]);
});

test("R graphics: lines without col are drawn in the page's ink, as points are", () => {
  // (R 4.5.3 draws them black, par("col"); the page's ink is black on a light page and light on a dark one)
  const got = run(SHOW + `
import re
plain = ["plot(1:3, type = 'l')", "plot(1:3, type = 'b')", "plot(1:3, type = 'o')", "plot(1:3, type = 'n'); lines(3:1)", "curve(sin, 0, 1)", "plot(sin, 0, 1)",
         "plot(1:3, type = 'n'); abline(0, 1)", "plot(1:3, type = 'n'); abline(h = 2, v = 2)", "qqnorm(1:5); qqline(1:5)",
         "plot(1:3, type = 'n'); legend('top', 'a', lty = 1)", "boxplot(1:9)"]
def strokes(src):
    return sorted(set(re.findall(r'stroke="([^"]*)"', "".join(map(str, figures(src))))))
print(json.dumps([[strokes(s) for s in plain], strokes("plot(1:3, type = 'l', col = 'red')"), strokes("plot(1:3, type = 'l', col = 'black')"),
                  strokes("matplot(cbind(1:3, 3:1), type = 'l')")]))
`);
  for (const strokes of got[0]) assert.deepEqual(strokes, ["currentColor"]);
  assert.deepEqual(got.slice(1), [["#FF0000", "currentColor"], ["#000000", "currentColor"], ["#000000", "#DF536B", "currentColor"]],
    "a colour that is given stays (the frame has the page's ink), and matplot() starts with black and red");
});

test("R graphics: a formula's axis names are its variables' names, and a number in quotes is that number's colour", () => {
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
def page(src):
    figures(src)
    return pages[-1]
D = ('d <- data.frame(v = c(1, 2, 3, 5), g = factor(c("a", "b", "a", "b"))); n <- data.frame(y = c(1, 2, 3, 5), 1:4, 1:4, 4:1, 4:1); k <- factor(c("a", "b", "a", "b")); '
     'f <- data.frame(y = c(1, 2, 3, 5), k, k, k, k); names(n) <- names(f) <- c("y", "hp", "a b", "2020", "if"); ')
q = chr(96)
labels = [[p.xlab or "", p.ylab or ""] for p in (page(D + c.replace("'", q)) for c in (
    "boxplot(v ~ g, d, horizontal = TRUE)", 'boxplot(v ~ g, d, horizontal = TRUE, xlab = "XX")', "boxplot(v ~ g, d, horizontal = TRUE, xlab = NULL)",
    "plot(y ~ hp, n)", "plot(y ~ 'a b', n)", "plot(y ~ '2020', n)", "plot(y ~ 'if', n)", "plot(y ~ hp, f)", "plot(y ~ 'a b', f)", "plot(y ~ '2020', f)", "plot(y ~ 'if', f)",
    "plot(y ~ factor(hp), n)", "plot(y ~ factor('a b'), n)", "plot(y ~ factor('2020'), n)", "plot(y ~ factor('if'), n)", "plot(hp ~ 'a b', n)", "plot(mpg ~ hp, mtcars)"))]
fills = [[i[2] for i in page('boxplot(1:4, col = "%s")' % c).items if i[0] == "rect"] for c in ("0", "1", "2", "8", "9", "10", "02", "16", "1000", "2147483647", "0" * 5000 + "2", "0" * 5000)]
refused = {}
D2 = 'd <- data.frame(y = c(1, 2, 3, 50), x = 1:4, g = c("a", "b", "a", "b")); fo <- y ~ x; plot(1:3); '
for src in ('points(y ~ x, d, subset = x > 2)', 'points(fo, d, col = nosuch)', 'points(data = d, y ~ x)', 'points(formula = y ~ x, data = d)', 'lines(y ~ x, d, subset = x > 2)', 'text(y ~ x, d, labels = "a", subset = x > 2)',
            'boxplot(1:4, col = "2.5")', 'boxplot(1:4, col = "1e1")', 'boxplot(1:4, col = "2147483648")', 'boxplot(1:4, col = strrep("1", 5000))', 'boxplot(1:4, col = "2a")'):
    refused[src] = _rill.run_cell(D2 + src) != 0 and "t support" in _rill.cell_error()[0]
print(json.dumps([labels, fills, refused]))
`);
  // (a name alone has no backticks, numeric or factor, and one inside factor() keeps them; the labels and fills read from R 4.5.3's pdf(compress = FALSE) output of the same calls)
  assert.deepEqual(got[0], [
    ["v", "g"], ["XX", "g"], ["", "g"],
    ["hp", "y"], ["a b", "y"], ["2020", "y"], ["if", "y"], ["hp", "y"], ["a b", "y"], ["2020", "y"], ["if", "y"],
    ["factor(hp)", "y"], ["factor(`a b`)", "y"], ["factor(`2020`)", "y"], ["factor(`if`)", "y"], ["a b", "hp"], ["hp", "mpg"],
  ]);
  const [black, red, grey, yellow] = ["#000000", "#DF536B", "#9E9E9E", "#F5C710"];
  assert.deepEqual(got[1], [[null], [black], [red], [grey], [black], [red], [red], [grey], [grey], [yellow], [red], [null]]);
  for (const [src, refused] of Object.entries(got[2])) assert.equal(refused, true, src);
});

test("R graphics: labels, lines and symbols of curve(), lines(), points(), matplot() and a table's plot", () => {
  // (labels, places, widths, line types, symbols and colours read from R 4.5.3's pdf(compress = FALSE) output of the same
  // calls; the places turned back into the plot's units with par("usr"))
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (pages.append(page), new_page(sess, page))[1]
def page(src):
    figures(src)
    return pages[-1]
def labels(src):
    p = page(src)
    return [p.xlab, p.ylab, p.main]
def drawn(src, *style):
    return [[[[round(v, 3) for v in q] for q in i[1]], i[2]] + [i[3][k] for k in style] for i in page(src).items if i[0] == "xy"]
def names(src):
    p = page(src)
    return [p.xlab, list(p.xaxis[0]), list(p.xaxis[1])]
lab = [labels(c) for c in ("curve(sin, 0, 1)", "f <- function(z) z^2; curve(f, 0, 1)", "curve(x^2 + 1, 0, 1)", "curve(sin, 0, 1, xlab = NULL)",
    "curve(sin, 0, 1, xlab = 'XX')", "curve(f, 0, 1, ylab = 'YY', main = 'MM')", "plot(list(x = 1:3, y = 4:6))",
    "m <- cbind(aa = 1:3, bb = 4:6); plot(m)", "d <- data.frame(pp = 1:3, qq = 4:6); plot(d)",
    "matplot(cbind(1:3, 4:6))", "matplot(1:3, cbind(1:3, 4:6))", "matplot(cbind(1:3, 4:6), main = 'MM', sub = 'SS')")]
sub = [i[1] for i in pages[-1].items if i[0] == "mtext"]
curves = [drawn("curve(sin, 0, 1, n = 3%s)" % a, "lwd", "pch", "cex") for a in ("", ", lwd = 3", ", type = 'p'", ", type = 'n'")]
empty = "plot(1:3, type = 'n'); "
adds = [drawn(empty + a) for a in ("lines(1:3)", "points(1:3)", "lines(1:3, type = 'p')", "points(1:3, type = 'l')", "lines(1:3, type = 'n'); points(1:3, type = 'n')")]
logs = [drawn("plot(c(1, 10, 100), log = '%s', type = 'n'); %s(c(1, 10, 100))" % (l, f)) for f in ("lines", "points") for l in ("xy", "x", "y")]
again = [drawn("matplot(%s, type = 'l')" % a) for a in ("cbind(1:2, 2:1), cbind(1:2, 3:4, 5:6)", "cbind(1:2, 2:1, c(1.5, 1.2)), cbind(1:2, 3:4)")]
series = [i[3] for i in page("matplot(matrix(1:128, 2), type = 'b')").items if i[0] == "xy"]
mlog = [drawn("plot(c(1, 100), %stype = 'n'); matlines(1:2, cbind(c(1, 100), c(100, 1)))" % l) for l in ("log = 'xy', ", "log = 'x', ", "")]
size = [drawn("matplot(cbind(1:2, 3:4)%s)" % a, "cex") for a in ("", ", cex = NULL", ", cex = 1", ", cex = 2", ", type = 'n'")]
tables = [names("plot(table(%s))" % a) for a in ("kk = c('a', 'b', 'b')", "c('a', 'b', 'b')", "c(1, 1, 10, 2, 3.5)", "c(-1, 5, 5, 20)", "c('10', '9', 'x')")]
print(json.dumps([lab, sub, curves, adds, logs, again, [[c["col"] for c in series[:8]], [c["lty"] for c in series[:8]], "".join(c["pch"] for c in series)],
                  mlog, size, tables]))
`);
  assert.deepEqual(got[0], [
    ["x", "sin(x)", null], ["x", "f(x)", null], ["x", "x^2 + 1", null], ["x", "sin(x)", null], ["XX", "sin(x)", null], ["x", "YY", "MM"],
    ["list(x = 1:3, y = 4:6)$x", "list(x = 1:3, y = 4:6)$y", null], ["aa", "bb", null], ["pp", "qq", null],
    ["", "cbind(1:3, 4:6)", null], ["1:3", "cbind(1:3, 4:6)", null], ["", "cbind(1:3, 4:6)", "MM"],
  ]);
  assert.deepEqual(got[1], [["SS"]]);
  const arc = [[0, 0], [0.5, 0.479], [1, 0.841]];
  assert.deepEqual(got[2], [[[arc, "l", 1, 1, 1]], [[arc, "l", 3, 1, 1]], [[arc, "p", 1, 1, 1]], []], "a line of width 1, circles of size 1, nothing for n");
  const up = [[1, 1], [2, 2], [3, 3]];
  assert.deepEqual(got[3], [[[up, "l"]], [[up, "p"]], [[up, "p"]], [[up, "l"]], []], "lines() joins, points() marks, n draws nothing");
  const at = { xy: [[0, 0], [0.301, 1], [0.477, 2]], x: [[0, 1], [0.301, 10], [0.477, 100]], y: [[1, 0], [2, 1], [3, 2]] };
  assert.deepEqual(got[4], ["l", "p"].flatMap((t) => [at.xy, at.x, at.y].map((p) => [[p, t]])), "logarithmic places on logarithmic axes only");
  assert.deepEqual(got[5], [
    [[[[1, 1], [2, 2]], "l"], [[[2, 3], [1, 4]], "l"], [[[1, 5], [2, 6]], "l"]],
    [[[[1, 1], [2, 2]], "l"], [[[2, 3], [1, 4]], "l"], [[[1.5, 1], [1.2, 2]], "l"]],
  ], "the matrix with fewer columns starts again at its first");
  const [colours, types, symbols] = got[6];
  assert.deepEqual(colours, ["#000000", "#DF536B", "#61D04F", "#2297E6", "#28E2E5", "#CD0BBC", "#000000", "#DF536B"]);
  assert.deepEqual(types, [1, 2, 3, 4, 5, 1, 2, 3]);
  assert.equal(symbols, "1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ12");
  const cross = (x: number, lo: number, hi: number, x0: number) => [[[[x0, lo], [x, hi]], "l"], [[[x0, hi], [x, lo]], "l"]];
  assert.deepEqual(got[7], [cross(0.301, 0, 2, 0), cross(0.301, 1, 100, 0), cross(2, 1, 100, 1)]);
  const two = (cex: number) => [[[[1, 1], [2, 2]], "p", cex], [[[1, 3], [2, 4]], "p", cex]];
  assert.deepEqual(got[8], [two(1), two(1), two(1), two(2), []], "cex = NULL is size 1");
  assert.deepEqual(got[9], [
    ["kk", [1, 2], ["a", "b"]], ["", [1, 2], ["a", "b"]], ["", [1, 2, 3.5, 10], ["1", "2", "3.5", "10"]], ["", [-1, 5, 20], ["-1", "5", "20"]],
    ["", [1, 2, 3], ["10", "9", "x"]],
  ], "a table's dimension names the axis, and names that are numbers are places");
});

test("R graphics: an error in an argument of a formula's plot has the header of the program's own call, or none", () => {
  // (the first line of each error in R 4.5.3. Where R names a call the program didn't write there is no header; an error in a
  // call of the program's, or in the function that wrote the argument, keeps its own)
  const cases: [string, string][] = [
    ["f <- function(d, keep) plot(y ~ x, d, ylim = keep); f(data.frame(x = 1:4, y = 1:4))",
      "Error: argument \"keep\" is missing, with no default"],
    ["f <- function(d) plot(y ~ x, d, ylab = nosuch); f(data.frame(x = 1:4, y = 1:4))",
      "Error in f(data.frame(x = 1:4, y = 1:4)) : object 'nosuch' not found"],
    ["d <- data.frame(x = 1:4, y = 1:4); f <- function(...) plot(y ~ x, d, ...); g <- function() f(ylim = nosuch); g()",
      "Error in g() : object 'nosuch' not found"],
    ["f <- function(d) boxplot(y ~ g, d, subset = y + \"a\"); f(data.frame(y = 1:4, g = c(\"a\", \"b\")))",
      "Error in y + \"a\" : non-numeric argument to binary operator"],
    ["x <- 1:4; y <- 1:4; f <- function(n) if (n == 0) stop(\"no\") else plot(y ~ x, subset = f(n - 1)); f(2)",
      "Error in f(n - 1) : no"],
  ];
  const got = run(`
import json, _rill
programs = json.loads(${JSON.stringify(JSON.stringify(cases.map(([program]) => program)))})
print(json.dumps([_rill.run_cases([["x", p]])[0]["stderr"].split("\\nCalls: ")[0].rstrip("\\n") for p in programs]))
`);
  assert.deepEqual(got, cases.map(([, header]) => header));
});

test("R graphics: curve(), matplot() and plot() of functions and tables as drawn, and what an error leaves", () => {
  const got = run(SHOW + `
import html, re
def drawn(src, fails=False):
    shown.clear()
    assert (_rill.run_cell(src) != 0) == fails, _rill.cell_error()
    svg = shown[-1]["image/svg+xml"]
    texts = [html.unescape(re.sub("<[^>]*>", "", t)) for t in re.findall("<text[^>]*>(.*?)</text>", svg, re.S)]
    return svg, texts
def lines(src, fails=False):
    # the drawn series, each as its corners
    out = []
    for d in re.findall('<path d="(M[^"]*)"', drawn(src, fails)[0]):
        if "h-4" not in d and "v4" not in d and "V" not in d and "H" not in d:
            out.append([float(v) for v in re.findall("-?[0-9.]+", d)])
    return out
labels = [drawn(s)[1][-1] for s in (
    "plot(sin)", "plot(sin, 0, 1, ylab = NULL)", "plot(function(x)x+1)", "plot(function(x) { x + 1 })",
    "plot((function(x) x), 0, 1)", "\`a b\` <- function(x) x; plot(\`a b\`, 0, 1)", "curve(\`a b\`, 0, 1)")]
blank = [drawn(s, True)[1] for s in (
    'plot(1:3, type = "z")', 'plot(1:3, col = "nocol")', "plot(1:3, xlim = 1:3)", 'plot(table(1:3), col = "nocol")',
    'curve(sin, type = "z")', 'matplot(1:3, col = "nocol", main = "M")')]
bare = drawn('plot(1:3, type = "z")', True)[0]
untitled = [drawn(s, True)[1] for s in (
    'plot(1:3, main = stop("no"))', 'plot(table(c("a", "b", "b")), main = stop("no"))', 'matplot(1:3, main = stop("no"))')]
two = lines("curve(x + 1, n = 2)")
none = [len(lines(s)) for s in ("curve(sin, n = 5)", "curve(sin, n = 5, col = NULL)", "plot(table(1:2), col = NULL)")]
m4 = "matplot(cbind(1:3, 2:4, 3:5, 4:6), type = %s)"
mat = [len(lines(m4 % t)) for t in ('c("lp", "b")', 'c("l", "p")', '"l"')]
later = [len(lines("matplot(cbind(1:3, 2:4, 3:5), type = 'l', col = c(1, 2, 'nocol'))", True)),
         drawn("matplot(cbind(1:3, 2:4), type = 'l', col = c(1, 'nocol'), main = 'M')", True)[1][-1]]
print(json.dumps(dict(labels=labels, blank=blank, bare=bare.count('<path d="M'), untitled=untitled, two=two, none=none,
                      mat=mat, later=later)))
`);
  // (R 4.5.3's pdf() texts: the first line of the function's expression)
  assert.deepEqual(got.labels, ["sin", "sin", "function(x) x + 1", "function(x) {", "(function(x) x)", "a b", "`a b`(x)"]);
  // (an error in type, a colour or the limits: a page with nothing on it)
  assert.deepEqual(got.blank, [[], [], [], [], [], []]);
  assert.equal(got.bare, 0);
  // (an error in main: axes with their numbers, no titles; a table's names aren't there yet)
  const ticks = ["1.0", "1.5", "2.0", "2.5", "3.0"];
  assert.deepEqual(got.untitled.map((t: string[]) => t.length), [10, 5, 13]);
  assert.deepEqual(got.untitled[0], [...ticks, ...ticks]);
  // (R's pdf(): 74.40 87.20 m 458.40 431.20 l in the box 59.04 73.44 to 473.76 444.96, so 0.037 to 0.963 of the box each way)
  assert.deepEqual(got.two, [[78.1, 414.95, 454.7, 74.65]]);
  // (col = NULL draws no line and no spikes)
  assert.deepEqual(got.none, [1, 0, 0]);
  // (R's pdf(): lines for columns 1 and 3, the digits 2 and 4 for the others)
  assert.deepEqual(got.mat, [2, 2, 4]);
  // (a bad colour for a later column: the columns before it stay, with the titles)
  assert.deepEqual(got.later, [2, "M"]);
});

test("R graphics: what an error in main leaves drawn, curve(add = TRUE) without a line, bad title sizes, and what is refused", () => {
  const got = run(SHOW + `
import re
def lines(src, fails=False):
    # the drawn series, each as its corners
    shown.clear()
    assert (_rill.run_cell(src) != 0) == fails, _rill.cell_error()
    paths = re.findall('<path d="(M[^"]*)"', shown[-1]["image/svg+xml"])
    return [[float(v) for v in re.findall("-?[0-9.]+", d)] for d in paths if not re.search("h-4|v4|V|H", d)]
def circles(src):
    lines(src, True)
    return shown[-1]["image/svg+xml"].count("<circle")
def circles0(src):
    lines(src)
    return shown[-1]["image/svg+xml"].count("<circle")
def stderr(src):
    return _rill.run_cases([["a", src]])[0]["stderr"]
kept = [lines(s, True) for s in (
    'plot(2:4, type = "l", main = stop("no"))', 'curve(x + 1, 1, 3, n = 3, main = stop("no"))',
    'matplot(cbind(1:3, 2:4, 3:5), type = "l", main = stop("no"))')]
marks = circles('plot(2:4, main = stop("no"))')
add = 'plot(1:3, type = "n"); curve(x + 0, 1, 3, n = 3, add = TRUE%s)'
added = [len(lines(add % s)) for s in ("", ", col = NULL", ', type = "n"')]
sizes = [stderr("plot(1:3, %s)" % s) for s in ('cex.main = "a"', 'cex.main = ""', "font.main = 2147483648", "font.main = 2147483647", "font.main = -2147483648")]
own = [stderr(s) for s in (
    'plot.data.frame <- function(x, ...) cat("mine"); plot(data.frame(a = 1:2, b = 1:2))',
    'plot.function <- function(x, ...) cat("mine"); plot(sin)',
    'plot(1:3); lines.numeric <- function(x, ...) cat("mine"); lines(1:3)',
    'plot(1:3); points.integer <- function(x, ...) cat("mine"); points(1:3)',
    'plot.numeric <- function(x, ...) cat("mine"); curve(x + 0.5, n = 3)',
    'plot.integer <- function(x, ...) cat("mine"); matplot(1:3)',
    'plot.integer <- function(x, ...) cat("mine"); plot(data.frame(a = 1:2, b = 1:2))',
    'lines.integer <- function(x, ...) cat("mine"); matplot(matrix(1:4, 2))',
    'plot(1:3); lines.double <- function(x, ...) cat("mine"); curve(x + 0.5, 0, 1, n = 3, add = TRUE)',
    'plot.integer <- function(x, ...) cat("mine"); plot(table(c("a", "b")))',
    'plot.integer <- function(x, ...) cat("mine"); plot(table(c("1", "x")))',
    'plot.double <- function(x, ...) cat("mine"); plot(table(c(1, 1, 2)))',
    'points.integer <- function(x, ...) cat("mine"); boxplot(1:4)',
    'points.numeric <- function(x, ...) cat("mine"); boxplot(1:4, outline = FALSE)',
    'points.double <- function(x, ...) cat("mine"); boxplot(1:4, horizontal = TRUE)',
    'points.double <- function(x, ...) cat("mine"); boxplot(1:4, at = 2)',
    'points.integer <- function(x, ...) cat("mine"); plot(factor(c("a", "b")), 1:2)',
    'plot(1:3); points.double <- function(x, ...) cat("mine"); legend("top", "a", pch = 1)',
    'plot(1:3); text.numeric <- function(x, ...) cat("mine"); legend("top", "a", lty = 1)',
    'boxplot.default <- function(x, ...) cat("mine"); boxplot(1:3)',
    'f <- function() { boxplot.default <- function(x, ...) cat("mine"); boxplot(1:3) }; f()',
    'boxplot.matrix <- function(x, ...) cat("mine"); boxplot(matrix(1:4, 2))',
    'boxplot.list <- function(x, ...) cat("mine"); plot(factor(c("a", "b")), 1:2)',
    'barplot.table <- function(height, ...) cat("mine"); plot(factor(c("a", "b")))',
    'barplot.numeric <- function(x, ...) cat("mine"); barplot(1:3)',
    'barplot.integer <- function(x, ...) cat("mine"); barplot(1:3, plot = FALSE)',
    'barplot.double <- function(x, ...) cat("mine"); barplot(c(1.5, 2))',
    'barplot.matrix <- function(x, ...) cat("mine"); barplot(matrix(1:4, 2))',
    'barplot.array <- function(x, ...) cat("mine"); barplot(matrix(1:4, 2))',
    'barplot.default <- function(x, ...) cat("mine"); barplot(table(1:3))',
    'hist.numeric <- function(x, ...) cat("mine"); hist(1:5)',
    'hist.integer <- function(x, ...) cat("mine"); hist(1:5)',
    'hist.double <- function(x, ...) cat("mine"); hist(c(1.5, 2, 3))',
    'hist.default <- function(x, ...) cat("mine"); hist(1:5)',
    'plot(1:3); text.default <- function(x, ...) cat("mine"); text(1, 1, "a")',
    'plot(1:3); text.integer <- function(x, ...) cat("mine"); text(1:2, 1:2, "a")',
    'boxplot.list <- function(x, ...) cat("mine"); d <- data.frame(y = 1:4, g = c("a", "b")); boxplot(y ~ g, d)')]
rs = [stderr(s) for s in (
    'plot.default <- function(x, ...) cat("mine"); curve(x + 0.5, n = 3)',
    'plot.default <- function(x, ...) cat("mine"); plot(factor(1:2))',
    'lines.numeric <- function(x, ...) cat("mine"); matplot(1:3)',
    'f <- function() { plot.numeric <- function(x, ...) cat("mine"); curve(x + 0.5, n = 3) }; f()',
    'plot(1:3); plot.double <- function(x, ...) cat("mine"); curve(x + 0.5, 0, 1, n = 3, add = TRUE)',
    'plot.default <- function(x, ...) cat("mine"); plot(table(c(1, 1, 2)))',
    'plot.default <- function(x, ...) cat("mine"); plot(table(c("a", "b")))',
    'plot.double <- function(x, ...) cat("mine"); plot(table(c("a", "b")))',
    'plot.integer <- function(x, ...) cat("mine"); plot(table(c(1, 1, 2)))',
    'points.double <- function(x, ...) cat("mine"); boxplot(1:4)',
    'points.integer <- function(x, ...) cat("mine"); boxplot(1:4, horizontal = TRUE)',
    'points.integer <- function(x, ...) cat("mine"); boxplot(1:4, at = 2)',
    'points.default <- function(x, ...) cat("mine"); boxplot(c(1:4, 20))',
    'points.numeric <- function(x, ...) cat("mine"); x <- boxplot(1:4, plot = FALSE)',
    'f <- function() { points.numeric <- function(x, ...) cat("mine"); boxplot(1:4) }; f()',
    'plot(1:3); points.integer <- function(x, ...) cat("mine"); legend("top", "a", pch = 1)',
    'plot(1:3); points.numeric <- function(x, ...) cat("mine"); legend("top", "a", lty = 1)',
    'plot(1:3); points.numeric <- text.numeric <- function(x, ...) cat("mine"); legend("top", "a", pch = 1, plot = FALSE)',
    'boxplot.default <- function(x, ...) cat("mine"); y <- 1:4; g <- c(1, 1, 2, 2); boxplot(y ~ g)',
    'barplot.default <- function(height, ...) cat("mine"); plot(factor(c("a", "b")))',
    'barplot.double <- function(x, ...) cat("mine"); barplot(1:3)',
    'barplot.matrix <- function(x, ...) cat("mine"); barplot(1:3)',
    'barplot.numeric <- function(x, ...) cat("mine"); barplot(table(1:3))',
    'hist.double <- function(x, ...) cat("mine"); hist(1:5)',
    'hist.array <- function(x, ...) cat("mine"); hist(1:5)',
    'plot(1:3); text.integer <- function(x, ...) cat("mine"); text(1, 1, "a")',
    'points.numeric <- function(x, ...) cat("mine"); boxplot(numeric(0), ylim = c(0, 1))')]
def ink(src):
    # how the text T is written: its fill, or None for the page's ink
    lines(src)
    found = re.search("<text([^>]*)>T</text>", shown[-1]["image/svg+xml"])
    fill = found and re.search('fill="([^"]*)"', found[1])
    return "absent" if found is None else fill[1] if fill else None
inks = [ink("plot(1:3); " + s) for s in (
    'text(2, 2, "T", col = "NA")', 'mtext("T", col = "NA")', 'legend("top", "T", text.col = "NA")',
    'legend("top", "a", title = "T", title.col = "NA")', 'text(2, 2, "T", col = 0)', 'title("T", col.main = "NA")')]
none = [lines(add % ', col = "NA"'), circles0('plot(1:3, col = "NA")')]
refused = [stderr(s) for s in (
    "curve(x + 1, -2147483648, 0, n = 2)", "plot(table(1:3), type = NULL)",
    'plot(1:3, log = "x"); curve(x + 1, 1, 2, n = 2, add = TRUE)')]
print(json.dumps(dict(kept=kept, marks=marks, added=added, sizes=sizes, own=own, rs=rs, none=none, inks=inks, refused=refused)))
`);
  // (R 4.5.3's pdf(): 74.40 87.20 m 266.40 259.20 l 458.40 431.20 l, and for matplot()'s first column of three, the only one
  // drawn, 74.40 87.20 m 266.40 173.20 l 458.40 259.20 l, in the box 59.04 73.44 to 473.76 444.96)
  const diagonal = [78.1, 414.95, 266.4, 244.8, 454.7, 74.65];
  assert.deepEqual(got.kept, [[diagonal], [diagonal], [[78.1, 414.95, 266.4, 329.87, 454.7, 244.8]]]);
  // (and three circles, around 74.40 87.20, 266.40 259.20 and 458.40 431.20)
  assert.equal(got.marks, 3);
  // (R's pdf(): one line; none for col = NULL and for type = "n")
  assert.deepEqual(got.added, [1, 0, 0]);
  const bad = (name: string) => `Error: invalid value specified for graphical parameter "${name}"\n`;
  assert.deepEqual(got.sizes, [
    bad("cex.main") + "In addition: Warning message:\nNAs introduced by coercion \n",
    bad("cex.main"),
    bad("font.main") + "In addition: Warning message:\nNAs introduced by coercion to integer range \n",
    "",
    bad("font.main") + "In addition: Warning message:\nNAs introduced by coercion to integer range \n"]);
  // (a method of the program's that R would call: refused, never Rill's own plot)
  const refusal = (what: string) => `Error: Sagebrush's R doesn't support ${what} yet\n`;
  assert.deepEqual(got.own, ["plot.data.frame", "plot.function", "lines.numeric", "points.integer", "plot.numeric", "plot.integer",
    "plot.integer", "lines.integer", "lines.double", "plot.integer", "plot.integer", "plot.double", "points.integer",
    "points.numeric", "points.double", "points.double", "points.integer", "points.double", "text.numeric", "boxplot.default",
    "boxplot.default", "boxplot.matrix", "boxplot.list", "barplot.table",
    "barplot.numeric", "barplot.integer", "barplot.double", "barplot.matrix", "barplot.array", "barplot.default",
    "hist.numeric", "hist.integer", "hist.double", "hist.default", "text.default", "text.integer", "boxplot.list"].map((name) => refusal(`calling ${name} as the program defines it`)));
  // (and those R doesn't call)
  assert.deepEqual(got.rs, got.rs.map(() => ""));
  // (text in "NA" is black in R's pdf(), none is written for 0 and for a title in "NA")
  assert.deepEqual(got.inks, [null, null, null, null, "transparent", "transparent"]);
  // (col = "NA" draws nothing: no line, no circle in R's pdf())
  assert.deepEqual(got.none, [[], 0]);
  // (Rill's own words: R draws these)
  assert.deepEqual(got.refused, ["curve() from or to -2147483648", "plot(type = NULL) of a table",
    "curve(add =) on logarithmic axes"].map(refusal));
});

test("R graphics: names under bars and boxes are left out by their size in the layout", () => {
  const got = run(SHOW + `
import re
def names(layout, call):
    svg = figures("{ %s; %s }" % (layout, call))[-1][0]
    return [w for w in re.findall(r"<text[^>]*>([^<]*)</text>", svg) if re.match("[A-Za-z]", w)]
# (per layout: the distance of two names at 3 and 3 + d in a window from 0 to 10, 0.1 point below the limit and 0.1
# above it, upright and then horizontal)
near = {
    'par(mfrow = c(1, 1))': [0.857, 0.862, 0.957, 0.963],
    'par(mfrow = c(1, 2))': [2.184, 2.198, 0.957, 0.963],
    'par(mfrow = c(2, 2))': [1.664, 1.676, 2.084, 2.099],
    'layout(matrix(1:9, 3))': [2.169, 2.189, 2.937, 2.964],
}
MONTHS = "January February March April May June July August".split()
pairs, months, sizes = [], [], []
for layout, d in near.items():
    for k, (flat, lim) in enumerate((("", "xlim"), (", horiz = TRUE", "ylim"))):
        for u in d[2 * k:2 * k + 2]:
            pairs.append(len(names(layout, 'barplot(c(1, 1), names.arg = c("alpha", "bet"), space = c(2.5, %r), %s = c(0, 10)%s)' % (round(u - 1, 3), lim, flat))))
            pairs.append(len(names(layout, 'boxplot(list(1:3, 2:4), names = c("alpha", "bet"), at = c(3, %r), xlim = c(0, 10)%s)' % (round(3 + u, 3), flat.replace("horiz", "horizontal")))))
        months.append(sorted(names(layout, 'barplot(rep(1, 8), names.arg = month.name[1:8]%s)' % flat), key=lambda w: MONTHS.index(w)))
        months.append(sorted(names(layout, 'boxplot(rep(list(1:3), 8), names = month.name[1:8]%s)' % flat.replace("horiz", "horizontal")), key=lambda w: MONTHS.index(w)))
    svg = figures("{ %s; barplot(1, names.arg = 'alpha') }" % layout)[-1][0]
    sizes.append(float(re.search(r'font-size="([^"]+)"[^>]*>alpha<', svg)[1]))
print(json.dumps([pairs, months, sizes]))
`);
  // (the names in R 4.5.3's pdf(compress = FALSE) output of the same calls; bars and boxes alike)
  assert.deepEqual(got[0], Array(8).fill([1, 1, 2, 2]).flat(), "one name below the limit, both above it");
  const most = ["January", "March", "April", "May", "June", "July", "August"];
  const third = ["January", "April", "June"];
  const second = ["January", "March", "May", "July"];
  const fourth = ["January", "May", "August"];
  assert.deepEqual(got[1], [most, most, third, most, second, third, third, fourth].flatMap(m => [m, m]),
    "one panel, 1 x 2, 2 x 2 and 3 x 3, each upright and then horizontal");
  // (R's 12, 12, 10 and 8 points: design/rill.md section 14)
  assert.deepEqual(got[2], [12, 12, 9.96, 7.92]);
});

test("R graphics: legend()'s text, title, symbols and box follow the size of the page in a layout", () => {
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (new_page(sess, page), pages.append(page))[0]
def keys(before, args):
    figures(before + '; par(mar = c(4, 4, 2, 1)); plot(1:10, type = "n"); legend(%s)' % args)
    page = pages[-1]
    x0, x1, y0, y1 = page.usr
    wide, high = (72 * inches for inches in page.pin)
    sizes = [12 * page.cex * i[3] for i in page.items if i[0] == "text"]
    radii = [2.7 * page.cex * i[3]["cex"] for i in page.items if i[0] == "xy" and i[2] == "p"]
    left, bottom, right, top = [i for i in page.items if i[0] == "rect"][0][1][0]
    return [sizes, radii, [(right - left) / (x1 - x0) * wide, (top - bottom) / (y1 - y0) * high]]
befores = ("par(mfrow = c(1, 1))", "par(mfrow = c(1, 2))", "par(mfrow = c(2, 2))", "layout(matrix(1:4, 2))", "par(mfrow = c(3, 3))",
           "par(mfcol = c(3, 1))", "graphics.off()")
print(json.dumps([[keys(b, a) for a in (
    '"bottomright", c("alpha", "bb"), fill = 2:3, lty = 1, pch = 1, title = "Title", inset = 0.05',
    '3, 8, c("alpha", "bb"), pch = 1, pt.cex = c(2, 0.5), cex = 0.8')] for b in befores]))
`);
  // (R 4.5.3's pdf(compress = FALSE), in points: the texts' size, the symbols' radii, the box's width and height. R rounds
  // text to whole points; in a layout Rill doesn't: design/rill.md, "Sizes in a layout")
  const one = [[12, [2.7, 2.7], [79.03, 57.6]], [10, [5.4, 1.35], [46.06, 34.56]]];
  const two = [[10, [2.24, 2.24], [65.69, 47.81]], [8, [4.48, 1.12], [37.5, 28.68]]];
  const three = [[8, [1.78, 1.78], [52.36, 38.02]], [6, [3.56, 0.89], [28.93, 22.81]]];
  [one, one, two, two, three, three, one].forEach((want, k) => want.forEach(([size, radii, box], j) => {
    const [sizes, r, b] = got[k][j];
    assert.equal(sizes.length, 3 - j);
    const layout = want === one ? 1 : want === two ? 0.83 : 0.66;
    const drawn = layout === 1 ? size as number : 12 * layout * (j ? 0.8 : 1);
    sizes.forEach((s: number) => assert.ok(Math.abs(s - drawn) < 0.01 && Math.abs(s - (size as number)) <= 0.5, `${k}, ${j}: ${sizes}`));
    (radii as number[]).forEach((e, i) => assert.ok(Math.abs(r[i] - e) <= 0.011, `${k}, ${j}: ${r}`));
    (box as number[]).forEach((e, i) => assert.ok(Math.abs(b[i] - e) <= 0.02, `${k}, ${j}: ${b}`));
  }));
});

test("R graphics: reversed bars, names of numbers, symbols without outline and boxplot()'s ann are drawn as R draws them", () => {
  const got = run(SHOW + `
import re
from _rill import graphics
pages, new_page = [], graphics._new_page
def keep(sess, page):
    pages.append(page)
    return new_page(sess, page)
graphics._new_page = keep
def boxes(src):
    svg = figures(src)[-1][0]
    x, y, w, h = map(float, re.search(r'data-box="([^"]+)"', svg)[1].split())
    # (a bar's left and top edge, width and height as fractions of the plot region)
    return [[round(v, 3) for v in ((float(a) - x) / w, (float(b) - y) / h, float(c) / w, float(d) / h)]
            for a, b, c, d in re.findall(r'<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" fill="#BEBEBE"', svg)]
def words(src, side):
    figures(src)
    return [w for i in pages[-1].items if i[0] == "names" and i[1] == side for w in i[3]]
out = {}
out["down"] = boxes('barplot(1:3, ylim = c(4, 0))')
out["left"] = boxes('barplot(1:3, xlim = c(4, 0), horiz = TRUE)')
out["ticks"] = re.findall(r">([0-9])<", figures('barplot(1:3, ylim = c(4, 0))')[-1][0])
out["names"] = words('barplot(1:5, names.arg = (1:5) / 7)', 1)
key = lambda a: figures('plot(1:3, type = "n"); legend("top", c("a", "b"), %s)' % a)[-1][0]
out["key"] = [key('pch = 21, col = %s, pt.bg = "red"' % c).count('fill="#FF0000" stroke="none"') for c in ('"0"', '0')]
out["empty key"] = key('pch = 21, col = "0"').count("<circle")
out["lines"] = [len(re.findall(r'stroke="#(?:DF536B|61D04F)"', key('lty = %s, col = 2:3' % l))) for l in ('c(NA, "solid")', 'c("dashed", NA)', 'NA_character_')]
over = lambda a: [w in figures('plot(1:5); boxplot(1:5, at = 3, add = TRUE, main = "OVER", xlab = "LAB"%s)' % a)[-1][0] for w in (">OVER<", ">LAB<")]
out["over"] = [over(a) for a in ("", ", ann = TRUE", ", ann = FALSE")]
out["bare"] = [w in figures('boxplot(1:5, 2:6, ann = FALSE, names = c("PP", "QQ"), main = "NO", ylab = "LAB")')[-1][0] for w in (">NO<", ">LAB<", ">PP<", ">QQ<")]
shapes = lambda src, k: [i[k] for i in (figures(src), pages[-1].items)[1] if i[0] == "rect"]
out["border"] = shapes('boxplot(1:3, 2:4, border = c(TRUE, FALSE))', 3)
out["fill"] = shapes('boxplot(1:3, 2:4, col = c(TRUE, FALSE))', 2)
out["hist"] = shapes('hist(c(1, 1, 2, 3, 4, 5), col = c(NA, "red"))', 2)
out["finite"] = [len(b) for b in shapes('hist(c(1, 1.5, 2, 3), breaks = c(1, 2, 2, 3), ylim = c(0, 1))', 1)]
print(json.dumps(out))
`);
  // (the bars hang from the top: R's rectangles start at y = 444.96 and are 92.88, 185.76 and 278.64 high, at x = 74.40,
  // 209.93 and 345.46, 112.94 wide)
  assert.deepEqual(got.down, [[0.037, 0, 0.272, 0.25], [0.364, 0, 0.272, 0.5], [0.691, 0, 0.272, 0.75]], "barplot(ylim = c(4, 0))");
  // (from the right edge, x = 473.76: 103.68, 207.36 and 311.04 wide, at y = 87.20, 208.61 and 330.02, 101.18 high)
  assert.deepEqual(got.left, [[0.75, 0.691, 0.25, 0.272], [0.5, 0.364, 0.5, 0.272], [0.25, 0.037, 0.75, 0.272]], "barplot(xlim = c(4, 0), horiz = TRUE)");
  assert.deepEqual(got.ticks, ["0", "1", "2", "3", "4"], "all the ticks of a reversed axis");
  assert.deepEqual(got.names, ["0.142857142857143", "0.428571428571429", "0.714285714285714"], "15 digits, and room for three names of five");
  assert.deepEqual([got.key, got["empty key"]], [[2, 2], 0], "legend(col = \"0\", pt.bg = \"red\") fills its symbols and has no outline");
  assert.deepEqual(got.lines, [1, 1, 0], "a key whose lty is NA has no line, the others do");
  assert.deepEqual(got.over, [[false, false], [true, true], [false, false]], "add = TRUE has a title and names of axes with ann = TRUE only");
  assert.deepEqual(got.bare, [false, false, true, true], "ann = FALSE leaves the names under the boxes");
  assert.deepEqual([got.border, got.fill], [[null, "none"], ["#000000", null]], "TRUE and FALSE as colours of boxes");
  assert.deepEqual(got.hist, [null, "#FF0000", null, "#FF0000"], "NA is a bar without fill");
  assert.deepEqual(got.finite, [2], "a cell of width 0 has no bar");
});

test("R graphics: logical colours in legend(), NA and 0 as the colour of text, and the program's own default methods refused", () => {
  const got = run(SHOW + `
import re
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (new_page(sess, page), pages.append(page))[0]
NAMES = {None: "black", "#000000": "black", "#FF0000": "red", "transparent": "-", "none": "-"}
def drawn(src):
    # each text a, b and T with its colour, each box as its fill and its border; "-" is nothing drawn
    figures('plot(1:3, type = "n"); ' + src)
    items = pages[-1].items
    texts = [i[1][0][2] + " " + NAMES[i[4]] for i in items if i[0] == "text" and i[1][0][2] in ("a", "b", "T")]
    boxes = ["-" if i[2] is None else NAMES[i[2]] for i in items if i[0] == "rect"]
    return ", ".join(texts + ["box %s/%s" % (b, NAMES[i[3]]) for b, i in zip(boxes, [i for i in items if i[0] == "rect"])])
def margin(colour):
    svg = figures('plot(1:3, type = "n"); mtext("UNIQ", col = %s)' % colour)[-1][0]
    fill = re.search('fill="([^"]*)"', re.search("<text([^>]*)>UNIQ</text>", svg)[1])
    return NAMES[fill and fill[1]]
logical = [[drawn('legend("top", c("a", "b"), %s)' % (a % v)) for a in (
    'box.col = %s', 'box.col = %s, bg = "red"', 'bg = %s', 'fill = %s, bty = "n"',
    'text.col = %s, title = "T", bty = "n"', 'title.col = %s, title = "T", bty = "n"')]
    for v in ("TRUE", "FALSE", "c(TRUE, FALSE)", "c(NA, TRUE)")]
inks = [[margin(v)] + [drawn(a % v) for a in ('text(2, 2, "a", col = %s)',
    'legend("top", "a", title = "T", text.col = %s, bty = "n")', 'legend("top", "a", title = "T", title.col = %s, bty = "n")')]
    for v in ("NA", '"NA"', "0", '"0"')]
refused = {}
for name in ("barplot", "hist", "text", "plot", "points", "lines", "boxplot"):
    for call in ("%s()", "%s(col = 2)", "do.call(%s, list(1:3))", "lapply(list(1:3), function(u) %s(u))", "hist(1:3, plot = FALSE)"):
        if "%" in call or name == "hist":
            src = 'plot(1:3); %s.default <- function(...) cat("mine"); %s' % (name, call % name if "%" in call else call)
            refused[src] = [name, _rill.run_cases([["a", src]])[0]["stderr"]]
# (the method is looked for before the other arguments are read)
src = 'boxplot.default <- function(...) cat("mine"); boxplot(1:3, range = stop("no"), plot = FALSE)'
refused[src] = ["boxplot", _rill.run_cases([["a", src]])[0]["stderr"]]
print(json.dumps([logical, inks, refused]))
`);
  // (R 4.5.3's pdf(compress = FALSE): TRUE is black and FALSE nothing, for the box the first of several)
  assert.deepEqual(got[0], [
    ["a black, b black, box -/black", "a black, b black, box red/black", "a black, b black, box black/black",
      "a black, b black, box black/black, box black/black", "T black, a black, b black", "T black, a black, b black"],
    ["a black, b black, box -/-", "a black, b black, box red/-", "a black, b black, box -/black",
      "a black, b black, box -/black, box -/black", "T -, a -, b -", "T -, a black, b black"],
    ["a black, b black, box -/black", "a black, b black, box red/black", "a black, b black, box black/black",
      "a black, b black, box black/black, box -/black", "T black, a black, b -", "T black, a black, b black"],
    ["a black, b black, box -/-", "a black, b black, box red/-", "a black, b black, box -/black",
      "a black, b black, box -/black, box black/black", "T black, a black, b black", "T black, a black, b black"]]);
  // (the same file: text in NA or "NA" is black, none is written in 0 or "0"; mtext(), text(), text.col, title.col)
  const black = ["black", "a black", "T black, a black", "T black, a black"];
  const nothing = ["-", "a -", "T -, a -", "T -, a black"];
  assert.deepEqual(got[1], [black, black, nothing, nothing]);
  // (R runs the program's method in all of these, also without x and with plot = FALSE: refused, never Rill's own plot)
  assert.equal(Object.keys(got[2]).length, 30);
  for (const [src, [name, err]] of Object.entries(got[2]) as [string, [string, string]][])
    assert.equal(err, `Error: Sagebrush's R doesn't support calling ${name}.default as the program defines it yet\n`, src);
});

test("R graphics: bars and names whose place is infinite are left out, and a legend too large for a double is refused", () => {
  const got = run(SHOW + `
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (new_page(sess, page), pages.append(page))[0]
def bars(args):
    figures('barplot(1:3, names.arg = c("PP", "QQ", "RR"), %s)' % args)
    items = pages[-1].items
    return [[list(i[1][0]) for i in items if i[0] == "rect"], [w for i in items if i[0] == "names" for w in i[3]]]
def stderr(src):
    return _rill.run_cases([["a", src]])[0]["stderr"]
print(json.dumps([[bars(a) for a in ("space = c(1, Inf, 1), xlim = c(0, 5)", "space = c(1, 1, NaN), xlim = c(0, 6)",
    "space = c(1, 1, Inf), ylim = c(0, 6), horiz = TRUE")],
    [stderr('plot(1:3); legend("top", "a", cex = %s)' % k) for k in ("1.49e307", "1.5e307", "1e308")]]))
`);
  // (R 4.5.3's pdf(compress = FALSE): one bar and PP; two bars, PP and QQ; the same two sideways)
  assert.deepEqual(got[0], [[[[1, 0, 2, 1]], ["PP"]], [[[1, 0, 2, 1], [3, 0, 4, 2]], ["PP", "QQ"]],
    [[[0, 1, 1, 2], [0, 3, 2, 4]], ["PP", "QQ"]]]);
  // (Rill's own words: 12 points times cex is past the largest double from 1.4980776e307 on)
  const huge = "Error: Sagebrush's R doesn't support legend(cex =) this large, drawn yet\n";
  assert.deepEqual(got[1], ["", huge, huge]);
});

test("R graphics: no text for labels = NULL, titles of arguments passed on without being given, and no infinite coordinate", () => {
  const got = run(SHOW + `
import re
from _rill import graphics
pages, new_page = [], graphics._new_page
graphics._new_page = lambda sess, page: (new_page(sess, page), pages.append(page))[0]
texts = lambda svg: re.findall(r"<text[^>]*>([^<]*)</text>", svg)
def titles(src):
    svg = figures(src)[-1][0]
    return [w for w in texts(svg) if re.match("[A-Za-z]", w)]
def labels(src):
    figures('plot(1:3); ' + src)
    return [w for i in pages[-1].items if i[0] == "text" for _, _, w in i[1]]
def huge(src):
    svg = figures(src)[-1][0]
    return ["T" in texts(svg), len(re.findall('="[^"]*(?:inf|nan)', svg))]
null = [labels(s) for s in ("text(1:3, 1:3, labels = NULL)", "text(1:3, 1:3)", 'text(1:3, 1:3, c("a", NA, "b"))')]
given = [titles(s) for s in (
    "f <- function(x, y) hist(x, ylab = y); f(1:3)", "f <- function(x, p) hist(x, probability = p); f(1:3)",
    "f <- function(x, p) hist(x, breaks = c(0, 1, 6), probability = p); f(1:3)",
    "f <- function(x, y) hist(x, freq = FALSE, ylab = y); f(1:3)",
    "f <- function(x, n) boxplot(x, names = n); f(list(a = 1:3, b = 2:4))", "f <- function(x, n) boxplot(x, names = n); f(1:3)")]
far = [huge(s) for s in ('plot(1:3, main = "T")', 'plot(1:3, main = "T", cex.main = 1e308)', 'plot(1:3); title("T", cex.main = 1e308)',
    'plot(1:3); mtext("T", line = 1e308)', 'plot(1:3); text(2, 2, "T", cex = 1e308)',
    'par(mex = 1e-300); plot(1:3, main = "T", cex.main = 1e300)', 'plot(1:3, main = "T")')]
print(json.dumps([null, given, far]))
`);
  // (R 4.5.3's pdf(compress = FALSE): no text at all for NULL)
  assert.deepEqual(got[0], [[], ["1", "2", "3"], ["a", "b"]]);
  // (the words of the same file, main, xlab and ylab, or the names under the boxes: those of a call without the argument)
  assert.deepEqual(got[1].map((words: string[]) => [...words].sort()), [["Frequency", "Histogram of x", "x"], ["Frequency", "Histogram of x", "x"],
    ["Density", "Histogram of x", "x"], ["Density", "Histogram of x", "x"], ["a", "b"], []]);
  // (T is in R's file for the first and the last, where par(mex =) is still 1e-300, and for none of the others)
  assert.deepEqual(got[2], [[true, 0], [false, 0], [false, 0], [false, 0], [false, 0], [false, 0], [true, 0]]);
});

test("R graphics: barplot() of a formula and more spaces than bars refused, and the program's own default method looked for first", () => {
  const got = run(SHOW + `
D = 'd <- data.frame(y = c(3, 1), g = c("a", "b")); x <- table(c("a", "b", "b", "c")); m <- matrix(1:6, 3); plot(1:3); '
err = lambda src: _rill.run_cases([["a", D + src]])[0]["stderr"]
formula = [err(s) for s in ("barplot(y ~ g, d)", "barplot(~ g, d)", "barplot(formula = y ~ g, data = d)", "barplot(data = d, y ~ g)",
    "f <- function(...) barplot(...); f(formula = y ~ g, data = d)", "f <- y ~ g; barplot(formula = f, data = d)")]
spaces = [err(s) for s in ("barplot(1:2, space = x)", "barplot(m, space = x)", "barplot(1, space = x)", "barplot(m, beside = TRUE, space = x)")]
own = [err('%s.default <- function(...) cat("mine"); %s' % (s.split("(")[0], s)) for s in ('text(1:3, col = stop("m"))',
    'text(1:3, srt = stop("m"))', 'text(col = stop("m"), x = 1:3)', 'hist(1:3, axes = stop("m"))', 'hist(1:3, las = stop("m"))',
    'barplot(1:3, log = stop("m"))', 'barplot(1:3, las = stop("m"))')]
factors = err("hist(1:3, freq = factor(1:2), probability = factor(2:3), plot = FALSE)")
print(json.dumps([formula, spaces, own, factors]))
`);
  const refusal = (what: string) => `Error: Sagebrush's R doesn't support ${what} yet\n`;
  // (R 4.5.3 draws the first six; more spaces than bars give it more places than bars, without an error)
  assert.deepEqual(got[0], Array(6).fill(refusal("barplot() of a formula")));
  assert.deepEqual(got[1], [...Array(3).fill(refusal("barplot() with more spaces than bars")), refusal("barplot(space =) of this length")]);
  // (R 4.5.3 runs the program's method, which never reads the argument that stops)
  assert.deepEqual(got[2], ["text", "text", "text", "hist", "hist", "barplot", "barplot"].map((name) => refusal(`calling ${name}.default as the program defines it`)));
  // (an error in R 4.5.3 when the levels differ)
  assert.equal(got[3], refusal("hist() with freq = and probability = of these kinds"));
});

const DRAWN = SHOW + `
import html, re
texts = lambda svg: [html.unescape(re.sub("<[^>]*>", "", w)) for w in re.findall(r"<text[^>]*>(.*?)</text>", svg)]
paths = lambda svg: len(re.findall("<path", svg))
symbols = lambda svg: len(re.findall("<circle", svg))
unplaced = lambda svg: len(re.findall('="[^"]*(?<![A-Za-z])(?:inf|nan)(?![A-Za-z])', svg))
def drawn(src):
    shown.clear()
    failed = _rill.run_cell(src) != 0
    svg = shown[-1]["image/svg+xml"] if shown else ""
    return [[w for w in texts(svg) if w], paths(svg), symbols(svg), unplaced(svg), _rill.cell_error()[0] if failed else ""]
`;

test("R graphics: labels made of values, lines without a colour, several main titles, and labels that would meet, as R draws them", () => {
  const got = run(DRAWN + String.raw`
words = lambda src: drawn(src)[0]
values = [words(s)[-2:] for s in (
    "x <- c(1, NA, 4); y <- 1:3; plot(y ~ x, xlab = NULL)",
    'x <- c(1, 2, 3); names(x) <- c("a", NA, "c d"); y <- 1:3; plot(y ~ x, xlab = NULL)',
    'x <- c(1, 2, 4); names(x) <- c("a", "b c", "d"); do.call(plot, list(x))',
    "d <- data.frame(x = 3:1, y = 1:3); L <- c(0, 4); plot(y ~ x, d, subset = NULL, xlab = NULL, ylab = NULL, xlim = L, ylim = L)")]
values.append(words("do.call(matplot, list(matrix(1:4, 2)))")[-1:])
lines = [drawn('plot(1:3, type = "n")' + s)[1] for s in ("", "; abline(h = 2, col = NULL)", "; abline(v = 2, col = NA)",
    "; abline(1, 1, col = character(0))", "; abline(h = 2, lwd = NULL)")]
ticks = [[w for w in words(s)[:-2] if re.fullmatch(p, w)] for s, p in (
    ("plot(c(1.68e308, .Machine$double.xmax))", ".*e.*"), ("plot(c(1.68e10, 1.79e10))", ".*e.*"), ("plot(c(1e8, 1e8 + 100))", "1.{8}"),
    ("plot(c(1000000, 1000060))", "1.{6}"), ("plot(c(1e8, 1e8 + 100), c(1, 2))", "1.{8}"),
    ("par(mfrow = c(2, 2)); plot(c(10000, 60000), 1:2)", ".0000"))]
_rill.run_cell("par(mfrow = c(1, 1))")
mains = [words(s) for s in ('plot(1:3, main = c("a", "b", "c"))', 'plot(1:3, main = c("a", NA, "c"))', 'barplot(1:3, main = paste(par("usr")))',
    'hist(1:3, main = paste(par("usr")))', 'barplot(1:3, names.arg = array(c("p", NA, "r")))')]
def heights(src):
    _rill.run_cell(src)
    return [float(y) for y, w in re.findall(r'<text[^>]* y="([^"]*)"[^>]*>([abcT])</text>', shown[-1]["image/svg+xml"])]
shown.clear()
apart = [heights(s) for s in ('plot(1:3, main = c("a", "b", "c"))', 'plot(1:3, main = c("a", NA, "c"))')]
print(json.dumps([values, lines, ticks, mains, [[round(q - p, 1) for p, q in zip(h, h[1:])] for h in apart]]))
`);
  // (R 4.5.3's pdf(compress = FALSE) has these texts)
  assert.deepEqual(got[0], [["c(1, NA, 4)", "y"], ['structure(c(1, 2, 3), names = c("a", NA, "c d"))', "y"], ["Index", 'c(a = 1, "b c" = 2, d = 4)'],
    ["integer(0)", "integer(0)"], ["structure(1:4, dim = c(2L, 2L))"]]);
  // (no line for a colour that is NULL, NA or of length 0; one for lwd = NULL)
  assert.deepEqual(got[1].map((n: number) => n - got[1][0]), [0, 0, 0, 0, 1]);
  const steps = (from: number, to: number, by: number) => Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => String(from + i * by));
  assert.deepEqual(got[2], [["1.68e+308", "1.72e+308", "1.76e+308"], ["1.68e+10", "1.70e+10", "1.72e+10", "1.74e+10", "1.76e+10", "1.78e+10"],
    steps(1e8, 1e8 + 80, 40), steps(1000000, 1000060, 10), steps(1e8, 1e8 + 100, 20), ["10000", "30000", "50000"]]);
  assert.deepEqual(got[3].map((w: string[]) => w.filter((x) => !/^\d\.\d$/.test(x))), [["a", "b", "c", "Index", "1:3"], ["a", "c", "Index", "1:3"],
    ["0.064", "3.736", "-0.03", "3"], ["0.92", "3.08", "-0.04", "1.04", "0", "1", "Frequency", "1:3"], ["p", "r"]]);
  // (one margin line, 14.4 points, apart; an NA keeps its place)
  assert.deepEqual(got[4], [[14.4, 14.4], [28.8]]);
});

test("R graphics: what an error in an argument leaves drawn, and nothing at a place or size that isn't a number", () => {
  const got = run(DRAWN + String.raw`
b, h = "b <- c(a = 1, b = 2); ", "h <- c(1, 2, 2, 5); "
left = [drawn(s) for s in (b + 'barplot(b, border = stop("m"))', b + 'barplot(b, main = stop("m"))', h + 'hist(h, main = stop("m"))',
    h + 'hist(h, col = stop("m"))', 'plot(1:3, main = { dev.off(); "outer" })')]
beside = drawn("barplot(1:3, ylim = c(4, 0)); axis(4)")[0]
far = [drawn(s)[1:4] for s in ("plot(1:3)", 'plot(1:3); text(1e308, 2, "a")', "plot(1:3); abline(v = 1e308)", "plot(1:3); arrows(1, 1, 2, 2, length = 1e308)",
    "matplot(1:3, cex = 1e308)")]
said = drawn('plot(1:3, main = "inf and nan", xlab = "d=\\"M inf\\"")')[0][-3:]
print(json.dumps([[[r[0], r[2], r[4]] for r in left], beside, far, said]))
`);
  const numbers = ["1.0", "1.5", "2.0", "2.5", "3.0"];
  // (R 4.5.3's pdf(): a blank page; the bars' names without titles and axis; a blank page; titles and axes without bars;
  // a page without titles once the device is closed)
  assert.deepEqual(got[0], [[[], 0, "m"], [["a", "b"], 0, "m"], [[], 0, "m"],
    [["1", "2", "3", "4", "5", "0", "1", "2", "3", "Frequency", "h", "Histogram of h"], 0, "m"], [[...numbers, ...numbers], 3, "plot.new has not been called yet"]]);
  assert.deepEqual(got[1], ["0", "1", "2", "3", "4", "0", "1", "2", "3", "4"]);
  // (paths, symbols, attributes with inf or nan; the third keeps an empty path, the arrow its shaft)
  assert.deepEqual(got[2].map((r: number[]) => r.slice(1)), [[3, 0], [3, 0], [3, 0], [3, 0], [0, 0]]);
  assert.deepEqual([got[2][1][0], got[2][3][0]], [got[2][0][0], got[2][0][0] + 1]);
  // (the program's own words stay as they are)
  assert.deepEqual([...got[3]].sort(), ['1:3', 'd="M inf"', "inf and nan"]);
});

test("R graphics: a styled title in a high top margin is as far above the plot as R's", () => {
  const got = run(SHOW + String.raw`
import re
def above(lines):
    svg = figures('par(mar = c(5, 4, %d, 2)); plot(1:3, main = "T", cex.main = 1)' % lines)[-1][0]
    y = float(re.search(r'<text[^>]* y="([^"]*)"[^>]*>T</text>', svg)[1])
    top = min(float(v) for v in re.findall(r'<rect[^>]* y="([^"]*)"[^>]*fill="none"', svg))
    return round(top - y, 1)
print(json.dumps([above(16), above(28)]))
`);
  // (R 4.5.3's pdf(): 110.89 and 197.29 points)
  assert.deepEqual(got, [110.9, 197.3]);
});

test("R graphics: what plot(), axis(), hist(), barplot(), matplot() and legend() refuse in words, where R draws it or gives an error that shows its own code", () => {
  const rows: [string, string][] = [
    ["plot(1:9, log = \"x\"); par(usr = c(0, 1, 1, 9)); axis(1)", "axis() without at on a logarithmic axis after par(usr =)"],
    ["plot(1:9, log = \"x\"); par(usr = c(0, 2, 1, 9)); axis(3)", "axis() without at on a logarithmic axis after par(usr =)"],
    ["plot(1:3); axis(3, at = factor(c(\"a\", \"b\")))", "axis(at =) of this kind of value"],
    ["plot(1:3); axis(3, at = 1:3, labels = as.Date(\"2024-01-01\") + 0:2)", "axis(labels =) of this kind of value"],
    ["barplot.zz <- function(...) cat(\"method\"); barplot(formula = structure(1:3, class = \"zz\"))", "calling barplot.zz as the program defines it"],
    ["barplot.function <- function(...) cat(\"mine\"); barplot(sin)", "calling barplot.function as the program defines it"],
    ["barplot.NULL <- function(...) cat(\"mine\"); barplot(NULL)", "calling barplot.NULL as the program defines it"],
    ["hist.function <- function(...) cat(\"mine\"); hist(sin)", "calling hist.function as the program defines it"],
    ["hist.NULL <- function(...) cat(\"mine\"); hist(NULL)", "calling hist.NULL as the program defines it"],
    ["plot.integer <- function(...) cat(\"mine\"); plot(y = 1:3)", "calling plot.integer as the program defines it"],
    ["hist.default <- function(...) cat(\"mine\"); hist(col = 2)", "calling hist.default as the program defines it"],
    ["barplot(formula = c(1, 2) ~ c(3, 4))", "barplot() of a formula"],
    ["plot(1:3, xlim = c(FALSE, TRUE))", "plot(xlim =) of logical values"],
    ["hist(1:3, ylim = c(NA, NA))", "hist(ylim =) of logical values"],
    ["barplot(1:2, plot = NA, axisnames = \"TRUE\")", "barplot(axisnames =) other than TRUE or FALSE"],
    ["barplot(matrix(1:4, 2), beside = \"TRUE\", space = 0.2)", "barplot(beside =) other than TRUE or FALSE"],
    ["barplot(matrix(1:4, 2), beside = \"TRUE\")", "barplot(beside =) other than TRUE or FALSE"],
    ["plot(table(c(1, 1, 2)), log = sin)", "plot(log =) other than one string"],
    ["plot(table(c(1, 1, 2)), log = quote(a + b))", "plot(log =) other than one string"],
    ["plot(table(c(1, 1, 2)), log = globalenv())", "plot(log =) other than one string"],
    ["plot(table(c(1, 1, 2)), log = \"y\")", "plot() of a table on a logarithmic axis"],
    ["hist(1:3, axes = FALSE)", "hist(axes = FALSE)"],
    ["hist(1:3, labels = TRUE)", "hist(labels =) other than FALSE"],
    ["hist(1:3, density = 20)", "hist(density =)"],
    ["hist(1:3, nclass = 5)", "hist(nclass =)"],
    ["hist(1:3, fuzz = 0)", "hist(fuzz =)"],
    ["hist(1:3, sub = \"s\", col.main = 2)", "hist(col.main =)"],
    ["hist(1:3, breaks = c(0, NA, 3))", "hist(breaks =) with a missing value"],
    ["barplot(1:3); barplot(1:3, add = TRUE)", "barplot(add = TRUE)"],
    ["barplot(1:3, names.arg = 1:3, cex.names = 2)", "barplot(cex.names =)"],
    ["barplot(1:3, axisnames = \"a\")", "barplot(axisnames =) other than TRUE or FALSE"],
    ["matplot(1:3, lend = 1)", "matplot(lend =)"],
    ["matplot(1:3, verbose = TRUE)", "matplot(verbose =) other than FALSE"],
    ["matplot(\"a\")", "matplot() of this kind of value"],
    ["plot(1:3); legend(\"top\", \"a\", density = 20)", "legend(density =)"],
    ["plot(1:3); legend(\"top\", \"a\", trace = TRUE)", "legend(trace =) other than FALSE"],
    ["plot(1:3); legend(\"top\", \"a\", text.font = 2)", "legend(text.font =)"],
    ["plot(1:3); legend(\"top\", \"a\", box.lty = 2, bg = 2)", "legend(box.lty =)"],
    ["print.histogram <- function(x, ...) cat(\"own\\n\"); print(hist(1:3, plot = FALSE))", "calling print.histogram as the program defines it"],
    ["hist(1:3, ann = FALSE)", "hist(ann = FALSE)"],
    ["plot(1:3); hist(1:3, add = TRUE)", "hist(add = TRUE)"],
  ];
  const got = run(SHOW + String.raw`
rows = json.loads(${JSON.stringify(JSON.stringify(rows.map(([p]) => p)))})
print(json.dumps([[c["status"], c["stderr"]] for c in _rill.run_cases([[str(i), p + "\n"] for i, p in enumerate(rows)])]))
`);
  assert.deepEqual(got.map(([status, err]: [number, string], i: number) => [rows[i][0], status, err]),
    rows.map(([p, words]) => [p, 1, `Error: Sagebrush's R doesn't support ${words} yet\n`]));
});

test("R graphics: barplot() without its titles, axis or names, a date axis, empty fill boxes and a histogram of a million cells", () => {
  const got = run(DRAWN + String.raw`
bars = 'barplot(1:3, names.arg = c("p", "q", "r"), main = "M", xlab = "X"%s)'
parts = [sorted(w for w in drawn(bars % s)[0] if not w[0].isdigit()) + [len([w for w in drawn(bars % s)[0] if w[0].isdigit()])]
         for s in ("", ", ann = FALSE", ", axes = FALSE", ", axisnames = FALSE")]
dates = 'd <- as.Date("2024-01-01") + 0:4; plot(19723:19727, 1:5, xlab = "", ylab = "")'
above = [drawn(dates + "; axis(3, at = d" + s)[0] for s in (', labels = c("a", "b", "c", "d", "e"))', ', labels = format(d, "%d"))', ")")]
plain = drawn(dates)[0]
for words in above:
    for w in plain:
        words.remove(w)
boxes = [drawn('plot(1:3); legend("top", c("a", "b")%s)' % s)[1] for s in ("", ", density = NULL", ", fill = NULL")]
many = drawn("hist(c(1, 2), breaks = 1e6)")
print(json.dumps([parts, above, boxes, len(shown[-1]["image/svg+xml"]) < 100000, many[4]]))
`);
  // (R 4.5.3's pdf(): the numbers are 0.0 to 3.0 in steps of 0.5)
  assert.deepEqual(got[0], [["M", "X", "p", "q", "r", 7], ["p", "q", "r", 7], ["M", "X", "p", "q", "r", 0], ["M", "X", 7]]);
  assert.deepEqual(got[1], [["a", "b", "c", "d", "e"], ["01", "02", "03", "04", "05"], ["19723", "19724", "19725", "19726", "19727"]]);
  assert.equal(got[2][1], got[2][2]);
  assert.deepEqual(got.slice(3), [true, ""]);
});
