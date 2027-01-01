// ci: web-sync.1 order=21
// The second copy over S3 (doors.ts, ../portable/r2-s3.ts), against a small server of the test's own that keeps versions, locks
// for days and gives each key only its rights: a night copied, counted and put back.  It isn't any provider, and proves
// nothing about one.
//   node --test web/cloud/records/test-doors.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { OURS, SITE, database, decrypt, load, lock, night, reader, site, store } from "./rig.mjs";
import { openByCode, person } from "./rig-people.mjs";

const { copyDoor, filesDoor, keepsVersions, recordsDoor, shelfDoor, siteBucket, siteNights } = await load("doors.ts", "node");
const { copyNight } = await load("copier.ts"), { putBack } = await load("putback.ts"), { count } = await load("counting.ts"), { writeStanding } = await load("standing.ts");
const sha = (b) => createHash("sha256").update(b).digest("hex"), md5 = (b) => createHash("md5").update(b).digest("hex"), xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Buckets by name: { versions: whether it keeps them, all: name -> versions, the newest first }.  Keys: { rights, buckets } */
const buckets = {}, keys = {};
let clock = Date.now(), ids = 0, denied = [];
const bucket = (name, versions = true, lockMs = 0) => (buckets[name] = { versions, lockMs, all: new Map() });
const server = createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks), u = new URL(req.url, "http://x"), [, b, ...rest] = u.pathname.split("/").map(decodeURIComponent), name = rest.join("/"), q = u.searchParams, at = buckets[b], key = keys[/Credential=([^/]+)/.exec(req.headers.authorization ?? "")?.[1]];
  const say = (code, text = "", h = {}) => { res.writeHead(code, { ...h, "content-length": Buffer.byteLength(text) }); res.end(req.method === "HEAD" ? "" : text); };
  const need = q.has("versions") || q.has("list-type") ? "listFiles" : req.method === "GET" || req.method === "HEAD" ? "readFiles" : req.method === "DELETE" && q.has("versionId") ? "deleteFiles" : "writeFiles";
  if (!key || !at || !key.buckets.includes(b) || !key.rights.includes(need)) { denied.push(`${need} ${b}`); return say(403, "<Error><Code>AccessDenied</Code><Message>no</Message></Error>"); }
  const vs = at.all.get(name) ?? [], top = vs[0]?.marker ? null : vs[0];
  if (q.has("list-type")) {
    const names = [...at.all.keys()].filter((n) => n.startsWith(q.get("prefix") ?? "") && at.all.get(n)[0] && !at.all.get(n)[0].marker && n > (q.get("continuation-token") ?? "")).sort(), page = names.slice(0, 4), more = names.length > 4;
    return say(200, `<R>${page.map((n) => { const v = at.all.get(n)[0]; return `<Contents><Key>${xml(n)}</Key><Size>${v.bytes.length}</Size><ETag>"${md5(v.bytes)}"</ETag><LastModified>${new Date(v.at).toISOString()}</LastModified></Contents>`; }).join("")}<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${xml(page.at(-1))}</NextContinuationToken>` : ""}</R>`);
  }
  if (q.has("versions")) {
    // (one to a page)
    const l = [...at.all].filter(([n]) => n.startsWith(q.get("prefix"))).sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([n, vs]) => vs.map((v) => ({ n, v }))), i = q.has("key-marker") ? l.findIndex((x) => x.n === q.get("key-marker") && x.v.id === q.get("version-id-marker")) + 1 : 0, x = l[i], more = i + 1 < l.length;
    return say(200, `<R>${x ? (x.v.marker ? `<DeleteMarker><Key>${xml(x.n)}</Key><VersionId>${x.v.id}</VersionId></DeleteMarker>` : `<Version><Key>${xml(x.n)}</Key><VersionId>${x.v.id}</VersionId></Version>`) : ""}<IsTruncated>${more}</IsTruncated>${more ? `<NextKeyMarker>${xml(x.n)}</NextKeyMarker><NextVersionIdMarker>${x.v.id}</NextVersionIdMarker>` : ""}</R>`);
  }
  if (req.method === "PUT") { if (sha(body) !== req.headers["x-amz-content-sha256"] || (req.headers["content-md5"] && Buffer.from(req.headers["content-md5"], "base64").toString("hex") !== md5(body))) return say(400, "<Error><Code>BadDigest</Code></Error>"); at.all.set(name, [{ id: `v${++ids}`, bytes: body, at: clock }, ...(at.stopped ? vs.filter((v) => v.id !== "null") : at.versions ? vs : [])]); if (at.stopped) at.all.get(name)[0].id = "null"; return say(200, "", { etag: `"${md5(body)}"` }); }
  if (req.method === "DELETE") {
    if (q.has("versionId")) { const v = vs.find((x) => x.id === q.get("versionId")); if (v && clock - v.at < at.lockMs) return say(403, "<Error><Code>AccessDenied</Code><Message>locked</Message></Error>"); const left = vs.filter((x) => x !== v); if (left.length) at.all.set(name, left); else at.all.delete(name); }
    else if (at.versions) at.all.set(name, [{ id: `v${++ids}`, marker: true, at: clock }, ...vs]); else at.all.delete(name);
    return say(204);
  }
  if (!top) return say(404, "<Error><Code>NoSuchKey</Code></Error>");
  res.writeHead(200, { etag: `"${md5(top.bytes)}"`, "last-modified": new Date(top.at).toUTCString(), "content-length": top.bytes.length }); res.end(req.method === "HEAD" ? undefined : top.bytes);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r)); after(() => { server.close(); server.closeAllConnections(); });
const door = (id, b, ...rights) => { keys[id] ??= { rights, buckets: [b] }; return { endpoint: `http://127.0.0.1:${server.address().port}`, bucket: b, accessKeyId: id, secretAccessKey: "made-up" }; };
const as = (b, all) => { for (const [k, v] of all) b.all.set(k, [{ id: `v${++ids}`, bytes: Buffer.from(v), at: clock }]); return b; };

const V = "v".repeat(25) + "a", ANN = sha("ann"), DAY = 24 * 3600_000;
const doors = () => ({
  cloud: door("site", "cloud", "readFiles", "listFiles"), share: door("site2", "share", "readFiles", "listFiles"), nights: door("site3", "nights", "readFiles", "listFiles"),
  copy: door("copier", "copy", "writeFiles", "listFiles"), records: door("copier2", "records", "writeFiles", "listFiles"),
  look: door("counts", "copy", "readFiles", "listFiles"), shelf: door("counts2", "records", "readFiles", "listFiles", "deleteFiles"), back: door("restore", "copy", "readFiles", "listFiles"), back2: door("restore2", "records", "readFiles", "listFiles"),
});
test("a night over S3, each program with its own key: copied, counted, put back, and opened with the recovery code alone", async () => {
  const s = site(), st = store(), ann = await person(s, ANN), k = doors(); await ann.volume(V); await ann.save(V, { "a.txt": "first", "b & <c>.txt": "ü", "": "" }); s.shared.set("a/x/ü & <1>", Buffer.from("shared"));
  await night(s, st, { files: s.buckets }); await writeStanding({ ask: async (qs) => qs.map((q) => s.share.prepare(q).all()), hash: async (x) => x, store: st, lock, db: s.db, signingKey: OURS.key, site: SITE });
  as(bucket("cloud"), s.files); as(bucket("share"), s.shared); as(bucket("nights"), st.at); bucket("copy"); bucket("records", true, 14 * DAY); const was = { [V]: { ...ann.volumes.get(V).files } };
  const r = await copyNight({ buckets: { cloud: siteBucket(k.cloud), share: siteBucket(k.share) }, nights: siteNights(k.nights), files: copyDoor(k.copy, false), records: copyDoor(k.records, false), lock, hash: { md5 }, shut: async () => false, mayHide: false, wait: async () => {} });
  assert.deepEqual([r.whole, r.without, r.missing, r.tell], [[V], [], [], []]);
  const c = await count({ files: filesDoor(k.look), records: shelfDoor(k.shelf), notes: {}, now: new Date(clock), remove: true }); assert.deepEqual([c.volumes, c.missing, c.alarm, c.removed], [1, [], [], []]);
  for (const b of ["cloud", "share", "nights"]) delete buckets[b];
  const dbs = new Map(), files = new Map();
  await putBack({ ...reader(recordsDoor(k.back2)), decrypt, files: filesDoor(k.back), md5, night: null, agree: async () => true, mark: async () => {}, into: { open: async (w) => { const db = w.startsWith("db:") ? database(w.slice(3)) : new DatabaseSync(":memory:"); dbs.set(w, db); return { run: (q, v = []) => void db.prepare(q).run(...v), all: (q) => db.prepare(q).all() }; }, close: async () => {}, file: async (_, n, b) => void files.set(n, Buffer.from(b)) } });
  assert.deepEqual(await openByCode({ db: dbs.get(`acct:${ANN}`), files }, ANN, ann.code, [V]), was); assert.equal(files.get("a/x/ü & <1>").toString(), "shared"); assert.deepEqual(denied, []);
});
test("what each key may not do is refused: reading or deleting by the copier, writing by the other two", async () => {
  const k = doors(); as(bucket("copy"), [["f", "x"]]); as(bucket("records", true, 14 * DAY), [["f", "x"]]); denied = [];
  await assert.rejects(filesDoor(k.copy).get("f", 9), /AccessDenied/); await assert.rejects(shelfDoor(k.records).remove("f"), /AccessDenied/); await assert.rejects(copyDoor(k.look, true).add("g", Buffer.from("x")), /AccessDenied/); await assert.rejects(copyDoor(k.shelf, true).keeps(), /AccessDenied/); await assert.rejects(copyDoor(k.back, true).add("g", Buffer.from("x")), /AccessDenied/);
  assert.deepEqual(denied, ["readFiles copy", "deleteFiles records", "writeFiles copy", "writeFiles records", "writeFiles copy"]); await assert.rejects(copyDoor(k.copy, false).hide("f"), /nothing may be hidden/); await assert.rejects(recordsDoor(k.back2).add("g", Buffer.from("x")), /writes nothing/);
});
test("hidden isn't deleted: the bytes stay; and a door that hasn't just seen the bucket keep versions hides nothing", async () => {
  const k = doors(); as(bucket("copy"), [["f", "x"], ["f2", "y"]]); const c = copyDoor(k.copy, true), names = []; await assert.rejects(c.hide("f"), /it isn't known that this bucket keeps versions/); assert.equal(await c.keeps(), true); await c.hide("f"); for await (const f of c.names("f")) names.push(f.name);
  assert.deepEqual(names, ["f2"]); assert.equal(buckets.copy.all.get("f")[1].bytes.toString(), "x"); assert.equal(await keepsVersions(k.copy), true); assert.equal(buckets.copy.all.get("try/versions").length, 4);
  // (a question that wasn't answered is a no)
  keys.copier.rights = ["listFiles"]; await assert.rejects(c.keeps(), /AccessDenied/); keys.copier.rights = ["writeFiles", "listFiles"]; await assert.rejects(c.hide("f2"), /it isn't known/); assert.equal(await c.keeps(), true);
  // (it stops keeping them: the versions of before are still there)
  buckets.copy.stopped = true; assert.equal(await c.keeps(), false); await assert.rejects(c.hide("f2"), /it isn't known/); assert.ok(buckets.copy.all.has("f2")); bucket("copy", false); assert.equal(await keepsVersions(k.copy), false);
});
test("an old night's file is removed by its one version, never while it is locked, and not if there are two", async () => {
  const k = doors(), b = as(bucket("records", true, 14 * DAY), [["n/1", "x"], ["n/11", "y"], ["n/2", "z"]]), s = shelfDoor(k.shelf); await assert.rejects(s.remove("n/1"), /locked/);
  clock += 15 * DAY; await s.remove("n/1"); assert.deepEqual([...b.all.keys()], ["n/11", "n/2"]); await copyDoor(k.records, true).add("n/2", Buffer.from("again")); await assert.rejects(s.remove("n/2"), /2 versions: a person must look/); const h = copyDoor(k.records, true); assert.ok(await h.keeps()); await h.hide("n/11"); await assert.rejects(s.remove("n/11"), /2 versions/); assert.equal(b.all.get("n/2").length, 2); await h.hide("n/3"); await assert.rejects(s.remove("n/3"), /a person must look/, "only a marker"); await assert.rejects(filesDoor({ ...k.back2 }).get("n/2", 3), /larger than it may be/);
});
