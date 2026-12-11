// The page-contract conformance suite for S2's file connection (plan v3.26 section 2.6): what Sagebrush's page relies
// on, called through the adapter (web/cocalc/fs-files.js makeConnect) over CoCalc's fs API surface. It runs here against
// the stand-in (web/cocalc/test-fs-files.mjs), and against a real project on CoCalc's staging with real page tokens:
//
//   import { makeConnect } from "./fs-files.js";
//   import { runProjectFilesContract } from "./project-files-contract.mjs";
//   const connect = makeConnect({ connectWire, fsCalls });   // web/cocalc/conat-wire.js
//   await runProjectFilesContract({
//     connect: ({ write }) => connect({ host: { connect_url }, token: () => (write ? rwToken : roToken), caps: () => ({ write }), projectId }),
//     ok: (cond, msg, detail) => ...,       // records one check
//   });
//
// It works only inside one NEW folder it makes (`sagebrush-contract-<random>`, at the project's top or under `parent`):
// it refuses to start if that name exists, and at the end it trashes and unlinks only that folder, so it never deletes
// anything it didn't create. Every connection it opens is closed, and a cleanup that fails is a failed check. It needs
// about 25 MB of the project's quota (one 20 MB file) for the time it runs.

const enc = new TextEncoder(), dec = new TextDecoder();
const codeOf = async (p) => { try { await p; return "no error"; } catch (e) { return e?.code ?? String(e); } };
const errOf = async (p) => { try { await p; return null; } catch (e) { return e; } };
const DECIMAL = /^[0-9]+$/;
const HEX64 = /^[0-9a-f]{64}$/;
const hexOf = async (bytes) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Runs the suite. o: { connect ({write}) -> the adapter's connection, ok (cond, msg, detail?), parent? (an existing
 *  folder to work under; default the project's top) }. */
export async function runProjectFilesContract({ connect, ok, parent = "", root: legacyParent }) {
  if (legacyParent !== undefined) parent = legacyParent; // (an older caller's `root` is only ever the parent)
  const name = `sagebrush-contract-${Math.random().toString(36).slice(2, 10)}`;
  const root = parent ? `${parent}/${name}` : name;
  const opened = [];
  const open = (o) => { const c = connect(o); opened.push(c); return c; };
  const f = open({ write: true });
  const P = (x) => `${root}/${x}`;
  let made = false;
  try {
    // (a fresh folder only: never one that exists, so cleanup can't remove anything the suite didn't make)
    if ((await f.list(parent)).entries.some((e) => e.name === name)) { ok(false, `the test folder ${root} already exists: not started`); return; }
    await f.mkdir(root);
    made = true;
    await f.mkdir(P("sub/deeper"));
    ok((await f.mkdir(P("sub"))) !== undefined, "mkdir: recursive, and an existing folder is fine");

    // (create, read, versions)
    const c = await f.create(P("a.txt"), enc.encode("one"));
    ok(typeof c.version === "string" && typeof c.sha256 === "string", "create: {version, sha256}", c);
    ok(await codeOf(f.create(P("a.txt"), enc.encode("x"))) === "EEXIST", "create on an existing path (other bytes): EEXIST");
    const again = await f.create(P("a.txt"), enc.encode("one")).catch((e) => ({ error: e?.code ?? String(e) }));
    ok(again.sha256 === c.sha256, "create again with the same bytes (a lost answer's retry): success, not EEXIST", again);
    const r = await f.read(P("a.txt"));
    ok(r.bytes instanceof Uint8Array && dec.decode(r.bytes) === "one" && r.version === c.version && r.sha256 === c.sha256, "read: {bytes, version, sha256}, as create answered", { version: r.version });
    ok(await codeOf(f.read(P("missing.txt"))) === "ENOENT", "read of a missing file: ENOENT");
    const [v1, v2] = await f.versions([P("a.txt"), P("missing.txt")]);
    ok(v1.path === P("a.txt") && v1.size === 3 && v1.version === c.version && typeof v1.mtime_ns === "string" && typeof v1.ino === "string" && DECIMAL.test(v1.mtime_ns) && DECIMAL.test(v1.ino), "versions: size, version, and mtime_ns and ino as decimal strings (strings, not numbers)", v1);
    ok(HEX64.test(c.sha256) && c.sha256 === await hexOf(enc.encode("one")), "sha256: the lowercase hex SHA-256 of the bytes", c.sha256);

    // (no size cap: 20 MB round-trips, its sha256 the bytes' own)
    const big = new Uint8Array(20 * 1024 * 1024);
    for (let i = 0; i < big.length; i += 4096) big[i] = i % 251;
    const bigc = await f.create(P("big.bin"), big);
    const bigr = await f.read(P("big.bin"));
    ok(bigr.bytes.length === big.length && bigr.sha256 === bigc.sha256 && bigc.sha256 === await hexOf(big), "a 20 MB file round-trips (no size cap)", bigr.bytes.length);

    // (bytes are bytes: a binary file round-trips exactly)
    const bin = new Uint8Array([128, 255, 0]);
    const bc = await f.create(P("bin.dat"), bin);
    const br = await f.read(P("bin.dat"));
    ok(br.bytes.length === 3 && br.bytes[0] === 128 && br.bytes[1] === 255 && br.bytes[2] === 0 && br.sha256 === bc.sha256 && bc.sha256 === await hexOf(bin), "a binary file [128, 255, 0] round-trips exactly, its sha256 the bytes' own", Array.from(br.bytes));
    ok(v2.path === P("missing.txt") && v2.missing === true, "versions: a missing path is {path, missing: true}", v2);
    // (v1.5.1: more than 64 paths is one answer in input order; the client batches the calls)
    const many = Array.from({ length: 130 }, (_, i) => (i === 77 ? P("a.txt") : P(`none-${i}.txt`)));
    const vs = await f.versions(many);
    ok(vs.length === 130 && vs.every((v, i) => v.path === many[i]) && vs[77].missing !== true && vs[0].missing === true, "versions: 130 paths answer 130 entries, in input order", vs.length);

    // (list)
    const l = await f.list(root);
    const a = l.entries.find((e) => e.name === "a.txt"), s = l.entries.find((e) => e.name === "sub");
    ok(a && a.isDir === false && a.isSymlink === false && a.size === 3 && a.version === c.version, "list: a file's entry {name, isDir, isSymlink, size, version}", a);
    ok(s && s.isDir === true && typeof s.version === "string", "list: a folder's entry", s);
    ok(await codeOf(f.list(P("nope"))) === "ENOENT", "list of a missing folder: ENOENT");

    // (writeIfUnchanged: ok, then a conflict against the old sha, which writes nothing)
    const w = await f.writeIfUnchanged(P("a.txt"), enc.encode("two"), r.sha256);
    ok(w.ok === true && typeof w.version === "string" && w.version !== c.version && w.sha256 !== r.sha256, "writeIfUnchanged with the current sha: ok, a new version and sha", w);
    const x = await f.writeIfUnchanged(P("a.txt"), enc.encode("three"), r.sha256);
    ok(x.ok === false && x.conflict.version === w.version && x.conflict.sha256 === null, "writeIfUnchanged with a stale sha (ETAG_MISMATCH): a conflict naming the file's version", x);
    ok(dec.decode((await f.read(P("a.txt"))).bytes) === "two", "…and the conflict wrote nothing");
    const gone = await f.writeIfUnchanged(P("gone.txt"), enc.encode("x"), r.sha256);
    ok(gone.ok === false && gone.conflict.version === null && gone.conflict.sha256 === null, "writeIfUnchanged on a missing file: a conflict with null version and sha", gone);
    // (two writes from one base at once: exactly one wins, the other conflicts)
    const base = (await f.read(P("a.txt"))).sha256;
    const both = await Promise.all([f.writeIfUnchanged(P("a.txt"), enc.encode("left"), base), f.writeIfUnchanged(P("a.txt"), enc.encode("right"), base)]);
    const won = both.filter((x) => x.ok === true);
    ok(won.length === 1 && both.some((x) => x.ok === false), "two concurrent writes from one base: one ok, one conflict", both.map((x) => x.ok));
    const after = dec.decode((await f.read(P("a.txt"))).bytes);
    const winner = after;
    const back = await f.writeIfUnchanged(P("a.txt"), enc.encode("two"), (await f.read(P("a.txt"))).sha256);
    ok((winner === "left" || winner === "right") && back.ok === true, "…the file holds the winner's bytes", winner);
    const w2 = back;

    // (rename and trash with ifVersion)
    const rc = await f.rename(P("a.txt"), P("b.txt"), { ifVersion: c.version });
    ok(rc.ok === false && rc.conflict.version === w2.version, "rename with a stale ifVersion: a conflict naming the current version, nothing moved", rc);
    ok((await f.rename(P("a.txt"), P("b.txt"), { ifVersion: w2.version })).ok === true, "rename with the current ifVersion: ok");
    ok((await f.versions([P("a.txt")]))[0].missing === true && (await f.versions([P("b.txt")]))[0].version === w2.version, "rename: the file is at its new path, its version kept");
    // (a conditional rename or trash whose source is gone: a conflict with a null version, not ENOENT)
    const rg = await f.rename(P("a.txt"), P("c.txt"), { ifVersion: c.version });
    ok(rg.ok === false && rg.conflict.version === null, "rename with ifVersion of a gone source: a conflict, version null", rg);
    const tg = await f.trash(P("a.txt"), { ifVersion: c.version });
    ok(tg.ok === false && tg.conflict.version === null, "trash with ifVersion of a gone source: a conflict, version null", tg);
    // (a folder never moves into itself; the tree stays)
    await f.mkdir(P("tree/inner"));
    await f.create(P("tree/inner/item"), enc.encode("i"));
    const into = await errOf(f.rename(P("tree"), P("tree/inner/new")));
    ok(into?.code === "EACCES" && (await f.versions([P("tree/inner/item")]))[0].missing !== true && (await f.list(root)).entries.some((e) => e.name === "tree"), "rename of a folder into itself: refused EACCES, the tree intact", into?.code);
    const tc = await f.trash(P("b.txt"), { ifVersion: c.version });
    ok(tc.ok === false && tc.conflict.version === w2.version, "trash with a stale ifVersion: a conflict, nothing moved", tc);
    const t = await f.trash(P("b.txt"), { ifVersion: w2.version });
    ok(t.ok === true && typeof t.trashed_as === "string" && t.trashed_as.startsWith(".local/share/sagebrush/trash/"), "trash with the current ifVersion: ok, trashed_as under .local/share/sagebrush/trash/", t);
    ok((await f.versions([P("b.txt")]))[0].missing === true && (await f.versions([t.trashed_as]))[0].missing !== true, "…the source gone, the file in the trash", t.trashed_as);
    // (two trashed files of one name: both kept, under different names, neither overwritten)
    await f.create(P("sub/b.txt"), enc.encode("second"));
    const t2 = await f.trash(P("sub/b.txt"));
    ok(t2.ok === true && t2.trashed_as !== t.trashed_as && dec.decode((await f.read(t.trashed_as)).bytes) === "two" && dec.decode((await f.read(t2.trashed_as)).bytes) === "second", "trash of a second file with the same name: a new trash name, the first kept", [t.trashed_as, t2.trashed_as]);
    await f.unlink(t2.trashed_as);

    // (dot entries: never listed at the project's top)
    ok((await f.list("")).entries.every((e) => !e.name.startsWith(".")), "list of the project's top: no dot entries");

    // (path rules: EACCES)
    ok(await codeOf(f.read(".ssh/id_rsa")) === "EACCES", "a dot path outside .local/share/sagebrush/: EACCES");
    ok(await codeOf(f.read("../etc/passwd")) === "EACCES", "a path escaping home: EACCES");
    ok(await codeOf(f.unlink(P("sub"))) === "EACCES", "unlink outside the trash: EACCES");
    ok((await f.unlink(t.trashed_as)) !== undefined && (await f.versions([t.trashed_as]))[0].missing === true, "unlink under the trash: gone");

    // (a read-only token: writes refused READ_ONLY at once, never sent; reads answered)
    const ro = open({ write: false });
    for (const [verb, call] of [["create", () => ro.create(P("ro.txt"), enc.encode("x"))], ["writeIfUnchanged", () => ro.writeIfUnchanged(P("sub/x"), enc.encode("x"), "0")], ["mkdir", () => ro.mkdir(P("ro"))],
      ["rename", () => ro.rename(P("sub"), P("sub2"))], ["trash", () => ro.trash(P("sub"))], ["unlink", () => ro.unlink(t.trashed_as)]]) {
      const e = await errOf(call());
      ok(e?.code === "READ_ONLY" && e?.sent === false, `read-only: ${verb} refused READ_ONLY at once, sent false`, { code: e?.code, sent: e?.sent });
    }
    ok(Array.isArray((await ro.list(root)).entries), "read-only: list answered");

    // (close(): every later call refused OFFLINE, sent false)
    const k = open({ write: true });
    await k.list(root);
    k.close();
    const ke = await errOf(k.list(root));
    ok(ke?.code === "OFFLINE" && ke?.sent === false, "after close(): calls refused OFFLINE, sent false", { code: ke?.code, sent: ke?.sent });
    // (a definite answer from the host says sent: true)
    const ne = await errOf(f.read(P("missing.txt")));
    ok(ne?.sent === true, "the host's refusal (ENOENT) says sent: true", ne?.sent);
  } finally {
    // (only the folder this run made: trashed, then unlinked; a failure is a failed check, the folder named)
    if (made) {
      let cleaned = false, why;
      try {
        const tt = await f.trash(root);
        if (tt?.ok) { await f.unlink(tt.trashed_as); cleaned = (await f.versions([tt.trashed_as]))[0]?.missing === true; } else why = "trash conflict";
      } catch (e) { why = e?.code ?? String(e); }
      ok(cleaned, `cleanup: the test folder ${root} removed`, why);
    }
    for (const c of opened) { try { c.close(); } catch { /* (closed already) */ } }
  }
}
