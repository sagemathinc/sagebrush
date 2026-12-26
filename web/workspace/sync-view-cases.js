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
  await W.applyOps(w, ns, log, { prefix: W.genPrefix(ns, p.gen), cursorAt: `sync:${ns}:pass:cursor`, over: true, end: (at) => W.emptiedEnd(log, at, w.device), onPage: async (tx, _c, gen, _l, taken = [], outcomes = []) => { await W.goneSince(tx, gen, w.device, taken, outcomes); await W.stageSkipped(tx.objectStore("meta"), ns, w.device, taken, outcomes); } });
  await W.logDone(w, ns, (await W.passOf(w, ns)).gen);
  if (opts.duringCapture) {
    const page = W.REBUILD.page;
    W.REBUILD.page = 1;
    try { if (!(await W.captureStep(w, ns, p.gen))) await opts.duringCapture(await W.passOf(w, ns)); } finally { W.REBUILD.page = page; }
  }
  while (!(await W.captureStep(w, ns, p.gen)));
  if (opts.beforeDone) await opts.beforeDone(await W.passOf(w, ns));
  let d = await W.rebuildDone(w, ns, p.gen);
  if (d === "passed") {
    while (!(await W.captureStep(w, ns, p.gen)));
    d = await W.rebuildDone(w, ns, p.gen);
  }
  if (d !== "committed") return d;
  if (opts.beforeView) await opts.beforeView(await W.passOf(w, ns));
  while (!(await W.viewStep(w, ns, p.gen)).done);
  if (opts.beforeRetire) await opts.beforeRetire(await W.passOf(w, ns));
  while (!(await W.retireStep(w, ns, p.gen)));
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

