// ci: web-runner order=193 runner=bun chrome
// An agent's branch's history and its review, with its cases in git-cases.js: one tab's rows, then the row
// that needs a second tab (a decision in one tab wakes a git_wait in another), in one Chrome profile.
//   CHROME=google-chrome bun web/workspace/test-workspace-git.mjs        (ONLY=loop,wait for some cases; SHOW=1 every check;
//   OLD_TREE=/path/to/an/older/checkout: the tab that commits while another frees history runs that version)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const site = mkdtempSync(join(tmpdir(), "sb-ws-git-site-"));
writeFileSync(join(site, "entry.ts"), [
  `export * from ${JSON.stringify(join(here, "index.ts"))};`,
  `export * from ${JSON.stringify(join(here, "git-branch.ts"))};`,
  `export * from ${JSON.stringify(join(here, "branch-rules.ts"))};`,
  `export * from ${JSON.stringify(join(here, "git-verbs.ts"))};`,
  `export * from ${JSON.stringify(join(here, "review-actions.ts"))};`,
  `export * from ${JSON.stringify(join(here, "branch-free.ts"))};`,
  `export { openBranchStore, refOf, objectId, HISTORY_CAP, FREE_TX } from ${JSON.stringify(join(here, "branch-store.ts"))};`,
  `export { PAGE_VERBS } from ${JSON.stringify(join(here, "verbs-page.ts"))};`,
  `export { VERBS } from ${JSON.stringify(join(here, "verbs.ts"))};`,
].join("\n"));
const built = await Bun.build({ entrypoints: [join(site, "entry.ts")], outdir: site, naming: "ws.js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
copyFileSync(join(here, "git-cases.js"), join(site, "cases.js"));
// (the second tab's page: the same cases on an older checkout's modules, when one is given)
const oldTree = process.env.OLD_TREE;
if (oldTree) {
  const old = join(oldTree, "web", "workspace");
  writeFileSync(join(site, "old-entry.ts"), ["index", "git-branch", "branch-rules", "git-verbs", "review-actions"].map((f) => `export * from ${JSON.stringify(join(old, f + ".ts"))};`)
    .concat(`export { openBranchStore, refOf, objectId, HISTORY_CAP } from ${JSON.stringify(join(old, "branch-store.ts"))};`).join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "old-entry.ts")], outdir: site, naming: "old-ws.js", target: "browser", format: "esm" });
  if (!b.success) { console.error(b.logs.join("\n")); process.exit(1); }
  writeFileSync(join(site, "old-cases.js"), readFileSync(join(here, "git-cases.js"), "utf8").replace("./ws.js", "./old-ws.js"));
  writeFileSync(join(site, "old.html"), `<!doctype html><meta charset="utf-8"><title>git test, older</title><script type="module">import { steps } from "./old-cases.js"; window.B = steps; window.ready = true;</script>`);
}
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>git test</title><script type="module">import { run, steps } from "./cases.js"; window.run = run; window.B = steps; window.ready = true;</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (!["/", "/ws.js", "/cases.js", ...(oldTree ? ["/old.html", "/old-ws.js", "/old-cases.js"] : [])].includes(p)) return new Response("not found", { status: 404 });
  return new Response(Bun.file(join(site, p === "/" ? "index.html" : p.slice(1))), { headers: { "content-type": p.endsWith(".js") ? "text/javascript" : "text/html" } });
} });
const url = `http://127.0.0.1:${server.port}/`;

let port = Number(process.env.CDP_PORT) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-ws-git-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); if (process.env.SHOW) console.log((ok ? "  ok   " : "  FAIL ") + what); };

/** A tab: opened on the test page, evaluated in, closed. */
async function tab(page = "") {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${url}${page}`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") fails.push("page error: " + (m.params.exceptionDetails?.exception?.description ?? JSON.stringify(m.params.exceptionDetails)).slice(0, 500));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 2000)); return r.result?.value; };
  await send("Runtime.enable");
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  const B = (f, ...args) => ev(`window.B.${f}(${args.map((a) => JSON.stringify(a)).join(",")})`);
  const close = async () => { try { ws.close(); } catch {} await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`); await sleep(300); };
  return { ev, B, close };
}

