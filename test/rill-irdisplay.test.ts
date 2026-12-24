import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startKernel } from "./kernel-harness";

// A value an R notebook cell shows, as IRkernel shows it (lib/_rill/irdisplay.py): a data frame as its table in HTML,
// Markdown, LaTeX and text, a list as its text without print()'s last blank line (and its rich forms), each the
// display_data bundle IRkernel 1.3.2 sent for the same synthetic cell (test/rill-irdisplay.json, recorded as a black
// box: outputs only). print() and invisible() keep printing and showing nothing; other values print as before.
const { notebookSession } = require("../src/notebook-session");
const fixture = JSON.parse(readFileSync(join(__dirname, "..", "..", "test", "rill-irdisplay.json"), "utf8"));

let next = 7000;
const id = () => ++next;

test("R notebook: each recorded cell shows IRkernel's bundle, byte for byte", async () => {
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  assert.ok(fixture.cases.length >= 60, "the recorded cases are there");
  for (const c of fixture.cases) {
    const i = id();
    await s.handle({ id: i, code: c.source, r: true });
    const mine = msgs.filter((m) => m.id === i);
    const shown = mine.filter((m) => m.display).map((m) => JSON.parse(JSON.stringify(m.display)));
    const out = mine.filter((m) => m.stream === "stdout").map((m) => m.text).join("");
    if (c.display === null) {
      assert.deepEqual([shown, out], [[], c.stdout], c.source);
    } else {
      assert.equal(shown.length, 1, `${c.source}: one display`);
      assert.deepEqual(shown[0], c.display, c.source);
      assert.equal(out, "", `${c.source}: nothing printed besides`);
    }
  }
});

test("R notebook: values that aren't data frames or plain lists print as before; a list's text has no last blank line", async () => {
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const run = async (code: string) => {
    const i = id();
    await s.handle({ id: i, code, r: true });
    const mine = msgs.filter((m) => m.id === i);
    return { shown: mine.filter((m) => m.display).map((m) => JSON.parse(JSON.stringify(m.display))), out: mine.filter((m) => m.stream === "stdout").map((m) => m.text).join("") };
  };
  assert.deepEqual(await run("c(1.5, 2, 3)"), { shown: [], out: "[1] 1.5 2.0 3.0\n" });
  assert.deepEqual(await run("x <- data.frame(a = 1:2)"), { shown: [], out: "" });
  const l = await run("list(k = 1, m = c('p', 'q'))");
  assert.equal(l.out, "");
  assert.equal(l.shown[0]["text/plain"], '$k\n[1] 1\n\n$m\n[1] "p" "q"\n');
  // (two values in one cell: each shown, in order)
  const two = await run("data.frame(a = 1)\nlist(b = 2)");
  assert.deepEqual(two.shown.map((d: any) => d["text/plain"]), ["  a\n1 1", "$b\n[1] 2\n"]);
});

test("R Jupyter kernel: a data frame is display_data with its HTML table and IRkernel's text", async () => {
  const k = await startKernel([], {}, undefined, { kernel: (conn) => [join(__dirname, "..", "src", "cli.js"), "--jupyter-kernel", conn, "--mode", "r"] });
  try {
    assert.ok(k.started, k.out.stderr);
    const out = await k.outputs('data.frame(n = c("p", "q"), v = c(1.5, 10))');
    const d = out.filter((o) => o.msg_type === "display_data");
    assert.equal(d.length, 1, JSON.stringify(out.map((o) => o.msg_type)));
    assert.equal(d[0].content.data["text/plain"], "  n v   \n1 p  1.5\n2 q 10.0");
    assert.match(d[0].content.data["text/html"], /^<table class="dataframe">\n<caption>A data\.frame: 2 × 2<\/caption>/);
    assert.equal(out.filter((o) => o.msg_type === "stream").length, 0);
  } finally {
    k.close();
    await k.stop();
  }
});

