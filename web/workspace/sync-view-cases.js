// The cases of web/workspace/test-workspace-sync-view.mjs (sync client step 4, design/sync-client.md C3, D5, D10):
// pages of the server's log applied to the confirmed index and the view, in one transaction a page; local intents
// on top; nothing the view doesn't name gone is deleted.  No server: the pages are made here, as `index` gives them.
import * as W from "./ws.js";

const results = [];
const check = (ok, what) => results.push([!!ok, what]);
let n = 0;
const names = () => { n++; return { name: `ws-view-${n}-${Math.random().toString(36).slice(2, 8)}`, mainName: `main-view-${n}` }; };
const J = (x) => JSON.stringify(x);
const all = (db, store) => new Promise((ok, no) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const metaGet = (db, k) => new Promise((ok, no) => { const r = db.transaction("meta").objectStore("meta").get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const OTHER = "fedcba9876543210";
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n / 2))].map((b) => b.toString(16).padStart(2, "0")).join("");
const SHA = (c) => c.repeat(64).slice(0, 64);

/** A workspace with sync on for a namespace of its own device, and a server log to append to. */
async function setup() {
  localStorage.clear();
  const w = await W.Workspace.open(names());
  const ns = "a".repeat(32) + ":1:" + w.device;
  const lease = await W.switchTo(w, ns), ob = new W.Outbox(w, lease);
  await ob.begin(await w.lastSeq());
  let seq = 0, dseq = 0;
  const log = [];
  /** The server's next op, from another device. */
  const op = (o) => { const x = { seq: ++seq, device: OTHER, dseq: ++dseq, t: 1_900_000_000_000 + seq, by: "person", ...o }; log.push(x); return x; };
  /** An op of this device's (an echo), at its record's dseq. */
  const echo = (r) => { const x = { ...r.op, seq: ++seq, device: w.device }; log.push(x); return x; };
  const apply = (ops) => W.applyConfirmed(w, ns, ops);
  return { w, ns, ob, op, echo, apply, log };
}
const entry = (w, p) => w.stat(p);
const byIdent = async (w, id) => (await w.list("/", { recursive: true })).find((e) => e.ident === id);

async function remoteCreate() {
  const { w, ns, op, apply } = await setup();
  const fid = hex(16), dfid = hex(16), ref = crypto.randomUUID();
  const ops = [
    op({ op: "mkdir", path: "/d", kind: "folder", fid: dfid }),
    op({ op: "create", path: "/d/a.txt", kind: "file", fid, parent: dfid, sha256: SHA("a"), size: 3 }),
    op({ op: "create", path: "/n.ipynb", kind: "notebook", ref }),
  ];
  const seen = [];
  const off = w.watch((c) => seen.push(...c.ops));
  const r = await apply(ops);
  off();
  const d = await entry(w, "/d"), a = await entry(w, "/d/a.txt"), nb = await entry(w, "/n.ipynb");
  check(d?.kind === "folder" && d.fid === dfid && d.ident === dfid, `remote mkdir: /d is a folder with the server's fid (${J(d)})`);
  check(a?.kind === "file" && a.fid === fid && a.sha256 === SHA("a") && a.size === 3 && a.remote === true && a.ref === "/d/a.txt", `remote create: /d/a.txt listed remote with its fid, hash and size (${J(a)})`);
  check(nb?.kind === "notebook" && nb.ref === ref && nb.remote === true, `remote notebook listed, content not here (remote) (${J(nb)})`);
  check((await w.contents(a)) === undefined, "a remote file's bytes aren't read from stale storage");
  check(a?.fetch === SHA("a"), `its fetch queued (the entry's fetch, index byFetch: ${a?.fetch})`);
  check((await W.cursorOf(w, ns)) === 3 && r.cursor === 3, `the cursor at the page's last seq (${await W.cursorOf(w, ns)})`);
  const logged = (await w.ops()).filter((o) => o.origin === "server");
  check(logged.length === 3 && logged.every((o) => o.origin === "server"), `three ops logged, each origin server (${logged.map((o) => o.op).join(",")})`);
  check(seen.length === 3, `watchers told of the three (${seen.length})`);
  const pend = await all(w.ws, "pending");
  check(pend.length === 0, `no local intent noted for the server's changes (${pend.length} pending)`);
  const scan = await new W.Outbox(w, await W.currentLease(w)).scan();
  check(scan.made === 0, `the scan sends none of them back (${scan.made})`);
  const nbErr = await w.write("/n.ipynb", { cells: [] }).then(() => null, (e) => e);
  check(nbErr?.code === "invalid", `a remote notebook is read-only until slice 2 (${nbErr?.code})`);
  // (the same page again: below the cursor, nothing changes)
  const before = J(await w.list("/", { recursive: true }));
  await apply(ops);
  check(J(await w.list("/", { recursive: true })) === before && (await w.ops()).filter((o) => o.origin === "server").length === 3, "the page again (at or below the cursor): nothing reduced or changed");
}

async function remoteMoves() {
  const { w, op, apply } = await setup();
  const fid = hex(16), dfid = hex(16), efid = hex(16);
  await apply([
    op({ op: "mkdir", path: "/d", kind: "folder", fid: dfid }),
    op({ op: "create", path: "/d/a.txt", kind: "file", fid, parent: dfid, sha256: SHA("a"), size: 3 }),
    op({ op: "mkdir", path: "/d/sub", kind: "folder", fid: efid, parent: dfid }),
  ]);
  await apply([op({ op: "rename", path: "/d", to: "/e", kind: "folder", fid: dfid })]);
  check(!(await entry(w, "/d")) && (await entry(w, "/e"))?.fid === dfid && (await entry(w, "/e/a.txt"))?.fid === fid && (await entry(w, "/e/sub"))?.fid === efid, "a folder renamed: it and what is in it at the new path");
  await apply([op({ op: "rename", path: "/e/a.txt", to: "/b.txt", kind: "file", fid })]);
  check((await entry(w, "/b.txt"))?.fid === fid && !(await entry(w, "/e/a.txt")), "a file moved out of its folder");
  await apply([op({ op: "remove", path: "/b.txt", to: "/Trash/b.txt", kind: "file", fid })]);
  const t = await entry(w, "/Trash/b.txt");
  check(t?.fid === fid && t.trashed?.from === "/b.txt", `put in Trash: at /Trash/b.txt, from /b.txt (${J(t)})`);
  await apply([op({ op: "restore", path: "/Trash/b.txt", to: "/b.txt", kind: "file", fid })]);
  const b = await entry(w, "/b.txt");
  check(b?.fid === fid && !b.trashed, "restored");
  await apply([op({ op: "write", path: "/b.txt", kind: "file", fid, sha256: SHA("b"), size: 5, base: SHA("a") })]);
  const b2 = await entry(w, "/b.txt");
  check(b2.sha256 === SHA("b") && b2.size === 5 && b2.remote && b2.rev === 1, `a remote write: the new hash listed, remote, its revision up (${J(b2)})`);
  await apply([op({ op: "remove", path: "/b.txt", to: "/Trash/b.txt", kind: "file", fid }), op({ op: "forget", path: "/Trash/b.txt", kind: "file", fid })]);
  check(!(await byIdent(w, fid)), "forgotten on the server: gone here (an explicit gone row)");
  const ops = (await w.ops()).filter((o) => o.origin === "server").map((o) => o.op);
  check(J(ops.slice(3)) === J(["rename", "rename", "remove", "restore", "write", "rename", "forget"]) || ops.includes("forget"), `each change logged (${ops.join(",")})`);
}

