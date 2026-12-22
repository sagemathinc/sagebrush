import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync, constants } from "node:zlib";
import { createHash } from "node:crypto";

// PNG files (lib/_png.py, src/runtime/raster.ts, engine/raster): savefig's
// PNG and imread, against what CPython with matplotlib printed for the same
// programs (test/png-oracle.json, from test/png_oracle_gen.py: CI has no
// matplotlib), and the limits that bound the work for an untrusted file.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "png-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8", cwd: TEST });
const py = (code: string) => run(["-c", code]);

test("imread reads every kind of PNG as matplotlib does (and fails as it does)", () => {
  assert.equal(run([TEST + "png_imread_cases.py"]), oracle["png_imread_cases.py"]);
});

test("savefig's PNG has matplotlib's size, color type, resolution and text keys, and reads back as matplotlib's", () => {
  assert.equal(run([TEST + "png_savefig_cases.py"]), oracle["png_savefig_cases.py"]);
});

test("savefig's arguments act as matplotlib's: transparent and facecolor, axes patches, subplots, file objects, metadata", () => {
  assert.equal(run([TEST + "png_savefig_args_cases.py"]), oracle["png_savefig_args_cases.py"]);
});

test("colors are checked as matplotlib checks them, savefig's facecolor too, and reach the SVG only as hex (CORR-788-1)", () => {
  assert.equal(run([TEST + "png_color_cases.py"]), oracle["png_color_cases.py"]);
});

test("the pixel marker ',' is one pixel of the PNG at any markersize and dpi, and scatter's is the square 's', as matplotlib's", () => {
  assert.equal(run([TEST + "png_pixel_marker_cases.py"]), oracle["png_pixel_marker_cases.py"]);
});

test("translucent markers, scatter points, bars and pixel markers over each other build up their color, as matplotlib's; one line crossing itself does not", () => {
  // (each channel within 1, as above; the number of pixels of each color exactly)
  const parse = (out: string) => out.trim().split("\n").map((l) => ({
    label: l.slice(0, l.indexOf("[")),
    px: [...l.matchAll(/(\d+), (\d+), (\d+), (\d+)/g)].map((m) => m.slice(1, 5).map(Number)),
    counts: [...l.matchAll(/\), (\d+)\)/g)].map((m) => Number(m[1])),
  }));
  const got = parse(run([TEST + "png_alpha_stack_cases.py"])), want = parse(oracle["png_alpha_stack_cases.py"]);
  assert.deepEqual(got.map((g) => g.label), want.map((w) => w.label));
  for (let i = 0; i < want.length; i++) {
    const msg = `${want[i].label}: ${JSON.stringify(got[i].px)} against ${JSON.stringify(want[i].px)}`;
    assert.deepEqual(got[i].counts, want[i].counts, msg);
    assert.equal(got[i].px.length, want[i].px.length, msg);
    assert.ok(got[i].px.every((p, j) => p.every((v, k) => Math.abs(v - want[i].px[j][k]) <= 1)), msg);
  }
});

test("bars' edges as matplotlib draws them: edgecolor= (ec=) and linewidth= (lw=), one or one per bar, with alpha; a width alone draws none", () => {
  // (each channel within 1, as above)
  const parse = (out: string) => out.trim().split("\n").map((l) => ({
    label: l.slice(0, l.indexOf("[")),
    px: [...l.matchAll(/(\d+), (\d+), (\d+), (\d+)/g)].map((m) => m.slice(1, 5).map(Number)),
  }));
  const got = parse(run([TEST + "png_bar_edge_cases.py"])), want = parse(oracle["png_bar_edge_cases.py"]);
  assert.deepEqual(got.map((g) => g.label), want.map((w) => w.label));
  for (let i = 0; i < want.length; i++) {
    const msg = `${want[i].label}: ${JSON.stringify(got[i].px)} against ${JSON.stringify(want[i].px)}`;
    assert.equal(got[i].px.length, want[i].px.length, msg);
    assert.ok(got[i].px.every((p, j) => p.every((v, k) => Math.abs(v - want[i].px[j][k]) <= 1)), msg);
  }
});

