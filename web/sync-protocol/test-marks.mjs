// ci: web-sync.1 order=106 runner=bun
// A device's marks (marks.ts): the digest's bytes, the checks of a hello's marks, and what the reference server answers
// when its log goes back to older data.
//   bun web/sync-protocol/test-marks.mjs
import { ReferenceServer } from "./reference-server.ts";
import { EMPTY_LOG, MAX_MARKS, checkMarks, commonOf, nextDigest } from "./marks.ts";
import { createHash } from "node:crypto";

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  console.log((cond ? "ok   " : "FAIL ") + what);
  if (!cond) failures++;
}
const code = (f) => { try { f(); return "none"; } catch (e) { return e.code; } };

// ---- the digest: pinned (devices keep it), and computed here again without marks.ts's code
const entryDigest = (o) => nextDigest(EMPTY_LOG, o);
const plain = { seq: 7, device: "device-aaaa-0001", dseq: 3, t: 1790000000000, by: "person", op: "write", path: "/é.txt", kind: "file", fid: "0123456789abcdef", sha256: "a".repeat(64), size: 12, base: "b".repeat(64) };
const again = createHash("sha256").update("sagebrush sync mark 1\n\n" + JSON.stringify([7, "device-aaaa-0001", 3, 1790000000000, "person", "write", "/é.txt", null, "file", null, "0123456789abcdef", "a".repeat(64), 12, "b".repeat(64), null, null, null, null, null, null, null])).digest("hex");
ok(entryDigest(plain) === again, "the digest is SHA-256 of the fields in their order: " + entryDigest(plain));
ok(entryDigest(plain) === "42f987703fdc62cb2c0580e3d80e49a04f5477e80bee0374d86143557135ca75", "…and these bytes, for good");
ok(entryDigest(Object.fromEntries(Object.entries(plain).reverse())) === again && entryDigest({ ...plain, to: undefined }) === again, "…however the object was made");
const other = { seq: 8, device: "device-bbbb-0001", dseq: 4, t: 1790000000001, by: "agent:x", op: "create", path: "/f.txt", to: "/g", kind: "folder", ref: "r", fid: "f".repeat(16), sha256: "c".repeat(64), size: 13, base: "d".repeat(64), parent: "e".repeat(16), head: "h", adds: ["x"], releases: [{ address: "x", add: 1 }], chain_gen: "g", signer: "s", sig: "z" };
ok(Object.keys(other).every((k) => entryDigest({ ...plain, [k]: other[k] }) !== again), "…and any field changed changes it");
ok(entryDigest({ ...other, env: "AA==" }) === entryDigest(other), "…but a sealed op's envelope, which its signature covers");
ok(entryDigest({ ...other, releases: [{ add: 1, address: "x" }] }) === entryDigest(other), "a release's keys in any order: the same");

