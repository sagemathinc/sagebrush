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
const built = await Bun.build({ entrypoints: [join(here, "test-agent-history.page.ts")], outdir: out, naming: "page.js", target: "browser", format: "esm" });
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
    // (a board: no agent versions yet, so refused)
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
  check(f.board.code === "invalid" && f.board.same, "an agent's write to a board (which keeps no agent versions yet) is refused, the board unchanged: " + JSON.stringify(f.board));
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
  // (a history in tab B that may not have merged A's latest version yet: the state before another change, the same as
  // that version, isn't kept again)
  const stale = await B.ev(`(async () => {
    const h = await new T.NotebookHistory(new T.IdbPatchStore(hdb, await refOf("/n.ipynb"))).init();
    const n0 = h.versions().length;
    const rd = await w.read("/n.ipynb");
    const got = await h.keep(rd.content, { author, step: "before" });
    await h.store.appending;
    const n1 = (await versionsOf(await refOf("/n.ipynb"))).length;
    h.close();
    return { got, n0, n1 };
  })()`);
  await A.ev(`(async () => { const rd = await loc.read("/n.ipynb"); const doc = JSON.parse(dec.decode(rd.bytes)); return (await loc.writeIfUnchanged("/n.ipynb", enc.encode(JSON.stringify({ ...doc, cells: [{ ...doc.cells[0], code: "a = 6" }] })), rd.sha256, by)).ok; })()`);
  const afterTwo = await A.ev(`versionsOf(nbRef).then((v) => v.slice(-2).map((x) => [x.meta?.step ?? null, x.cells[0]]))`);
  check(stale.got === null && JSON.stringify(afterTwo) === JSON.stringify([[null, "a = 5"], ["after", "a = 6"]]), "two tabs: the state before a change, already a version (another tab's), isn't kept again: " + JSON.stringify({ stale, afterTwo }));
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
    h.record(doc, h.docOfHead(), T.takeMissed(ref, h.versionKey(doc)) ?? undefined);
    await h.store.appending;
    const all = h.versions().map((v) => h.metaOf(v.time));
    r.after = all.map((m) => m?.step ?? null);
    r.lines = all.map((m, i) => T.versionLine(all, i));
    r.noteGone = T.takeMissed(ref, h.versionKey(doc)) === null;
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
    return r;
  })()`);
  check(tools.wrote && JSON.stringify(tools.kept) === JSON.stringify([["after", "Qwen Test"]]), "the file tools: an agent's write in this browser keeps its result attributed (its before already the latest version): " + JSON.stringify(tools.kept));
  check(tools.refused, "the file tools without an author: nothing written, nothing kept");
  check(tools.caps, "this browser's location keeps history (caps.history)");
  check(tools.authorFor?.actor === "agent:qwen-qwen3-coder-free" && tools.authorFor?.label === "Qwen3 Coder (free)" && tools.authorFor?.person === "Ada", "an open model's author: its configured name, its id as the actor, control characters dropped: " + JSON.stringify(tools.authorFor));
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
