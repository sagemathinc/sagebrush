// ci: web-sync.11 order=61 chrome
// TimeTravel's versions of My files' files in every browser of the account (web/workspace/my-files-versions.ts, tt-drive.ts,
// tt-sender.ts), against the real /api/cloud/v1 in Miniflare: browsers of one account, each its own profile, with what the
// editors keep of a text file, a notebook and a board in their own history databases. A row for each way a version could be
// lost, or shown where it shouldn't be.
//   CHROME=chromium node web/cloud/sync/test-timetravel-drive.mjs
import "../../workspace/tt-on-suites.mjs";
import { checks, rig } from "./my-files-rig.mjs";
import { crash, offline } from "../../workspace/cloud-devices.mjs";

const A = "7e7e7e7e-0001-4a9f-8a9f-a9f1a9f1c001";
const { ok, done } = checks();
const J = JSON.stringify, same = (a, b) => J(a) === J(b);
const code = [["../timetravel/log.ts", "TextLog"], ["../notebook/stores.js", "IdbPatchStore, openHistoryDb, openBoardHistoryDb"], ["../board/history.ts", "BoardHistory"],
  ["tt-logs.ts", "readLogs, addTo, newId, TT"], ["tt-snap.ts", "SNAP, newestFirst"], ["tt-reader.ts", "Reader"], ["tt-history.ts", "historyOf, openHistory, valueAt"], ["tt-store.ts", "parted"], ["tt-drive.ts", "DRIVE"], ["tt-sender.ts", "SENDER"], ["tt-carry.ts", "carry"], ["tt-ask.ts", "ask, askOpen, onNews, ASK"], ["tt-hidden.ts", "withoutHistories, whole"],
  ["cloud-volume.ts", "volumeFetch, INDEX"], ["tt-board.ts", "boardCodec"], ["my-files-ws.ts", "identOf"], ["../notebook/history.js", "* as hist"]];
/** On the page: `edit(path, text)` as an editor of texts does it, a version kept and the file saved; `log(path)`, the texts of
 *  every version the account has of it, as a page that shows TimeTravel is given them (null: none, or why not). */
const HELP = `(async () => {
  const { hist } = m;
  Object.assign(m.DRIVE, { aloneMs: 1500, readMs: 100, gatherMs: 500 });
  Object.assign(m.SENDER, { afterMs: 20, againMs: 1000 });
  m.ASK.hereMs = 800;
  const textOf = (s, t) => m.valueAt(s, [t])?.getOne({ type: "text" })?.text ?? null;
  const TEXT = hist.createImmerDbCodec({ primaryKeys: ["type"], stringCols: ["text"] });
  window.keyOf = async (path, kind = "text") => { const e = await ws.stat(path), id = m.identOf(e); return kind === "text" ? "file:" + id + ":text" : kind === "board" ? "board:local:" + id : id; };
  window.version = async (path, ...texts) => {
    const db = await m.openHistoryDb(), log = await new m.TextLog(hist, new m.IdbPatchStore(db, await keyOf(path))).init();
    for (const t of texts) log.came(t, {});
    await log.close();
    return true;
  };
  window.edit = async (path, ...texts) => {
    if (!(await ws.stat(path))) await put(path, "");
    for (const t of texts) { await version(path, t); await put(path, t); }
    return true;
  };
  window.log = async (path, kind = "text") => {
    const a = await m.ask(await keyOf(path, kind));
    if (a.why) return a.why;
    if (!a.files) return null;
    const r = await m.readLogs(a.files), p = m.parted(r), codec = kind === "text" ? TEXT : kind === "board" ? m.boardCodec : hist.notebookCodec, h = m.historyOf(p.versions, codec), s = await m.openHistory(h, codec);
    window.last = { names: [...p.who.values()], kinds: p.kinds, whole: h.whole, logs: p.who.size };
    return h.envs.map((e) => kind === "text" ? textOf(s, e.time) : JSON.stringify(m.valueAt(s, [e.time]).get().map((x) => x.input ?? x.text ?? x.title ?? "").filter(Boolean)));
  };
  /** …read from its end, as a panel does: what is shown first, then all, and how many files each took */
  window.steps = async (path) => {
    const a = await m.askOpen(await keyOf(path));
    if (a.why || !a.opened) return a.why ?? null;
    const x = await m.Reader.open(a.opened, TEXT), text = async (v) => (await x.value(v.env.time))?.getOne({ type: "text" })?.text ?? null, l = x.list(), first = { n: l.length, earlier: x.earlier, last: await text(l.at(-1)), files: x.read.files, of: a.opened.parts.length, snaps: a.opened.snaps.length };
    while (await x.back());
    await x.settle();
    const all = []; for (const v of x.list()) all.push(await text(v));
    return { first, all, whole: x.whole };
  };
  window.own = async (path) => { const db = await m.openHistoryDb(), k = await keyOf(path); return await new Promise((ok) => { const q = db.transaction("history").objectStore("history").count(IDBKeyRange.bound([k, ""], [k, []])); q.onsuccess = () => ok(q.result); }); };
  window.sent = async () => { await mf.flush(20000); return (await mf.versionsWaiting()); };
  return true;
})()`;
const start = async (r, i, name) => {
  const P = await r.tab(i);
  await P.ev(HELP);
  await P.ev(`boot(${J(name)})`);
  await P.until("settled()", 30000).catch(async (e) => { throw new Error(`${e.message}: ${J(await P.ev("mf.view"))}`); });
  return P;
};
/** Databases of this browser's gone (none named: all it keeps), with no page open that has them. */
const wipe = async (r, P, ...names) => {
  await P.send("Page.navigate", { url: "about:blank" });
  if (!names.length) return void (await P.send("Storage.clearDataForOrigin", { origin: r.origins[0].origin, storageTypes: "all" }));
  const q = await r.tab(0);
  await q.ev(`Promise.all(${J(names)}.map((n) => new Promise((ok) => { const x = indexedDB.deleteDatabase(n); x.onsuccess = x.onerror = () => ok(); }))).then(() => true)`);
  await q.send("Page.navigate", { url: "about:blank" });
};
const pull = (P) => P.ev(`mf.flush().then(() => mf.flush())`);
const has = (l, ...texts) => Array.isArray(l) && texts.every((t) => l.includes(t));