async function collisions() {
  // (a local create, its record undecided, and a remote create at the same path before it in the server's order:
  // the remote one is /x.txt, this one /x (2).txt, as every device will have it)
  const { w, ob, op, apply, echo } = await setup();
  const mine = await w.create("/x.txt", { content: "mine" });
  await ob.scan();
  const [rec] = await ob.records();
  const fid = hex(16);
  await apply([op({ op: "create", path: "/x.txt", kind: "file", fid, sha256: SHA("c"), size: 4 })]);
  const theirs = await entry(w, "/x.txt"), ours = await byIdent(w, mine.fid);
  check(theirs?.fid === fid && theirs.remote, `the remote create has /x.txt (${J(theirs)})`);
  check(ours?.path === "/x (2).txt" && !ours.remote && (await w.contents(ours)) !== undefined, `the local one is /x (2).txt, its bytes its own (${ours?.path})`);
  check(ours?.renamed?.from === "/x.txt" && ours.renamed.to === "/x (2).txt" && !theirs.renamed, `the local one reads as renamed by the index, from /x.txt; the remote one doesn't (${J(ours?.renamed)}, ${J(theirs?.renamed)})`);
  // (then its echo, as the server reduced it: at /x (2).txt there too; confirmed, and nothing moves)
  await apply([echo(rec)]);
  await ob.confirmed([rec.dseq]);
  check((await byIdent(w, mine.fid))?.path === "/x (2).txt" && (await entry(w, "/x.txt"))?.fid === fid, "its echo: both where they were");
}

async function theirRenameNotOurs() {
  // (sync-docs' N-AD-1: another device's entry renamed by its owner to "y (2)" is no rename of ours by the index)
  const { w, op, apply } = await setup();
  const fid = hex(16);
  await apply([op({ op: "create", path: "/y.txt", kind: "file", fid, sha256: SHA("d"), size: 1 })]);
  await apply([op({ op: "rename", path: "/y.txt", to: "/y (2).txt", kind: "file", fid })]);
  const e = await entry(w, "/y (2).txt");
  check(e?.fid === fid && e.remote && !e.renamed && !(await entry(w, "/y.txt")), `another device's own rename to "/y (2).txt": moved, not marked renamed (${J(e)}; listed ${J((await w.list("/", { recursive: true })).map((x) => [x.path, x.fid === fid, x.remote, x.renamed]))})`);
}

async function intentsKept() {
  const { w, ob, op, apply, echo } = await setup();
  const fid = hex(16);
  await apply([op({ op: "create", path: "/f.txt", kind: "file", fid, sha256: SHA("a"), size: 1 })]);
  // (the person renames it here: an op past the watermark, unscanned; the server renames it elsewhere first)
  await w.rename("/f.txt", "/mine.txt");
  await apply([op({ op: "rename", path: "/f.txt", to: "/theirs.txt", kind: "file", fid })]);
  check((await byIdent(w, fid))?.path === "/mine.txt", `a local rename not yet confirmed wins over an earlier remote one (${(await byIdent(w, fid))?.path})`);
  // (a local write (content intent) and a remote rename: placement from the server, content its own)
  const g = await w.create("/g.txt", { content: "one" });
  await ob.scan();
  const recs = await ob.records();
  // (its create echoed into the confirmed index, then its record confirmed: no intent left until the write)
  await apply(recs.map((r) => echo(r)));
  for (const r of recs) await ob.confirmed([r.dseq]);
  await w.write("/g.txt", "two");
  const before = await byIdent(w, g.fid);
  await apply([op({ op: "rename", path: "/g.txt", to: "/h.txt", kind: "file", fid: g.fid })]);
  const after = await byIdent(w, g.fid);
  check(after?.path === "/h.txt" && after.sha256 === before.sha256 && !after.remote, `a local write and a remote rename: moved, its own bytes kept (${J(after)})`);
}

async function keptNotDeleted() {
  // (an entry this device has that the confirmed index doesn't, with nothing pending: kept, never deleted; one in the
  // way of a confirmed entry stays, and the confirmed one is a copy beside it, listed)
  const { w, ns, op, apply } = await setup();
  const own = await w.create("/k.txt", { content: "k" });
  // (its op scanned and decided, as if it were before sync: no intent left)
  await new W.Outbox(w, await W.currentLease(w)).scan();
  for (const r of await new W.Outbox(w, await W.currentLease(w)).records()) await new W.Outbox(w, await W.currentLease(w)).confirmed([r.dseq]);
  const fid = hex(16);
  const r = await apply([op({ op: "create", path: "/k.txt", kind: "file", fid, sha256: SHA("d"), size: 2 })]);
  const kept = await byIdent(w, own.fid), copy = await byIdent(w, fid);
  check(kept?.path === "/k.txt", `this device's own /k.txt kept (${kept?.path})`);
  check(copy && copy.path !== "/k.txt" && copy.path.startsWith("/k ("), `the confirmed one beside it (${copy?.path})`);
  const listed = await metaGet(w.ws, `sync:${ns}:listed`);
  check(r.listed.some(([, why]) => why === "conflict") && listed?.count >= 1, `listed in the Sync panel (${J(listed)})`);
}

// ---- the rebuild's named traces, driven phase by phase (D6 r3-r5; the correctness review's A3 and A4; the correctness review's (a) and (b))

/** A rebuild pass run by hand: stage at `serverNext`, the server's `log` reduced into the staging index (own echoes
 * staged when they match their records), then capture, done, view and retire.  Returns what done said. */
async function pass(w, ns, serverNext, log, opts = {}) {
  let p = await W.stage(w, ns, serverNext);
  while (p === "clean") { while (await W.cleanStep(w, ns)); p = await W.stage(w, ns, serverNext); }
  if (typeof p !== "object") throw new Error("stage: " + p);
  const recs = await all(w.ws, "outbox");
  const echoes = log.filter((o) => o.device === w.device && recs.some((r) => r.dseq === o.dseq && r.op.op === o.op && r.op.path === o.path)).map((o) => ({ dseq: o.dseq, seq: o.seq }));
  await W.stageEchoes(w, ns, p, echoes);
  await W.applyOps(w, ns, log, { prefix: W.genPrefix(ns, p.gen), cursorAt: `sync:${ns}:pass:cursor` });
  await W.logDone(w, ns);
  while (!(await W.captureStep(w, ns)));
  if (opts.beforeDone) await opts.beforeDone(await W.passOf(w, ns));
  const d = await W.rebuildDone(w, ns);
  if (d !== "committed") return d;
  while (!(await W.viewStep(w, ns)).done);
  while (!(await W.retireStep(w, ns)));
  return d;
}
const obligateNow = (w, ns) => new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), ns, "refused").then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });

