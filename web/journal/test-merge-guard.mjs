// ci: web-runner order=431 runner=bun chrome
// The journal store holds a merge to its own rule, by content hash (web/journal/store.js t1): with nothing from
// elsewhere since a save's base, what the history keeps must be exactly the document saved. Here the history's merge
// is made to keep another value (the edit dropped, or a cell added that the save didn't have), as a record compare that
// misses a change would: the save is refused, nothing written (the record and the history's heads as they were), and
// the same save with the history's own merge then goes through. In headless Chromium (IndexedDB).
//   CHROME=google-chrome bun web/journal/test-merge-guard.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-mguard-site-")), profile = mkdtempSync(join(tmpdir(), "sb-mguard-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
try {
  writeFileSync(join(site, "entry.js"), [
    `export * as W from ${J(join(web, "workspace/index.ts"))};`,
    `export * as N from ${J(join(web, "notebook/journal.js"))};`,
    `export * as H from ${J(join(web, "notebook/history.js"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  copyFileSync(join(here, "test-merge-guard.page.js"), join(site, "page.js"));
  writeFileSync(join(site, "index.html"), '<script type="module" src="/page.js"></script>');
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  let port;
  for (let i = 0; i < 200 && !port; i++) { try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { await sleep(50); } }
  if (!port) throw new Error("no DevTools port");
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
  const results = await ev("window.run()", 120000);
  check(Array.isArray(results) && results.length === 4, "two wrong merges, two cells with one id, and generated saves tried", results);
  const dup = results?.find((r) => r.dup), fuzz = results?.find((r) => r.fuzz);
  check(typeof dup?.answer === "string" && /^not saved: a part of it has no id, or two share one/.test(dup.answer), "two cells with one id: refused as such, before the merge", dup);
  check(typeof dup?.noId === "string" && /^not saved: a part of it has no id, or two share one/.test(dup.noId), "a cell with no id beside two with theirs: refused as such (master kept it as the other cells' code)", dup);
  check(dup?.unchanged === true, "…the record as it was, after both", dup);
  check(dup?.saved === J([["a", "one"], ["b", "two"]]), "…and the store then saves a document whose ids are its own", dup);
  check(fuzz?.saves === 60 && fuzz.nbad === 0, "60 generated documents (cells added, removed, reordered; types and attachments changed), each saved from the last: every one saved exactly as given", fuzz);
  check(fuzz?.saves === 60 && fuzz.split === 0, "…and in every save the merge and its commit in one synchronous step (no await between them)", fuzz);
  for (const r of (results ?? []).filter((r) => !r.dup && !r.fuzz)) {
    check(typeof r.answer === "string" && /^not saved: the history would have kept another value than this save's/.test(r.answer), `${r.what}: the save refused`, r.answer);
    check(r.unchanged === true, `${r.what}: …the record as it was (its revision and cells)`, r);
    check(r.headsKept === true, `${r.what}: …and no version made`, r);
    check(r.saved === J([["a", "x = 2"]]), `${r.what}: the same save with the history's own merge then saved`, { again: r.again, saved: r.saved });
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
  rmSync(profile, { recursive: true, force: true });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
