// ci: web-runner order=614 runner=bun chrome
// S6: an agent's change kept in history, attributed, over a real workspace (api.ts, IndexedDB in Chromium), two tabs:
//   1. a plain file: the state before the agent's write (unless the latest version already holds it) and its result,
//      each a version with the author (its label, this browser, the person), in the write's own transaction;
//   2. a notebook: the same in its TimeTravel (the patches' meta), through the agents' hook (agent-history.ts);
//   3. two tabs: the other tab's open TimeTravel lists them, attributed; its own edit after is the person's;
//   4. old rows and a malformed author (as a server could send): read as before, shown with no attribution;
//   5. a change too large to sync with its author: refused, nothing written;
//   6. the file tools: every write in this browser carries the author; without one nothing is written.
//   7. a result's version missed (the write made, TimeTravel refusing it then): the person told on the turn; the lone
//      "before" labelled as a change whose result has no version; the notebook's next open records it as the agent's.
//   8. a change made again is kept each time (another agent's, or A to B to A to B); a notebook from before cell ids
//      kept whole; a reused name's state before credited to its own file's writer; a state before past the age bound kept.
//   9. an agent connected by a pairing code: its notebook writes kept with its name; the rest written as before.
// Refused writes (a stale revision, no TimeTravel, a plain view's author, a malformed one) keep nothing.
//   CHROME=google-chrome bun web/workspace/test-agent-history.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = mkdtempSync(join(tmpdir(), "sb-agent-history-"));
const built = await Bun.build({ entrypoints: [join(here, "test-agent-history.page.ts")], outdir: out, naming: "page.js", target: "browser", format: "esm", define: { __SB_TEST_HOOKS__: "true" } });
if (!built.success) { console.error(built.logs.join("\n")); process.exit(1); }
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>agent history test</title>
<script type="module">
import * as T from "/page.js";
window.T = T; window.ready = true;
</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/") return new Response(readFileSync(join(out, "index.html")), { headers: { "content-type": "text/html" } });
  if (p === "/page.js") return new Response(readFileSync(join(out, "page.js")), { headers: { "content-type": "text/javascript" } });
  return new Response("not found", { status: 404 });
} });
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-agent-history-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
setTimeout(() => { console.error("FAIL: the suite didn't end in 120 s"); try { chrome.kill("SIGKILL"); } catch {} process.exit(1); }, 120_000).unref();
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
try {
  if (!port) port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((x) => x.type === "page")) break; } catch {} await sleep(100); }
  const page = targets?.find((x) => x.type === "page");
  if (!page) throw new Error("Chrome showed no page in 30 s");
  // (a tab: its own socket, evaluate in it; the first is Chrome's page, the second made beside it (two tabs, one profile))
  const tab = async (wsUrl) => {
    const ws = new WebSocket(wsUrl);
    await new Promise((ok, no) => { const t = setTimeout(() => no(new Error("socket didn't open")), 10000); ws.onopen = () => { clearTimeout(t); ok(); }; });
    let n = 0;
    const waiting = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
    const send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; const t = setTimeout(() => { waiting.delete(id); no(new Error(method + " timed out")); }, 60000); waiting.set(id, (v) => { clearTimeout(t); ok(v); }); ws.send(JSON.stringify({ id, method, params })); });
    const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 900)); return r?.result?.value; };
    await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
    for (let i = 0; i < 300 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(100);
    return { ev, send, close: () => ws.close() };
  };
  const A = await tab(page.webSocketDebuggerUrl);
  const made = await A.send("Target.createTarget", { url: "about:blank" });
  let second;
  for (let i = 0; i < 100 && !second; i++) { second = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.id === made.targetId); if (!second) await sleep(100); }
  const B = await tab(second.webSocketDebuggerUrl);
  // (each tab's setup: its workspace (the default one, shared by the tabs), its location, TimeTravel's database)
  const setup = `(async () => {
    window.enc = new TextEncoder(); window.dec = new TextDecoder();
    window.w = await T.Workspace.open();
    window.loc = T.browserLocation(w);
    window.hdb = await T.openHistoryDb();
    window.author = T.authorOf({ kind: "agent", actor: "agent:qwen-test", label: "Qwen Test", place: "this browser", person: "Ada" });
    window.by = { author };
    window.versionsOf = async (ref) => { const h = await new T.NotebookHistory(new T.IdbPatchStore(hdb, ref)).init(); const v = h.versions().map((x) => ({ meta: h.metaOf(x.time), cells: h.docAt(x.time).cells.map((c) => c.code) })); h.close(); return v; };
    window.refOf = async (p) => (await w.stat(p)).ref;
    return true;
  })()`;
  await A.ev(setup);
  await B.ev(setup);

  // ---- 1. a plain file: the state before (not already the latest version) and the result, each with the author
  const f = await A.ev(`(async () => {
    const r = {};
    await w.create("/p.txt", { content: enc.encode("v1") });
    const rd = await loc.read("/p.txt");
    const wr = await loc.writeIfUnchanged("/p.txt", enc.encode("v2"), rd.sha256, by);
    const vs = await w.history("/p.txt");
    r.first = vs.map((v) => [v.step ?? null, v.author?.label ?? null, v.by]);
    r.firstBytes = await Promise.all(vs.map(async (v, i) => dec.decode(await w.version("/p.txt", i))));
    r.ok = wr.ok === true;
    // (a second agent write: the state before it is its first one's result, already the latest version: not kept again)
    const rd2 = await loc.read("/p.txt");
    await loc.writeIfUnchanged("/p.txt", enc.encode("v3"), rd2.sha256, by);
    r.second = (await w.history("/p.txt")).map((v) => v.step ?? null);
    // (the person writes (no author): the version kept as ever, no author on it)
    const rd3 = await w.read("/p.txt");
    await w.write("/p.txt", enc.encode("v4"), { base: rd3.rev });
    r.person = (await w.history("/p.txt")).slice(-1).map((v) => [v.step ?? null, v.by]);
    // (the agent again: the person's v4 isn't a version yet, so it is kept as the state before)
    const rd4 = await loc.read("/p.txt");
    await loc.writeIfUnchanged("/p.txt", enc.encode("v5"), rd4.sha256, by);
    r.third = (await w.history("/p.txt")).slice(-2).map((v) => [v.step ?? null, v.by]);
    r.ops = (await w.ops(0)).filter((o) => o.path === "/p.txt").map((o) => o.by);
    // (the views' words, and the text-only rule)
    r.text = T.stepText(author, "before") + " | " + T.stepText(author, "after");
    // (a refused write keeps nothing: a stale revision; an author from a plain view; an author that isn't one)
    const n0 = (await w.history("/p.txt")).length;
    const stale = await loc.writeIfUnchanged("/p.txt", enc.encode("x"), rd.sha256, by);
    r.stale = !!stale.conflict;
    let plain = ""; try { await w.write("/p.txt", enc.encode("x"), { author }); } catch (e) { plain = e.code; }
    r.plain = plain;
    let badAuthor = ""; try { w.asAgent({ ...author, label: "evil‮" }); } catch (e) { badAuthor = e.code; }
    r.badAuthor = badAuthor;
    r.refusedKept = (await w.history("/p.txt")).length - n0;
    r.content = dec.decode((await w.read("/p.txt")).content);
    // (a board, in a page without boards' TimeTravel (BOARD_HISTORY_HOOK unset): refused; kept, in the real page: test-om-files-page.mjs)
    await w.create("/b.board.json", { content: { nodes: [{ id: "n", text: "mine" }] } });
    const br = await loc.read("/b.board.json");
    let bcode = ""; try { await loc.writeIfUnchanged("/b.board.json", enc.encode(JSON.stringify({ nodes: [] })), br.sha256, by); } catch (e) { bcode = e.code; }
    r.board = { code: bcode, same: (await loc.read("/b.board.json")).sha256 === br.sha256 };
    r.mimic = T.stepText({ ...author, label: 'X"; an agent on host lab (0123), for Ada; "', person: "Bo" }, "after");
    return r;
  })()`);
  check(f.ok && JSON.stringify(f.first) === JSON.stringify([["before", "Qwen Test", "person"], ["after", "Qwen Test", "agent:qwen-test"]]), "a plain file: the state before the agent's write (credited to whoever wrote it) and its result kept as versions, both with its author: " + JSON.stringify(f.first));
  check(JSON.stringify(f.firstBytes) === JSON.stringify(["v1", "v2"]), "a plain file: the before version holds the old bytes, the after one the agent's: " + JSON.stringify(f.firstBytes));
  check(JSON.stringify(f.second) === JSON.stringify(["before", "after", "after"]), "a second agent write: its before is already the latest version (the first's result), so only its result is kept: " + JSON.stringify(f.second));
  check(JSON.stringify(f.person) === JSON.stringify([["after", "agent:qwen-test"]]), "a person's write after the agent's: the bytes it replaces are already the latest version (the agent's result), not kept twice: " + JSON.stringify(f.person));
  check(JSON.stringify(f.third) === JSON.stringify([["before", "person"], ["after", "agent:qwen-test"]]), "an agent write after the person's: the person's bytes kept as the state before it, credited to the person: " + JSON.stringify(f.third));
  check(f.text === "before the change by “Qwen Test”, an agent in this browser, for Ada | changed by “Qwen Test”, an agent in this browser, for Ada", "the views' words, the label in quotes: " + f.text);
  check(f.board.code === "storage" && f.board.same, "an agent's write to a board where its versions can't be kept is refused, the board unchanged: " + JSON.stringify(f.board));
  check(f.mimic === "changed by “X'; an agent on host lab (0123), for Ada; '”, an agent in this browser, for Bo", "a label written to look like the place: quoted, its own quotes made apostrophes: " + f.mimic);
  check(f.stale && f.plain === "invalid" && f.badAuthor === "invalid" && f.refusedKept === 0 && f.content === "v5", "refused writes (a stale revision, an author from a plain view, an author that isn't one) keep no version and write nothing: " + JSON.stringify({ stale: f.stale, plain: f.plain, bad: f.badAuthor, kept: f.refusedKept, content: f.content }));

  // ---- 2. a notebook (the classic way): its TimeTravel keeps the state before and the result, with the author
  const nbDoc = (codes) => ({ cells: codes.map((c) => ({ cell_type: "code", source: c, metadata: {}, outputs: [], execution_count: null })), metadata: {}, nbformat: 4, nbformat_minor: 5 });
  const nb = await A.ev(`(async () => {
    const r = {};
    // (no hook: an agent's write of a notebook is refused, nothing written, nothing kept)
    await w.create("/n.ipynb", { content: ${JSON.stringify(nbDoc(["a = 1"]))} });
    const ref = await refOf("/n.ipynb");
    const rd0 = await loc.read("/n.ipynb");
    const doc0 = JSON.parse(dec.decode(rd0.bytes));
    let noHook = ""; try { await loc.writeIfUnchanged("/n.ipynb", enc.encode(JSON.stringify({ ...doc0, cells: [{ ...doc0.cells[0], code: "a = 0" }] })), rd0.sha256, by); } catch (e) { noHook = e.code; }
    r.noHook = noHook;
    r.noHookVersions = (await versionsOf(ref)).length;
    r.noHookCells = (await w.read("/n.ipynb")).content.cells.map((c) => c.code);
    window.hook = T.installAgentHistory({ load: async () => T, db: async () => hdb, IdbPatchStore: T.IdbPatchStore });
    // (the agent's edit: the notebook as it was, then its result, two versions with the author)
    const rd = await loc.read("/n.ipynb");
    const doc = JSON.parse(dec.decode(rd.bytes));
    const wr = await loc.writeIfUnchanged("/n.ipynb", enc.encode(JSON.stringify({ ...doc, cells: [{ ...doc.cells[0], code: "a = 2" }] })), rd.sha256, by);
    r.ok = wr.ok === true && !wr.late;
    r.late = wr.late ?? null;
    r.versions = await versionsOf(ref);
    // (again: its before is the latest version already: only its result)
    const rd2 = await loc.read("/n.ipynb");
    const doc2 = JSON.parse(dec.decode(rd2.bytes));
    await loc.writeIfUnchanged("/n.ipynb", enc.encode(JSON.stringify({ ...doc2, cells: [{ ...doc2.cells[0], code: "a = 3" }] })), rd2.sha256, by);
    r.again = (await versionsOf(ref)).map((v) => [v.meta?.step ?? null, v.cells.join("|")]);
    // (refused: a stale revision keeps nothing)
    const n0 = (await versionsOf(ref)).length;
    const stale = await loc.writeIfUnchanged("/n.ipynb", enc.encode(JSON.stringify({ ...doc2, cells: [{ ...doc2.cells[0], code: "stale" }] })), rd.sha256, by);
    r.stale = !!stale.conflict && (await versionsOf(ref)).length === n0;
    window.nbRef = ref;
    return r;
  })()`);
  check(nb.noHook === "storage" && nb.noHookVersions === 0 && JSON.stringify(nb.noHookCells) === JSON.stringify(["a = 1"]), "a notebook with no TimeTravel for the agent's write: refused, nothing written, nothing kept: " + JSON.stringify({ code: nb.noHook, versions: nb.noHookVersions, cells: nb.noHookCells }));
  check(nb.ok, "a notebook's agent write: written, nothing missed: " + JSON.stringify(nb.late));
  check(nb.versions.length === 2 && nb.versions[0].meta?.step === "before" && nb.versions[1].meta?.step === "after" && nb.versions.every((v) => v.meta?.author?.label === "Qwen Test" && v.meta?.author?.person === "Ada" && v.meta?.author?.place === "this browser") && nb.versions[0].cells[0] === "a = 1" && nb.versions[1].cells[0] === "a = 2", "a notebook: TimeTravel lists the state before (a = 1) and the agent's result (a = 2), both attributed: " + JSON.stringify(nb.versions));
  check(JSON.stringify(nb.again) === JSON.stringify([["before", "a = 1"], ["after", "a = 2"], ["after", "a = 3"]]), "a second agent edit of the notebook: only its result kept (its before is the latest version): " + JSON.stringify(nb.again));
  check(nb.stale, "a notebook's refused write (a stale revision) keeps no version");
  // (the store's own outcome for the version (stores.js appended): refused once queued, the write refused, nothing
  // written and nothing said kept)
  const outcome = await A.ev(`(async () => {
    class Refusing extends T.IdbPatchStore { appended(t) { return super.appended(t).then((o) => (window.refuseAppends ? { refused: "refused for the test" } : o)); } }
    T.installAgentHistory({ load: async () => T, db: async () => hdb, IdbPatchStore: Refusing });
    await w.create("/out.ipynb", { content: ${JSON.stringify(nbDoc(["o = 1"]))} });
    const rd = await loc.read("/out.ipynb");
    const doc = JSON.parse(dec.decode(rd.bytes));
    window.refuseAppends = true;
    let code = "", msg = "";
    try { await loc.writeIfUnchanged("/out.ipynb", enc.encode(JSON.stringify({ ...doc, cells: [{ ...doc.cells[0], code: "o = 2" }] })), rd.sha256, by); } catch (e) { code = e.code; msg = e.message; }
    window.refuseAppends = false;
    window.hook = T.installAgentHistory({ load: async () => T, db: async () => hdb, IdbPatchStore: T.IdbPatchStore });
    return { code, msg, cells: (await w.read("/out.ipynb")).content.cells.map((c) => c.code) };
  })()`);
  check(outcome.code === "storage" && /refused for the test/.test(outcome.msg) && JSON.stringify(outcome.cells) === JSON.stringify(["o = 1"]), "TimeTravel's store refusing the version once queued (its append's outcome): the agent's write refused, said why, nothing written: " + JSON.stringify(outcome));

  // ---- 3. two tabs: B has the notebook's history open (as a page showing it); A's agent writes; B lists both, attributed;
  // B's own edit after is the person's (no author)
  await B.ev(`(async () => { window.hb = await new T.NotebookHistory(new T.IdbPatchStore(hdb, ${JSON.stringify(nb.ref ?? "")} || await refOf("/n.ipynb"))).init(); return true; })()`);
  const n2 = await A.ev(`(async () => {
    const rd = await loc.read("/n.ipynb");
    const doc = JSON.parse(dec.decode(rd.bytes));
    const wr = await loc.writeIfUnchanged("/n.ipynb", enc.encode(JSON.stringify({ ...doc, cells: [{ ...doc.cells[0], code: "a = 4" }] })), rd.sha256, by);
    return wr.ok === true;
  })()`);
  let seen = null;
  for (let i = 0; i < 50; i++) {
    seen = await B.ev(`hb.versions().map((v) => [hb.metaOf(v.time)?.step ?? null, hb.metaOf(v.time)?.author?.label ?? null, hb.docAt(v.time).cells[0]?.code])`);
    if (seen.length >= 4) break;
    await sleep(100);
  }
  check(n2 && seen.length === 4 && JSON.stringify(seen[3]) === JSON.stringify(["after", "Qwen Test", "a = 4"]), "two tabs: the other tab's open TimeTravel lists the agent's result, attributed, as it is kept: " + JSON.stringify(seen));
  const bEdit = await B.ev(`(async () => {
    const head = hb.docAt(hb.head());
    hb.record({ ...head, cells: [{ ...head.cells[0], code: "a = 5" }] }, head);
    await hb.store.appending;
    const vs = hb.versions();
    const last = vs[vs.length - 1];
    return [hb.metaOf(last.time), hb.docAt(last.time).cells[0].code, vs.length];
  })()`);
  check(bEdit[0] === null && bEdit[1] === "a = 5" && bEdit[2] === 5, "two tabs: the person's edit after the agent's is a version of its own, with no author: " + JSON.stringify(bEdit));
  // (a history in tab B opened before A's next change, which it may not have merged yet: the state before another
  // change, the same as A's result (the latest version stored), isn't kept again)
  await B.ev(`(async () => { window.hs = await new T.NotebookHistory(new T.IdbPatchStore(hdb, await refOf("/n.ipynb"))).init(); return true; })()`);
  await A.ev(`(async () => { const rd = await loc.read("/n.ipynb"); const doc = JSON.parse(dec.decode(rd.bytes)); return (await loc.writeIfUnchanged("/n.ipynb", enc.encode(JSON.stringify({ ...doc, cells: [{ ...doc.cells[0], code: "a = 6" }] })), rd.sha256, by)).ok; })()`);
  const stale = await B.ev(`(async () => {
    const ref = await refOf("/n.ipynb");
    const n0 = (await versionsOf(ref)).length;
    const got = await hs.keep((await w.read("/n.ipynb")).content, { author, step: "before" });
    await hs.store.appending;
    const n1 = (await versionsOf(ref)).length;
    hs.close();
    return { got, n0, n1 };
  })()`);
  check(stale.got === null && stale.n1 === stale.n0, "two tabs: the state before a change, the same as the latest version stored (another tab's, not yet merged here), isn't kept again: " + JSON.stringify(stale));
  await B.ev(`hb.close(), true`);

  // ---- 4. old rows, and a pulled author that isn't one: read as before, shown with no attribution, never dropped
  const old = await A.ev(`(async () => {
    const r = {};
    r.noAuthor = T.stepText(undefined, undefined);
    r.badLabel = T.stepText({ kind: "agent", actor: "agent:x", label: "evil‮right", place: "this browser", person: null }, "after");
    r.extraKey = T.stepText({ kind: "agent", actor: "agent:x", label: "x", place: "this browser", person: null, verified: true }, "after");
    r.badHost = T.stepText({ kind: "agent", actor: "agent:x", label: "x", place: { host: "lite", fingerprint: "zz" }, person: null }, "after");
    r.host = T.stepText({ kind: "agent", actor: "agent:x", label: "Claude", place: { host: "lite", fingerprint: "0123456789abcdef0123" }, person: "Ada" }, "after");
    // (a version stored with a malformed author: listed, its meta as stored, the views' words none)
    const h = await new T.NotebookHistory(new T.IdbPatchStore(hdb, "s6-pulled-test")).init();
    const t0 = h.commit(h.mergedWith({ cells: [{ id: "c1", type: "code", code: "x" }] }, h.docOfHead()), { author: { kind: "agent", actor: "agent:x", label: "a​b", place: "this browser", person: null }, step: "after" });
    await h.store.appending;
    r.listed = h.versions().length === 1;
    r.malformedShown = T.stepText(h.metaOf(h.head()).author, h.metaOf(h.head()).step);
    h.close();
    // (old Version rows, kept before S6: no author, no step)
    r.oldRows = (await w.history("/p.txt")).filter((v) => !v.author).every((v) => typeof v.by === "string");
    return r;
  })()`);
  check(old.noAuthor === null && old.badLabel === null && old.extraKey === null && old.badHost === null, "an author that isn't one (none, a bidi override in its label, a key more, a host's fingerprint not hex): no attribution: " + JSON.stringify(old));
  check(old.host === "changed by “Claude”, an agent on host lite (0123456789ab), for Ada", "a host's agent: the signing note's form: " + old.host);
  check(old.listed && old.malformedShown === null && old.oldRows, "a version with a malformed author (as one pulled from a server could be) is listed, shown with no attribution; old rows read as before: " + JSON.stringify(old));

  // ---- 5. too large to sync with its author: refused, nothing written; the bound under a sealed patch's
  const big = await A.ev(`(async () => {
    const r = { bound: T.AUTHORED_PAYLOAD_MAX <= T.PATCH_PAYLOAD_MAX };
    await w.create("/big.ipynb", { content: ${JSON.stringify(nbDoc(["small"]))} });
    const ref = await refOf("/big.ipynb");
    const rd = await loc.read("/big.ipynb");
    const doc = JSON.parse(dec.decode(rd.bytes));
    const huge = "x".repeat(T.AUTHORED_PAYLOAD_MAX);
    const wr = await loc.writeIfUnchanged("/big.ipynb", enc.encode(JSON.stringify({ ...doc, cells: [{ ...doc.cells[0], code: huge }] })), rd.sha256, by);
    r.ok = wr.ok === true && !wr.late;
    // (kept with this browser's TimeTravel, which isn't synced: no sealed patch's bound; the holder's (synced) is
    // checked by test-notebook-write-journal.mjs)
    r.versions = (await versionsOf(ref)).map((v) => v.meta?.step ?? null);
    r.cells = (await w.read("/big.ipynb")).content.cells.map((c) => c.code.length);
    r.tooLarge = T.authoredTooLarge({ time: "", parents: [], patch: huge, meta: { author } });
    return r;
  })()`);
  check(big.bound, "the authored patch bound is under a sealed patch's payload bound");
  check(big.ok && big.cells[0] > 200000 && JSON.stringify(big.versions) === JSON.stringify(["before", "after"]) && big.tooLarge, "a large change to a notebook this browser's TimeTravel keeps (not synced): written, before and after kept; the sync bound is the synced path's: " + JSON.stringify(big));

  // ---- 7. a result's version missed (the write made, TimeTravel refusing its version then): the person told on the
  // turn; the lone "before" labelled as a change with no result kept; the next open records the result as the agent's
  const miss = await A.ev(`(async () => {
    const r = {};
    await w.create("/m.ipynb", { content: ${JSON.stringify(nbDoc(["m = 1"]))} });
    const ref = await refOf("/m.ipynb");
    // (this tab's hook, its "after" refused once)
    const open = T.NB_HISTORY_HOOK.open;
    T.NB_HISTORY_HOOK.open = async (id) => { const h = await open(id); return { ...h, keep: (doc, meta) => (meta.step === "after" ? Promise.reject(new Error("refused for the test")) : h.keep(doc, meta)) }; };
    const told = [];
    const t = T.fileTools({ locations: () => [loc], author: () => author, missed: (shown, why) => told.push(T.missedNotice(shown) + " | " + why) });
    const rd = await t.call("read", { path: "browser:/m.ipynb" });
    const rev = /revision (sha256:[0-9a-f]+)/.exec(rd.text)?.[1];
    const ed = await t.call("edit", { path: "browser:/m.ipynb", old_string: "m = 1", new_string: "m = 2", expected_revision: rev });
    T.NB_HISTORY_HOOK.open = open;
    r.answer = ed.text;
    r.told = told;
    r.cells = (await w.read("/m.ipynb")).content.cells.map((c) => c.code);
    const metas = (await versionsOf(ref)).map((v) => v.meta);
    r.steps = metas.map((m) => m?.step ?? null);
    r.lone = T.versionLine(metas, 0);
    // (the next open: its version of the notebook as stored, recognised, recorded as the agent's)
    const h = await new T.NotebookHistory(new T.IdbPatchStore(hdb, ref)).init();
    const doc = (await w.read("/m.ipynb")).content;
    h.record(doc, h.docOfHead(), T.takeMissed(ref, h.missedKey(doc)) ?? undefined);
    await h.store.appending;
    const all = h.versions().map((v) => h.metaOf(v.time));
    r.after = all.map((m) => m?.step ?? null);
    r.lines = all.map((m, i) => T.versionLine(all, i));
    r.noteGone = T.takeMissed(ref, h.missedKey(doc)) === null;
    h.close();
    // (a note for another state of the notebook (the person typed since): not taken as the agent's)
    localStorage.setItem("sb-agent-missed:" + ref, JSON.stringify({ key: "other", author }));
    r.otherKey = T.takeMissed(ref, "mine") === null && localStorage.getItem("sb-agent-missed:" + ref) === null;
    return r;
  })()`);
  check(JSON.stringify(miss.cells) === JSON.stringify(["m = 2"]) && /Note: TimeTravel didn't keep this change as its own version/.test(miss.answer), "a missed result's version: the write stands, and the agent is told: " + miss.answer);
  check(miss.told.length === 1 && miss.told[0].startsWith("⚠ The change to `browser:/m.ipynb` was made, but TimeTravel didn't keep a version of its result; the state before it is there."), "a missed result's version: the person is told on the agent's turn: " + JSON.stringify(miss.told));
  check(JSON.stringify(miss.steps) === JSON.stringify(["before"]) && /^before a change by “Qwen Test”, an agent in this browser, for Ada; TimeTravel has no version of its result/.test(miss.lone ?? ""), "a lone \"before\" (no result of its change kept): labelled so: " + JSON.stringify(miss));
  check(JSON.stringify(miss.after) === JSON.stringify(["before", "after"]) && miss.lines[0] === "before the change by “Qwen Test”, an agent in this browser, for Ada" && miss.lines[1] === "changed by “Qwen Test”, an agent in this browser, for Ada" && miss.noteGone, "the next open records the missed result as the agent's version, and the before is then whole: " + JSON.stringify(miss.lines));
  // (the same with Windows line endings in another cell: the page reads them as "\n", and the result is still
  // recognised as the agent's)
  const crlf = await A.ev(`(async () => {
    await w.create("/crlf.ipynb", { content: ${JSON.stringify(nbDoc(["x = 1", "y = 1\r\nz = 2"]))} });
    const ref = await refOf("/crlf.ipynb");
    const open = T.NB_HISTORY_HOOK.open;
    T.NB_HISTORY_HOOK.open = async (id) => { const h = await open(id); return { ...h, keep: (doc, meta) => (meta.step === "after" ? Promise.reject(new Error("refused for the test")) : h.keep(doc, meta)) }; };
    const rd = await loc.read("/crlf.ipynb");
    const doc0 = JSON.parse(dec.decode(rd.bytes));
    await loc.writeIfUnchanged("/crlf.ipynb", enc.encode(JSON.stringify({ ...doc0, cells: doc0.cells.map((c) => (c.code === "x = 1" ? { ...c, code: "x = 2" } : c)) })), rd.sha256, by);
    T.NB_HISTORY_HOOK.open = open;
    const stored = (await w.read("/crlf.ipynb")).content;
    const shown = { ...stored, cells: stored.cells.map((c) => ({ ...c, code: c.code.replace(/\\r\\n?/g, "\\n") })) };
    const h = await new T.NotebookHistory(new T.IdbPatchStore(hdb, ref)).init();
    h.record(shown, h.docOfHead(), T.takeMissed(ref, h.missedKey(shown)) ?? undefined);
    await h.store.appending;
    const all = h.versions().map((v) => h.metaOf(v.time));
    h.close();
    return { crlfStored: stored.cells.some((c) => /\\r/.test(c.metadata?.sagebrush_source?.[0])), steps: all.map((m) => [m?.step ?? null, m?.author?.label ?? null]) };
  })()`);
  check(crlf.crlfStored && JSON.stringify(crlf.steps) === JSON.stringify([["before", "Qwen Test"], ["after", "Qwen Test"]]), "a missed result with Windows line endings elsewhere in the notebook: the next open still records it as the agent's: " + JSON.stringify(crlf));
  const escKeys = await A.ev(`(async () => {
    const h = await new T.NotebookHistory(new T.IdbPatchStore(hdb, "s6b-esc-test")).init();
    const d = (code) => ({ cells: [{ id: "c1", type: "code", code }] });
    const r = { crlf: h.missedKey(d("a\\r\\nb")) === h.missedKey(d("a\\nb")), escapes: h.missedKey(d('sep = "\\\\r"')) === h.missedKey(d('sep = "\\\\n"')), exact: h.versionKey(d("a\\r\\nb")) === h.versionKey(d("a\\nb")) };
    h.close();
    return r;
  })()`);
  check(escKeys.crlf && !escKeys.escapes && !escKeys.exact, "a missed result's key reads CRLF as LF, and only that: sources differing in escape sequences stay distinct, and the content key is exact: " + JSON.stringify(escKeys));
  check(miss.otherKey, "a missed-result note for another state of the notebook isn't taken as the agent's, and is let go");
  const lines = await A.ev(`(() => {
    const a = author, b = { ...author, actor: "agent:other", label: "Other" };
    const M = (au, step) => ({ author: au, step });
    return [
      T.versionLine([M(a, "before"), null, M(a, "after")], 0),
      T.versionLine([M(a, "before"), M(b, "after"), M(a, "before"), M(a, "after")], 0),
      T.versionLine([M(a, "before"), M(a, "after")], 1),
      T.versionLine([null], 0),
    ];
  })()`);
  check(/^before the change by “Qwen Test”/.test(lines[0]) && /has no version of its result/.test(lines[1]) && /^changed by “Qwen Test”/.test(lines[2]) && lines[3] === null, "a \"before\" is whole when its author's \"after\" follows (another's version between is fine); lone when that author's next is another \"before\": " + JSON.stringify(lines));

  // ---- 8. a change made again is kept each time; a migrated notebook's cells kept whole; a file's writer by its
  // identity; a plain file's state before not lost to the age bound
  const again = await A.ev(`(async () => {
    const r = {};
    const other = T.authorOf({ ...author, actor: "agent:other", label: "Other" });
    const edit = async (au, from, to) => { const rd = await loc.read("/again.ipynb"); const doc = JSON.parse(dec.decode(rd.bytes)); return (await loc.writeIfUnchanged("/again.ipynb", enc.encode(JSON.stringify({ ...doc, cells: [{ ...doc.cells[0], code: to }] })), rd.sha256, { author: au })).ok; };
    await w.create("/again.ipynb", { content: ${JSON.stringify(nbDoc(["value = 1"]))} });
    const ref = await refOf("/again.ipynb");
    await edit(author, "value = 1", "value = 2");
    // (the person puts it back, by a workspace write: no version of that)
    const rd = await w.read("/again.ipynb");
    await w.write("/again.ipynb", { ...rd.content, cells: [{ ...rd.content.cells[0], code: "value = 1" }] }, { base: rd.rev });
    await edit(other, "value = 1", "value = 2");
    r.repeat = (await versionsOf(ref)).map((v) => [v.meta?.step ?? null, v.meta?.author?.label ?? null, v.cells[0]]);
    // (the same agent, A to B, back to A, to B again: each change kept)
    await edit(author, "value = 2", "value = 1");
    await edit(author, "value = 1", "value = 2");
    r.aba = (await versionsOf(ref)).slice(4).map((v) => [v.meta?.step ?? null, v.cells[0]]);
    // (sources that differ only in their escape sequences: distinct, each kept)
    await w.create("/esc.ipynb", { content: ${JSON.stringify(nbDoc(['sep = " "']))} });
    const eref = await refOf("/esc.ipynb");
    const eedit = async (to) => { const rd = await loc.read("/esc.ipynb"); const doc = JSON.parse(dec.decode(rd.bytes)); return (await loc.writeIfUnchanged("/esc.ipynb", enc.encode(JSON.stringify({ ...doc, cells: [{ ...doc.cells[0], code: to }] })), rd.sha256, by)).ok; };
    await eedit('sep = "\\\\r"');
    const er = await w.read("/esc.ipynb");
    await w.write("/esc.ipynb", { ...er.content, cells: [{ ...er.content.cells[0], code: 'sep = "\\\\n"' }] }, { base: er.rev });
    await eedit('sep = "\\\\r"');
    r.esc = (await versionsOf(eref)).map((v) => [v.meta?.step ?? null, v.cells[0]]);
    // (a notebook from before cell ids: its record's cells have none)
    await w.create("/mig.ipynb", { content: ${JSON.stringify(nbDoc(["one", "two", "three"]))} });
    const mref = await refOf("/mig.ipynb");
    const db = await new Promise((ok) => { const q = indexedDB.open("sagebrush"); q.onsuccess = () => ok(q.result); });
    await new Promise((ok) => { const t = db.transaction("notebooks", "readwrite"), st = t.objectStore("notebooks"), g = st.get(mref); g.onsuccess = () => { const v = g.result; st.put({ ...v, cells: v.cells.map(({ id, ...c }) => c) }); }; t.oncomplete = ok; });
    db.close();
    const mr = await loc.read("/mig.ipynb");
    const mdoc = JSON.parse(dec.decode(mr.bytes));
    r.migIds = mdoc.cells.some((c) => c.id);
    await loc.writeIfUnchanged("/mig.ipynb", enc.encode(JSON.stringify({ ...mdoc, cells: mdoc.cells.map((c) => (c.code === "two" ? { ...c, code: "second" } : c)) })), mr.sha256, by);
    r.mig = (await versionsOf(mref)).map((v) => v.cells.join(","));
    // (a name reused: an agent's file moved aside, a person's draft renamed into its name, then an agent edit)
    await loc.create("/reuse.txt", enc.encode("agent's"), by);
    await w.rename("/reuse.txt", "/aside.txt");
    await w.create("/draft.txt", { content: enc.encode("person's draft") });
    await w.rename("/draft.txt", "/reuse.txt");
    const rr = await loc.read("/reuse.txt");
    await loc.writeIfUnchanged("/reuse.txt", enc.encode("edited"), rr.sha256, by);
    r.reuse = (await w.history("/reuse.txt")).map((v) => [v.step ?? null, v.by]);
    return r;
  })()`);
  check(JSON.stringify(again.repeat) === JSON.stringify([["before", "Qwen Test", "value = 1"], ["after", "Qwen Test", "value = 2"], ["before", "Other", "value = 1"], ["after", "Other", "value = 2"]]), "a change made again (another agent, after the person put it back): kept again, before and after, its own author: " + JSON.stringify(again.repeat));
  check(JSON.stringify(again.aba) === JSON.stringify([["after", "value = 1"], ["after", "value = 2"]]), "the same agent, B back to A then to B again: each change kept (its before the immediately preceding version): " + JSON.stringify(again.aba));
  check(JSON.stringify(again.esc) === JSON.stringify([["before", 'sep = " "'], ["after", 'sep = "\\r"'], ["before", 'sep = "\\n"'], ["after", 'sep = "\\r"']]), "sources that differ only in their escape sequences (a person's sep = \"\\n\" between an agent's sep = \"\\r\"): each kept, the person's recoverable: " + JSON.stringify(again.esc));
  check(!again.migIds && JSON.stringify(again.mig) === JSON.stringify(["one,two,three", "one,second,three"]), "a notebook from before cell ids: TimeTravel keeps every cell, before and after: " + JSON.stringify(again.mig));
  check(JSON.stringify(again.reuse) === JSON.stringify([["before", "person"], ["after", "agent:qwen-test"]]), "a reused name: the state before is credited to the file's own writer (the person), not the name's earlier file's: " + JSON.stringify(again.reuse));
  const aged = await A.ev(`(async () => {
    let clock = Date.now();
    const cw = await T.Workspace.open({ name: "s6-aged-" + Math.random().toString(36).slice(2), mainName: "s6-aged-main", now: () => clock });
    const cl = T.browserLocation(cw);
    await cw.create("/r.txt", { content: enc.encode("a") });
    let rd = await cl.read("/r.txt");
    await cl.writeIfUnchanged("/r.txt", enc.encode("b"), rd.sha256, by);
    clock += 31 * 864e5;
    rd = await cl.read("/r.txt");
    await cl.writeIfUnchanged("/r.txt", enc.encode("c"), rd.sha256, by);
    const vs = await cw.history("/r.txt");
    const bytes = await Promise.all(vs.map((v, i) => cw.version("/r.txt", i).then((b) => dec.decode(b))));
    cw.close?.();
    return bytes;
  })()`);
  check(JSON.stringify(aged) === JSON.stringify(["b", "c"]), "a plain file: the state before kept again when the version holding it is past the age bound, so it isn't lost: " + JSON.stringify(aged));

  // ---- 9. an agent connected by a pairing code (forAgent's notebookAuthor): its changes to a notebook kept with its
  //         name, and the state before them; a board and a data file written as ever; nothing it sends names an author
  const conn = await A.ev(`(async () => {
    const r = {}, told = [], P = (name, person = "Ada") => T.pairedAuthor("agent:Claude-Code", name, person);
    const as = (name) => w.forAgent("agent:Claude-Code", { owner: () => "g", notebookAuthor: () => P(name), missed: () => (p) => told.push(p) });
    const ag = as("Claude Code"), nb = (...c) => ({ mode: "python", cells: c.map((code, i) => ({ id: "c" + i, type: "code", code })) });
    const steps = async (p) => (await versionsOf(await refOf(p))).map((v) => [v.meta?.step ?? null, v.meta?.author?.label ?? null, v.cells.join()]);
    await w.create("/k.ipynb", { content: nb("person = 1") });
    const a = await ag.read("/k.ipynb");
    await ag.write("/k.ipynb", nb("agent = 1"), { base: a.rev, author: { ...P("Someone else") } });
    r.first = await steps("/k.ipynb");
    r.author = (await versionsOf(await refOf("/k.ipynb"))).at(-1).meta.author;
    // (again, nobody else between: the state before is its own result, not kept twice; then by another agent's name)
    await ag.write("/k.ipynb", nb("agent = 2"));
    await as("Other agent").write("/k.ipynb", nb("other = 3"));
    r.more = (await steps("/k.ipynb")).slice(2);
    // (a stale revision: refused, nothing kept)
    const n = (await steps("/k.ipynb")).length;
    r.stale = await ag.write("/k.ipynb", nb("x"), { base: a.rev }).then(() => "written", (e) => e.code);
    // (the state before can't be kept: nothing written; its result can't: written, and told)
    const open = T.NB_HISTORY_HOOK.open, refuse = (step) => { T.NB_HISTORY_HOOK.open = async (id, main) => { const h = await open(id, main); return { ...h, keep: (doc, meta) => (meta.step === step ? Promise.reject(new Error("refused for the test")) : h.keep(doc, meta)) }; }; };
    refuse("before"); r.before = await ag.write("/k.ipynb", nb("x")).then(() => "written", (e) => e.code + " " + /nothing was written/.test(e.message));
    r.same = (await steps("/k.ipynb")).length === n && (await w.read("/k.ipynb")).content.cells[0].code === "other = 3";
    refuse("after"); r.after = await ag.write("/k.ipynb", nb("agent = 4")).then(() => "written", (e) => e.code); r.told = told.slice();
    T.NB_HISTORY_HOOK.open = open;
    r.now = (await w.read("/k.ipynb")).content.cells[0].code;
    // (written again as it is: a version of neither the state before nor the result, on a notebook with none too; then
    //  what isn't a notebook, and a write from a read of another notebook that was at this path: nothing kept)
    await w.create("/u.ipynb", { content: nb("u = 1") });
    const u = await ag.read("/u.ipynb");
    r.unchanged = [await ag.write("/u.ipynb", nb("u = 1"), { base: u.rev }).then((x) => x.rev > u.rev, (e) => e.message), (await steps("/u.ipynb")).length, told.length];
    r.notNb = [await ag.write("/u.ipynb", { cells: "none" }).then(() => "written", (e) => e.code), (await steps("/u.ipynb")).length];
    await w.create("/o.ipynb", { content: nb("o = 1") });
    const o1 = await ag.read("/o.ipynb");
    await w.remove("/o.ipynb");
    await w.create("/o.ipynb", { content: nb("o = 2") });
    r.other = [await ag.write("/o.ipynb", nb("o = 3"), { base: o1.rev }).then(() => "written", (e) => e.code), (await steps("/o.ipynb")).length, (await w.read("/o.ipynb")).content.cells[0].code, (await w.read("/o.ipynb")).rev === o1.rev];
    // (its grant ends while the write waits for TimeTravel, or for the workspace: nothing written, nothing kept)
    {
      let live = true, go, asked;
      const gate = new Promise((ok) => { go = ok; }), waits = new Promise((ok) => { asked = ok; });
      T.NB_HISTORY_HOOK.open = async (id, main) => { asked(); await gate; return open(id, main); };
      const gone = w.forAgent("agent:Claude-Code", { owner: () => "g", live: () => live, notebookAuthor: () => P("Claude Code"), missed: () => (p) => told.push(p) });
      const wr = gone.write("/u.ipynb", nb("u = 9")).then(() => "written", (e) => e.message);
      await waits; live = false; go();
      r.ended = [await wr, (await steps("/u.ipynb")).length, (await w.read("/u.ipynb")).content.cells[0].code];
      T.NB_HISTORY_HOOK.open = open;
      live = true;
      let free, held;
      const has = new Promise((ok) => { held = ok; }), lock = w.locked(() => { held(); return new Promise((ok) => { free = ok; }); });
      await has;
      const made = gone.create("/late.txt", { content: enc.encode("1") }).then(() => "written", (e) => e.message);
      live = false; free(); await lock;
      r.endedFile = [await made, !!(await w.stat("/late.txt"))];
    }
    // (a page with no TimeTravel for agents gives none: written as before)
    await w.forAgent("agent:Claude-Code", {}).write("/k.ipynb", nb("plain = 5")); r.plain = (await w.read("/k.ipynb")).content.cells[0].code;
    await w.create("/k.board.json", { content: { nodes: [{ id: "n", text: "mine" }] } });
    r.board = await ag.write("/k.board.json", { nodes: [{ id: "n", text: "agent" }] }).then(() => "written", (e) => e.message);
    await w.create("/k.txt", { content: enc.encode("1") });
    await ag.write("/k.txt", enc.encode("2")); await ag.write("/k.txt", enc.encode("3"));
    r.file = (await w.history("/k.txt")).map((v) => [v.by, v.author ?? null]);
    const line = (name, person) => T.authorText(P(name, person));
    r.lines = [line("Claude Code"), line("Bad\\u202e\\n\\u0007 “name”, for Eve", null), line("\\u202e\\n"), T.reader.authorText(P("Claude Code"))];
    r.long = P("x".repeat(79) + "\u{1F600}").label.length;
    r.bad = [T.authorProblem({ ...P("a"), place: "elsewhere" }), T.reader.authorProblem({ ...P("a"), place: "elsewhere" }), T.reader.authorOf({ ...P("a"), extra: 1 })];
    return r;
  })()`);
  check(JSON.stringify(conn.first) === JSON.stringify([["before", "Claude Code", "person = 1"], ["after", "Claude Code", "agent = 1"]]), "a connected agent's write of a notebook: the state before and its result, by the name the person allowed: " + JSON.stringify(conn.first));
  check(conn.author?.place === "paired" && conn.author?.actor === "agent:Claude-Code" && conn.author?.person === "Ada", "...with the whole author, none of it from the call: " + JSON.stringify(conn.author));
  check(JSON.stringify(conn.more) === JSON.stringify([["after", "Claude Code", "agent = 2"], ["after", "Other agent", "other = 3"]]) || JSON.stringify(conn.more) === JSON.stringify([["after", "Claude Code", "agent = 2"], ["before", "Other agent", "agent = 2"], ["after", "Other agent", "other = 3"]]), "...again: its own result isn't kept twice, and another connection has its own name: " + JSON.stringify(conn.more));
  check(conn.stale === "conflict" && conn.before === "storage true" && conn.same, "...refused, on a stale revision or where the state before can't be kept: nothing written, nothing kept: " + JSON.stringify([conn.stale, conn.before, conn.same]));
  check(conn.after === "written" && conn.now === "agent = 4" && JSON.stringify(conn.told) === '["/k.ipynb"]', "...its result not kept: written, and the person told: " + JSON.stringify([conn.after, conn.now, conn.told]));
  check(JSON.stringify(conn.unchanged) === "[true,0,1]", "...a notebook written as it is: no version, before or after, and nothing told: " + JSON.stringify(conn.unchanged));
  check(JSON.stringify(conn.notNb) === '["invalid",0]' && JSON.stringify(conn.other) === '["conflict",0,"o = 2",true]', "...what isn't a notebook, or a write from a read of another notebook that was there, at the same revision: refused, nothing kept: " + JSON.stringify([conn.notNb, conn.other]));
  check(/^the grant ended/.test(conn.ended[0]) && conn.ended[1] === 0 && conn.ended[2] === "u = 1" && /^the grant ended/.test(conn.endedFile[0]) && !conn.endedFile[1], "...its grant ended while the change waited: not made, nothing kept: " + JSON.stringify([conn.ended, conn.endedFile]));
  check(conn.plain === "plain = 5" && conn.board === "written" && conn.file.length === 2 && conn.file.every(([by, a]) => /^(person|agent:Claude-Code)$/.test(by) && a === null), "...a board, a data file, and a page with no TimeTravel for agents: written as before: " + JSON.stringify([conn.plain, conn.board, conn.file]));
  check(JSON.stringify(conn.lines) === JSON.stringify(["“Claude Code”, connected by a pairing code, for Ada", "“Bad 'name', for Eve”, connected by a pairing code, for you", "“A connected agent”, connected by a pairing code, for Ada", "“Claude Code”, connected by a pairing code, for Ada"]) && conn.long === 79, "...as the views say it, whatever the name: " + JSON.stringify([conn.lines, conn.long]));
  check(!!conn.bad[0] && !!conn.bad[1] && conn.bad[2] === null, "...a place that isn't one, or a field more, is no author, in both readers: " + JSON.stringify(conn.bad));

  // ---- 6. the file tools: every write in this browser carries the author; without one, nothing is written
  const tools = await A.ev(`(async () => {
    const r = {};
    const t = T.fileTools({ locations: () => [loc], author: () => author });
    const read = await t.call("read", { path: "browser:/p.txt" });
    const rev = /revision (sha256:[0-9a-f]+)/.exec(read.text)?.[1];
    const n0 = (await w.history("/p.txt")).length;
    const wr = await t.call("write", { path: "browser:/p.txt", content: "tools", expected_revision: rev });
    r.wrote = !wr.isError;
    r.kept = (await w.history("/p.txt")).slice(n0).map((v) => [v.step, v.author?.label]);
    const none = T.fileTools({ locations: () => [loc] });
    const read2 = await none.call("read", { path: "browser:/p.txt" });
    const rev2 = /revision (sha256:[0-9a-f]+)/.exec(read2.text)?.[1];
    const n1 = (await w.history("/p.txt")).length;
    const nw = await none.call("write", { path: "browser:/p.txt", content: "nobody", expected_revision: rev2 });
    r.refused = nw.isError && /Nothing was written/.test(nw.text) && (await w.history("/p.txt")).length === n1 && dec.decode((await w.read("/p.txt")).content) === "tools";
    r.caps = loc.caps.history === true;
    r.authorFor = T.authorFor({ name: "Qwen3 Coder (free)\u0007", model: "qwen/qwen3-coder:free" }, "Ada");
    r.emoji = [T.authorFor({ name: "x".repeat(79) + "\u{1F600}", model: "m" }, null)?.label?.length ?? null, T.authorFor({ name: "x".repeat(80) + "\u{1F600}", model: "m" }, null)?.label?.length ?? null];
    return r;
  })()`);
  check(tools.wrote && JSON.stringify(tools.kept) === JSON.stringify([["after", "Qwen Test"]]), "the file tools: an agent's write in this browser keeps its result attributed (its before already the latest version): " + JSON.stringify(tools.kept));
  check(tools.refused, "the file tools without an author: nothing written, nothing kept");
  check(tools.caps, "this browser's location keeps history (caps.history)");
  check(JSON.stringify(tools.emoji) === JSON.stringify([79, 80]), "an open model's label at the bound with a character outside the BMP: a valid author, the character left out whole: " + JSON.stringify(tools.emoji));
  check(tools.authorFor?.actor === "agent:qwen-qwen3-coder-free" && tools.authorFor?.label === "Qwen3 Coder (free)" && tools.authorFor?.person === "Ada", "an open model's author: its configured name, its id as the actor, control characters dropped: " + JSON.stringify(tools.authorFor));
  // Abort the actual IndexedDB append with the classic history still shown. Neither
  // this session nor a subscribed tab may use the aborted patch as a parent.
  const classicRef = await A.ev(`(async () => {
    window.classicPath = "/classic-abort.ipynb";
    window.classicDoc = code => ({ cells: [{ id: "cell", code }] });
    const { ref } = await w.create(classicPath, { content: classicDoc("old") });
    window.classic = await new T.NotebookHistory(new T.IdbPatchStore(hdb, ref)).init();
    T.installAgentHistory({ load: async () => T, db: async () => hdb, IdbPatchStore: T.IdbPatchStore,
      shown: id => id === ref ? classic : null });
    return ref;
  })()`);
  await B.ev(`(async () => {
    window.other = await new T.NotebookHistory(new T.IdbPatchStore(hdb, ${JSON.stringify(classicRef)})).init();
    return true;
  })()`);
  const classic = await A.ev(`(async () => {
    const put = IDBObjectStore.prototype.put;
    let aborted = false;
    IDBObjectStore.prototype.put = function (row, ...args) {
      const req = put.call(this, row, ...args);
      if (this.name === "history" && row.nb === ${JSON.stringify(classicRef)} && row.env?.meta?.step === "before") {
        aborted = true;
        req.onsuccess = () => this.transaction.abort();
      }
      return req;
    };
    const write = async code => w.asAgent(author).write(classicPath, classicDoc(code), { base: (await w.read(classicPath)).rev })
      .then(r => r.late || "saved", e => e.code);
    let first;
    try { first = await write("new"); } finally { IDBObjectStore.prototype.put = put; }
    const shown = classic.versions().length;
    const second = await write("third");
    const times = classic.versions().map(v => v.time);
    classic.close();
    return { aborted, first, shown, second, times, texts: (await versionsOf(${JSON.stringify(classicRef)})).map(v => v.cells[0]) };
  })()`);
  check(classic.aborted && classic.first === "storage" && !classic.shown && classic.second === "saved" &&
    JSON.stringify(classic.texts) === '["old","third"]', "aborted before append cannot parent the next edit: " + JSON.stringify(classic));
  const remote = await B.ev(`(async () => {
    for (let i = 0; i < 50 && other.versions().length < 2; i++) await new Promise(r => setTimeout(r, 20));
    const texts = other.versions().map(v => other.docAt(v.time).cells[0]?.code);
    const times = other.versions().map(v => v.time);
    other.close();
    return { texts, times };
  })()`);
  check(JSON.stringify(remote.times) === JSON.stringify(classic.times) && JSON.stringify(remote.texts) === '["old","third"]', "other tab only receives committed patches: " + JSON.stringify(remote));
  // The page sees the agent's result before its history row commits. Force a
  // real editor autosave in that interval and a second one once it has settled.
  // Also abort the result append with two pending edits. Neither edit may
  // rely on the refused parent or overwrite the other.
  // Switch away with two autosaves blocked, ending back at the authored
  // text. A snapshot on reopen cannot recover the intermediate version.
  for (const leave of [false, true]) for (const abort of [false, true]) {
    const overlapRef = await A.ev(`(async () => {
      const { ref } = await w.create("/overlap-${leave}-${abort}.ipynb", { content: { mode: "python", cells: [{ id: "c", code: "${leave ? "print()" : "print(1)"}" }] } });
      return ref;
    })()`);
    await B.ev(`(async () => {
      window.subscribed = await new T.NotebookHistory(new T.IdbPatchStore(hdb, ${JSON.stringify(overlapRef)})).init();
      return true;
    })()`);
    const overlap = await A.ev(`(async () => {
      const path = "/overlap-${leave}-${abort}.ipynb", ref = await refOf(path);
      const kernel = new T.WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
      kernel.start();
      const nb = T.createNotebook(document.body.appendChild(document.createElement("div")), { kernel, reactive: false });
      await nb.attach(new T.IdbStore(w.main, ref));
      const other = ${leave} && await w.create("/other-${abort}.ipynb", { content: { mode: "python", cells: [{ id: "d", code: "other" }] } });
      let held, unlock;
      const ready = new Promise(resolve => { held = resolve; });
      class Held extends T.IdbPatchStore {
        append(env) {
          if (env.meta?.step === "after") navigator.locks.request("sagebrush-workspace", () =>
            new Promise(resolve => { unlock = resolve; held(true); }));
          return super.append(env);
        }
      }
      const h = await new T.NotebookHistory(new Held(hdb, ref)).init();
      const hook = T.installAgentHistory({ load: async () => T, db: async () => hdb, IdbPatchStore: T.IdbPatchStore,
        shown: id => id === ref ? h : null });
      const changes = [];
      nb.on("change", (doc, base, meta) => {
        changes.push([base.cells[0].code, doc.cells[0].code]);
        h.record(doc, base, meta);
      });
      const type = code => {
        const ta = nb.cells()[0].ta;
        ta.value = code;
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        return nb.saved();
      };
      const write = w.asAgent(author).write(path, { cells: [{ id: "c", code: "print(2)" }] }, { base: (await w.read(path)).rev });
      if (await Promise.race([ready, write]) !== true) throw new Error("after append never queued");
      const shown = nb.cells()[0].ta.value;
      const put = IDBObjectStore.prototype.put;
      if (${abort}) IDBObjectStore.prototype.put = function (row, ...args) {
        const req = put.call(this, row, ...args);
        if (this.name === "history" && row.nb === ref && row.env?.meta?.step === "after")
          req.onsuccess = () => this.transaction.abort();
        return req;
      };
      const third = type("print(3)");
      const extra = ${leave} ? type("print(2)") : ${abort} ? type("print(30)") : null;
      const during = changes.length;
      let returning;
      if (other) {
        await nb.attach(new T.IdbStore(w.main, other.ref));
        h.close();
        returning = hook.idle(ref).then(() => versionsOf(ref));
      }
      unlock();
      const result = await write.finally(() => { IDBObjectStore.prototype.put = put; });
      await Promise.all([third, extra]);
      if (!other) await type("print(4)");
      await h.store.appending;
      const live = other ? (await returning).map(v => v.cells[0]) : h.versions().map(v => h.docAt(v.time).cells[0].code);
      nb.destroy();
      h.close();
      const saved = (await w.read(path)).content.cells[0].code;
      const reopened = await versionsOf(ref);
      return { shown, during, changes, saved, late: result.late, live, texts: reopened.map(v => v.cells[0]),
        steps: reopened.map(v => v.meta?.step ?? null) };
    })()`);
    const seenOverlap = await B.ev(`(async () => {
      for (let i = 0; i < 50 && subscribed.versions().length < ${leave && abort ? 3 : 4}; i++) await new Promise(r => setTimeout(r, 20));
      const texts = subscribed.versions().map(v => subscribed.docAt(v.time).cells[0]?.code);
      subscribed.close();
      return texts;
    })()`);
    const wanted = [leave ? "print()" : "print(1)", ...(abort ? [] : ["print(2)"]), "print(3)"];
    if (!leave && abort) wanted.push("print(30)");
    wanted.push(leave ? "print(2)" : "print(4)");
    const steps = wanted.map((_, i) => i === 0 ? "before" : i === 1 && !abort ? "after" : null);
    const ordered = codes => JSON.stringify(codes) === JSON.stringify(wanted);
    check(overlap.shown === "print(2)" && overlap.during === (leave || abort ? 2 : 1) && !!overlap.late === abort && overlap.saved === wanted.at(-1) &&
      JSON.stringify(overlap.steps) === JSON.stringify(steps) && ordered(overlap.live) && ordered(overlap.texts),
      "autosave during an authored append keeps every version and its author, live and reopened: " + JSON.stringify(overlap));
    check(ordered(seenOverlap), "subscribed history sees the same saves: " + JSON.stringify(seenOverlap));
  }
  // Drive the page's own history lifecycle, including the interval between
  // attaching a notebook and its history becoming available again.
  for (const scenario of ["leave", "abort", "return", "loading"]) {
    const ref = await A.ev(`(async () => {
      const make = async (name, code) => (await w.create("/" + name + "-${scenario}.ipynb",
        { content: { mode: "python", cells: [{ id: "c", code }] } })).ref;
      window.otherRef = await make("away", "other");
      return make("switch", "print()");
    })()`);
    await B.ev(`(async () => {
      window.subscribed = await new T.NotebookHistory(new T.IdbPatchStore(hdb, ${JSON.stringify(ref)})).init();
      return true;
    })()`);
    const lifecycle = await A.ev(`(async () => {
      const ref = ${JSON.stringify(ref)}, path = "/switch-${scenario}.ipynb";
      const kernel = new T.WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
      kernel.start();
      const nb = T.createNotebook(document.body.appendChild(document.createElement("div")), { kernel, reactive: false });
      let held, unlock;
      const ready = new Promise(resolve => { held = resolve; });
      class Held extends T.IdbPatchStore {
        append(env) {
          if (env.meta?.step === "after") navigator.locks.request("sagebrush-workspace", () =>
            new Promise(resolve => { unlock = resolve; held(true); }));
          return super.append(env);
        }
      }
      const page = { nb, journalPage: T, kernels: new Map(), ttEl: { hidden: true }, historyDbReady: Promise.resolve(hdb),
        IdbPatchStore: Held, loadHistory: async () => T };
      const hook = T.installAgentHistory({ load: page.loadHistory, db: async () => hdb, IdbPatchStore: Held,
        shown: id => page.current.id === id ? page.nbHistory : null });
      page.agentHistoryIdle = hook.idle;
      const session = T.pageSession(page);
      const changes = [], saves = [];
      nb.on("change", (doc, base, meta) => {
        changes.push([base.cells[0].code, doc.cells[0].code]);
        if (nb.store?.onHistoryCommit) return;
        if (page.nbHistory) page.nbHistory.record(doc, base, meta);
        else page.historyQueue.push({ doc, base, meta });
      });
      let opening;
      const show = async id => {
        await nb.attach(new T.IdbStore(w.main, id));
        page.current = { id };
        opening = session.startHistory(id);
      };
      const type = code => {
        const ta = nb.cells()[0].ta;
        ta.value = code;
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        saves.push(nb.saved());
      };
      await show(ref);
      await opening;
      await page.nbHistory.store.appending;
      let result = {};
      if (${scenario === "loading"}) {
        await show(otherRef);
        let release;
        page.historyDbReady = new Promise(resolve => { release = () => resolve(hdb); });
        await show(ref);
        type("print(3)");
        type("print()");
        await show(otherRef);
        await Promise.all(saves);
        await show(ref);
        release();
        await opening;
      } else {
        const write = w.asAgent(author).write(path, { cells: [{ id: "c", code: "print(2)" }] }, { base: (await w.read(path)).rev });
        if (await Promise.race([ready, write]) !== true) throw new Error("after append never queued");
        const put = IDBObjectStore.prototype.put;
        if (${scenario === "abort"}) IDBObjectStore.prototype.put = function (row, ...args) {
          const req = put.call(this, row, ...args);
          if (this.name === "history" && row.nb === ref && row.env?.meta?.step === "after")
            req.onsuccess = () => this.transaction.abort();
          return req;
        };
        const stay = ${scenario === "return"};
        if (stay) type("print(3)");
        await show(otherRef);
        await show(ref);
        if (stay) {
          // Let the first save reach the returned editor, whose open snapshot
          // still says print(2). The next edit is based on print(3).
          unlock();
          await saves[0];
          for (let i = 0; i < 100 && nb.cells()[0].ta.value !== "print(3)"; i++) await new Promise(r => setTimeout(r, 10));
          type("print(4)");
        } else {
          type("print(3)");
          type("print(2)");
          await show(otherRef);
          unlock();
        }
        result = await write.finally(() => { IDBObjectStore.prototype.put = put; });
        await Promise.all(saves);
        await opening;
        if (!stay) { await show(ref); await opening; }
      }
      const h = page.nbHistory;
      await h.store.appending;
      const live = h.versions().map(v => h.docAt(v.time).cells[0].code);
      nb.destroy();
      h.close();
      const saved = (await w.read(path)).content.cells[0].code;
      return { changes, saved, late: !!result.late, live, reopened: (await versionsOf(ref)).map(v => v.cells[0]) };
    })()`);
    const expected = scenario === "loading" ? ["print()", "print(3)", "print()"] :
      ["print()", ...(scenario === "abort" ? [] : ["print(2)"]), "print(3)", scenario === "return" ? "print(4)" : "print(2)"];
    const remote = await B.ev(`(async () => {
      for (let i = 0; i < 50 && subscribed.versions().length < ${expected.length}; i++) await new Promise(r => setTimeout(r, 20));
      const texts = subscribed.versions().map(v => subscribed.docAt(v.time).cells[0]?.code);
      subscribed.close();
      return texts;
    })()`);
    check(lifecycle.saved === expected.at(-1) && lifecycle.late === (scenario === "abort") &&
      [lifecycle.live, lifecycle.reopened, remote].every(texts => JSON.stringify(texts) === JSON.stringify(expected)),
      "page switch " + scenario + " keeps each autosave in order " + JSON.stringify({ lifecycle, remote }));
  }
  // One tab's history import lags behind its editor. The other opens
  // the saved result and commits another edit before the import resolves.
  const editor = `async () => {
    const kernel = new T.WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
    kernel.start();
    const nb = T.createNotebook(document.body.appendChild(document.createElement("div")), { kernel, reactive: false });
    const page = { nb, journalPage: T, kernels: new Map(), ttEl: { hidden: true }, historyDbReady: Promise.resolve(hdb),
      IdbPatchStore: T.IdbPatchStore, loadHistory: async () => T };
    const session = T.pageSession(page);
    const ids = [];
    nb.on("change", (doc, base, meta) => {
      ids.push(meta?.autosaveId);
      if (nb.store?.onHistoryCommit) return;
      if (page.nbHistory) page.nbHistory.record(doc, base, meta);
      else page.historyQueue.push({ doc, base, meta });
    });
    const show = async id => {
      await nb.attach(new T.IdbStore(w.main, id));
      page.current = { id };
      return session.startHistory(id);
    };
    const type = async code => {
      const ta = nb.cells()[0].ta;
      ta.value = code;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      await nb.saved();
    };
    return { page, kernel, show, type, ids, close() { nb.destroy(); page.nbHistory?.close(); } };
  }`;
  for (const delayDb of [false, true]) for (const kind of ["editor", "authored", "resume", "two", "open", "already", "loop", "repeat", "legacy", "fresh", "both", "together", "mid", "mid3", "readyAuthor", "readyAuthorTwo", "race"]) {
    const repeat = kind === "repeat" || kind === "legacy";
    const two = ["readyAuthorTwo", "two", "open", "loop", "repeat", "legacy", "fresh", "both", "together"].includes(kind);
    const ready = ["already", "readyAuthor", "readyAuthorTwo", "race"].includes(kind);
    const mid = kind === "mid" || kind === "mid3";
    const last = kind === "loop" ? "print()" : repeat ? "print(2)" : "print(3)";
    const path = "/delayed-" + delayDb + "-" + kind + ".ipynb";
    const ref = await A.ev(`(async () => {
      const make = async path => (await w.create(path, { content: { mode: "python", cells: [{ id: "c", code: "print()" }] } })).ref;
      const ref = await make("${path}"), away = await make("/away-delayed-${delayDb}-${kind}.ipynb");
      if (${kind !== "fresh"}) {
        const seed = await (${editor})();
        await seed.show(ref);
        if (${kind === "legacy"}) {
          const doc = { mode: "python", cells: [{ id: "c", code: "print(2)" }] };
          await seed.page.nb.store.save(doc);
          seed.page.nbHistory.record(doc, seed.page.nbHistory.docOfHead());
        } else if (${repeat}) await seed.type("print(2)");
        await seed.page.nbHistory.store.appending;
        seed.close();
      }
      let started;
      const loading = new Promise(resolve => { started = resolve; });
      const delay = new Promise(resolve => { window.releaseHistory = resolve; });
      window.slow = await (${editor})();
      if (${delayDb}) slow.page.historyDbReady = { then(done) { started(); delay.then(() => done(hdb)); } };
      else slow.page.loadHistory = async () => { started(); await delay; return T; };
      window.firstOpen = slow.show(ref);
      await loading;
      window.awayRef = away;
      return ref;
    })()`);
    const openFast = () => B.ev(`(async () => {
      window.fast = await (${editor})();
      if (${mid || kind === "both" || kind === "together"}) {
        let started;
        const loading = new Promise(resolve => { started = resolve; });
        const delay = new Promise(resolve => { window.releaseFast = resolve; });
        if (${delayDb}) fast.page.historyDbReady = { then(done) { started(); delay.then(() => done(hdb)); } };
        else fast.page.loadHistory = async () => { started(); await delay; return T; };
        window.fastOpen = fast.show(${JSON.stringify(ref)});
        await loading;
      } else await fast.show(${JSON.stringify(ref)});
      return true;
    })()`);
    if (ready || mid) await openFast();
    const revisions = await A.ev(`(async () => {
      const away = awayRef, revisions = [];
      if (${kind === "mid3"}) {
        await slow.type("print(1)");
        revisions.push((await w.read("${path}")).rev);
      }
      if (${two || kind === "mid3"}) {
        await slow.type("${repeat ? "print()" : "print(2)"}");
        revisions.push((await w.read("${path}")).rev);
      }
      await slow.type("${last}");
      revisions.push((await w.read("${path}")).rev);
      window.awayOpen = slow.show(away);
      while (slow.page.current.id !== away) await new Promise(r => setTimeout(r, 5));
      return revisions;
    })()`);
    if (!ready && !mid) await openFast();
    // Both histories see the autosave before either append can commit.
    if (kind === "race") await A.ev(`(async () => {
      await new Promise(held => navigator.locks.request("sagebrush-workspace", () =>
        new Promise(resolve => { window.unlockReplay = resolve; held(true); })));
      await new Promise(resolve => {
        const original = T.IdbPatchStore.prototype.append;
        T.IdbPatchStore.prototype.append = function(env) {
          const result = original.call(this, env);
          if (env.meta?.autosaveId) {
            T.IdbPatchStore.prototype.append = original;
            resolve(true);
          }
          return result;
        };
        releaseHistory();
      });
      return true;
    })()`);
    if (kind === "together") {
      await B.ev(`(async () => { await fast.type("print(4)"); return true; })()`);
      await Promise.all([A.ev("releaseHistory(); true"), B.ev("releaseFast(); true")]);
    }
    await B.ev(`(async () => {
      const ref = ${JSON.stringify(ref)};
      if (${ready || mid}) {
        for (let i = 0; i < 100 && fast.page.nb.cells()[0].ta.value !== "print(3)"; i++) await new Promise(r => setTimeout(r, 10));
        if (fast.page.nb.cells()[0].ta.value !== "print(3)") throw new Error("second editor missed the save");
      }
      if (${kind === "both"}) await fast.type("print(4)");
      if (${mid || kind === "both" || kind === "together"}) {
        releaseFast();
        await fastOpen;
      }
      const h = fast.page.nbHistory;
      await h.store.appending;
      if (${kind === "race"}) {
        window.typing = fast.type("print(4)");
        if (fast.ids.length !== 1) throw new Error("expected a synchronous flush");
        return true;
      }
      if (${kind === "authored" || kind.startsWith("readyAuthor")}) {
        T.installAgentHistory({ load: async () => T, db: async () => hdb, IdbPatchStore: T.IdbPatchStore,
          shown: id => id === ref ? h : null });
        await w.asAgent(author).write("${path}", { cells: [{ id: "c", code: "print(4)" }] }, { base: (await w.read("${path}")).rev });
      } else if (${kind !== "open" && kind !== "both" && kind !== "together"}) await fast.type("print(4)");
      await h.store.appending;
      return true;
    })()`);
    if (kind === "race") {
      await A.ev("unlockReplay(); true");
      await B.ev(`(async () => { await typing; await fast.page.nbHistory.store.appending; return true; })()`);
    }
    const after = await A.ev(`(async () => {
      let resumed;
      if (${kind === "resume"}) {
        resumed = slow.show(${JSON.stringify(ref)});
        while (slow.page.current.id !== ${JSON.stringify(ref)}) await new Promise(r => setTimeout(r, 5));
        await slow.type("print(5)");
        await slow.type("print(3)");
      }
      releaseHistory();
      await Promise.all([firstOpen, awayOpen, resumed]);
      const ref = ${JSON.stringify(ref)};
      await navigator.locks.request("sagebrush-workspace", () => {});
      if (!resumed) await slow.show(ref);
      const h = slow.page.nbHistory;
      await h.store.appending;
      const live = h.versions().map(v => h.docAt(v.time).cells[0].code);
      slow.close();
      const versions = await versionsOf(ref);
      return { live, local: slow.ids, ids: versions.map(v => v.meta?.autosaveId ?? null), stored: versions.map(v => v.cells[0]), saved: (await w.read("${path}")).content.cells[0].code };
    })()`);
    const seen = await B.ev(`(() => {
      const h = fast.page.nbHistory;
      const texts = h.versions().map(v => h.docAt(v.time).cells[0].code);
      fast.close();
      return texts;
    })()`);
    const expected = ["print()"];
    if (repeat) expected.push("print(2)", "print()");
    else if (kind === "mid3") expected.push("print(1)", "print(2)");
    else if (two) expected.push("print(2)");
    expected.push(last);
    if (kind !== "open") expected.push("print(4)");
    if (kind === "resume") expected.push("print(5)", "print(3)");
    const kept = after.local.length > 0 && after.local.every(id => id && after.ids.filter(x => x === id).length === 1);
    check(kept && (!repeat || !!after.ids[1] === (kind !== "legacy")) && JSON.stringify(revisions) === (repeat ? "[3,4]" : kind === "mid3" ? "[2,3,4]" : two ? "[2,3]" : "[2]") && after.saved === expected.at(-1) && [after.live, after.stored, seen].every(v => JSON.stringify(v) === JSON.stringify(expected)),
      "delayed " + (delayDb ? "database" : "module") + " respects another tab's save (" + kind + ") " + JSON.stringify({ revisions, after, seen }));
  }
  // Distinct patch keys for the same id must also compete, even with
  // neither editor subscribed. Only the committed winner is a parent.
  const claimed = await A.ev(`(async () => {
    const writers = [0, 1].map(() => new T.IdbPatchStore(hdb, "race-autosave-id"));
    const outcomes = await Promise.all(writers.map(async (store, i) => {
      const time = "0000000000" + i + "_writer";
      store.append({ time, parents: [], patch: [], meta: { autosaveId: "one-save" } });
      return store.appended(time);
    }));
    const { patches } = await writers[0].loadInitial();
    return patches.length === 1 && outcomes.filter(o => o.kept).length === 1 &&
      outcomes.some(o => o.duplicate?.time === patches[0].time);
  })()`);
  check(claimed, "one autosave id admits exactly one patch across independent writers");
  // The durable queue must work without cooperation from the originating
  // page. Keep its history import paused, or close that browser tab outright.
  for (const kind of ["raw", "headless", "freshAgent", "closed", "plainWrite", "abortAck"]) {
    const plain = kind === "plainWrite" || kind === "abortAck";
    let origin = A, target;
    if (kind === "closed" || plain) {
      target = await A.send("Target.createTarget", { url: "about:blank" });
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      origin = await tab(tabs.find(t => t.id === target.targetId).webSocketDebuggerUrl);
      await origin.ev(setup);
    }
    const path = "/persist-" + kind + ".ipynb";
    const info = await origin.ev(`(async () => {
      const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC";
      const cells = [{ id: "c", code: "print()" }];
      if (${kind === "raw"}) cells.push({ id: "raw", type: "raw", code: "See image.png",
        attachments: { "image.png": { "image/png": png } } });
      const { ref } = await w.create("${path}", { content: { mode: "python", cells } });
      if (${kind !== "freshAgent"}) {
        const seed = await (${editor})();
        await seed.show(ref);
        await seed.page.nbHistory.store.appending;
        seed.close();
      }
      window.pausedEditor = await (${editor})();
      let started;
      const loading = new Promise(r => { started = r; });
      const gate = new Promise(r => { window.finishLoad = r; });
      pausedEditor.page.loadHistory = async () => { started(); await gate; return T; };
      window.delayedOpen = pausedEditor.show(ref);
      await loading;
      await pausedEditor.type("print(2)");
      await pausedEditor.type("print(3)");
      return { ref, ids: pausedEditor.ids, png };
    })()`);
    if (target) {
      await A.send("Target.closeTarget", { targetId: target.targetId });
      origin.close();
    }
    const result = await B.ev(`(async () => {
      const { ref, ids, png } = ${JSON.stringify(info)};
      if (${kind === "headless" || kind === "freshAgent"}) {
        T.installAgentHistory({ load: async () => T, db: async () => hdb, IdbPatchStore: T.IdbPatchStore });
        await w.asAgent(author).write("${path}", { cells: [{ id: "c", code: "print(4)" }] },
          { base: (await w.read("${path}")).rev });
      } else {
        if (${plain}) {
          const rd = await w.read("${path}");
          await w.write("${path}", { ...rd.content, cells: [{ ...rd.content.cells[0], code: "print(4)" }] }, { base: rd.rev });
        }
        const replay = await (${editor})();
        const proto = IDBObjectStore.prototype, remove = proto.delete;
        let stopped = false;
        if (${kind === "abortAck"}) proto.delete = function(key) {
          const r = remove.call(this, key);
          if (!stopped && this.name === "pendingHistory" && key[0] === ref) {
            stopped = true;
            r.onsuccess = () => this.transaction.abort();
          }
          return r;
        };
        try { await replay.show(ref); } finally { proto.delete = remove; }
        const h = replay.page.nbHistory;
        await h.store.appending;
        if (${plain}) {
          const v = h.versions().at(-1);
          const ok = (stopped === ${kind === "abortAck"}) && replay.page.nb.cells()[0].ta.value === "print(4)" &&
            h.docAt(v.time).cells[0].code === "print(4)" && !h.metaOf(v.time)?.autosaveId && !h.metaOf(v.time)?.author;
          await replay.type("print(5)");
          replay.close();
          return { ok };
        }
        if (${kind === "raw"}) {
          const old = h.docAt(h.versions()[1].time);
          replay.page.nb.replace(old);
          await replay.page.nb.saved();
          await h.store.appending;
          const saved = await new T.IdbStore(w.main, ref).loadRecord();
          const image = doc => doc.cells[1]?.attachments?.["image.png"]?.["image/png"];
          const fresh = await new T.NotebookHistory(new T.IdbPatchStore(hdb, ref)).init();
          const ok = saved.cells[0].code === "print(2)" && [old, saved, ...fresh.versions().map(v => fresh.docAt(v.time))].every(doc => image(doc) === png);
          fresh.close();
          replay.close();
          return { ok };
        }
        replay.close();
      }
      const versions = await versionsOf(ref);
      return { ok: ids.every(id => versions.filter(v => v.meta?.autosaveId === id).length === 1),
        text: versions.map(v => v.cells[0]), step: versions.at(-1)?.meta?.step };
    })()`);
    if (!target) await A.ev(`(async () => { finishLoad(); await delayedOpen; pausedEditor.close(); return true; })()`);
    const text = (await B.ev(`versionsOf(${JSON.stringify(info.ref)})`)).map(v => v.cells[0]);
    const expected = ["print()", "print(2)", "print(3)"];
    if (kind !== "closed") expected.push(kind === "raw" ? "print(2)" : "print(4)");
    if (plain) expected.push("print(5)");
    check(result.ok && JSON.stringify(text) === JSON.stringify(expected) &&
      (!result.text || JSON.stringify(result.text) === JSON.stringify(expected)) &&
      (kind === "closed" || kind === "raw" || plain || result.step === "after"),
      "durable replay " + kind + " " + JSON.stringify({ result, text }));
  }
  // An opener may pause with an empty queue while the editor saves twice.
  const ordered = await A.ev(`(async () => {
    const { ref } = await w.create("/opening-race.ipynb", { content: { mode: "python", cells: [{ id: "c", code: "print()" }] } });
    const seed = await (${editor})();
    await seed.show(ref);
    seed.close();
    const e = await (${editor})();
    const proto = T.IdbPatchStore.prototype, latest = proto.latestVersionTime;
    let resume, paused;
    const waiting = new Promise(r => { paused = r; }), gate = new Promise(r => { resume = r; });
    proto.latestVersionTime = async function() {
      if (this.id === ref) { paused(); await gate; }
      return latest.call(this);
    };
    const opening = e.show(ref);
    try {
      await waiting;
      await e.type("print(3)");
      await e.type("print(4)");
    } finally { proto.latestVersionTime = latest; resume(); }
    await opening;
    const h = e.page.nbHistory;
    const live = h.versions().map(v => h.docAt(v.time).cells[0].code);
    e.close();
    const reopened = await (${editor})();
    await reopened.show(ref);
    reopened.close();
    return [live, (await versionsOf(ref)).map(v => v.cells[0])];
  })()`);
  check(ordered.every(v => JSON.stringify(v) === '["print()","print(3)","print(4)"]'),
    "opening preserves committed order " + JSON.stringify(ordered));

  // Finish two runs before their autosaves can append. The second flush
  // changes only unversioned state, so its ID will never name a version.
  const positions = await A.ev(`(async () => {
    const { ref } = await w.create("/run-order.ipynb", { content: { mode: "python",
      cells: [{ id: "x", code: "x = 0" }, { id: "y", code: "y = 2" }] } });
    const e = await (${editor})();
    await e.show(ref);
    const { nb, nbHistory: h } = e.page, before = h.head();
    const kernel = e.kernel;
    const journal = T.createJournal({ kernel, nb, history: () => h, notebookId: () => ref,
      textHash: () => T.textHash, reproducible: () => true });
    journal.workerName();
    const execute = cell => {
      const r = { gen: kernel.generation, kind: "code", mode: "python", cell: cell.id,
        code: cell.ta.value, ms: 1, t: Date.now(), out: "test" };
      kernel.emit("execute", r);
      kernel.emit("run", r);
    };
    await navigator.locks.request("sagebrush-history-replay:" + ref, () => {
      nb.setInput(nb.cells()[0], "x = 1");
      execute(nb.cells()[0]);
      nb.setMeta({ name: "unversioned" });
      execute(nb.cells()[1]);
    });
    await nb.saved();
    await h.store.appending;
    const plans = history => [before, history.head()].map(t => history.replayPlan(t).events.map(ev => ev.code));
    const live = plans(h);
    e.close();
    const fresh = await new T.NotebookHistory(new T.IdbPatchStore(hdb, ref)).init();
    const reopened = plans(fresh);
    // Deliberately insert out of order, with an earlier position for run
    // 11. Resume must take a prefix in numeric run order, even without IDs.
    fresh.close();
    const sid = "prefix";
    const other = await new T.NotebookHistory(new T.IdbPatchStore(hdb, "prefix-order")).init();
    const first = await other.keepVersion({ mode: "python", cells: [{ id: "x", code: "1" }] });
    const second = await other.keepVersion({ mode: "python", cells: [{ id: "x", code: "2" }] });
    other.journal([{ type: "session", id: sid, t: 0, seed: "seed" },
      ...[11, 2, 10].map(n => ({ type: "run", id: sid + ":" + n, sid, n, kind: "code",
        code: String(n), at: n === 10 ? second : first, t: 0 }))]);
    const prefix = [first, second].map(t => other.replayPlan(t).events.map(ev => ev.code));
    await other.store.appending;
    other.close();
    return { live, reopened, prefix, ids: e.ids.length };
  })()`);
  check(positions.ids >= 2 && [positions.live, positions.reopened].every(v => JSON.stringify(v) === '[[],["x = 1","y = 2"]]'),
    "Resume excludes both pending runs from the preceding version " + JSON.stringify(positions));
  check(JSON.stringify(positions.prefix) === '[["2"],["2","10","11"]]',
    "Resume keeps a prefix in session order " + JSON.stringify(positions.prefix));
  // An upgrade can leave a stamped record with no queue. An untracked
  // record put can also follow a queued revision. Reconcile both exactly once.
  for (const stamped of [true, false]) {
    const result = await A.ev(`(async () => {
      const { ref } = await w.create("/ahead-${stamped}.ipynb", { content: { mode: "python",
        cells: [{ id: "c", code: "print()" }, { id: "r", type: "raw", code: "image",
          attachments: { "a.png": { "image/png": "YWJj" } } }] } });
      const seed = await (${editor})();
      await seed.show(ref);
      seed.close();
      const store = new T.IdbStore(w.main, ref);
      const base = await store.loadRecord();
      if (!${stamped}) await store.save({ ...base, baseRev: base.rev,
        cells: [{ ...base.cells[0], code: "print(2)" }, base.cells[1]] }, { base, autosaveId: "queued" });
      const current = await store.loadRecord();
      const record = { ...current, rev: current.rev + 1, cells: [{ ...current.cells[0], code: "print(3)" }, current.cells[1]] };
      if (${stamped}) record.historyAutosaveId = "old-page:3";
      else delete record.historyAutosaveId;
      await w.mainTx("notebooks", "readwrite", st => st.put(record));
      for (let i = 0; i < 2; i++) {
        const e = await (${editor})();
        await e.show(ref);
        const h = e.page.nbHistory;
        const last = h.versions().at(-1).time;
        const doc = h.docAt(last);
        const ok = doc.cells[0].code === "print(3)" && doc.cells[1]?.attachments?.["a.png"]?.["image/png"] === "YWJj" &&
          h.metaOf(last)?.autosaveId === record.historyAutosaveId && !h.metaOf(last)?.author;
        e.close();
        if (!ok) return { failedOpen: i, text: doc.cells[0].code };
      }
      return (await versionsOf(ref)).map(v => v.cells[0]);
    })()`);
    check(JSON.stringify(result) === JSON.stringify(stamped ? ["print()", "print(3)"] : ["print()", "print(2)", "print(3)"]),
      "reconcile stored record once, stamped=" + stamped + " " + JSON.stringify(result));
  }
  for (const fault of ["history", "ack"]) {
    const result = await A.ev(`(async () => {
      const { ref } = await w.create("/fault-${fault}.ipynb", { content: { mode: "python", cells: [{ id: "c", code: "print()" }] } });
      const e = await (${editor})();
      await e.show(ref);
      const h = e.page.nbHistory;
      await h.store.appending;
      const history = ${fault === "history"}, method = history ? "put" : "delete";
      const proto = IDBObjectStore.prototype, original = proto[method];
      let stopped = false;
      proto[method] = function(row, ...args) {
        const r = original.call(this, row, ...args);
        if (!stopped && (history ? this.name === "history" && row.nb === ref && row.env.meta?.autosaveId :
            this.name === "pendingHistory" && row[0] === ref)) {
          stopped = true;
          r.onsuccess = () => this.transaction.abort();
        }
        return r;
      };
      try { await e.type("print(2)"); await h.store.appending; }
      finally { proto[method] = original; }
      const live = h.versions().map(v => h.docAt(v.time).cells[0].code);
      const saved = (await new T.IdbStore(w.main, ref).loadRecord()).cells[0].code;
      const pending = async () => w.main.objectStoreNames.contains("pendingHistory")
        ? await w.mainTx("pendingHistory", "readonly", st => st.getAll(IDBKeyRange.bound([ref, 0], [ref, Infinity]))) : [];
      const rows = await pending();
      if (history) await e.type("print(3)");
      e.close();
      const reopen = await (${editor})();
      await reopen.show(ref);
      await reopen.page.nbHistory.store.appending;
      const versions = await versionsOf(ref);
      reopen.close();
      return { stopped, live, saved, pending: rows.length, remaining: (await pending()).length,
        once: versions.filter(v => v.meta?.autosaveId === e.ids[0]).length,
        text: versions.map(v => v.cells[0]) };
    })()`);
    const expected = ["print()", "print(2)"];
    check(result.stopped && result.saved === "print(2)" && result.pending === 1 && !result.remaining && result.once === 1 &&
      JSON.stringify(result.live) === JSON.stringify(fault === "history" ? ["print()"] : expected) &&
      JSON.stringify(result.text) === JSON.stringify(fault === "history" ? [...expected, "print(3)"] : expected),
      "durable recovery after abort of " + fault + " " + JSON.stringify(result));
  }
  // Upgrade an existing record database with a non-default version.
  // Aborting the queue put must roll back the record, and permanent
  // removal must also erase an undrained copy of its contents.
  const upgraded = await A.ev(`(async () => {
    const name = "s6-legacy-main";
    await new Promise((ok, no) => {
      const r = indexedDB.open(name, 4);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("files");
        r.result.createObjectStore("notebooks", { keyPath: "id" }).put({ id: "old", rev: 1, cells: [{ id: "c", code: "old" }] });
      };
      r.onsuccess = () => { r.result.close(); ok(true); };
      r.onerror = () => no(r.error);
    });
    const db = await T.openDb(name);
    try {
      const st = new T.IdbStore(db, "old");
      const base = await st.loadRecord();
      const doc = { cells: [{ id: "c", code: "edited" }], baseRev: base.rev };
      const put = IDBObjectStore.prototype.put;
      let aborted = false;
      IDBObjectStore.prototype.put = function(...args) {
        const r = put.apply(this, args);
        if (this.name === "pendingHistory") r.onsuccess = () => this.transaction.abort();
        return r;
      };
      try { await st.save(doc, { base, autosaveId: "rollback" }); }
      catch { aborted = true; }
      finally { IDBObjectStore.prototype.put = put; }
      if (!aborted || (await st.loadRecord()).cells[0].code !== "old") return false;
      await st.save(doc, { base, autosaveId: "stored" });
      const patches = new T.IdbPatchStore(hdb, "old");
      const entry = await patches.pending(db, Infinity);
      await T.deleteNotebookRecord(db, "old");
      return entry.autosaveId === "stored" && entry.doc.cells[0].code === "edited" &&
        !await patches.pending(db, Infinity) && !await st.loadRecord();
    } finally { db.close(); }
  })()`);
  check(upgraded, "older notebook database upgrades, record and queue abort together, deletion erases both");
  // Clearing after two failed appends must not allow old queue entries
  // to recreate forgotten versions on the next open.
  const cleared = await A.ev(`(async () => {
    const { ref } = await w.create("/clear-retry.ipynb", { content: { mode: "python", cells: [{ id: "c", code: "print()" }] } });
    const e = await (${editor})();
    await e.show(ref);
    const h = e.page.nbHistory;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(row, ...args) {
      const r = put.call(this, row, ...args);
      if (this.name === "history" && row.nb === ref && row.env?.meta?.autosaveId) r.onsuccess = () => this.transaction.abort();
      return r;
    };
    try { await e.type("print(2)"); await e.type("print(3)"); }
    finally { IDBObjectStore.prototype.put = put; }
    await h.clear(e.page.nb.snapshot(), w.main);
    await h.store.appending;
    e.close();
    const next = await (${editor})();
    await next.show(ref);
    await next.page.nbHistory.store.appending;
    next.close();
    return (await versionsOf(ref)).map(v => v.cells[0]);
  })()`);
  check(JSON.stringify(cleared) === '["print(3)"]', "clear forgets queued versions too " + JSON.stringify(cleared));
  // Unopened notebooks: exercise the actual headless store, including the first recovery.
  await A.ev(`(async () => {
    T.registerJournalWriter("notebooks");
    T.registerJournalWriter("boards");
    await w.activateJournal();
    T.installAgentHistory({ load: async () => T, db: async () => hdb, IdbPatchStore: T.IdbPatchStore, IdbStore: T.IdbStore });
    window.agent = w.asAgent(author);
    window.record = ref => new T.IdbStore(w.main, ref).loadRecord();
  })()`);
  for (const input of ["native", "nbformat", "omitted"]) {
    const raw = await A.ev(`(async () => {
      const path = "/raw-${input}.ipynb";
      const attachments = { "image.png": { "image/png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC" } };
      const doc = code => ({ mode: "python", cells: [
        { id: "intro", type: "markdown", code }, { id: "raw", type: "raw", code: "See image.png", attachments },
      ] });
      const { ref } = await w.create(path, { content: doc("Intro") });
      const before = await record(ref);
      const content = ${input !== "nbformat"} ? doc("Heading") : { nbformat: 4, nbformat_minor: 5, metadata: {},
        cells: doc("Heading").cells.map(({ type, code, ...c }) => ({ ...c, metadata: {}, cell_type: type, source: code })) };
      if (${input === "omitted"}) delete content.cells[1].attachments;
      const error = await agent.write(path, content, { base: before.rev }).then(() => "", e => e.message);
      return { error, png: !!before.cells[1].attachments, unchanged: JSON.stringify(before) === JSON.stringify(await record(ref)),
        versions: (await versionsOf(ref)).length };
    })()`);
    check(raw.png && /raw cell attachments/.test(raw.error) && raw.unchanged && !raw.versions,
      `raw attachment refused before recovery (${input}): ${JSON.stringify(raw)}`);
  }
  // Stop just after the headless writer reads its base, before recovery can stamp it.
  await A.ev(`(async () => {
    const path = "/gone.ipynb", doc = code => ({ cells: [{ id: "c", code }] });
    window.gone = (await w.create(path, { content: doc("original") })).ref;
    const ready = new Promise(resolve => {
      window.__sbTestHeadless = stage => stage === "load" && new Promise(go => {
        window.resumeLoad = go;
        resolve(true);
      });
    });
    window.attempt = agent.write(path, doc("edited"), { base: (await record(gone)).rev }).then(() => "saved", e => e.code);
    return Promise.race([ready, attempt]);
  })()`);
  await B.ev(`(async () => {
    T.registerJournalWriter("notebooks");
    T.registerJournalWriter("boards");
    await w.remove("/gone.ipynb");
    return w.emptyTrash();
  })()`);
  const removed = await A.ev(`(async () => {
    const absent = !(await record(gone));
    resumeLoad();
    const result = await attempt;
    delete window.__sbTestHeadless;
    return { absent, result, restored: !!(await record(gone)), listed: (await w.list("/")).some(e => e.ref === gone) };
  })()`);
  check(removed.absent && removed.result === "missing" && !removed.restored && !removed.listed,
    "permanent deletion while recovery is pending stays permanent: " + JSON.stringify(removed));
  // Written again as it is, with no editor open: nothing new to keep, so nothing missed.
  const unchanged = await A.ev(`(async () => {
    const path = "/unchanged.ipynb", doc = code => ({ mode: "python", cells: [{ id: "c", type: "code", code }] });
    const { ref } = await w.create(path, { content: doc("a") });
    const first = await agent.write(path, doc("b"), { base: (await record(ref)).rev });
    const n = (await versionsOf(ref)).length;
    const second = await agent.write(path, doc("b"), { base: (await record(ref)).rev });
    return { late: [first.late ?? null, second.late ?? null], more: (await versionsOf(ref)).length - n, n };
  })()`);
  check(JSON.stringify(unchanged.late) === "[null,null]" && !unchanged.more && unchanged.n === 2,
    "a notebook written again as it is, under the journal: no version more, none said to be missed: " + JSON.stringify(unchanged));
  const aborted = await A.ev(`(async () => {
    const path = "/abort.ipynb", content = { mode: "python", cells: [
      { id: "c", code: "print(1)", n: "1", outputs: [{ output_type: "stream", name: "stdout", text: "1" }] },
    ] };
    const { ref } = await w.create(path, { content });
    const open = async () => {
      const store = await T.NB_JOURNAL_HOOK.store(w.main, ref);
      try { await store.load(); return await store.loadRecord(); } finally { await store.release(); }
    };
    const before = await open();
    let hit = false, failed = false;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (row, ...args) {
      const req = put.call(this, row, ...args);
      if (this.name === "notebooks" && row.id === ref && row.cells[0].code === "print(2)") {
        hit = true;
        req.onsuccess = () => this.transaction.abort();
      }
      return req;
    };
    try {
      await agent.write(path, { cells: [{ id: "c", code: "print(2)", outputs: [] }] }, { base: before.rev });
    } catch { failed = true; } finally { IDBObjectStore.prototype.put = put; }
    const unchanged = JSON.stringify(before) === JSON.stringify(await record(ref));
    const after = await open();
    const sameRecord = JSON.stringify(after) === JSON.stringify(before);
    const retry = await agent.write(path, { cells: [{ id: "c", code: "print(3)", outputs: [] }] }, { base: after.rev });
    const final = await open();
    return { hit, failed, unchanged, sameRecord, before: before.cells, after: after.cells, late: retry.late,
      final: final.cells[0], versions: (await versionsOf(ref)).map(v => v.cells[0]) };
  })()`);
  check(aborted.hit && aborted.failed && aborted.unchanged && aborted.sameRecord && aborted.before[0].outputs.length &&
    JSON.stringify(aborted.before) === JSON.stringify(aborted.after), "aborted record write stays aborted after recovery: " + JSON.stringify(aborted));
  check(!aborted.late && aborted.final.code === "print(3)" && !aborted.final.outputs.length &&
    JSON.stringify(aborted.versions) === '["print(1)","print(3)"]', "retry has only the committed versions: " + JSON.stringify(aborted));
  A.close(); B.close();
} catch (e) {
  fails.push("threw: " + (e?.stack ?? e));
} finally {
  chrome.kill();
  server.stop(true);
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(out, { recursive: true, force: true });
}
if (fails.length) { console.error(`FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ")); process.exit(1); }
console.log(`ok: an agent's changes kept in history, attributed (S6), ${checks} checks`);
process.exit(0);