test("a color's alpha, and none in any case, in the pixels of a PNG as in matplotlib's (CORR-3D8-1)", () => {
  // (each channel within 1 of matplotlib's: Agg truncates where tiny-skia rounds when it blends)
  const parse = (s: string) => s.trim().split("\n").map((l) => {
    const i = l.lastIndexOf("[");
    return { label: l.slice(0, i), px: JSON.parse(l.slice(i)) as number[] };
  });
  const got = parse(run([TEST + "png_alpha_cases.py"])), want = parse(oracle["png_alpha_cases.py"]);
  assert.deepEqual(got.map((g) => g.label), want.map((w) => w.label));
  for (let i = 0; i < want.length; i++)
    assert.ok(got[i].px.every((v, k) => Math.abs(v - want[i].px[k]) <= 1), `${want[i].label}: ${got[i].px} against ${want[i].px}`);
});

test("text a program gives reaches the SVG escaped: titles, labels, ticks, legends, texts, annotations (CORR-788-1)", () => {
  const out = py(`
import io, matplotlib.pyplot as plt
for bad in ['red"/><script>void 0</script><rect fill="red', 'a" onload="void 0']:
    fig, ax = plt.subplots()
    ax.set_title(bad); ax.set_xlabel(bad); ax.set_ylabel(bad)
    ax.plot([0, 1], [0, 1], label=bad); ax.axhline(0.5, label=bad); ax.legend()
    ax.text(0, 0, bad); ax.annotate(bad, (0, 0), (1, 1), arrowprops={})
    ax.set_xticks([0, 1], [bad, bad])
    plt.suptitle(bad)
    b = io.StringIO()
    fig.savefig(b, format="svg")
    for s in (fig._svg(), b.getvalue()):
        print("<script" in s, 'onload="' in s, "&lt;script&gt;" in s or "onload=&quot;" in s)
    plt.close("all")
`);
  assert.equal(out, "False False True\n".repeat(4));
});

// a PNG file from its IHDR fields and the IDAT data given
function crc32(b: Uint8Array): number {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}
function png(w: number, h: number, idat: Uint8Array, extra: Buffer[] = []): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", ihdr), ...extra, chunk("IDAT", idat), chunk("IEND", new Uint8Array())]);
}
const dir = mkdtempSync(join(tmpdir(), "sb-png-"));
const file = (name: string, b: Buffer) => {
  writeFileSync(join(dir, name), b);
  return JSON.stringify(join(dir, name));
};

test("imread refuses, before allocating it, an image wider or taller than 16384 or of more than 2**24 pixels", () => {
  const tiny = deflateSync(Buffer.from([0, 1, 2, 3]));
  const out = py(`
import matplotlib.pyplot as plt
for f in [${file("wide.png", png(16385, 1, tiny))}, ${file("big.png", png(4097, 4097, tiny))}, ${file("ok.png", png(1, 1, tiny))}]:
    try:
        print(plt.imread(f).shape)
    except ValueError as e:
        print("ValueError", e)
`);
  assert.equal(out, [
    "ValueError imread: a PNG image of 16385 x 1 pixels: Sagebrush reads at most 16384 on a side and 16777216 in all",
    "ValueError imread: a PNG image of 4097 x 4097 pixels: Sagebrush reads at most 16384 on a side and 16777216 in all",
    "(1, 1, 3)",
    "",
  ].join("\n"));
});

test("imread stops at the image's last row: the image data after it is not inflated", () => {
  // a file whose image data inflates to 64 MB more than its 2 pixels need,
  // read as its 2 pixels; and one whose image data goes on with what is not
  // deflate at all, an OSError as in matplotlib (the decoder reads ahead
  // within the chunk it has, never past what it can keep).  No clock (a time
  // bound here was #806's kind of flake): that the rows are read one by one,
  // never the whole frame, is pinned by the first test's files, which a
  // whole-frame read (next_frame) fails
  const rows = deflateSync(Buffer.from([0, 10, 20, 30, 0, 40, 50, 60]), { finishFlush: constants.Z_SYNC_FLUSH });
  const bomb = deflateSync(Buffer.concat([Buffer.from([0, 10, 20, 30, 0, 40, 50, 60]), Buffer.alloc(64 << 20)]), { level: 9 });
  const out = py(`
import matplotlib.pyplot as plt
a = plt.imread(${file("bomb.png", png(1, 2, bomb))})
print([round(v * 255) for v in a.ravel().tolist()])
try:
    plt.imread(${file("garbage.png", png(1, 2, Buffer.concat([rows, Buffer.alloc(64, 0xff)])))})
except OSError as e:
    print("OSError")
`);
  assert.equal(out, "[10, 20, 30, 40, 50, 60]\nOSError\n");
});

