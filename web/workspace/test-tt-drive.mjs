// ci: web-runner order=403 runner=bun
// TimeTravel's versions in the encrypted drive (tt-drive.ts, tt-hidden.ts), in memory: two devices of one account, each with
// its own files, notes and sync (cloud-volume.ts), the volume's commits checked as the server checks them, the core its
// stand-in. A row for each way a version could be lost, or shown where it shouldn't be. In real browsers against the real API:
// web/cloud/sync/test-timetravel-drive.mjs, once My files sends them.
//   bun web/workspace/test-tt-drive.mjs
import { createHash } from "node:crypto";
import { CloudError } from "./cloud-client";
import { MAX_INDEX_FILES } from "./cloud-core";
import { mockCore } from "./cloud-core-mock";
import { VolumeSync, volumeFetch } from "./cloud-volume";
import { DRIVE, TtDrive } from "./tt-drive";
import { whole, withoutHistories } from "./tt-hidden";
import { readLogs } from "./tt-logs";
import { newId } from "./tt-logs";
import { sizeOf, snapName } from "./tt-snap";
import { parted } from "./tt-store";

let n = 0;
const bad = [], enc = new TextEncoder(), dec = new TextDecoder();
const is = (got, want, what) => { n++; const [a, b] = [got, want].map((x) => JSON.stringify(x)); if (a !== b) bad.push(`${what}: ${String(a).slice(0, 300)}, not ${String(b).slice(0, 300)}`); };
const sha = async (b) => createHash("sha256").update(b).digest("hex"), PASS = "correct horse battery staple";
Object.assign(DRIVE, { aloneMs: 3600e3, readMs: 3600e3, gatherMs: 5 });

/** The volume at the server, in memory: `refuse(commit)` may refuse a commit. */
function cloud() {
  const objects = new Map(), at = { refuse: null };
  let head = { generation: 0, snapshot: null, index: [] }, pushes = 0, made;
  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), stale = () => new CloudError(409, "conflict", "HEAD moved", head);
  return Object.assign(at, {
    objects,
    async createVolume(o) { made = { config: bytes(o.config), keys: bytes(o.key) }; return { vid: "a".repeat(26) }; },
    async keys() { return ["0".repeat(64)]; },
    async head() { at.asked = (at.asked ?? 0) + 1; return head; },
    async push(_vid, base) { if (base !== head.generation) throw stale(); return { push_id: "p" + ++pushes, lease_ms: 60000 }; },
    async renew() { return { lease_ms: 60000 }; },
    async putObject(_vid, _push, name, b) { objects.set(name, b); },
    async commit(_vid, c) {
      const no = await at.refuse?.(c);
      if (no) throw no;
      if (c.base_generation !== head.generation) throw stale();
      head = { generation: head.generation + 1, snapshot: c.snapshot, index: c.index };
      return { generation: head.generation };
    },
    async read(_vid, kind, id) { if (made[kind]) return made[kind]; if (!objects.has(id)) throw new CloudError(404, "missing", id); return objects.get(id); },
  });
}
const memNotes = () => {
  const m = new Map(), k = (...x) => x.join("\0");
  return { get: async (...x) => m.get(k(...x)), put: async (w, p, s, v) => void m.set(k(w, p, s), v), drop: async (...x) => void m.delete(k(...x)),
    putAll: async (w, p, l) => { for (const [s, v] of l) m.set(k(w, p, s), v); },
    all: async (w, p) => new Map([...m].filter(([x]) => x.startsWith(k(w, p, ""))).map(([x, v]) => [x.slice(k(w, p, "").length), v])) };
};
/** A device: its files (path -> { doc, bytes }), its sync and its place for versions. */
async function device(client, vid, name) {
  const files = new Map(), trash = new Map(), renames = [], store = new Map(), told = new Map();
  let docs = 0, still = true;
  const open = async () => whole(await VolumeSync.open(client, mockCore, vid, PASS));
  const drive = new TtDrive({
    vid, client, device: name, notes: memNotes(), open,
    files: async () => new Map([...files].map(([path, f]) => [f.doc, { path }])),
    renamed: async (after) => ({ last: renames.length, l: after === null ? [] : renames.slice(after) }),
    agreed: () => sync.agreed(), still: () => still, sends: () => true, ended: async () => {},
  });
  const put = (path, bytes, pulled) => { const was = files.get(path); files.set(path, { doc: was?.doc ?? `${name}-${++docs}`, bytes }); if (pulled) return drive.pulled(path, files.get(path).doc, !was); };
  const sync = new VolumeSync({
    list: async () => new Map(await Promise.all([...files].map(async ([p, f]) => [p, await sha(f.bytes)]))),
    read: async (p) => files.get(p).bytes, sha: async (p) => (files.has(p) ? sha(files.get(p).bytes) : null),
    write: async (p, b) => { await put(p, b, true); return true; }, trash: async (p) => files.delete(p), remove: async (p) => files.delete(p),
    rename: async (from, to) => { files.set(to, files.get(from)); files.delete(from); return "done"; },
  }, { vid, client, device: name, store: { get: (k) => store.get(k) ?? null, set: (k, v) => store.set(k, v) } });
  const repo = await open();
  sync.setRepo(withoutHistories(repo, drive.along(repo)));
  const file = (path) => ({ path, kind: "text", doc: files.get(path)?.doc });
  return {
    /** up to when what each document here was before is seen to (tt-notes.ts Sent `told`) */
    told,
    files, trash, drive, sync, file, leave: () => { still = false; },
    edit(path, text) { void put(path, enc.encode(text)); },
    rename(path, to) { files.set(to, files.get(path)); files.delete(path); },
    renameFolder(path, to) { for (const [p, f] of [...files]) if (p.startsWith(path + "/")) { files.set(to + p.slice(path.length), f); files.delete(p); } renames.push({ seq: renames.length + 1, path, to }); },
    remove(path) { trash.set(path, files.get(path)); files.delete(path); },
    restore(path) { files.set(path, trash.get(path)); trash.delete(path); },
    /** versions kept here, as lines; answers those the drive was seen to have so far */
    add(path, ...ids) { return this.addAll(path, ids, false); },
    addAll(path, ids, all = true, to = file(path), cut = told.get(to.doc) ?? 0) { const got = { ids: [] }; drive.add(to, ids.map((id) => ({ id: `e ${id}`, at: { text: id } })), { all, cut }).then((s) => { got.ids = [...s].map((x) => x.slice(2)); }, (e) => { got.no = e.name; got.before = e.before; if (e.before) told.set(to.doc, e.before); got.cuts = e.cuts; }); return got; },
    /** …of the history `h`, whichever file has it */
    back(h, ids) { return this.addAll("", ids, false, { path: "", kind: "text", h }); },
    async go() { const s = await sync.sync(); if (s.state === "idle") await drive.synced(false); return s; },
    async confirm() { await drive.turn(async () => drive.confirm(await drive.head())); await 0; },
    async log(path) { const f = await drive.read(file(path)); if (!f) return null; const r = await readLogs(f), p = parted(r); return { l: [...p.versions.lines.values()].map((x) => x.at.text).sort(), who: [...p.who.values()].sort(), lost: r.damaged.length + r.unread.length }; },
  };
}
const client = cloud(), vid = await VolumeSync.create(client, mockCore, PASS), index = async () => (await client.head()).index.length, at = async () => (await client.head()).generation;
const a = await device(client, vid, "dev-a"), b = await device(client, vid, "dev-b");

