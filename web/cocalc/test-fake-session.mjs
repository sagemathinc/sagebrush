// ci: web-runner order=471 runner=bun
// The S2 contract's fake (web/cocalc/fake-session.js) behaves as the contract says, so a lane's tests against it mean
// something; and errors.js maps the services' refusals (C2's {code: 429, retry_after_ms}) to the contract's codes.
import { fakeSession, segmentsOf, TRASH, VERSIONS_MAX } from "./fake-session.js";
import { contractError, DEFAULT_RETRY_MS, RETRY_MAX_MS } from "./errors.js";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail) : "")); if (!c) failures++; };
const code = async (p) => { try { await p; return "no error"; } catch (e) { return e.code; } };
const enc = new TextEncoder(), dec = new TextDecoder();

{
  const f = fakeSession({ files: { "hw/lab1.ipynb": "v1", "data.csv": "a,b" } });
  const r = await f.files.read("hw/lab1.ipynb");
  ok(dec.decode(r.bytes) === "v1" && /^[0-9a-f]{64}$/.test(r.sha256) && typeof r.version === "string", "read: bytes, version, sha256");
  const [v, m] = await f.files.versions(["hw/lab1.ipynb", "nope.txt"]);
  ok(v.path === "hw/lab1.ipynb" && v.size === 2 && typeof v.mtime_ns === "string" && Number.isInteger(v.ino) && m.missing === true, "versions: size, mtime_ns, ino; a missing path is {missing: true}", [v, m]);
  ok(await code(f.files.versions(Array(VERSIONS_MAX + 1).fill("data.csv"))) === "BAD_PATH", "versions: at most 64 paths");
  // (compare-and-set by sha256: a stale base is CONFLICT with the current version, and nothing is written)
  const w = await f.files.writeIfUnchanged("hw/lab1.ipynb", enc.encode("v2"), r.sha256);
  ok(w.version !== r.version, "writeIfUnchanged: a new version");
  let c = null;
  try { await f.files.writeIfUnchanged("hw/lab1.ipynb", enc.encode("v3"), r.sha256); } catch (e) { c = e; }
  ok(c?.code === "CONFLICT" && c.version === w.version && dec.decode(f.disk.get("hw/lab1.ipynb").bytes) === "v2", "a stale base: CONFLICT with the current version, nothing written", c);
  // (another writer's change, as a test makes it, is a new version the page sees)
  f.touch("hw/lab1.ipynb", "outside");
  const [v2] = await f.files.versions(["hw/lab1.ipynb"]);
  ok(v2.mtime_ns !== v.mtime_ns && v2.ino === v.ino, "touch: another writer's change keeps the file's ino, a new mtime");
  ok(await code(f.files.create("data.csv", enc.encode("x"))) === "EEXIST", "create: an existing file is EEXIST");
  ok(await code(f.files.create("new/x.txt", enc.encode("x"))) === "NOT_FOUND", "create: no parent folders are made");
  await f.files.mkdir("new/deep");
  await f.files.mkdir("new/deep"); // (recursive; an existing folder is fine)
  await f.files.create("new/deep/x.txt", enc.encode("x"));
  const top = await f.files.list("");
  ok(JSON.stringify(top.map((e) => [e.name, e.isDir])) === '[["data.csv",false],["hw",true],["new",true]]', "list: the top, folders and files, sorted", top);
  ok(await code(f.files.list("nowhere")) === "NOT_FOUND", "list: a missing folder is NOT_FOUND");
}
{
  // (paths as the facade takes them: relative, real segments; dot-paths refused except on the way to the app's own)
  for (const p of ["/abs", "a//b", "a/../b", "./a", "a/", "", "a\0b"]) {
    let e = null; try { segmentsOf(p); } catch (x) { e = x.code; }
    ok(e === "BAD_PATH", `path ${JSON.stringify(p)}: BAD_PATH`, e);
  }
  let e = null; try { segmentsOf(".ssh/id"); } catch (x) { e = x.code; }
  ok(e === "NOT_FOUND", "a dot-path is NOT_FOUND (refused as absent)", e);
  for (const p of [".local", ".local/share/sagebrush", ".local/share/sagebrush/trash/x"]) { let ex = null; try { segmentsOf(p); } catch (x) { ex = x.code; } ok(ex === null, `${p}: allowed`, ex); }
  const f = fakeSession({ files: { ".hidden": "h", "a.txt": "a" } });
  ok(JSON.stringify((await f.files.list("")).map((x) => x.name)) === '["a.txt"]', "list: dot entries aren't listed");
}
{
  const f = fakeSession({ files: { "a.txt": "one", "d/b.txt": "two" } });
  const t1 = await f.files.trash("a.txt");
  f.touch("a.txt", "again");
  const t2 = await f.files.trash("a.txt");
  ok(t1.trashedAs === `${TRASH}a.txt` && t2.trashedAs === `${TRASH}a.txt (1)`, "trash: the name it moved to; a second of the same name doesn't collide", [t1, t2]);
  await f.files.rename(t1.trashedAs, "a.txt");
  ok(dec.decode((await f.files.read("a.txt")).bytes) === "one", "restore: rename back from trashedAs");
  const td = await f.files.trash("d");
  ok((await f.files.list(TRASH.slice(0, -1))).some((x) => x.name === "d" && x.isDir), "a folder trashed is one entry in the trash");
  ok(await code(f.files.unlink("a.txt")) === "BAD_PATH", "unlink outside the trash: refused");
  await f.files.unlink(td.trashedAs);
  ok(!f.disk.has(`${TRASH}d/b.txt`) && await code(f.files.list(td.trashedAs)) === "NOT_FOUND", "unlink in the trash: a folder, recursively");
}
{
  // (the fake's controls: injected failures, events, sign-out, a read-only project)
  const f = fakeSession({ files: { "a.txt": "a" } });
  f.fail("RATE_LIMITED", { times: 2, retryMs: 1000, verbs: ["read"] });
  let e1 = null; try { await f.files.read("a.txt"); } catch (e) { e1 = e; }
  ok(e1?.code === "RATE_LIMITED" && e1.retryMs === 1000, "fail: the next call throws the code, with retryMs", e1);
  ok(await code(f.files.versions(["a.txt"])) === "no error", "fail: only the verbs named");
  await code(f.files.read("a.txt"));
  ok(await code(f.files.read("a.txt")) === "no error" && f.calls.read === 3, "fail: then calls succeed; calls counted");
  const seen = [];
  const off = f.session.on("placementChanged", (r) => seen.push(r));
  f.setPlacement("placement-2");
  off();
  f.setPlacement("placement-3");
  ok(JSON.stringify(seen) === '["placement-2"]' && f.session.placementRevision() === "placement-3", "events: on() returns its off; placementRevision follows");
  ok(f.session.cocalcUrl("hw/lab 1.ipynb").endsWith("/files/hw/lab%201.ipynb"), "cocalcUrl: the path, encoded per segment");
  await f.session.signOut();
  ok(await code(f.files.read("a.txt")) === "AUTH_LAPSED", "after signOut: AUTH_LAPSED");
  const ro = fakeSession({ files: { "a.txt": "a" }, write: false });
  ok(ro.session.caps.write === false && await code(ro.files.create("b.txt", enc.encode("b"))) === "PROJECT_NOT_RESIDENT", "a read-only project: caps.write false, writes refused");
}
{
  // (errors.js: the services' refusals as the contract's codes; a backoff always has a wait)
  const c429 = contractError({ code: 429, retry_after_ms: 1500 });
  ok(c429.code === "RATE_LIMITED" && c429.retryMs === 1500, "C2's {code: 429, retry_after_ms} is RATE_LIMITED with retryMs", c429);
  ok(contractError({ code: 503 }).retryMs === DEFAULT_RETRY_MS, "the host-wide 503 with no wait given: the default wait, never 0");
  ok(contractError({ code: 429, retry_after_ms: 10 ** 9 }).retryMs === RETRY_MAX_MS, "a wait is capped");
  ok(contractError({ code: 429, retry_after_ms: 0 }).retryMs === contractError({ code: 429 }).retryMs && contractError({ code: 429 }).retryMs > 0, "a wait of 0 is the default wait, never none (#22267)");
  ok(contractError({ code: "CONFLICT", version: "v9" }).version === "v9" && contractError({ code: "ENOENT" }).code === "NOT_FOUND" && contractError({ code: "ENOSPC" }).code === "DISK_FULL", "named codes and POSIX names map");
  ok(contractError({ code: 401 }).code === "AUTH_LAPSED" && contractError(new TypeError("fetch failed")).code === "OFFLINE", "401 is AUTH_LAPSED; anything unknown is OFFLINE");
}