test("imread caps the memory of a file's other chunks at 64 MB", () => {
  const text = (n: number) => chunk("tEXt", Buffer.concat([Buffer.from("Comment\0"), Buffer.alloc(n, 0x41)]));
  const ok = png(1, 1, deflateSync(Buffer.from([0, 1, 2, 3])), [text(1 << 20)]);
  const big = png(1, 1, deflateSync(Buffer.from([0, 1, 2, 3])), [text(40 << 20), text(40 << 20)]);
  const out = py(`
import matplotlib.pyplot as plt
for f in [${file("text-ok.png", ok)}, ${file("text-big.png", big)}]:
    try:
        print(plt.imread(f).shape)
    except ValueError as e:
        print("ValueError", e)
`);
  assert.equal(out, "(1, 1, 3)\nValueError imread: a PNG file whose chunks need more than the 64 MB Sagebrush gives them\n");
});

test("imread caps a file's chunks (HARD-6BC-2): empty image data chunks by the hundred thousand are refused before decoding", () => {
  // at most 4096 + rows + bytes / 4096 chunks (engine/raster/src/pngio.rs,
  // max_chunks): the decoder's work for each, also an empty one, is bounded,
  // and an encoder's chunks of 8 KB or more, or one a row, are read.  The
  // count is taken in one pass before the decoder sees the file, told without
  // a clock (#806's): a file past it whose image data is broken as well is
  // refused for its chunks, not for its data
  const head = (w: number, h: number) => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr.set([8, 2, 0, 0, 0], 8);
    return [Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", ihdr)];
  };
  const empty = chunk("IDAT", new Uint8Array());
  const end = chunk("IEND", new Uint8Array());
  const data = chunk("IDAT", deflateSync(Buffer.from([0, 1, 2, 3])));
  const many = (k: number, d = data) => Buffer.concat([...head(1, 1), ...Array(k).fill(empty), d, end]);
  // (a file of k empty chunks has k + 3; a 1 x 1 image's limit is 4096 + 1 + len / 4096)
  const limit = (k: number) => 4097 + Math.floor((many(0).length + 12 * k) / 4096);
  let k = 4000;
  while (k + 4 <= limit(k + 1)) k++;
  // a 64 x 512 image a row a chunk, as some encoders write it
  const rows = Buffer.concat(Array.from({ length: 512 }, (_, y) => Buffer.from([0, ...Array(192).fill(y % 256)])));
  const z = deflateSync(rows);
  const perRow = Buffer.concat([...head(64, 512), ...Array.from({ length: 512 }, (_, i) => chunk("IDAT", z.subarray(Math.floor((i * z.length) / 512), Math.floor(((i + 1) * z.length) / 512)))), end]);
  const broken = chunk("IDAT", Buffer.alloc(64, 0xff));
  const out = py(`
import matplotlib.pyplot as plt
print(plt.imread(${file("per-row.png", perRow)}).shape)
print(plt.imread(${file("at-limit.png", many(k))}).shape)
for f in [${file("over-limit.png", many(k + 1))}, ${file("many.png", many(200000))}, ${file("many-broken.png", many(200000, broken))}]:
    try:
        plt.imread(f)
    except (ValueError, OSError) as e:
        print(type(e).__name__, str(e).split(",")[0])
`);
  assert.equal(out, [
    "(512, 64, 3)",
    "(1, 1, 3)",
    `ValueError imread: a PNG file of more than ${limit(k + 1)} chunks`,
    `ValueError imread: a PNG file of more than ${limit(200000)} chunks`,
    `ValueError imread: a PNG file of more than ${limit(200000)} chunks`,
    "",
  ].join("\n"));
});

