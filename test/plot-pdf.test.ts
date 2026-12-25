import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";

// Use the notebook's PDF.js reader. Text extraction needs no canvas,
// but the browser build constructs a DOMMatrix at import.
(globalThis as any).DOMMatrix ??= class {};
(Uint8Array.prototype as any).toHex ??= function () { return Buffer.from(this).toString("hex"); };
const vendor = join(__dirname, "../../web/vendor/pdfjs");
const { getDocument, GlobalWorkerOptions } = require(join(vendor, "pdf.min.mjs"));
GlobalWorkerOptions.workerSrc = pathToFileURL(join(vendor, "pdf.worker.min.mjs")).href;

// PDF.js can repair an invalid cross-reference table. Check the actual byte
// offsets before handing the document to the parser.
function checkOffsets(pdf: string) {
  assert.match(pdf, /^%PDF-/);
  const offset = /startxref\n(\d+)\n%%EOF\s*$/.exec(pdf);
  assert.ok(offset);
  const [xref, header, free, ...entries] = pdf.slice(Number(offset[1])).split("\n");
  assert.equal(xref, "xref");
  assert.match(header, /^0 \d+$/);
  assert.equal(free, "0000000000 65535 f ");
  const count = Number(header.split(" ")[1]);
  assert.equal(entries[count - 1], "trailer");
  for (let i = 1; i < count; i++) {
    const row = entries[i - 1];
    assert.match(row, /^\d{10} 00000 n $/);
    assert.ok(pdf.startsWith(i + " 0 obj\n", Number(row.slice(0, 10))), "xref for object " + i);
  }
}