async function strayPosition() {
  // (what a build before could leave: a late capture's closing wrote its own position and a later W1 into the phase after.
  // The rebuild runs to its end, and an edit made since the capture isn't taken for one that went up)
  for (const [phase, at] of [["done", { step: "replay" }], ["view", { step: "replay" }], ["retire", { step: "replay" }], ["retire", { step: "records", dseq: 0 }], ["retire", { key: "0" }]]) {
    const { w, ns, ob } = await setup(), what = `a stray position in ${phase} ${J(at)}`;
    const f = await w.create("/f.txt", { content: "one" });
    await ob.scan();
    const [r] = await ob.records();
    await obligateNow(w, ns);
    let last = 0, scanned = 0;
    const stray = async (p) => {
      scanned = await metaGet(w.ws, `sync:${ns}:scanned`);
      await w.write("/f.txt", "two");
      last = await w.lastSeq();
      check(p.phase === phase && last > scanned, `${what}: (an edit after the capture)`);
      await new Promise((ok) => { const tx = w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").put({ ...p, W0: scanned, W1: last, at: at.step === "replay" ? { ...at, seq: scanned } : at }, `sync:${ns}:pass`); tx.oncomplete = ok; });
    };
    const d = await pass(w, ns, r.dseq + 1, [], { [{ done: "beforeDone", view: "beforeView", retire: "beforeRetire" }[phase]]: stray });
    const p = await W.passOf(w, ns), pend = (await all(w.ws, "pending")).find((x) => J(x).includes('"cutoff"'));
    check(d === "committed" && p.phase === "announce" && !(await all(w.ws, "outbox")).some((x) => x.dseq === r.dseq), `${what}: the rebuild ran to its end: ` + J([d, p]));
    if (phase !== "done") check(pend?.byNs?.[ns]?.cutoff === scanned, `${what}: cut off at what was scanned (${scanned}), not at the edit after it (${last}): ` + J(pend));
    // (all of it sent, and each record answered: the rebuild's journal first, then what was held behind it)
    const sent = [];
    for (let i = 0; i < 5; i++) {
      await ob.drainJournal();
      await ob.scan();
      const recs = await ob.records();
      sent.push(...recs.filter((x) => x.id === f.fid).map((x) => x.op.sha256));
      for (const x of recs) await ob.confirmed([x.dseq]);
    }
    check(sent.at(-1) === (await w.stat("/f.txt")).sha256, `${what}: the edit goes up: ` + J(sent));
  }
}

async function strayPass() {
  // (what a build before could leave of a pass, as strayPosition: the rest of one already dropped, without a phase; a
  // later one moved to a phase after its `done` without it; and one said to be at its replay with nothing captured, or only a part)
  for (const kind of ["rest", "view", "retire", "announce", "replay", "part"]) {
    const { w, ns, ob } = await setup(), what = `a stray pass (${kind})`, page = W.REBUILD.page, more = [];
    if (kind === "part") for (let i = 0; i < 5; i++) more.push((await w.mkdir(`/d${i}`)).fid);
    const f = await w.create("/f.txt", { content: "one" });
    await ob.scan();
    const r = (await ob.records()).at(-1), scanned = await metaGet(w.ws, `sync:${ns}:scanned`);
    await obligateNow(w, ns);
    const p = await W.stage(w, ns, r.dseq + 1), at = { step: "replay", seq: scanned }, W0 = scanned, W1 = scanned;
    if (kind === "replay" || kind === "part") await W.logDone(w, ns, p.gen);
    if (kind === "part") {
      W.REBUILD.page = 2;
      try { await W.captureStep(w, ns, p.gen); } finally { W.REBUILD.page = page; }
      const q = await W.passOf(w, ns);
      check(q.captured && q.at.step === "records", `${what}: (part of the records captured)`);
    }
    const left = { rest: { W0, W1, at }, [kind === "part" ? "part" : "replay"]: { ...(await W.passOf(w, ns)), W0, W1, at } }[kind] ?? { ...p, phase: kind, at: { step: "echoes", key: "" }, through: r.dseq };
    await new Promise((ok) => { const tx = w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").put(left, `sync:${ns}:pass`); tx.oncomplete = ok; });
    if (kind !== "replay" && kind !== "part") {
      check((await W.passOf(w, ns)) === undefined && (await W.retireStep(w, ns, p.gen)) && (await ob.records()).length === 1, `${what}: not taken up, nothing removed`);
      const again = await W.stage(w, ns, r.dseq + 1);
      check(again === "clean", `${what}: dropped: ` + J(again));
      const d = await pass(w, ns, r.dseq + 1, []);
      check(d === "committed" && (await W.passOf(w, ns))?.gen > p.gen, `${what}: another one runs to its end: ` + J([d, await W.passOf(w, ns)]));
    } else {
      while (!(await W.captureStep(w, ns, p.gen)));
      check((await W.passOf(w, ns)).captured === true, `${what}: captured from the start: ` + J(await W.passOf(w, ns)));
    }
    const j = (await all(w.ws, "adoptJournal")).map((x) => x.id), kept = [f.fid, ...more].every((id) => j.includes(id));
    check(kept, `${what}: all whose records are replaced are in the journal, to go up again`);
  }
}

async function lateEchoes() {
  // (a page of the log kept late, for a connection that ended: its echoes aren't put into the journal of a pass gone on)
  const { w, ns } = await setup();
  await obligateNow(w, ns);
  const p = await W.stage(w, ns, 1), staged = async () => (await all(w.ws, "adoptJournal")).filter((r) => r.id.startsWith("e:")).length;
  await W.stageEchoes(w, ns, p, [{ dseq: 1, seq: 1 }]);
  check((await staged()) === 1, "late echoes: (kept while the log is read)");
  await W.logDone(w, ns, p.gen);
  await W.stageEchoes(w, ns, p, [{ dseq: 2, seq: 2 }]);
  check((await staged()) === 1, "late echoes: none once the log is read");
}

async function resetGenerations() {
  // (the link reset, the same namespace enabled again and another rebuild begun: it has a generation of its own, so the
  // answer to the one before, come late, leaves it and what it is for)
  const { w, ns } = await setup();
  await obligateNow(w, ns);
  const p = await W.stage(w, ns, 1);
  await W.resetSyncHere(w);
  // (a tab of an earlier version, open meanwhile, begins its next rebuild from the namespace's own counters alone)
  const earlier = async (n) => ((await metaGet(w.ws, `sync:${n}:genNext`)) ?? (await metaGet(w.ws, `sync:${n}:indexGen`)) ?? 0) + 1;
  const e1 = await earlier(ns);
  check(e1 > p.gen, `a reset between two rebuilds: another generation in a tab of an earlier version too (${p.gen}, ${e1})`);
  await W.switchTo(w, ns);
  await obligateNow(w, ns);
  const q = await W.stage(w, ns, 1);
  check(q.phase === "log" && q.gen > p.gen, `a reset between two rebuilds: another generation (${p.gen}, ${q.gen})`);
  const r = await W.rebuiltAcked(w, ns, p.gen, 0);
  check(r === "again" && (await W.passOf(w, ns))?.gen === q.gen && !!(await W.obligationOf(w, ns)), "a reset between two rebuilds: the first one's late answer leaves the second: " + r);
  // (the same with another namespace taken in between, and the first one's ledger cleaned up: a reset keeps the
  // counters of neither the first nor its queue then; and a second reset with no rebuild before it)
  await W.seedLedger(w, ns, W.wireOf);
  const other = "b".repeat(32) + ":1:" + w.device;
  await W.switchTo(w, other);
  while (await W.cleanObsoleteStep(w));
  await W.resetSyncHere(w);
  await W.resetSyncHere(w);
  await W.switchTo(w, ns);
  await obligateNow(w, ns);
  const s = await W.stage(w, ns, 1);
  check(s.phase === "log" && s.gen > q.gen, `a reset after another account: another generation (${q.gen}, ${s.gen})`);
  const said = [await W.rebuiltAcked(w, ns, p.gen, 0), await W.rebuiltAcked(w, ns, q.gen, 0)];
  check((await W.passOf(w, ns))?.gen === s.gen && !!(await W.obligationOf(w, ns)), "a reset after another account: the earlier rebuilds' late answers leave the new one: " + J(said));
  // (and with the first one's ledger still queued for its deletion)
  await W.seedLedger(w, ns, W.wireOf);
  await W.switchTo(w, other);
  check(((await metaGet(w.ws, "sync:obsolete")) ?? []).includes(ns), "a reset after another account: (the first one is queued)");
  await W.resetSyncHere(w);
  const e2 = await earlier(ns);
  check(e2 > s.gen, `a reset with it queued: another generation in a tab of an earlier version too (${s.gen}, ${e2})`);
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

  const both = await run(write, theirs(Y, X));
  is(both, { "/f.txt": Y, "/f (conflict).txt": Z }, "Z made from X, the server at Y: both kept");
  check(J(both.sent) === J([["write", X]]), `#22836, a rebuild: …sent on X, never on Z's own hash (${J(both.sent)})`);
  is(await run(write, () => []), { "/f.txt": Z }, "Z made from X, the server still at X: Z, no copy");
  is(await run(async (t) => { await write(t); await t.w.write("/f.txt", "Z2"); }, ({ recs, echo }) => [echo(recs[0])]), { "/f.txt": Z2 }, "Z taken by the server, Z2 made from it not yet scanned: Z2, no copy");
  is(await run(async (t) => { await write(t); await t.w.write("/f.txt", "Z2"); }, (t) => [t.echo(t.recs[0]), ...theirs(Y, Z)(t)]), { "/f.txt": Y, "/f (conflict).txt": Z2 }, "Z taken, Y made on it elsewhere, Z2 made from Z here: Y and a copy of Z2");
  is(await run(async ({ w, ob }) => { await w.rename("/f.txt", "/g.txt"); await ob.scan(); }, theirs(Y, X)), { "/g.txt": Y }, "only renamed here, the server at Y: Y under the new name, never this device's old X over it");
  is(await run(async ({ w, ob }) => { await w.write("/f.txt", "Z"); await ob.scan(); const [r] = await ob.records(); await ob.acked([{ dseq: r.dseq, code: "busy" }]); await w.write("/f.txt", "Z2"); await w.mkdir("/d"); await ob.scan(); }, () => []), { "/f.txt": Z2 }, "Z refused, Z2 made from it: on X, no copy");
  // (interrupted while its journal drains: the next pass's journal keeps the bases of the one it replaces)
  is(await run(write, theirs(Y, X), async (t) => {
    const next = async () => (await t.ob.status()).nextDseq;
    const a = await W.rebuiltAcked(t.w, t.ns, (await W.passOf(t.w, t.ns)).gen, await next());
    await obligateNow(t.w, t.ns);
    const d = await pass(t.w, t.ns, await next(), t.log.slice());
    check(a === "resumed" && d === "committed", `#22836, a rebuild: the second one runs to its end (${a}, ${d})`);
  }), { "/f.txt": Y, "/f (conflict).txt": Z }, "a second rebuild before the first's journal has drained: both kept");
  // (Y comes in as a page between the rebuild and its journal's drain: Z stays here, and goes up as a copy)
  is(await run(write, () => [], async (t) => {
    await t.apply([t.op({ op: "write", path: "/f.txt", kind: "file", fid: t.fid, sha256: Y, size: 1, base: X })]);
    const e = await byIdent(t.w, t.fid);
    check(e.sha256 === Z && !e.fetch, `#22836, a rebuild: another device's write before the journal has drained isn't listed over this device's edit (${J(e)})`);
  }), { "/f.txt": Y, "/f (conflict).txt": Z }, "Y comes in before the journal has drained: both kept");
}

const shaOf = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
/** (#22836) A file another device deleted for good with its Trash though it was in place, kept here by a rebuild: what the person then does with it, or with its
 * folder (a rename, Trash, and back), has an echo, which doesn't delete it here.  The folder deleted too, or still there. */
async function keptThenMoved() {
  for (const at of ["alone", "its folder gone too", "its folder still there"]) for (const how of ["renamed", "in Trash", "in Trash and back"]) {
    const t = await setup(), { w, ns, ob } = t;
    const go = async () => { await ob.scan(); const rs = await ob.records(), ops = rs.map((r) => t.echo(r)); await ob.confirmed(rs.map((r) => r.dseq)); await t.apply(ops); return ops.map((o) => o.op); };
    const inside = at !== "alone", folder = inside ? await w.mkdir("/d") : undefined, path = inside ? "/d/f.txt" : "/f.txt";
    const f = await w.create(path, { content: "X" });
    await go();
    if (at === "its folder gone too") t.op({ op: "forget", path: "/Trash/d", kind: "folder", fid: folder.fid });
    else t.op({ op: "forget", path: "/Trash/f.txt", kind: "file", fid: f.fid });
    await obligateNow(w, ns);
    const next = (await ob.status()).nextDseq, d = await pass(w, ns, next, t.log.slice()), a = await W.rebuiltAcked(w, ns, (await W.passOf(w, ns)).gen, next);
    check(d === "committed" && a === "resumed" && (await ident(w, f.fid))?.path === path, `#22836: a file deleted elsewhere (${at}) is kept by a rebuild (${J([d, a])})`);
    // (what is moved: the file, or the folder it is in)
    const top = inside ? folder.fid : f.fid, from = inside ? "/d" : "/f.txt";
    if (how === "renamed") await w.rename(from, inside ? "/e" : "/g.txt");
    else await w.remove(from);
    if (how === "in Trash and back") await w.restore((await ident(w, top)).path);
    const sent = await go();
    const e = await ident(w, f.fid), want = how === "renamed" ? (inside ? "/e/f.txt" : "/g.txt") : path;
    // (put in Trash here: that says it may go, and it is gone for good there already, so it goes, as any file does that is
    // in Trash here when another device's deletion for good is read)
    if (how === "in Trash") check(sent.length > 0 && !e, `#22836: …(${at}) and gone for good once ${inside ? "that folder is " : ""}in Trash here (${J([sent, e?.path])})`);
    else check(sent.length > 0 && e?.path === want && e.sha256 === (await shaOf("X")) && (await w.contents(e)) !== undefined, `#22836: …(${at}) and still here once ${inside ? "that folder is " : ""}${how} (${J([sent, e?.path, want])})`);
    w.close();
  }
}
/** (#22856) A folder another device deleted for good from Trash, which the rebuild's own journal brings back (nothing of it in
 * the outbox): what is in it goes with it.  Without a change of this device's, all of it goes. */
async function journalBringsBack() {
  for (const how of ["taken back", "nothing done"]) {
    const t = await setup(), { w, ns, ob } = t;
    const folder = await w.mkdir("/d"), f = await w.create("/d/f.txt", { content: "X" });
    const go = async () => { await ob.scan(); const rs = await ob.records(), ops = rs.map((r) => t.echo(r)); await ob.confirmed(rs.map((r) => r.dseq)); await t.apply(ops); };
    await go();
    await w.remove("/d");
    await go();
    t.op({ op: "forget", path: "/Trash/d", kind: "folder", fid: folder.fid });
    // (a record the rebuild replaces: then what came after it goes up by the journal)
    const z = await w.create("/z.txt", { content: "Z" });
    await ob.scan();
    if (how === "taken back") await w.restore("/Trash/d");
    await obligateNow(w, ns);
    const next = (await ob.status()).nextDseq;
    let journal;
    const d = await pass(w, ns, next, t.log.slice(), { beforeView: async () => { journal = (await all(w.ws, "adoptJournal")).map((r) => r.id); } });
    const e = await ident(w, f.fid), top = await ident(w, folder.fid);
    if (how === "taken back") check(d === "committed" && J(journal.sort()) === J([folder.fid, z.fid].sort()) && top?.path === "/d" && e?.path === "/d/f.txt" && (await w.contents(e)) !== undefined, `a folder deleted for good there, brought back by the rebuild's journal: what is in it stays too: ${J([d, journal, top?.path, e?.path])}`);
    else check(d === "committed" && J(journal) === J([z.fid]) && !e && !top, `a folder deleted for good there, in Trash here: gone by the rebuild: ${J([d, journal, top?.path, e?.path])}`);
    w.close();
  }
}
/** (#22856) A file taken back here from Trash too late for the server, which has answered that: made again, though the rebuild is
 * the first to read it. */
async function backTooLate() {
  const t = await setup(), { w, ns, ob } = t, f = await w.create("/f.txt", { content: "X" });
  const go = async (apply) => { await ob.scan(); const rs = await ob.records(), ops = rs.map((r) => t.echo(r)); await ob.confirmed(rs.map((r) => r.dseq)); if (apply) await t.apply(ops); };
  await go(true);
  await w.remove("/f.txt");
  await go(true);
  t.op({ op: "forget", path: "/Trash/f.txt", kind: "file", fid: f.fid });
  await w.restore("/Trash/f.txt");
  await go(false);
  await obligateNow(w, ns);
  const d = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice()), e = await ident(w, f.fid);
  check(d === "committed" && !(await ob.records()).length && e?.path === "/f.txt" && e.sha256 === f.sha256 && (await all(w.ws, "pending")).some((q) => J(q).includes('"again":true')), `a file taken back too late, the rebuild the first to read that: made again: ${J([d, e?.path, await all(w.ws, "pending")])}`);
  w.close();
}
/** (#22856) An older text here of a file deleted for good there though in place, renamed here, that not up yet: it isn't made
 * again, and goes once the server has answered the rename. */
async function olderTextRenamed() {
  const t = await setup(), { w, ns, ob } = t, f = await w.create("/f.txt", { content: "X" });
  const sent = async () => { const rs = await ob.records(), ops = rs.map((r) => t.echo(r)); await ob.confirmed(rs.map((r) => r.dseq)); await t.apply(ops); return ops.map((o) => o.op); };
  await ob.scan();
  await sent();
  t.op({ op: "write", path: "/f.txt", kind: "file", fid: f.fid, base: f.sha256, sha256: await shaOf("Y"), size: 1 });
  t.op({ op: "forget", path: "/Trash/f.txt", kind: "file", fid: f.fid });
  await w.rename("/f.txt", "/g.txt");
  await ob.scan();
  await obligateNow(w, ns);
  const next = (await ob.status()).nextDseq - 1, d = await pass(w, ns, next, t.log.slice()), e = await ident(w, f.fid);
  check(d === "committed" && e?.path === "/g.txt", `an older text of a file deleted there, renamed here: here until the rename is answered: ${J([d, e?.path])}`);
  const a = await W.rebuiltAcked(w, ns, (await W.passOf(w, ns)).gen, next), ops = await sent();
  check(J(ops) === J(["rename"]) && !(await ident(w, f.fid)), `…then gone: ${J([a, ops, (await ident(w, f.fid))?.path, t.log.map((o) => o.op)])}`);
  w.close();
}
/** What is to be looked at again at the end of a pull isn't, where sync was turned off here and something was changed since:
 * nothing is moved or taken away then. */
async function lookedAtAgainOff() {
  for (const what of ["renamed", "deleted"]) {
    const t = await setup(), { w, ns, ob } = t, f = await w.create("/f.txt", { content: "X" }), key = `sync:${ns}:unplaced:${f.fid}`;
    await ob.scan();
    const rs = await ob.records(), ops = rs.map((r) => t.echo(r));
    await ob.confirmed(rs.map((r) => r.dseq));
    await t.apply(ops);
    const meta = (g) => new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"), r = g(tx.objectStore("meta")); tx.oncomplete = () => ok(r?.result); tx.onerror = () => no(tx.error); });
    const cur = await meta((m) => m.get("sync:current"));
    await rewrite(w.ws, "syncIndex", (r) => (r.id !== f.fid ? r : what === "renamed" ? { ...r, path: "/g.txt", key: r.key.replace("f.txt", "g.txt") } : { ns: r.ns, id: r.id, gone: true, lastPath: "/f.txt" }));
    await meta((m) => { m.put(1, key); return m.put({ ...cur, off: true }, "sync:current"); });
    await w.write("/f.txt", "mine, since");
    await W.placeAgain(w, ns);
    const e = await ident(w, f.fid), left = await meta((m) => m.get(key)), text = await shaOf("mine, since");
    check(e?.path === "/f.txt" && e.sha256 === text && left === 1, `to be looked at again (${what} there), sync turned off and the file changed since: left as it is: ${J([e?.path, e?.sha256 === text, left])}`);
    w.close();
  }
}

/** Moves that can't be made yet (the folder they go to isn't here): what is moved stays, and nothing is written over. */
async function putBackBeside() {
  const folder = (op, path, fid, parent) => op({ op: "mkdir", path, kind: "folder", fid, ...(parent ? { parent } : {}) });
  const file = (op, path, fid, parent, c) => op({ op: "create", path, kind: "file", fid, ...(parent ? { parent } : {}), sha256: SHA(c), size: 3 });
  /** Every entry's folder is here, no identity is here twice, and all of `ids` are. */
  const whole = async (w, ids) => {
    const es = await all(w.ws, "entries"), at = new Map(es.map((e) => [e.path, e])), seen = es.map((e) => e.ident);
    const up = (e) => e.path.slice(0, e.path.lastIndexOf("/")) || "/";
    return { alone: es.filter((e) => up(e) !== "/" && up(e) !== "/Trash" && at.get(up(e))?.kind !== "folder").map((e) => e.path), twice: seen.filter((x, i) => x && seen.indexOf(x) !== i).length, missing: Object.keys(ids).filter((k) => !seen.includes(ids[k])) };
  };
  const fine = (r, not = []) => !r.alone.length && !r.twice && J(r.missing) === J(not);
  /** The folder `g` isn't here, though the account has it: to be looked at again, as after a page it couldn't be placed in. */
  const without = async (t, g, f) => {
    const row = (await all(t.w.ws, "entries")).find((e) => e.ident === g), tx = t.w.ws.transaction(["entries", "meta"], "readwrite");
    tx.objectStore("entries").delete(row.path);
    tx.objectStore("meta").put(1, `sync:${t.ns}:unplaced:${g}`);
    await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    await f();
  };
  const places = async (w, ids) => { const es = await all(w.ws, "entries"); return Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, es.find((e) => e.ident === id)?.path])); };
  const both = async (t, ids, not, what, want) => {
    const now = await whole(t.w, ids), at = await places(t.w, ids);
    check(fine(now, [not]), `${what}: all but the missing folder here, once, each in a folder that is here: ${J([now, at])}`);
    await W.placeAgain(t.w, t.ns);
    const then = await places(t.w, ids);
    check(fine(await whole(t.w, ids)) && J(then) === J(want), `${what}, looked at again: each at its place: ${J(then)}`);
    t.w.close();
  };
  // (1: /c moves into a folder that isn't here, and another /c was made meanwhile)
  for (const kind of ["folder", "file"]) {
    const t = await setup(), { op } = t, x = kind === "file" ? ".txt" : "", ids = { g: hex(16), old: hex(16), inOld: hex(16), now: hex(16), inNow: hex(16) };
    if (kind === "file") { delete ids.inOld; delete ids.inNow; }
    const make = (id, inside, c) => (kind === "file" ? [file(op, "/c.txt", id, undefined, c)] : [folder(op, "/c", id), file(op, `/c/${c}.txt`, inside, id, c)]);
    await t.apply([folder(op, "/g", ids.g), ...make(ids.old, ids.inOld, "a")]);
    await without(t, ids.g, () => t.apply([op({ op: "rename", path: "/c" + x, to: "/g/c" + x, kind, fid: ids.old, parent: ids.g }), ...make(ids.now, ids.inNow, "b")]));
    await both(t, ids, "g", `a ${kind} that can't move on yet, its name taken by another one`, kind === "file" ? { g: "/g", old: "/g/c.txt", now: "/c.txt" } : { g: "/g", old: "/g/c", inOld: "/g/c/a.txt", now: "/c", inNow: "/c/b.txt" });
  }
  // (2: /p/x can't move on yet, and /p, which it was in, is moved in the same page: before it, and after)
  for (const to of ["/q", "/r/s/q"]) {
    const t = await setup(), { op } = t, ids = { g: hex(16), h: hex(16), r: hex(16), s: hex(16), p: hex(16), x: hex(16), inX: hex(16) };
    await t.apply([folder(op, "/g", ids.g), folder(op, "/g/h", ids.h, ids.g), folder(op, "/r", ids.r), folder(op, "/r/s", ids.s, ids.r), folder(op, "/p", ids.p), folder(op, "/p/x", ids.x, ids.p), file(op, "/p/x/i.txt", ids.inX, ids.x, "a")]);
    await without(t, ids.h, () => t.apply([op({ op: "rename", path: "/p/x", to: "/g/h/x", kind: "folder", fid: ids.x, parent: ids.h }), op({ op: "rename", path: "/p", to, kind: "folder", fid: ids.p, ...(to === "/q" ? {} : { parent: ids.s }) })]));
    await both(t, ids, "h", `a folder that can't move on yet, in one that moves to ${to}`, { g: "/g", h: "/g/h", r: "/r", s: "/r/s", p: to, x: "/g/h/x", inX: "/g/h/x/i.txt" });
  }
  // (3: /p can't move on yet; what was in it moves out by itself)
  {
    const t = await setup(), { op } = t, ids = { g: hex(16), p: hex(16), x: hex(16), r: hex(16), s: hex(16), y: hex(16) };
    await t.apply([folder(op, "/g", ids.g), folder(op, "/r", ids.r), folder(op, "/r/s", ids.s, ids.r), folder(op, "/p", ids.p), file(op, "/p/x.txt", ids.x, ids.p, "a"), file(op, "/p/y.txt", ids.y, ids.p, "b")]);
    await without(t, ids.g, () => t.apply([op({ op: "rename", path: "/p/x.txt", to: "/r/s/x.txt", kind: "file", fid: ids.x, parent: ids.s }), op({ op: "rename", path: "/p", to: "/g/p", kind: "folder", fid: ids.p, parent: ids.g })]));
    await both(t, ids, "g", "a folder that can't move on yet, a file of it moving out", { g: "/g", p: "/g/p", x: "/r/s/x.txt", r: "/r", s: "/r/s", y: "/g/p/y.txt" });
  }
  // (4: the same with /p going to Trash in that page: what is on its way elsewhere isn't in Trash meanwhile)
  for (const kind of ["folder", "file"]) {
    const t = await setup(), { op } = t, x = kind === "file" ? "/x.txt" : "/x", ids = { g: hex(16), h: hex(16), p: hex(16), x: hex(16), y: hex(16), ...(kind === "folder" ? { inX: hex(16) } : {}) };
    await t.apply([folder(op, "/g", ids.g), folder(op, "/g/h", ids.h, ids.g), folder(op, "/p", ids.p), file(op, "/p/y.txt", ids.y, ids.p, "b"), ...(kind === "file" ? [file(op, "/p/x.txt", ids.x, ids.p, "a")] : [folder(op, "/p/x", ids.x, ids.p), file(op, "/p/x/i.txt", ids.inX, ids.x, "a")])]);
    const what = `a ${kind} that can't move on yet, in one that goes to Trash`;
    await without(t, ids.h, () => t.apply([op({ op: "rename", path: "/p" + x, to: "/g/h" + x, kind, fid: ids.x, parent: ids.h }), op({ op: "remove", path: "/p", to: "/Trash/p", kind: "folder", fid: ids.p })]));
    const at = await places(t.w, ids);
    check(at.x === x && (kind === "file" || at.inX === "/x/i.txt") && at.y === "/Trash/p/y.txt", `${what}: in the root meanwhile: ${J(at)}`);
    await both(t, ids, "h", what, { g: "/g", h: "/g/h", p: "/Trash/p", x: "/g/h" + x, y: "/Trash/p/y.txt", ...(kind === "folder" ? { inX: "/g/h/x/i.txt" } : {}) });
  }
}
/** Where a rebuild puts what the account has, whatever the order of the identities: each in its own folder, and nothing written
 * over (one page an identity, the pages' borders everywhere). */