test("nested opacity groups and clip paths are limited before their rasters are allocated (HARD-6BC-1)", () => {
  // (each keeps a raster the size of the picture while its content is drawn:
  // at most 16 nested, and 256 MB with the picture's).  "Before" is told by
  // the module's memory, which only grows, not by a clock (a 1 s bound failed
  // on a slow runner, #806): each case in a fresh process, a refused drawing
  // grows it no more than the deepest one allowed of its kind (16 nested; 3
  // opacity groups at 4096 x 4096) and less than half its next raster more,
  // so the one refused was never allocated.
  const one = (depth: number, size: number, attr: string) => {
    const out = py(`
import _sbraster
def nested(depth, size, attr):
    s = '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d"><defs><clipPath id="c"><rect width="9" height="9"/></clipPath></defs>' % (size, size)
    return s + ("<g %s>" % attr) * depth + '<rect width="1" height="1" fill="red"/>' + "</g>" * depth + "</svg>"
_sbraster.render(nested(1, 8, 'opacity="0.5"'), 1.0, 0, 0, "white", 100.0, [])  # (the module compiled)
m = _sbraster.memory_bytes()
try:
    _sbraster.render(nested(${depth}, ${size}, '${attr}'), 1.0, 0, 0, "white", 100.0, [])
    print("drawn")
except ValueError as e:
    print("ValueError", e)
print(_sbraster.memory_bytes() - m)
`).trim().split("\n");
    return { said: out[0], grew: Number(out[1]) };
  };
  const op = 'opacity="0.5"', clip = 'clip-path="url(#c)"', a = 512 * 512, big = 4096 * 4096;
  const deep = "ValueError opacity groups and clip paths nested more than 16 deep";
  const allowedLayers = one(16, 512, op), refusedLayers = one(17, 512, op);
  const allowedMasks = one(16, 512, clip), refusedMasks = one(200, 512, clip);
  const allowedBig = one(3, 4096, op), refusedBig = one(4, 4096, op);
  assert.deepEqual([allowedLayers.said, refusedLayers.said, allowedMasks.said, refusedMasks.said, allowedBig.said, refusedBig.said], [
    "drawn", deep, "drawn", deep, "drawn",
    "ValueError a drawing of 4096 x 4096 pixels whose nested opacity groups and clip paths need more than 256 MB at once",
  ]);
  // (a layer is 4 bytes a pixel, a mask 1)
  assert.ok(refusedLayers.grew < allowedLayers.grew + 2 * a, `17 deep grew ${refusedLayers.grew}, 16 deep ${allowedLayers.grew}`);
  assert.ok(refusedMasks.grew < allowedMasks.grew + a / 2, `200 clip paths grew ${refusedMasks.grew}, 16 ${allowedMasks.grew}`);
  assert.ok(refusedBig.grew < allowedBig.grew + 2 * big, `4 at 4096 grew ${refusedBig.grew}, 3 ${allowedBig.grew}`);
});

test("a PNG module fetched from a URL runs only with the SHA-256 the page was built with, which it must have", () => {
  // (rasterBytes, in a process of its own: the URL branch, as the notebook's worker loads it)
  const wasm = readFileSync(__dirname + "/../../wasm/sagebrush-raster.wasm");
  const sha = createHash("sha256").update(wasm).digest("hex");
  const load = (hash: string | null) =>
    execFileSync(process.execPath, ["-e", `
const g = globalThis;
g.__SAGEBRUSH_RASTER_URL__ = "https://example.invalid/sagebrush-raster.wasm";
g.__SAGEBRUSH_FETCH_SYNC__ = () => { g.fetched = true; return new Uint8Array(require("fs").readFileSync(${JSON.stringify(__dirname + "/../../wasm/sagebrush-raster.wasm")})); };
${hash === null ? "" : `g.__SAGEBRUSH_RASTER_SHA256__ = ${JSON.stringify(hash)};`}
try { console.log(require(${JSON.stringify(__dirname + "/../src/runtime/raster.js")}).rasterBytes().length, !!g.fetched); }
catch (e) { console.log(e.message, !!g.fetched); }
`], { encoding: "utf8" }).trim();
  assert.equal(load(null), "the PNG module has no SHA-256 to check, so it is not loaded false");
  assert.equal(load("not a hash"), "the PNG module has no SHA-256 to check, so it is not loaded false");
  assert.equal(load("0".repeat(64)), "the PNG module fetched is not the one this page was built with true");
  assert.equal(load(sha), `${wasm.length} true`);
});