const r = await rig({ account: A, n: 4, code });
try {
  let a = await start(r, 0, "dev-a"), b = await start(r, 1, "dev-b");

  // ---- one edits, the other sees
  await a.ev(`edit("/notes/a.md", "one", "one two", "one two three")`);
  ok(same(await a.ev(`sent()`), []), "three versions sent, and read back");
  await pull(b);
  let l = await b.ev(`log("/notes/a.md")`);
  ok(same(l, ["one", "one two", "one two three"]), "edited in one browser: every version is there in the other", l);
  ok(same(await b.ev(`last`), { names: ["Chrome on Linux"], kinds: ["text"], whole: true, logs: 1 }), "…with the browser's name, and what kind of file it is", await b.ev(`last`));
  await b.ev(`edit("/notes/a.md", "one two three four")`);
  await b.ev(`sent()`); await pull(a);
  l = await a.ev(`log("/notes/a.md")`);
  ok(has(l, "one", "one two three", "one two three four") && (await a.ev(`last.logs`)) === 2, "…and the other way, each browser a log of its own", l);

  // ---- nothing of it among the files
  const listed = await b.ev(`ws.list("/", { recursive: true }).then((l) => l.map((e) => e.path).sort())`);
  ok(same(listed, ["/notes", "/notes/a.md"]), "the histories are in no list of files, here or there", listed);
  const parts = await b.ev(`(async () => {
    const vid = mf.view.vid, all = m.whole((await mf.h.keys.open(vid)).repo), hid = m.withoutHistories(all), f = m.volumeFetch(mf.client, vid), head = await mf.client.head(vid);
    await all.loadIndex(head.index, f);
    const s = await all.snapshot(head.snapshot, f), names = async (x) => (await x.list(s, "", f)).map((n) => n.name).sort(), hides = async (x) => (await x.diff(null, s, f)).filter((d) => /^[.]sagebrush/.test(d.path)).length;
    const file = (await all.diff(null, s, f)).find((d) => /^[.]sagebrush.history.*jsonl/.test(d.path)).path;
    return { all: await names(all), hid: await names(hid), in: (await hid.list(s, ".sagebrush/history", f)).length, diff: [(await hides(all)) > 0, await hides(hid)], read: [(await all.read(s, file, f)).length > 0, await hid.read(s, file, f).then(() => "read", () => "no")] };
  })()`);
  ok(same(parts, { all: [".sagebrush", "notes"], hid: ["notes"], in: 0, diff: [true, 0], read: [true, "no"] }), "…and what lists, compares or reads the drive's files is given none of them", parts);
  // (a file of a person's where the drive keeps them: it stays here, and stops nothing)
  await b.ev(`put("/.sagebrush/history/mine.txt", "a file").then(() => edit("/notes/b2.md", "beside it"))`);
  await b.ev(`sent()`); await pull(a);
  const beside = [await a.ev(`ws.list("/", { recursive: true }).then((l) => l.map((e) => e.path).filter((p) => /b2|mine/.test(p)))`), await b.ev(`mf.view.state`)];
  ok(same(beside, [["/notes/b2.md"], "saved"]), "a file made where the drive keeps them isn't sent, and the others are", beside);
  await a.ev(`ws.remove("/notes/b2.md").then(() => sent())`); await pull(b);

  // ---- both offline
  await offline(a); await offline(b);
  await a.ev(`edit("/notes/a.md", "from a 1", "from a 2")`);
  await b.ev(`edit("/notes/a.md", "from b 1", "from b 2")`);
  const waiting = await a.ev(`mf.versionsWaiting()`);
  ok(same(waiting, ["notes/a.md"]), "offline: its versions wait, and it is known", waiting);
  await offline(a, false); await offline(b, false);
  await a.until("settled()", 30000); await b.until("settled()", 30000);
  for (const P of [a, b, a, b]) await P.ev(`sent()`);
  // (the file is one's, and the other's a copy beside it: each with its versions)
  for (const [P, n] of [[a, "one"], [b, "the other"]]) {
    const logs = await P.ev(`ws.list("/notes").then((l) => Promise.all(l.map(async (e) => [e.path, await log(e.path)])))`), of = (t) => logs.find(([, x]) => has(x, t))?.[1];
    ok(logs.length === 2 && has(of("from a 2"), "from a 1") && has(of("from b 2"), "from b 1"), `both edited it offline: both sets are there, in ${n}`, logs);
  }

  // ---- a browser new to all of it
  const c = await start(r, 2, "dev-c");
  l = await c.ev(`log("/notes/a.md")`);
  ok(has(l, "one", "one two", "one two three four") && (await c.ev(`own("/notes/a.md")`)) === 0, "a new browser has them all, and none of its own", l);

  // ---- renamed, and its folder
  await a.ev(`ws.rename("/notes/a.md", "/notes/b.md").then(() => sent())`);
  await a.ev(`edit("/notes/b.md", "renamed")`); await a.ev(`sent()`);
  await a.ev(`ws.rename("/notes", "/texts").then(() => sent())`);
  await a.ev(`edit("/texts/b.md", "in another folder")`); await a.ev(`sent()`);
  for (const P of [c, b]) await pull(P);
  l = await c.ev(`log("/texts/b.md")`);
  ok(has(l, "one", "one two three four", "renamed", "in another folder"), "renamed, and then its folder: its history goes along, in the others too", l);
  await c.ev(`edit("/texts/b.md", "from c")`); await c.ev(`sent()`); await pull(a);
  l = await a.ev(`log("/texts/b.md")`);
  ok(has(l, "one", "renamed", "from c"), "…and one that got it renamed goes on in the same history", l);

  // ---- another file at the name it had
  await a.ev(`edit("/texts/a.md", "another file")`); await a.ev(`sent()`);
  await a.ev(`ws.rename("/texts/b.md", "/texts/old.md")`);
  await a.ev(`edit("/texts/b.md", "new at the old name")`); await a.ev(`sent()`); await pull(c);
  const [x, y] = [await c.ev(`log("/texts/b.md")`), await c.ev(`log("/texts/old.md")`)];
  ok(same(x, ["new at the old name"]) && has(y, "one", "from c"), "a new file at a name another had: a history of its own, and the other keeps its", [x, y]);

  // ---- deleted, and put back
  await a.ev(`ws.remove("/texts/old.md").then(() => sent())`); await pull(c);
  await a.ev(`ws.list("/.Trash", { recursive: true }).then(() => ws.list(m.TRASH)).then((l) => ws.restore(l.find((e) => /old/.test(e.path)).path)).then(() => sent())`);
  await a.ev(`edit("/texts/old.md", "back again")`); await a.ev(`sent()`); await pull(c);
  l = await c.ev(`log("/texts/old.md")`);
  ok(has(l, "one", "from c", "back again"), "deleted and put back: its history is there, and goes on", l);

  // ---- no room for them in the drive: the files go all the same
  // (each commit with some of them in it is refused, by its snapshot: a push of files and one of the versions' own may be under
  //  way at once)
  await a.ev(`(async () => { const repos = [await mf.versions.drive.repo, m.whole(mf.sync.repo)].filter((x, i, l) => x && l.indexOf(x) === i), had = repos.map((x) => x.edit), full = new Set(), was = window.fetch;
    repos.forEach((x, i) => { x.edit = async (base, changes, ...o) => { const l = await had[i].call(x, base, changes, ...o); if (changes.some((c) => c.path.startsWith(".sagebrush/history/"))) full.add(l.snapshot); return l; }; });
    window.refused = 0;
    window.fetch = async (u, o) => { if (/commit$/.test(String(u?.url ?? u)) && full.has(JSON.parse(o.body).snapshot)) { window.refused++; return new Response(JSON.stringify({ error: "over your storage limit" }), { status: 413, headers: { "content-type": "application/json" } }); } return was(u, o); };
    window.room = () => { repos.forEach((x, i) => { x.edit = had[i]; }); window.fetch = was; return true; }; return repos.length; })()`);
  await a.ev(`edit("/texts/full.md", "no room")`);
  for (let i = 0; i < 4; i++) await a.ev(`mf.flush(3000)`);
  await pull(c);
  l = [await c.ev(`ws.stat("/texts/full.md").then((e) => !!e)`), await a.ev(`window.refused ?? 0`), await a.ev(`mf.versionsWaiting()`)];
  ok(l[0] && l[1] > 0 && l[2]?.includes("texts/full.md"), "the drive has no room for the versions: the file goes up without them, and it's known that they wait", l);
  await a.ev(`room()`); await a.ev(`sent()`); await a.ev(`sent()`); await pull(c);
  l = await c.ev(`log("/texts/full.md")`);
  ok(same(l, ["no room"]), "…and they go once there is", l);

  // ---- deleted, and another file made at its name
  await a.ev(`edit("/texts/again.md", "the first file's")`); await a.ev(`sent()`);
  await a.ev(`ws.remove("/texts/again.md").then(() => sent())`);
  await a.ev(`edit("/texts/again.md", "the second file's")`); await a.ev(`sent()`); await pull(c);
  l = await c.ev(`log("/texts/again.md")`);
  ok(same(l, ["the second file's"]), "a file made at the name of a deleted one has a history of its own", l);

  // ---- a file's own history, whoever has it first, and whatever this browser remembers of it
  await a.ev(`put("/own/up.md", "uploaded")`); await a.ev(`sent()`); await pull(b);
  await b.ev(`edit("/own/up.md", "b one", "b two")`); await b.ev(`sent()`); await pull(a);
  l = [await a.ev(`log("/own/up.md")`)];
  await a.ev(`edit("/own/up.md", "a three")`); await a.ev(`sent()`); await pull(b); await pull(c);
  l.push(await b.ev(`log("/own/up.md")`), await c.ev(`log("/own/up.md")`));
  ok(has(l[0], "b one", "b two") && has(l[1], "b one", "b two", "a three") && has(l[2], "b one", "b two", "a three"), "a file uploaded here and first edited in another browser: one history, there and here", l);
  await a.ev(`put("/own/crash.md", "")`); await a.ev(`sent()`); await pull(b);
  await a.ev(`(m.DRIVE.readMs = 600000, edit("/own/crash.md", "before the crash"))`); await a.ev(`mf.flush(4000)`);
  await crash(a).catch(() => {});
  await pull(b); await b.ev(`edit("/own/crash.md", "b's")`); await b.ev(`sent()`);
  a = await start(r, 0, "dev-a"); await a.ev(`sent()`); await pull(a); await pull(c); await a.ev(`sent()`); await pull(c);
  l = await c.ev(`log("/own/crash.md")`);
  ok(has(l, "before the crash", "b's"), "the page gone once its first version was sent, before it was read back: still one history", l);
  // (another file at the name of one deleted: while the others look, and between two looks of theirs)
  for (const looks of [true, false]) {
    const f = `/own/gone${looks}.md`, g = `/own/moved${looks}.md`;
    await a.ev(`edit("${f}", "the first file's")`); await a.ev(`sent()`); await pull(b);
    if (looks) { await b.ev(`edit("${f}", "the first file's", "b's of the first")`); await b.ev(`sent()`); await pull(a); }
    await a.ev(`ws.remove("${f}").then(() => sent())`); if (looks) await pull(b);
    await a.ev(`put("${f}", "another file")`); await a.ev(`sent()`); await pull(b); await pull(c);
    l = [await b.ev(`get("${f}")`), await b.ev(`log("${f}")`), await c.ev(`log("${f}")`)];
    ok(l[0] === "another file" && !has(l[1], "the first file's") && !has(l[2], "the first file's"), `another file uploaded at a deleted one's name${looks ? "" : ", both between two looks"}: its history isn't the deleted one's`, l);
    await b.ev(`ws.rename("${f}", "${g}").then(() => sent())`); await b.ev(`edit("${g}", "b's of the second")`); await b.ev(`sent()`); await pull(c);
    l = await c.ev(`log("${g}")`);
    ok(same(l, ["b's of the second"]), "…nor once it is renamed and edited there", l);
  }

  // (…where this browser has versions of the first, whose document the second's text is put into; and with no time to read the
  //  index as the files go)
  for (const ms of [8000, 0]) {
    const f = `/own/over${ms}.md`;
    await a.ev(`edit("${f}", "the first file's")`); await a.ev(`sent()`); await pull(b);
    await b.ev(`edit("${f}", "b's of the first")`); await b.ev(`sent()`); await pull(a);
    await a.ev(`(m.DRIVE.alongMs = ${ms}, ws.remove("${f}").then(() => mf.flush(3000)))`); await a.ev(`put("${f}", "another file").then(() => mf.flush(3000))`);
    await a.ev(`(m.DRIVE.alongMs = 8000, sent())`); await pull(b);
    l = [await b.ev(`get("${f}")`), await b.ev(`log("${f}")`)];
    // (A takes in what is written to the second, and sends the first, in one sync: neither is taken for the other)
    await offline(a);
    await b.ev(`edit("${f}", "b's of the second", "and more")`); const left = await b.ev(`sent()`); await pull(c);
    l.push(await c.ev(`log("${f}")`), await c.ev(`last.whole`), left);
    ok(same(l, ["another file", null, ["b's of the second", "and more"], true, []]), `a file changed to another between two looks${ms ? "" : ", said without the index"}: what is written to it next is in a history of its own`, l);
    // (the first is in A's Trash, and has its own history again when it's put back)
    await a.ev(`ws.list(m.TRASH).then((l) => ws.restore(l.find((e) => /over${ms}/.test(e.path)).path)).then(() => true)`);
    await offline(a, false); await a.until("settled()", 30000); await a.ev(`sent()`); await pull(c);
    l = await c.ev(`ws.list("/own").then((l) => Promise.all(l.filter((e) => /over${ms}/.test(e.path)).map(async (e) => [await get(e.path), await log(e.path)])))`);
    ok(l.length === 2 && has(l.find(([t]) => t === "b's of the first")?.[1], "the first file's", "b's of the first") && has(l.find(([t]) => t === "and more")?.[1], "and more"), "…and the first, put back from Trash, has the first's", l);
  }
  await a.ev(`edit("/own/back.md", "a's")`); await a.ev(`sent()`); await pull(b);
  await b.ev(`ws.remove("/own/back.md").then(() => sent())`); await pull(c);
  await b.ev(`ws.list(m.TRASH).then((l) => ws.restore(l.find((e) => /back/.test(e.path)).path)).then(() => sent())`); await b.ev(`edit("/own/back.md", "b's")`); await b.ev(`sent()`); await pull(c);
  l = await c.ev(`log("/own/back.md")`);
  ok(same(l, ["a's", "b's"]), "deleted and put back in a browser that never changed it: its history again", l);

  // ---- two files that swap names while a browser is offline, and three in a circle, one of them with no version yet
  await a.ev(`edit("/swap/x.md", "x1", "x2").then(() => edit("/swap/y.md", "y1", "y2")).then(() => put("/swap/z.md", "z, never edited"))`); await a.ev(`sent()`); await pull(b);
  const moved = (P, ...l) => P.ev(`(async () => { for (const [p, q] of ${J(l)}) await ws.rename("/swap/" + p, "/swap/" + q); return true; })()`), files = async (P, ...l) => Promise.all(l.map(async (p) => [await P.ev(`get("/swap/${p}")`), await P.ev(`log("/swap/${p}")`)]));
  await offline(a); await moved(a, ["x.md", "t"], ["y.md", "x.md"], ["t", "y.md"]);
  await offline(a, false); await a.until("settled()", 30000); await a.ev(`sent()`); await pull(b); await pull(c);
  l = [];
  for (const P of [a, b, c]) l.push(await files(P, "x.md", "y.md"));
  ok(l.every((x) => same(x, [["y2", ["y1", "y2"]], ["x2", ["x1", "x2"]]])), "two files swapped names, offline: each history goes with its file, in every browser", l);
  await b.ev(`edit("/swap/x.md", "y3").then(() => sent())`); await pull(a); await a.ev(`edit("/swap/y.md", "x3").then(() => sent())`); await pull(b); await pull(c);
  l = [await files(b, "x.md", "y.md"), await files(c, "x.md", "y.md")];
  ok(l.every((x) => same(x, [["y3", ["y1", "y2", "y3"]], ["x3", ["x1", "x2", "x3"]]])), "…and what each browser writes next is in that file's alone", l);
  await offline(b); await moved(b, ["x.md", "t"], ["z.md", "x.md"], ["y.md", "z.md"], ["t", "y.md"]);
  await offline(b, false); await b.until("settled()", 30000); await b.ev(`sent()`); await pull(a);
  await a.ev(`edit("/swap/x.md", "z2").then(() => edit("/swap/y.md", "y4")).then(() => edit("/swap/z.md", "x4")).then(() => sent())`); await pull(b); await pull(c);
  l = [await files(b, "x.md", "y.md", "z.md"), await files(c, "x.md", "y.md", "z.md")];
  ok(l.every((x) => same(x, [["z2", ["z2"]], ["y4", ["y1", "y2", "y3", "y4"]], ["x4", ["x1", "x2", "x3", "x4"]]])), "three in a circle, one with no history yet: the same, and that one begins its own", l);

  // ---- two files with the same contents swap names while another browser is offline, with versions waiting there: no file's bytes
  // change where it is, and what was typed in one is still that one's
  for (const [dir, dies] of [["same", false], ["same2", true]]) {
    const at = (n) => `/${dir}/${n}.md`, both = async (P) => [await P.ev(`get("${at("x")}")`), await P.ev(`log("${at("x")}")`), await P.ev(`get("${at("y")}")`), await P.ev(`log("${at("y")}")`)];
    await a.ev(`edit("${at("x")}", "x old", "same").then(() => edit("${at("y")}", "y old", "same"))`); await a.ev(`sent()`); await pull(b);
    await offline(b); await b.ev(`edit("${at("x")}", "x offline", "same")`);
    await offline(a); await a.ev(`(async () => { for (const [p, q] of [["x", "t"], ["y", "x"], ["t", "y"]]) await ws.rename("/${dir}/" + p + ".md", "/${dir}/" + q + ".md"); return true; })()`);
    await offline(a, false); await a.until("settled()", 30000); await a.ev(`sent()`);
    if (dies) {
      // (it hears of the swap, can write nothing, and its page goes)
      let shut = true;
      r.origins[0].rewrite((url) => (shut && /\/commit/.test(url) ? 503 : null));
      await offline(b, false); await b.until("settled()", 30000).catch(() => {});
      await b.ev(`mf.flush(3000)`);
      const w = await b.ev(`mf.versionsWaiting()`);
      ok(w.length === 1 && w[0].startsWith(dir + "/"), "…as long as they can't go, they are known to be only here", w);
      await crash(b).catch(() => {}); shut = false; r.origins[0].rewrite(() => null);
      b = await start(r, 1, "dev-b");
    } else { await offline(b, false); await b.until("settled()", 30000); }
    for (const P of [b, a, b, a]) await P.ev(`sent()`);
    const want = ["same", ["y old", "same"], "same", ["x old", "same", "x offline", "same"]], w = await b.ev(`mf.versionsWaiting()`);
    await pull(c);
    l = []; for (const P of [a, b, c]) l.push(await both(P));
    ok(l.every((x) => same(x, want)) && same(w, []), `two files with the same contents swapped names${dies ? ", and the page went before they were sent" : ""}: what waited in another browser goes to the file it was typed in, and none is left`, [l, w]);
    await b.ev(`edit("${at("x")}", "y new").then(() => edit("${at("y")}", "x new")).then(() => sent())`); await pull(c);
    l = await both(c);
    ok(same(l, ["y new", [...want[1], "y new"], "x new", [...want[3], "x new"]]), "…and what is typed next in each is in its own", l);
  }

  // ---- the page gone in the middle of a push
  for (const [what, at] of [["as it uploads", /\/objects\//], ["as it commits", /\/commit/]]) {
    let gone = false;
    r.origins[0].rewrite((url) => (at.test(url) && !gone ? 503 : null));
    await a.ev(`edit("/texts/cut.md", "cut 1 ${what}", "cut 2 ${what}")`);
    await a.ev(`void mf.flush(), new Promise((r) => setTimeout(r, 400))`);
    gone = true;
    await crash(a).catch(() => {});
    r.origins[0].rewrite(() => null);
    a = await start(r, 0, "dev-a");
    ok(same(await a.ev(`sent()`), []), `the page gone ${what}: sent by the next one`);
    await pull(c);
    l = await c.ev(`log("/texts/cut.md")`);
    ok(has(l, `cut 1 ${what}`, `cut 2 ${what}`) && l.filter((t) => t === `cut 1 ${what}`).length === 1, "…each version once", l);
  }

  // ---- a notebook and a board, and versions no page put in the history yet
  await a.ev(`(async () => {
    const { hist } = m, nb = await ws.create("/n.ipynb", { mode: "python", content: { mode: "python", cells: [{ id: "c1", code: "1+1" }] } });
    const h = new hist.NotebookHistory(new m.IdbPatchStore(await m.openHistoryDb(), nb.ref)); await h.init();
    h.record({ mode: "python", cells: [{ id: "c1", code: "1+1" }] }, { noVersions: true }); h.record({ mode: "python", cells: [{ id: "c1", code: "1+2" }] }, h.docOfHead()); await h.store.appending; h.close();
    const was = { mode: "python", cells: [{ id: "c1", code: "1+2" }] }, now = { mode: "python", cells: [{ id: "c1", code: "1+3" }] };
    await new Promise((ok, no) => { const tx = ws.main.transaction("pendingHistory", "readwrite"); tx.objectStore("pendingHistory").put({ nb: nb.ref, rev: 7, autosaveId: "x.1." + Date.now(), base: was, doc: { id: nb.ref, ...now } }); tx.oncomplete = ok; tx.onabort = no; });
    return true;
  })()`);
  ok(same(await a.ev(`sent()`), []), "a notebook's versions, sent"); await pull(c);
  l = await c.ev(`log("/n.ipynb", "notebook")`);
  ok(same(l, ['["1+1"]', '["1+2"]', '["1+3"]']), "a notebook's versions are there, the one its last save left beside it too", l);

  // ---- a long one: the steps go, not the documents, and all of it stays small
  await a.ev(`(async () => {
    const lines = Array.from({ length: 2000 }, (_, i) => "line " + i + " " + Math.random().toString(36).slice(2)), texts = [];
    for (let i = 0; i < 60; i++) { for (let k = 0; k < 150; k++) lines[(i * 150 + k) % 2000] += " " + i; texts.push(lines.join("\\n")); }
    window.texts = texts; await edit("/texts/long.md", texts[0]); await version("/texts/long.md", ...texts.slice(1)); return true; })()`);
  await a.ev(`sent()`); await pull(c);
  l = await c.ev(`log("/texts/long.md").then((l) => l.map((t) => t.length))`);
  const long = await a.ev(`keyOf("/texts/long.md").then(async (k) => { const f = await mf.versions.drive.read(await mf.versions.fileOf(k)), r = await m.readLogs(f); return { texts: texts.map((t) => t.length), whole: [...r.lines.keys()].filter((x) => x.startsWith("v ")).length, bytes: [...f.values()].reduce((n, b) => n + b.length, 0), all: texts.reduce((n, t) => n + t.length, 0) }; })`);
  ok(same(l, long.texts) && long.bytes < long.all / 10 && long.whole === 0, "60 versions of a long text: all there, by their steps alone, and a tenth of what they come to at most", [l.length, long.bytes, long.all, long.whole]);

  // ---- one of many versions: with snapshots in the drive, made by the browsers that write it (tt-snap.ts), a page reads its
  //      end first. One that doesn't know of them reads the logs, whole
  await b.ev(`edit("/texts/many.md", "b's first")`); await b.ev(`sent()`); await pull(a);
  const few = `(Object.assign(m.SNAP, { every: 40 }), Object.assign(m.SENDER, { look: 10 }), Object.assign(m.TT, { tail: 400, fan: 4 }), Object.assign(m.DRIVE, { look: 1500 }), true)`, many = ["b's first"];
  const snaps = (P) => P.ev(`keyOf("/texts/many.md").then(async (k) => (await mf.versions.drive.open(await mf.versions.fileOf(k))).snaps.length)`);
  await a.ev(few);
  for (let i = 0; i < 4; i++) {
    const l = Array.from({ length: 45 }, (_, k) => `version ${i}.${k} ${((i * 45 + k + 1) * 2654435761 >>> 0).toString(36)}`);
    many.push(...l);
    await a.ev(`version("/texts/many.md", ...${J(l)})`); await a.ev(`sent()`);
    await a.until(`keyOf("/texts/many.md").then(async (k) => (await mf.versions.drive.open(await mf.versions.fileOf(k))).snaps.length > ${i})`, 15000).catch(() => {});
  }
  const made = await snaps(a);
  await pull(c);
  l = [await c.ev(`steps("/texts/many.md")`), await c.ev(`log("/texts/many.md")`), await c.ev("last.whole")];
  ok(made >= 2 && l[0].first?.last === many.at(-1) && l[0].first.n < 100 && l[0].first.n + l[0].first.earlier === many.length && l[0].first.files <= 3 && l[0].first.of > 4, "a history of many versions: snapshots of it are in the drive, and its last versions are shown with a few of its files read", [made, l[0].first]);
  ok(l[0].whole && same(l[0].all, many) && l[2] && same(l[1], many), "…all of it a step at a time, and the same to a page that knows of no snapshots: nothing damaged, none missing", [l[0].all?.length, l[1]?.length, l[2]]);
  // (its files are others as the next one is made of them, for something was sent meanwhile)
  l = await a.ev(`(async () => { const d = mf.versions.drive, open = d.open.bind(d); let n = 0; d.open = async (f) => { const o = await open(f); return o && n++ === 0 ? { ...o, get: async () => { throw Object.assign(new Error("its files are others now"), { name: "Changed" }); } } : o; }; return keyOf("/texts/many.md").then(async (k) => (await open(await mf.versions.fileOf(k))).snaps.length); })()`);
  many.push(...Array.from({ length: 45 }, (_, k) => `version 4.${k} ${((180 + k + 1) * 2654435761 >>> 0).toString(36)}`));
  await a.ev(`version("/texts/many.md", ...${J(many.slice(-45))})`); await a.ev(`sent()`);
  ok(await a.until(`keyOf("/texts/many.md").then(async (k) => (await mf.versions.drive.open(await mf.versions.fileOf(k))).snaps.length > ${l})`, 15000).then(() => true, () => false), "a snapshot that couldn't be made, for something was sent meanwhile, is made a while later", l);
  // (made while the file got another history: it's of the one it was read from, and no other file ever shows it)
  await a.ev(`edit("/texts/other.md", "quite another file")`); await a.ev(`sent()`);
  l = await a.ev(`(async () => { const d = mf.versions.drive, f = async (p) => mf.versions.fileOf(await keyOf(p)), o = await d.open(await f("/texts/many.md")), x = m.newestFirst(o.snaps)[0], name = x.name.replace(/[0-9a-f]{32}/, m.newId());
    const took = await d.snap(await f("/texts/other.md"), name, (await o.get([x.name])).get(x.name), o); await d.now(); return [took, (await d.open(await f("/texts/many.md"))).snaps.length - o.snaps.length, (await d.open(await f("/texts/other.md"))).snaps.length]; })()`);
  ok(same(l, [true, 1, 0]), "a snapshot goes to the history it was made of, whatever file it's sent for", l);
  // (one whose last version is from before all of these: the snapshots have its document, for nothing was made on it since)
  await b.ev(few); await b.ev(`version("/texts/many.md", "b's first, and more")`); await b.ev(`sent()`); await pull(c);
  l = await c.ev(`steps("/texts/many.md")`);
  ok(l.whole && l.first.last === "b's first, and more" && l.first.n < 100 && l.first.files < l.first.of && same([...l.all].sort(), [...many, "b's first, and more"].sort()), "a browser back after all of them: its version is shown as soon, and is in the same history", [l.first, l.all?.length]);
  // (a page that opens a file and has a version of it: of what is in the drive no more is read than the end of its own log)
  await a.send("Page.reload"); a = await start(r, 0, "dev-a");
  await a.ev(few);
  await a.ev(`version("/texts/many.md", "typed after the reload")`);
  l = [await a.ev(`sent()`), await a.ev(`(() => { const l = [...mf.versions.drive.bytes.keys()].filter((k) => /history.doc/.test(k)); return l.length; })()`), await a.ev(`keyOf("/texts/many.md").then(async (k) => (await mf.versions.drive.open(await mf.versions.fileOf(k))).parts.length)`)];
  ok(same(l[0], []) && l[1] > 0 && l[1] <= 6 && l[2] > 2 * l[1], "a version of it made after a reload: only the end of its log is read to send it", l);

  // ---- the drive's index files: few, whatever goes along; with no place to spare the versions wait for a push of files
  await a.ev(`(m.DRIVE.room = 1000, version("/texts/long.md", "waits for a place"))`);
  const waits = await a.ev(`sent()`); await pull(c);
  l = await c.ev(`log("/texts/long.md").then((l) => l.includes("waits for a place"))`);
  await a.ev(`put("/texts/other.md", "a file")`); await a.ev(`sent()`); await pull(c);
  l = [waits, l, await c.ev(`log("/texts/long.md").then((l) => l.includes("waits for a place"))`)];
  ok(same(l, [["texts/long.md"], false, true]), "no place to spare in the index: a version waits, and goes along with the next file", l);
  await a.ev(`(m.DRIVE.room = 50, true)`);
  l = await a.ev(`mf.client.head(mf.view.vid).then((h) => [h.generation, h.index.length])`);
  // (eight of about one size are made one with a push of files (cloud-volume.ts small), so how many there are depends on their
  //  sizes and on how many pushes went by themselves since, which make none one: no fixed number, but never one for each push)
  ok(l[0] > 30 && l[1] < l[0] / 2, "after many pushes the drive has few index files", l);
  // (all has gone, and one more push makes one of any two of about one size)
  await a.ev(`(m.INDEX.many = 2, put("/texts/other.md", "a file, again"))`); await a.ev(`sent()`);
  l = [l, await a.ev(`mf.client.head(mf.view.vid).then((h) => h.index.length)`)];
  await a.ev(`(m.INDEX.many = 8, true)`);
  ok(l[1] <= 5, "…and once all has gone and they are made one again, a handful at most", l);

  // ---- this browser's storage wiped
  await a.ev(`edit("/texts/wiped.md", "before the wipe")`); await a.ev(`sent()`);
  await wipe(r, a);
  a = await start(r, 0, "dev-a2");
  l = await a.ev(`log("/texts/wiped.md")`);
  ok(same(l, ["before the wipe"]), "a browser whose storage was wiped has them again", l);
  await a.ev(`edit("/texts/wiped.md", "after the wipe")`); await a.ev(`sent()`); await pull(c);
  l = await c.ev(`log("/texts/wiped.md")`);
  ok(has(l, "before the wipe", "after the wipe"), "…and goes on in the same history", l);

  // ---- a history of before: it was here when no browser sent any
  await a.ev(`(mf.stop(), true)`);
  await a.ev(`edit("/texts/old-one.md", "years ago", "last week")`);
  await wipe(r, a, "sagebrush-timetravel");
  a = await start(r, 0, "dev-a2");
  ok(same(await a.ev(`sent()`), []), "versions kept before there was any of this: sent"); await pull(c);
  l = await c.ev(`log("/texts/old-one.md")`);
  ok(same(l, ["years ago", "last week"]), "…and there in the others", l);

  // …and of many files: in a commit or two, for a drive takes only so many
  await a.ev(`(async () => { for (let i = 0; i < 70; i++) await put("/many/" + i + ".md", "x"); return true; })()`); await a.ev(`sent()`);
  const gen = async () => Number(await a.ev(`mf.client.head(mf.view.vid).then((h) => h.generation)`));
  await a.ev(`(mf.stop(), true)`);
  await a.ev(`(async () => { for (let i = 0; i < 70; i++) await version("/many/" + i + ".md", "old " + i); return true; })()`);
  await wipe(r, a, "sagebrush-timetravel");
  a = await start(r, 0, "dev-a2");
  const from = await gen();
  await a.until(`mf.versionsWaiting().then((l) => !!l && l.length === 0)`, 30000).catch(() => {});
  await pull(c);
  const [grew, logs70] = [(await gen()) - from, await c.ev(`Promise.all(Array.from({ length: 70 }, (_, i) => log("/many/" + i + ".md"))).then((l) => l.filter((x, i) => JSON.stringify(x) === JSON.stringify(["old " + i])).length)`)];
  ok(logs70 === 70 && grew <= 2, "the histories of 70 files go up by themselves, in two commits at most", [logs70, grew]);

  // ---- sign-out
  await a.ev(`edit("/texts/out.md", "sent before")`); await a.ev(`sent()`);
  let out = await a.ev(`mf.clear({ read: true }).then(async (r) => ({ ...r, here: await ws.list("/", { recursive: true }).then((l) => l.filter((e) => e.kind !== "folder").length), left: await new Promise((ok) => m.openHistoryDb().then((db) => { const q = db.transaction("history").objectStore("history").getAllKeys(); q.onsuccess = () => ok(q.result.filter((k) => typeof k[1] === "string" && k[1]).length); })) }))`);
  ok(out.done && out.here === 0 && out.left === 0, "signed out with all of it there: no file, and no version, stays here", out);
  await a.until("settled()", 60000);
  await a.ev(`edit("/texts/out.md", "sent before", "typed last")`);
  // (its versions can't go: every file named for them is refused, the files themselves aren't)
  await a.ev(`(window.refuse = mf.versions.drive.o.open, mf.versions.drive.o.open = async () => { throw new Error("test"); }, mf.versions.drive.along = () => async () => [], mf.versions.drive.repo = null, true)`);
  await a.ev(`version("/texts/out.md", "never sent")`);
  out = await a.ev(`mf.clear({ read: true }).then(async (r) => ({ ...r, here: await ws.list("/", { recursive: true }).then((l) => l.filter((e) => e.kind !== "folder").map((e) => e.path)) }))`);
  ok(out.done && same(out.here, ["/texts/out.md"]), "signed out with a version that can't be sent: its file stays, with it, and no other", out);
  await a.send("Page.navigate", { url: "about:blank" });
  a = await start(r, 0, "dev-a2");
  await a.ev(`sent()`); await pull(c);
  l = await c.ev(`log("/texts/out.md")`);
  ok(has(l, "sent before", "typed last", "never sent"), "…and it goes up the next time", l);

  // ---- somebody else
  await a.ev(`edit("/texts/mine.md", "mine alone")`); await a.ev(`sent()`);
  await a.ev(`(window.shut = [], m.onNews((n) => n && shut.push(n)), m.signedIn.setSignedInHere("7e7e7e7e-0002-4a9f-8a9f-a9f1a9f1c002"))`);
  l = await a.ev(`log("/texts/mine.md")`);
  ok(l === "gone" || l === "none" || l === "nobody", "another account signed in here: nothing is given", l);
  ok(await a.until(`shut.includes("drive:" + mf.view.vid)`, 5000).then(() => true, () => false), "…and what pages showed of it goes", await a.ev("shut"));
  await a.ev(`version("/texts/mine.md", "somebody else's words")`);
  await a.ev(`new Promise((r) => setTimeout(r, 50)).then(() => m.signedIn.setSignedInHere(${J(A)}))`);
  // (a page that was open while another account was in writes nothing to these files any more: it is loaded again)
  const shut = await a.ev(`put("/texts/mine.md", "from the page that stayed open").then(() => "written", (e) => String(e.message))`);
  ok(/another account was signed in here/.test(shut), "the page that was open meanwhile writes nothing to this one's files, and says to reload it", shut);
  await a.send("Page.navigate", { url: "about:blank" });
  a = await start(r, 0, "dev-a2");
  await a.ev(`edit("/texts/mine.md", "mine again")`); await a.ev(`mf.flush(20000).then(() => mf.flush(20000))`); await pull(c);
  l = await c.ev(`log("/texts/mine.md")`);
  ok(has(l, "mine alone", "mine again") && !J(l).includes("somebody else"), "a version kept while another account was signed in here never goes to this one's drive, and what was made on it is there", l);
  l = await a.ev(`mf.versionsWaiting()`);
  ok(l.includes("texts/mine.md"), "…it is only here, so its file isn't let go of at a sign-out", l);
  // (…nor does it go along where the file is moved or copied to: web/workspace/tt-carry.ts)
  l = await a.ev(`(async () => { const key = await keyOf("/texts/mine.md"), db = await m.openHistoryDb(), all = await new Promise((ok) => { const q = db.transaction("history").objectStore("history").count(IDBKeyRange.bound([key, ""], [key, []])); q.onsuccess = () => ok(q.result); }); return [all, (await mf.versionsSide().own("/texts/mine.md")).filter((x) => x.id.startsWith("e ")).length]; })()`);
  ok(l[1] >= 2 && l[0] === l[1] + 1, "…nor does it go along with its file to another place", l);
  // ---- files that come from another volume, and go to one (a host, say): tt-carry.ts, as files-tree.ts calls it
  const X = `{ place: { id: "x", which: async (l) => l, read: async () => (await m.addTo(new Map(), m.newId(), window.their)).write } }`;
  await a.ev(`(async () => { m.DRIVE.aloneMs = 45000; window.their = await mf.versionsSide().own("/texts/mine.md"); await put("/notes/came.md", "mine again"); return true; })()`);
  l = await a.ev(`(async () => { const t = performance.now(), left = await m.carry(${X}, mf.versionsSide(), [{ from: "/there/a.md", to: "/notes/came.md" }]); return [left, performance.now() - t]; })()`);
  await pull(b);
  const came = await b.ev(`log("/notes/came.md")`);
  ok(same(l[0], []) && l[1] < 20000 && has(came, "mine alone", "mine again"), "a file that comes from another volume: its versions are in the drive, and soon; another browser has them", [l, came]);
  const a2 = await r.tab(0); await a2.ev(HELP); await a2.ev(`boot("dev-a2")`); await a2.until(`!!mf.versionsSide()`, 20000);
  l = await a2.ev(`(async () => { m.DRIVE.aloneMs = 45000; window.their = await mf.versionsSide().own("/texts/mine.md"); await put("/notes/came2.md", "mine again"); const t = performance.now(), left = await m.carry(${X}, mf.versionsSide(), [{ from: "/there/a.md", to: "/notes/came2.md" }]); return [left, performance.now() - t, window.their.length]; })()`);
  await a.ev(`mf.flush(20000)`); await pull(b);
  const came2 = await b.ev(`log("/notes/came2.md")`);
  ok(same(l[0], []) && l[1] < 20000 && has(came2, "mine alone", "mine again"), "…also from a tab that isn't the one that syncs", [l, came2]);
  l = await a.ev(`(async () => { let got = []; const to = { place: { id: "x", add: async (f, lines) => { got = lines; return new Set(lines.map((x) => x.id)); } } }; return [await m.carry(mf.versionsSide(), to, [{ from: "/notes/came.md", to: "/there/b.md" }]), got.length]; })()`);
  ok(same(l[0], []) && l[1] >= 2, "a file that goes to another volume: all the account has of it is given there", l);
  l = await a.ev(`m.carry(mf.versionsSide(), null, [{ from: "/notes/came.md", to: "/x.md" }])`);
  ok(same(l, ["/notes/came.md"]), "…and to one that keeps none: it's said that they didn't go", l);
  // (and Cloud has none of it to read, nor any name)
  const vid = await a.ev(`mf.view.vid`), objects = await r.bucket.list({ prefix: `v/${vid}/` });
  let plain = 0;
  for (const o of objects.objects) { const t = Buffer.from(await (await r.bucket.get(o.key)).arrayBuffer()).toString("latin1"); if (/mine alone|sagebrush.history|out\.md|jsonl/.test(t + o.key)) plain++; }
  ok(objects.objects.length > 10 && plain === 0, "Cloud has nothing of it that can be read, nor a name", [objects.objects.length, plain]);
} catch (e) { ok(false, "the suite ran to its end: " + (e?.stack ?? e)); } finally { await r.close(); }
done();