{
  // (Codex at 9bccc060) H1: of two writes from one base, exactly one lands; a touch between read and write is a conflict
  const f = fakeSession({ files: { "a.txt": "v1" } });
  const r = await f.files.read("a.txt");
  const both = await Promise.allSettled([f.files.writeIfUnchanged("a.txt", enc.encode("x"), r.sha256), f.files.writeIfUnchanged("a.txt", enc.encode("y"), r.sha256)]);
  ok(both.filter((x) => x.status === "fulfilled").length === 1 && both.find((x) => x.status === "rejected")?.reason?.code === "CONFLICT", "H1: two writes from one base: exactly one lands, the other is CONFLICT", both.map((x) => x.status));
  const r2 = await f.files.read("a.txt");
  const w = f.files.writeIfUnchanged("a.txt", enc.encode("mine"), r2.sha256);
  f.touch("a.txt", "theirs");
  ok(await code(w) === "CONFLICT" && dec.decode(f.disk.get("a.txt").bytes) === "theirs", "H1: another writer's change while the write is in flight: CONFLICT, theirs kept");
  // (Codex at c2b8e902) H1 again: a change back to the same bytes is still the base's sha (the write lands); bytes edited
  // in place while the write is in flight are a change (CONFLICT, the edit kept); a conflict carries the version of what
  // is there now
  {
    const g = fakeSession({ files: { a: "base" } });
    const base = (await g.files.read("a")).sha256;
    const w1 = g.files.writeIfUnchanged("a", enc.encode("mine"), base);
    g.touch("a", "base");
    ok(await code(w1) === "no error" && dec.decode(g.disk.get("a").bytes) === "mine", "H1: another writer rewrites the same bytes while the write is in flight: the write lands (same sha)");
    const base2 = (await g.files.read("a")).sha256;
    const w2 = g.files.writeIfUnchanged("a", enc.encode("again"), base2);
    g.disk.get("a").bytes.set(enc.encode("edit")); // (the same array, edited in place)
    ok(await code(w2) === "CONFLICT" && dec.decode(g.disk.get("a").bytes) === "edit", "H1: the file's bytes edited in place while the write is in flight: CONFLICT, the edit kept");
    const base3 = (await g.files.read("a")).sha256;
    const w3 = g.files.writeIfUnchanged("a", enc.encode("late"), base3);
    const outside = g.touch("a", "outside");
    const e3 = await w3.catch((e) => e);
    const [now] = await g.files.versions(["a"]);
    ok(e3?.code === "CONFLICT" && e3.version === `${outside.bytes.length}-${outside.mtime_ns}-${outside.ino}` && now.mtime_ns === String(outside.mtime_ns), "H1: the conflict carries the version of the outside writer's file", e3?.version);
  }
  // H2: no folder beneath a file
  ok(await code(f.files.mkdir("a.txt/sub")) === "BAD_PATH" && await code(f.files.create("a.txt/sub/x", enc.encode("x"))) === "NOT_FOUND", "H2: mkdir beneath a file is refused, and nothing can be created there");
  {
    const g = fakeSession({ files: { "root/file": "kept" } });
    ok(await code(g.files.mkdir("root/file/sub/leaf")) === "BAD_PATH" && await code(g.files.list("root/file/sub")) === "NOT_FOUND" && await code(g.files.list("root/file")) === "NOT_FOUND" && dec.decode(g.disk.get("root/file").bytes) === "kept", "H2: a file two levels above refuses too, and no folder is made");
  }
  // H3: no folder renamed into itself
  await f.files.mkdir("d/e");
  ok(await code(f.files.rename("d", "d/e/d2")) === "BAD_PATH" && await code(f.files.rename("d", "d")) === "BAD_PATH" && (await f.files.list("")).some((x) => x.name === "d"), "H3: a folder renamed into itself (or onto itself) is refused, and stays listed");
}

