// ci: web-runner order=410 runner=bun chrome
// An attach overtaken by a later one (sagebrush#6278), in headless Chromium through the real notebook component
// (createNotebook): a slow read (the CoCalc entry's project file read again on reconnect) that comes back after another
// notebook was attached (File → New) or after a detach is never shown: the attach rejects (navWon), the later notebook
// stays shown and keeps its store; a journal's store so overtaken is let go (its writer lock), unless it is the store
// attached again. An attach not overtaken shows its document as before.
//   CHROME=google-chrome bun web/notebook/test-attach-superseded.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-attach-site-")), profile = mkdtempSync(join(tmpdir(), "sb-attach-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
// (the page: stores whose read is released by the test, attached to one notebook in an overtaking order)
const PAGE = `import { createNotebook } from "./all.js";
const store = (name, code) => { let release; const s = { name, gate: new Promise((r) => (release = r)), letRead: () => release(),
  async load() { await s.gate; return { name, mode: "python", cells: [{ id: name, code }] }; }, async save() {} }; return s; };
const settle = () => new Promise((r) => setTimeout(r, 20));
window.run = async () => {
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: null });
  const codes = () => nb.cells().map((c) => c.ta.value);
  // (1) the project file's read still out; another notebook attached and shown meanwhile; then the read comes back
  const lab = store("lab", "Project cell"), untitled = store("untitled", "");
  const late = nb.attach(lab).then(() => "attached", (e) => (e?.navWon ? "navWon" : "error: " + e?.message));
  await settle();
  nb.detach(); untitled.letRead(); await nb.attach(untitled);
  const before = codes();
  lab.letRead();
  const lateResult = await late; await settle();
  const r1 = { before, after: codes(), late: lateResult, store: nb.store?.name ?? null, name: nb.meta?.name ?? null };
  // (2) a detach while a read is out: nothing shown when it comes back
  const slow = store("slow", "slow cell");
  const p2 = nb.attach(slow).then(() => "attached", (e) => (e?.navWon ? "navWon" : "error: " + e?.message));
  await settle(); nb.detach(); slow.letRead();
  const r2 = { late: await p2, after: codes(), store: nb.store?.name ?? null };
  // (3) an attach not overtaken: shown, its store kept
  const ok = store("ok", "x = 1"); ok.letRead();
  await nb.attach(ok);
  const r3 = { after: codes(), store: nb.store?.name ?? null };
  // (4) two File → New's at once, their stores a journal's: the first, overtaken, is let go (its writer lock), the
  //  second kept (review round 2)
  const journal = (name) => Object.assign(store(name, ""), { journaled: true, releases: 0, release() { this.releases++; return Promise.resolve(); } });
  const first = journal("first"), second = journal("second");
  const p4 = nb.attach(first).then(() => "attached", (e) => (e?.navWon ? "navWon" : "error: " + e?.message));
  await settle(); nb.detach(); second.letRead(); first.letRead();
  await nb.attach(second);
  const r4 = { late: await p4, first: first.releases, second: second.releases, store: nb.store?.name ?? null };
  // (5) the same journal's store attached again while its first attach is out (a takeover's reload): not let go
  const same = journal("same");
  const p5 = nb.attach(same).then(() => "attached", (e) => (e?.navWon ? "navWon" : "error: " + e?.message));
  await settle(); nb.detach(); const again = nb.attach(same); same.letRead();
  const r5 = { late: await p5, again: await again.then(() => "attached"), releases: same.releases, store: nb.store?.name ?? null };
  nb.destroy(); root.remove();
  return { r1, r2, r3, r4, r5 };
};
window.ready = true;
`;
try {
  writeFileSync(join(site, "entry.js"), `export { createNotebook } from ${J(join(here, "notebook.js"))};`);
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  writeFileSync(join(site, "page.js"), PAGE);
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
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
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params }));
  });
  const ev = async (expression, ms = 15000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  const r = await ev("window.run()", 30000);
  check(J(r?.r1?.before) === J([""]) && J(r?.r1?.after) === J([""]) && r?.r1?.store === "untitled", "a read overtaken by another notebook's attach (File → New): the new notebook stays shown with its store", r?.r1);
  check(r?.r1?.late === "navWon", "…and the overtaken attach rejects as superseded (navWon)", r?.r1?.late);
  check(r?.r2?.late === "navWon" && r?.r2?.store === null && !r?.r2?.after.includes("slow cell"), "a read overtaken by a detach: nothing shown, no store", r?.r2);
  check(J(r?.r3?.after) === J(["x = 1"]) && r?.r3?.store === "ok", "an attach not overtaken: shown, its store kept", r?.r3);
  check(r?.r4?.late === "navWon" && r?.r4?.first === 1 && r?.r4?.second === 0 && r?.r4?.store === "second", "two File → New's at once (a journal's stores): the overtaken one's store let go (its writer lock), the one shown kept", r?.r4);
  check(r?.r5?.late === "navWon" && r?.r5?.again === "attached" && r?.r5?.releases === 0 && r?.r5?.store === "same", "the same store attached again while its first attach is out: shown, never let go", r?.r5);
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
