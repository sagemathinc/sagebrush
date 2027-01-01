// A host's folder saved and put back (host/src/drive/save.ts, restore.ts) with each of its requests failing in turn, on the
// real core (CLOUD_CORE=<module>, or the pinned one): what can't be read is never taken for what isn't there, nor for an
// empty folder; nothing's written while the last answer for something is one that couldn't be read (a first save starts a
// copy only on the store's word that there's none); and the password, the right one here, is never said to be another.
// Every request once, and every object read for good: no answer, 503, 403, 404, 410, "no such key", or an
// answer cut short, changed or empty; a write also made with its answer lost; and each file of the host's own cache
// damaged. Then HEAD has exactly what it had, or exactly what the save should make; a save says it's done only when it is;
// nothing that's in the folder is changed by putting a copy back; and the next one, with nothing failing, ends as if
// nothing had.
//   bun web/cloud/hostdrive/test-drive-reads.mjs
// ci: checks.3 order=60 runner=bun
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { RepoKey } from "../../../host/src/drive/repo-key.ts";
import { restore } from "../../../host/src/drive/restore.ts";
import { Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { save } from "../../../host/src/drive/save.ts";
import { check } from "../../../host/test/kit.mjs";
import { useCoreModule, wasmCore } from "../../workspace/cloud-core-wasm.ts";

const { ok, done, part } = check("drive-reads");
const root = mkdtempSync(join(tmpdir(), "sbdriver-")), PASS = "p".repeat(43), J = JSON.stringify, dec = new TextDecoder();
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
if (process.env.CLOUD_CORE) useCoreModule(readFileSync(process.env.CLOUD_CORE));
// (making the key out of the password is nearly all the work of a run: each volume has the same key file, whose key is
//  worked out once. A second repository begun beside it has the other one, of the same password, which is the first of the
//  two in a list. Any other bytes for either go to the core as they are)
const equal = (a, b) => Buffer.compare(a, b) === 0, nameOf = (f) => createHash("sha256").update(f).digest("hex"), pairs = [];
for (let i = 0; i < 2; i++) { const config = await wasmCore.createConfig(), file = await wasmCore.createKey(PASS), key = RepoKey.open(file, PASS); pairs.push({ config, file, key, master: new Uint8Array(Buffer.concat([key.enc, key.k, key.r])) }); }
const [other, { master }] = pairs.sort((a, b) => (nameOf(a.file) < nameOf(b.file) ? -1 : 1));
const pairOf = (f, p) => (p === PASS ? pairs.find((x) => equal(f, x.file)) : undefined);
const openKey = RepoKey.open; RepoKey.open = (f, p) => pairOf(f, p)?.key ?? openKey(f, p);
const coreOf = (fresh) => ({ ...wasmCore, createConfig: async () => fresh.config, createKey: async () => fresh.file, open: (c, f, p) => { const x = pairOf(f, p); return x ? wasmCore.openWithKey(c, x.master) : wasmCore.open(c, f, p); } });

// (a file written in the last two seconds isn't trusted, and is sent again next time: these are older than that)
const clock = Date.now; Date.now = () => clock() + 10_000;

// ---- the store: what it has, by volume, and what goes wrong with a request
const volumes = new Map(), etag = (b) => `"${createHash("sha256").update(b).digest("hex")}"`;
const server = createServer(async (req, res) => {
  const parts = []; for await (const d of req) parts.push(d);
  const body = Buffer.concat(parts), url = new URL(req.url, "http://x"), list = url.searchParams.get("prefix"), path = decodeURIComponent(url.pathname).slice(2), v = volumes.get((list ?? path.slice(1)).split("/")[1]);
  const say = (status, b = "", tag) => { res.writeHead(status, { "content-length": Buffer.byteLength(b), ...(tag ? { etag: tag } : {}) }); res.end(b); };
  const code = (status, c) => say(status, `<Error><Code>${c}</Code></Error>`);
  const had = list === null ? v.objects.get(path) : ((l) => Buffer.from(`<ListBucketResult><KeyCount>${l.length}</KeyCount>${l.map((x) => `<Contents><Key>${x.slice(1)}</Key></Contents>`).join("")}</ListBucketResult>`))([...v.objects.keys()].filter((x) => x.startsWith("/" + list)).sort());
  const answer = () => {
    if (list !== null) return say(200, had);
    if (req.method === "GET") return had ? say(200, had, etag(had)) : code(404, "NoSuchKey");
    if (req.headers["if-none-match"] ? had : req.headers["if-match"] && (!had || etag(had) !== req.headers["if-match"])) return code(412, "PreconditionFailed");
    v.objects.set(path, body);
    return say(200, "", etag(body));
  };
  const name = list !== null ? "list" : path.replace(/^\/vols\/[^/]*\//, "");
  const call = { write: req.method === "PUT", name, unread: false }, fault = v.fault?.(call);
  v.calls?.push(call);
  if (!fault) return answer();
  fault({ req, res, say, code, answer, had, path, v, body, call });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const endpoint = `http://127.0.0.1:${server.address().port}`;
let made = 0;
const volume = (objects = new Map()) => { const id = `v${++made}`; volumes.set(id, { id, objects: new Map([...objects].map(([p, b]) => [p.replace(/^\/vols\/[^/]*/, `/vols/${id}`), b])) }); return volumes.get(id); };
const storeOf = (v) => { const s = new VolumeStore({ volume: v.id, pace: new Pace(0), creds: async () => ({ accessKeyId: "a", secretAccessKey: "s", endpoint, bucket: "b", region: "r", expires: 9e9 }) }); s.nap = async () => {}; return s; };

const EVERY = {
  "no answer": (x) => x.req.socket.destroy(), 503: (x) => x.code(503, "SlowDown"), 403: (x) => x.code(403, "AccessDenied"), 404: (x) => x.say(404, "not found"), 410: (x) => x.code(410, "Gone"), "\"no such key\"": (x) => x.code(404, "NoSuchKey"),
};
const WRITES = { "made, its answer lost": (x) => { const { res } = x; if (!x.v.objects.has(x.path) || !x.req.headers["if-none-match"]) x.v.objects.set(x.path, x.body); res.socket.destroy(); } };
const READS = {
  "cut off": (x) => { x.res.writeHead(200, { "content-length": x.had.length, etag: etag(x.had) }); x.res.write(x.had.subarray(0, x.had.length >> 1), () => x.res.socket.destroy()); },
  "cut short": (x) => x.say(200, x.had.subarray(0, -1), etag(x.had)), changed: (x) => { const b = Buffer.from(x.had); b[b.length >> 1] ^= 1; x.say(200, b, etag(x.had)); }, empty: (x) => x.say(200, "", etag(x.had)),
};
const LISTS = { "its first 40 bytes": (x) => x.say(200, x.had.subarray(0, 40)), "a broken tag": (x) => x.say(200, x.had.toString().replace("</Key>", "</Kex>")), "an entry left out": (x) => x.say(200, x.had.toString().replace(/<Contents>.*?<\/Contents>/, "")) };
/** the ways a request can fail */
const ways = (c) => ({ ...EVERY, ...(c.write ? WRITES : READS), ...(c.name === "list" ? LISTS : {}) });
/** One of them, met: what isn't there can't be damaged, nor a key a list doesn't have;
 *  and all but the store's own word that there's none leaves it unread. (Not a key file: that the repository opened shows
 *  that the one it needs was read. Nor a list with one name changed, which is a whole one.) */
const meet = (how, f) => (x) => { if ((!x.had && READS[how]) || (LISTS[how] && !x.had.includes("<Key>"))) return x.answer(); x.call.unread = !x.call.write && how !== "\"no such key\"" && !(x.call.name === "list" && how === "changed") && !x.call.name.startsWith("repo/keys/"); f(x); };
/** What was written while the last answer for `name` couldn't be read, or null. */
const rash = (calls) => { const unread = new Set(); for (const c of calls) { if (c.write && unread.size) return `${c.name.slice(0, 20)} written, ${[...unread][0].slice(0, 20)} unread`; if (!c.write) unread[c.unread ? "add" : "delete"](c.name); } return null; };

// ---- what's saved, and what's looked at then
const old = clock() / 1000 - 600;
/** The folder with just these files: one that has its text already isn't touched, for a save reads again what was written since,
 *  and what it sends anew can't show what it lost. */
const lay = (to, files) => {
  const dir = join(root, basename(to));
  mkdirSync(dir, { recursive: true });
  for (const p of Object.keys(here(dir))) if (!(p in files)) rmSync(join(dir, p));
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true }).filter((x) => x.isDirectory()).map((x) => join(x.parentPath, x.name)).sort().reverse()) if (!readdirSync(e).length) rmdirSync(e);
  for (const [p, t] of Object.entries(files)) { const f = join(dir, p); if (existsSync(f) && readFileSync(f, "utf8") === t) continue; mkdirSync(join(dir, dirname(p)), { recursive: true }); writeFileSync(f, t); utimesSync(f, old + t.length, old + t.length); }
};
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
const here = (dir, p = "") => Object.assign({}, ...(existsSync(join(dir, p)) ? readdirSync(join(dir, p), { withFileTypes: true }) : []).map((e) => { const q = p ? `${p}/${e.name}` : e.name; return e.isDirectory() ? here(dir, q) : { [q]: readFileSync(join(dir, q), "utf8") }; }));
/** What the volume has: {path: text}; null: nothing. It throws if HEAD names what isn't there. */
const contents = async (v) => {
  const at = (p) => v.objects.get(`/vols/${v.id}/${p}`), top = at("HEAD");
  if (!top) return null;
  const head = JSON.parse(dec.decode(top)), repo = await wasmCore.openWithKey(at("repo/config"), master), fetch = async (x) => { const b = at(`repo/${x}`); if (!b) throw Object.assign(new Error("not there"), { status: 404 }); return new Uint8Array(b); }, out = {}, dirs = [""];
  await repo.loadIndex(head.index, fetch);
  const s = await repo.snapshot(head.snapshot, fetch);
  while (dirs.length) { const d = dirs.pop(); for (const n of await repo.list(s, d, fetch)) { const p = d ? `${d}/${n.name}` : n.name; if (n.type === "dir") dirs.push(p); else out[p] = dec.decode(await repo.read(s, p, fetch)); } }
  return sorted(out);
};
const saving = (v, folder, state, o = {}) => save({ host: "hostA", folder, password: PASS, rules: { git: false, skip: [], never: [], homes: [] }, state, emptied: o.emptied, away: 0 }, { store: storeOf(v), core: coreOf(o.begun ? other : pairs[1]), step: o.step }).then((r) => ({ r }), (error) => ({ error }));
const restoring = (v, folder) => restore({ folder, password: PASS, never: [], homes: [], generation: 0 }, { store: storeOf(v), core: coreOf(other) }).then((r) => ({ r }), (error) => ({ error }));

const START = { "a.txt": "a", "d/one": "one", "d/two": "two", "d/e/deep": "deep", "d/e/deep2": "deep2", "z/z": "z" };
// (in several saves, so that the lists of the folders d/e, d and the top one are each in another object: one of them that
//  can't be read is the only one missing)
const SAVES = [["d/e/deep", "d/e/deep2"], ["a.txt", "d/one", "d/two"], ["z/z"]];
const but = (o) => Object.fromEntries(Object.entries({ ...START, ...o }).filter(([, t]) => t !== null));
// `list`: the host's own list and cache are as they were, "lost", without their "cache", or "older" than HEAD (another copy
// of the host's folder saved since)
// `two`: a save that was told there's no config began a second repository there, whose key file is still beside this one's
const CASES = {
  "a first save": { none: true, now: START, list: ["lost"] },
  "a save": { now: but({ "d/one": "one, changed", "z/z": "z, changed" }) },
  "a save of a part": { now: but({ "d/e/new": "new", "d/f/g/h": "h" }) },
  "a save beside another key file": { now: but({ "d/one": "one, changed" }), list: ["kept"], two: true },
  "a removal": { now: but({ "d/e/deep": null, "d/e/deep2": null, "a.txt": null }) },
  "a folder emptied": { now: {}, emptied: true },
  "a save in small steps, its index files made one": { now: but({ "d/one": "one, changed", "d/e/new": "new", "z/z": null }), step: { files: 1, index: 1 }, steps: true },
  "a file changed here and in the copy": { now: but({ "d/one": "one, mine" }), list: ["older"] },
  "a copy put back": { back: {} },
  "a copy put back, with another key file": { back: {}, two: true },
  "a copy put back beside other files": { back: { "a.txt": "another a", "d/e/mine": "mine", "d/two": "two" } },
};
const total = { runs: 0, errors: 0 }, bad = [];
const inTurn = async (jobs, f, n = 8) => { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) await f(jobs[i++]); })); };