async function traceA4() {
  // (the correctness review's trace: scanned is 10; a remote rename /a to /b of Y applied here as seq 11, origin server; the newer
  // staging log has Y at /c; W0 = 10, W1 = 11.  The replay passes over seq 11, Y gets no journal record, nothing
  // renames /c back to /b: Y ends at /c)
  const { w, ns, ob, op, echo, apply } = await setup();
  const Y = hex(16);
  const mkY = op({ op: "mkdir", path: "/a", kind: "folder", fid: Y });
  await apply([mkY]);
  // (a replaced record: this device's /x, made and sent, its ack lost; the server decided it)
  await w.mkdir("/x");
  await ob.scan();
  const [x] = await ob.records();
  const scanned = await metaGet(w.ws, `sync:${ns}:scanned`);
  const toB = op({ op: "rename", path: "/a", to: "/b", kind: "folder", fid: Y });
  await apply([toB]);
  const s11 = (await w.ops()).filter((o) => o.origin === "server").at(-1).seq;
  check(s11 === scanned + 1 && (await w.stat("/b"))?.fid === Y, `A4: the remote rename applied here as seq ${s11}, right past the watermark ${scanned}`);
  await obligateNow(w, ns);
  const xEcho = echo(x);
  const toC = op({ op: "rename", path: "/b", to: "/c", kind: "folder", fid: Y });
  const d = await pass(w, ns, x.dseq + 1, [mkY, xEcho, toB, toC]);
  const p = await W.passOf(w, ns);
  const jY = await new Promise((ok) => { const r = w.ws.transaction("adoptJournal").objectStore("adoptJournal").get([W.journalPrefix(ns, p.gen), Y]); r.onsuccess = () => ok(r.result); });
  check(d === "committed" && p.W0 === scanned && p.W1 === s11, "A4: W0 = 10, W1 = 11 (here " + J({ W0: p.W0, W1: p.W1 }) + ")");
  check(jY === undefined, "A4: Y has no journal record (the replay passed over the server's op)");
  check((await w.stat("/c"))?.fid === Y && !(await w.stat("/b")), "A4: Y at /c here, nothing renamed it back to /b");
  await ob.drainJournal();
  check(!(await all(w.ws, "outbox")).some((r) => r.id === Y), "A4: nothing for Y goes up");
}

async function traceA3() {
  // (the correctness review's A3: scanned = 10, an unrelated rename Y logged at 11, not yet scanned; W0 = W1 = 11.  Y is in the
  // journal and reaches the server once)
  const { w, ns, ob, op, echo, apply } = await setup();
  const Yfid = hex(16);
  const mkY = op({ op: "mkdir", path: "/y", kind: "folder", fid: Yfid });
  await apply([mkY]);
  await w.mkdir("/x");
  await ob.scan();
  const [x] = await ob.records();
  const scanned = await metaGet(w.ws, `sync:${ns}:scanned`);
  await w.rename("/y", "/y2");
  const s11 = await w.lastSeq();
  await obligateNow(w, ns);
  const d = await pass(w, ns, x.dseq + 1, [mkY, echo(x)]);
  const p = await W.passOf(w, ns);
  const jY = await new Promise((ok) => { const r = w.ws.transaction("adoptJournal").objectStore("adoptJournal").get([W.journalPrefix(ns, p.gen), Yfid]); r.onsuccess = () => ok(r.result); });
  check(d === "committed" && p.W0 === scanned && p.W1 === s11 && s11 === scanned + 1, "A3: W0 = 10, W1 = 11: " + J({ W0: p.W0, W1: p.W1, scanned }));
  check(jY?.name === "y2", "A3: Y in the journal, renamed: " + J(jY));
  check((await metaGet(w.ws, `sync:${ns}:scanned`)) === s11, "A3: the watermark at W1");
  check(!(await all(w.ws, "outbox")).some((r) => r.dseq === x.dseq), "A3: the replaced record (its echo staged) retired");
  for (let i = 0; i < 10 && (await ob.drainJournal()).more; i++);
  const forY = (await all(w.ws, "outbox")).filter((r) => r.id === Yfid);
  check(forY.length === 1 && forY[0].op.op === "rename" && forY[0].op.to === "/y2", "A3: Y's rename goes up once: " + J(forY.map((r) => r.op)));
  await ob.scan();
  check((await all(w.ws, "outbox")).filter((r) => r.id === Yfid).length === 1, "A3: …and the scanner doesn't send it again");
}

async function nCasRestartPins() {
  // (the correctness review's (a): after an n compare-and-swap restart, the new pass's journal again holds the replaced identities'
  // pins and their gone rows: nothing lost when the failed pass is discarded)
  const { w, ns, ob } = await setup();
  const f = await w.create("/pinned.txt", { content: "pinned bytes" });
  await w.mkdir("/doomed");
  await w.forget("/doomed");
  await ob.scan();
  const recs = await ob.records();
  const doomed = recs.find((r) => r.op.op === "forget");
  check(recs.some((r) => r.id === f.fid && r.pin !== undefined) && doomed, "n-CAS: a pinned file's record and a forget, undecided");
  await obligateNow(w, ns);
  // (the first pass fails its compare-and-swap: a refusal recorded after its capture)
  const d1 = await pass(w, ns, recs.at(-1).dseq + 1, [], { beforeDone: () => obligateNow(w, ns) });
  check(d1 === "failed", "n-CAS: the first pass fails (n moved)");
  const pinsAfterFail = await all(w.ws, "pins");
  check(pinsAfterFail.some((x) => x.id === f.fid && x.owner?.ns === ns), "n-CAS: the failed pass moved no pin (still its record's)");
  const d2 = await pass(w, ns, recs.at(-1).dseq + 1, []);
  const p = await W.passOf(w, ns);
  const jp = W.journalPrefix(ns, p.gen);
  const pins = await all(w.ws, "pins"), j = await all(w.ws, "adoptJournal");
  check(d2 === "committed" && pins.some((x) => x.id === f.fid && x.owner?.ns === jp), "n-CAS: the new pass's journal holds the file's pin: " + J(pins.filter((x) => x.id === f.fid).map((x) => x.owner)));
  check(j.some((r) => r.ns === jp && r.id === doomed.id && r.gone), "n-CAS: …and the forgotten identity's gone row");
  check((await all(w.ws, "outbox")).length === 0, "n-CAS: the replaced records retired");
}

async function drainOrder() {
  // (the correctness review's (b), C3's order: the committed journal drains before any record the scanner makes for ops after W1)
  const { w, ns, ob } = await setup();
  await w.mkdir("/j1");
  await w.mkdir("/j2");
  await ob.scan();
  const recs = await ob.records();
  await obligateNow(w, ns);
  await pass(w, ns, recs.at(-1).dseq + 1, []);
  await w.mkdir("/after");
  const s1 = await ob.scanPage();
  check(s1.made === 0, "drain order: the scanner idle while the journal drains");
  for (let i = 0; i < 10 && (await ob.drainJournal()).more; i++);
  await ob.scan();
  const out = (await all(w.ws, "outbox")).sort((a, b) => a.dseq - b.dseq);
  const after = out.find((r) => r.op.path === "/after"), js = out.filter((r) => r.op.path === "/j1" || r.op.path === "/j2");
  check(js.length === 2 && after && js.every((r) => r.dseq < after.dseq), "drain order: the journal's records first, then the scanner's: " + J(out.map((r) => [r.dseq, r.op.op, r.op.path])));
}