test("Sage PDF saves a single vector page with the figure size and searchable labels", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sbpdf-"));
  try {
    execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--sage", "-c", String.raw`
import os
d = ${JSON.stringify(dir)}
p = plot(sin, (0, 2*pi), title="Sine", axes_labels=[r"$\pi$", "$x^2$"])
g = points([(0, 1), (2, 0)]) + text(r"A (B) & café \ C", (1, 1))
p.save(os.path.join(d, "plot.pdf"))
save(g, os.path.join(d, "points.pdf"), figsize=4, dpi=200, fig_tight=False)
graphics_array([p, g]).save(os.path.join(d, "grid.pdf"), figsize=(8, 3), fig_tight=False)
`]);
    for (const [name, width, height] of [["plot", 460.8, 345.6], ["points", 288, 216], ["grid", 576, 216]] as const) {
      const bytes = readFileSync(join(dir, name + ".pdf"));
      const pdf = bytes.toString("latin1");
      checkOffsets(pdf);
      if (name === "plot") {
        const mutant = pdf.replace(/\d{10} 00000 n /, "0000000000 00000 n ");
        assert.throws(() => checkOffsets(mutant), /xref for object 1/);
      }
      const task = getDocument({ data: new Uint8Array(bytes), stopAtErrors: true, verbosity: 0 });
      try {
        const doc = await task.promise;
        assert.equal(doc.numPages, 1);
        const page = await doc.getPage(1);
        assert.deepEqual(page.view, [0, 0, width, height]);
        const labels = (await page.getTextContent()).items.map(item => item.str);
        if (name !== "points") {
          assert.ok(labels.includes("Sine"));
          assert.ok(labels.join("").includes("π"));
          assert.match(pdf, /[\d.]+ Ts /); // raised exponent
          assert.match(pdf, /(?:[\d.]+ [\d.]+ l\n){100}/); // the sampled curve
        }
        if (name !== "plot") {
          assert.ok(labels.includes("A (B) & café \\ C"), labels.join("|"));
          assert.match(pdf, / c h\n/); // circular markers
        }
      } finally {
        await task.destroy();
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The page's drawing operators for each Sage expression, saved as PDF.
function drawings(...plots: string[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), "sbpdf-"));
  try {
    execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--sage", "-c",
      plots.map((p, i) => `(${p}).save(${JSON.stringify(join(dir, i + ".pdf"))}, axes=False)`).join("\n")]);
    return plots.map((_, i) => {
      const pdf = readFileSync(join(dir, i + ".pdf")).toString("latin1");
      checkOffsets(pdf);
      return pdf;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a PDF's points and polygons keep their alpha", () => {
  const [none, half, full, circle] = drawings("point((0, 0), alpha=0)", "point([(0, 0), (1, 1)], alpha=0.5)",
    "point((0, 0), alpha=1)", "polygon([(0, 0), (1, 0), (0, 1)], alpha=0.25)");
  assert.match(none, /\/A0 << \/ca 0 \/CA 0 >>/);
  assert.match(half, /\/A0 << \/ca 0\.5 \/CA 0\.5 >>/);
  assert.equal(half.match(/\/A0 gs/g)?.length, 2); // each point on its own
  assert.doesNotMatch(full, / gs\n/);
  assert.match(circle, /\/ca 0\.25/);
  // as given, not rounded to a byte or two decimals: many faint shapes add up
  const [faint, polygon] = drawings("point([(0, 0)]*3, alpha=0.001)", "polygon([(0, 0), (1, 0), (0, 1)], alpha=0.004)");
  assert.match(faint, /\/ca 0\.001 \/CA 0\.001 /);
  assert.equal(faint.match(/\/A0 gs/g)?.length, 3);
  assert.match(polygon, /\/ca 0\.004 /);
});

test("a PDF's outlines of polygons and circles keep their alpha", () => {
  const T = "[(0, 0), (1, 0), (0, 1)]";
  const [none, half, ring, solid] = drawings(`polygon(${T}, edgecolor='red', thickness=8, alpha=0)`, `polygon(${T}, fill=False, alpha=0.5)`,
    "circle((0, 0), 1, alpha=0.5)", `polygon(${T}, edgecolor='red')`);
  assert.match(none, /\/A0 << \/ca 0 \/CA 0 >>/);
  assert.match(half, /\/CA 0\.5 /);
  assert.match(ring, /\/CA 0\.5 /);
  assert.doesNotMatch(solid, / gs\n/);
});

test("a PDF draws #rgb colors as #rrggbb", () => {
  const [short, long, mixed] = drawings("line([(0, 0), (1, 1)], color='#f00')", "line([(0, 0), (1, 1)], color='#ff0000')",
    "line([(0, 0), (1, 1)], color='#36c')");
  assert.match(short, /\n1 0 0 RG\n/);
  assert.equal(short, long);
  assert.match(mixed, /\n0\.2 0\.4 0\.8 RG\n/);
});

test("a PDF has no line for thickness 0", () => {
  const [zero, one] = drawings("line([(0, 0), (1, 1)], thickness=0)", "line([(0, 0), (1, 1)], thickness=1)");
  assert.doesNotMatch(zero, /\nS\n/);
  assert.match(one, /\nS\n/);
  // a thin line is one: 0.001 points, in units of 1/100 inch
  const [thin] = drawings("line([(0, 0), (1, 1)], thickness=0.001)");
  assert.ok(Math.abs(Number(/\n([\d.]+) w\n/.exec(thin)![1]) * 0.72 - 0.001) < 2e-4);
  assert.match(thin, /\nS\n/);
});

test("a PDF's aligned labels use the fonts' widths", () => {
  const at = (pdf: string) => Number(/BT 1 0 0 -1 ([\d.]+) /.exec(pdf)![1]);
  const label = (s: string, align: string) => `text(${JSON.stringify(s)}, (0, 0), horizontal_alignment='${align}', fontsize=32)`;
  const [left, wide, narrow, middle, greek] = drawings(label("WWW", "left"), label("WWW", "right"), label("iii", "right"),
    label("WWW", "center"), label("π", "right")).map(at);
  const em = 32 * 100 / 72;
  // Helvetica's W is 0.944 em wide and its i 0.222; Symbol's pi is 0.549.
  for (const [got, want] of [[wide, 3 * 0.944], [narrow, 3 * 0.222], [middle, 1.5 * 0.944], [greek, 0.549]])
    assert.ok(Math.abs(left - got - want * em) < 0.02, `${left} - ${got}, not ${want} em`);
});

test("a PDF tells x from its bar, and the two epsilons and phis apart", async () => {
  const [x, bar, over, eps, vareps, phi, varphi] = drawings(...["x", "\\bar{x}", "\\overline{x}", "\\epsilon", "\\varepsilon",
    "\\phi", "\\varphi"].map(s => `text(r"$${s}$", (0, 0))`));
  const line = /ET\n[-\d. ]+ m\n(?:[-\d. ]+ l\n)+h\nf\n/;
  assert.doesNotMatch(x, line);
  assert.match(bar, line);
  assert.equal(bar, over);
  assert.match(eps, /\/S [\d.]+ Tf 65 Tz \(\xce\) Tj 100 Tz/);
  assert.match(vareps, /\/S [\d.]+ Tf \(e\) Tj/);
  assert.match(phi, /\/S [\d.]+ Tf \(f\) Tj/); // the barred one
  assert.match(varphi, /\/S [\d.]+ Tf \(j\) Tj/);
  // and a reader copies the letter that was written
  for (const [pdf, letter] of [[eps, "ϵ"], [vareps, "ε"], [phi, "ϕ"], [varphi, "φ"]]) {
    const task = getDocument({ data: new Uint8Array(Buffer.from(pdf, "latin1")), stopAtErrors: true, verbosity: 0 });
    try {
      const page = await (await task.promise).getPage(1);
      assert.equal((await page.getTextContent()).items.map((item: any) => item.str).join(""), letter);
    } finally {
      await task.destroy();
    }
  }
});

// The boxes [left, top, width, height] of the shapes in a path's points, one string a shape.
const boxes = (shapes: string[]) => shapes.map(shape => {
  const v = [...shape.matchAll(/-?\d+(\.\d+)?/g)].map(m => Number(m[0])), x = v.filter((_, i) => i % 2 === 0), y = v.filter((_, i) => i % 2);
  return [Math.min(...x), Math.min(...y), Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)];
});

test("a PDF's overline is one line over the whole expression", () => {
  const bars = (pdf: string) => [...pdf.matchAll(/ET\n((?:[-\d. ]+ [mlc]\n|h\n)+)f\n/g)].flatMap(m => boxes(m[1].split("h\n").slice(0, -1)));
  const [sum, two, twice, script, plain] = drawings(...["\\overline{x+y}", "\\bar{x}+\\bar{y}", "\\overline{\\overline{x}}", "\\overline{x^2}", "\\bar{x}"]
    .map(s => `text(r"$${s}$", (0, 0), fontsize=36)`)).map(bars);
  const em = 50;
  assert.equal(sum.length, 1);
  assert.equal(two.length, 2);
  assert.ok(sum[0][2] > two[0][2] + two[1][2] + 0.5 * em); // over the + too
  assert.equal(twice.length, 2);
  assert.ok(Math.abs(twice[0][1] - twice[1][1]) >= 0.08 * em);
  assert.equal(twice[0][2], twice[1][2]);
  assert.equal(script.length, 1);
  assert.ok(script[0][1] < plain[0][1] - 0.1 * em); // above the exponent
});

test("an SVG draws a label's bars as shapes", () => {
  // Not every renderer draws a text-decoration on a tspan with others inside it (librsvg), nor two as two lines.
  const label = (s: string, options = "") => `print((text(r"$${s}$", (0, 0), fontsize=36, axes=False${options}))._sagebrush_svg_())`;
  const lines = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--sage", "-c", [
    ...["x", "\\bar{x}", "\\overline{x}", "\\overline{x+y}", "\\bar{x}+\\bar{y}", "\\overline{\\overline{x}}", "\\overline{x^2}", "\\mathbf{\\bar{x}}", "\\overline{\\hat{x}}"].map(s => label(s)),
    label("\\bar{x}", ", color='red', rotation=30"),
    "import matplotlib.pyplot as plt",
    "fig, ax = plt.subplots()",
    "ax.set_xticks([0, 1], ['0', r'$\\bar{a}$'], fontsize=20)",
    "print(fig._svg())",
  ].join("\n")], { encoding: "utf8" }).trim().split("\n");
  const bars = (svg: string) => [...svg.matchAll(/<path data-drawn="1" d="([^"]*)"/g)].flatMap(m => boxes(m[1].split("Z").slice(0, -1)));
  const [plain, bar, over, sum, two, twice, script, bold, hat, styled, tick] = lines;
  const em = 50, close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.02, `${a}, not ${b}`);
  assert.equal(lines.length, 11);
  assert.equal(bars(plain).length, 0);
  assert.equal(bars(bar).length, 1);
  close(bars(bar)[0][2], 0.5 * em); // Arial's x
  assert.deepEqual(bars(over), bars(bar));
  assert.equal(bars(sum).length, 1);
  close(bars(sum)[0][2], (0.5 + 0.25 + 0.584 + 0.25 + 0.5) * em); // over the + and its spaces too
  assert.equal(bars(two).length, 2);
  assert.equal(bars(twice).length, 2);
  close(bars(twice)[0][1] - bars(twice)[1][1], 0.14 * em);
  assert.ok(bars(script)[0][1] < bars(bar)[0][1] - 0.1 * em); // above the exponent
  close(bars(bold)[0][2], 0.556 * em);
  assert.equal(bars(hat).length, 2);
  close(bars(hat)[1][2], 0.5 * em); // an accent takes no room
  for (const svg of lines.slice(1)) {
    assert.doesNotMatch(svg, /text-decoration|[\u0300-\u036f\u20d0-\u20ff]/);
    assert.match(svg, /<text font-family="Helvetica, Arial, /); // the font the bar is measured in
    assert.doesNotMatch(svg, /<text font-family="Helvetica[^>]*dominant-baseline/); // which librsvg 2.58 ignores
  }
  // painted and turned as its label
  assert.match(styled, /<path data-drawn="1" d="M[^"]*Z"(?= [^>]*fill="red")(?= [^>]*transform="rotate\(-30 )[^>]*\/>/);
  const size = Number(/<g font-size="([\d.]+)"[^>]*>(?:(?!<g ).)*<text font-family="Helvetica/.exec(tick)![1]);
  assert.ok(size > 11);
  close(bars(tick)[0][2], 0.556 * size); // a tick label's size is its group's
});

// A PNG's pixels that are not white, as [row, column].
function inked(png: Buffer): [number, number][] {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  assert.equal(png[24], 8);
  const n = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[png[25]], idat: Buffer[] = [];
  assert.ok(n);
  for (let i = 8; i < png.length; i += 12 + png.readUInt32BE(i))
    if (png.toString("latin1", i + 4, i + 8) === "IDAT") idat.push(png.subarray(i + 8, i + 8 + png.readUInt32BE(i)));
  const raw = inflateSync(Buffer.concat(idat)), stride = width * n, out: [number, number][] = [];
  let above = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], row = Uint8Array.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i < n ? 0 : row[i - n], b = above[i], c = i < n ? 0 : above[i - n];
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      row[i] += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
    }
    for (let x = 0; x < width; x++) if (row[x * n] < 200) out.push([y, x]);
    above = row;
  }
  return out;
}

test("each mark over a label's letters is above them, in an SVG and in a PNG", () => {
  const accents = ["hat", "check", "tilde", "vec", "breve", "acute", "grave", "dot", "ddot", "bar"];
  const labels = [...accents.flatMap(a => [`\\${a}{x}`, `\\${a}{X}`]), "\\hat{\\theta}", "\\tilde{n}", "\\vec{F}", "0.\\overline{12}", "\\bar{b}",
    "\\overline{x+y}", "\\bar{\\alpha}", "2^{\\overline{ab}}", "2^{\\hat{b}}", "\\overline{x^2}", "\\mathbf{\\overline{1b}}", "\\mathbf{\\hat{n}}", "\\widehat{xyz}",
    "\\widetilde{Ab}", "\\overline{\\dot{x_1}}", "\\overline{\\dot{x}}", "\\dot{\\overline{x}}", "\\hat{\\dot{X}}", "\\dot{\\hat{X}}", "\\bar{\\bar{x}}"];
  // the letters alone (the marks flat: they still take their room), then the SVG's marks alone (as the PNG module draws them, once not taken for its own), then the PNG
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--sage", "-c", String.raw`
import base64, re
from _graphics import svg_png
for s in ${JSON.stringify(labels)}:
    svg = text("$" + s + "$", (0, 0), fontsize=45, axes=False)._sagebrush_svg_()
    flat = re.sub(r' data-over="[^"]*"', lambda m: re.sub(r"(-?\d+) -?\d+", r"\1 0", m.group()), svg)
    for each in (flat, re.sub(r"<text.*?</text>", "", svg).replace(' data-drawn="1"', ""), svg):
        print(base64.b64encode(svg_png(each, 100, strict=True)).decode())
`], { encoding: "utf8", maxBuffer: 1 << 26 }).trim().split("\n").map(s => inked(Buffer.from(s, "base64")));
  assert.equal(out.length, 3 * labels.length);
  const drawn = new Map<string, string>();
  labels.forEach((name, i) => {
    const [letters, svg, png] = out.slice(3 * i, 3 * i + 3), at = new Set(letters.map(String));
    for (const [kind, marks] of [["SVG", svg], ["PNG", png.filter(p => !at.has(String(p)))]] as const) {
      assert.ok(marks.length && letters.length, name);
      const columns = marks.map(([, x]) => x), left = Math.min(...columns), right = Math.max(...columns);
      const lowest = Math.max(...marks.map(([y]) => y));
      const first = letters.reduce((m, [y, x]) => x >= left && x <= right ? Math.min(m, y) : m, Infinity);
      assert.ok(first - lowest > 1, `${name} in ${kind}: the marks' last row is ${lowest}, the letters' first ${first}`);
      assert.ok(first - lowest < 20, `${name} in ${kind}: ${first - lowest} rows apart`);
      // marks on one another: a blank row between them
      const rows = [...new Set(marks.map(([y]) => y))].sort((a, b) => a - b), gaps = rows.filter((y, j) => j && y > rows[j - 1] + 1).length;
      assert.equal(gaps, /^\\(dot|hat|bar|overline)\{\\(dot|hat|bar|overline)\{/.test(name) ? 1 : 0, `${name} in ${kind}: the marks' rows`);
      const picture = `${kind} ${marks.join(" ")} over ${letters.join(" ")}`;
      assert.ok(!drawn.has(picture), `${name} is drawn as ${drawn.get(picture)}`);
      drawn.set(picture, name);
    }
  });
});