let code = 1;
try {
  if (!port) port = await devtoolsPort(profile);
  for (let i = 0; i < 300; i++) { try { await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch {} await sleep(100); }
  if (!process.env.ONLY_TABS) {
    const one = await tab();
    const results = await one.ev(`window.run(${process.env.ONLY ? JSON.stringify(process.env.ONLY.split(",")) : "undefined"}, ${JSON.stringify((process.env.SKIP ?? "").split(",").filter(Boolean))})`);
    for (const [ok, what] of results) { if (/^\(\w+: \d+ ms\)$/.test(what)) { console.log("  " + what); continue; } check(ok, what); }
    await one.close();
  }
  if (!process.env.ONLY) {
    // (ENGINE E4, the other tab: a git_wait in tab A, the person's decision in tab B; A wakes, through the channel)
    const a = await tab(), b = await tab();
    await a.B("open", "x1"); await a.B("seed");
    await b.B("open", "x1");
    await a.B("wait");
    await sleep(300);
    check((await a.B("waited")) === null, "tab A waits");
    await b.B("decide");
    let got = null;
    for (let i = 0; i < 80 && !got; i++) { got = await a.B("waited"); if (!got) await sleep(25); }
    check(got?.decided === true && got.status === "accepted", `a decision in tab B wakes tab A's git_wait: ${JSON.stringify(got)}`);
    await a.close(); await b.close();
    // (50,000 bytes of text, and the notebook's whole document beside it)
    const all50 = (r) => r?.bytes >= 50_000 && r.bytes < 50_600;
    // (room made in one tab while the other commits: the bytes committed are the very ones about to be deleted)
    const f = await tab(), c = await tab(oldTree ? "old.html" : "");
    if (oldTree) console.log("  (the committing tab: the version in OLD_TREE)");
    await f.B("open", "x2"); await f.B("seedFree"); await c.B("open", "x2");
    await f.B("freePaused", "collected");
    check(await f.B("until", "reached"), "tab A has collected what is in use, and is about to delete");
    await c.B("commitSame");
    await sleep(700);
    check((await c.B("committed")) === null, "tab B's commit waits for it");
    await f.B("resume");
    const freed = await f.B("freedResult");
    check(all50(freed), `the removed branch's bytes went (${JSON.stringify(freed)})`);
    const done = await c.B("commitResult");
    check(!!done.commit && (await f.B("readsBack", done.commit)) === true, `then tab B commits those same bytes, and they are there, read by tab A (${JSON.stringify(done)})`);
    // (the other way round: a commit under way in tab B, paused where its objects are written and its ref not moved)
    await c.B("commitPaused");
    check(await c.B("until", "reached"), "tab B's commit is under way");
    const before = await f.B("snapshot"), busy = await f.B("freeNow");
    check(busy.bytes === 0 && busy.why === "busy" && (await f.B("snapshot")) === before, `tab A deletes nothing, and doesn't wait (${JSON.stringify(busy)})`);
    await c.B("resume");
    const two = await c.B("commitResult");
    check(!!two.commit && (await f.B("readsBack", two.commit)) === true, `the commit is whole (${JSON.stringify(two)})`);
    await c.close(); await f.close();
    // (a tab closed at each step: all of it is there still, and the next one does it)
    for (const at of ["locked", "collected", "deleting"]) {
      const a = await tab(), b = await tab();
      await a.B("open", "cut-" + at); await a.B("seedFree"); await b.B("open", "cut-" + at);
      const was = await b.B("snapshot");
      await a.B("freePaused", at);
      if (at === "deleting") await sleep(1500); else check(await a.B("until", "reached"), `${at}: reached`);
      await a.close();
      let now = null;
      for (let i = 0; i < 100 && now !== was; i++) { now = await b.B("snapshot"); if (now !== was) await sleep(50); }
      check(now === was, `the tab closed while freeing (${at}): the history is exactly as it was`);
      let r = null;
      for (let i = 0; i < 100 && !r?.bytes; i++) { r = await b.B("freeNow"); if (!r.bytes) await sleep(50); }
      check(all50(r) && (await b.B("snapshot")) !== was, `and the next one frees it (${JSON.stringify(r)})`);
      await b.close();
    }
  }
  if (fails.length) console.error(`FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  "));
  else { console.log(`ok: an agent's branch's history and review, ${checks} checks`); code = 0; }
} finally {
  chrome.kill();
  server.stop(true);
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(site, { recursive: true, force: true });
}
process.exit(code);