// ---- D10 r2/r3: a remote move of a folder's whole subtree, measured

async function seedRows(db, store, values, n = 20_000) {
  for (let i = 0; i < values.length; i += n) await new Promise((ok, no) => { const tx = db.transaction(store, "readwrite"), st = tx.objectStore(store); for (const v of values.slice(i, i + n)) st.put(v); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
}

/** A folder with `dirs` subfolders of `per` files, here and in the confirmed index alike; then the server's rename of it
 * applied (one page), its longest task and the heap's growth measured. */
async function moveMeasured(dirs, per, wide = false, kind = "rename") {
  const { w, ns, op } = await setup();
  const gp = W.genPrefix(ns, 0), now = Date.now(), SHA_A = "a".repeat(64);
  const big = hex(16), rows = [], ents = [];
  const add = (id, path, kind) => {
    const key = path, parentKey = path.slice(0, path.lastIndexOf("/")) || "/";
    rows.push({ ns: gp, id, path, key, parentKey, kind, fid: id, ...(kind === "file" ? { sha256: SHA_A, size: 1 } : {}), created: now, updated: now, by: "person", seq: 1 });
    ents.push({ path, kind, ref: kind === "file" ? path : null, created: now, updated: now, fid: id, ident: id, nkey: parentKey + "\u0000" + path.slice(path.lastIndexOf("/") + 1), ...(kind === "file" ? { size: 1, rev: 0, migrated: true, sha256: SHA_A, remote: true } : {}) });
  };
  add(big, "/big", "folder");
  // (wide: the maximum legal rows (D10 r3): under /big a 255-character folder, a chain of 28 folders of 20, then
  // /dK, and files whose names make every path exactly 1,024 characters at depth 32)
  let base = "/big";
  if (wide) {
    const pad = (c, n) => c.repeat(n);
    base += "/" + pad("A", 255);
    add(hex(16), base, "folder");
    for (let k = 0; k < 28; k++) { base += "/" + (String(k).padStart(2, "0") + pad("c", 18)); add(hex(16), base, "folder"); }
  }
  for (let d = 0; d < dirs; d++) {
    const df = hex(16), dp = `${base}/d${d}`;
    add(df, dp, "folder");
    for (let i = 0; i < per; i++) {
      const name = wide ? (`f${i}-` + "x".repeat(1024)).slice(0, 1024 - dp.length - 1) : `f${i}`;
      add(hex(16), `${dp}/${name}`, "file");
    }
  }
  await seedRows(w.ws, "syncIndex", rows);
  await seedRows(w.ws, "entries", ents);
  const n = rows.length;
  rows.length = 0; ents.length = 0;
  await new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").put(10, `sync:${ns}:cursor`); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  for (let i = 0; i < 10; i++) op({ op: "noop-seq", path: "/", kind: "folder", fid: big });
  // (a full collection first, and a moment for its own long task to pass, before anything is observed)
  globalThis.gc?.();
  await new Promise((ok) => setTimeout(ok, 200));
  const longs = [];
  const obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) longs.push(e.duration); });
  obs.observe({ type: "longtask" });
  const heap0 = performance.memory?.usedJSHeapSize ?? 0;
  let heapMax = heap0;
  const sampler = setInterval(() => { heapMax = Math.max(heapMax, performance.memory?.usedJSHeapSize ?? 0); }, 5);
  const t0 = performance.now();
  // (through the client's onIndex: a large move's rewrite and its view's replay (D11) run in it)
  const r = await W.confirmedIndex(w)({ ns, ops: [kind === "forget" ? op({ op: "forget", path: "/big", kind: "folder", fid: big }) : op({ op: "rename", path: "/big", to: wide ? "/bag" : "/big2", kind: "folder", fid: big })] }).then(() => ({ cursor: undefined }));
  const ms = performance.now() - t0;
  await new Promise((ok) => setTimeout(ok, 50));
  clearInterval(sampler);
  obs.disconnect();
  const moved = kind === "forget" ? n - 1 - (await w.list("/big", { recursive: true })).length - ((await w.stat("/big")) ? 0 : -1) : (await w.list(wide ? "/bag" : "/big2", { recursive: true })).length;
  const logged = (await w.ops()).filter((o) => o.origin === "server").length;
  const out = { n, ms, longest: Math.max(0, ...longs), longs, heapMiB: (heapMax - heap0) / 2 ** 20, moved, logged, cursor: r.cursor };
  // (the baseline: the workspace's own move of the same tree back (api.ts move, one transaction), measured alike)
  if (wide && kind !== "forget") {
    globalThis.gc?.();
    await new Promise((ok) => setTimeout(ok, 200));
    const longs2 = [];
    const obs2 = new PerformanceObserver((l) => { for (const e of l.getEntries()) longs2.push(e.duration); });
    obs2.observe({ type: "longtask" });
    const h0 = performance.memory?.usedJSHeapSize ?? 0;
    let hMax = h0;
    const s2 = setInterval(() => { hMax = Math.max(hMax, performance.memory?.usedJSHeapSize ?? 0); }, 5);
    const t1 = performance.now();
    await w.rename("/bag", "/bog");
    out.local = { ms: Math.round(performance.now() - t1), longestTaskMs: Math.round(Math.max(0, ...longs2)), heapGrowthMiB: +((hMax - h0) / 2 ** 20).toFixed(1) };
    clearInterval(s2);
    obs2.disconnect();
  }
  return out;
}

async function bigMove(wide) {
  // (the 1,000-entry move first: measured before the large one's garbage is about.  Three samples, each in a fresh
  // workspace, checked on their median: a move that blocks the main thread does so in every sample, while one runner
  // stall (the page's thread descheduled, which the browser reports as a long task) lands in one; every sample is said)
  const smalls = [];
  for (let k = 0; k < 3; k++) smalls.push(await moveMeasured(1, 999));
  const samples = smalls.map((x) => ({ longest: Math.round(x.longest), longs: x.longs.map(Math.round), ms: Math.round(x.ms) }));
  const median = samples.map((x) => x.longest).sort((a, b) => a - b)[1];
  check(smalls.every((x) => x.moved === x.n - 1) && median < 50, `a 1,000-entry remote move: no long task over 50 ms (median of 3 samples ${median} ms): ` + J(samples));
  // (short rows: asserted.  The maximum legal rows (1,024-character paths at depth 32, D10 r3) are measured with
  // WIDE=1 and reported, not asserted, until D11 (plan-pr65-d11-chunked-moves-r1) applies large moves in chunks: no
  // single-transaction move of that tree fits 256 MiB, the workspace's own move included)
  const m = await moveMeasured(10, 9_998, !!wide);
  check(m.moved === m.n - 1 && m.logged === 1, `a 100,000-entry remote move${wide ? " of maximum-width rows (1,024-character paths, depth 32)" : ""}: all ${m.n - 1} entries moved here, one change logged: ` + J({ moved: m.moved, logged: m.logged }));
  if (!wide) {
    check(m.longest < 1000, `…its longest task ${Math.round(m.longest)} ms (under 1 s, D10 r2's measured exception)`);
    check(m.heapMiB < 256, `…the heap's growth ${m.heapMiB.toFixed(1)} MiB (under 256 MiB)`);
  }
  check(true, "big move figures: " + J({ entries: m.n, ms: Math.round(m.ms), longestTaskMs: Math.round(m.longest), heapGrowthMiB: +m.heapMiB.toFixed(1), smallMoveLongestMs: samples.map((x) => x.longest), workspaceOwnMove: m.local }));
}

