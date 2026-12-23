// ci: web-sync.1 order=106 runner=bun
// A device's marks (marks.ts): the digest's bytes, the checks of a hello's marks, and what the reference server answers
// when its log goes back to older data.
//   bun web/sync-protocol/test-marks.mjs
import { ReferenceServer } from "./reference-server.ts";
import { MAX_MARKS, checkMarks, commonOf, entryDigest } from "./marks.ts";
import { createHash } from "node:crypto";

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  console.log((cond ? "ok   " : "FAIL ") + what);
  if (!cond) failures++;
}
const code = (f) => { try { f(); return "none"; } catch (e) { return e.code; } };

// ---- the digest: pinned (devices keep it), and computed here again without marks.ts's code
const plain = { seq: 7, device: "device-aaaa-0001", dseq: 3, t: 1790000000000, by: "person", op: "write", path: "/é.txt", kind: "file", fid: "0123456789abcdef", sha256: "a".repeat(64), size: 12, base: "b".repeat(64) };
const again = createHash("sha256").update("sagebrush sync mark 1\n" + JSON.stringify([7, "device-aaaa-0001", 3, 1790000000000, "person", "write", "/é.txt", null, "file", null, "0123456789abcdef", "a".repeat(64), 12, "b".repeat(64), null, null, null, null, null, null, null])).digest("hex");
ok(entryDigest(plain) === again, "the digest is SHA-256 of the fields in their order: " + entryDigest(plain));
ok(entryDigest(plain) === "24780cb34e0578405c2814c3f58522a839083997b52b0e28602ee3b27096856e", "…and these bytes, for good");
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
{
  let looked = 0;
  const log = Array.from({ length: 50 }, (_, i) => ({ ...plain, seq: i + 1, dseq: i + 1 }));
  const c = commonOf([50, 48, 40].map((s) => ({ seq: s, digest: entryDigest(log[s - 1]) })), (s) => (looked++, log[s - 1]));
  ok(c === 50 && looked === 1, "a device in step costs one entry read");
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
const marks = [6, 4, 2].map((s) => ({ seq: s, digest: entryDigest(account.ops[s - 1]) }));
ok(hello({ marks }).common === 6 && !("common" in hello()), "in step: its place; and nothing for a client without marks");
account.ops.length = 5;
ok(hello({ marks }).common === 4, "a shorter log: the newest mark it still has");
account.ops.push(entry(6, "/b6", 2006), entry(7, "/b7", 2007), entry(8, "/b8", 2008));
ok(hello({ marks }).common === 4, "the log longer again, with other entries at the same seqs: noticed too");
account.ops.length = 0;
ok(hello({ marks }).common === 0, "an empty log: 0");

console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: marks, ${count} checks`);
process.exit(failures ? 1 : 0);