/** One case, on one state of the host's list, with everything failing in turn. */
async function all(name, t, list) {
  // (how it starts, made once: each run has a copy of it)
  const at = join(root, `${made}`), v0 = volume(), folder = at + "-folder", state0 = join(root, `${basename(at)}-state`), before = {}, wrong0 = bad.length;
  mkdirSync(state0, { recursive: true });
  if (!t.none) for (const l of SAVES) { for (const p of l) before[p] = START[p]; lay(folder, before); const s = await saving(v0, folder, state0); if (s.error) throw s.error; }
  if (list === "older") { lay(folder, but({ "d/one": "one, theirs", "d/e/theirs": "theirs" })); const s = await saving(v0, folder, at + "-other"); if (s.error) throw s.error; }
  if (list === "lost") rmSync(state0, { recursive: true, force: true });
  if (list === "cache") rmSync(join(state0, "cache"), { recursive: true, force: true });
  if (t.two) v0.objects.set(`/vols/${v0.id}/repo/keys/${nameOf(other.file)}`, Buffer.from(other.file));
  if (!t.back) lay(folder, t.now);
  const was = await contents(v0), want = t.back ? sorted({ ...START, ...t.back }) : sorted(t.now), title = `${name}${list && list !== "kept" ? `, the host's list ${list === "cache" ? "without its cache" : list}` : ""}`;
  const seen = new Set();
  const run = async (fault, damage) => {
    const v = volume(v0.objects), n = `${at}-${v.id}`, state = n + "-state", dir = t.back ? n + "-back" : folder;
    if (existsSync(state0)) cpSync(state0, state, { recursive: true });
    if (t.back) lay(dir, t.back);
    damage?.(join(state, "cache"));
    const go = () => (t.back ? restoring(v, dir) : saving(v, dir, state, { ...t, begun: !t.none }));
    v.fault = fault; v.calls = [];
    const s = await go(), { calls } = v;
    v.fault = undefined; v.calls = undefined;
    const after = await contents(v).catch((e) => `can't be read: ${e.message}`), left = t.back ? sorted(here(dir)) : null;
    const next = await go(), end = { cloud: await contents(v).catch((e) => `can't be read: ${e.message}`), here: t.back ? sorted(here(dir)) : null };
    volumes.delete(v.id); for (const x of [state, n + "-back"]) rmSync(x, { recursive: true, force: true });
    return { s, calls, after, left, next, end };
  };
  const same = (a, b) => J(a) === J(b);
  const look = (what, r, plain = false) => {
    total.runs++;
    if (r.s.error) total.errors++;
    const no = (why) => bad.push(`${title}: ${what}: ${why}: ${J([r.s.error?.message ?? r.s.r, r.after, r.left, r.next.error?.message]).slice(0, 700)}`);
    if (rash(r.calls)) no(rash(r.calls));
    if (r.s.error?.code === "password") no("the password is said to be another");
    // (a list that isn't whole is asked for again, four times in all: then it's a failed request, and no reason to stop.
    //  One "changed" may be whole, with another name in it)
    const lists = /list\).* (cut o|cut s|its f|a b|an e|em)/.test(what) ? r.calls.filter((c) => c.unread).length : 0;
    if (lists && (what.startsWith("request") ? r.s.error || lists !== 1 : r.s.error?.status === undefined || lists !== 4)) no(`a list that isn't whole, met ${lists} times`);
    if (t.back) {
      if (!same(r.after, was)) no("the copy isn't what it was");
      // (each file there is as it was or as saved, whole; and it's said to be done only when all of it is there)
      if (Object.keys({ ...r.left, ...t.back }).some((p) => r.left[p] !== (t.back[p] ?? START[p]))) no("a file here is neither what it was nor what was saved");
      if (!r.s.error && !same(r.left, want)) no("said to be done");
      if (r.next.error || !same(r.end.here, want)) no("the next one doesn't finish");
    } else {
      // (in steps: also what is between the two, each file as it was or as it should be)
      const between = t.steps && r.after && typeof r.after === "object" && Object.keys({ ...r.after, ...was, ...want }).every((p) => [was[p], want[p]].includes(r.after[p]));
      if (!same(r.after, was) && !same(r.after, want) && !between) no("HEAD has neither what it had nor what it should have");
      if (!r.s.error && !same(r.after, want)) no("said to be saved");
      if (r.next.error || !same(r.end.cloud, want)) no("the next one doesn't finish");
    }
    if (plain && r.s.error) no("it fails with nothing failing");
  };
  const plain = await run(); look("nothing failing", plain, true);
  const { calls } = plain, jobs = [];
  if (list === "kept" && !t.steps) ok(plain.s.r?.steps === 1 && calls.filter((c) => c.write && c.name.startsWith("repo/data/")).length <= 2, `${title}: only what changed is sent`, calls);
  for (const [i, c] of calls.entries()) {
    const nth = (f) => () => { let n = 0; return () => (n++ === i ? f : null); };
    for (const [how, f] of Object.entries(ways(c))) jobs.push([`request ${i} (${c.write ? "put" : "get"} ${c.name.slice(0, 20)}) ${how}`, nth(meet(how, f))]);
  }
  // (by the order they're first asked for: the core seals each run's objects anew, so their names differ)
  const reads = [...new Set(calls.filter((c) => !c.write).map((c) => c.name))];
  for (const [i, c] of reads.entries()) {
    const each = (f) => () => { const met = new Set(); return (q) => (!q.write && [...met.add(q.name)].indexOf(q.name) === i ? f : null); };
    for (const [how, f] of Object.entries(ways({ name: c }))) jobs.push([`object ${i} (${c.slice(0, 20)}) always ${how}`, each(meet(how, f))]);
  }
  await inTurn(jobs, async ([what, f]) => look(what, await run(f())));
  // (each file of the cache damaged: it's read again from the store. Putting back has none)
  const cached = !t.back && existsSync(join(state0, "cache")) ? readdirSync(join(state0, "cache")) : [];
  await inTurn(cached.flatMap((n) => [["cut short", (b) => b.subarray(0, -1)], ["changed", (b) => { b[b.length >> 1] ^= 1; return b; }], ["empty", () => ""]].map((x) => [n, ...x])), async ([n, how, f]) => {
    const r = await run(undefined, (dir) => writeFileSync(join(dir, n), f(readFileSync(join(dir, n)))));
    look(`the cache's ${n.slice(0, 8)} ${how}`, r); seen.add(r.s.error ? "error" : "saved");
  });
  ok(bad.length === wrong0, `${title}: ${calls.length} requests, ${reads.length} objects and ${cached.length} cached ones, each failing in every way: it is what it was or what it should be, and the next one finishes`, bad.slice(wrong0, wrong0 + 2));
  if (cached.length) ok(seen.size === 1 && seen.has("saved"), `${title}: …a damaged cache is no error`, [...seen]);
}
// (DRIVE_READS: only the cases whose name it matches)
for (const [name, t] of Object.entries(CASES).filter(([n]) => new RegExp(process.env.DRIVE_READS ?? "").test(n))) await part(name, async () => {
  for (const list of t.back ? [""] : t.list ?? ["kept", "cache", "lost"]) await all(name, t, list);
  ok(total.errors > total.runs / 4, `${name}: the faults were met`, total);
  console.log(J(total));
  for (const b of bad.slice(0, 40)) console.log("  ", b);
});
server.close();
done();
