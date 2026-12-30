// ci: checks.3 order=109 runner=bun
// The LaTeX editor's workspace for a file of a place (web/latex/place-ws.ts: a host's folders, or My files, through the
// Agents page): over a stand-in place (a Map of files with etags, or without them, as My files is), the terms the
// editor's page uses: the document by its fid; a read's revision, and the same one for the same version; a write over
// the revision read, and a conflict over another; create, and "exists"; nothing outside the document's folder; a change
// told of a file, or of its folder, as an op for each file the page has looked at there and in the folders below. And of a
// file of this browser's own (pageWorkspace): the workspace's own verbs, asked by message of the page around.
//   bun web/latex/test-latex-place-ws.mjs
import { join } from "node:path";
const { frameBridge, pageWorkspace, placeWorkspace } = await import(join(new URL(".", import.meta.url).pathname, "place-ws.ts"));
let failures = 0, passes = 0;
const ok = (c, msg, d) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && d !== undefined ? "  " + JSON.stringify(d).slice(0, 300) : "")); if (c) passes++; else failures++; };
const enc = (t) => new TextEncoder().encode(t), dec = (b) => new TextDecoder().decode(b);
const throws = async (p) => { try { await p; return null; } catch (e) { return e; } };

/** A place: files by path, each with an etag (or none, `etags` false); its change listener; what it was asked. */
function place(files, etags = true) {
  let n = 0;
  const f = new Map(Object.entries(files).map(([p, t]) => [p, { bytes: enc(t), etag: "e" + ++n }]));
  const listeners = new Set(), asked = [];
  const bridge = {
    hello: async () => ({}),
    read: async (p) => { asked.push(["read", p]); const x = f.get(p); return x ? { bytes: x.bytes, ...(etags ? { etag: x.etag } : {}) } : null; },
    stat: async (p) => { asked.push(["stat", p]); const x = f.get(p); return x ? { size: x.bytes.length, ...(etags ? { etag: x.etag } : {}) } : null; },
    write: async (p, bytes, o) => {
      asked.push(["write", p]);
      const x = f.get(p);
      if (o.create && x) return { exists: true };
      if (etags && o.etag && x && x.etag !== o.etag) return { conflict: true };
      const etag = "e" + ++n;
      f.set(p, { bytes, etag });
      return etags ? { etag } : {};
    },
    list: async (p) => [...f.keys()].filter((k) => k.slice(0, k.lastIndexOf("/")) === p).map((k) => ({ name: k.split("/").pop(), kind: "file", size: f.get(k).bytes.length })),
    act() {},
    onChange: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
  };
  return { f, bridge, asked, tell: (p) => { for (const cb of listeners) cb(p); }, change: (p, t) => f.set(p, { bytes: enc(t), etag: "e" + ++n }) };
}
const DOC = "/home/u/paper/main.tex", FID = "0123456789abcdef";
for (const etags of [true, false]) {
  const what = etags ? "a host (etags)" : "My files (no etags)";
  const P = place({ [DOC]: "\\documentclass{article}\\input{intro}", "/home/u/paper/intro.tex": "Intro.", "/home/u/secret.txt": "no" }, etags);
  const ws = placeWorkspace(P.bridge, FID, { path: DOC, address: "lite:" + DOC, place: "lite", label: "lite", acts: [] });
  const at = await ws.pathOfFile(FID);
  ok(at.ok && at.path === DOC && at.entry.fid === FID && (await ws.pathOfFile("ffff")).ok === false, `${what}: the document by its fid, and nothing by another`, at);
  const r1 = await ws.readUpTo(DOC, 1 << 20), r2 = await ws.readUpTo(DOC, 1 << 20);
  ok(dec(r1.content).includes("documentclass") && r1.entry.fid === FID && r1.entry.rev === r2.entry.rev, `${what}: a read, its revision the same for the same version`, [r1.entry, r2.entry]);
  const s1 = await ws.stat("/home/u/paper/intro.tex"), s2 = await ws.stat("/home/u/paper/intro.tex");
  ok(s1 && s1.kind === "file" && s1.updated === s2.updated && s1.fid === s2.fid && (await ws.stat("/home/u/paper/none.tex")) === undefined, `${what}: a sibling's stat, the same twice; a missing one undefined`, [s1, s2]);
  ok((await ws.stat("/home/u/secret.txt")) === undefined && (await throws(ws.readUpTo("/home/u/secret.txt", 99)))?.code === "forbidden" && (await throws(ws.write("/home/u/secret.txt", enc("x"), {})))?.code === "forbidden", `${what}: nothing outside the document's folder (stat, read, write)`);
  const inFolder = (await ws.list("/home/u/paper", { recursive: true })).map((e) => `${e.kind} ${e.path}`).sort();
  ok(inFolder.join() === `file /home/u/paper/intro.tex,file ${DOC}` && (await ws.list("/home/u")).length === 0 && (await ws.list("/etc")).length === 0, `${what}: the document's folder listed, and none outside it`, inFolder);
  ok((await throws(ws.readUpTo(DOC, 5)))?.code === "limit", `${what}: a read past its bound refused (limit)`);
  const w = await ws.write(DOC, enc("mine"), { fid: FID, base: r1.entry.rev });
  ok(dec(P.f.get(DOC).bytes) === "mine" && w.rev !== r1.entry.rev, `${what}: a write over the revision read: written, a new revision`, w);
  const r3 = await ws.readUpTo(DOC, 1 << 20);
  ok(r3.entry.rev === w.rev, `${what}: read again, its revision the write's`, [r3.entry.rev, w.rev]);
  P.change(DOC, "theirs, written elsewhere");
  const c = await throws(ws.write(DOC, enc("mine again"), { fid: FID, base: w.rev }));
  ok(c?.code === "conflict" && dec(P.f.get(DOC).bytes) === "theirs, written elsewhere", `${what}: a write over a revision that isn't the place's now: a conflict, theirs kept`, c?.message);
  ok((await throws(ws.createByPerson("/home/u/paper/intro.tex", { content: enc("x") })))?.code === "exists" && (await ws.createByPerson(DOC + ".comments.json", { content: enc("{}") })).path === DOC + ".comments.json", `${what}: create: "exists" for one there, made for one that isn't`);
  // (another page's, later: the same version has the same revision, another one another; a text kept is a file beside it)
  const later = placeWorkspace(P.bridge, FID, { path: DOC, address: "lite:" + DOC, place: "lite", label: "lite", acts: [] });
  const intro = "/home/u/paper/intro.tex", v1 = (await ws.readUpTo(DOC, 1 << 20)).entry.rev, i1 = (await ws.readUpTo(intro, 1 << 20)).entry.rev;
  const i2 = (await later.readUpTo(intro, 1 << 20)).entry.rev, v2 = (await later.readUpTo(DOC, 1 << 20)).entry.rev;
  ok(v1 === v2 && i1 === i2 && v1 !== i1 && [v1, i1].every((r) => Number.isSafeInteger(r) && r > 0), `${what}: a version's revision is the same in a page opened later`, [v1, v2, i1, i2]);
  const k1 = await ws.keepVersion({ path: DOC }, enc("not saved")), k2 = await ws.keepVersion({ path: DOC }, enc("nor this"));
  const beside = (k) => dec(P.f.get("/home/u/paper/" + k).bytes);
  ok(k1 === "main (unsaved).tex" && k2 === "main (unsaved 2).tex" && beside(k1) === "not saved" && beside(k2) === "nor this", `${what}: a text kept as a version is a file beside it, never over another`, [k1, k2]);
  const seen = [];
  ws.watch((ch) => seen.push(...ch.ops.map((o) => o.path)));
  await ws.stat("/home/u/paper/parts/item.tex");
  await ws.stat("/home/u/paper/parts/one/a.tex");
  P.tell("/home/u/paper/intro.tex");
  P.tell("/home/u/paper");
  ok(seen[0] === "/home/u/paper/intro.tex" && seen.includes(DOC) && seen.filter((p) => p === "/home/u/paper/intro.tex").length === 2 && seen.includes("/home/u/paper/parts/item.tex") && !seen.includes("/home/u/secret.txt"), `${what}: a change of a file: its op; of its folder: one for each file looked at there and below`, seen);
  ok(seen.filter((p) => p === "/home/u/paper/parts/one/a.tex").length === 1, `${what}: a folder's change reaches a file looked at in a folder inside it`, seen);
  seen.length = 0; P.tell("/home/u/paper/parts"); P.tell("/home/u/paper/part");
  ok(seen.join() === "/home/u/paper/parts/item.tex,/home/u/paper/parts/one/a.tex", `${what}: only the files in that folder, not one whose name begins the same`, seen);
}
// ---- a file of this browser's own
{
  const heard = new Set(), sent = [];
  globalThis.addEventListener = (t, f) => { if (t === "message") heard.add(f); };
  globalThis.location = { origin: "https://here" };
  const around = { postMessage: (m, to) => { structuredClone(m); sent.push(m); answer(m, to); } };
  const say = (data, source = around, origin = "https://here") => { for (const f of heard) f({ data, source, origin }); };
  let reply = () => ({ value: null });
  const answer = (m) => queueMicrotask(() => say({ t: "place-reply", fid: FID, id: m.id, ...reply(m) }));
  const ws = pageWorkspace(frameBridge(around, FID));
  reply = (m) => ({ value: { did: m.verb } });
  const got = [await ws.pathOfFile("f"), await ws.stat("/a/../b"), await ws.readUpTo("/x", 5), await ws.list("/", { recursive: true })];
  ok(got.map((x) => x.did).join() === "pathOfFile,stat,readUpTo,list" && sent.every((m) => m.op === "files") && JSON.stringify(sent[3].args) === '["/",{"recursive":true}]', "this browser's own: each verb asked as it is", sent);
  let asked = 0;
  await ws.write("/x", enc("t"), { fid: "f", base: 3, admit: () => asked++ });
  await ws.createByPerson("/y", { content: enc("t"), signal: new AbortController().signal });
  const [w, c] = sent.slice(-2);
  ok(asked === 1 && Object.keys(w.args[2]).join() === "fid,base" && Object.keys(c.args[1]).join() === "content", "…a write's own check is asked here, its answer needed", [w, c]);
  const n = sent.length, stale = await throws(ws.write("/x", enc("t"), { admit: () => { throw Object.assign(new Error("stale"), { code: "stale" }); } })), stopped = await throws(ws.createByPerson("/y", { signal: AbortSignal.abort() }));
  ok(stale?.code === "stale" && !!stopped && sent.length === n, "…and refused by it, or stopped: nothing is sent", [stale?.message, stopped?.message]);
  reply = () => ({ error: "changed", code: "conflict" });
  ok((await throws(ws.write("/x", enc("t"), {})))?.code === "conflict", "…a refusal there comes with its code");
  const ops = [], off = ws.watch((ch) => ops.push(...ch.ops.map((o) => o.to)));
  say({ t: "place-ops", fid: FID, ops: [{ path: "/x", to: "/z" }] });
  say({ t: "place-ops", fid: FID, ops: [{ path: "/x", to: "/not-its" }] }, {});
  say({ t: "place-ops", fid: FID, ops: [{ path: "/x", to: "/other-site" }] }, around, "https://there");
  off();
  say({ t: "place-ops", fid: FID, ops: [{ path: "/x", to: "/later" }] });
  ok(ops.join() === "/z", "…a change is told as it was, only by the page around, till it's let go", ops);
  const before = ws.others;
  globalThis.__sbOthersWhy = () => "another account";
  ok(before === false && ws.others === true && ws.othersWhy === "another account", "…and why nothing more is kept from here, as the page around has it");
}
console.log(failures ? `${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