/** Another device deletes a folder and empties its Trash without having read what was made, written or moved in it since: that stays
 * and is made again; what the device had read, or put there itself, goes.  Read in one page of the log or in two, by a rebuild
 * too, and as a large folder. */
async function unreadKept() {
  const chunk = W.D11.chunk;
  const texts = async (w) => { const out = {}; for (const e of await w.list("/", { recursive: true })) if (e.path !== "/Trash") out[e.path] = e.kind === "file" ? new TextDecoder().decode(await w.contents(e)) : ""; return out; };
  // (what is changed after the other device last read; what is there at the end)
  const ways = {
    "a new file": [async (w) => { await w.create("/d/new.txt", { content: "new" }); }, { "/d": "", "/d/new.txt": "new" }],
    "an edited file": [async (w) => { const r = await w.read("/d/old.txt"); await w.write("/d/old.txt", "edited", { base: r.rev, fid: r.entry.fid }); }, { "/d": "", "/d/old.txt": "edited" }],
    "a folder moved in": [async (w) => { await w.rename("/m", "/d/m"); }, { "/d": "", "/d/m": "", "/d/m/k.txt": "k" }],
    "an empty new folder": [async (w) => { await w.mkdir("/d/e"); }, { "/d": "", "/d/e": "" }],
    "a file deep in it": [async (w) => { await w.mkdir("/d/in"); await w.create("/d/in/new.txt", { content: "new" }); }, { "/d": "", "/d/in": "", "/d/in/new.txt": "new" }],
    // (the other device's rename of that very file comes after it: what it doesn't know is still said)
    "a file edited, then renamed there": [async (w) => { const r = await w.read("/d/old.txt"); await w.write("/d/old.txt", "edited", { base: r.rev, fid: r.entry.fid }); }, { "/d": "", "/d/name.txt": "edited" }, (t, id) => t.op({ op: "rename", path: "/d/old.txt", to: "/d/name.txt", kind: "file", fid: id.old })],
    // (the person here put it in Trash: its text is still what the other device never read; what only came to be there isn't)
    "a new file, in Trash here too": [async (w) => { await w.create("/d/new.txt", { content: "new" }); await w.remove("/d"); }, { "/d": "", "/d/new.txt": "new" }],
    "a file edited, in Trash here by itself": [async (w) => { const r = await w.read("/d/old.txt"); await w.write("/d/old.txt", "edited", { base: r.rev, fid: r.entry.fid }); await w.remove("/d/old.txt"); }, { "/d": "", "/d/old.txt": "edited" }, (t, id) => t.op({ op: "forget", path: "/Trash/old.txt", kind: "file", fid: id.old, view: id.read })],
    "a folder moved in, in Trash here too": [async (w) => { await w.rename("/m", "/d/m"); await w.remove("/d"); }, { moved: true }],
    // (controls)
    "nothing": [async () => {}, {}],
    "a file of the other device's own": [async () => {}, {}, (t, id) => t.op({ op: "create", path: "/d/theirs.txt", kind: "file", fid: hex(16), parent: id.d, sha256: SHA("theirs"), size: 6 })],
    "a new file, read": [async (w) => { await w.create("/d/new.txt", { content: "new" }); }, {}, undefined, "read"],
    "a new file, by a device of an earlier build": [async (w) => { await w.create("/d/new.txt", { content: "new" }); }, {}, undefined, "unsaid"],
  };
  const WAYS = Object.entries(ways).map(([what, way]) => [what, way]);
  for (const what of ["a new file", "a file deep in it", "a new file, read"]) WAYS.push([`${what}, deleted in place`, ways[what], "/d"]);
  for (const [what, [change, want, theirs, how], where] of WAYS) for (const by of ["one page", "two pages", "a rebuild", "a rebuild after", "a large folder", "a large folder, a rebuild"]) {
    const t = await setup(), { w, ns, ob } = t;
    const go = async () => { for (;;) { const { made, more } = await ob.scan(); const rs = await ob.records(), ops = rs.map((r) => t.echo(r)); await ob.confirmed(rs.map((r) => r.dseq)); await t.apply(ops); if (!made && !more && !rs.length) return ops; } };
    try {
      if (by.startsWith("a large folder")) W.D11.chunk = 3;
      const d = await w.mkdir("/d");
      await w.mkdir("/m");
      await w.create("/m/k.txt", { content: "k" });
      const old = await w.create("/d/old.txt", { content: "old" });
      if (by.startsWith("a large folder")) for (let i = 0; i < 6; i++) await w.create(`/d/x${i}.txt`, { content: "x" + i });
      await go();
      let read = t.log.at(-1).seq;
      await change(w);
      await go();
      if (how === "read") read = t.log.at(-1).seq;
      const ops = [];
      if (theirs) ops.push(theirs(t, { d: d.fid, old: old.fid, read }));
      ops.push(t.op({ op: "remove", path: "/d", to: "/Trash/d", kind: "folder", fid: d.fid }));
      // (deleted where it is, as a device that starts over says it)
      if (where) ops.pop();
      ops.push(t.op({ op: "forget", path: where || "/Trash/d", kind: "folder", fid: d.fid, ...(how === "unsaid" ? {} : { view: read }) }));
      const rebuild = async () => { await obligateNow(w, ns); const r = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice()); await W.rebuiltAcked(w, ns, (await W.passOf(w, ns)).gen, 0); return r; };
      if (by === "two pages") { await t.apply(ops.slice(0, -1)); await t.apply(ops.slice(-1)); } else if (by !== "a rebuild" && by !== "a large folder, a rebuild") await W.confirmedIndex(w)({ ns, ops });
      const r = by.includes("a rebuild") ? await rebuild() : "";
      const sent = await go();
      const { moved, ...stay } = want, now = await texts(w), m = !moved && want["/d/m"] === undefined ? { "/m": "", "/m/k.txt": "k" } : {}, all1 = { ...stay, ...m };
      // (made again as it is here: a rebuild reads the whole log first, and shows nothing of what went between)
      if (by.endsWith("a rebuild") && all1["/d/name.txt"]) { all1["/d/old.txt"] = all1["/d/name.txt"]; delete all1["/d/name.txt"]; }
      const gen = W.genPrefix(ns, (await metaGet(w.ws, `sync:${ns}:indexGen`)) ?? 0), there = Object.fromEntries((await all(w.ws, "syncIndex")).filter((x) => x.ns === gen && !x.gone).map((x) => [x.path, x.sha256 ?? ""])), here = Object.fromEntries((await w.list("/", { recursive: true })).filter((e) => e.path !== "/Trash").map((e) => [e.path, e.sha256 ?? ""]));
      const sorted = (o) => J(Object.entries(o).sort());
      check(sorted(now) === sorted(all1) && sorted(there) === sorted(here), `another device's Trash emptied, not having read of ${what} (${by}): ${Object.keys(stay).length ? "that stays, there too" : "it goes"}: ${J([now, there, r, sent.map((o) => [o.op, o.path])])}`);
    } finally { W.D11.chunk = chunk; w.close(); }
  }
}
/** What a deletion for good says it was made on: how far in the log what the person sees goes. */
async function deletionSays() {
  const last = async (w) => { const o = (await all(w.ws, "ops")).at(-1); return [o.op, o.view]; };
  for (const [what, theirs, own, emptied] of [
    ["nothing newer", false, "", 0],
    ["another device's text that waits behind one here", true, "before", 1],
    ["another device's text, seen", true, "", 0],
  ]) {
    const { w, ns, ob, op, echo, apply } = await setup();
    const f = await w.create("/f.txt", { content: "a" }), up = async () => { await ob.scan(); const rs = await ob.records(), ops = rs.map((r) => echo(r)); await ob.confirmed(rs.map((r) => r.dseq)); await apply(ops); return ops.at(-1).seq; };
    let at = await up();
    if (own === "before") { const r = await w.read("/f.txt"); await w.write("/f.txt", "c", { base: r.rev, fid: r.entry.fid }); }
    if (theirs) {
      const o = op({ op: "write", path: "/f.txt", kind: "file", fid: f.fid, base: f.sha256, sha256: SHA("b"), size: 1 });
      await apply([o]);
      at = o.seq;
    }
    await w.remove("/f.txt");
    await w.emptyTrash();
    check(J(await last(w)) === J(["emptyTrash", at - emptied]), `a deletion for good says what it was made on: ${what}: ${J([await last(w), at])}`);
    // (the readable sync's server knows no such field)
    await ob.scan();
    check((await ob.records()).every((x) => !("view" in x.op)), `…and only a sealed op says it: ${what}`);
    void ns;
    w.close();
  }
}
/** What the person here has that a deletion for good by one who hadn't read of it would take: brought back here too, listed
 * but not downloaded yet, or a copy of this device's own text that never came to be here. */
