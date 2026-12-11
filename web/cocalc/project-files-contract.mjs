// The conformance suite for CoCalc's files client, connectProjectFiles (contract v1.5, Dec 10 2026: @cocalc/conat
// conat/files/sagebrush-client.ts): what Sagebrush's page relies on, over the client's interface only. It runs here
// against the stand-in (web/cocalc/test-conat-files.mjs), and against the real facade on CoCalc's staging with a real page token:
//
//   import { runProjectFilesContract } from "./project-files-contract.mjs";
//   await runProjectFilesContract({
//     connect: ({ write }) => connectProjectFiles({ connect_url, project_id, token: write ? rwToken : roToken }),
//     ok: (cond, msg, detail) => ...,       // records one check
//   });
//
// It works only inside one new folder at the project's top (`sagebrush-contract-<random>`), which it trashes and unlinks
// at the end, so a real project keeps nothing of it. It never passes onTokenNeeded (as Sagebrush's adapter doesn't).

const enc = new TextEncoder(), dec = new TextDecoder();
const codeOf = async (p) => { try { await p; return "no error"; } catch (e) { return e?.code ?? String(e); } };
const errOf = async (p) => { try { await p; return null; } catch (e) { return e; } };
const DECIMAL = /^[0-9]+$/;

/** Runs the suite. o: { connect ({write}) -> ProjectFiles, ok (cond, msg, detail?), root? (the test folder's name) }. */
export async function runProjectFilesContract({ connect, ok, root = `sagebrush-contract-${Math.random().toString(36).slice(2, 10)}` }) {
  const f = connect({ write: true });
  const P = (x) => `${root}/${x}`;
  try {
    ok(f.caps().write === true, "caps(): a read-write token says write: true");
    await f.mkdir(root);
    await f.mkdir(P("sub/deeper"));
    ok((await f.mkdir(P("sub"))) !== undefined, "mkdir: recursive, and an existing folder is fine");

    // (create, read, versions)
    const c = await f.create(P("a.txt"), enc.encode("one"));
    ok(typeof c.version === "string" && typeof c.sha256 === "string", "create: {version, sha256}", c);
    ok(await codeOf(f.create(P("a.txt"), enc.encode("x"))) === "EEXIST", "create on an existing path: EEXIST");
    const r = await f.read(P("a.txt"));
    ok(r.bytes instanceof Uint8Array && dec.decode(r.bytes) === "one" && r.version === c.version && r.sha256 === c.sha256, "read: {bytes, version, sha256}, as create answered", { version: r.version });
    ok(await codeOf(f.read(P("missing.txt"))) === "ENOENT", "read of a missing file: ENOENT");
    const [v1, v2] = await f.versions([P("a.txt"), P("missing.txt")]);
    ok(v1.path === P("a.txt") && v1.size === 3 && v1.version === c.version && DECIMAL.test(v1.mtime_ns) && DECIMAL.test(v1.ino), "versions: size, version, and mtime_ns and ino as decimal strings", v1);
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
    ok(x.ok === false && x.conflict.version === w.version && x.conflict.sha256 === w.sha256, "writeIfUnchanged with a stale sha: a conflict naming the file's version and sha", x);
    ok(dec.decode((await f.read(P("a.txt"))).bytes) === "two", "…and the conflict wrote nothing");
    const gone = await f.writeIfUnchanged(P("gone.txt"), enc.encode("x"), r.sha256);
    ok(gone.ok === false && gone.conflict.version === null && gone.conflict.sha256 === null, "writeIfUnchanged on a missing file: a conflict with null version and sha", gone);

    // (rename and trash with ifVersion)
    const rc = await f.rename(P("a.txt"), P("b.txt"), { ifVersion: c.version });
    ok(rc.ok === false && rc.conflict.version === w.version, "rename with a stale ifVersion: a conflict naming the current version, nothing moved", rc);
    ok((await f.rename(P("a.txt"), P("b.txt"), { ifVersion: w.version })).ok === true, "rename with the current ifVersion: ok");
    ok((await f.versions([P("a.txt")]))[0].missing === true && (await f.versions([P("b.txt")]))[0].version === w.version, "rename: the file is at its new path, its version kept");
    const tc = await f.trash(P("b.txt"), { ifVersion: c.version });
    ok(tc.ok === false && tc.conflict.version === w.version, "trash with a stale ifVersion: a conflict, nothing moved", tc);
    const t = await f.trash(P("b.txt"));
    ok(t.ok === true && typeof t.trashed_as === "string" && t.trashed_as.startsWith(".local/share/sagebrush/trash/"), "trash: ok, trashed_as under .local/share/sagebrush/trash/", t);

    // (path rules: EACCES)
    ok(await codeOf(f.read(".ssh/id_rsa")) === "EACCES", "a dot path outside .local/share/sagebrush/: EACCES");
    ok(await codeOf(f.read("../etc/passwd")) === "EACCES", "a path escaping home: EACCES");
    ok(await codeOf(f.unlink(P("sub"))) === "EACCES", "unlink outside the trash: EACCES");
    ok((await f.unlink(t.trashed_as)) !== undefined && (await f.versions([t.trashed_as]))[0].missing === true, "unlink under the trash: gone");

    // (a read-only token: writes refused READ_ONLY at once, never sent; reads answered)
    const ro = connect({ write: false });
    try {
      ok(ro.caps().write === false, "caps(): a read-only token says write: false");
      const e = await errOf(ro.create(P("ro.txt"), enc.encode("x")));
      ok(e?.code === "READ_ONLY", "read-only: create refused READ_ONLY", e?.code);
      for (const [name, call] of [["writeIfUnchanged", () => ro.writeIfUnchanged(P("sub/x"), enc.encode("x"), "0")], ["mkdir", () => ro.mkdir(P("ro"))],
        ["rename", () => ro.rename(P("sub"), P("sub2"))], ["trash", () => ro.trash(P("sub"))], ["unlink", () => ro.unlink(t.trashed_as)]])
        ok(await codeOf(call()) === "READ_ONLY", `read-only: ${name} refused READ_ONLY`);
      ok(Array.isArray((await ro.list(root)).entries), "read-only: list answered");
    } finally { ro.close(); }

    // (close(): every later call refused OFFLINE, sent false)
    const k = connect({ write: true });
    await k.list(root);
    k.close();
    const ke = await errOf(k.list(root));
    ok(ke?.code === "OFFLINE" && ke?.sent === false, "after close(): calls refused OFFLINE, sent false", { code: ke?.code, sent: ke?.sent });
    // (a definite answer from the facade says sent: true)
    const ne = await errOf(f.read(P("missing.txt")));
    ok(ne?.sent === true, "a facade's refusal (ENOENT) says sent: true", ne?.sent);
  } finally {
    // (the test folder trashed and unlinked; best effort)
    try { const tt = await f.trash(root); if (tt?.ok) await f.unlink(tt.trashed_as); } catch { /* (left for a person to remove) */ }
    f.close();
  }
}
