// ci: web-runner order=484 runner=bun
// The Files section's locations (web/workspace/locations.ts): the registry (register, unregister, its listeners, a
// duplicate id refused), and "This browser" as a location (location-browser.ts) over a workspace held in memory:
// entries with size and time, reads with their SHA-256, a write refused as a typed conflict when the file changed,
// create refusing a taken name, versions, and the workspace's own verbs. No browser.
//   bun web/workspace/test-locations.mjs
import { locations, onLocations, registerLocation } from "./locations.ts";
import { browserLocation, locationEntry } from "./location-browser.ts";

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; if (!c) { failures++; console.log("FAIL " + msg + (detail !== undefined ? "  " + JSON.stringify(detail) : "")); } };
const enc = new TextEncoder(), dec = new TextDecoder();
const fakeLoc = (id) => ({ id, label: id, kind: "machine", caps: {}, writable: () => false, status: () => "online", onChange: () => () => {}, list: async () => [], read: async () => ({ bytes: new Uint8Array(), version: "", sha256: "" }), versions: async () => [], writeIfUnchanged: async () => ({ conflict: true, current: { version: "", sha256: "" } }), create: async () => { throw new Error("no"); }, rename: async () => { throw new Error("no"); }, trash: async () => {}, mkdir: async () => { throw new Error("no"); }, unlink: async () => {} });

// ---- the registry
{
  let told = 0;
  const off = onLocations(() => told++);
  const una = registerLocation(fakeLoc("a")), unb = registerLocation(fakeLoc("b"));
  ok(locations().map((l) => l.id).join() === "a,b" && told === 2, "registered in order; listeners told each time", { ids: locations().map((l) => l.id), told });
  let threw = false;
  try { registerLocation(fakeLoc("a")); } catch { threw = true; }
  ok(threw && locations().length === 2, "a second location with a registered id: refused, never a silent replacement");
  una();
  ok(locations().map((l) => l.id).join() === "b" && told === 3, "unregister removes it and tells", told);
  una();
  ok(told === 3 && locations().length === 1, "unregister twice: nothing more");
  const again = registerLocation(fakeLoc("a"));
  una();
  ok(locations().some((l) => l.id === "a"), "an old unregister never removes a later registration of the same id");
  again(); unb(); off();
  registerLocation(fakeLoc("c"))();
  ok(told === 6 && locations().length === 0, "after the unsubscribe, not told", told);
}

