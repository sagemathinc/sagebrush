// ci: web-runner order=409 runner=bun chrome
// The notebook's "running" event (web/notebook/notebook.js), in headless Chromium through the real notebook component
// and the real WorkerKernel (a stand-in worker that answers each run after a short delay): true as each cell is queued
// or starts, false as it settles, once per cell, balanced; the CoCalc entry's store counts runs under way from it
// (web/cocalc/entry-writes.js), so a change from elsewhere waits on a run's outputs instead of reloading over them.
//   CHROME=google-chrome bun web/notebook/test-running-event.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-running-site-")), profile = mkdtempSync(join(tmpdir(), "sb-running-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
try {
  writeFileSync(join(site, "entry.js"), [
    `export * as W from ${J(join(web, "workspace/index.ts"))};`,
    `export { imageFolder, saveImage } from ${J(join(web, "workspace/image-store.ts"))};`,
    `export * as N from ${J(join(web, "notebook/journal.js"))};`,
    `export * as H from ${J(join(web, "notebook/history.js"))};`,
    `export * as IP from ${J(join(web, "notebook/ipynb.js"))};`,
    `export { createNotebook } from ${J(join(web, "notebook/notebook.js"))};`,
    `export { WorkerKernel } from ${J(join(web, "notebook/worker-kernel.js"))};`,
    // (the reactive notebook's analyzer, src/dataflow.ts, in the page: web/analyze-worker.ts's answer)
    `export { analyzeCell } from ${J(join(web, "../src/dataflow.ts"))};`,
    `export { analysisToWire } from ${J(join(web, "../src/analysis-wire.ts"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(b.logs.map(String).join("\n").slice(0, 1500));
  copyFileSync(join(here, "test-running-event.page.js"), join(site, "page.js"));
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"], detached: true });
  // (the shared helper: it waits as long as loaded CI machines need, and says why when Chrome didn't start)
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) })).json();
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await Promise.race([new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }), sleep(5000).then(() => { throw new Error("DevTools socket timeout"); })]);
  let n = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "exception"); };
  // (every CDP call with its own deadline)
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params }));
  });
  const ev = async (expression, ms = 15000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  const recovered = await ev(`window.recoverFile(${Number(process.env.SEED ?? 52)})`);
  for (const v of recovered) {
    const cycle = v.change === "opening" || v.change === "both";
    check(v.output.trim() === "2" && J(v.sent) === J(["y = x + 1; print(y)"]) && (cycle ? /cycle/.test(v.cycle) : v.changed && v.stale && v.reader.trim() === "old")
      && (v.change !== "seed" || v.later === "print(99)"), `file change during recovery (${v.change}): the earlier output stays, no reader runs`, v);
  }
  const r = await ev("window.run()", 60000);
  check(J(r?.one) === J([true, false]), "one cell run: running true as it starts, false as it settles", r?.one);
  check(r?.peakAll === 3 && r?.endAll === 0 && r?.allEvents.filter((x) => x).length === 3 && r?.allEvents.filter((x) => !x).length === 3, "three cells run at once: each counted once (queued counts), all three under way at once, back to none", r);
  check(r?.midAll > 0, "…and still under way while the runs are out", r?.midAll);
  check(r?.twice?.midTwice === 1 && r?.twice?.end === 0, "a cell run again while its run is out: counted once, and none once it's done", r?.twice);
  // (what is saved while a cell runs: what is typed, and for a cell under way the result it had; its new one at its end)
  const m = r?.meanwhile ?? {}, text = (c) => c?.outputs?.map((o) => o.text).join("") ?? null, printed = (n) => "line\n".repeat(n);
  const isOld = (c) => text(c) === "kept\n" && c.n === "3";
  check(m.runAll?.mid?.length === 1 && text(m.runAll.mid[0].cells[0]) === printed(1) && m.runAll.mid[0].cells[0].n === "1" && isOld(m.runAll.mid[0].cells[1]) && isOld(m.runAll.mid[0].cells[2]), "Run all, saved as the first cell has ended: its new result, and the results the others had, running or waiting", m.runAll);
  check(J(m.runAll?.last?.cells.map((c) => [text(c), c.n])) === J([[printed(1), "1"], [printed(32), "2"], [printed(2), "3"]]), "...and at the end the new ones", m.runAll?.last);
  check(text(m.leave?.cells[0]) === printed(1) && /^(line\n){3,}$/.test(text(m.leave?.cells[1])) && isOld(m.leave?.cells[2]), "the page left during a run: what that cell has printed so far is saved, and a waiting cell's result kept", m.leave);
  check(m.seed?.mid === 0 && m.seed.saves === 1 && m.seed.seed && text(m.seed.cell) === "", "a reactive notebook's first run, which makes its seed: one save, at its end", m.seed);
  for (const how of ["kernel", "done", "skipped", "none"]) {
    const v = Array.isArray(m.stopForgetting) ? m.stopForgetting.find((x) => x.how === how) : m.stopForgetting, all = ["forget w", "v = 2", "print 100"], stop = how !== "none";
    check(J(v?.stopped) === J(stop ? all.slice(0, 1) : all) && J(v.waits) === J([stop, stop]) && J(v.next) === J(all) && v.left === 0,
      stop ? `Stop while an edited cell's names are forgotten (${how}): no cell starts, all wait; the next Run all forgets them, then runs the cells`
        : "an edited cell's names not forgotten, without a Stop: the cells are asked for all the same, and the next Run all forgets the names first", v);
  }
  check(m.widget?.bar && m.widget.running && J(m.widget.mid) === J(["typed"]) && m.widget.saves === 2, "a progress bar moved by another cell's run: what is typed is saved meanwhile, once", m.widget);
  check(m.merge?.mid?.length >= 1 && m.merge.mid.every((d) => isOld(d.cells[0]) && d.cells[0].metadata?.sagebrush?.failed === true) && text(m.merge.last.cells[0]) === printed(20) && J(m.merge.last.cells[0].metadata) === J({ tags: ["x", "theirs"] }) && J(m.merge.last.cells.slice(1).map((c) => c.code)) === J(["typed", "theirs"]), "a save merged with an edit from elsewhere during a run: both edits, and the run's own result", m.merge);
  check(J(m.marks?.map?.((v) => [v.out, v.tags, v.mark ?? null])) === J([[printed(1), ["theirs"], true], [printed(1), ["theirs"], null], ["there\n", ["theirs"], true], ["there\n", ["theirs"], null]]), "an edit from elsewhere merged during a run: the result saved has its own marks, with the merged tags", m.marks);
  for (const when of ["timed", "left"]) check(J(m.imported?.[when]) === J(["imported", ["a", 1], null]), `a file's own metadata.sagebrush, saved during a run (${when}): as it was`, m.imported);
  check(text(m.adopt?.saved) === "half\nwhole\n" && !m.adopt.saved.metadata && m.adopt.out === "half\nwhole\n" && m.adopt.n === "[3]", "a finished version put in place of half an output: only that", m.adopt);
  check(/line/.test(m.callback?.shows) && m.callback.mid.cells[1].code === "typed" && J(m.callback.mid.cells[0].outputs) === J(m.callback.was.outputs) && /line\nline/.test(text(m.callback.last.cells[0])), "an interact's callback that prints: saved meanwhile without its half, and whole at its end", m.callback);
  for (const kind of ["many", "manyReactive"]) {
    const v = m[kind], cut = v?.mid?.at(-1), news = (d) => d.cells.slice(0, 30).filter((c) => text(c) === printed(2)).length;
    check(v?.running > 5 && cut?.cells[30].code === "typed" && news(cut) >= 3 && v.mid.length <= 4, `${kind}: short cells run one after another, a text typed after the first: 2.6 s later saved, with the results there were, in a few saves`, { running: v?.running, saves: v?.mid?.map((d) => [d.cells[30].code, news(d)]), error: v?.error });
    check(v?.last?.cells.slice(0, 30).every((c) => text(c) === printed(2)), `...and all of them at the end (${kind})`, v?.last?.cells.map((c) => c.n));
  }
  for (const kind of ["clear", "clearAll"]) check(m[kind]?.running && m[kind].mid.length === 1 && isOld(m[kind].mid[0].cells[0]) && !text(m[kind].mid[0].cells[1]) && !m[kind].mid[0].cells[1].n, `a cell's output cleared while another runs (${kind}): saved after the usual delay`, m[kind]);
  for (const what of ["wait", "print"]) {
    const v = m[what];
    check(v?.before === 0 && /^running… \d/.test(v.clock) && v.mid.length === 1 && v.mid[0].cells[1].code === "typed" && isOld(v.mid[0].cells[0]), `typed while another cell runs (${what}): saved once, with the result that cell had; the run itself saves nothing, however much it prints`, v);
    check(v?.saves === 2 && text(v.last.cells[0]) === (what === "wait" ? "" : printed(26)) && v.last.cells[0].n === "1", "...and once at its end, its new result", v);
    check(v?.opened.length === 2 && v.opened.every((o) => !o.marks && o.out === "kept\n" && o.sent === 0), "...opened from the save made meanwhile: whole, not running, and nothing run by itself", v?.opened);
  }
  check(m.back?.opened === printed(m.back?.opened.length / 5) && m.back.opened.length > 0 && m.back.out === printed(20) && text(m.back.last.cells[0]) === printed(20) && m.back.last.cells[1].code === "typed", "left just after such a save and opened again: the run's result comes there, and is saved", m.back);
  check(r?.interact?.button === true && r.interact.afterClick === 1 && r.interact.midOwn === 1 && r.interact.end === 0, "an interact's rerun on a cell, then the cell's own run before it settles: counted once, none after", r?.interact);
  check(r?.settleOther?.during === 2 && r.settleOther.end === 0, "a cell settled with no run under way, while another cell runs: the other run still counts (no early false)", r?.settleOther);
  check(r?.reactive?.before === 1 && r.reactive.after === 1 && r.reactive.end === 0, "reactive: a cell settled by its syntax error while another runs: the other run still counts", r?.reactive);
  check(r?.reactive?.queued === 2 && r.reactive.queuedEnd === 0, "reactive Run all: a cell the scheduler queued counts while the first runs; none after", r?.reactive);
  check(r?.reactive?.deleted?.beforeDelete === 2 && r.reactive.deleted.end === 0, "a queued cell deleted while it waits: its count goes; none once the run ends", r?.reactive?.deleted);
  check(r?.reactive?.button?.beforeButton === 2 && r.reactive.button.end === 0, "a queued cell deleted with its Delete button: its count goes; none once the run ends", r?.reactive?.button);
  // Opening a notebook runs nothing and loses nothing: cells with errors keep their saved output, the error said over it.
  // (the reactive notebook numbers its cells by position)
  const oe = r?.openErrors, keptBad = [["bad", "1", "saved\n"], ["p", "2", "P\n"], ["q", "3", "Q\n"], ["none", "4", ""]];
  const told = (v) => /SyntaxError/.test(v?.said[0]) && /in a cycle/.test(v?.said[1]) && /in a cycle/.test(v?.said[2]) && /SyntaxError/.test(v?.said[3]) && v.said[4] === null && J(v.error) === J([true, true, true, true, false]);
  check(J(oe?.opened.cells) === J([...keptBad, ["ok", "5", "OK\n"]]) && told(oe?.opened), "cells with a syntax error or in a cycle, opened: their saved outputs kept, the error said over them (#2891)", oe?.opened);
  check(J(oe?.exported) === J([[1, "saved\n"], [2, "P\n"], [3, "Q\n"], [4, ""], [5, "OK\n"]]), "...and in the download", oe?.exported);
  // (the page and the saved notebook each on their own, the cells first: a failure says which it was)
  check(J(oe?.otherRun.cells.slice(0, 4)) === J(keptBad), "...kept when another cell is run, on the page", oe?.otherRun.cells);
  check(told(oe?.otherRun), "...and the errors still said over them", { error: oe?.otherRun.error, said: oe?.otherRun.said });
  check(J(oe?.record.slice(0, 4)) === J(keptBad), "...and kept in the saved notebook", oe?.record);
  check(J(oe?.back.cells) === J(oe?.otherRun.cells), "...and after another notebook is shown and this one again", oe?.back.cells);
  check(J(oe?.backRun.cells.slice(0, 4)) === J(keptBad), "...a cell run there: kept on the page", oe?.backRun.cells);
  check(told(oe?.backRun), "...the errors still said", { error: oe?.backRun.error, said: oe?.backRun.said });
  check(J(oe?.backRun.record.slice(0, 4)) === J(keptBad), "...and kept in the saved notebook", oe?.backRun.record);
  check(oe?.itselfRun.cells[0][2] === "its own SyntaxError\n" && oe?.itselfRun.said[0] === null && J(oe?.itselfRun.cells.slice(1, 4)) === J(keptBad.slice(1)), "the cell itself run: its saved output replaced, the others' kept", oe?.itselfRun);
  check(J(oe?.saidOnce.cells[0]) === J(["bad", "1", "its own SyntaxError\n"]) && oe.saidOnce.said[0] === null, "...said once: its own output, no line over it, when another cell is run", oe?.saidOnce);
  check(oe?.mended.said[0] === null && oe.mended.error[0] === false && /in a cycle/.test(oe.mended.said[1]), "the cell mended and run: its error gone", oe?.mended);
  check(oe?.made.cells[1][2] === "V\n" && /in a cycle/.test(oe.made.problem) && oe.made.error[1] && !/U/.test(oe.made.cells[0][2]) && /in a cycle/.test(oe.made.cells[0][2]), "a cell run into a cycle with one nobody ran: its own output is the error, the other's saved output kept", oe?.made);
  check(oe?.markdown.length === 3 && oe.markdown[2] === null, "a cell with an error made Markdown: nothing said over it", oe?.markdown);
  check(oe?.cycle.two?.length === 1 && J(oe.cycle.now) === J(oe.cycle.two) && /cell 3/.test(oe.cycle.a.said) && oe.cycle.a.error === oe.cycle.a.said, "a cycle changed by another cell's run: the output this cell's own run left is kept, the new cycle said over it", oe?.cycle);
  check(oe?.ranCycle.said === null && /in a cycle/.test(oe.ranCycle.out) && /in a cycle/.test(oe.ranCycle.error), "a cell run into a cycle: said once, in its output", oe?.ranCycle);
  for (const k of ["replaced", "reverted"]) check(oe?.[k].out === "saved\n" && /in a cycle/.test(oe[k].said) && oe[k].error === oe[k].said, `its output replaced by a revert (${k}): the error said over the one shown`, oe?.[k]);
  check(oe?.twice.length === 3 && oe.twice.reduce((n, c) => n + c.buttons, 0) > 0 && J(oe.twiceAgain.map((c) => [c.buttons, c.out.trim() === "" ? "" : c.error])) === J(oe.twice.map((c) => [c.buttons, c.out.trim() === "" ? "" : c.error])) && oe.twiceAgain.every((c, i) => c.error !== null || oe.twice[i].error === null) && oe.twiceAgain.every((c) => !c.said || !c.out.includes(c.said)), "saved diagnostics opened again: said once, with the same rename buttons", { twice: oe?.twice, again: oe?.twiceAgain });
  check(/SyntaxError/.test(oe?.undone.before.said) && oe.undone.edited.said === null && oe.undone.edited.error === null && oe.undone.ran.said === null && oe.undone.undone.said === oe.undone.before.said && oe.undone.undone.error === oe.undone.before.said && oe.undone.undone.out === "saved\n", "a cell with an error edited: nothing said of the new text; the edit undone after another cell's run: said again", oe?.undone);
  check(J(oe?.late) === J([0, 1].map(() => ({ said: null, error: false, out: "", buttons: 0 }))), "a cell made Markdown or raw before its analysis is back: no code error on it", oe?.late);
  check(oe?.off.said.every((x) => x === null), "the reactive notebook turned off: no notices", oe?.off);
  const so = r?.switchOwner, ends = so?.events?.filter((e) => !e.on) ?? [];
  check(so?.shownB === true && ends.length === 1 && ends[0].a === true && ends[0].b === false && ends[0].shownB === true && so.afterAttach === 1 && so.end === 0, "a run started in notebook A that ends after B is attached: still counted once B is shown, and its running false comes after, while B is shown, naming A's store, never B's (#12690)", so);
  check(r?.owned === true, "each running event names the store whose document the cell is in", r?.owned);
  // Compare the original document (not a conflict copy), the editor and its ipynb export.
  function kept(v, i, code, n, text) {
    const e = v.exported[i];
    return [v.record[i], v.editor.cells[i]].every((c) => c.code === code && c.n === String(n) && c.outputs[0]?.text === text) &&
      e.source.join("") === code && e.execution_count === n && e.outputs[0]?.text.join("") === text;
  }
  for (const kind of ["editOther", "runOther", "rerunAway"]) {
    const v = r.late[kind], again = kind === "rerunAway";
    const other = kind === "editOther" ? [v.record, v.editor.cells].every((cs) => cs[1].code === "4+4") &&
      v.exported[1].source.join("") === "4+4" : again || kept(v, 1, "3+3", 9, "[1] 6\n");
    check(v.held.n === "8" && v.held.outputs[0]?.text === "[1] 2\n" && !v.copy && other &&
      kept(v, 0, "x <- x + 1; x", again ? 9 : 8, again ? "[1] 3\n" : "[1] 2\n"),
      `${kind}: leaving during a late save preserves both cells in the original notebook`, v);
  }
  for (const kind of ["rerunReopened", "rerunOpening", "rerunReopenedJournal", "rerunOpeningJournal"]) {
    const v = r.late[kind];
    check(v.held.n === "8" && v.held.outputs[0]?.text === "[1] 2\n" && !v.copy &&
      v.rerun.ok && (!kind.startsWith("rerunReopened") || !v.rerun.stopped) && v.editor.states[0] === "ok" &&
      kept(v, 0, "x <- x + 1; x", 9, "[1] 3\n") && [v.record, v.editor.cells].every((cs) => cs[1].code === "4+4") &&
      v.exported[1].source.join("") === "4+4", `${kind}: reopening before completion keeps the rerun and the edit`, v);
  }
  const deleted = r.late.deleteAssignment;
  check([deleted.immediate, deleted.editor.states].every((s) => s.length === 1 && s[0] === "stale") &&
    kept(deleted, 0, "x", 2, "[1] 1\n"), "deleteAssignment: deleting the running assignment still invalidates x", deleted);
  const assignment = r.late.editAssignment;
  check([assignment.immediate, assignment.editor.states].every((s) => s[1] === "stale") &&
    kept(assignment, 1, "x", 2, "[1] 1\n"), "editAssignment: the executed assignment invalidates x even after an edit", assignment);
  check([assignment.immediate, assignment.editor.states].every((s) => ["stale", "not run"].includes(s[0])) &&
    assignment.record[0].code === "x <- 3", "editAssignment: the unexecuted edit cannot be current", assignment);
  for (const kind of ["leaveTwice", "committing", "stay"]) {
    const v = r.late[kind];
    check(!v.copy && !v.writes?.includes("8") && v.before === "ok" && v.editor.states[0] === "ok" && !v.editor.parked &&
      kept(v, 0, "x <- x + 1; x", 9, "[1] 3\n"), `${kind}: the older save cannot replace or forget the completed rerun`, v);
  }
  for (const kind of ["unnumbered", "oldCount", "parkPython"]) {
    const v = r.late[kind], py = kind === "parkPython";
    check(!v.copy && v.editor.states[0] === (py ? "ok" : "stale") && kept(v, 0, py ? "print(2)" : "1+1", 1, py ? "2\n" : "[1] 2\n"),
      `${kind}: journal counts do not identify a reactive result`, v);
  }
  const q = r.late.queuedEdit;
  check(J(q.editor.states) === J(["failed", "stale"]) && kept(q, 0, 'stop("boom")', 8, "Error: boom\n") &&
    kept(q, 1, "43", 6, "[1] 42\n"), "queuedEdit: a skipped cell retains the previous output after an edit", q);
  const d = r.late.downstream;
  check(J(d.editor.states) === J(["ok", "stale"]) && [d.record, d.editor.cells].every(([c]) => c.code === "x <- 2" && c.n === "3") &&
    d.exported[0].execution_count === 3 && kept(d, 1, "x", 2, "[1] 1\n"), "downstream: a late GNU R assignment invalidates the old value", d);
  for (const kind of ["move", "insertAway"]) {
    const v = r.late[kind];
    check(!v.copy && v.editor.states[1] === (kind === "move" ? "stale" : "ok") && kept(v, 1, "1+1", 2, "[1] 2\n") &&
      J((v.detached ?? v.exported).map((c) => c.execution_count)) === "[1,2]" &&
      (kind !== "insertAway" || [v.detached, v.record, v.editor.cells, v.exported].every((cs) => cs[1].outputs[1]?.execution_count === 2)),
      `${kind}: renumber the original result at its current position before reopen`, v);
  }
  for (const kind of ["readOnly", "readOnlyOther"]) {
    const v = r.late[kind], [rev, n] = v.before;
    check(J(n) === '["9"]' && J(v.held) === J(v.before), `${kind}: nothing is stored while the notebook is read-only`, v);
    check(J(v.after) === J(kind === "readOnly" ? [rev + 1, ["1"]] : v.before) && J(v.later) === J(v.after),
      kind === "readOnly" ? "readOnly: the number shown is stored once it can be edited, once" : "readOnlyOther: another notebook opened meanwhile: the first one's record stays as it was", v);
  }
  const recovery = r.late.recover;
  check(recovery.attempts === 2 && recovery.copy?.outputs[0].text === "[1] 2\n" &&
    [recovery.first, recovery.editor].every((v) => !v.parked && v.states[0] !== "ok" && !v.cells[0].outputs.length) &&
    !recovery.record[0].outputs?.length && !recovery.exported[0].outputs.length,
    "recover: failed writes release the result and only the recovery copy shows it", recovery);
  const { retry, discard } = r.late;
  check(retry.attempts === 2 && !retry.copy && !retry.editor.parked && retry.editor.states[0] === "ok" &&
    kept(retry, 0, "1+1", 8, "[1] 2\n"), "retry: a successful retry after refusal restores the result", retry);
  check(discard.released && !discard.copy && !discard.editor.parked && discard.editor.states[0] !== "ok" &&
    !discard.editor.cells[0].outputs.length && !discard.record[0].outputs?.length && !discard.exported[0].outputs.length,
    "discard: release the parked result immediately and skip the queued merge", discard);
  for (const kind of ["editDone", "modeDone"]) {
    const v = r.late[kind], code = kind === "editDone" ? "2+2" : "1+1";
    check(v.state === "stale" && v.mode === (kind === "editDone" ? "r" : "python") && v.editor.states[0] !== "ok" &&
      [v.streaming, v.live, v.record[0], v.editor.cells[0]].every((c) => c.code === code && !c.outputs?.length) &&
      !v.exported[0].outputs.length, `${kind}: completion before departure cannot restore mismatched streamed output`, v);
  }
  for (const [kind, code] of Object.entries({ source: "2+2", language: "print(4)", mode: "1+1", stream: "2+2", python: "print(4)" })) {
    const v = r.late[kind];
    check(J(v.sent) === J(kind === "python" ? ["print(2)", "python"] : ["1+1", "r"]) &&
      v.mode === (kind === "source" || kind === "stream" ? "r" : "python") && v.state !== "ok" &&
      [v.record, v.reopened].every((c) => c.code === code && !c.outputs?.length) && !v.exported.outputs.length,
      `${kind}: a late run belongs only to its original source and language`, v);
  }
  for (const kind of ["opening", "sameCode", "missed", "live"]) {
    const v = r.late[kind];
    check(v.state !== "ok" && [v.record, v.reopened].every((c) => c.code === (kind === "sameCode" ? "1+1" : "2+2") &&
      c.n === "9" && c.outputs[0]?.text === (kind === "sameCode" ? "newer" : "[1] 4\n")) && v.exported.execution_count === 9,
      `${kind}: preserve the newer count and result through reopen`, v);
  }
  for (const kind of ["fresh", "position"]) {
    const v = r.late[kind];
    check(!v.copy && v.exported.execution_count === 1 && [v.record, v.reopened].every((c) =>
      c.code === "1+1" && c.n === "1" && c.outputs[0]?.text === "[1] 2\n"),
      `${kind}: a detached reactive result is saved and exported at its code position`, v);
  }
  for (const kind of ["otherOpening", "otherLive", "otherNone", "otherOpeningJournal", "otherLiveJournal"]) {
    const v = r.late[kind];
    check(!v.copy && v.look.state === "stale" && v.look.stale && v.look.label === "stale" && v.next === "7" && v.exported.execution_count === 8 &&
      [v.live, v.record, v.reopened].every((c) => c.code === "1+1" && c.n === "8" && c.outputs[0]?.text === "[1] 2\n"),
      `${kind}: a late result is shown in a notebook reopened with another interpreter or none, and the next edit keeps it`, v);
    check(v.look.kept.includes("[1] 2") && v.look.deleted === (kind.startsWith("otherLive") ? true : undefined), `${kind}: …and stays shown when the interpreter that ran it restarts${v.look.deleted ? ", its cell deleted before and restored after" : ""}`, v);
  }
  for (const kind of ["otherSilent", "otherSilentNone", "otherSilentJournal"]) {
    const v = r.late[kind];
    check(!v.copy && v.look.state === "stale" && v.look.stale && v.look.label === "stale" && v.look.prompt === "[8]" && v.next === "7" &&
      [v.live, v.record].every((c) => c.n === "8" && !c.outputs?.length), `${kind}: a late run that printed nothing is shown stale too`, v);
  }
  for (const [kind, text] of [["otherRerun", ""], ["otherRerunSame", "[1] 2\n"], ["otherRerunJournal", ""]]) {
    const v = r.late[kind];
    check(v.copy?.outputs[0]?.text === "[1] 2\n" && v.look.state === "ok" && !v.look.stale && v.next === "7" &&
      [v.live, v.record].every((c) => (c.outputs ?? []).map((o) => o.text).join("") === text && c.ms === 21),
      `${kind}: run again there since, that newer run stays, the late one a copy`, v);
  }
  for (const kind of ["otherPosition", "otherPositionNone", "otherPositionNoneJournal"]) {
    const v = r.late[kind];
    check(!v.copy && v.look.state === "stale" && v.next === "7" && v.exported.execution_count === 1 &&
      [v.live, v.record].every((c) => c.n === "1" && c.outputs[0]?.text === "[1] 2\n"),
      `${kind}: a late reactive result keeps its cell's place as its count`, v);
  }
  const lines = r.late.lines;
  check(!lines.copy && [lines.record, lines.reopened].every((c) => c.n === "8" && c.outputs[0]?.text === "[1] 2\n"),
    "a textarea normalizing CRLF preserves the executed source", lines);
  const boom = (c, n = "8") => c?.n === n && c.metadata?.sagebrush?.failed === true && c.outputs?.some((o) => o.name === "stderr" && o.text === "Error: boom\n");
  const { edit, writer, during, after, failure, superseded, journal, opened, race, rerun } = r.late;
  for (const [who, v] of Object.entries({ edit, writer })) {
    check(v.edited === "44" && [v.record, v.reopened].every((cs) => cs[2].code === "44" && boom(cs[0], "1")) && !v.copy, `${who}: a newer saved edit and the late R error both kept`, v);
  }
  check(race.record[2].code === "44" && boom(race.recovered), "a concurrent save wins the revision check and the late error is kept separately", race);
  check([rerun.record, rerun.reopened].every((cs) => cs[0].n === "9" && cs[0].outputs[0].text === "newer"), "a newer run of the same cell survives the late completion and reopen", rerun);
  const md = writer.record[0].metadata;
  check(md?.tags?.[0] === "keep" && md.sagebrush?.manual, "the writer's metadata survives the error mark", md);
  check(during.waiting && during.emptied === 1 && during.record === null, "completion while Empty Trash holds the lock cannot recreate A", during);
  for (const v of [during, after]) check(v.emptied === 1 && v.record === null && v.outstanding === 0 && !v.error && !v.copy && !v.files.length, "permanent deletion leaves no outstanding save or recovery copy", v);
  check(failure.copy === "/A (your changes, not saved there).ipynb" && failure.files.includes(failure.copy) && boom(failure.recovered), "a real save failure still keeps the result in a recovery copy", failure);
  for (const [kind, v] of Object.entries({ superseded, journal }))
    check(v.superseded && boom(v.record[0]) && v.record[1].n === "6" && v.record[2].n === "7" && !v.copy, `${kind}: a superseded reopen still saves the late error to A`, v);
  check(!opened.superseded && opened.writer && boom(opened.record[0]) && !opened.copy, "a successful reopen saves through its own journal writer", opened);
  for (const kind of ["blankStay", "blank", "blankJournal", "blankOpen", "blankEdit", "blankOpenEdit", "blankRerun", "blankOutput", "blankStop"]) {
    const v = r.late[kind], both = [v.record, v.reopened];
    if (kind !== "blankStop") check(both.every(([a, , c]) => a.n === "8" && a.outputs[0]?.text === "[1] 41\n" &&
      c.n === "9" && c.outputs[0]?.text === "[1] 43\n"), `${kind}: the blank takes no execution count`, v);
    if (["blankEdit", "blankOpenEdit", "blankRerun", "blankOutput", "blankStop"].includes(kind)) {
      const code = kind.endsWith("Edit") ? "44" : "", text = kind === "blankOutput" ? "newer" : "[1] 42\n";
      check(!v.copy && both.every(([, b]) => b.code === code && b.n === (kind === "blankRerun" ? "10" : "6") &&
        b.outputs[0]?.text === text && b.metadata?.sagebrush?.failed), `${kind}: an edited, rerun or unreached blank is untouched`, v);
    } else {
      check(!v.copy && both.every(([, b]) => b.code === "" && b.n === null && b.outputs.length === 0 && b.ms === 120 &&
        b.metadata?.tags?.[0] === "keep" && !b.metadata.sagebrush), `${kind}: Run all clears the blank's output, count and result flags in storage and on reopen`, v);
    }
  }
  // (a cell run in this page, erased, then Run all: its old result goes too, whether the notebook stays open or not)
  for (const kind of ["blankHere", "blankHereLeft", "blankHereJournal", "blankHereLeftJournal"]) {
    const v = r.late[kind];
    check(!v.copy && [v.record, v.reopened].every(([a, b, c]) => a.n === "8" && b.code === "" && b.n === null && b.outputs.length === 0 &&
      c.n === "9" && c.outputs[0]?.text === "[1] 43\n"), `${kind}: Run all clears a cell run here and then erased`, v);
  }
  for (const kind of ["blankReadCount", "blankReadEdit", "blankReadOutput", "blankReadTag", "blankTag", "blankRaceCount"]) {
    const v = r.late[kind], tag = kind.endsWith("Tag");
    const n = kind.endsWith("Count") ? "10" : "6", text = kind.endsWith("Output") ? "newer" : "[1] 42\n";
    check(v.wrote && !v.copy && [v.record, v.reopened].every(([a, b, c]) => a.n === "8" && c.n === "9" &&
      b.code === (kind.endsWith("Edit") ? "44" : "") && (tag
        ? b.metadata?.tags?.[0] === "changed" && !b.metadata.sagebrush && b.outputs.length === 0 && b.n === null
        : b.n === n && b.outputs[0]?.text === text && b.metadata?.sagebrush?.failed)),
      `${kind}: keep a newer result or input, merge a tag with the clear`, v);
  }
  for (const suffix of ["", "Journal", "MissedTag"]) {
    for (const kind of ["blankPaste", "blankMove", "blankFigures"]) {
      const v = r.late[kind + suffix], copies = [v.live.cells, v.autosaved.cells, v.record, v.reopened];
      const missed = suffix === "MissedTag";
      check(!v.earlySave && !v.copy && (missed ? v.wrote : !v.remote) && copies.every(([a, b, ...rest]) => a.n === "8" &&
        b.n === null && b.outputs.length === 0 && b.ms === 120 && b.metadata?.tags?.[0] === (missed ? "changed" : "keep") && !b.metadata.sagebrush &&
        rest.find((c) => c.code === "43")?.n === "9" && rest.find((c) => c.code === "44")?.n === "10"),
        `${kind}${suffix}: clear only the blank result before autosave`, v);
      if (kind === "blankPaste") {
        const source = `![image](attachment:${v.image})`;
        check(copies.every((cs) => cs[4].code === source && cs[4].attachments?.[v.image]?.["sagebrush/file"]?.endsWith("/" + v.image)) &&
          v.exported.source.join("") === source && v.exported.attachments?.[v.image]?.["image/png"] === v.png,
          `${kind}${suffix}: keep the pasted attachment and export its bytes`, v.exported);
      } else if (kind === "blankMove") {
        check(copies.every((cs) => cs[2].code === "44" && cs[3].code === "43"),
          `${kind}${suffix}: keep 44 above 43`, copies.map((cs) => cs.map((c) => c.code)));
      } else {
        check(v.figures === "svg" && [v.live, v.autosaved].every((doc) => doc.metadata?.sagebrush?.figures === "svg"),
          `${kind}${suffix}: keep the SVG Figures choice`, v.figures);
      }
    }
  }
  for (const suffix of ["", "Journal"]) {
    const v = r.late["blankRestore" + suffix];
    check(v.state === "ok" && !v.copy && [v.record, v.reopened].every(([, b]) =>
      b.code === "42" && b.n === "6" && b.outputs[0]?.text === "[1] 42\n"),
      `blankRestore${suffix}: restoring the executed code keeps its result fresh`, { state: v.state, cell: v.record[1] });
    for (const kind of ["blankNumber", "blankCRLF"]) {
      const u = r.late[kind + suffix];
      check(!u.copy && [u.record, u.reopened].every(([a, b, c]) => a.n === "8" && c.n === "9" &&
        b.code.replace(/\r\n/g, "\n") === (kind === "blankCRLF" ? " \n" : "") && b.n === null &&
        b.outputs.length === 0 && b.metadata?.tags?.[0] === "keep" &&
        // (nothing of the run's left; the line endings of its file noted)
        JSON.stringify(b.metadata.sagebrush_source) === (kind === "blankCRLF" ? '[" \\r\\n"]' : undefined)),
        `${kind}${suffix}: clear an imported blank with its original count and line endings`, u);
    }
  }
  for (const [kind, code] of Object.entries({ busy: "42", refused: "45", reopen: "46", leaveAgain: "46" })) {
    const v = r.late[kind];
    // (opened again: with the text of the save that failed, so the next autosave stores that too)
    const again = kind === "reopen" || kind === "leaveAgain";
    if (again)
      check(!v.superseded && boom(v.autosaved[0], "1") && v.autosaved[1].code === code && v.autosaved[2].code === "44",
        `${kind}: autosave committed the new edit, the failed one and the R error, with no retry asked for`, v);
    check(v.failure.includes(kind === "refused" ? "open for editing in another tab" : "busy") && (again ? /^1+0+$/.test(v.pending.join("")) && !v.stillFailed : v.pending.every((n) => n === 1) && v.stillFailed), `${kind}: the late result leaves the failed edit outstanding until ${again ? "it is stored" : "saved()"}`, v);
    const recovered = v.recoveredEdit === "44" && v.files.length === 1 && v.files[0] === v.copy;
    check(!v.error && !v.outstanding && [v.record, v.reopened].every((cs) => boom(cs[0], "1") &&
      cs[1].code === code && (cs[2].code === "44" || recovered)),
      `${kind}: the stored error survives retry and the edit survives in the original or a recovery copy`, { record: v.record, recovered, error: v.error });
  }
  {
    const v = r.late.resent;
    check(v.opened && v.end !== "waits" && v.letGo && v.output.length === 1 && (v.record[1] === "3" || v.copy?.[1] === "3"),
      "a failed save sent again behind a late result's: both end, both are stored, and the store lets go", v);
  }
  check(errors.length === 0, "no page errors", errors);
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  ws?.close();
  if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server?.stop(true);
  await sleep(100);
  rmSync(site, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