async function unreadHere() {
  const enc = (s) => new TextEncoder().encode(s), said = (e) => [e?.path, !!e?.remote];
  for (const how of ["", "read"]) {
    // (another device brought /d back first, so this one's restore finds it in place; then it deletes /d for good)
    const { w, ob, op, echo, apply, log } = await setup(), what = `brought back here too, ${how ? "which that device had read" : "not read of"}`;
    const up = async () => { await ob.scan(); const rs = await ob.records(), ops = rs.map((r) => echo(r)); await ob.confirmed(rs.map((r) => r.dseq)); await apply(ops); return rs.map((r) => r.op.op); };
    const d = await w.mkdir("/d");
    await w.create("/d/f.txt", { content: "f" });
    await w.remove("/d");
    await up();
    const theirs = op({ op: "restore", path: "/Trash/d", to: "/d", kind: "folder", fid: d.fid });
    await w.restore("/Trash/d");
    await ob.scan();
    const rs = await ob.records(), mine = rs.map((r) => echo(r)), view = how ? log.at(-1).seq : theirs.seq;
    await ob.confirmed(rs.map((r) => r.dseq));
    await apply([theirs, ...mine, op({ op: "remove", path: "/d", to: "/Trash/d", kind: "folder", fid: d.fid }), op({ op: "forget", path: "/Trash/d", kind: "folder", fid: d.fid, view })]);
    const sent = await up(), have = (await w.list("/", { recursive: true })).filter((e) => e.kind === "file").map((e) => e.path);
    check(J([sent, have]) === J(how ? [[], []] : [["mkdir", "adopt"], ["/d/f.txt"]]), `${what}: ${how ? "it goes" : "it stays, made again"}: ${J([sent, have])}`);
    w.close();
  }
  for (const how of ["", "a rebuild"]) {
    // (a file brought back here, whose folder another device has put in Trash and deleted for good since)
    const { w, ns, ob, op, echo, apply, log } = await setup(), what = `brought back here, in a folder deleted for good since${how && `, ${how}`}`;
    const up = async () => { await ob.scan(); const rs = await ob.records(), ops = rs.map((r) => echo(r)); await ob.confirmed(rs.map((r) => r.dseq)); await apply(ops); };
    const d = await w.mkdir("/d");
    await w.create("/d/f.txt", { content: "f" });
    await w.create("/d/k.txt", { content: "k" });
    await w.remove("/d/f.txt");
    await up();
    const f = await w.restore("/Trash/f.txt");
    await ob.scan();
    const rs = await ob.records();
    await apply([op({ op: "restore", path: "/Trash/f.txt", to: "/d/f.txt", kind: "file", fid: f.fid }), op({ op: "remove", path: "/d", to: "/Trash/d", kind: "folder", fid: d.fid })]);
    const was = (await byIdent(w, f.fid))?.path, last = op({ op: "forget", path: "/Trash/d", kind: "folder", fid: d.fid, view: log.at(-1).seq }), mine = rs.map((r) => echo(r));
    await ob.confirmed(rs.map((r) => r.dseq));
    if (how) { await obligateNow(w, ns); await pass(w, ns, (await ob.status()).nextDseq, log.slice()); await W.rebuiltAcked(w, ns, (await W.passOf(w, ns)).gen, 0); } else await apply([last, ...mine]);
    await up();
    const have = (await w.list("/", { recursive: true })).filter((e) => e.kind === "file").map((e) => e.path);
    check(J(have) === J(["/d/f.txt"]), `${what}: it stays, what was with it goes: ${J([was, have])}`);
    w.close();
  }
  for (const how of ["downloaded", "lost", "downloaded, a rebuild"]) {
    const lost = how === "lost", rebuild = how.endsWith("a rebuild");
    // (its bytes come after the deletion; or can't)
    const { w, ns, ob, op, echo, apply, log } = await setup(), what = `deleted before it was downloaded here, ${lost ? "its bytes not to be had" : "its bytes had after that"}${rebuild ? ", a rebuild" : ""}`;
    const d = await w.mkdir("/d"), fid = hex(16);
    await ob.scan();
    const rs = await ob.records();
    await apply(rs.map((r) => echo(r)));
    await ob.confirmed(rs.map((r) => r.dseq));
    const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc("X")))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const made = op({ op: "create", path: "/d/x.txt", kind: "file", fid, parent: d.fid, sha256: sha, size: 1 });
    await apply([made, op({ op: "remove", path: "/d", to: "/Trash/d", kind: "folder", fid: d.fid })]);
    await w.restore("/Trash/d");
    const last = op({ op: "forget", path: "/Trash/d", kind: "folder", fid: d.fid, view: made.seq + 1 });
    if (rebuild) {
      // (its restore went up meanwhile)
      await ob.scan();
      const sent = await ob.records();
      sent.map((r) => echo(r));
      await ob.confirmed(sent.map((r) => r.dseq));
      await obligateNow(w, ns);
      await pass(w, ns, (await ob.status()).nextDseq, log.slice());
      await W.rebuiltAcked(w, ns, (await W.passOf(w, ns)).gen, 0);
    } else await apply([last]);
    const before = await ob.scan(), was = await byIdent(w, fid), [it] = await W.fetchQueue(w, ns, 9);
    check(J([before.made, said(was), it?.sha256]) === J([rebuild ? 1 : 2, ["/d/x.txt", true], sha]), `${what}: it stays here, still to be downloaded, and only its folder is made (and brought back, which says nothing now): ${J([before.made, said(was), it?.sha256])}`);
    // (not to be had: its fetch given up, as sync-fetch.ts finalize does)
    if (lost) await new Promise((ok) => { const tx = w.ws.transaction("entries", "readwrite"), st = tx.objectStore("entries"), q = st.index("byIdent").get(fid); q.onsuccess = () => { const e = { ...q.result }; delete e.fetch; st.put(e); }; tx.oncomplete = ok; });
    else await W.installFetched(w, ns, it, enc("X"));
    await ob.scan();
    const ops = (await ob.records()).map((r) => [r.op.op, r.op.path]), again = (await metaGet(w.ws, `sync:${ns}:again`)) ?? [];
    check(J([ops, again]) === J([[["mkdir", "/d"], ...(rebuild ? [] : [["restore", "/Trash/d"]]), ...(lost ? [] : [["adopt", "/d/x.txt"]])], []]), `${what}: ${lost ? "it isn't waited for" : "it is made again"}: ${J([ops, again])}`);
    w.close();
  }
  for (const how of ["one page", "two pages", "read"]) {
    // (this device's own deletion takes the copy its write became, on the server, in the folder it was in)
    const { w, ns, op, ob, echo, apply } = await setup(), what = `the copy an edit became, deleted here with its folder (${how})`;
    const d = await w.mkdir("/d"), f = await w.create("/d/f.txt", { content: "a" });
    await ob.scan();
    const first = await ob.records();
    await apply(first.map((r) => echo(r)));
    await ob.confirmed(first.map((r) => r.dseq));
    const theirs = op({ op: "write", path: "/d/f.txt", kind: "file", fid: f.fid, base: f.sha256, sha256: SHA("b"), size: 1 });
    const r = await w.read("/d/f.txt");
    await w.write("/d/f.txt", "mine", { base: r.rev, fid: f.fid });
    await w.rename("/d/f.txt", "/f.txt");
    await w.remove("/d");
    await w.emptyTrash();
    await ob.scan();
    const rs = await ob.records(), mine = rs.map((x) => echo(x));
    const at = mine.findIndex((o) => o.op === "forget");
    mine[at].view = how === "read" ? theirs.seq + mine.length : theirs.seq - 1;
    await ob.confirmed(rs.map((x) => x.dseq));
    if (how === "two pages") { await apply([theirs, ...mine.slice(0, at)]); await apply(mine.slice(at)); } else await apply([theirs, ...mine]);
    // (listed here before that, or made here)
    for (const it of await W.fetchQueue(w, ns, 9)) if (it.sha256 !== SHA("b")) await W.installFetched(w, ns, it, enc("mine"));
    await W.makeNoCopies(w);
    await ob.scan();
    await apply((await ob.records()).map((x) => echo(x)));
    const texts = [];
    for (const e of await w.list("/", { recursive: true })) if (e.kind === "file" && !e.remote) texts.push(new TextDecoder().decode(await w.contents(e)));
    check(J(texts) === J(how === "read" ? [] : ["mine"]), `${what}: ${how === "read" ? "it goes" : "its text is a file here"}: ${J(texts)}`);
    void d;
    w.close();
  }
  {
    // (a folder moved here, then deleted for good with the one it is in; then this device starts over)
    const { w, ns, ob, op, echo, apply, log } = await setup();
    await w.mkdir("/d");
    await w.mkdir("/d/in");
    await ob.scan();
    const first = await ob.records();
    await apply(first.map((r) => echo(r)));
    await ob.confirmed(first.map((r) => r.dseq));
    const read = log.at(-1).seq;
    ob.sealing = true;
    await w.rename("/d/in", "/d/on");
    await w.remove("/d");
    await w.emptyTrash();
    await ob.scan();
    op({ op: "create", path: "/x.txt", kind: "file", fid: hex(16), sha256: SHA("x"), size: 1 });
    await obligateNow(w, ns);
    await pass(w, ns, (await ob.status()).nextDseq, log.slice());
    const gone = (await all(w.ws, "adoptJournal")).filter((x) => x.gone).map((x) => x.view);
    check(gone.length === 2 && gone.every((v) => v === read), `a rebuild says of each thing deleted for good what was read by then: ${J([gone, read])}`);
    w.close();
  }
}
async function rebuildPlaces() {
  const page = W.REBUILD.page, chunk = W.D11.chunk;
  const at = async (w, ids) => Object.fromEntries(await Promise.all(Object.entries(ids).map(async ([k, id]) => [k, (await ident(w, id))?.path])));
  const orders = (ks) => (ks.length < 2 ? [ks] : ks.flatMap((k, i) => orders([...ks.slice(0, i), ...ks.slice(i + 1)]).map((r) => [k, ...r])));
  /** The account's changes `ops(ids, t)` after `first(ids, t)`, which is here: rebuilt with each order of the identities. */
  const each = async (what, ks, first, ops, want, opts = {}) => {
    const bad = [];
    for (const size of [1, page]) for (const order of orders(ks)) {
      const ids = Object.fromEntries(order.map((k, i) => [k, String(i + 1) + hex(16).slice(1)]));
      const t = await setup(), { w, ns } = t;
      await t.apply(first(ids, t));
      ops(ids, t);
      await obligateNow(w, ns);
      try {
        W.REBUILD.page = size;
        if (opts.chunk) W.D11.chunk = opts.chunk;
        const d = await pass(w, ns, 1, t.log.slice());
        if (opts.chunk) await W.rebuiltAcked(w, ns, (await W.passOf(w, ns)).gen, 0);
        await W.confirmedIndex(w)({ ns, ops: [] });
        const es = await all(w.ws, "entries"), got = await at(w, ids), left = await metaGetAll(w.ws, `sync:${ns}:unplaced:`);
        if (d !== "committed" || J(got) !== J(Object.fromEntries(order.map((k) => [k, want[k]]))) || es.length !== Object.keys(want).length || left.length) bad.push([size, order.join(), d, got, es.length, left]);
      } finally { W.REBUILD.page = page; W.D11.chunk = chunk; }
      w.close();
    }
    check(!bad.length, `a rebuild, ${what}: each at its place, whatever the order: ${J(bad.slice(0, 2))} (${bad.length} of ${2 * orders(ks).length})`);
  };
  const dir = (t, path, fid, parent) => t.op({ op: "mkdir", path, kind: "folder", fid, ...(parent ? { parent } : {}) });
  const file = (t, path, fid, parent, c = "a") => t.op({ op: "create", path, kind: "file", fid, ...(parent ? { parent } : {}), sha256: SHA(c), size: 3 });
  const move = (t, path, to, fid, kind, parent) => t.op({ op: "rename", path, to, kind, fid, ...(parent ? { parent } : {}) });
  for (const g of ["/a", "/z"]) await each(`a file moved into a new folder ${g}, another made at its name`, ["old", "now", "g"],
    (i, t) => [file(t, "/f.txt", i.old)],
    (i, t) => { dir(t, g, i.g); move(t, "/f.txt", g + "/f.txt", i.old, "file", i.g); file(t, "/f.txt", i.now, undefined, "b"); },
    { old: g + "/f.txt", now: "/f.txt", g });
  await each("a folder renamed, another made at its name, a file made in that and one moved to it", ["old", "now", "c", "n", "k"],
    (i, t) => [dir(t, "/d", i.old), file(t, "/d/c.txt", i.c, i.old), file(t, "/d/k.txt", i.k, i.old)],
    (i, t) => { move(t, "/d", "/old", i.old, "folder"); dir(t, "/d", i.now); file(t, "/d/n.txt", i.n, i.now, "b"); move(t, "/old/c.txt", "/d/c.txt", i.c, "file", i.now); },
    { old: "/old", now: "/d", c: "/d/c.txt", n: "/d/n.txt", k: "/old/k.txt" });
  await each("the same with a folder too large to move at once", ["old", "now", "c", "n"],
    (i, t) => [dir(t, "/d", i.old), file(t, "/d/c.txt", i.c, i.old), ...[1, 2, 3].map((k) => file(t, `/d/k${k}.txt`, (i[`k${k}`] = "8" + hex(16).slice(1)), i.old))],
    (i, t) => { move(t, "/d", "/old", i.old, "folder"); dir(t, "/d", i.now); file(t, "/d/n.txt", i.n, i.now, "b"); move(t, "/old/c.txt", "/d/c.txt", i.c, "file", i.now); for (const k of [1, 2, 3]) delete i[`k${k}`]; },
    { old: "/old", now: "/d", c: "/d/c.txt", n: "/d/n.txt", k1: "", k2: "", k3: "" }, { chunk: 2 });
  await each("two folders whose names are swapped, a folder in one moved to the other", ["a", "b", "s", "f"],
    (i, t) => [dir(t, "/a", i.a), dir(t, "/b", i.b), dir(t, "/a/s", i.s, i.a), file(t, "/a/s/f.txt", i.f, i.s)],
    (i, t) => { move(t, "/a", "/x", i.a, "folder"); move(t, "/b", "/a", i.b, "folder"); move(t, "/x", "/b", i.a, "folder"); move(t, "/b/s", "/a/s", i.s, "folder", i.b); },
    { a: "/b", b: "/a", s: "/a/s", f: "/a/s/f.txt" });
  for (const n of [1, 30]) await each(`a folder with ${n} files deleted for good, another made at its name with a file in it`, ["old", "now", "n"],
    (i, t) => [dir(t, "/d", i.old), ...Array.from({ length: n }, (_, k) => file(t, `/d/${k}.txt`, "8" + hex(16).slice(1), i.old))],
    (i, t) => { t.op({ op: "remove", path: "/d", to: "/Trash/d", kind: "folder", fid: i.old }); t.op({ op: "forget", path: "/Trash/d", kind: "folder", fid: i.old }); dir(t, "/d", i.now); file(t, "/d/n.txt", i.n, i.now, "b"); },
    { now: "/d", n: "/d/n.txt" });
  await each("a file moved out of a folder deleted for good, a file made at the folder's name", ["d", "f", "n"],
    (i, t) => [dir(t, "/d", i.d), file(t, "/d/f.txt", i.f, i.d)],
    (i, t) => { move(t, "/d/f.txt", "/saved.txt", i.f, "file"); t.op({ op: "remove", path: "/d", to: "/Trash/d", kind: "folder", fid: i.d }); t.op({ op: "forget", path: "/Trash/d", kind: "folder", fid: i.d }); file(t, "/d", i.n, undefined, "b"); },
    { f: "/saved.txt", n: "/d" });
  await each("a folder deleted for good and made anew, its file moved out before and back after", ["old", "now", "f", "n"],
    (i, t) => [dir(t, "/d", i.old), file(t, "/d/f.txt", i.f, i.old)],
    (i, t) => { move(t, "/d/f.txt", "/f.txt", i.f, "file"); t.op({ op: "remove", path: "/d", to: "/Trash/d", kind: "folder", fid: i.old }); t.op({ op: "forget", path: "/Trash/d", kind: "folder", fid: i.old }); dir(t, "/d", i.now); move(t, "/f.txt", "/d/f.txt", i.f, "file", i.now); file(t, "/d/n.txt", i.n, i.now, "b"); },
    { now: "/d", f: "/d/f.txt", n: "/d/n.txt" });
}
const metaGetAll = (db, prefix) => new Promise((ok, no) => { const r = db.transaction("meta").objectStore("meta").getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff")); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
/** What a rebuild keeps of what was deleted for good there: by which deletion took it, over as many pages as it takes. */
async function rebuildKeeps() {
  const goOf = (t) => async (apply = true) => { await t.ob.scan(); const rs = await t.ob.records(), ops = rs.map((r) => t.echo(r)); await t.ob.confirmed(rs.map((r) => r.dseq)); if (apply) await t.apply(ops); };
  const again = async (w) => (await all(w.ws, "pending")).filter((q) => J(q).includes('"again":true')).length;
  const paths = async (w) => (await w.list("/", { recursive: true })).map((e) => e.path).sort();
  const was = { ...W.REBUILD }, chunk = W.D11.chunk;
  try {
    // (a folder taken back too late, a file of it moved out: that one's page comes after its folder's)
    {
      const t = await setup(), { w, ns, ob } = t, go = goOf(t);
      let d, fs;
      for (;;) {
        d = await w.mkdir("/d");
        if (d.fid[0] < "8") break;
        await w.remove("/d");
        await w.emptyTrash();
      }
      fs = [];
      for (let i = 0; i < 8 || !fs.some((f) => f.fid > "9"); i++) fs.push(await w.create(`/d/${i}.txt`, { content: "x" + i }));
      await go();
      await w.remove("/d");
      await go();
      t.op({ op: "forget", path: "/Trash/d", kind: "folder", fid: d.fid });
      await w.restore("/Trash/d");
      const last = fs.reduce((a, b) => (a.fid > b.fid ? a : b));
      await w.rename(last.path, "/rescued.txt");
      await go(false);
      await obligateNow(w, ns);
      Object.assign(W.REBUILD, { gonePage: 2, goneLook: 3 });
      const r = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice()), got = await paths(w);
      check(r === "committed" && got.length === fs.length + 1 && got.includes("/rescued.txt") && (await again(w)) === fs.length + 1, `a folder taken back too late, and a file of it moved out: all of it stays and is made again, over several pages: ${J([r, got, await again(w)])}`);
      Object.assign(W.REBUILD, was);
      w.close();
    }
    // (a folder taken back, a folder of it moved out: what is in that stays too, wherever another device had it in Trash, the
    // first put back in Trash or not)
    for (const how of ["", "trashed again", "moved in Trash", "only what was moved out deleted", "only what is in it deleted", "deeper"]) for (const at0 of ["waiting", "not looked at", "not looked at, another waiting", "in an earlier rebuild's journal"]) {
      const t = await setup(), { w, ns, ob } = t, go = goOf(t), d = await w.mkdir("/d"), sub = await w.mkdir("/d/sub");
      if (how === "deeper") await w.mkdir("/d/sub/in");
      const at = how === "deeper" ? "/sub/in/f.txt" : "/sub/f.txt";
      await w.create("/d" + at, { content: "important" });
      await go();
      await w.remove("/d");
      await go();
      const dirOf = (x) => ({ kind: "folder", fid: x.fid }), before = t.log.length;
      if (how === "moved in Trash") { t.op({ op: "restore", path: "/Trash/d", to: "/d", ...dirOf(d) }); t.op({ op: "rename", path: "/d/sub", to: "/sub", ...dirOf(sub) }); t.op({ op: "remove", path: "/d", to: "/Trash/d", ...dirOf(d) }); t.op({ op: "remove", path: "/sub", to: "/Trash/sub", ...dirOf(sub) }); t.op({ op: "forget", path: "/Trash/sub", ...dirOf(sub) }); }
      if (how.startsWith("only")) t.op({ op: "forget", path: "/Trash/d/sub", ...dirOf(sub) });
      else t.op({ op: "forget", path: "/Trash/d", ...dirOf(d) });
      if (at0.includes("another")) { await w.mkdir("/other"); await ob.scan(); }
      await w.restore("/Trash/d");
      if (at0.includes("journal")) {
        await ob.scan();
        await obligateNow(w, ns);
        await pass(w, ns, (await ob.status()).nextDseq, t.log.slice(0, before));
        await W.rebuiltAcked(w, ns, (await W.passOf(w, ns)).gen, 0);
      }
      if (how !== "only what is in it deleted") await w.rename("/d/sub", "/saved");
      if (how === "trashed again") await w.remove("/d");
      if (at0 === "waiting") await ob.scan();
      await obligateNow(w, ns);
      const r = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice()), f = (how === "only what is in it deleted" ? "/d/sub" : "/saved") + at.slice(4), got = await paths(w);
      check(r === "committed" && got.includes(f) && new TextDecoder().decode(await w.contents(await w.stat(f))) === "important" && got.includes("/d") === (how !== "trashed again"), `a folder taken back, one of it moved out, ${how || "nothing else"}: what is in it stays (its ops ${at0}): ${J([r, got])}`);
      w.close();
    }
    // (two files of one name deleted one after the other: only the one taken back)
    for (const order of [0, 1]) for (const sent of [true, false]) {
      const t = await setup(), { w, ns, ob } = t, go = goOf(t);
      let a, b;
      await w.mkdir("/a");
      await w.mkdir("/b");
      for (;;) {
        [a, b] = [await w.create("/a/f.txt", { content: "A" }), await w.create("/b/f.txt", { content: "B" })];
        if ((a.fid < b.fid) === !order) break;
        await w.remove("/a/f.txt");
        await w.remove("/b/f.txt");
        await w.emptyTrash();
      }
      await go();
      await w.remove("/a/f.txt");
      await go();
      t.op({ op: "forget", path: "/Trash/f.txt", kind: "file", fid: a.fid });
      t.op({ op: "remove", path: "/b/f.txt", to: "/Trash/f.txt", kind: "file", fid: b.fid });
      t.op({ op: "forget", path: "/Trash/f.txt", kind: "file", fid: b.fid });
      const inTrash = await w.remove("/b/f.txt");
      await ob.scan();
      await w.restore((await ident(w, b.fid)).path);
      if (sent) await go(false);
      else await ob.scan();
      await obligateNow(w, ns);
      const r = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice()), got = await paths(w);
      check(r === "committed" && J(got) === J(["/a", "/b", "/b/f.txt"]) && (await again(w)) === (sent ? 1 : 0), `two files with one name in Trash, one after the other, the second taken back too late: only that one stays (${order}, ${sent ? "sent" : "not sent"}): ${J([r, got, await again(w), !!inTrash])}`);
      w.close();
    }
    // (…and the other way round: the first taken back, and the other, in place here still, had its name in Trash after it)
    for (const sent of [true, false]) {
      const t = await setup(), { w, ns, ob } = t, go = goOf(t), d = await w.create("/d.txt", { content: "D" }), e = await w.create("/e.txt", { content: "E" });
      await go();
      await w.remove("/d.txt");
      await go();
      const of = (x) => ({ kind: "file", fid: x.fid });
      t.op({ op: "forget", path: "/Trash/d.txt", ...of(d) });
      t.op({ op: "rename", path: "/e.txt", to: "/d.txt", ...of(e) });
      t.op({ op: "remove", path: "/d.txt", to: "/Trash/d.txt", ...of(e) });
      t.op({ op: "forget", path: "/Trash/d.txt", ...of(e) });
      await w.restore("/Trash/d.txt");
      if (sent) await go(false);
      else await ob.scan();
      await obligateNow(w, ns);
      const r = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice()), got = await paths(w);
      check(r === "committed" && J(got) === J(["/d.txt"]) && (await again(w)) === (sent ? 1 : 0), `a file taken back too late, another here that had its name in Trash later, deleted too: only the first stays (${sent ? "sent" : "not sent"}): ${J([r, got, await again(w)])}`);
      w.close();
    }
    // (taken back too late, but written since from the text it had: that write's copy has it, whoever wrote)
    for (const by of ["another", "this one"]) for (const first of ["the write", "the restore"]) {
      const t = await setup(), { w, ns, ob } = t, go = goOf(t), d = await w.mkdir("/d"), f = await w.create("/d/f.txt", { content: "X" });
      await w.create("/d/g.txt", { content: "G" });
      await go();
      await w.remove("/d");
      await go();
      t.op({ op: "forget", path: "/Trash/d", kind: "folder", fid: d.fid });
      const write = () => t.op({ op: "write", path: "/d/f.txt", kind: "file", fid: f.fid, base: f.sha256, sha256: SHA("b"), size: 1 });
      if (by === "another" && first === "the write") write();
      await w.restore("/Trash/d");
      await go(false);
      if (by === "another" && first !== "the write") write();
      if (by !== "another") { await w.write("/d/f.txt", "Y"); await go(false); }
      await obligateNow(w, ns);
      const r = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice()), got = await paths(w), copies = got.filter((p) => !["/d", "/d/g.txt"].includes(p));
      check(r === "committed" && copies.length === 1 && (await again(w)) === 2 && !(await ident(w, f.fid)), `a folder taken back too late, a file of it written since (by ${by}; ${first} first): that text once, the rest made again: ${J([r, got, await again(w)])}`);
      w.close();
    }
    // (a file made in a folder that was deleted for good there: the folder stays for it, and nothing else that was in it)
    {
      const t = await setup(), { w, ns, ob } = t, go = goOf(t), d = await w.mkdir("/d");
      await w.create("/d/old.txt", { content: "old" });
      await go();
      t.op({ op: "remove", path: "/d", to: "/Trash/d", kind: "folder", fid: d.fid });
      t.op({ op: "forget", path: "/Trash/d", kind: "folder", fid: d.fid });
      await w.create("/d/new.txt", { content: "new" });
      await ob.scan();
      await obligateNow(w, ns);
      const r = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice()), got = await paths(w);
      check(r === "committed" && J(got) === J(["/d", "/d/new.txt"]) && (await again(w)) === 0, `a file made in a folder deleted for good there, not up yet: that stays, what else was in it goes: ${J([r, got, await again(w)])}`);
      w.close();
    }
    // (to be made again here, but another made it again, and deleted it for good after that)
    {
      const t = await setup(), { w, ns, ob } = t, go = goOf(t), f = await w.create("/f.txt", { content: "F" }), op = { path: "/f.txt", kind: "file", fid: f.fid };
      await go();
      await w.remove("/f.txt");
      await w.restore("/Trash/f.txt");
      await go();
      await t.apply([t.op({ ...op, op: "forget", path: "/Trash/f.txt" })]);
      const noted = await again(w);
      t.op({ ...op, op: "adopt", sha256: f.sha256, size: f.size });
      t.op({ ...op, op: "remove", to: "/Trash/f.txt" });
      t.op({ ...op, op: "forget", path: "/Trash/f.txt" });
      await obligateNow(w, ns);
      const r = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice()), got = await paths(w);
      await ob.scan();
      check(noted === 1 && r === "committed" && !got.length && !(await again(w)) && !(await ob.records()).length, `a file to be made again, made again and then deleted for good by another: it goes: ${J([noted, r, got, await again(w), (await ob.records()).length])}`);
      w.close();
    }
    // (a large deletion of what was in place: what of it waited for its place before stays, as the rest does)
    for (const when of ["before", "after"]) {
      const t = await setup(), { w, ns, ob } = t, go = goOf(t), d = await w.mkdir("/d"), f = await w.create("/d/f.txt", { content: "F" }), z = await w.create("/d/z.txt", { content: "Z" });
      await go();
      t.op({ op: "remove", path: "/d", to: "/Trash/d", kind: "folder", fid: d.fid });
      t.op({ op: "restore", path: "/Trash/d", to: "/d", kind: "folder", fid: d.fid });
      t.op({ op: "forget", path: "/Trash/d", kind: "folder", fid: d.fid });
      const waits = () => new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); for (const x of [f, z]) tx.objectStore("meta").put(1, `sync:${ns}:unplaced:${x.fid}`); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
      if (when === "before") await waits();
      await obligateNow(w, ns);
      W.D11.chunk = 1;
      const r = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice());
      if (when === "after") await waits();
      await W.placeAgain(w, ns);
      const got = await paths(w);
      check(r === "committed" && J(got) === J(["/d", "/d/f.txt", "/d/z.txt"]) && (await w.contents(await w.stat("/d/f.txt"))) !== undefined, `a large deletion of what was in place, a file of it noted to be placed ${when} the rebuild: it stays: ${J([r, got])}`);
      W.D11.chunk = chunk;
      w.close();
    }
    // (a pass another build staged: not gone on with; one it put in place: ended, and one more)
    for (const phase of ["capture", "view"]) {
      const t = await setup(), { w, ns, ob } = t, go = goOf(t), d = await w.mkdir("/d");
      await w.create("/d/f.txt", { content: "X" });
      await go();
      await w.remove("/d");
      await go();
      t.op({ op: "forget", path: "/Trash/d", kind: "folder", fid: d.fid });
      await w.restore("/Trash/d");
      await go(false);
      await obligateNow(w, ns);
      const next = (await ob.status()).nextDseq, older = async () => {
        const p = await W.passOf(w, ns), tx = w.ws.transaction(["meta", "syncIndex"], "readwrite"), st = tx.objectStore("syncIndex"), gp = W.genPrefix(ns, p.gen);
        const { format: _f, ...rest } = p;
        tx.objectStore("meta").put({ ...rest, ...(phase === "view" ? { at: { key: "" } } : {}) }, `sync:${ns}:pass`);
        for (const r of await new Promise((ok) => { const q = st.getAll(IDBKeyRange.bound([gp, ""], [gp, "\uffff"])); q.onsuccess = () => ok(q.result); })) if (r.gone) { const { by: _b, over: _o, ...x } = r; st.put(x); }
        st.delete(IDBKeyRange.bound([gp + "~back", ""], [gp + "~back", "\uffff"]));
        await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
        return p.gen;
      };
      let first, ended;
      if (phase === "capture") {
        first = (await W.stage(w, ns, next)).gen;
        await W.applyOps(w, ns, t.log.slice(), { prefix: W.genPrefix(ns, first), cursorAt: `sync:${ns}:pass:cursor` });
        await W.logDone(w, ns, first);
        await older();
      } else {
        await pass(w, ns, next, t.log.slice(), { beforeView: async () => { first = await older(); } });
        ended = await W.rebuiltAcked(w, ns, first, 0);
      }
      const r = await pass(w, ns, next, t.log.slice()), gen = (await W.passOf(w, ns)).gen, got = await paths(w);
      check(r === "committed" && gen > first && (phase === "capture" || ended === "again") && J(got) === J(["/d", "/d/f.txt"]) && (await again(w)) === 2, `a rebuild another version of the page ${phase === "capture" ? "staged: thrown away, and begun again" : "was putting in place: ended, and one more"}: ${J([r, first, gen, ended, got, await again(w)])}`);
      w.close();
    }
    // (a text whose copy's name doesn't fit, its answer here but its page not: a file of its own, once)
    for (const how of ["changed by another", "deleted for good", "its record still here"]) {
      const t = await setup(), { w, ns, ob } = t, go = goOf(t), name = "/x." + "e".repeat(240), f = await w.create(name, { content: "first" });
      await go();
      await w.write(name, "mine");
      await ob.scan();
      if (how === "deleted for good") { t.op({ op: "remove", path: name, to: "/Trash" + name, kind: "file", fid: f.fid }); t.op({ op: "forget", path: "/Trash" + name, kind: "file", fid: f.fid }); }
      else t.op({ op: "write", path: name, kind: "file", fid: f.fid, base: f.sha256, sha256: await shaOf("theirs"), size: 6 });
      const recs = await ob.records();
      recs.forEach((r) => t.echo(r));
      if (how !== "its record still here") await ob.confirmed(recs.map((r) => r.dseq));
      const mine = async () => { const out = []; for (const e of await w.list("/", { recursive: true })) { const b = e.kind === "file" && !e.remote ? await w.contents(e) : undefined; if (b && new TextDecoder().decode(b) === "mine") out.push(e.path); } return out; };
      const said = [];
      for (let i = 0; i < 2; i++) {
        await obligateNow(w, ns);
        said.push(await pass(w, ns, (await ob.status()).nextDseq, t.log.slice()));
        if (how === "its record still here") break;
        await W.rebuiltAcked(w, ns, (await W.passOf(w, ns)).gen, 0);
        await W.makeNoCopies(w);
      }
      if (how === "its record still here") {
        for (let i = 0; i < 20 && (await ob.drainJournal()).more; i++);
        const ups = (await ob.records()).filter((r) => r.op.sha256 === recs[0].op.sha256).length, kept = await metaGetAll(w.ws, "conflictText:");
        check(ups === 1 && !kept.length, `a text whose copy's name doesn't fit, ${how} as the rebuild begins: sent by its journal, and not kept beside: ${J([said, ups, kept])}`);
      } else check(said.every((x) => x === "committed") && (await mine()).length === 1, `a text whose copy's name doesn't fit (${how}), a rebuild before its page: in a file of its own, once, after two: ${J([said, await mine()])}`);
      w.close();
    }
  } finally { Object.assign(W.REBUILD, was); W.D11.chunk = chunk; }
}
/** A save still in the queue as a rebuild begins, numbered past what the server took: it goes up by its own record, and not
 * once more from the rebuild's journal, though its echo comes before the journal's turn; but if the server's own copy
 * of it can't be (the op did nothing there), its text goes up from the journal. */