// (IRkernel 1.3.2's forms for cells the recorded set doesn't hold, as its output shows them: synthetic values)
test("R notebook: text width, escaped labels, cut markers, ordered factors, zero columns, and list items shown as text only where their rich forms would differ", async () => {
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const show = async (code: string) => {
    const i = id();
    await s.handle({ id: i, code, r: true });
    const mine = msgs.filter((m) => m.id === i);
    assert.equal(mine.filter((m) => m.stream === "stdout").map((m) => m.text).join(""), "", `${code}: nothing printed`);
    return mine.find((m) => m.display)?.display;
  };
  // (options(width): the text in column blocks, as print() lays a wide frame out)
  assert.equal((await show("invisible(options(width = 20)); data.frame(abcdefghij = 1, klmnopqrst = 2)"))["text/plain"], "  abcdefghij\n1 1         \n  klmnopqrst\n1 2         ");
  await show("invisible(options(width = 80))");
  // (labels in the text escaped as print() escapes them)
  assert.equal((await show("data.frame(x = 1, row.names = 'r\\tx')"))["text/plain"], "     x\nr\\tx 1");
  assert.equal((await show("data.frame('a\\tb' = 1, check.names = FALSE)"))["text/plain"], "  a\\tb\n1 1   ");
  // (a frame cut both ways: ⋱ where the cut row meets the cut column, in every form)
  const both = await show("do.call(data.frame, lapply(1:21, function(i) 1:61))");
  for (const m of ["text/plain", "text/html", "text/markdown", "text/latex"]) assert.equal(both[m].split("\u22f1").length - 1, 1, m);
  assert.match((await show("data.frame(a = factor(c('low', 'hi'), ordered = TRUE))"))["text/html"], /&lt;ord&gt;/);
  assert.deepEqual(JSON.parse(JSON.stringify(await show("data.frame(x = 1:2)[, FALSE, drop = FALSE]"))), { "text/plain": " \n1\n2" });
  // (LaTeX groups brackets; a row name too)
  assert.match((await show("data.frame(x = 1, row.names = 'r[a]')"))["text/latex"], /\tr\{\[\}a\{\]\} & 1/);
  // (a no-break space is a cell's text, not an empty cell)
  assert.match((await show("data.frame(x = '\\u00a0')"))["text/markdown"], /\| \u00a0 \|/);
  // (lists: a number IRkernel shows to 15 digits, or a vector over 400, is text only; strings escaped, NA as NA,
  // runs of spaces kept; a name that isn't syntactic in backticks)
  for (const code of ["list(a = pi)", "list(a = c(1, 1.5))", "list(a = 1:401)"]) assert.deepEqual(Object.keys(await show(code)), ["text/plain"], code);
  assert.equal((await show("list(a = 'a\\tb')"))["text/html"], "<strong>$a</strong> = 'a\\tb'");
  assert.match((await show("list(a = c(NA_character_, 'a'))"))["text/html"], /<li>NA<\/li><li>'a'<\/li>/);
  assert.equal((await show("list(a = 'a &  b')"))["text/html"], "<strong>$a</strong> = <span style=white-space:pre-wrap>'a &amp;  b'</span>");
  const tags = await show("list('b[c]' = 1, d = 2)");
  assert.match(tags["text/html"], /<dt>\$`b\[c\]`<\/dt>/);
  assert.match(tags["text/latex"], /\\item\[\\\$`b\{\[\}c\{\]\}`\] 1/);
});

test("R notebook: a bundle is built within a reservation for all it holds; refused, the value prints as before", () => {
  const { spawnSync } = require("node:child_process");
  const src = `
import json, _rill, _graphics
from _rill import mem
shown = []
_graphics.host_display = lambda o: shown.append(o._repr_mimebundle_())
_rill.host_shows_figures()
out = []
s = _rill.session(); s.write_out = out.append; s.writers = s.write_out, s.write_err
_rill.run_cell("d <- data.frame(x = c(paste(rep('x', 5500), collapse = ''), rep('y', 59))); v <- paste(rep('x', 2048), collapse = ''); l <- lapply(1:120, function(i) v)")
res = {}
mem.SMALL_BYTES = 0
for name, cell, allow in [("frame-ample", "d", 1 << 40), ("list-ample", "l", 1 << 40), ("frame-150k", "d", 150000), ("list-300k", "l", 300000)]:
    mem._allowance = lambda a=allow: (a - mem.open_bytes(), None)
    shown.clear(); out.clear()
    st = _rill.run_cell(cell)
    err = _rill.cell_error()
    res[name] = {"status": st, "shown": len(shown), "printed": len("".join(out)), "err": (err[0] if err else None), "open": mem.open_bytes()}
print(json.dumps(res))
`;
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(got["frame-ample"], { status: 0, shown: 1, printed: 0, err: null, open: 0 });
  assert.deepEqual(got["list-ample"], { status: 0, shown: 1, printed: 0, err: null, open: 0 });
  // (the long frame: refused, as print() refuses it, R's error; the list: printed a leaf at a time, as before)
  assert.equal(got["frame-150k"].status, 1);
  assert.match(got["frame-150k"].err, /^cannot allocate vector of size/);
  assert.deepEqual([got["frame-150k"].shown, got["frame-150k"].open], [0, 0]);
  assert.deepEqual(got["list-300k"], { status: 0, shown: 0, printed: 247572, err: null, open: 0 });
});

