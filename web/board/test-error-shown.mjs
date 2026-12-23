// ci: web-browser/board-b order=71
// A board shows a code item's output element alone, so an error found without running the item (a cycle an edit made, code
// the parser refuses) is drawn there, in place of a saved preview: in the item, whole; in print; in outputs(). It is never
// in the line a notebook puts over a saved output (web/notebook/notebook.js, opts.errorInOutput).
// Serve web/dist first (python3 web/serve.py 8765), then
//   node web/board/test-error-shown.mjs
import { browser } from "./test-board-journal-lib.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const J = JSON.stringify, B = "window.sagebrush.board";
const fails = [];
const said = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };
const preview = (text) => ({ at: "2026-01-01T00:00:00.000Z", ms: 60000, total: 60000, outputs: [{ output_type: "stream", name: "stdout", text }] });
const br = await browser();
try {
  const t = await br.tab();
  const open = async (nodes) => {
    await t.go(`${base}board/?doc=${encodeURIComponent("examples/live.board.json")}`);
    await t.until(`${B}?.snapshot().items.length > 0`, 60000);
    await t.ev(`(${B}.editing(true), 1)`);
    await t.ev(`${B}.load(${J({ title: "Errors", seed: "a".repeat(64), nodes })}).then(() => 1)`);
  };
  const out = (id) => t.ev(`${B}.outputs().then((os) => os.find((o) => o.id === ${J(id)}))`);
  // (what the item shows, whole: the output's own text, all of it inside the item)
  const shown = (id) => t.ev(`(() => { const it = document.querySelector("[data-code=${id}]"), o = it?.querySelector(".board-code-out"); if (!o) return null;
    const a = it.getBoundingClientRect(), b = o.getBoundingClientRect(); return { text: o.innerText, whole: b.height > 0 && b.bottom <= a.bottom + 1 && o.scrollHeight <= o.clientHeight + 1 }; })()`);
  // (an item laid out again after its output: waited for)
  const drawn = async (id, re) => {
    let s = null;
    for (const end = Date.now() + 15000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if ((s = await shown(id)) && re.test(s.text) && s.whole) break;
    return s;
  };
  const printed = async () => {
    await t.ev(`${B}.print({ dialog: false }).then(() => 1)`);
    const text = await t.ev(`[...document.querySelectorAll("#board-print .pr-sheet")].map((e) => e.textContent).join("\\n")`);
    await t.ev(`(document.querySelector("#board-print")?.remove(), 1)`);
    return text;
  };
  const everywhere = async (when, id, re, old) => {
    const s = await drawn(id, re), o = await out(id), p = await printed();
    said(re.test(s?.text) && s.whole && !old.test(s.text), `${when}: the item shows the error, whole: ${J(s)}`);
    said(o.state === "error" && re.test(o.output) && !old.test(o.output), `${when}: outputs() has it: ${J(o)}`);
    said(re.test(p) && !old.test(p), `${when}: printed: ${J(p.slice(0, 300))}`);
  };

  // 1. a cycle made by an edit of the other item; then an edit of a title alone, then the board opened again
  const a = { id: "one", title: "First", code: "p = q + 1\nprint(p)", preview: preview("OLD-8\n") }, b = { id: "two", title: "Second", code: "q = 7\nprint(q)" };
  await open([a, b]);
  await t.until(`${B}.outputs().then((os) => /7/.test(os.find((o) => o.id === "two").output))`, 60000);
  said(/OLD-8/.test((await out("one")).output), `opened: the preview is shown: ${J(await out("one"))}`);
  const edit = (f) => t.ev(`${B}.edit((d) => { const n = (id) => (d.pages ? d.pages.flatMap((p) => p.nodes) : d.nodes).find((x) => x.id === id); ${f} }).then(() => 1)`);
  const cycle = /in a cycle/;
  await edit(`n("two").code = "q = p * 2\\nprint(q)";`);
  await everywhere("a cycle", "one", cycle, /OLD-8/);
  await edit(`n("one").title = "First, renamed";`);
  await everywhere("...then a title changed", "one", cycle, /OLD-8/);
  const kept = JSON.parse(await t.ev(`${B}.json()`));
  const p1 = (kept.nodes ?? kept.pages[0].nodes).find((n) => n.id === "one").preview?.outputs ?? null;
  said(/OLD-8/.test(J(p1)), `...the saved board keeps the preview: ${J(p1)}`);
  await open([a, { ...b, code: "q = p * 2\nprint(q)" }]);
  await everywhere("...opened again", "one", cycle, /OLD-8/);
  // (ids of its own in each: an item the page has already run is not held at its preview)
  // 2. opened with code that has an error, no edit
  for (const [id, name, code, re] of [["star", "import *", "from math import *\nprint(pi)", /import \*/], ["syntax", "a syntax error", "x = (1 +\nprint(x)", /SyntaxError/]]) {
    await open([{ id, title: "First", code, preview: preview("OLD-8\n") }]);
    await everywhere(`opened with ${name}`, id, re, /OLD-8/);
  }
} finally {
  await br.close();
}
console.log(fails.length ? `${fails.length} FAILED` : "ok: a board shows an item's error in place of its preview");
process.exit(fails.length ? 1 : 0);