async function upByQueue() {
  for (const nothing of [false, true]) {
    const t = await setup(), { w, ns, ob } = t, f = await w.create("/f.txt", { content: "X" }), what = `a save in the queue, a rebuild, its echo first${nothing ? ", an op that did nothing" : ""}`;
    await ob.scan();
    const [c] = await ob.records(), e = t.echo(c);
    await ob.confirmed([c.dseq]);
    await t.apply([e]);
    for (const s of ["Y", "Z"]) { await w.write("/f.txt", s); await ob.scan(); }
    const [first, second] = await ob.records();
    t.echo({ dseq: first.dseq, op: { op: "mkdir", path: "/z", kind: "folder", fid: hex(16), dseq: first.dseq, t: 1, by: "person" } });
    t.op({ op: "write", path: "/f.txt", kind: "file", fid: f.fid, base: f.sha256, sha256: await shaOf("T"), size: 1 });
    await obligateNow(w, ns);
    const d = await pass(w, ns, second.dseq, t.log.slice()), left = await ob.records();
    check(d === "committed" && left.length === 1 && left[0].dseq === second.dseq, `${what}: (the second save waits): ${J([d, left.map((r) => r.op)])}`);
    const up = t.echo(left[0]);
    if (nothing) up.sha256 = await shaOf("not taken"), up.op = "mkdir", up.kind = "folder", up.path = "/z", up.fid = hex(16);
    await ob.confirmed([up.dseq], new Map(), new Map([[up.dseq, up.seq]]));
    const early = await ob.drainJournal(), none = (await ob.records()).length;
    check(early.wait === true && early.more && early.made === 0 && none === 0, `${what}: nothing from the journal before that page is applied: ${J([early, none])}`);
    await t.apply([up]);
    for (let i = 0; i < 20 && (await ob.drainJournal()).more; i++);
    const z = await shaOf("Z"), again = (await ob.records()).filter((r) => r.op.sha256 === z), files = (await w.list("/", { recursive: true })).filter((x) => x.kind === "file").map((x) => x.sha256 === z);
    check(nothing ? again.length === 1 : again.length === 0 && files.length === 2 && files.filter(Boolean).length === 1, `${what}: ${nothing ? "sent from the journal" : "not sent once more: both texts, each once"}: ${J([again.map((r) => r.op), files])}`);
    w.close();
  }
}
/** A text saved, another after it, and the first once more as a rebuild begins, that not looked at yet: it goes up, made from
 * the other, which is the server's by then, however the two come back: in one page or in two. */