test("the PNG module is compiled only when a PNG is first written or read", () => {
  const out = py(`
import io, _sbraster, matplotlib.pyplot as plt
plt.plot([1, 2])
plt.savefig(io.StringIO(), format="svg")
print(_sbraster.loaded())
plt.savefig(io.BytesIO())
print(_sbraster.loaded())
`);
  assert.equal(out, "False\nTrue\n");
});

test("what PNG output and imread do not do is an error", () => {
  const out = py(`
import io, matplotlib.pyplot as plt
plt.plot([1, 2])
for kw in [dict(format="pdf"), dict(format="jpg"), dict(bbox_inches=[0, 0, 1, 1]), dict(orientation="portrait"), dict(format="svg", metadata={"a": "b"})]:
    try:
        plt.savefig(io.BytesIO(), **kw)
        print("no error", kw)
    except NotImplementedError as e:
        print("NotImplementedError", e)
for f in [${file("x.jpg", Buffer.from("\xff\xd8\xff\xe0 a JPEG", "latin1"))}, "http://example.com/a.png"]:
    try:
        plt.imread(f)
    except (NotImplementedError, ValueError, OSError) as e:
        print(type(e).__name__, str(e)[:60])
try:
    plt.imread(io.BytesIO(b"\\xff\\xd8\\xff\\xe0 a JPEG"), format="jpeg")
except NotImplementedError as e:
    print("NotImplementedError", e)
try:
    plt.imread(io.BytesIO(b"\\xff\\xd8\\xff\\xe0 a JPEG"))
except SyntaxError as e:
    print("SyntaxError", e)
`);
  assert.equal(out, [
    "NotImplementedError savefig: Sagebrush saves PNG and SVG files, not pdf; save it as .png or .svg instead (for example savefig('figure.png'))",
    "NotImplementedError savefig: Sagebrush saves PNG and SVG files, not jpg; save it as .png or .svg instead (for example savefig('figure.png'))",
    "NotImplementedError savefig: bbox_inches=[0, 0, 1, 1] is not implemented in Sagebrush",
    "NotImplementedError savefig: orientation is not implemented in Sagebrush",
    "NotImplementedError savefig: metadata for SVG is not implemented in Sagebrush",
    "NotImplementedError imread: Sagebrush reads PNG files only, and this file is not",
    "ValueError Please open the URL for reading and pass the result to Pillo",
    "NotImplementedError imread: Sagebrush reads PNG files only, and this file is not one (.jpeg)",
    "SyntaxError not a PNG file",
    "",
  ].join("\n"));
});

test("a PNG of text the font lacks is written, with matplotlib's missing-glyph warning for each character, at the caller (#6094)", () => {
  const out = py(`
import io, warnings, matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax.set_title("\\u6f22\\u5b57 \\U0002a700 \\U00031350 \\uf900 \\u6f22")
b = io.BytesIO()
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    fig.savefig(b, format="png")
for x in w:
    print(x.category.__name__, x.message, x.filename == __file__)
print(b.getvalue()[:8] == b"\\x89PNG\\r\\n\\x1a\\n")
# (plt.savefig's warning is the caller's too, not matplotlib's)
plt.figure()
plt.title("\\u6587")
b = io.BytesIO()
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    warnings.filterwarnings("error", message="Glyph ", module=r"^matplotlib(?:\\.|$)")
    plt.savefig(b)
print([(str(x.message), x.filename == __file__) for x in w], len(b.getvalue()) > 0)
`);
  assert.equal(out, [
    "UserWarning Glyph 28450 (\\N{CJK UNIFIED IDEOGRAPH-6F22}) missing from font(s) DejaVu Sans. True",
    "UserWarning Glyph 23383 (\\N{CJK UNIFIED IDEOGRAPH-5B57}) missing from font(s) DejaVu Sans. True",
    "UserWarning Glyph 173824 (\\N{CJK UNIFIED IDEOGRAPH-2A700}) missing from font(s) DejaVu Sans. True",
    "UserWarning Glyph 201552 (\\N{CJK UNIFIED IDEOGRAPH-31350}) missing from font(s) DejaVu Sans. True",
    "UserWarning Glyph 63744 (\\N{CJK COMPATIBILITY IDEOGRAPH-F900}) missing from font(s) DejaVu Sans. True",
    "True",
    "[('Glyph 25991 (\\\\N{CJK UNIFIED IDEOGRAPH-6587}) missing from font(s) DejaVu Sans.', True)] True",
    "",
  ].join("\n"));
});

