// ci: web-runner order=407 runner=bun chrome
// HTML output (IPython.display.HTML, a table) from a cell run, in headless Chromium: through the real WorkerKernel (a
// stand-in worker publishing the display) into the real notebook component over the real journal store. The output is
// shown, and once saved it is kept: the snapshot, the saved record, the .ipynb export and a reload each hold it as
// display_data with its text/html and text/plain (Codex B21 F1: saveOutputs had no case for HTML output, so it was
// saved as no outputs at all).
//   CHROME=google-chrome bun web/notebook/test-html-output-save.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-htmlsave-site-")), profile = mkdtempSync(join(tmpdir(), "sb-htmlsave-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
try {
  writeFileSync(join(site, "entry.js"), [
    `export * as W from ${J(join(web, "workspace/index.ts"))};`,
    `export * as N from ${J(join(web, "notebook/journal.js"))};`,
    `export * as H from ${J(join(web, "notebook/history.js"))};`,
    `export * as IP from ${J(join(web, "notebook/ipynb.js"))};`,
    `export { createNotebook } from ${J(join(web, "notebook/notebook.js"))};`,
    `export { WorkerKernel } from ${J(join(web, "notebook/worker-kernel.js"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  // (the real math module, as the page loads it; its stylesheet served empty: CSS changes no text)
  const m = await Bun.build({ entrypoints: [join(web, "math.ts")], outdir: site, naming: "sagebrush-math.js", target: "browser", format: "esm" });
  if (!m.success) throw new Error(String(m.logs));
  copyFileSync(join(here, "test-html-output-save.page.js"), join(site, "page.js"));
  // (standards mode, as the product page is: KaTeX doesn't typeset in quirks mode)
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  writeFileSync(join(site, "katex.css"), "");
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js", "/sagebrush-math.js": "sagebrush-math.js", "/katex/katex.min.css": "katex.css" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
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
  const r = await ev("window.run()", 120000);
  for (const [i, b] of (r?.html ?? []).entries()) {
    const want = J([{ output_type: "display_data", data: b, metadata: {} }]);
    check(r.shown[i].length > 0, `HTML ${i}: shown when the cell ran`, r.shown[i]);
    for (const k of ["snapshot", "saved", "exported", "reloaded"]) check(J(r[k][i]) === want, `HTML ${i}: the ${k} outputs hold it, display_data with its text/html and text/plain`, { want: JSON.parse(want), got: r[k][i] });
  }
  check(r?.html?.length === 2, "two HTML outputs run and checked", r);
  // (a host's output is marked in its cell's metadata, never in its own: an existing notebook's
  //  "sagebrush.host": false output kept typesetting as on master, and every output's metadata saved as it came)
  check(r?.plainFalse && r.plainFalse.inline === 1 && r.plainFalse.hosts === 0 && J(r.plainFalse.md) === J({ "sagebrush.host": false, tags: ["review"] }), "an unmarked cell's output with a \"sagebrush.host\" key of its own: drawn as before, its metadata as it came", r?.plainFalse);
  check(r?.marked && r.marked.inline === 0 && r.marked.hosts === 1 && !r.marked.mark && J(r.marked.md) === J({ sagebrush: "run-42", "sagebrush.host": "batch-a", tags: ["review"] }) && J(r.marked.cellMd) === J({ sagebrush: { hostOutputs: true }, tags: ["c"] }), "a cell a remote kernel ran (its metadata marked): isolated with this browser's interpreter; its outputs' and its own metadata saved as they came", r?.marked);
  check(r?.notTrue && r.notTrue.inline === 1 && r.notTrue.hosts === 0, "only exactly true marks a cell", r?.notTrue);
  // (a replacement brings its mark, or none; a synced copy's metadata and outputs merge separately, the mark with the kept outputs)
  check(r?.tagOnly && r.tagOnly.hosts === 0 && r.tagOnly.inline === 1 && J(r.tagOnly.cellMd) === J({ tags: ["x"] }), "a replacement with the same outputs that names the metadata without the host mark: drawn unmarked, as it opens next", r?.tagOnly);
  check(r?.remoteOuts && r.remoteOuts.hosts === 1 && r.remoteOuts.inline === 0 && !r.remoteOuts.mark && r.remoteOuts.cellMd?.sagebrush?.hostOutputs === true, "a synced copy's host outputs taken over local ones bring their mark, drawn isolated at once", r?.remoteOuts);
  // (T1: a run on this browser's interpreter clears the mark)
  check(r?.localRun && r.localRun.inline === 1 && r.localRun.hosts === 0 && !(r.localRun.cellMd?.sagebrush?.hostOutputs) && J(r.localRun.cellMd?.tags) === J(["t"]), "a run on this browser's interpreter clears the cell's host mark, keeping its other metadata", r?.localRun);
  check(r?.rerunHere && r.rerunHere.sameBytes && r.rerunHere.other === "x = 2" && r.rerunHere.hosts === 0 && r.rerunHere.tex && !(r.rerunHere.cellMd?.sagebrush?.hostOutputs) && r.rerunHereReopened?.hosts === 0 && r.rerunHereReopened.tex && !(r.rerunHereReopened.cellMd?.sagebrush?.hostOutputs),
    "a remote kernel's cell rerun here with the same outputs, then a synced copy changing only another cell: the cleared mark stays cleared, its math typeset here, also reopened", { rerunHere: r?.rerunHere, reopened: r?.rerunHereReopened });
  for (const [key, tags] of [["receivedTagged", ["t"]], ["receivedBare", undefined]]) {
    const v = r?.[key];
    check(v && v.now.before === false && v.now.tex && v.now.hosts === 0 && v.now.outs === 1 && !(v.now.cellMd?.sagebrush?.hostOutputs) && J(v.now.cellMd?.tags) === J(tags) && v.reopened.tex && !(v.reopened.cellMd?.sagebrush?.hostOutputs),
      `a collaborator's rerun with the same outputs, their mark cleared (${tags ? "a tag kept" : "no metadata left"}), received: the mark cleared here, the math drawn again typeset, also reopened`, v);
  }
  check(J(r?.texts) === J(["KEEP\n", r?.html?.[1]["text/plain"] + "\n"]), "the text API reads an HTML output: as shown when its text form only names the object, else its text form", r?.texts);
  const table = "\u03b1\t\u03b2\n\u03a9 1\t\u2713 2\n";
  check(J(r?.htmlText) === J([table, table, table, table, table, table, "<b> object>\n"]), "...HTML with no text form: its text as shown, a table's rows as lines", r?.htmlText);
  // (at most 10,000 characters of a cell's HTML outputs, then what was left out; the notebook itself keeps everything)
  const lt = r?.longText ?? {}, all = Array.from({ length: 5000 }, (_, i) => `row ${i}`).join("\n") + "\n";
  for (const k of ["plain", "shown"]) {
    const [t, full] = lt[k] ?? ["", ""], [head, tail] = t.split(/\n\[\.\.\. \d+ of \d+ characters left out: print the part you need \.\.\.\]\n/), n = +t.match(/\[\.\.\. (\d+) of/)?.[1];
    check(t.length > 9000 && t.length < 10200 && all.startsWith(head + "\n") && all.endsWith("\n" + tail) && head.length + tail.length - 1 + n === all.length - 1 && full === all, `a large table's text (${k}) is its first and last lines and how much was left out`, [t.length, head?.slice(-30), tail?.slice(0, 30), n]);
  }
  check((lt.many?.[0] ?? "").length < 10200 && lt.many?.[0].startsWith("0:x") && lt.many?.[0].endsWith("x\n[... 20 more HTML outputs left out ...]\n"), "...one limit for all of a cell's HTML outputs", lt.many?.[0].slice(-80));
  check(lt.line?.[0].isWellFormed() && [...lt.line[0]].length < 10200 && [...lt.line[0]].length > 9990 && lt.line[0].includes(" of 12002 characters left out") && lt.line?.[0].endsWith("b\n") && lt.exact?.[0] === "y".repeat(10000) + "\n", "...a long line is cut between characters, and a text of exactly the limit is whole", [lt.line?.[0].length, lt.exact?.[0].length]);
  check(lt.emoji?.[0] === "\u{1f600}".repeat(10000) + "\n", "...an emoji is one character", lt.emoji?.[0].slice(-80));
  check(r?.hidden?.[0].startsWith(table) && r.hidden[0].endsWith("A\nB\n") && !r.hidden[0].includes("omitted") && r.hidden[1] === r.hidden[0] && r.hidden[2] === r.hidden[0], "...the same text while the output is hidden or out of the page", r?.hidden);
  const hl = r?.hostLong ?? {};
  check(hl.plain?.hosts === 1 && hl.plain.text === lt.plain?.[0] && hl.plain.full === all && hl.plain.saved, "a remote kernel's HTML output: the same limit for its text, the notebook keeping all of it", [hl.plain?.hosts, hl.plain?.text.length, hl.plain?.full.length, hl.plain?.saved]);
  check(hl.many?.hosts === 30 && hl.many.text === lt.many?.[0], "...one limit for all of the cell's", hl.many?.text.slice(-80));
  check(hl.short?.text === "one\ntwo\n[output from a remote kernel]\n", "...a short one whole, one with no text form named", hl.short);
  check(hl.fallback?.text === "m".repeat(12000) + "\nEND\n", "...Markdown drawn for HTML that shows nothing: whole, and none of the limit taken", hl.fallback?.text.slice(-160));
  check(hl.list?.[0] === 1 && hl.list[1] === "x".repeat(5000) + "\n[... 2000 of 12000 characters left out: print the part you need ...]\n" + "y".repeat(5000) + "\n" && J(hl.listMarkdown) === J([1, "a\nb\n"]), "...a text sent as a list of lines: joined, in the same limit", [hl.list?.[0], hl.list?.[1].slice(4990, 5080), hl.listMarkdown]);
  check(hl.markdown?.hosts === 1 && hl.markdown.text === "m".repeat(12000) + "\n", "...its Markdown whole, as this page's is", [hl.markdown?.hosts, hl.markdown?.text.length]);
  check(r?.mathText === "\\frac{1}{2}\n", "the text API reads a host's math output with no text/plain as its TeX (#3601)", r?.mathText);
  check(r?.lag && r.lag.other === "x = 2" && r.lag.hosts === 1 && r.lag.inline === 0 && r.lag.cellMd?.sagebrush?.hostOutputs === true && r.lagReopened?.hosts === 1 && r.lagReopened.inline === 0 && r.lagReopened.cellMd?.sagebrush?.hostOutputs === true,
    "a merge arriving after a remote run here has ended but before its save (the copy: older outputs, no metadata): the run's outputs kept with their host mark, also reopened", { lag: r?.lag, reopened: r?.lagReopened });
  check(r?.big3dMarked && r.big3dMarked.figs === 1 && r.big3dMarked.still && !r.big3dMarked.svgInPage && r.big3dMarked.mark === true,
    "a 3D scene past a host's size bound drawn here, then a synced copy marks it: drawn again isolated as its picture, not left blank", r?.big3dMarked);
  check(r?.markedHere && r.markedHere.inlineBefore === 1 && r.markedHere.inline === 0 && r.markedHere.hosts === 1 && !r.markedHere.mark && r.markedHere.cellMd?.sagebrush?.hostOutputs === true && r.markedHere.same && r.markedHere.n === 2 && r.markedHere.saved,
    "a synced copy that marks the same outputs drawn here unmarked: drawn again isolated at once, none of it in the page; an output drawn alike either way kept as drawn; saved as before", r?.markedHere);
  check(r?.keptLive && r.keptLive.same && r.keptLive.pic && r.keptLive.mark === null && r.keptLive.tex && r.keptLive.n === 3 && r.keptLive.saved,
    "the same, an output drawn alike for a host and here beside its math: the mark cleared, that drawing kept as it is (live state its saved form may lack), the math typeset; saved as before", r?.keptLive);
  for (const [key, when] of [["tagAfterRun", "at once"], ["tagAfterRunReopened", "and reopened with this browser's interpreter"]])
    check(r?.[key] && r[key].hosts === 1 && r[key].inline === 0 && !r[key].mark && r[key].cellMd?.sagebrush?.hostOutputs === true && J(r[key].cellMd?.tags) === J(["x"]), `a remote run here, then a synced copy that only adds a tag: this side's outputs kept with their host mark, drawn isolated ${when}`, r?.[key]);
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