async function backToAnEarlierText() {
  for (const pages of ["one page", "two pages", "two answers"]) {
    const t = await setup(), { w, ns, ob } = t, f = await w.create("/f.txt", { content: "X" }), what = `a text gone back to as a rebuild begins, ${pages}`;
    await ob.scan();
    const [c] = await ob.records(), e = t.echo(c);
    await ob.confirmed([c.dseq]);
    await t.apply([e]);
    for (const s of ["Y", "Z", "Q"]) { await w.write("/f.txt", s); await ob.scan(); }
    await w.write("/f.txt", "Z");
    const [first, z, q] = await ob.records();
    t.echo({ dseq: first.dseq, op: { op: "mkdir", path: "/z", kind: "folder", fid: hex(16), dseq: first.dseq, t: 1, by: "person" } });
    await obligateNow(w, ns);
    const d = await pass(w, ns, z.dseq, t.log.slice()), left = (await ob.records()).map((r) => r.dseq);
    check(d === "committed" && J(left) === J([z.dseq, q.dseq]), `${what}: (two saves wait): ${J([d, left])}`);
    const recs = (await ob.records()).map((r) => t.echo(r)), seqs = new Map(recs.map((o) => [o.dseq, o.seq]));
    if (pages === "two answers") for (const o of recs) { await ob.confirmed([o.dseq], new Map(), seqs); await ob.drainJournal(); await t.apply([o]); }
    else {
      await ob.confirmed(recs.map((o) => o.dseq), new Map(), seqs);
      if (pages === "two pages") for (const o of recs) { await t.apply([o]); await ob.drainJournal(); }
      else await t.apply(recs);
    }
    for (let i = 0; i < 20 && (await ob.drainJournal()).more; i++);
    await ob.scan();
    const [zs, qs] = [await shaOf("Z"), await shaOf("Q")], here = await w.stat("/f.txt"), ups = (await ob.records()).map((r) => [r.op.op, r.op.sha256 === zs, r.op.base === qs]);
    check(here?.sha256 === zs && !here.remote && J(ups) === J([["write", true, true]]), `${what}: here still, and sent, made from the other: ${J([here?.sha256 === zs, here?.sha256 === qs, here?.remote, ups])}`);
    w.close();
  }
}
/** The same, the first of the two saved again only as the rebuild lists what is here, an unrelated folder's number the one
 * that was taken: that text goes up last, made from the other. */