test("a notebook's figure display is strict: a glyph the font lacks raises in both PNG paths, so the figure is shown as its SVG; the user's savefig still warns (#15439)", () => {
  const out = py(`
import io, warnings, matplotlib.pyplot as plt, _graphics, _png
fig, ax = plt.subplots()
ax.set_title("\\u754c")
for name, draw in [("matplotlib", lambda: fig._sagebrush_png_(2)),
                   ("svg_png", lambda: _graphics.svg_png(fig._svg(), 200, strict=True))]:
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            draw()
            print(name, "drawn")
        except NotImplementedError as e:
            print(name, "NotImplementedError", "U+754C" in str(e), len(w))
print("strict left", _png._STRICT[0])
b = io.BytesIO()
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    fig.savefig(b, format="png")
print("savefig", [x.category.__name__ for x in w], b.getvalue()[:4] == b"\\x89PNG")
`);
  assert.equal(out, [
    "matplotlib NotImplementedError True 0",
    "svg_png NotImplementedError True 0",
    "strict left False",
    "savefig ['UserWarning'] True",
    "",
  ].join("\n"));
});

test("where sys._getframe can't verify the stack (as on Bun), a PNG with missing glyphs is still written, with the warning (#6094)", () => {
  const out = py(`
import io, sys, warnings, matplotlib.pyplot as plt
def no_frames(*a):
    raise AttributeError("sys._getframe is not available on this JavaScript engine (frames can't be verified)")
plt.title("\\u6587")
b = io.BytesIO()
saved = sys._getframe
sys._getframe = no_frames
try:
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        plt.savefig(b, format="png")
finally:
    sys._getframe = saved
print([str(x.message) for x in w], b.getvalue()[:8] == b"\\x89PNG\\r\\n\\x1a\\n")
`);
  assert.equal(out, "['Glyph 25991 (\\\\N{CJK UNIFIED IDEOGRAPH-6587}) missing from font(s) DejaVu Sans.'] True\n");
});

test("savefig(bbox_inches='tight') cuts the figure to what it draws, padded by pad_inches, a legend outside it included", () => {
  const out = py(`
import io, struct
import matplotlib.pyplot as plt
from matplotlib import image, rcParams


def png(fig, **kw):
    b = io.BytesIO()
    fig.savefig(b, format="png", **kw)
    return b.getvalue()


def size(data):
    return struct.unpack(">II", data[16:24])


fig, ax = plt.subplots(figsize=(4, 3))
ax.plot([0, 1, 2], [3, 1, 2])
ax.set_xlabel("x"); ax.set_title("t")
full, tight, bare = size(png(fig)), size(png(fig, bbox_inches="tight")), size(png(fig, bbox_inches="tight", pad_inches=0))
print(full, tight[0] <= full[0] + 20, tight[0] - bare[0], tight[1] - bare[1])
a = image.imread(io.BytesIO(png(fig, bbox_inches="tight", pad_inches=0, transparent=True)))[..., 3] > 0
print(a[0].any(), a[-1].any(), a[:, 0].any(), a[:, -1].any())
p = image.imread(io.BytesIO(png(fig, bbox_inches="tight", transparent=True)))[..., 3] > 0
print(p[:10].any(), p[-10:].any(), p[:, :10].any(), p[:, -10:].any(), p[10:-10, 10:-10].any())
print(size(png(fig, bbox_inches="tight", dpi=200)), size(png(fig, bbox_inches="tight", pad_inches=0.5))[0] - bare[0])
rcParams["savefig.bbox"] = "tight"
print(size(png(fig)) == tight)
rcParams["savefig.bbox"] = None
fig2, ax2 = plt.subplots(figsize=(4, 3))
ax2.plot([0, 1], [0, 1], label="a long legend label")
ax2.legend(bbox_to_anchor=(1.05, 1), loc="upper left")
print(size(png(fig2))[0], size(png(fig2, bbox_inches="tight"))[0] > 400)
s = io.StringIO()
fig.savefig(s, format="svg", bbox_inches="tight", facecolor="yellow")
svg = s.getvalue()
head = svg[:svg.index(">")]
vb = [float(v) for v in head.split('viewBox="')[1].split('"')[0].split()]
xy = head.split('viewBox="')[1].split()[:2]
print(vb[2] < 400, vb[3] < 300, ('<rect x="%s" y="%s"' % (xy[0], xy[1])) in svg, 'fill="#ffff00"' in svg)
`);
  const lines = out.trim().split("\n");
  assert.equal(lines[0], "(400, 300) True 20 20");
  assert.equal(lines[1], "True True True True");
  assert.equal(lines[2], "False False False False True");
  assert.match(lines[3], /^\(\d+, \d+\) 100$/);
  assert.deepEqual(lines.slice(4), ["True", "400 True", "True True True True"]);
});

