// ci: web-runner order=486 runner=bun chrome
// "This browser" as a FileLocation (web/workspace/location-browser.ts) over a real workspace (api.ts, IndexedDB in
// Chromium): a notebook's or board's bytes are its JSON, read and written back whole (its cells kept) and sized; two
// creates at once of one name make one file; a write that changes under it is a typed conflict, its bytes copied at
// the call and the digest theirs; Trash is listed with where each went, and restores; a file made again at a path is a
// new version; a change that says which file it means is done to that one only; a copy keeps a notebook's pictures and
// whose it is; a quarantined workspace isn't writable.
//   CHROME=google-chrome bun web/workspace/test-location-browser.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = mkdtempSync(join(tmpdir(), "sb-location-browser-"));
const built = await Bun.build({ entrypoints: [join(here, "test-location-browser.page.ts")], outdir: out, naming: "page.js", target: "browser", format: "esm" });
if (!built.success) { console.error(built.logs.join("\n")); process.exit(1); }
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>location test</title>
<script type="module">
import { Workspace, browserLocation, imageFolder } from "/page.js";
window.Workspace = Workspace; window.browserLocation = browserLocation; window.imageFolder = imageFolder; window.ready = true;
</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/") return new Response(readFileSync(join(out, "index.html")), { headers: { "content-type": "text/html" } });
  if (p === "/page.js") return new Response(readFileSync(join(out, "page.js")), { headers: { "content-type": "text/javascript" } });
  return new Response("not found", { status: 404 });
} });
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-location-browser-chrome-"));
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
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { const t = setTimeout(() => no(new Error("socket didn't open")), 10000); ws.onopen = () => { clearTimeout(t); ok(); }; });
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; const t = setTimeout(() => { waiting.delete(id); no(new Error(method + " timed out")); }, 30000); waiting.set(id, (v) => { clearTimeout(t); ok(v); }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600)); return r?.result?.value; };
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 300 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(100);

  const r = await ev(`(async () => {
    const enc = new TextEncoder(), dec = new TextDecoder();
    const w = await Workspace.open({ name: "sb-loc-test-" + Math.random().toString(36).slice(2) });
    const loc = browserLocation(w);
    const r = {};
    // (a notebook and a board: their bytes are their JSON; written back whole; created from them; sized)
    const nb = { cells: [{ cell_type: "code", source: "1+1", metadata: {}, outputs: [], execution_count: null }], metadata: {}, nbformat: 4, nbformat_minor: 5 };
    await w.create("/n.ipynb", { content: nb });
    const read = await loc.read("/n.ipynb");
    r.nbJson = JSON.parse(dec.decode(read.bytes)).cells.length;
    await loc.create("/copy.ipynb", read.bytes);
    r.copyCells = (await w.read("/copy.ipynb")).content.cells?.length;
    const edited = JSON.parse(dec.decode(read.bytes)); edited.cells.push({ cell_type: "markdown", source: "two", metadata: {} });
    const wr = await loc.writeIfUnchanged("/n.ipynb", enc.encode(JSON.stringify(edited)), read.sha256);
    r.nbWrite = wr.ok === true && (await w.read("/n.ipynb")).content.cells.length === 2;
    await w.create("/b.board.json", {});
    const br = await loc.read("/b.board.json");
    const bw = await loc.writeIfUnchanged("/b.board.json", br.bytes, br.sha256);
    r.boardWrite = bw.ok === true;
    let bad = ""; try { await loc.create("/x.ipynb", enc.encode("not json")); } catch (e) { bad = e.code; }
    r.badDoc = bad;
    const listed = await loc.list("/");
    const nbe = listed.find((e) => e.path === "/n.ipynb"), be = listed.find((e) => e.path === "/b.board.json");
    r.sizes = { nb: nbe.size, nbBytes: (await loc.read("/n.ipynb")).bytes.length, board: be.size, boardBytes: (await loc.read("/b.board.json")).bytes.length };
    // (two creates of one name at once: one file, the first's; the other refused)
    const both = await Promise.allSettled([loc.create("/c.txt", enc.encode("one")), loc.create("/c.txt", enc.encode("two"))]);
    r.creates = both.map((x) => x.status + (x.status === "rejected" ? ":" + x.reason.code : ""));
    r.createKept = dec.decode((await w.read("/c.txt")).content);
    // (the bytes as given at the call: changed by the caller after, neither written nor hashed)
    await w.create("/d.txt", { content: enc.encode("abc") });
    const dr = await loc.read("/d.txt");
    const buf = enc.encode("new");
    const p = loc.writeIfUnchanged("/d.txt", buf, dr.sha256);
    buf.set(enc.encode("xyz"));
    const pw = await p;
    r.copied = { written: dec.decode((await w.read("/d.txt")).content), sha: pw.sha256, shaNow: (await loc.read("/d.txt")).sha256 };
    // (Trash: listed at /Trash, each with where it went; restore from there)
    await w.mkdir("/f1"); await w.mkdir("/f2");
    await w.create("/f1/t.txt", { content: enc.encode("1") }); await w.create("/f2/t.txt", { content: enc.encode("2") });
    const t1 = await loc.trash("/f1/t.txt"), t2 = await loc.trash("/f2/t.txt");
    r.trashedAs = [t1.path, t2.path];
    r.trashList = (await loc.list("/Trash")).map((e) => e.path).sort();
    r.trashDirList = loc.trashDir === "/Trash" && JSON.stringify((await loc.list(loc.trashDir)).map((e) => e.path).sort()) === JSON.stringify(r.trashList);
    r.restored = (await loc.restore(t1.path)).path;
    // (a file made again at a path: a new version)
    await w.create("/v.txt", { content: enc.encode("aaa") });
    const v1 = (await loc.versions(["/v.txt"]))[0].version;
    await loc.trash("/v.txt");
    await loc.create("/v.txt", enc.encode("bbb"));
    const v2 = (await loc.versions(["/v.txt"]))[0].version;
    r.versions = { v1, v2 };
    // (a document replaced between the adapter's read and its write is refused, the replacement
    //  kept; a save's digest is the stored document's, so the next save from it goes through)
    r.replaced = {};
    const theirsNb = { ...nb, cells: [{ ...nb.cells[0], source: "theirs" }] };
    for (const [p, a, b] of [["/r.ipynb", nb, theirsNb], ["/r.board.json", { nodes: [] }, { nodes: [{ id: "theirs" }] }]]) {
      await w.create(p, { content: a });
      const rr = await loc.read(p);
      const orig = w.write;
      w.write = async (...args) => { w.write = orig; await w.remove(p); await w.create(p, { content: b }); return orig.apply(w, args); };
      const res = await loc.writeIfUnchanged(p, rr.bytes, rr.sha256);
      w.write = orig;
      r.replaced[p] = { conflict: res.conflict === true, kept: JSON.stringify((await w.read(p)).content).includes("theirs") };
    }
    r.saves = {};
    for (const [p, text] of [["/s.ipynb", JSON.stringify(nb)], ["/s.board.json", JSON.stringify({ nodes: [] }, null, 2)]]) {
      await w.create(p, { content: JSON.parse(text) });
      const sr = await loc.read(p);
      const w1 = await loc.writeIfUnchanged(p, enc.encode(text), sr.sha256);
      const stored = (await loc.read(p)).sha256;
      const w2 = w1.ok ? await loc.writeIfUnchanged(p, enc.encode(text), w1.sha256) : w1;
      r.saves[p] = { first: !!w1.ok, digestIsStored: w1.sha256 === stored, second: !!w2.ok, versionIsRead: w2.version === (await loc.read(p)).version && w2.version === (await loc.versions([p]))[0].version && w2.version === (await loc.list("/")).find((e) => e.path === p)?.version };
    }
    // (paths with a trailing "/": as the workspace's; a document made again at a path: a new version)
    await loc.create("/copy2.ipynb/", read.bytes);
    r.slashCopy = (await w.read("/copy2.ipynb")).content.cells?.length;
    r.slashTrash = JSON.stringify((await loc.list("/Trash/")).map((e) => e.path).sort()) === JSON.stringify((await loc.list("/Trash")).map((e) => e.path).sort()) && (await loc.list("/Trash")).length > 0;
    // (what a Cloud volume's recreate relies on (cloud-boot.ts recreateVolume): renaming a folder onto one that's already
    //  there (a second tab mounted the new volume first) is refused, both folders and their files kept, never merged)
    await w.mkdir("/Cloud/gone"); await w.create("/Cloud/gone/mine.txt", { content: enc.encode("mine") });
    await w.mkdir("/Cloud/new"); await w.create("/Cloud/new/theirs.txt", { content: enc.encode("theirs") });
    let refused = "";
    try { await w.rename("/Cloud/gone", "/Cloud/new"); } catch (e) { refused = e.code; }
    const names = async (d) => (await w.list(d)).filter((e) => !e.trashed).map((e) => e.path).sort().join();
    r.ontoTaken = { refused, gone: await names("/Cloud/gone"), now: await names("/Cloud/new"), mine: dec.decode((await w.read("/Cloud/gone/mine.txt")).content) };
    // (a workspace whose clock stands still, both at their first revision: only the document's identity tells them apart)
    const wf = await Workspace.open({ name: "sb-loc-test-clock-" + Math.random().toString(36).slice(2), now: () => 1_000_000 });
    const lf = browserLocation(wf);
    await lf.create("/vv.ipynb", enc.encode(JSON.stringify(nb)));
    const dv1 = (await lf.versions(["/vv.ipynb"]))[0].version;
    await lf.trash("/vv.ipynb");
    await lf.create("/vv.ipynb", enc.encode(JSON.stringify(nb)));
    r.docVersions = dv1 !== (await lf.versions(["/vv.ipynb"]))[0].version;
    // (a change that says which file it means: another there now, or other bytes, refused and left; the file itself, done.
    //  A saved change is still that file, one made again isn't)
    const code = (p) => p.then(() => "done", (e) => e.code ?? String(e));
    const entry = async (p) => (await loc.list(p.slice(0, p.lastIndexOf("/")) || "/")).find((e) => e.path === p);
    const text = async (p) => { const x = await w.read(p).catch(() => null); return x ? dec.decode(x.content) : null; };
    r.same = {};
    for (const [p, a, b] of [["/i.txt", "a", "b"], ["/i.ipynb", JSON.stringify(nb), JSON.stringify(theirsNb)], ["/i.board.json", '{"nodes":[]}', '{"nodes":[{"id":"theirs"}]}']]) {
      await loc.create(p, enc.encode(a));
      const was = (await entry(p)).id, got = await loc.read(p);
      const wrote = await loc.writeIfUnchanged(p, enc.encode(b), got.sha256);
      const still = (await entry(p)).id === was;
      const stale = await code(loc.trash(p, { id: was, sha256: got.sha256 }));
      await loc.trash(p); await loc.create(p, enc.encode(a));
      const to = p.replace("/i", "/i2");
      r.same[p] = { wrote: !!wrote.ok, still, stale, rename: await code(loc.rename(p, to, { id: was })), trash: await code(loc.trash(p, { id: was })), there: !!(await entry(p)), own: await code(loc.rename(p, to, { id: (await entry(p))?.id })), after: !!(await entry(to)) };
    }
    await loc.create("/q.txt", enc.encode("first"));
    const went = await loc.trash("/q.txt");
    await loc.restore(went.path, { id: went.id }); await loc.rename("/q.txt", "/q-kept.txt");
    await loc.create("/q.txt", enc.encode("second"));
    const went2 = await loc.trash("/q.txt");
    r.putBack = { samePath: went.path === went2.path, first: await code(loc.restore(went.path, { id: went.id })), stays: (await text("/q.txt")) === null, second: await code(loc.restore(went2.path, { id: went2.id })), text: await text("/q.txt") };
    // (one that went there without an id of that time (from another device, or long ago): put back all the same)
    await loc.create("/noid.txt", enc.encode("noid"));
    const plain = await loc.trash("/noid.txt"), bare = (e) => { if (e?.trashed) delete e.trashed.id; return e; };
    const stat = w.stat.bind(w), must = w.mustStat.bind(w);
    w.stat = async (...a) => bare(await stat(...a)); w.mustStat = async (...a) => bare(await must(...a));
    const seen = (await loc.list("/Trash")).find((e) => e.path === plain.path);
    r.noId = await code(loc.restore(plain.path, { id: seen.id }));
    delete w.stat; delete w.mustStat;
    r.kinds = [await code(loc.rename("/i2.ipynb", "/i3.txt")), await code(loc.rename("/i2.txt", "/i3.board.json")), await code(loc.rename("/i2.txt", "/i3.md"))];
    await loc.create("/cp.txt", enc.encode("a")); const cpId = (await entry("/cp.txt")).id;
    await loc.trash("/cp.txt"); await loc.create("/cp.txt", enc.encode("b"));
    r.copySame = [await code(loc.copy(("/cp.txt"), "/cp2.txt", { id: cpId })), await code(loc.copy("/cp.txt", "/cp3.txt", { id: (await entry("/cp.txt")).id })), await loc.still("/cp.txt", cpId)];
    // (a copy: the workspace's own Duplicate. The person's notebook's copy is the person's; its pictures go with it)
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    await loc.createByPerson("/pic.ipynb", enc.encode(JSON.stringify(nb)));
    const pe = await w.stat("/pic.ipynb");
    r.folder = imageFolder("nb", pe.ref);
    await w.create(r.folder + "/p.png", { content: png });
    const pr = await w.read("/pic.ipynb");
    await w.write("/pic.ipynb", { ...pr.content, cells: [{ cell_type: "markdown", source: "![p](attachment:p)", metadata: {}, attachments: { p: { "sagebrush/file": r.folder + "/p.png" } } }] }, { base: pr.rev });
    r.copy = await loc.copy?.("/pic.ipynb", "/pic-copy.ipynb").then(async (e) => ({ path: e.path, left: e.left ?? 0, picture: Object.keys((await w.read("/pic-copy.ipynb")).content.cells[0].attachments?.p ?? {}), made: [pe.made, (await w.stat("/pic-copy.ipynb")).made] }), (e) => ({ error: String(e) }));
    {
    // (as another place keeps it: a notebook's .ipynb (its cells' types, outputs and pictures kept as files in it), a
    //  board's file; a copy in this browser with its pictures too; and in from another place, an nbformat 3 notebook's
    //  worksheets, an empty .ipynb, and JSON that's no notebook)
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGM4IScHQQxwFgBBAAYZPEVBlgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const oe = await w.create("/out.ipynb", { content: { nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "sagemath", display_name: "SageMath", language: "sage" } }, cells: [
      { id: "a1", cell_type: "code", source: "print(2^3)", metadata: {}, execution_count: 3, outputs: [{ output_type: "stream", name: "stdout", text: "8\\n" }] },
      { id: "a2", cell_type: "raw", source: "raw text", metadata: {} }] } });
    const at = "/Attachments/nb-" + oe.ref + "/pic.png";
    await w.create(at, { content: png });
    const od = (await w.read("/out.ipynb"));
    await w.write("/out.ipynb", { ...od.content, cells: [...od.content.cells, { id: "a3", type: "markdown", code: "![p](attachment:p.png)", attachments: { "p.png": { "sagebrush/file": at } } }] }, { base: od.rev });
    const pics = (nbj) => nbj.cells.map((c) => c.attachments?.["p.png"]?.["image/png"] ?? null).filter(Boolean).length;
    const o = JSON.parse(dec.decode((await loc.readOut("/out.ipynb")).bytes));
    r.out = { nbformat: o.nbformat, types: o.cells.map((c) => c.cell_type).join(), kernel: o.metadata.kernelspec?.name, text: [o.cells[0].outputs?.[0]?.text].flat().join(""), n: o.cells[0].execution_count, pics: pics(o) };
    await loc.copy("/out.ipynb", "/out2.ipynb");
    r.outCopy = pics(JSON.parse(dec.decode((await loc.readOut("/out2.ipynb")).bytes)));
    await w.remove(at);
    r.outMissing = (await loc.readOut("/out.ipynb")).missing;
    r.outBoard = JSON.parse(dec.decode((await loc.readOut("/b.board.json")).bytes)).nodes?.length === 0;
    await loc.create("/v3.ipynb", enc.encode(JSON.stringify({ nbformat: 3, nbformat_minor: 0, metadata: { name: "" }, worksheets: [{ cells: [{ cell_type: "code", input: "1 + 1", outputs: [], language: "python", collapsed: false, metadata: {} }] }, { cells: [{ cell_type: "markdown", source: "two", metadata: {} }] }] })));
    r.v3 = (await w.read("/v3.ipynb")).content.cells.map((c) => c.code).join();
    await loc.create("/touched.ipynb", new Uint8Array());
    r.touched = Array.isArray((await w.read("/touched.ipynb")).content.cells);
    r.notNb = ""; try { await loc.create("/no.ipynb", enc.encode('{"a": 1}')); } catch (e) { r.notNb = e.code; }
    }
    // (quarantined: not writable)
    r.writableBefore = loc.writable();
    w.durability = { state: "confirmed" };
    r.writableQuarantined = loc.writable();
    return r;
  })()`);
  check(r.nbJson === 1 && r.copyCells === 1, "a notebook read is its JSON, and created from those bytes keeps its cells: " + JSON.stringify({ read: r.nbJson, copy: r.copyCells }));
  check(r.nbWrite && r.boardWrite, "a notebook's and a board's bytes written back through writeIfUnchanged: " + JSON.stringify({ nb: r.nbWrite, board: r.boardWrite }));
  check(r.badDoc === "invalid", "bytes that aren't JSON for a notebook: refused (invalid): " + r.badDoc);
  check(r.sizes.nb === r.sizes.nbBytes && r.sizes.board === r.sizes.boardBytes && r.sizes.nb > 0, "a notebook's and a board's listed size is its JSON's: " + JSON.stringify(r.sizes));
  check(JSON.stringify(r.creates.slice().sort()) === JSON.stringify(["fulfilled", "rejected:exists"]) && r.createKept === "one", "two creates of one name at once: one file (the first), the other refused: " + JSON.stringify(r));
  check(r.copied.written === "new" && r.copied.sha === r.copied.shaNow, "a write's bytes copied at the call: the caller's later change neither written nor hashed: " + JSON.stringify(r.copied));
  check(r.trashedAs[0] !== r.trashedAs[1] && JSON.stringify(r.trashList) === JSON.stringify(r.trashedAs.slice().sort()) && r.restored === "/f1/t.txt", "Trash: listed at /Trash with where each went (two t.txt kept apart), and restored: " + JSON.stringify({ as: r.trashedAs, list: r.trashList, restored: r.restored }));
  check(r.versions.v1 !== r.versions.v2, "a file made again at a path: a new version: " + JSON.stringify(r.versions));
  check(Object.values(r.replaced).every((x) => x.conflict && x.kept) && Object.keys(r.replaced).length === 2, "a notebook or board replaced between the read and the write: a conflict, the replacement kept: " + JSON.stringify(r.replaced));
  check(Object.values(r.saves).every((x) => x.first && x.digestIsStored && x.second), "a save's digest is the stored document's: the next save from it goes through (notebook, pretty-printed board): " + JSON.stringify(r.saves));
  check(Object.values(r.saves).every((x) => x.versionIsRead), "a save's version is the one read, versions and list report for the unchanged document: " + JSON.stringify(r.saves));
  check(r.ontoTaken.refused === "exists" && r.ontoTaken.gone === "/Cloud/gone/mine.txt" && r.ontoTaken.now === "/Cloud/new/theirs.txt" && r.ontoTaken.mine === "mine", "a folder renamed onto one already there: refused (exists), both kept as they were, never merged: " + JSON.stringify(r.ontoTaken));
  check(r.trashDirList === true, "trashDir: /Trash, and listing it is the Trash");
  check(r.slashCopy === 1 && r.slashTrash, "a trailing '/': a copy keeps its cells, Trash lists the same: " + JSON.stringify({ copy: r.slashCopy, trash: r.slashTrash }));
  check(Object.keys(r.same).length === 3 && Object.values(r.same).every((x) => x.wrote && x.still && x.stale === "conflict"), "a file's id stays its own through a save; a delete meant for the bytes before it is refused: " + JSON.stringify(r.same));
  check(Object.values(r.same).every((x) => x.rename === "conflict" && x.trash === "conflict" && x.there), "a rename or a delete meant for a file made again since: refused, the one there left: " + JSON.stringify(r.same));
  check(Object.values(r.same).every((x) => x.own === "done" && x.after), "…meant for the one there: done: " + JSON.stringify(r.same));
  check(r.putBack.samePath && r.putBack.first !== "done" && r.putBack.stays && r.putBack.second === "done" && r.putBack.text === "second", "a put back means what went that time, not another under its name in the Trash: " + JSON.stringify(r.putBack));
  check(r.noId === "done", "an entry in the Trash without an id of that time: put back: " + r.noId);
  check(JSON.stringify(r.kinds) === JSON.stringify(["invalid", "invalid", "done"]), "a rename to a name of another kind (a notebook as text, text as a board): refused; another extension of the same kind: done: " + JSON.stringify(r.kinds));
  check(JSON.stringify(r.copySame) === JSON.stringify(["conflict", "done", false]), "a copy meant for a file replaced since: refused; for the one there: done: " + JSON.stringify(r.copySame));
  check(r.copy?.path === "/pic-copy.ipynb" && r.copy.left === 0 && JSON.stringify(r.copy.picture) === '["image/png"]' && r.copy.made[0] === "person" && r.copy.made[1] === "person", "a copy of the person's notebook: its picture in it, still the person's: " + JSON.stringify({ copy: r.copy, folder: r.folder }));
  check(r.docVersions, "a document made again at a path: a new version");
  check(JSON.stringify(r.out) === JSON.stringify({ nbformat: 4, types: "code,raw,markdown", kernel: "sagemath", text: "8\n", n: 3, pics: 1 }), "as another place keeps it: a notebook is its .ipynb, with its cells' types, kernel, outputs and pictures: " + JSON.stringify(r.out));
  check(r.outCopy === 1, "a notebook copied in this browser: its pictures with it: " + r.outCopy);
  check(r.outMissing === 1, "a picture whose file is gone: counted, so a move isn't made without it: " + r.outMissing);
  check(r.outBoard, "a board as another place keeps it: its .board.json");
  check(r.v3 === "1 + 1,two" && r.touched && r.notNb === "invalid", "in from another place: an nbformat 3 notebook's cells kept, an empty .ipynb a notebook, JSON with no cells refused: " + JSON.stringify([r.v3, r.touched, r.notNb]));
  check(r.writableBefore === true && r.writableQuarantined === false, "a quarantined workspace isn't writable: " + JSON.stringify({ before: r.writableBefore, quarantined: r.writableQuarantined }));
  ws.close();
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
console.log(`ok: "This browser" as a location over a real workspace, ${checks} checks`);
process.exit(0);