async function savedAgainMeanwhile() {
  for (const pages of ["one page", "two pages", "two answers"]) {
    const t = await setup(), { w, ns, ob } = t, f = await w.create("/f.txt", { content: "X" }), what = `a text saved again while a rebuild lists what is here, ${pages}`;
    await ob.scan();
    const [c] = await ob.records(), e = t.echo(c);
    await ob.confirmed([c.dseq]);
    await t.apply([e]);
    await w.mkdir("/unrelated");
    await ob.scan();
    for (const s of ["Y", "Z"]) { await w.write("/f.txt", s); await ob.scan(); }
    const [dir, y, z] = await ob.records(), [ys, zs] = [await shaOf("Y"), await shaOf("Z")];
    let during, listed;
    t.echo({ dseq: dir.dseq, op: { op: "mkdir", path: "/z", kind: "folder", fid: hex(16), dseq: dir.dseq, t: 1, by: "person" } });
    await obligateNow(w, ns);
    const d = await pass(w, ns, y.dseq, t.log.slice(), { duringCapture: async (p) => { during = p.phase; await w.write("/f.txt", "Y"); }, beforeDone: async (p) => { listed = (await all(w.ws, "adoptJournal")).some((r) => r.ns === W.journalPrefix(ns, p.gen) && r.id === f.fid && r.sha256 === ys); } }), left = (await ob.records()).map((r) => r.dseq);
    check(d === "committed" && J(left) === J([y.dseq, z.dseq]) && during === "capture" && listed, `${what}: (two saves wait, and the new one is listed): ${J([d, left, during, listed])}`);
    const recs = (await ob.records()).map((r) => t.echo(r)), seqs = new Map(recs.map((o) => [o.dseq, o.seq]));
    if (pages === "two answers") for (const o of recs) { await ob.confirmed([o.dseq], new Map(), seqs); await ob.drainJournal(); await t.apply([o]); }
    else {
      await ob.confirmed(recs.map((o) => o.dseq), new Map(), seqs);
      if (pages === "two pages") for (const o of recs) { await t.apply([o]); await ob.drainJournal(); }
      else await t.apply(recs);
    }
    for (let i = 0; i < 20 && (await ob.drainJournal()).more; i++);
    await ob.scan();
    const here = await w.stat("/f.txt"), all2 = await ob.records(), ups = all2.filter((r) => r.op.kind === "file").map((r) => [r.op.op, r.op.sha256 === ys, r.op.base === zs]);
    check(here?.sha256 === ys && !here.remote && J(ups) === J([["write", true, true]]) && all2.some((r) => r.op.path === "/unrelated") && !!(await w.stat("/unrelated")), `${what}: here still, and sent, made from the other: ${J([here?.sha256 === ys, here?.remote, ups, all2.map((r) => r.op.path)])}`);
    w.close();
  }
}
/** The queue's save did nothing on the server, though its echo is the very op: another device had saved, and the copy's name
 * doesn't fit so deep.  Its text isn't the server's then: it stays here, and goes up from the journal, whatever comes next. */
async function upButNotKept() {
  const t = await setup(), { w, ns, ob } = t, sent = async () => { const rs = await ob.records(), ops = rs.map((r) => t.echo(r)); await ob.confirmed(rs.map((r) => r.dseq)); await t.apply(ops); };
  let dir = "";
  for (let i = 0; i < 5; i++) await w.mkdir((dir += "/" + String(i).repeat(200)));
  const at = dir + "/file.txt", f = await w.create(at, { content: "X" });
  await ob.scan();
  await sent();
  for (const s of ["Y", "Z"]) { await w.write(at, s); await ob.scan(); }
  const [first, second] = await ob.records();
  t.echo({ dseq: first.dseq, op: { op: "mkdir", path: "/z", kind: "folder", fid: hex(16), dseq: first.dseq, t: 1, by: "person" } });
  t.op({ op: "write", path: at, kind: "file", fid: f.fid, base: f.sha256, sha256: await shaOf("T"), size: 1 });
  await obligateNow(w, ns);
  const d = await pass(w, ns, second.dseq, t.log.slice()), up = t.echo((await ob.records())[0]);
  const next = t.op({ op: "write", path: at, kind: "file", fid: f.fid, base: await shaOf("T"), sha256: await shaOf("W"), size: 1 });
  await ob.confirmed([up.dseq], new Map(), new Map([[up.dseq, up.seq]]));
  await t.apply([up, next]);
  for (let i = 0; i < 20 && (await ob.drainJournal()).more; i++);
  const z = await shaOf("Z"), here = await w.stat(at), files = (await w.list("/", { recursive: true })).filter((x) => x.kind === "file").length, ups = (await ob.records()).map((r) => [r.op.op, r.op.sha256 === z]);
  check(d === "committed" && up.op === "write" && up.sha256 === z && files === 1, `a save that did nothing on the server: (its very op, and no copy of it): ${J([d, up.op, files])}`);
  check(here?.sha256 === z && !here.remote && J(ups) === J([["write", true]]), `a save that did nothing on the server: its text here still, and sent again: ${J([here?.sha256 === z, here?.remote, ups])}`);
  w.close();
}
/** Nothing of the log applied any more (a large move's halt): what waits for a page goes up without it. */
async function noPageToWaitFor() {
  const t = await setup(), { w, ns, ob } = t, f = await w.create("/f.txt", { content: "X" });
  await ob.scan();
  const [c] = await ob.records(), e = t.echo(c);
  await ob.confirmed([c.dseq]);
  await t.apply([e]);
  for (const s of ["Y", "Z"]) { await w.write("/f.txt", s); await ob.scan(); }
  const [first, z] = await ob.records();
  t.echo({ dseq: first.dseq, op: { op: "mkdir", path: "/z", kind: "folder", fid: hex(16), dseq: first.dseq, t: 1, by: "person" } });
  await obligateNow(w, ns);
  await pass(w, ns, z.dseq, t.log.slice());
  const up = t.echo((await ob.records())[0]);
  await ob.confirmed([up.dseq], new Map(), new Map([[up.dseq, up.seq]]));
  const waits = await ob.drainJournal(true, true);
  for (let i = 0; i < 20 && (await ob.drainJournal(true, false)).more; i++);
  const sent = (await ob.records()).filter((r) => r.op.sha256 === z.op.sha256).length, left = await metaGet(w.ws, `sync:${ns}:journal`);
  await w.create("/later.txt", { content: "L" });
  await ob.scan();
  check(waits.wait === true && sent === 1 && left === undefined && (await ob.records()).some((r) => r.op.path === "/later.txt"), `no page applied any more: the journal goes on, and what is new after it: ${J([waits, sent, left])}`);
  w.close();
}
/** Every record of `store`, rewritten by `f`. */
const rewrite = (db, store, f) => new Promise((ok, no) => { const tx = db.transaction(store, "readwrite"), c = tx.objectStore(store).openCursor(); c.onsuccess = () => { if (c.result) { c.result.update(f(c.result.value)); c.result.continue(); } }; tx.oncomplete = ok; tx.onerror = () => no(tx.error); });

/** (#22836) A write an earlier build held (no `unsent`), its record confirmed and gone, the file then renamed or put in
 * Trash: a rebuild that replaces that change still sends the write, on the version it was made from. */
async function heldThenRebuilt(how, strip) {
  const cap = W.PINS.capBytes;
  const t = await setup(), { w, ns, ob } = t;
  const sent = async () => { const rs = await ob.records(), ops = rs.map((r) => t.echo(r)); await ob.confirmed(rs.map((r) => r.dseq)); await t.apply(ops); };
  try {
    const f = await w.create("/f.txt", { content: "X" });
    await ob.scan();
    await sent();
    W.PINS.capBytes = 0;
    for (const s of ["Z1", "Z2"]) { await w.write("/f.txt", s); await ob.scan(); }
    if (how === "renamed") await w.rename("/f.txt", "/g.txt"); else await w.remove("/f.txt");
    await ob.scan();
    const [first] = await ob.records(), e = t.echo(first);
    await ob.confirmed([first.dseq]);
    await t.apply([e]);
    if (strip) await rewrite(w.ws, "pending", (p) => { for (const s of Object.values(p.byNs ?? {})) delete s.unsent; return p; });
    await obligateNow(w, ns);
    const next = (await ob.status()).nextDseq, d = await pass(w, ns, next, t.log.slice()), a = await W.rebuiltAcked(w, ns, (await W.passOf(w, ns)).gen, next);
    if (how === "restored") await w.restore((await ident(w, f.fid)).path);
    for (let i = 0; i < 20 && (await ob.drainJournal()).more; i++);
    for (let i = 0; i < 3; i++) { await ob.scan(); await sent(); }
    const z1 = await shaOf("Z1"), z2 = await shaOf("Z2"), got = t.log.filter((o) => o.op === "write" && o.sha256 === z2);
    check(d === "committed" && a === "resumed" && got.length === 1 && got[0].base === z1, `#22836: a write held${strip ? " by an earlier build" : ""}, the file ${how}, a rebuild: sent on the version it was made from (${J([d, a, got.map((o) => [o.op, o.base === z1])])})`);
  } finally { W.PINS.capBytes = cap; w.close(); }
}
async function heldRebuilds() {
  for (const how of ["renamed", "in Trash", "restored"]) for (const strip of [true, false]) await heldThenRebuilt(how, strip);
}
/** (#22836) Nothing recorded says a file was edited, and yet its bytes aren't a version the server had: a rebuild says
 * "not known" (no `bases`), which keeps both, never "not edited here". */