// ---- the contract's follow-ups (CoCalc's wire contract v1, Dec 7 2026): ifVersion, symlinks, versions' version, re-auth
{
  const f = fakeSession({ files: { "a.txt": "1", "d/b.txt": "2" } });
  const [va] = await f.files.versions(["a.txt"]);
  const listed = (await f.files.list("")).find((x) => x.name === "a.txt");
  ok(va.version === listed.version && listed.isSymlink === false, "versions: each entry's version is list's version; list says isSymlink");
  f.touch("a.txt", "changed");
  const c = await f.files.trash("a.txt", { ifVersion: va.version }).catch((e) => e);
  ok(c.code === "CONFLICT" && c.version !== va.version && f.disk.has("a.txt"), "trash {ifVersion}, changed meanwhile: CONFLICT with the current version, nothing moved", c);
  const [vb] = await f.files.versions(["a.txt"]);
  ok((await f.files.trash("a.txt", { ifVersion: vb.version })).trashedAs === `${TRASH}a.txt`, "trash {ifVersion} unchanged: trashed");
  const [vd] = await f.files.versions(["d/b.txt"]);
  f.touch("d/b.txt", "again");
  ok(await code(f.files.rename("d/b.txt", "d/c.txt", { ifVersion: vd.version })) === "CONFLICT" && f.disk.has("d/b.txt"), "rename {ifVersion}, changed meanwhile: CONFLICT, nothing moved");
  const gone = await f.files.rename("d/nope.txt", "d/c.txt", { ifVersion: "x" }).catch((e) => e);
  ok(gone.code === "CONFLICT" && gone.version === null, "rename {ifVersion} of a path that is gone: CONFLICT, version null", gone);
  ok(await code(f.files.rename("d/nope.txt", "d/c.txt")) === "NOT_FOUND", "rename of a missing path without ifVersion: NOT_FOUND");
  const dv = (await f.files.list("")).find((x) => x.name === "d").version;
  ok(await code(f.files.rename("d", "e", { ifVersion: dv })) === "no error" && (await f.files.list("")).find((x) => x.name === "e")?.version === dv, "rename {ifVersion} of a folder at its version: moved, its version kept");
  f.touch("link.txt", "x"); f.symlink("link.txt");
  ok((await f.files.list("")).find((x) => x.name === "link.txt").isSymlink === true, "a symlink is listed isSymlink");
  ok(await code(f.files.read("link.txt")) === "SYMLINK" && await code(f.files.writeIfUnchanged("link.txt", enc.encode("y"), "s")) === "SYMLINK" && await code(f.files.trash("link.txt")) === "SYMLINK", "read, write and trash of a symlink: SYMLINK");
  ok(contractError({ code: "SYMLINK" }).code === "SYMLINK", "errors.js: SYMLINK is the contract's SYMLINK");
}
{
  // (Codex round 1: removals and folder replacements under ifVersion; symlink identity)
  const f = fakeSession({ files: { "old/x.txt": "1", "keep.txt": "k" } });
  const [vk] = await f.files.versions(["keep.txt"]);
  await f.files.trash("keep.txt");
  const t = await f.files.trash("keep.txt", { ifVersion: vk.version }).catch((e) => e);
  ok(t.code === "CONFLICT" && t.version === null, "trash {ifVersion} of a file since removed: CONFLICT, version null", t);
  const vOld = (await f.files.list("")).find((x) => x.name === "old").version;
  await f.files.trash("old");
  await f.files.mkdir("old");
  const vNew = (await f.files.list("")).find((x) => x.name === "old").version;
  const r = await f.files.trash("old", { ifVersion: vOld }).catch((e) => e);
  ok(vNew !== vOld && r.code === "CONFLICT" && r.version === vNew && (await f.files.list("")).some((x) => x.name === "old"), "a folder replaced by another at the same path: the old version is a CONFLICT, nothing trashed", r);
  // (a folder that is a symlink: no write through it)
  await f.files.mkdir("lnk"); f.symlink("lnk");
  ok(await code(f.files.create("lnk/a.txt", enc.encode("x"))) === "SYMLINK" && await code(f.files.mkdir("lnk/sub")) === "SYMLINK", "create and mkdir beneath a symlinked folder: SYMLINK");
  f.touch("src.txt", "s");
  ok(await code(f.files.rename("src.txt", "lnk/src.txt")) === "SYMLINK", "rename into a symlinked folder: SYMLINK");
  // (a folder holding a link moves with it; the link stays a link at its new path, and the old path is gone)
  await f.files.mkdir("box"); f.touch("box/l", "t"); f.symlink("box/l");
  await f.files.rename("box", "box2");
  const listed = await f.files.list("box2");
  ok(listed.find((x) => x.name === "l")?.isSymlink === true && await code(f.files.read("box2/l")) === "SYMLINK" && await code(f.files.read("box/l")) === "NOT_FOUND", "moving a folder that holds a link: the link moves and stays a link");
  // (a link registered on its own is listed)
  f.symlink("solo");
  ok((await f.files.list("")).find((x) => x.name === "solo")?.isSymlink === true, "a link registered on its own is listed, isSymlink");
}
{
  // (Codex final round, backlog: a stale rename reports CONFLICT before EEXIST; a symlinked trash refuses)
  const f = fakeSession({ files: { "a.txt": "1", "b.txt": "2" } });
  const [va] = await f.files.versions(["a.txt"]);
  await f.files.trash("a.txt");
  const e = await f.files.rename("a.txt", "b.txt", { ifVersion: va.version }).catch((x) => x);
  ok(e.code === "CONFLICT" && e.version === null, "rename with a stale ifVersion onto an occupied name: CONFLICT (null), not EEXIST", e);
  f.symlink(TRASH.slice(0, -1));
  ok(await code(f.files.trash("b.txt")) === "SYMLINK" && f.disk.has("b.txt"), "trash into a symlinked trash folder: SYMLINK, the file left in place");
}
{
  // (errors.js: a bare number or string is the code)
  ok(contractError(401).code === "AUTH_LAPSED" && contractError("AUTH_LAPSED").code === "AUTH_LAPSED" && contractError("ENOENT").code === "NOT_FOUND" && contractError(429).code === "RATE_LIMITED", "errors.js: bare 401, \"AUTH_LAPSED\", \"ENOENT\", 429 map as their wrapped forms");
}
{
  const f = fakeSession({ files: { "a.txt": "1" } });
  const lapses = [], back = [];
  f.session.on("authLapse", (x) => lapses.push(x)); f.session.on("reconnected", () => back.push(1));
  f.lapse("SID_DEAD");
  ok(lapses[0]?.reason === "SID_DEAD" && f.session.lapsed && f.session.lapseReason === "SID_DEAD", "lapse: authLapse with its reason; lapsed");
  const e = await f.files.read("a.txt").catch((x) => x);
  ok(e.code === "AUTH_LAPSED" && e.reason === "SID_DEAD", "lapsed: calls refuse AUTH_LAPSED with the reason", e);
  const p = f.session.reauth();
  ok(f.session.reauth() === p, "reauth: one pending re-auth at a time");
  f.reauthAnswer(true); await p;
  ok(!f.session.lapsed && back.length === 1 && dec.decode((await f.files.read("a.txt")).bytes) === "1", "reauth answered: back, reconnected, calls work");
  f.lapse("EXAM_MODE");
  const p2 = code(f.session.reauth()); f.reauthAnswer(false);
  ok(await p2 === "AUTH_LAPSED" && f.session.lapsed, "reauth refused: AUTH_LAPSED, still lapsed");
  const p3 = code(f.session.reauth()); await f.session.signOut();
  ok(await p3 === "AUTH_LAPSED", "signOut: a pending reauth rejects");
}
{
  // (errors.js: the hub's and the service's wire codes)
  const m = (w) => { const e = contractError(w); return [e.code, e.reason ?? null, e.retryMs ?? null]; };
  ok(JSON.stringify(m({ code: "SID_DEAD" })) === '["AUTH_LAPSED","SID_DEAD",null]' && m({ code: "CODE_INVALID" })[1] === "CODE_INVALID" && m({ code: "NOT_COLLABORATOR" })[0] === "AUTH_LAPSED" && m({ code: "EXAM_MODE" })[0] === "AUTH_LAPSED", "errors.js: SID_DEAD, CODE_INVALID, NOT_COLLABORATOR, EXAM_MODE: AUTH_LAPSED with the reason");
  ok(m({ code: "PROJECT_ARCHIVED" })[0] === "ARCHIVED" && m({ code: "EACCES" })[0] === "NOT_FOUND" && m({ code: "BAD_REQUEST" })[0] === "BAD_PATH", "errors.js: PROJECT_ARCHIVED, EACCES, BAD_REQUEST");
  ok(JSON.stringify(m({ code: "SAGEBRUSH_OFF" })) === '["OFFLINE","SAGEBRUSH_OFF",300000]', "errors.js: the kill switch is OFFLINE for 5 minutes");
  ok(JSON.stringify(m({ code: "PLACEMENT_STALE", retry_after_ms: 2000 })) === '["PROJECT_MOVING","PLACEMENT_STALE",2000]', "errors.js: PLACEMENT_STALE (after the session's one retry) is PROJECT_MOVING");
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