// ---- a hello's marks
const d = "0".repeat(64);
ok(checkMarks([]).length === 0 && checkMarks([{ seq: 9, digest: d }, { seq: 2, digest: d }]).length === 2, "marks from the newest: taken");
for (const [bad, what] of [[null, "null"], [{}, "an object"], [[null], "a null mark"], [[{ seq: 0, digest: d }], "seq 0"], [[{ seq: 1.5, digest: d }], "a fraction"], [[{ seq: 1, digest: d.toUpperCase() + "A" }], "a digest too long"], [[{ seq: 1, digest: 5 }], "a digest that's a number"], [[{ seq: 1, digest: d, x: 1 }], "a field more"], [[{ seq: 1, digest: d }, { seq: 1, digest: d }], "a seq twice"], [[{ seq: 1, digest: d }, { seq: 2, digest: d }], "oldest first"]]) ok(code(() => checkMarks(bad)) === "invalid", "refused: " + what);
ok(code(() => checkMarks(Array.from({ length: MAX_MARKS + 1 }, (_, i) => ({ seq: 100 - i, digest: d })))) === "limit" && checkMarks(Array.from({ length: MAX_MARKS }, (_, i) => ({ seq: 100 - i, digest: d }))).length === MAX_MARKS, "at most " + MAX_MARKS);
ok(nextDigest(again, other) === createHash("sha256").update("sagebrush sync mark 1\n" + again + "\n" + JSON.stringify([8, "device-bbbb-0001", 4, 1790000000001, "agent:x", "create", "/f.txt", "/g", "folder", "r", "f".repeat(16), "c".repeat(64), 13, "d".repeat(64), "e".repeat(16), "h", ["x"], [{ add: 1, address: "x" }], "g", "s", "z"])).digest("hex"), "the next entry's digest takes in the one before, and a sealed op's fields in their order");
/** The digest at each entry of a log, by seq */
const digests = (log) => { let d = EMPTY_LOG; return new Map(log.map((o) => [o.seq, (d = nextDigest(d, o))])); };
{
  const log = Array.from({ length: 50 }, (_, i) => ({ ...plain, seq: i + 1, dseq: i + 1 })), mine = digests(log);
  const marks = Array.from({ length: 40 }, (_, i) => ({ seq: 50 - i, digest: mine.get(50 - i) }));
  let looked = 0;
  const c = commonOf(marks, (s) => (looked++, mine.get(s)));
  ok(c === 50 && looked === 1, "a device in step costs one digest");
  let wrong = 0, most = 0;
  for (let same = 0; same <= 50; same++) {
    looked = 0;
    const got = commonOf(marks, (s) => (looked++, s <= same ? mine.get(s) : s % 3 ? "0".repeat(64) : undefined));
    if (got !== (same > 10 ? same : 0)) wrong++;
    most = Math.max(most, looked);
  }
  ok(wrong === 0 && most <= 7, "logs that part at any entry: the newest shared mark, or 0, in at most 7 looks: " + most);
  ok(commonOf([], () => again) === 0, "no marks: 0");
}

// ---- the reference server, its log going back
const server = new ReferenceServer(), device = "device-marks-0001";
const account = { hash: "f".repeat(64), state: "active", generation: 1, ops: [], docs: new Map(), devices: new Map() };
const entry = (seq, path, t) => ({ seq, device, dseq: seq, t, by: "person", op: "mkdir", path, kind: "folder" });
const hello = (extra = {}) => {
  const got = [];
  server.hello({ account, deliver: (m) => got.push(m), close() {} }, { t: "hello", v: 3, device, name: "t", index_after: 0, ...extra });
  return got.find((m) => m.t === "welcome");
};
for (let i = 1; i <= 6; i++) account.ops.push(entry(i, "/a" + i, 1000 + i));
const at = digests(account.ops), marks = [6, 4, 2].map((s) => ({ seq: s, digest: at.get(s) }));
ok(hello({ marks }).common === 6 && !("common" in hello()), "in step: its place; and nothing for a client without marks");
ok(hello({ marks: [], index_after: 5 }).place === at.get(5) && !("place" in hello({ marks: [] })) && !("place" in hello({ index_after: 5 })), "place: the digest at index_after, for a client that sent marks, if only an empty list");
account.ops.length = 5;
ok(hello({ marks }).common === 4, "a shorter log: the newest mark it still has");
account.ops.push(entry(6, "/b6", 2006), entry(7, "/b7", 2007), entry(8, "/b8", 2008));
ok(hello({ marks }).common === 4, "the log longer again, with other entries at the same seqs: noticed too");
// (the same change sent again after the server went back: the same entry at the same seq, on another log)
{
  const [base, old, retry] = [entry(1, "/base", 1), entry(2, "/old", 2), entry(3, "/retry", 3)];
  const before = digests([base, old, retry]);
  account.ops.splice(0, Infinity, base, entry(2, "/new", 9), retry, entry(4, "/more", 10));
  const w = hello({ marks: [3, 2, 1].map((s) => ({ seq: s, digest: before.get(s) })), index_after: 3 });
  ok(w.common === 1 && w.place !== before.get(3), "an entry that came back as it was, after another one: noticed: common " + w.common);
}
account.ops.length = 0;
ok(hello({ marks }).common === 0, "an empty log: 0");

console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: marks, ${count} checks`);
process.exit(failures ? 1 : 0);