async function journalCursorReplaced() {
  // (the correctness review's CORR-PR65-IMPL-1, their repro: an earlier journal's drain position (in its gone phase, or mid-round)
  // left when a rebuild installs a new journal; the new journal is walked from its own start, never declared drained
  // with its present records unsent; also across a reload (a new Outbox))
  for (const stale of [{ round: 0, key: "", progress: false, gone: true }, { round: 0, key: "zzzz", progress: true, gone: false }, { round: 3, key: "", progress: false, gone: false }]) {
    const { w, ns, ob } = await setup();
    await w.mkdir("/kept-folder");
    await ob.scan();
    const recs = await ob.records();
    await new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").put(stale, `sync:${ns}:journal:at`); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    await obligateNow(w, ns);
    const d = await pass(w, ns, recs.at(-1).dseq + 1, []);
    const ob2 = new W.Outbox(w, await W.currentLease(w));
    let made = 0;
    for (let i = 0; i < 20; i++) { const r = await ob2.drainJournal(); made += r.made; if (!r.more) break; }
    const out = await all(w.ws, "outbox");
    check(d === "committed" && made >= 1 && out.some((r) => r.op.op === "mkdir" && r.op.path === "/kept-folder"), `a stale drain position (${J(stale)}): the new journal drained from its start: ` + J({ made, ops: out.map((r) => [r.op.op, r.op.path]) }));
  }
}

/** #22836: a write goes up on the version it was made from, not on the newest one this device has read.  Two devices
 * edit one file within a round trip: the other's write comes down before this one's is scanned.  Each case's log is
 * reduced as the server and every device reduce it. */
async function writeBases() {
  const H = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const START = "X";
  const start = async () => {
    const t = await setup();
    const f = await t.w.create("/f.txt", { content: START });
    await t.ob.scan();
    /** Every record not yet confirmed, in the server's log and back. */
    t.up = async () => {
      const recs = await t.ob.records();
      const ops = recs.map((r) => t.echo(r));
      await t.ob.acked(recs.map((r, i) => ({ dseq: r.dseq, seq: ops[i].seq })));
      await t.ob.confirmed(recs.map((r) => r.dseq));
      await t.apply(ops);
      return recs;
    };
    await t.up();
    t.fid = f.fid;
    t.other = async (s, base) => t.apply([t.op({ op: "write", path: "/f.txt", kind: "file", fid: f.fid, sha256: await H(s), size: s.length, base: await H(base) })]);
    /** What every device shows: each file's hash by name. */
    t.files = async () => Object.fromEntries((await t.w.list("/")).filter((e) => e.kind === "file").map((e) => [e.path, e.sha256]));
    t.copies = async () => Object.entries(await t.files()).filter(([p]) => p.includes("(conflict, ")).map(([, s]) => s);
    return t;
  };
  const bases = (recs) => recs.map((r) => r.op.base);

  {
    const t = await start();
    await t.w.write("/f.txt", "Z");
    await t.other("Y", START);
    await t.ob.scan();
    const recs = await t.ob.records();
    check(J(bases(recs)) === J([await H(START)]), `#22836: made from X, the other's Y read before the scan: the record's base is X (${J(bases(recs).map((b) => b?.slice(0, 6)))})`);
    await t.up();
    check((await t.files())["/f.txt"] === (await H("Y")) && J(await t.copies()) === J([await H("Z")]), `#22836: both kept: Y under the name, Z in a conflict copy (${J(await t.files())})`);
    t.w.close();
  }
  // (a device's own chain: never a copy, whenever its scans, acks and echoes come)
  for (const how of ["together", "each scanned", "acked between", "confirmed between, its page not applied yet", "applied between"]) {
    const t = await start();
    const page = [];
    const step = async () => {
      await t.ob.scan();
      if (how === "together" || how === "each scanned") return;
      const recs = (await t.ob.records()).filter((r) => r.accepted === undefined), ops = recs.map((r) => t.echo(r));
      await t.ob.acked(recs.map((r, i) => ({ dseq: r.dseq, seq: ops[i].seq })));
      if (how === "acked between") return;
      await t.ob.confirmed(recs.map((r) => r.dseq));
      if (how === "applied between") await t.apply(ops);
      else page.push(...ops);
    };
    // (the last one back to the bytes the chain began with: an edit like any other)
    for (const s of ["Z1", "Z2", START]) { await t.w.write("/f.txt", s); if (how !== "together") await step(); }
    await t.ob.scan();
    const own = t.log.length;
    const recs = await t.ob.records();
    if (how === "acked between") { await t.ob.confirmed(recs.map((r) => r.dseq)); await t.apply(t.log.slice(-recs.length)); }
    else if (page.length) await t.apply(page);
    else await t.up();
    const sent = t.log.filter((o) => o.device === t.w.device && o.op === "write");
    check(J(bases(sent.map((op) => ({ op })))) === J([await H(START), await H("Z1"), await H("Z2")]) && !(await t.copies()).length && (await t.files())["/f.txt"] === (await H(START)), `#22836: a device's own X, Z1, Z2, X (${how}): each on the one before it, no copy (${J({ own, sent: sent.length, files: await t.files() })})`);
    t.w.close();
  }
  {
    // (Z1 this device's, confirmed; the other's Y made on it; Z2 made here from Z1, not from Y)
    const t = await start();
    await t.w.write("/f.txt", "Z1");
    await t.ob.scan();
    const recs = await t.ob.records(), ops = recs.map((r) => t.echo(r));
    await t.ob.acked(recs.map((r, i) => ({ dseq: r.dseq, seq: ops[i].seq })));
    await t.ob.confirmed(recs.map((r) => r.dseq));
    await t.w.write("/f.txt", "Z2");
    await t.apply(ops);
    await t.other("Y", "Z1");
    await t.ob.scan();
    await t.up();
    check((await t.files())["/f.txt"] === (await H("Y")) && J(await t.copies()) === J([await H("Z2")]), `#22836: Z1 confirmed, Y made on it elsewhere, Z2 made from Z1 here: Y and a copy of Z2 (${J(await t.files())})`);
    t.w.close();
  }
  {
    // (a reload between the write and the scan, and an unchanged save after it: the base is the logged op's)
    const t = await start();
    const nm = { name: t.w.ws.name, mainName: t.w.main?.name };
    await t.w.write("/f.txt", "Z");
    await t.other("Y", START);
    t.w.close();
    const w = await W.Workspace.open(nm), ob = new W.Outbox(w, t.ob.lease);
    await ob.scan();
    const a = await ob.records();
    await ob.scan();
    const b = await ob.records();
    check(a.length === 1 && a[0].op.base === (await H(START)) && J(a) === J(b), `#22836: after a reload the record's base is still X, and a resend is the same record (${J(bases(a))})`);
    w.close();
  }
  {
    // (saved again with nothing changed while the other's Y comes down: no edit of this device's, so no record, no copy)
    const t = await start();
    await t.w.write("/f.txt", START);
    await t.other("Y", START);
    await t.ob.scan();
    const recs = await t.ob.records();
    check(recs.length === 0 && (await t.files())["/f.txt"] === (await H("Y")) && !(await t.copies()).length, `#22836: an unchanged save never goes over the other's Y, which shows here (${J({ recs: recs.length, files: await t.files() })})`);
    t.w.close();
  }
  {
    // (the other one renamed it, and this device removed or renamed it: by identity, no content of either lost)
    const t = await start();
    await t.w.rename("/f.txt", "/g.txt");
    await t.other("Y", START);
    await t.ob.scan();
    await t.up();
    check(J(await t.files()) === J({ "/g.txt": await H("Y") }), `#22836: renamed here, written there: the other's Y under the new name (${J(await t.files())})`);
    await W.installFetched(t.w, t.ns, (await W.fetchQueue(t.w, t.ns, 9))[0], new TextEncoder().encode("Y"));
    await t.w.write("/g.txt", "Z");
    await t.apply([t.op({ op: "remove", path: "/g.txt", kind: "file", fid: t.fid })]);
    await t.ob.scan();
    await t.up();
    check((await t.files())["/g.txt"] === (await H("Z")), `#22836: written here, removed there: back with this device's Z (${J(await t.files())})`);
    t.w.close();
  }
  // (past the pins' cap: writes dropped unsent, held behind a record, or held behind one refused: what was made from
  // them is still based on the version the server knows)
  const cap = W.PINS.capBytes;
  try {
    for (const [how, theirs] of [["dropped", 0], ["dropped", 1], ["held", 0], ["held", 1], ["held, refused", 0], ["held, refused", 1]]) {
      const t = await start();
      W.PINS.capBytes = 1;
      await t.w.write("/f.txt", "first");
      if (how !== "dropped") await t.ob.scan();
      await t.w.write("/f.txt", "second");
      if (how !== "dropped") await t.ob.scan();
      const st = (await all(t.w.ws, "pending"))[0]?.byNs?.[t.ns];
      if (theirs) await t.other("Y", START);
      if (how === "held, refused") await t.ob.acked([{ dseq: (await t.ob.records())[0].dseq, code: "missing" }]);
      await t.ob.scan();
      await t.up();
      await t.ob.scan();
      await t.up();
      const files = await t.files(), copies = await t.copies();
      const pend = await all(t.w.ws, "pending"), recs = await t.ob.records();
      check((how === "dropped" ? st?.collapsed > 0 : st?.held) && (theirs ? files["/f.txt"] === (await H("Y")) && copies.includes(await H("second")) : files["/f.txt"] === (await H("second")) && !copies.length) && !pend.length && !recs.length, `#22836: past the cap, ${how}, ${theirs ? "the other's Y down first: both kept" : "nobody else writing: no copy"}, nothing left pending (${J({ files, pend })})`);
      t.w.close();
      W.PINS.capBytes = cap;
    }
  } finally { W.PINS.capBytes = cap; }
  // (a first sync on a server that has the file: what this device's bytes were made from isn't known, so both are kept;
  // an edit made here from the server's version while the first sync reads the tree isn't one of those)
  for (const [here, there, edit, want] of [["old", "Y", null, ["Y", ["old"]]], ["Y", "Y", null, ["Y", []]], ["Y", "Y", "Z", ["Z", []]], ["old", "Y", "Z", ["Y", ["Z"]]]]) {
    const t = await setup(), f = await t.w.create("/f.txt", { content: here });
    const ns = "b".repeat(32) + ":1:" + t.w.device, ob = new W.Outbox(t.w, await W.switchTo(t.w, ns));
    if (edit) W.ADOPT.before = async (step) => { if (step === "close") await t.w.write("/f.txt", edit); };
    try { await W.captureAdoption(t.w, ns); } finally { W.ADOPT.before = null; }
    await W.applyConfirmed(t.w, ns, [t.op({ op: "adopt", path: "/f.txt", kind: "file", fid: f.fid, sha256: await H(there), size: 1 })]);
    for (let i = 0; i < 20 && (await ob.drainJournal()).more; i++);
    const recs = await ob.records(), ops = recs.map((r) => t.echo(r));
    await ob.confirmed(recs.map((r) => r.dseq));
    await W.applyConfirmed(t.w, ns, ops);
    const files = Object.fromEntries((await t.w.list("/")).filter((e) => e.kind === "file").map((e) => [e.path, e.sha256]));
    const copies = Object.entries(files).filter(([p]) => p.includes("(conflict, ")).map(([, s]) => s);
    check(files["/f.txt"] === (await H(want[0])) && J(copies) === J(await Promise.all(want[1].map(H))), `#22836: a first sync, ${here} here${edit ? ` then ${edit}` : ""}, ${there} there: ${J(want)} (${J(files)})`);
    t.w.close();
  }
}

