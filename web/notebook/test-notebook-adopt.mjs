// ci: web-runner order=409 runner=bun chrome
// The notebook's document events, in headless Chromium through the real notebook component (web/notebook/notebook.js)
// over the real journal store, as the CoCalc entry's store relies on them (web/cocalc/entry-writes.js):
//   adopt(doc): a store's document replacing what's here ("Reload (discard my changes)") becomes the synced base, so a
//     later change from elsewhere merges against it (no conflict cell, nothing to save);
//   "change": fired when the document really changed, before its save (an edit typed then undone before the save is
//     none; a revert's replace is one), which is what the entry counts as an edit.
//   CHROME=google-chrome bun web/notebook/test-notebook-adopt.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-adopt-site-")), profile = mkdtempSync(join(tmpdir(), "sb-adopt-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
try {
  writeFileSync(join(site, "entry.js"), [
    `export { fakeSession } from ${J(join(web, "cocalc/fake-session.js"))};`,
    `export { CocalcProjectStore } from ${J(join(web, "cocalc/store.js"))};`,
    `export { MemoryPatchStore } from ${J(Bun.resolveSync("patchflow", here))};`,
    `export * as W from ${J(join(web, "workspace/index.ts"))};`,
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
  copyFileSync(join(here, "test-notebook-adopt.page.js"), join(site, "page.js"));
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
  const r = await ev("window.run()", 60000);
  check(r?.input?.untrusted === 1, "H-36: a dispatched InputEvent counts once", r?.input);
  check(J(r?.input?.edits) === J([["insertText", "c1", 3], ["completion", "c1", 2], ["agent:test", "c1", 1],
    ["agent:test", "c2", 3], ["agent:test", "c2", 3], ["run", "c1", [2]]]), "H-35/38: Tab, named edits and a run at their origins", r?.input);
  check(r?.keys?.split === "abcXY\n\n" && r.keys.joined === "abcXY" && J(r.keys.cells) === J(["abcXY", "x = 1", "x = 1"]) && J(r.keys.early) === J([false, true]) &&
    J(r.keys.edits) === J([["insertParagraph", "m1", 2], ["deleteContentBackward", "m1", 2], ["insertFromPaste", r.keys.pasted, 5]]),
    "#16224 #14045 #16227: a Markdown block's Enter and Backspace, and a cell pasted, are in the journal, made before the history opened", r?.keys);
  check(r?.revert && (r.revert.conflicts > 0 || r.revert.text !== "x = 4"), "(the reference: a revert with applyRemote(doc, false) keeps the old base, so a later change from elsewhere is merged against it: a conflict cell, or a mixed text)", r?.revert);
  check(r?.adopt?.conflicts === 0 && r.adopt.text === "x = 4" && r.adopt.changes === 0, "adopt, then a change from elsewhere: merged with no conflict cell, nothing to save", r?.adopt);
  check(r?.undo?.changes === 0 && r.undo.dirty > 0, "an edit typed then undone before the save: \"dirty\" but no \"change\"", r?.undo);
  check(r?.edit?.changes === 1, "an edit kept: one \"change\"", r?.edit);
  check(r?.replace?.changes === 1 && r.replace.text === "x = 0", "replace (a revert): one \"change\", with the replaced document", r?.replace);
  check(r?.adopt?.total === 0, "the Reload itself (adopt, over an edit not yet saved) fires no \"change\": nothing counted, nothing saved", r?.adopt);
  check(r?.attached?.seen?.length === 1 && r.attached.seen[0] === true && r.attached.actives === 0 && r.attached.text === "y = 2", "another document attached with no cell active: one \"attached\" event naming its store, fired once nb.store is that store, and no \"active\" event", r?.attached);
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