// ---- along with the file, in its commit; there once it was read back
{
  a.edit("notes/a.md", "two"); const kept = a.add("notes/a.md", "one", "two");
  await a.go();
  is([await at(), kept.ids], [1, []], "a file and its versions: one commit; not yet said to be there");
  await a.confirm();
  is(kept.ids, ["one", "two"], "…and said once they were read back");
  await b.go();
  is([[...b.files.keys()], await b.log("notes/a.md")], [["notes/a.md"], { l: ["one", "two"], who: ["dev-a"], lost: 0 }], "the other device has the file, no file of the versions' folder, and the versions");
}
// ---- both at once: each on its own log
{
  b.add("notes/a.md", "b's"); b.edit("notes/a.md", "b's"); await b.go();
  a.add("notes/a.md", "later"); await a.drive.now();
  is([await a.log("notes/a.md"), await index() <= 8], [{ l: ["b's", "later", "one", "two"], who: ["dev-a", "dev-b"], lost: 0 }, true], "a version kept after its file was sent goes by itself; both devices' are there");
}
// ---- the drive moved on as it was sent: made anew on what is there now
{
  let once = true;
  client.refuse = async () => { if (!once) return null; once = false; b.edit("b.txt", "from b"); await b.go(); return null; };
  const kept = a.add("notes/a.md", "raced"); await a.drive.now(); client.refuse = null;
  is([once, kept.ids, (await a.log("notes/a.md")).l.includes("raced"), b.sync.agreed?.()?.generation ?? await at()], [false, ["raced"], true, await at() - 1], "another's commit in between: both are there");
  const list = await whole(await VolumeSync.open(client, mockCore, vid, PASS)), h = await client.head(), f = volumeFetch(client, vid); await list.loadIndex(h.index, f);
  is((await list.list(await list.snapshot(h.snapshot, f), "", f)).map((x) => x.name).sort(), [".sagebrush", "b.txt", "notes"], "…the file too");
}
// ---- no room for them: the files go without, and they wait
{
  await a.go();
  let refused = 0; client.refuse = async () => (refused++ ? null : new CloudError(413, "too_large", "over the limit"));
  a.edit("full.md", "x"); const kept = a.add("full.md", "waits");
  await a.go().catch(() => {}); await a.go(); await a.confirm(); await b.go();
  is([b.files.has("full.md"), kept.ids, await b.log("full.md")], [true, [], null], "a push refused with versions in it: the file goes alone");
  client.refuse = null; a.edit("full.md", "xy"); await a.go(); await a.confirm();
  is([kept.ids, (await b.log("full.md"))?.l], [["waits"], ["waits"]], "…and they go with the next one");
}
// ---- few places left in the drive's index: a push of the versions' own waits for one of files
{
  const room = DRIVE.room; DRIVE.room = MAX_INDEX_FILES;
  const kept = a.add("full.md", "no place"), g = await at();
  is([await a.drive.now().catch((e) => e.why), await at() - g, kept.ids], ["later", 0, []], "no place to spare in the index: nothing is sent for versions alone");
  a.edit("full.md", "xyz"); await a.go(); await a.confirm(); DRIVE.room = room;
  is([kept.ids, await at() - g], [["no place"], 1], "…they go along with a file");
}
// ---- renamed; and another file at the name it had
{
  await a.confirm(); a.rename("full.md", "moved/full.md"); await a.go(); await a.confirm();
  a.edit("full.md", "another"); a.add("full.md", "another's"); await a.go(); await a.confirm(); await b.go();
  is([(await b.log("moved/full.md")).l, (await b.log("full.md")).l], [["no place", "waits"], ["another's"]], "a renamed file keeps its versions; a new one at its old name has its own");
}
// ---- whose history it is: that of the drive's file, whoever has it first, and whatever each device noted
{
  a.edit("own.md", "uploaded"); await a.go(); await b.go();
  b.edit("own.md", "b1"); b.add("own.md", "b1"); await b.go(); await b.confirm(); await a.go();
  a.edit("own.md", "a2"); a.add("own.md", "a2"); await a.go(); await b.go();
  is([(await a.log("own.md")).l, (await b.log("own.md")).l], [["a2", "b1"], ["a2", "b1"]], "a file uploaded by one and first changed by the other: one history");
  for (const ms of [8000, 0]) {
    const x = `x${ms}.md`, y = `y${ms}.md`, was = DRIVE.alongMs;
    a.edit(x, "first"); a.add(x, "first"); await a.go(); await a.confirm(); await b.go();
    DRIVE.alongMs = ms; a.remove(x); await a.go(); a.edit(x, "second"); await a.go(); DRIVE.alongMs = was; await b.go();
    is([dec.decode(b.files.get(x).bytes), await b.log(x)], ["second", null], `another file at a deleted one's name${ms ? "" : ", with no time to read the index"}: none of its versions`);
    b.rename(x, y); const kept = b.add(y, "b's"); await b.go(); if (kept.no) { b.add(y, "b's"); await b.drive.now(); } await b.confirm(); await a.go();
    is((await a.log(y)).l, ["b's"], "…nor once it is renamed, and changed there");
    a.restore(x); await a.go(); await a.drive.now(); await a.confirm(); await b.go();
    is([(await a.log(x))?.l, (await b.log(x))?.l, (await b.log(y)).l], [["first"], ["first"], ["b's"]], "…and the first has its own again when it's put back from Trash");
  }
}
// ---- another file put in one's place between two looks, where versions of the first are kept too
{
  a.edit("z.md", "first"); a.add("z.md", "first"); await a.go(); await a.confirm(); await b.go();
  b.edit("z.md", "b's"); b.add("z.md", "b's"); await b.go(); await b.confirm(); await a.go();
  a.remove("z.md"); a.edit("z.md", "second"); await a.go(); await b.go();
  const kept = b.add("z.md", "of the second"); await b.drive.now(); await 0;
  is([kept.no, await b.log("z.md")], ["Anew", null], "it is said that what was sent before was another file's");
  b.add("z.md", "of the second"); await b.drive.now();
  is((await a.log("z.md")).l, ["of the second"], "…and what is made of this one is in its own history");
}
// ---- names changed round: each file's versions go where it goes, whatever had the name, and no list has two files'
{
  const to = (d, ...l) => { const was = l.map(([p]) => d.files.get(p)); for (const [p] of l) d.files.delete(p); l.forEach(([, q], i) => d.files.set(q, was[i])); };
  const logs = async (d, ...l) => Promise.all(l.map(async (p) => [dec.decode(d.files.get(p).bytes), (await d.log(p))?.l ?? null]));
  for (const [what, k, none, ms] of [["two files swap names", 2, -1, 8000], ["three in a circle", 3, -1, 8000], ["three, one of them with no version yet", 3, 1, 8000], ["two swap, one with none", 2, 0, 8000], ["two swap, with no time to read the index", 2, -1, 0]]) {
    const l = Array.from({ length: k }, (_, i) => `r${k}${none}${ms}-${i}.md`), was = DRIVE.alongMs, its = (i, ...x) => (i === none ? x.length ? x : null : [`file ${i}`, ...x].sort());
    l.forEach((p, i) => { a.edit(p, `file ${i}`); if (i !== none) a.add(p, `file ${i}`); });
    await a.go(); await a.confirm(); await b.go();
    DRIVE.alongMs = ms; to(a, ...l.map((p, i) => [p, l[(i + 1) % k]])); await a.go(); DRIVE.alongMs = was;
    await a.drive.agree(); await a.drive.now(); await a.confirm(); await b.go();
    const now = l.map((_, i) => (i + k - 1) % k), want = now.map((i) => [`file ${i}`, its(i)]);
    is([await logs(a, ...l), await logs(b, ...l)], [want, want], `${what}: the versions go with the files, here and on the other device`);
    // (the next version of each, one device's and then the other's, which had the names' old files there)
    for (const [d, o, x] of [[a, b, "a's"], [b, a, "b's"]]) {
      for (const [j, i] of now.entries()) { const add = () => d.add(l[j], `${x} of ${i}`), kept = add(); d.edit(l[j], `file ${i} ${x}`); await d.go(); await d.confirm(); if (kept.no) { add(); await d.drive.now(); await d.confirm(); } }
      await o.go();
      const w = now.map((i) => [`file ${i} ${x}`, its(i, ...(d === a ? ["a's"] : ["a's", "b's"]).map((y) => `${y} of ${i}`))]);
      is([await logs(d, ...l), await logs(o, ...l)], [w, w], `…and what ${d === a ? "one" : "the other"} writes next is in that file's only`);
    }
  }
}
// ---- two files with the same contents that swap names: not a byte is written on the other device, and a version that waited
// there is still the file's it was made in
{
  const lists = (d, ...l) => Promise.all(l.map(async (p) => (await d.log(p))?.l ?? null)), sync = async (d) => { await d.go(); await d.drive.now(); await d.confirm(); };
  // (what tt-sender.ts does with what a history doesn't take: up to each cut to that one's, the rest again)
  const again = async (d, p, kept, l) => {
    const cuts = kept.cuts ?? [], rest = l.filter(([, ms]) => !cuts.some((c) => ms < c.ms)), here = [];
    for (const [v, ms] of l) { const c = cuts.find((x) => ms < x.ms); if (c?.h) d.back(c.h, [v]); else if (c) here.push(v); }
    const got = rest.length && kept.no ? d.addAll(p, rest.map(([v]) => v)) : null;
    await sync(d); return { here, got };
  };
  const real = Date.now; let clock = real(); Date.now = () => (clock += 5);
  const swap = (d, p, q) => { d.rename(p, "e-t"); d.rename(q, p); d.rename("e-t", q); };
  let k = 0;
  for (const [what, xs, ys] of [["", ["x old"], ["y old"]], [", the one with no version yet", [], ["y old"]], [", the other with none", ["x old"], []], [", neither with any", [], []]]) {
    const x = `e${++k}/x.md`, y = `e${k}/y.md`, c = await device(client, vid, "dev-c" + k);
    a.edit(x, "same"); a.edit(y, "same"); if (xs.length) a.add(x, ...xs); if (ys.length) a.add(y, ...ys);
    await sync(a); await sync(b);
    const l = [["offline", Date.now()], ["undone", Date.now()]], kept = b.add(x, "offline", "undone");
    swap(a, x, y); await a.go(); await a.drive.agree(); await a.drive.now(); await a.confirm();
    let pulled = 0; const was = b.drive.pulled.bind(b.drive); b.drive.pulled = (...z) => (pulled++, was(...z)); await b.go(); b.drive.pulled = was;
    await sync(b); const { here } = await again(b, x, kept, l);
    await sync(a); await c.go();
    const want = [ys.length ? ys : null, xs.length ? ["offline", "undone", ...xs] : null];
    is([pulled, await lists(c, x, y), await lists(a, x, y), here], [0, want, want, xs.length ? [] : ["offline", "undone"]], `two files with the same contents swapped${what}: what waited goes to its own file's history${xs.length ? "" : ", which there is none of: it stays here"}`);
    b.edit(x, "next"); b.add(x, "next"); await sync(b); await c.go(); await a.go();
    is([await lists(c, x, y)], [[[...ys, "next"].sort(), want[1]]], "…and what is made after is the file's that is there now");
    c.drive.close();
  }
  // (told, and its page gone before that was noted: the next one is told the same)
  {
    const x = "eg/x.md", y = "eg/y.md", c = await device(client, vid, "dev-cg");
    for (const p of [x, y]) { a.edit(p, "same"); a.add(p, `${p} old`); }
    await sync(a); await sync(b);
    const l = [["offline", Date.now()]], first = b.add(x, "offline"); swap(a, x, y); await sync(a); await b.go(); await sync(b); await 0;
    b.told.clear();
    const kept = b.add(x, "offline"); await sync(b); await 0;
    await again(b, x, kept, l); await sync(b); await c.go();
    is([first.no, kept.cuts, await lists(c, x, y)], ["Anew", first.cuts, [[`${y} old`], [`${x} old`, "offline"]]], "told of it, and the page gone before that was noted: the next one is told again");
    c.drive.close();
  }
  // (there and back again, and there: each of what was made in between is of the file that was there then)
  const x = "e/x.md", y = "e/y.md", c = await device(client, vid, "dev-c"), l = [];
  for (const p of [x, y]) { a.edit(p, "same"); a.add(p, `${p} old`); }
  await sync(a); await sync(b);
  let kept; b.drive.plan = async () => []; // (no version goes from there meanwhile)
  for (let i = 0; i < 3; i++) { l.push([`in ${i % 2 ? y : x}, ${i}`, Date.now()]); kept = b.add(x, l.at(-1)[0]); swap(a, x, y); await sync(a); await b.go(); await sync(b); }
  l.push([`in ${y}, 3`, Date.now()]); kept = b.add(x, l.at(-1)[0]); delete b.drive.plan;
  await sync(b); await again(b, x, kept, l); await c.go();
  const of = (p) => [...l.map(([v]) => v).filter((v) => v.includes(p)), `${p} old`].sort();
  is(await lists(c, x, y), [of(y), of(x)], "swapped three times while versions waited: each is of the file that was there as it was made");
  // (more agreements since than are kept: whose they are isn't known, and they stay here)
  DRIVE.agreed = 3; b.drive.plan = async () => [];
  const old = [["too old", Date.now()]]; kept = b.add(x, "too old"); swap(a, x, y);
  for (let i = 0; i < 6; i++) { await sync(a); await b.go(); await sync(b); a.edit("e/more.md", `${i}`); }
  delete b.drive.plan; await sync(b); const { here } = await again(b, x, kept, old); await c.go(); DRIVE.agreed = 500;
  is([here, await lists(c, x, y)], [["too old"], [of(x), of(y)]], "…and from before all that is known: it stays here, and is in neither");
  Date.now = real; c.drive.close();
}
// ---- two folders that swap names: what is in each keeps its versions
{
  for (const x of ["1", "2"]) for (const p of ["a.md", "b.md"]) { a.edit(`s${x}/${p}`, `${x} ${p}`); a.add(`s${x}/${p}`, `of ${x} ${p}`); }
  await a.go(); await a.confirm(); await b.go();
  a.renameFolder("s1", "t"); a.renameFolder("s2", "s1"); a.renameFolder("t", "s2"); await a.go(); await a.drive.now(); await a.confirm(); await b.go();
  const got = []; for (const d of [a, b]) for (const x of ["1", "2"]) for (const p of ["a.md", "b.md"]) got.push([dec.decode(d.files.get(`s${x}/${p}`).bytes), ...(await d.log(`s${x}/${p}`))?.l ?? []]);
  const want = ["2", "1"].flatMap((x) => ["a.md", "b.md"].map((p) => [`${x} ${p}`, `of ${x} ${p}`]));
  is(got, [...want, ...want], "two folders swapped names: what is in each keeps its versions, here and on the other device");
}
// ---- any order of names changed, files made, deleted and written on two devices: what a list has is that file's
{
  // (the last ones each found something of their own)
  const [N, first = 1] = process.argv.slice(2).map(Number), seeds = N ? Array.from({ length: N }, (_, i) => first + i) : [...Array.from({ length: 24 }, (_, i) => i + 1), 283, 1023, 1176, 2133, 2231, 10050, 10122, 20016, 20211, 30048, 40156, 570156, 1520139, 2570136, 4570314, 6560082];
  for (const seed of seeds) {
    if (bad.length > 5) break;
    let x = seed; const int = (k) => { x = (x + 0x6d2b79f5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % k; };
    const client = cloud(), vid = await VolumeSync.create(client, mockCore, PASS), a = await device(client, vid, "a"), b = await device(client, vid, "b"), all = new Map(), did = [];
    let files = 0, edits = 0;
    const its = (d, p) => dec.decode(d.files.get(p).bytes).split(" ")[0], names = Array.from({ length: 5 }, (_, i) => `n${i}`);
    const cuts = new Map(), waits = [], write = (d, p, f) => {
      const v = `${f} ${++edits}`; d.edit(p, v);
      if (int(4)) { const t = { d, v, got: null, p, doc: d.files.get(p).doc, ms: Date.now() }; t.got = d.addAll(p, [v], false, undefined, cuts.get(t.doc) ?? 0); waits.push(t); (all.get(f) ?? all.set(f, new Set()).get(f)).add(v); }
    };
    // (what a history doesn't take is given again, as tt-sender.ts does it: all that was made in this document, but for what is
    //  from before another file was written into it)
    const again = async (d) => {
      for (const t of waits) if (t.d === d && t.got.no) {
        const p = [...d.files].find(([, x]) => x.doc === t.doc)?.[0], since = Math.max(cuts.get(t.doc) ?? 0, t.got.before ?? 0);
        cuts.set(t.doc, since);
        // (of two that are copies one of the other there's no telling here)
        const of = (x) => t.got.cuts?.find((c) => x.ms < c.ms);
        if (!both && p !== undefined && t.ms < since && !of(t)?.h && its(d, p) === t.v.split(" ")[0]) held.push(["held back", p, t.v]);
        const l = waits.filter((x) => x.d === d && x.doc === t.doc && x.ms >= since);
        for (const x of waits) if (x.d === d && x.doc === t.doc && x.ms < since && x.got.no) x.got = of(x)?.h ? d.back(of(x).h, [x.v]) : { here: true };
        if (p !== undefined && l.length) { const got = d.addAll(p, l.map((x) => x.v), true, undefined, since); for (const x of l) x.got = got; } else t.got = { here: true };
      }
    };
    const settle = async (d) => { for (let i = 0; i < 3; i++) { const st = await d.go(); if (st.state !== "idle") did.push(JSON.stringify(st)); await d.drive.agree(); await d.drive.now().catch((e) => did.push(String(e?.stack ?? e))); await 0; await d.confirm(); await again(d); } };
    // (a clock that never stands still: what was made before a file came is told from what was made after by the time)
    const real = Date.now; let clock = real(); Date.now = () => (clock += 5);
    const held = [], both = seed % 3 === 0;
    // (every third: both change things before either syncs; a file both wrote is two then, a copy beside the other)
    for (let round = 0; round < (both ? 12 : 7); round++) {
      const d = int(2) ? a : b, o = d === a ? b : a;
      DRIVE.alongMs = int(5) ? 8000 : 0;
      for (let k = 1 + int(5); k > 0; k--) {
        const have = [...d.files.keys()], free = names.filter((p) => !d.files.has(p)), p = have[int(have.length || 1)], op = int(8);
        if (!have.length || (op === 0 && free.length)) { const q = free[int(free.length)]; did.push(`${d === a ? "a" : "b"} makes ${q}`); write(d, q, `F${++files}`); }
        else if (op === 1) { did.push(`${d === a ? "a" : "b"} deletes ${p}`); d.files.delete(p); }
        else if (op < 6) { const q = names[int(5)]; if (q === p) continue; const s = d.files.get(q), swap = s && int(3); did.push(`${d === a ? "a" : "b"} ${swap ? "swaps" : "moves"} ${p} ${q}`); d.files.set(q, d.files.get(p)); if (swap) d.files.set(p, s); else d.files.delete(p); }
        else { did.push(`${d === a ? "a" : "b"} writes ${p}`); write(d, p, its(d, p)); }
        if (!int(6)) { did.push("syncs"); await d.go().catch(() => {}); }
      }
      if (both && int(2)) continue;
      did.push("settles"); await settle(d); if (int(3)) await settle(o); else { did.push("(the other later)"); await settle(o); }
    }
    DRIVE.alongMs = 8000;
    for (const d of [a, b, a, b, a, b]) await settle(d);
    Date.now = real;
    const wrong = [...held];
    for (const d of [a, b]) {
      const of = new Map();
      for (const p of d.files.keys()) { const f = its(d, p), l = (await d.log(p))?.l ?? []; of.set(f, [...(of.get(f) ?? []), [p, l]]); if (l.some((v) => !all.get(f)?.has(v))) wrong.push(["another's", d === a ? "a" : "b", p, f, l]); }
      for (const [f, l] of of) for (const v of all.get(f) ?? []) if (!both && !l.every(([, x]) => x.includes(v))) wrong.push(["not there", d === a ? "a" : "b", f, v, l]);
    }
    if (wrong.length && process.env.WHY) { for (const t of waits) console.log(seed, t.d === a ? "a" : "b", t.p, t.v, JSON.stringify(t.got)); for (const d of [a, b]) console.log([...d.files].map(([p, f]) => `${p}=${f.doc}`).join(" "), JSON.stringify([...await d.drive.known()]), [...d.drive.queue].map(([k, i]) => `${k}: ${[...i.left]}`).join("; "), JSON.stringify(d.sync.agreed())); }
    // (each version ever made is in the drive, or waits here with its file: of what was deleted too)
    const drive = await a.drive.turn(async () => { const at = await a.drive.head(), out = new Set(), H = ".sagebrush/history/doc"; for (const x of new Set((await a.drive.under(at, H)).map((p) => p.slice(0, p.lastIndexOf("/"))))) for (const l of parted(await readLogs(await a.drive.folder(at, x))).versions.lines.values()) out.add(l.at.text); return out; });
    for (const t of waits) if (t.got.here) drive.add(t.v);
    for (const d of [a, b]) for (const i of d.drive.queue.values()) for (const l of i.lines.values()) drive.add(l.at.text);
    for (const [f, l] of all) for (const v of l) if (!drive.has(v)) wrong.push(["lost", f, v]);
    is(wrong, [], `seed ${seed} (${did.join(", ").slice(0, 900)})`);
    a.drive.close(); b.drive.close();
  }
}
// ---- the same with files of the same contents: one device changes names, offline or not, the other writes for a while without
// a sync, what it writes undone before the file is saved or not. A version is its file's that was at that path when the two last
// agreed, and a device that has never seen any of it finds each history whole
{
  const [N, first = 1] = process.argv.slice(2).map(Number), seeds = N ? Array.from({ length: N }, (_, i) => first + i) : [...Array.from({ length: 40 }, (_, i) => i + 1), 6520037];
  for (const seed of seeds) {
    if (bad.length > 5) break;
    let x = seed + 7e8; const int = (k) => { x = (x + 0x6d2b79f5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % k; };
    const client = cloud(), vid = await VolumeSync.create(client, mockCore, PASS), a = await device(client, vid, "a"), b = await device(client, vid, "b"), did = [], real = Date.now;
    let clock = real(), edits = 0; Date.now = () => (clock += 5);
    const names = Array.from({ length: 4 }, (_, i) => (i > 2 ? `d/n${i}` : `n${i}`)), all = new Map(), waits = [], text = (d, p) => dec.decode(d.files.get(p).bytes);
    // (which file is where: in the drive, and as each device last agreed)
    let drive = new Map(names.map((p, i) => [p, `F${i}`])); const has = new Map([[a, new Map(drive)], [b, new Map(drive)]]), dirty = new Map([[a, new Set()], [b, new Set()]]);
    const keep = (d, p) => { const f = has.get(d).get(p), v = `${f} ${++edits}`, t = { d, v, doc: d.files.get(p).doc, ms: Date.now() }; t.got = d.add(p, v); waits.push(t); (all.get(f) ?? all.set(f, []).get(f)).push(v); did.push(`${d === a ? "a" : "b"} types ${v} in ${p}`); };
    const again = (d) => {
      for (const t of waits) if (t.d === d && t.got.no) {
        const { cuts = [] } = t.got, p = [...d.files].find(([, z]) => z.doc === t.doc)[0], its = waits.filter((z) => z.d === d && z.doc === t.doc);
        if (cuts.length) for (const z of its) if (z.got.ids?.length) z.of = "sent";
        const l = its.filter((z) => !z.of);
        for (const z of l) { const c = cuts.find((q) => z.ms < q.ms); if (c) { z.of = c.h ?? "none"; z.got = c.h ? d.back(c.h, [z.v]) : { here: true }; } }
        const rest = l.filter((z) => !z.of), got = rest.length ? d.addAll(p, rest.map((z) => z.v)) : null;
        for (const z of rest) z.got = got;
      }
    };
    const sync = async (d) => { const st = await d.go(); if (st.state !== "idle") did.push(JSON.stringify(st)); if (int(3)) { await d.drive.now().catch((e) => did.push(String(e?.stack ?? e))); await d.confirm(); again(d); } };
    const settle = async (d) => { for (let i = 0; i < 4; i++) { await d.go(); await d.drive.agree(); await d.drive.now(); await d.confirm(); await 0; again(d); } has.set(d, new Map(drive)); dirty.get(d).clear(); };
    for (const p of names) { a.edit(p, "same"); if (int(3)) keep(a, p); }
    const had = new Set(all.keys());
    await settle(a); await settle(b);
    for (let round = 0; round < 7; round++) {
      const d = int(2) ? a : b, o = d === a ? b : a;
      DRIVE.alongMs = int(4) ? 8000 : 0;
      await settle(d); did.push(`${d === a ? "a" : "b"} up to date`);
      for (let k = 1 + int(4); k > 0; k--) {
        const free = names.filter((p) => !dirty.get(o).has(p)), p = free[int(free.length || 1)], q = free[int(free.length || 1)], op = int(6);
        if (op < 3 && p !== q) {
          did.push(`${d === a ? "a" : "b"} swaps ${p} ${q}`); d.rename(p, "t"); d.rename(q, p); d.rename("t", q);
          const m = has.get(d), [f, g] = [m.get(p), m.get(q)]; m.set(p, g); m.set(q, f);
        } else if (op === 3 && p) { keep(d, p); if (int(2)) { d.edit(p, `text ${int(2)}`); did.push("saved"); } }
        // (the other, which knows nothing of this yet: undone, or saved where the drive has what it had)
        else { const r = names[int(4)]; keep(o, r); if (!int(3) && (dirty.get(o).has(r) || text(d, r) === text(o, r))) { o.edit(r, `text ${int(2)}`); dirty.get(o).add(r); did.push("saved"); } }
        if (!int(5)) { did.push("syncs"); drive = new Map(has.get(d)); await sync(d); }
      }
      did.push("settles"); drive = new Map(has.get(d)); await settle(d);
      if (int(3)) { did.push("the other too"); await settle(o); }
    }
    DRIVE.alongMs = 8000;
    for (const d of [a, b, a, b, a, b]) await settle(d);
    Date.now = real;
    const c = await device(client, vid, "c"), wrong = []; await c.go();
    for (const d of [c, a, b]) for (const [p, f] of drive) {
      const l = (await d.log(p))?.l ?? [], want = all.get(f) ?? [], name = d === a ? "a" : d === b ? "b" : "c";
      for (const v of l) if (!want.includes(v)) wrong.push(["another's", name, p, f, v]);
      for (const v of want) if (!l.includes(v) && !waits.find((t) => t.v === v).got.here) wrong.push(["not there", name, p, f, v]);
    }
    // (only what is of a file that had no history yet stays where it was made)
    for (const t of waits) if (t.got.here && had.has(t.v.split(" ")[0])) wrong.push(["kept here", t.v]);
    if (wrong.length && process.env.WHY) console.log(did.join("\n"), wrong);
    is([wrong, a.files.size], [[], 4], `the same contents, seed ${seed} (${did.join(", ").slice(0, 700)})`);
    for (const d of [a, b, c]) d.drive.close();
  }
}
// ---- a folder renamed: one line, and all in it keep theirs
{
  a.edit("f/one.md", "1"); a.add("f/one.md", "of one"); a.edit("f/in/two.md", "2"); a.add("f/in/two.md", "of two"); await a.go(); await a.confirm(); await b.go();
  a.renameFolder("f", "g"); await a.go(); await b.go();
  is([(await b.log("g/one.md")).l, (await b.log("g/in/two.md")).l], [["of one"], ["of two"]], "a folder renamed: what is in it keeps its versions");
  a.rename("g/one.md", "one.md"); await a.go(); await a.confirm(); await b.go();
  is([(await b.log("one.md")).l, await b.log("g/in/two.md").then((x) => x.l)], [["of one"], ["of two"]], "…and so does one moved out of it then");
}
// ---- many pushes: the index stays short, and every version is there
{
  const want = [];
  for (let i = 0; i < 60; i++) { want.push(`v${i}`); a.edit("many.md", `v${i}`); a.add("many.md", `v${i}`); if (i % 3 === 0) await a.drive.now(); else await a.go(); }
  await a.go(); await a.confirm(); await b.go();
  is([(await b.log("many.md")).l, (await index()) < 25], [want.sort(), true], `60 pushes with versions: all there, few index files (${await index()})`);
}
// ---- a snapshot: with the next push, beside the logs, and a list and the files asked for is all that's read
{
  const file = a.file("many.md"), o = await a.drive.open(file), name = snapName({ ...sizeOf(o.parts), versions: 60, time: "0".repeat(11), id: newId() }), bytes = enc.encode("a snapshot");
  const took = await a.drive.snap(file, name, bytes, o), g = await at();
  a.edit("many.md", "snapped"); await a.go(); await b.go();
  const x = await b.drive.open(b.file("many.md"));
  is([took, await at() - g, x.snaps.map((s) => s.name === name), x.parts.length === o.parts.length, dec.decode((await x.get([name])).get(name)), [...b.files.keys()].some((p) => p.includes("snap"))], [true, 1, [true], true, "a snapshot", false], "a snapshot goes with the next push of files, and the other device finds it, but no file of it");
  is((await b.log("many.md")).l.length, 60, "…and who doesn't know snapshots reads the versions as before");
}
// ---- another account's turn here: nothing is sent, or asked
{
  a.add("many.md", "not now"); a.leave();
  const g = await at(), asked = client.asked;
  is([await a.drive.now().catch((e) => e.why), await at() - g, client.asked - asked - 1], ["gone", 0, 0], "signed out: nothing goes, Cloud isn't asked");
  is(await a.drive.read(a.file("many.md")).catch((e) => e.why), "gone", "…nor is any of it read here");
  a.drive.close(); b.drive.close();
}
for (const x of bad) console.log("FAIL", x);
console.log(bad.length ? `${bad.length} FAILED of ${n}` : `${n}/${n} passed`);
process.exit(bad.length ? 1 : 0);