test("savefig(bbox_inches='tight'): text outside the figure, any glyph, huge figures, the Axes' boxes, bad pads, styles", () => {
  const out = py(`
import io, struct, warnings
import matplotlib.pyplot as plt
from matplotlib import image, rcParams, style


def png(fig, **kw):
    b = io.BytesIO()
    fig.savefig(b, format="png", bbox_inches="tight", **kw)
    return b.getvalue()


def size(data):
    return struct.unpack(">II", data[16:24])


fig, ax = plt.subplots(figsize=(4, 3))
ax.set_title("\u6f22\u5b57")
s = io.StringIO()
fig.savefig(s, format="svg", bbox_inches="tight")
print("\u6f22\u5b57" in s.getvalue())
fig, ax = plt.subplots(figsize=(4, 3))
ax.plot([0, 1], [0, 1])
ax.text(1.8, 0.5, "OUTSIDE", color="red", fontsize=14, transform=ax.transAxes)
a = image.imread(io.BytesIO(png(fig, transparent=True)))
print(a.shape[1] > 400, int(((a[..., 0] > 0.8) & (a[..., 1] < 0.3) & (a[..., 3] > 0.5)).sum()) > 100)
big = plt.figure(figsize=(42, 42))
big.add_axes([0.45, 0.45, 0.1, 0.1]).plot([0, 1], [0, 1])
w, h = size(png(big))
print(300 < w < 600, 300 < h < 600)
fig, ax = plt.subplots(figsize=(4, 3))
ax.axis("off")
ax.plot([0.55, 0.8], [0.66, 0.91], lw=2)
fig2, ax2 = plt.subplots(figsize=(4, 3))
ax2.axis("off")
ax2.plot([0.55, 0.8], [0.66, 0.91], lw=2, alpha=0)
print(size(png(fig, pad_inches=0, transparent=True)) == size(png(fig2, pad_inches=0, transparent=True)))
for p in (-0.5, float("nan")):
    try:
        s = io.StringIO()
        fig.savefig(s, format="svg", bbox_inches="tight", pad_inches=p)
        print(all(float(v) > 0 for v in s.getvalue().split('viewBox="')[1].split('"')[0].split()[2:]))
    except ValueError as e:
        print("ValueError", e)
with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter("always")
    style.use({"savefig.pad_inches": 0.25})
print(len(caught))
rcParams["savefig.bbox"] = "tight"
data, shown = fig._sagebrush_png_(2)
print(size(data), shown)
`);
  assert.equal(out, ["True", "True True", "True True", "True", "True",
    "ValueError figure size must be positive finite not [nan nan]", "0", "(840, 656) (420.0, 328.0)", ""].join("\n"));
});

