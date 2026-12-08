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
