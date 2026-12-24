// ci: checks.3 order=113 runner=bun
// A value a Run didn't reach keeps its value from an earlier run (the coordinator's ruling, Nov 12; board's words): an item
// after a failed one, or one the Run never got to (stopped, or the session ended), whose code is the very code of that
// earlier value, shows it marked out of date, its title saying why; one with no such value shows its chip as before.
// The same in the preview (and so Present) and in the results file, so a reload shows the same.
//   bun web/latex/test-latex-kept-values.mjs
import { Engine } from "./engine/pipeline.mjs";
import { itemKey, KEPT, STALE_TITLE, BLOCKED, interactsAt, staleTitle, inlineHtml, blockHtml } from "./engine/sagetex.mjs";
import { setKatex, installTables, installLengths } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));
import { keepLast, statesOf, tally, resultsText } from "./run-core.mjs";
import { interactsHtml } from "./interact.ts";
import { installRefNames, installSageShow } from "./engine/render.mjs";
import * as refNamesCode from "./engine/refnames.mjs";
import * as sageShowCode from "./engine/sageshow.mjs";
installRefNames(refNamesCode); installSageShow(sageShowCode);
setKatex((src) => "<span class=\"katex\">" + src.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]) + "</span>");

const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 900)); };
const DOC = "\\documentclass{article}\n\\usepackage{sagetex}\n\\begin{document}\nA: \\sage{1+1}\n\nB: \\sage{3+3}\n\nC: \\sage{2+2}\n\nD: $x = \\sage{5}$\n\\end{document}\n";
const items = new Engine().update(DOC).sageItems.map((it) => ({ key: itemKey(it), mode: it.mode, code: it.code }));
const keys = items.map((x) => x.key);
const before = [{ key: keys[0], s: "ok", latex: "2" }, { key: keys[1], s: "ok", latex: "6" }, { key: keys[2], s: "ok", latex: "4" }, { key: keys[3], s: "ok", latex: "5" }];
const ok = (latex) => ({ s: "ok", latex });

// an item after a failed one
{
  const st = keepLast(statesOf(items, [ok("2"), { s: "error", msg: "NameError: x" }], null), items, before, null);
  check("after a failed item: the failed one shows its error", st[1].s === "error" && /NameError/.test(st[1].msg), st[1]);
  check("after a failed item: the next keeps its earlier value, stale, saying why", st[2].s === "stale" && st[2].latex === "4" && st[2].why === "failed", st[2]);
  check("after a failed item: the status counts it as not run", JSON.stringify(tally(st)) === JSON.stringify({ ran: 2, failed: 1 }), tally(st));
  const file = JSON.parse(resultsText(st));
  check("the results file keeps it so (stale, why, its value), without the tally's mark", file.items[2].s === "stale" && file.items[2].why === "failed" && file.items[2].latex === "4" && !("ran" in file.items[2]), file.items[2]);
}
// the Run stopped, and the session ended
{
  const st = keepLast(statesOf(items, [ok("2")], "the run was stopped"), items, before, "the run was stopped");
  check("stopped: an item not reached keeps its value, saying the run was stopped", st[1].s === "stale" && st[1].latex === "6" && st[1].why === "stopped" && st[3].why === "stopped", [st[1], st[3]]);
  const e = keepLast(statesOf(items, [ok("2")], null), items, before, null);
  check("the session ended: kept, saying so", e[1].s === "stale" && e[1].why === "ended", e[1]);
}
// no earlier value for this code: the chip, as before
{
  const st = keepLast(statesOf(items, [ok("2"), { s: "error", msg: "boom" }], null), items, [before[0], before[1], { key: "an older code's key", s: "ok", latex: "99" }], null);
  check("a changed item with no earlier value of its code shows its chip", st[2].s === "blocked" && st[2].msg === BLOCKED && st[2].latex === undefined, st[2]);
  check("no earlier results at all: the chips, as before", keepLast(statesOf(items, [ok("2")], "the run was stopped"), items, [], "the run was stopped").slice(1).every((x) => x.s === "error"));
}
// a refused item is never kept; a value kept once can be kept again (from an earlier run, not the last)
{
  const refused = items.map((x, i) => (i === 1 ? { ...x, err: "unbalanced" } : x));
  const st = keepLast(statesOf(refused, [ok("2")], null), refused, before, null);
  check("a refused item keeps nothing (its own error)", st[1].s === "error" && st[1].latex === undefined, st[1]);
  const kept = keepLast(statesOf(items, [ok("2"), { s: "error", msg: "boom" }], null), items, before, null);
  const again = keepLast(statesOf(items, [ok("2"), { s: "error", msg: "boom" }], null), items, kept, null);
  check("a value kept once is kept again", again[2].s === "stale" && again[2].latex === "4" && again[2].why === "failed", again[2]);
}