test("a mark meets no neighbour of its letters", () => {
  // Each label's connected shapes, as a PNG draws it, and as the PNG module draws its SVG's own marks.
  const shapes = (points: [number, number][]) => {
    const left = new Set(points.map(([y, x]) => y * 10000 + x));
    let n = 0;
    for (const start of left) {
      n++;
      const next = [start];
      left.delete(start);
      while (next.length) {
        const at = next.pop()!;
        for (const d of [1, -1, 10000, -10000, 10001, -10001, 9999, -9999]) if (left.delete(at + d)) next.push(at + d);
      }
    }
    return n;
  };
  const labels: [string, number, number][] = [ // the label, its shapes, those of its marks
    ["$g$\\n$\\\\overline{\\\\overline{X}}$", 4, 2], ["$\\\\ddot{i}\\\\ddot{j}$", 8, 4], ["$\\\\hat{i}\\\\hat{j}$", 6, 2], ["$\\\\vec{l}^T$", 3, 1],
    ["$\\\\hat{i}^2$", 4, 1], ["$\\\\bar{x}\\\\bar{y}$", 4, 2], ["$\\\\dot{Å}$", 2, 1], ["$\\\\hat{\\\\int}$", 2, 1], ["$x_{i_{j_{\\\\hat{x}}}}$", 7, 1]];
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--sage", "-c", String.raw`
import base64, re
from _graphics import svg_png
for s in [${labels.map(([s]) => `"${s}"`).join(", ")}]:
    svg = text(s, (0, 0), fontsize=45, axes=False)._sagebrush_svg_()
    for each in (svg, re.sub(r"<text.*?</text>", "", svg).replace(' data-drawn="1"', "")):
        print(base64.b64encode(svg_png(each, 100, strict=True)).decode())
`], { encoding: "utf8", maxBuffer: 1 << 26 }).trim().split("\n").map(s => shapes(inked(Buffer.from(s, "base64"))));
  assert.deepEqual(labels.map(([s], i) => [s, out[2 * i], out[2 * i + 1]]), labels);
});

test("an SVG's marked letters are placed where their mark is", () => {
  const svgs = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--sage", "-c", [
    ...["x,\\ldots,\\dot{x}", "\\dot{x}\\longrightarrow\\dot{y}"].map(s => `print(text(r"$${s}$", (0, 0), fontsize=36, axes=False, horizontal_alignment="left")._sagebrush_svg_())`),
    // two bars need more room between lines than their letters do; the PNG and PDF writers get the label as it was
    ...["X", "\\overline{\\overline{X}}"].map(s => `print(text("$g$\\n" + r"$${s}$", (0, 0), fontsize=36, axes=False)._sagebrush_svg_().replace("\\n", " "))`),
    "from _graphics import unshift_text",
    `print(unshift_text(text(r"$a\\dot{x}b$", (0, 0), fontsize=36, axes=False)._sagebrush_svg_()))`,
  ].join("\n")], { encoding: "utf8" }).trim().split("\n");
  const em = 50, starts = (svg: string) => [...svg.matchAll(/<tspan x="([^"]*)" data-over=/g)].map(m => Number(m[1]));
  const dots = (svg: string) => boxes(/<path data-drawn="1" d="([^"]*)"/.exec(svg)![1].split("Z").slice(0, -1)).map(([x, , w]) => x + w / 2);
  for (const svg of svgs.slice(0, 2)) {
    const x = starts(svg), dot = dots(svg);
    assert.equal(x.length, dot.length);
    x.forEach((at, i) => assert.ok(dot[i] > at + 0.2 * em && dot[i] < at + 0.4 * em, `${dot[i]} over a letter at ${at}`));
  }
  const text = (svg: string) => Number(/<text [^>]*data-x="([^"]*)"/.exec(svg)![1]);
  assert.ok(Math.abs(starts(svgs[0])[0] - text(svgs[0]) - (0.5 + 0.278 + 1 + 0.278) * em) < 0.1); // x , … ,
  assert.ok(starts(svgs[1])[1] - starts(svgs[1])[0] > (0.5 + 1.434) * em); // past the arrow
  const lines = (svg: string) => { const y = [...svg.matchAll(/<text [^>]*? y="([^"]*)"/g)].map(m => Number(m[1])); return y[1] - y[0]; };
  assert.ok(lines(svgs[3]) > lines(svgs[2]) + 0.05 * em);
  assert.match(svgs[4], /<text [^>]*text-anchor="middle"/);
  assert.doesNotMatch(svgs[4], /<tspan x=|data-anchor=|data-x=/);
});

test("an SVG's marked letters start past the text before them", () => {
  // Linux often has Nimbus Sans for Helvetica: its sum, product and "in" are 1 em wide, Arial's sum 0.72.
  const narrow: Record<string, number> = { i: 0.222, n: 0.556, 1: 0.556, "=": 0.584, " ": 0.278, "\u2004": 0.333, x: 0.5, A: 0.667, "\u200b": 0 };
  const fonts = [{ ...narrow, "∑": 0.996, "∏": 0.996, "∈": 1 }, { ...narrow, "∑": 0.713, "∏": 0.823, "∈": 0.725 }];
  const labels = ["\\sum_i\\bar{x}_i", "\\sum_{i=1}^n\\dot{x}_i", "\\prod_i\\hat{x}", "\\bar{x}\\in\\bar{A}", "\\overline{\\sum x}\\,n"];
  const svgs = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--sage", "-c",
    labels.map(s => `print(text(r"$${s}$", (0, 0), fontsize=36, axes=False)._sagebrush_svg_())`).join("\n")], { encoding: "utf8" }).trim().split("\n");
  assert.equal(svgs.length, labels.length);
  const em = 50;
  svgs.forEach((svg, n) => fonts.forEach((font, f) => {
    const [, start, body] = /<text [^>]*? x="([^"]*)" text-anchor="start"[^>]*>(.*?)<\/text>/.exec(svg)!;
    let at = Number(start), placed = 0;
    const sizes = [em];
    for (const [piece, tag] of body.matchAll(/<(\/?tspan)[^>]*>|[^<]+/g)) {
      if (tag === "/tspan") sizes.pop();
      else if (tag) {
        sizes.push(sizes[sizes.length - 1] * Number(/ font-size="(\d+)%"/.exec(piece)?.[1] ?? 100) / 100);
        const x = / x="([^"]*)"/.exec(piece);
        if (!x) continue;
        placed++;
        assert.ok(Number(x[1]) > at - 0.02 * em, `${labels[n]}, font ${f}: a place at ${x[1]}, the text before it ends at ${at}`);
        assert.ok(Number(x[1]) < at + 0.4 * em, `${labels[n]}, font ${f}: a place at ${x[1]}, far from the text before it, which ends at ${at}`);
        at = Number(x[1]);
      } else for (const c of piece.replace(/\u2009/g, "")) {
        assert.ok(c in font, `${labels[n]}: no width for ${JSON.stringify(c)}`);
        at += font[c as keyof typeof font] * sizes[sizes.length - 1];
      }
    }
    assert.ok(placed > 0);
  }));
});

test("a PDF draws a label's accents", () => {
  const marks = (pdf: string) => [...pdf.matchAll(/ET\n((?:[-\d. ]+ [mlc]\n|h\n)+)f\n/g)].flatMap(m => boxes(m[1].split("h\n").slice(0, -1)));
  const [dot, capital, two, wide] = drawings(...["\\dot{x}", "\\dot{X}", "\\hat{\\ddot{x}}", "\\widehat{xyz}"].map(s => `text(r"$${s}$", (0, 0), fontsize=36)`)).map(marks);
  assert.deepEqual([dot, capital, two, wide].map(m => m.length), [1, 1, 3, 1]);
  assert.ok(capital[0][1] < dot[0][1] - 0.15 * 50); // higher over a capital
  assert.ok(two[2][1] + two[2][3] < two[0][1]); // the hat above the dots
  assert.ok(wide[0][2] > 1.4 * 50); // as wide as its letters
});

test("an SVG's texts are placed by dy", () => {
  // librsvg 2.58 ignores dominant-baseline
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--sage", "-c", String.raw`
for s, v in (("a", "center"), ("a", "top"), ("a", "bottom"), ("$^2x$", "center")):
    print(text(s, (0, 0), axes=False, vertical_alignment=v)._sagebrush_svg_())
print(plot(x, (x, 0, 1), legend_label="$x^2$")._sagebrush_svg_())
print(text3d("a", (0, 0, 0))._repr_svg_())
`], { encoding: "utf8" }).trim().split("\n");
  assert.equal(out.length, 6);
  for (const svg of out) assert.doesNotMatch(svg, /dominant-baseline/);
  const [middle, top, bottom, script, plot, space] = out;
  assert.match(middle, /<text [^>]* dy="0\.26em"[^>]*>a</);
  assert.match(top, /<text [^>]* dy="0\.724em"[^>]*>a</);
  assert.doesNotMatch(bottom, /<text [^>]* dy=/);
  // a browser takes a first tspan's dy in place of the text's: a zero-width space has the text's
  assert.match(script, /<text [^>]* dy="0\.26em"[^>]*>\u200b<tspan [^>]*dy="-0\.55em"/);
  assert.match(plot, /text-anchor="end" dy="0\.26em">0\.2</); // a tick label
  assert.match(plot, /<text [^>]* dy="0\.26em"[^>]*><tspan font-style="italic">x</); // the legend's
  assert.match(space, /<text [^>]* dy="0\.26em"[^>]*>a</);
});

test("a PNG and a PDF place their texts by the attribute", () => {
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--sage", "-c", String.raw`
from _graphics import shift_text, unshift_text
for s in ('<text x="1" y="2" dominant-baseline="middle" fill="red">a</text>', '<text x="1" dominant-baseline="central"><tspan font-size="70%" dy="-0.55em">2</tspan></text>',
          '<text dominant-baseline="hanging">a</text>', '<text x="1"><tspan dy="0.26em">a</tspan></text>'):
    print(shift_text(s) != s, unshift_text(shift_text(s)).replace(chr(0x200b), "") == s)
`], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(out, ["True True", "True True", "True True", "False True"]);
});