test("R notebook: an empty frame's bundle is reserved too (its column names, or its row names)", () => {
  const { spawnSync } = require("node:child_process");
  const src = `
import json, _rill, _graphics
from _rill import mem
shown = []
_graphics.host_display = lambda o: shown.append(o._repr_mimebundle_())
_rill.host_shows_figures()
out = []
s = _rill.session(); s.write_out = out.append; s.writers = s.write_out, s.write_err
names = ["c%d" % i + "x" * 5500 for i in range(8)]
assert _rill.run_cell("e <- data.frame(" + ",".join(json.dumps(n) + "=integer(0)" for n in names) + ", check.names = FALSE)") == 0
rows = ["r%d" % i + "x" * 5500 for i in range(60)]
assert _rill.run_cell("z <- data.frame(x = 1:60, row.names = c(" + ",".join(json.dumps(n) for n in rows) + "))[, FALSE, drop = FALSE]") == 0
mem.SMALL_BYTES = 0
res = {}
for cell in ["e", "z"]:
    for allow in [1 << 40, 150000]:
        mem._allowance = lambda a=allow: (a - mem.open_bytes(), None)
        shown.clear(); out.clear()
        st = _rill.run_cell(cell)
        err = _rill.cell_error()
        res["%s-%d" % (cell, allow)] = [st, len(shown), (err[0] if err else "")[:22], mem.open_bytes()]
print(json.dumps(res))
`;
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(got[`e-${2 ** 40}`], [0, 1, "", 0]);
  assert.deepEqual(got[`z-${2 ** 40}`], [0, 1, "", 0]);
  // (refused under a small allowance, as print() refuses them: R's error, nothing shown, nothing left reserved)
  assert.deepEqual(got["e-150000"], [1, 0, "cannot allocate vector", 0]);
  assert.deepEqual(got["z-150000"], [1, 0, "cannot allocate vector", 0]);
});

test("R notebook: a frame's bundle reserves its text form's laid-out lines too (row names repeated in each block)", () => {
  const { spawnSync } = require("node:child_process");
  const src = `
import json, _rill, _graphics
from _rill import mem
shown = []
_graphics.host_display = lambda o: shown.append(o._repr_mimebundle_())
_rill.host_shows_figures()
out = []
s = _rill.session(); s.write_out = out.append; s.writers = s.write_out, s.write_err
rn = ["\\\\" * 3000] + [str(i) for i in range(2, 61)]
src = "w <- data.frame(" + ", ".join("c%d = 1:60" % i for i in range(1, 21)) + ", row.names = c(" + ", ".join(json.dumps(x) for x in rn) + "))"
assert _rill.run_cell(src) == 0
assert _rill.run_cell("e <- data.frame(" + json.dumps("y" * 30000) + " = integer(0), check.names = FALSE)") == 0
assert _rill.run_cell("invisible(options(width = 20))") == 0
mem.SMALL_BYTES = 0
res = {}
for cell, allow in [("w", 6000000), ("e", 75000), ("w", 1 << 40)]:
    mem._allowance = lambda a=allow: (a - mem.open_bytes(), None)
    shown.clear(); out.clear()
    st = _rill.run_cell(cell)
    err = _rill.cell_error()
    res["%s-%d" % (cell, allow)] = [st, len(shown), (err[0] if err else "")[:22], mem.open_bytes()]
print(json.dumps(res))
`;
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  // (a 60 x 20 frame at width 20, its first row name 3,000 backslashes: refused under 6 MB, as print() refuses it)
  assert.deepEqual(got["w-6000000"], [1, 0, "cannot allocate vector", 0]);
  assert.deepEqual(got["e-75000"], [1, 0, "cannot allocate vector", 0]);
  assert.deepEqual(got[`w-${2 ** 40}`], [0, 1, "", 0]);
});

test("an R program on the command line prints its values as print() does, though it shows figures (never the notebook's form)", () => {
  const { spawnSync } = require("node:child_process");
  const cli = join(__dirname, "..", "src", "cli.js");
  const r = spawnSync(process.execPath, [cli, "--rill", "-c", "d <- data.frame(a = 1:2)\nd$`a b` <- 1\nd\nlist(k = 1)"], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "  a a b\n1 1   1\n2 2   1\n$k\n[1] 1\n\n");
});