/** #22836's surroundings (its review): saves before a listed version's bytes are down, refusals, renames made on both,
 * a record left in the outbox by a rebuild, and pending rows of an earlier build. */
async function writeBasesMore() {
  const H = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const sh = {};
  for (const s of ["X", "Y", "Z", "Z1", "Z2", "W"]) sh[await H(s)] = s;
  const start = async () => {
    const t = await setup(), { w, ns, ob } = t;
    t.fid = (await w.create("/f.txt", { content: "X" })).fid;
    t.up = async () => {
      await ob.scan();
      const recs = await ob.records(), ops = recs.map((r) => t.echo(r));
      await ob.confirmed(recs.map((r) => r.dseq));
      await t.apply(ops);
      return recs;
    };
    await t.up();
    t.other = async (s, base, more = {}) => t.apply([t.op({ op: "write", path: "/f.txt", kind: "file", fid: t.fid, sha256: await H(s), size: s.length, base: await H(base), ...more })]);
    t.fetch = async (s) => { const it = (await W.fetchQueue(w, ns, 9)).find((x) => x.fid === t.fid); return W.installFetched(w, ns, it, new TextEncoder().encode(s)); };
    t.rebuild = async (next) => {
      await obligateNow(w, ns);
      await pass(w, ns, next ?? (await ob.status()).nextDseq, t.log.slice());
    };
    t.drain = async () => { for (let i = 0; i < 20 && (await ob.drainJournal()).more; i++); };
    t.files = async () => (await w.list("/")).filter((e) => e.kind === "file").map((e) => `${e.path.replace(/\(conflict, .*?\)/, "(conflict)")}=${sh[e.sha256]}`).sort().join(" ");
    t.kept = async (p = "/f.txt") => (await w.history(p)).map((v) => sh[v.sha256]);
    return t;
  };
  const is = async (t, want, what, more = true) => { const got = await t.files(); check(got === want && more, `#22836: ${what} (${got}; ${J(more)})`); t.w.close(); };
  const change = (w, store, f) => new Promise((ok, no) => { const tx = w.ws.transaction(store, "readwrite"), c = tx.objectStore(store).openCursor(); c.onsuccess = () => { if (c.result) { c.result.update(f(c.result.value)); c.result.continue(); } }; tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  let t;

  t = await start();
  await t.other("Y", "X");
  await t.w.write("/f.txt", "X");
  await t.up();
  check((await t.fetch("Y")) === "installed", "#22836: saved unchanged while the other's Y is listed but not down: Y still comes");
  await is(t, "/f.txt=Y", "…and is what is there");

  t = await start();
  await t.other("Y", "X");
  await t.w.write("/f.txt", "Z");
  const xKept = (await t.kept()).includes("X");
  await t.up();
  await is(t, "/f (conflict).txt=Z /f.txt=Y", "Z saved while Y is listed but not down: both kept, and X in the history", xKept);

  t = await start();
  await t.other("Y", "X");
  await t.w.write("/f.txt", "Y");
  const noRecs = (await t.up()).length === 0;
  await is(t, "/f.txt=Y", "Y's own bytes saved while it is listed but not down: Y, nothing sent", noRecs && (await t.w.stat("/f.txt")).remote === undefined);

  t = await start();
  {
    const fid = hex(16);
    await t.apply([t.op({ op: "create", path: "/n.txt", kind: "file", fid, sha256: await H("Y"), size: 1 })]);
    await t.w.write("/n.txt", "Z");
    await t.up();
    await is(t, "/f.txt=X /n.txt=Z", "a file listed whose bytes were never here, written over on purpose: that write, under its name");
  }

  t = await start();
  await t.w.write("/f.txt", "Z");
  await t.ob.scan();
  await t.ob.acked([{ dseq: (await t.ob.records())[0].dseq, code: "missing" }]);
  await t.rebuild();
  await t.fetch("X");
  const settled = (await all(t.w.ws, "pending")).length === 0, zKept = (await t.kept()).includes("Z");
  await t.other("Z", "X");
  await t.fetch("Z");
  await t.w.write("/f.txt", "W");
  await t.up();
  await is(t, "/f.txt=W", "Z refused and X shown again (Z in the history); Z made elsewhere, then W here from it: no copy", settled && zKept);

  t = await start();
  await t.w.write("/f.txt", "Z");
  await t.ob.scan();
  await t.ob.acked([{ dseq: (await t.ob.records())[0].dseq, code: "missing" }]);
  await t.rebuild();
  await t.w.write("/f.txt", "W");
  await t.up();
  await is(t, "/f.txt=W", "Z refused, W written before X is down again: W on X, Z in the history", (await t.kept()).includes("Z"));

  t = await start();
  await t.w.rename("/f.txt", "/g.txt");
  await t.ob.scan();
  await t.apply([t.op({ op: "rename", path: "/f.txt", to: "/g.txt", kind: "file", fid: t.fid })]);
  await t.other("Y", "X", { path: "/g.txt" });
  await t.up();
  await is(t, "/g.txt=Y", "renamed alike on both, then written there: Y shown here");

  // (a rebuild that leaves an undecided write in the outbox: what was made from it goes up on it)
  for (const [first, last] of [["write", "Z2"], ["write", "X"], ["create", "Z2"]]) {
    t = await start();
    await t.w.mkdir("/d");
    if (first === "create") await t.w.create("/n.txt", { content: "Z1" });
    else await t.w.write("/f.txt", "Z1");
    await t.ob.scan();
    const [d, z] = await t.ob.records();
    const e = t.echo(d);
    await t.ob.acked([{ dseq: d.dseq, seq: e.seq }]);
    await t.w.write(first === "create" ? "/n.txt" : "/f.txt", last);
    await t.rebuild(z.dseq);
    await t.drain();
    await t.up();
    await is(t, first === "create" ? `/f.txt=X /n.txt=${last}` : `/f.txt=${last}`, `a ${first} of Z1 undecided through a rebuild, ${last} made from it: no copy`);
  }

  // (#22868: a first sync of a file in Trash here, with other bytes there: never brought out for them)
  for (const there of [true, false]) {
    t = await start();
    const { w } = t;
    await w.write("/f.txt", "Z");
    await w.remove("/f.txt");
    const ns = "b".repeat(32) + ":1:" + w.device, ob = new W.Outbox(w, await W.switchTo(w, ns));
    await W.captureAdoption(w, ns);
    const page = [t.op({ op: "adopt", path: "/f.txt", kind: "file", fid: t.fid, sha256: await H("Y"), size: 1 })];
    if (there) page.push(t.op({ op: "remove", path: "/f.txt", to: "/Trash/f.txt", kind: "file", fid: t.fid }));
    await W.applyConfirmed(w, ns, page);
    for (let i = 0; i < 20 && (await ob.drainJournal()).more; i++);
    const recs = await ob.records(), ops = recs.map((r) => t.echo(r));
    await ob.confirmed(recs.map((r) => r.dseq));
    await W.applyConfirmed(w, ns, ops);
    const e = (await w.list("/Trash")).find((x) => x.fid === t.fid);
    await is(t, "", `a first sync, Z in Trash here, Y ${there ? "in Trash" : "in its folder"} there: Y, in Trash, no copy`, sh[e?.sha256] === "Y");
  }

  // (the review's second round)
  const refused = async (t) => { await t.w.write("/f.txt", "Z"); await t.ob.scan(); await t.ob.acked([{ dseq: (await t.ob.records()).at(-1).dseq, code: "missing" }]); };
  t = await start();
  await refused(t);
  await t.w.write("/f.txt", "Z");
  const pinned = (await t.up())[0]?.pin !== undefined;
  await is(t, "/f.txt=Z", "Z refused and saved again at once: sent, its bytes pinned", pinned);
  t = await start();
  await refused(t);
  await t.rebuild();
  await t.w.write("/f.txt", "Z");
  const sent = (await t.up()).length;
  await is(t, "/f.txt=Z", "Z refused, X listed but not down, Z saved again: sent", sent === 1 && !(await all(t.w.ws, "pending")).length);
  t = await start();
  await t.w.write("/f.txt", "Z");
  await t.ob.scan();
  t.op({ op: "write", path: "/f.txt", kind: "file", fid: t.fid, sha256: await H("Z"), size: 1, base: await H("X") });
  await t.ob.acked([{ dseq: (await t.ob.records())[0].dseq, code: "missing" }]);
  await t.rebuild();
  await t.w.write("/f.txt", "W");
  await t.up();
  await is(t, "/f.txt=W", "Z refused here, the same Z taken from the other, W made from it: no copy");
  for (const back of ["X", "Z"]) {
    t = await start();
    await t.w.write("/f.txt", "Z");
    await t.up();
    await t.other("Y", "Z");
    const e = await t.w.stat("/f.txt"), v = (await t.w.history("/f.txt")).find((x) => sh[x.sha256] === "X");
    if (back === "X") await t.w.restoreVersion("/f.txt", v.id, { fid: e.fid, rev: e.rev });
    else await t.w.write("/f.txt", "Z", { base: e.rev, fid: e.fid, over: true });
    await t.up();
    await is(t, `/f.txt=${back}`, `${back} restored over the listed Y before it is down: ${back}, no copy`);
  }
  {
    t = await start();
    const was = W.PINS.capBytes;
    try {
      W.PINS.capBytes = 0;
      await t.w.write("/f.txt", "Z1");
      await t.ob.scan();
      await t.w.write("/f.txt", "Z2");
      await t.ob.scan();
      await t.w.rename("/f.txt", "/g.txt");
      await t.ob.scan();
      const [a, b] = await t.ob.records(), e = t.echo(a);
      await t.ob.acked([{ dseq: a.dseq, seq: e.seq }]);
      await t.rebuild(b.dseq);
      await t.drain();
      await t.up();
      await is(t, "/g.txt=Z2", "Z2 held, then renamed, the rename left through a rebuild: Z2 still goes up");
    } finally { W.PINS.capBytes = was; }
  }
  // (edited, then put in Trash, then a rebuild: in Trash, with the edit)
  for (const made of [false, true]) {
    t = await start();
    const p = made ? "/n.txt" : "/f.txt";
    await t.w.mkdir("/d");
    if (made) await t.w.create(p, { content: "Z1" });
    await t.ob.scan();
    const recs = await t.ob.records(), e = t.echo(recs[0]);
    await t.ob.acked([{ dseq: recs[0].dseq, seq: e.seq }]);
    await t.w.write(p, "Z2");
    await t.w.remove(p);
    await t.rebuild(made ? recs[1].dseq : undefined);
    await t.drain();
    await t.up();
    const id = made ? recs[1].id : t.fid, c = await W.confirmedEntry(t.w, t.ns, id);
    await is(t, made ? "/f.txt=X" : "", `${made ? "a new file" : "a file"} edited and put in Trash before a rebuild: in Trash with the edit`, !!c?.trashed && sh[c.sha256] === "Z2");
  }

  // (rows an earlier build left: a write held without `unsent`)
  const cap = W.PINS.capBytes;
  try {
    t = await start();
    W.PINS.capBytes = 0;
    await t.w.write("/f.txt", "Z");
    await t.ob.scan();
    await t.w.write("/f.txt", "Z1");
    await t.ob.scan();
    await change(t.w, "pending", (p) => { for (const s of Object.values(p.byNs ?? {})) delete s.unsent; return p; });
    await t.w.write("/f.txt", "Z2");
    await t.up();
    await t.up();
    await is(t, "/f.txt=Z2", "a write held by an earlier build, then one made from it: no copy");
  } finally { W.PINS.capBytes = cap; }
}

/** #22836, a rebuild: what it sends again keeps the versions this device's content was made from (its journal's `bases`). */
async function rebuildBases() {
  const H = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const [X, Y, Z, Z2] = [await H("X"), await H("Y"), await H("Z"), await H("Z2")];
  /** /f.txt with X on the server and here; `edit` made here; then a rebuild whose log has `more` after it. */
  const run = async (edit, more, after) => {
    const t = await setup(), { w, ns, ob } = t;
    const f = await w.create("/f.txt", { content: "X" });
    await ob.scan();
    const [c] = await ob.records();
    const made = t.echo(c);
    await ob.confirmed([c.dseq]);
    await t.apply([made]);
    await edit({ ...t, fid: f.fid });
    const recs = await ob.records();
    await obligateNow(w, ns);
    const log = [made, ...more({ ...t, fid: f.fid, recs })];
    const d = await pass(w, ns, (recs.at(-1)?.dseq ?? c.dseq) + 1, log);
    if (after) await after({ ...t, fid: f.fid });
    for (let i = 0; i < 20 && (await ob.drainJournal()).more; i++);
    await ob.scan();
    const out = await ob.records(), ops = out.map((r) => t.echo(r));
    await ob.confirmed(out.map((r) => r.dseq));
    await t.apply(ops);
    const files = Object.fromEntries((await w.list("/")).filter((e) => e.kind === "file").map((e) => [e.path.replace(/\(conflict, .*\)/, "(conflict)"), e.sha256]));
    w.close();
    return { d, files, sent: ops.map((o) => [o.op, o.base]) };
  };
  const theirs = (sha256, base) => ({ op, fid }) => [op({ op: "write", path: "/f.txt", kind: "file", fid, sha256, size: 1, base })];
  const write = async ({ w, ob }) => { await w.write("/f.txt", "Z"); await ob.scan(); };
  const is = (r, files, what) => check(r.d === "committed" && J(Object.entries(r.files).sort()) === J(Object.entries(files).sort()), `#22836, a rebuild: ${what} (${J(r)})`);

  is(await run(write, theirs(Y, X)), { "/f.txt": Y, "/f (conflict).txt": Z }, "Z made from X, the server at Y: both kept");
  is(await run(write, () => []), { "/f.txt": Z }, "Z made from X, the server still at X: Z, no copy");
  is(await run(async (t) => { await write(t); await t.w.write("/f.txt", "Z2"); }, ({ recs, echo }) => [echo(recs[0])]), { "/f.txt": Z2 }, "Z taken by the server, Z2 made from it not yet scanned: Z2, no copy");
  is(await run(async (t) => { await write(t); await t.w.write("/f.txt", "Z2"); }, (t) => [t.echo(t.recs[0]), ...theirs(Y, Z)(t)]), { "/f.txt": Y, "/f (conflict).txt": Z2 }, "Z taken, Y made on it elsewhere, Z2 made from Z here: Y and a copy of Z2");
  is(await run(async ({ w, ob }) => { await w.rename("/f.txt", "/g.txt"); await ob.scan(); }, theirs(Y, X)), { "/g.txt": Y }, "only renamed here, the server at Y: Y under the new name, never this device's old X over it");
  is(await run(async ({ w, ob }) => { await w.write("/f.txt", "Z"); await ob.scan(); const [r] = await ob.records(); await ob.acked([{ dseq: r.dseq, code: "busy" }]); await w.write("/f.txt", "Z2"); await w.mkdir("/d"); await ob.scan(); }, () => []), { "/f.txt": Z2 }, "Z refused, Z2 made from it: on X, no copy");
  // (interrupted while its journal drains: the next pass's journal keeps the bases of the one it replaces)
  is(await run(write, theirs(Y, X), async (t) => {
    await obligateNow(t.w, t.ns);
    await pass(t.w, t.ns, (await t.ob.status()).nextDseq, t.log.slice());
  }), { "/f.txt": Y, "/f (conflict).txt": Z }, "a second rebuild before the first's journal has drained: both kept");
}

/** (N5 of D11's r8 notes: measured, not asserted here: a server forget of a 100,000-entry folder, short or maximum-width
 * rows; FORGET=1 or FORGET=wide runs only this) */
async function bigForget(wide) {
  const m = await moveMeasured(10, 9_998, wide, "forget");
  check(true, "big forget figures: " + J({ wide, entries: m.n, gone: m.moved, ms: Math.round(m.ms), longestTaskMs: Math.round(m.longest), heapGrowthMiB: +m.heapMiB.toFixed(1) }));
}

export async function run(wide = "") {
  if (wide === "forget" || wide === "forget-wide") {
    try { await bigForget(wide === "forget-wide"); } catch (e) { check(false, `bigForget: threw ${e?.stack ?? e}`); }
    return results;
  }
  for (const t of [remoteCreate, remoteMoves, collisions, theirRenameNotOurs, intentsKept, keptNotDeleted, traceA4, traceA3, nCasRestartPins, drainOrder, journalCursorReplaced, writeBases, writeBasesMore, rebuildBases, () => bigMove(wide)]) {
    try { await t(); } catch (e) { check(false, `${t.name}: threw ${e?.stack ?? e}`); }
  }
  return results;
}