// shown: the preview reads the file's kept values back, each with its own title; an unknown why is never shown
{
  const st = keepLast(statesOf(items, [ok("2"), { s: "error", msg: "boom" }], null), items, before, null);
  const saved = JSON.parse(resultsText(st)).items;
  const html = new Engine({ sage: { saved } }).update(DOC, { cold: true }).chunks.join("\n");
  const titles = [...html.matchAll(/class="sagestale" title="([^"]*)"/g)].map((m) => m[1]);
  check("the preview: kept values shown out of date, the title saying why (inline and in math)", titles.length === 2 && titles.every((t) => t === KEPT.failed) && html.includes(">4</span>") && html.includes("x = {5}"), { titles, html: html.slice(0, 700) });
  const forged = saved.map((x) => (x.s === "stale" ? { ...x, why: "toString" } : x));
  const h2 = new Engine({ sage: { saved: forged } }).update(DOC, { cold: true }).chunks.join("\n");
  check("an unknown why in the file: the generic title, never its text",  h2.includes('title="' + STALE_TITLE + '"'), h2.slice(0, 600));
  // (a why that isn't a string: an object hasOwn can't make a string of, and an array it would make one of)
  for (const [what, why] of [["an object", { toString: null }], ["an array", ["stopped"]]]) {
    const bad = saved.map((x) => (x.s === "stale" ? { ...x, why } : x));
    let h = "";
    try { h = new Engine({ sage: { saved: bad } }).update(DOC, { cold: true }).chunks.join("\n"); } catch (e) { h = "threw " + e; }
    check(`a why in the file that is ${what}: the preview draws, with the generic title`, h.includes('title="' + STALE_TITLE + '"') && !h.includes(KEPT.stopped), h.slice(0, 300));
    let t = "";
    try { t = staleTitle({ s: "stale", why }); } catch (e) { t = "threw " + e; }
    check(`a why that is ${what}: the generic title`, t === STALE_TITLE, t);
  }
}
// an interact kept: its placeholder carries the title, drawn with it
{
  const at = interactsAt([{ id: 1, controls: [], out: "", shows: [] }], (s) => String(s).replace(/"/g, "&quot;"), KEPT.stopped);
  check("an interact kept: its placeholder carries why", at.includes('data-stale="' + KEPT.stopped + '"'), at);
  const drawn = interactsHtml([{ id: 1, controls: [], out: "", shows: [] }], KEPT.stopped);
  check("an interact kept: drawn with why as its title", drawn.includes('sagestale" title="' + KEPT.stopped + '"'), drawn);
  check("an interact whose code changed: the generic title", interactsHtml([{ id: 1, controls: [], out: "", shows: [] }], true).includes('title="' + STALE_TITLE + '"'));
}
// the same code twice (two \\sage{x} with code between them that changes x): each occurrence keeps its own earlier value
{
  const two = [{ key: "K1", mode: "sage", code: "x" }, { key: "K2", mode: "sagesilent", code: "x = 2" }, { key: "K1", mode: "sage", code: "x" }];
  const was = [{ key: "K1", s: "ok", latex: "first" }, { key: "K2", s: "ok" }, { key: "K1", s: "ok", latex: "second" }];
  const none = keepLast(statesOf(two, [], null), two, was, null);
  check("the same code twice, neither reached: each keeps its own earlier value", none[0].latex === "first" && none[2].latex === "second" && none[2].s === "stale", none);
  const one = keepLast(statesOf(two, [ok("1"), ok("")], "the run was stopped"), two, was, "the run was stopped");
  check("the same code twice, the first reached: the second keeps the second's value", one[0].latex === "1" && one[2].latex === "second" && one[2].why === "stopped", one);
  const kept = keepLast(statesOf(two, [], null), two, [{ key: "K1", s: "stale", why: "failed", latex: "first" }, was[1], was[2]], null);
  check("the same code twice, the first kept already: each keeps its own", kept[0].latex === "first" && kept[0].why === "ended" && kept[2].latex === "second", kept);
  const err = keepLast(statesOf(two, [], null), two, [{ key: "K1", s: "error", msg: "boom" }, was[1], was[2]], null);
  check("the same code twice, the first an error before: it keeps nothing, the second its own", err[0].s === "error" && err[2].latex === "second", err);
}
// a Run that reached every item: its states as they are, the earlier results not read; else a copy, the states untouched
{
  const all = statesOf(items, [ok("2"), ok("6"), ok("4"), ok("5")], null), copy = JSON.stringify(all);
  const unread = { [Symbol.iterator]() { throw new Error("prev was read"); } };
  let same = false;
  try { same = keepLast(all, items, unread, null) === all; } catch {}
  check("every item reached: the same states back, the earlier results not read", same && JSON.stringify(all) === copy);
  const part = statesOf(items, [ok("2")], null), was = JSON.stringify(part), got = keepLast(part, items, before, null);
  check("an item not reached: a new array, the Run's own states untouched", got !== part && JSON.stringify(part) === was && got[1].s === "stale", got);
}
// what a kept value keeps: its TeX, its picture and its interacts; and only an earlier value, never an earlier error
{
  const svg = "data:image/svg+xml;base64,PHN2Zy8+", ia = [{ id: 1, controls: [], out: "", shows: [] }];
  const was = [before[0], before[1], { key: keys[2], s: "ok", latex: "4", src: svg, interacts: ia }, before[3]];
  const st = keepLast(statesOf(items, [ok("2"), { s: "error", msg: "boom" }], null), items, was, null);
  check("a kept value keeps its TeX, its picture and its interacts", st[2].latex === "4" && st[2].src === svg && JSON.stringify(st[2].interacts) === JSON.stringify(ia), st[2]);
  const erred = keepLast(statesOf(items, [ok("2"), { s: "error", msg: "boom" }], null), items, [before[0], before[1], { key: keys[2], s: "error", msg: "old" }, before[3]], null);
  check("an earlier error for the same code is not kept: the item stays blocked", erred[2].s === "blocked" && erred[2].msg === BLOCKED && erred[3].s === "stale", erred.slice(2));
}
// read back from the file: an item after a kept one keeps its own state; a value kept is found when an item is put above
{
  const st = keepLast(statesOf(items, [ok("2"), { s: "error", msg: "boom" }], null), items, before.slice(0, 3), null);
  const saved = JSON.parse(resultsText(st)).items;
  const html = new Engine({ sage: { saved } }).update(DOC, { cold: true }).chunks.join("\n");
  check("read back: the item after a kept one still shows that an item before it failed", st[3].s === "blocked" && html.includes(BLOCKED) && html.includes('title="' + KEPT.failed + '"'), html.slice(0, 900));
  const above = DOC.replace("A: ", "Z: \\sage{7*7}\n\nA: ");
  const h2 = new Engine({ sage: { saved } }).update(above, { cold: true }).chunks.join("\n");
  check("read back with an item put above: the kept value is found, still saying why", h2.includes('title="' + KEPT.failed + '"') && h2.includes(">4</span>"), h2.slice(0, 900));
}
// each kind of kept value says why: Magma's inline and block, and a plot
{
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const st = { s: "stale", why: "stopped", latex: "42", src: "data:image/svg+xml;base64,PHN2Zy8+" };
  const t = 'title="' + KEPT.stopped + '"';
  check("a kept Magma value says why", inlineHtml(st, { mode: "magma" }, esc, (x) => x, 0).includes(t));
  check("a kept Magma block says why", blockHtml(st, { mode: "magmablock" }, esc, 0).includes(t));
  check("a kept plot says why", inlineHtml(st, { mode: "plot" }, esc, (x) => x, 0).includes(t));
}

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}` : `ok: values kept from an earlier run, ${results.length} checks`);
process.exit(failed.length ? 1 : 0);