test("savefig(bbox_inches='tight'): ink anywhere in the search found at any figure size, text far outside, and the notebook's PNG cut too", () => {
  // (the review's three cases, matplotlib 3.11.1's sizes in the comments; Sagebrush's Axes are placed by its own
  // layout, so its sizes are near them, not equal)
  const out = py(`
import io, struct
import matplotlib.pyplot as plt
from matplotlib import image, rcParams


def size(data):
    return struct.unpack(">II", data[16:24])


def red(data, x0=0):
    a = image.imread(io.BytesIO(data))[:, x0:]
    return int(((a[..., 0] > 0.8) & (a[..., 1] < 0.3) & (a[..., 2] < 0.3) & (a[..., 3] > 0.5)).sum())


def png(fig, **kw):
    b = io.BytesIO()
    fig.savefig(b, format="png", bbox_inches="tight", **kw)
    return b.getvalue()


# (an annotation inside a 200-dpi figure whose Axes are off: matplotlib 618 x 440 pixels, 471 of them red)
fig = plt.figure(figsize=(4, 4), dpi=200)
ax = fig.add_axes([0.2, 0.2, 0.5, 0.5])
ax.axis("off")
ax.plot([0, 1], [0, 1])
ax.text(1.25, 0.5, "NOTE", color="red", transform=ax.transAxes)
data = png(fig, transparent=True, dpi=200)
w, h = size(data)
print(600 < w < 640, h, red(data) > 300)
# (text three Axes widths to the right: matplotlib 1034 x 274, 233 red; the SVG's box reaches it too)
fig, ax = plt.subplots(figsize=(4, 3))
ax.plot([0, 1], [0, 1])
ax.text(3, 0.5, "NOTE", color="red", fontsize=14, transform=ax.transAxes)
data = png(fig, transparent=True)
x = float(fig._svg().split('>NOTE<')[0].rsplit('<text x="', 1)[1].split('"')[0])
s = io.StringIO()
fig.savefig(s, format="svg", bbox_inches="tight")
vb = [float(v) for v in s.getvalue().split('viewBox="')[1].split('"')[0].split()]
print(size(data)[0] > x + 40, red(data, int(x)) > 150, vb[0] + vb[2] > x + 40)
# (a legend outside the Axes, in the notebook's PNG with rcParams["savefig.bbox"] "tight": the picture cut as
# matplotlib's inline figure, the legend kept (matplotlib 1037 x 549 at twice the dpi, shown at half that), as a
# file at twice the dpi is)
fig, ax = plt.subplots(figsize=(4, 3))
ax.plot([0, 1], [0, 1], color="red", label="red line")
ax.legend(bbox_to_anchor=(1.15, 1), loc="upper left")
print(size(png(fig, dpi=200))[0] > 1000)
rcParams["savefig.bbox"] = "tight"
data, shown = fig._sagebrush_png_(2)
print(size(data) == (2 * shown[0], 2 * shown[1]), shown[0] > 500, red(data, 820) > 20)
rcParams["savefig.bbox"] = None
data, shown = fig._sagebrush_png_(2)
print(size(data), shown)
# (40 texts far apart, each found at the dpi: the last one in the picture, near its right edge; TESTS on the PR)
fig, ax = plt.subplots(figsize=(4, 3))
for i in range(40):
    ax.text(3 * (i + 1), 0.5, "T", color="red", fontsize=40, transform=ax.transAxes)
a = image.imread(io.BytesIO(png(fig, dpi=10, transparent=True)))
cols = ((a[..., 0] > 0.8) & (a[..., 1] < 0.3) & (a[..., 3] > 0.5)).any(axis=0).nonzero()[0]
print(cols.size > 0 and a.shape[1] - cols[-1] < 10)
# (33 texts too far apart for a PNG: Sagebrush's size error, as for 32, not a picture without them)
fig, ax = plt.subplots(figsize=(4, 3))
for i in range(33):
    ax.text(400 * (i + 1), 0.5, "T%d" % i, transform=ax.transAxes)
try:
    png(fig, dpi=10)
    print("no error")
except ValueError as e:
    print("ValueError", str(e).split(" of ")[0])
# (1000 texts outside, 25 rows of 40 apart: within one pixel budget, in seconds; the farthest one, red, in the
# picture at its bottom right; coordinator check on the PR)
import time
fig, ax = plt.subplots(figsize=(4, 3))
for i in range(1000):
    ax.text(2 + 0.5 * (i % 40), 0.5 * (i // 40) - 6, "N%d" % i, color="red" if i == 999 else "black", transform=ax.transAxes)
t = time.time()
a = image.imread(io.BytesIO(png(fig, dpi=50, transparent=True)))
red = ((a[..., 0] > 0.8) & (a[..., 1] < 0.3) & (a[..., 3] > 0.5))
rows, cols = red.any(axis=1).nonzero()[0], red.any(axis=0).nonzero()[0]
print(time.time() - t < 30, cols.size > 0 and a.shape[1] - cols[-1] < 10 and rows[0] < 20)
`);
  assert.equal(out, ["True 440 True", "True True True", "True", "True True True", "(800, 600) (400.0, 300.0)", "True",
    "ValueError a PNG", "True True", ""].join("\n"));
});