// ---- "This browser" as a location, over a workspace held in memory
const files = new Map([["/a.txt", { kind: "file", bytes: enc.encode("aaa"), rev: 1, updated: 10 }], ["/data", { kind: "folder", updated: 5 }], ["/old.txt", { kind: "file", bytes: enc.encode("o"), rev: 1, updated: 7, trashed: { from: "/old.txt", at: 8 } }]]);
const entry = (p, f) => ({ path: p, kind: f.kind, ref: f.kind === "folder" ? null : p, size: f.bytes?.length, created: 0, updated: f.updated, rev: f.rev, fid: f.fid ?? "fid" + p, ...(f.trashed ? { trashed: f.trashed } : {}) });
const watchers = new Set();
const ws = {
  list: async (dir) => [...files].filter(([p]) => p.lastIndexOf("/") === (dir === "/" ? 0 : dir.length) && p.startsWith(dir === "/" ? "/" : dir + "/")).map(([p, f]) => entry(p, f)),
  stat: async (p) => (files.has(p) ? entry(p, files.get(p)) : undefined),
  read: async (p) => { if (!files.has(p)) throw new (await import("./api.ts")).WorkspaceError("missing", `${p} isn't there`); return { entry: entry(p, files.get(p)), content: files.get(p).bytes, rev: files.get(p).rev }; },
  // (the workspace's conditional write: refused (conflict), nothing written, if the file's revision moved past `base`;
  //  `race` lets another writer in between the caller's read and this write)
  race: null,
  write: async (p, b, o) => {
    if (ws.race) { const r = ws.race; ws.race = null; await r(); }
    const f = files.get(p);
    if (!f) throw Object.assign(new Error("missing"), { code: "missing", name: "WorkspaceError" });
    if (o.base !== undefined && f.rev !== o.base) throw new (await import("./api.ts")).WorkspaceError("conflict", "changed meanwhile");
    files.set(p, { kind: "file", bytes: b, rev: f.rev + 1, updated: 21 });
    return { entry: entry(p, files.get(p)), rev: f.rev + 1 };
  },
  quarantined: false,
  create: async (p, o) => { if (files.has(p)) throw new (await import("./api.ts")).WorkspaceError("exists", `${p} is already there`); files.set(p, { kind: "file", bytes: o.content, rev: 1, updated: 20, fid: "f" + Math.random() }); return entry(p, files.get(p)); },
  putFile: async (p, b) => { const f = files.get(p); files.set(p, { kind: "file", bytes: b, rev: (f?.rev ?? 0) + 1, updated: 20 }); return entry(p, files.get(p)); },
  rename: async (a, b) => { files.set(b, files.get(a)); files.delete(a); return entry(b, files.get(b)); },
  remove: async (p) => { files.get(p).trashed = { from: p, at: 30 }; return entry(p, files.get(p)); },
  restore: async (p) => { delete files.get(p).trashed; return entry(p, files.get(p)); },
  mkdir: async (p) => { files.set(p, { kind: "folder", updated: 40 }); return entry(p, files.get(p)); },
  emptyTrash: async (ps) => { for (const p of ps) files.delete(p); return ps.length; },
  watch: (f) => { watchers.add(f); return () => watchers.delete(f); },
};
{
  const loc = browserLocation(ws);
  ok(loc.id === "browser" && loc.label === "This browser" && loc.kind === "browser" && loc.writable() && loc.status() === "online" && loc.caps.restore === true, "This browser: its id, label, kind, writable, online, Restore");
  const top = await loc.list("/");
  ok(JSON.stringify(top.map((e) => [e.path, e.kind, e.size, e.mtime_ms, e.version])) === JSON.stringify([["/a.txt", "file", 3, 10, "fid/a.txt:1"], ["/data", "folder", 0, 5, "fid/data:5"]]), "list: size and time on every entry, Trash left out", top);
  const r = await loc.read("/a.txt");
  ok(dec.decode(r.bytes) === "aaa" && r.version === "fid/a.txt:1" && r.sha256 === "9834876dcfb05cb167a5c24953eba58c4ac89b1adf57f28f2f9d09af107ee8f0", "read: bytes, version and SHA-256", r.sha256);
  const stale = await loc.writeIfUnchanged("/a.txt", enc.encode("x"), "0".repeat(64));
  ok(stale.conflict === true && stale.current.sha256 === r.sha256 && dec.decode(files.get("/a.txt").bytes) === "aaa", "writeIfUnchanged on a changed file: a typed conflict with what's there now, nothing written", stale);
  const w = await loc.writeIfUnchanged("/a.txt", enc.encode("new"), r.sha256);
  ok(w.ok === true && dec.decode(files.get("/a.txt").bytes) === "new" && w.version === "fid/a.txt:2", "writeIfUnchanged on the base it read: written", w);
  // (another tab writes between this write's read and its write: the workspace's conditional write refuses it; the
  //  other write's bytes stay, and the answer is a conflict with them)
  const base2 = await loc.read("/a.txt");
  ws.race = async () => { const f = files.get("/a.txt"); files.set("/a.txt", { kind: "file", bytes: enc.encode("theirs"), rev: f.rev + 1, updated: 22 }); };
  const raced = await loc.writeIfUnchanged("/a.txt", enc.encode("mine"), base2.sha256);
  ok(raced.conflict === true && dec.decode(files.get("/a.txt").bytes) === "theirs" && raced.current.sha256 === (await loc.read("/a.txt")).sha256, "a write from elsewhere between the read and the write: a conflict, theirs kept, never overwritten", raced);
  // (#8: another writer wins, then the file goes before the conflict is read back: missing, never made-up metadata)
  const base3 = await loc.read("/a.txt");
  ws.race = async () => { const f = files.get("/a.txt"); files.set("/a.txt", { ...f, bytes: enc.encode("won"), rev: f.rev + 1 }); };
  // (the conditional write refused (the other writer won), then the file trashed elsewhere before the read-back)
  const origWrite = ws.write;
  ws.write = async (...a) => { try { return await origWrite(...a); } catch (e) { files.set("/a.txt-kept", files.get("/a.txt")); files.delete("/a.txt"); throw e; } };
  const vanished = await loc.writeIfUnchanged("/a.txt", enc.encode("mine"), base3.sha256);
  ws.write = origWrite;
  files.set("/a.txt", files.get("/a.txt-kept")); files.delete("/a.txt-kept");
  ok(vanished.missing === true, "a conflict whose file went before it was read back: missing", vanished);
  const gone = await loc.writeIfUnchanged("/nope.txt", enc.encode("x"), "0".repeat(64));
  ok(gone.missing === true && !files.has("/nope.txt"), "writeIfUnchanged on a path with no file: missing, nothing made", gone);
  let exists = "";
  try { await loc.create("/a.txt", enc.encode("x")); } catch (e) { exists = e.code; }
  ok(exists === "exists" && dec.decode(files.get("/a.txt").bytes) === "won", "create on a taken name: refused, nothing written over");
  ok((await loc.create("/b.txt", enc.encode("b"))).path === "/b.txt", "create a new file");
  const vs = await loc.versions(["/a.txt", "/nope"]);
  ok(vs[0].path === "/a.txt" && /^fid\/a\.txt:\d+$/.test(vs[0].version) && JSON.stringify(vs[1]) === JSON.stringify({ path: "/nope", missing: true }), "versions: each one's now, or missing", vs);
  ok((await loc.rename("/b.txt", "/c.txt")).path === "/c.txt" && files.has("/c.txt"), "rename");
  await loc.trash("/c.txt");
  ok(!(await loc.list("/")).some((e) => e.path === "/c.txt"), "trash: gone from the list");
  ok((await loc.restore("/c.txt")).path === "/c.txt" && (await loc.list("/")).some((e) => e.path === "/c.txt"), "restore: back");
  ok((await loc.mkdir("/new")).kind === "folder", "mkdir");
  await loc.unlink("/old.txt");
  ok(!files.has("/old.txt"), "unlink: gone for good");
  let changes = 0;
  const stop = loc.onChange(() => changes++);
  for (const f of watchers) f({});
  stop();
  for (const f of watchers) f({});
  ok(changes === 1, "onChange follows the workspace's changes, until unsubscribed", changes);
  ok(locationEntry({ path: "/n.ipynb", kind: "notebook", ref: "x", created: 0, updated: 3 }).kind === "file", "a notebook or board is a file to a location");
}

console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: the Files section's locations, ${checks} checks`);
process.exit(failures ? 1 : 0);
