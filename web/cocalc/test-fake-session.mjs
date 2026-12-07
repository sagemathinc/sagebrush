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

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