async function doubtKept() {
  const t = await setup(), { w, ns, ob } = t;
  const f = await w.create("/f.txt", { content: "X" });
  await ob.scan();
  const [c] = await ob.records(), e = t.echo(c);
  await ob.confirmed([c.dseq]);
  await t.apply([e]);
  await w.write("/f.txt", "Z");
  await w.rename("/f.txt", "/g.txt");
  await ob.scan();
  // (as if the write's record had been lost)
  const z = await shaOf("Z"), y = await shaOf("Y"), rec = (await ob.records()).find((r) => r.op.sha256 === z);
  await new Promise((ok, no) => { const tx = w.ws.transaction(["outbox", "pending"], "readwrite"); tx.objectStore("outbox").delete([ns, rec.dseq]); tx.objectStore("pending").clear(); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  t.op({ op: "write", path: "/f.txt", kind: "file", fid: f.fid, sha256: y, size: 1, base: await shaOf("X") });
  await obligateNow(w, ns);
  const d = await pass(w, ns, (await ob.status()).nextDseq, t.log.slice());
  const j = (await all(w.ws, "adoptJournal")).find((r) => r.id === f.fid);
  check(d === "committed" && j?.sha256 === z && j.bases === undefined, `#22836, a rebuild: bytes the server never had, no record of an edit: "not known", never "not edited" (${J([d, j])})`);
  w.close();
}

// ---- #22836, a model: random edits here and elsewhere, renames, Trash, scans, acks (some lost, some refusals), pages,
// downloads and rebuilds, against the server's rule for a file's bytes.  No version is replaced by one not made from it,
// this device's last edit goes up (or something made from it does), and both sides end the same.  A failing run is
// cut down to the steps it needs.  A longer campaign: WIDE=model:FROM:COUNT or WIDE=rebuilds:FROM:COUNT (55 s at most).
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ident = async (w, id) => { for (const d of ['/', '/Trash']) { const e = (await w.list(d, { recursive: true }).catch(() => [])).find((x) => x.ident === id); if (e) return e; } };
const NAMES = ["write", "write", "write", "write", "same", "other", "other", "rename", "trash", "scan", "scan", "up", "down", "down", "fetch", "rebuild"];
function plan(seed, more) {
  const R = rng(seed), pick = (n) => Math.floor(R() * n), acts = [];
  for (let i = 6 + pick(16); i > 0; i--) { const a = more && R() < 0.2 ? "rebuild" : NAMES[pick(16)];
    acts.push(a === "up" ? [a, 1 + pick(3), R() < 0.25 ? "lost" : R() < 0.2 ? "refuse" : ""] : a === "down" ? [a, 1 + pick(3)] : a === "rebuild" ? [a, R() < (more ? 0.8 : 0.3), R() < 0.7] : [a]); }
  return { cap0: R() < 0.6, acts };
}
async function model(seed, more, stats) {
  let pl = plan(seed, more), err;
  const go = async (q) => { try { await play(seed, q, stats); return null; } catch (e) { return e; } };
  if (!(err = await go(pl))) return;
  const kind = (e) => String(e.message).replace(/^seed \d+: /, "").slice(0, 9);
  for (let i = 0; i < pl.acts.length; ) { const q = { ...pl, acts: pl.acts.filter((_, j) => j !== i) }, e = await go(q); if (e && kind(e) === kind(err)) { pl = q; err = e; } else i++; }
  throw err;
}
async function play(seed, pl, stats) {
  const cap = W.PINS.capBytes;
  const t = await setup(), { w, ns, ob } = t, trace = [];
  const names = {}, anc = {}; // sha -> label; label -> Set of labels it descends from
  let k = 0;
  const put = async (label, from) => { names[await shaOf(label)] = label; anc[label] ??= new Set(from ? [from, ...anc[from]] : []); return label; };
  const fail = (m) => { throw new Error(`seed ${seed}: ${m}\n    ${trace.join("; ")}`); };
  const srv = { cur: null, taken: 0, applied: 0 };
  let here = null, mine = null, refusedSha = new Set();
  const fid = { v: null };
  const take = (o) => { // the server's rule on the file's bytes
    if (o.kind !== "file" || !o.sha256) return;
    if (srv.cur === null || o.op === "create") { srv.cur = o.sha256; return; }
    if (o.op !== "write") return;
    if (o.sha256 === srv.cur) return;
    if (o.base !== srv.cur) { stats.copies = (stats.copies ?? 0) + 1; o.copied = true; return; }
    const S = names[o.sha256], C = names[srv.cur];
    if (!anc[S]?.has(C) && o.device === w.device) fail(`LOST: ${S} replaced ${C}, not made from it`);
    srv.cur = o.sha256;
  };
  const deliver = async (n) => {
    const page = t.log.slice(srv.applied, srv.applied + n); if (!page.length) return;
    const own = page.filter((o) => o.device === w.device).map((o) => o.dseq);
    if (own.length) await ob.confirmed(own);
    await t.apply(page);
    srv.applied += page.length;
    const e = await ident(w, fid.v);
    if (e && !e.fetch && names[e.sha256]) here = names[e.sha256];
  };
  const doFetch = async () => {
    const it = (await W.fetchQueue(w, ns, 9)).find((x) => x.fid === fid.v); if (!it) return;
    const l = names[it.sha256]; if (!l) return;
    const r = await W.installFetched(w, ns, it, new TextEncoder().encode(l));
    if (r === "installed") { here = l; mine = mine && t.log.some((o) => names[o.sha256] === mine) ? null : mine; }
  };
  const drain = async () => { for (let i = 0; i < 40; i++) if (!(await ob.drainJournal()).more) return; };
  const sendUp = async (n, how) => {
    const recs = (await ob.records()).filter((r) => r.accepted === undefined && r.dseq > srv.taken).slice(0, n);
    const acks = [];
    for (const r of recs) {
      if (how === "refuse") { srv.taken = r.dseq; if (r.op.sha256) { refusedSha.add(r.op.sha256); stats.refused = (stats.refused ?? 0) + 1; } acks.push({ dseq: r.dseq, code: "missing" }); break; }
      const o = t.echo(r); take(o); srv.taken = r.dseq; acks.push({ dseq: r.dseq, seq: o.seq });
    }
    if (how !== "lost" && acks.length) await ob.acked(acks);
    else if (acks.length) stats.lostAck = (stats.lostAck ?? 0) + 1;
    return acks.some((a) => "code" in a);
  };
  const rebuild = async (gone) => {
    await obligateNow(w, ns);
    const next = gone ? (await ob.status()).nextDseq : srv.taken + 1;
    const d = await pass(w, ns, next, t.log.slice());
    if (d !== "committed") fail("rebuild: " + d);
    const ra = await W.rebuiltAcked(w, ns, (await W.passOf(w, ns)).gen, next); if (ra !== "resumed") fail("rebuild ack: " + ra);
    srv.taken = Math.max(srv.taken, next - 1); srv.applied = t.log.length; stats.rebuilds = (stats.rebuilds ?? 0) + 1;
    const e = await ident(w, fid.v); if (e && !e.fetch && names[e.sha256]) here = names[e.sha256];
  };
  const quiesce = async () => {
    for (let i = 0; i < 6; i++) { await drain(); await ob.scan(); await sendUp(99); await deliver(9999); await doFetch(); }
  };
  try {
    W.PINS.capBytes = pl.cap0 ? 0 : cap;
    trace.push("cap=" + W.PINS.capBytes);
    const f = await w.create("/f.txt", { content: await put("X") }); fid.v = f.fid; here = "X"; mine = "X";
    await ob.scan(); await sendUp(9); await deliver(9);
    for (const [a, x, y] of pl.acts) {
      const e = await ident(w, fid.v);
      if (a === "write") { if (!e || e.trashed) continue; const l = await put("Z" + ++k, here); anc[l].add(here); trace.push(`${l}<-${here}`); await w.write(e.path, l); here = mine = l; }
      else if (a === "same") { if (!e || e.trashed || e.fetch) continue; trace.push("same " + here); await w.write(e.path, here); }
      else if (a === "other") { const from = names[srv.cur], l = await put("Y" + ++k, from), o = t.op({ op: "write", path: "/f.txt", kind: "file", fid: fid.v, sha256: await shaOf(l), size: l.length, base: srv.cur }); trace.push(`other ${l}<-${from}`); take(o); }
      else if (a === "rename") { if (!e || e.trashed) continue; const to = e.path === "/f.txt" ? "/g.txt" : "/f.txt"; if (await w.stat(to)) continue; trace.push("rename"); await w.rename(e.path, to); }
      else if (a === "trash") { if (!e) continue; trace.push(e.trashed ? "restore" : "trash"); if (e.trashed) await w.restore(e.path); else await w.remove(e.path); }
      else if (a === "scan") { trace.push("scan"); await ob.scan(); }
      else if (a === "up") { const n = x, how = y; trace.push(`up ${n} ${how}`); if (await sendUp(n, how)) { trace.push("rebuild(refused)"); await rebuild(false); await drain(); } }
      else if (a === "down") { const n = x; trace.push("down " + n); await deliver(n); }
      else if (a === "fetch") { trace.push("fetch"); await doFetch(); }
      else { const g = x; trace.push("rebuild" + (g ? " all" : "")); await rebuild(g); if (y) { trace.push("drain"); await drain(); } }
    }
    trace.push("end");
    const last = mine, lastSha = last && (await shaOf(last)), want = !last || refusedSha.has(lastSha);
    await quiesce();
    const e = await ident(w, fid.v);
    const inLog = t.log.some((o) => o.sha256 === lastSha), kids = t.log.some((o) => anc[names[o.sha256]]?.has(last));
    if (e?.trashed) { trace.push("restore at end"); await w.restore(e.path); await quiesce(); }
    if (!want && !t.log.some((o) => o.sha256 === lastSha) && !kids) fail(`EDIT GONE: ${last} never sent (listed ${J(await ident(w, fid.v))}; pending ${J(await all(w.ws, "pending"))}; log ${t.log.map((o) => o.op + ":" + (names[o.sha256] ?? "")).join(",")})`);
    const z = await ident(w, fid.v);
    if (z?.sha256 !== srv.cur) fail(`APART: here ${names[z?.sha256]}, server ${names[srv.cur]}; outbox ${(await ob.records()).length}`);
    if ((await ob.records()).length) fail("outbox not empty");
    stats.runs = (stats.runs ?? 0) + 1; if (want) stats.lastRefused = (stats.lastRefused ?? 0) + 1;
  } finally { W.PINS.capBytes = cap; w.close(); }
}
/** Seeds `from`..`from + n - 1` and `also`, `ms` at most. */
async function models(kind, from, n, also = [], ms = 55_000) {
  const t0 = performance.now(), stats = {}, seeds = [...also, ...Array.from({ length: n }, (_, i) => from + i)];
  let bad = 0, ran = 0;
  for (const s of seeds) {
    if (bad >= 6 || performance.now() - t0 > ms) break;
    ran++;
    try { await model(s, kind === "rebuilds", stats); } catch (e) { bad++; check(false, `#22836, the model (${kind}): ${String(e?.stack ?? e).slice(0, 1800)}`); }
  }
  check(!bad, `#22836, the model (${kind}): ${ran} runs, figures ${J({ ...stats, ms: Math.round(performance.now() - t0) })}`);
}
/** A fixed set, a few seconds: seeds that lost an edit before their fix, and some more. */
async function modelRuns() {
  await models("rebuilds", 0, 6, [30, 62, 174, 179, 439, 1753]);
  await models("model", 0, 6);
}

/** (N5 of D11's r8 notes: measured, not asserted here: a server forget of a 100,000-entry folder, short or maximum-width
 * rows; FORGET=1 or FORGET=wide runs only this) */
async function bigForget(wide) {
  const m = await moveMeasured(10, 9_998, wide, "forget");
  check(true, "big forget figures: " + J({ wide, entries: m.n, gone: m.moved, ms: Math.round(m.ms), longestTaskMs: Math.round(m.longest), heapGrowthMiB: +m.heapMiB.toFixed(1) }));
}

export async function run(wide = "") {
  if (/^(model|rebuilds):/.test(wide)) {
    const [kind, from, n] = wide.split(":");
    await models(kind, +from, +n);
    return results;
  }
  if (wide === "forget" || wide === "forget-wide") {
    try { await bigForget(wide === "forget-wide"); } catch (e) { check(false, `bigForget: threw ${e?.stack ?? e}`); }
    return results;
  }
  for (const t of [remoteCreate, unreadKept, deletionSays, unreadHere, remoteMoves, collisions, theirRenameNotOurs, intentsKept, keptNotDeleted, traceA4, strayPosition, strayPass, lateEchoes, resetGenerations, traceA3, nCasRestartPins, drainOrder, journalCursorReplaced, writeBases, writeBasesMore, rebuildBases, heldRebuilds, doubtKept, keptThenMoved, upByQueue, backToAnEarlierText, savedAgainMeanwhile, upButNotKept, noPageToWaitFor, journalBringsBack, backTooLate, olderTextRenamed, lookedAtAgainOff, rebuildPlaces, rebuildKeeps, putBackBeside, modelRuns, () => bigMove(wide)].filter((t) => !wide.startsWith("only:") || wide.slice(5).split(",").includes(t.name))) {
    try { await t(); } catch (e) { check(false, `${t.name}: threw ${e?.stack ?? e}`); }
  }
  return results;
}
