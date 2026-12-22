// ci: web-runner order=486 runner=bun
// A Files location as the Files tree's place (web/workspace/place-io.ts placeIOOf), over a location held in memory: a
// listing's entries named and kinded as the tree's, its Trash folder left out; a read's etag the bytes' SHA-256, the
// base a write is made on (a write on a stale one a conflict, nothing written, with what's there now); a create refused
// as a conflict where the name is taken, the person's own New made as the person's (createByPerson), what's brought in
// not; each change with the file it means; exists by the
// location's versions; Trash and its Undo (restore); rename; the Trash's list, each put back; the canonical address.
// And the machine-write gate for an agent's change (`by`): outside this browser only where the place keeps history and
// the person allowed it, never to a hidden file; this browser's always; the person's own changes never gated.
//   bun web/workspace/test-place-io.mjs
import { agentWriteRefusal, placeIOOf } from "./place-io.ts";

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; if (!c) { failures++; console.log("FAIL " + msg + (detail !== undefined ? "  " + JSON.stringify(detail) : "")); } };
const enc = new TextEncoder(), dec = new TextDecoder();
const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
const author = { kind: "agent", actor: "agent:test", label: "Test", place: "this browser", person: null };

/** A location in memory: files and folders by path, its Trash at /Trash, each call it takes noted. */
function memLocation({ kind = "machine", caps = { restore: true }, place = { name: "testbox" }, person = true } = {}) {
  const files = new Map(), dirs = new Set(["/", "/Trash"]), calls = [];
  let gen = 1;
  const ent = (p) => (files.has(p) ? { path: p, kind: "file", size: files.get(p).b.length, mtime_ms: 1000, version: String(files.get(p).v) } : { path: p, kind: "folder", size: 0, mtime_ms: 1000, version: "d" });
  const parent = (p) => p.slice(0, Math.max(1, p.lastIndexOf("/")));
  const loc = {
    id: `${kind}:test`, label: "Test place", kind, caps, place, trashDir: "/Trash",
    writable: () => true, status: () => "online", onChange: () => () => {},
    async list(d) { return [...files.keys(), ...dirs].filter((p) => p !== "/" && parent(p) === d).map(ent); },
    async read(p) { const f = files.get(p); if (!f) throw Object.assign(new Error(`${p} isn't there`), { code: "missing" }); return { bytes: f.b, version: String(f.v), sha256: await sha(f.b) }; },
    async versions(ps) { return ps.map((p) => (files.has(p) || dirs.has(p) ? { path: p, version: "1" } : { path: p, missing: true })); },
    async writeIfUnchanged(p, b, base, by) {
      calls.push(["write", p, by?.author?.actor ?? null]);
      const f = files.get(p);
      if (!f) return { missing: true };
      const now = await sha(f.b);
      if (now !== base) return { conflict: true, current: { version: String(f.v), sha256: now } };
      files.set(p, { b: b.slice(), v: ++gen });
      return { ok: true, version: String(gen), sha256: await sha(b) };
    },
    async create(p, b, by) { calls.push(["create", p, by?.author?.actor ?? null]); if (files.has(p) || dirs.has(p)) throw Object.assign(new Error(`${p} exists`), { code: "exists" }); files.set(p, { b: b.slice(), v: ++gen }); return ent(p); },
    async rename(a, b) { calls.push(["rename", a, b]); const f = files.get(a); files.delete(a); files.set(b, f); return ent(b); },
    async trash(p) { calls.push(["trash", p]); const to = "/Trash/" + p.slice(p.lastIndexOf("/") + 1); files.set(to, files.get(p)); files.delete(p); return ent(to); },
    async restore(p) { calls.push(["restore", p]); const back = "/" + p.slice(p.lastIndexOf("/") + 1); files.set(back, files.get(p)); files.delete(p); return ent(back); },
    ["mk" + "dir"]: async (p) => { calls.push(["folder", p]); dirs.add(p); return ent(p); },
    async unlink(p) { files.delete(p); },
  };
  if (person) loc.createByPerson = async (p, b) => { calls.push(["person", p]); if (files.has(p)) throw Object.assign(new Error(`${p} exists`), { code: "exists" }); files.set(p, { b: b.slice(), v: ++gen }); return ent(p); };
  return { loc, files, dirs, calls };
}

// ---- the person's place: list, read, write, create, exists, Trash and its Undo, rename, the Trash's list, the address
{
  const { loc, files, calls } = memLocation({ caps: { restore: true, trashRead: true } });
  const io = placeIOOf(loc);
  files.set("/a.txt", { b: enc.encode("alpha"), v: 1 });
  ok(io.place === "machine:test" && io.label === "Test place" && io.live() && io.writable(), "its key, heading, liveness and writability are the location's");
  const l = await io.list("/");
  ok(JSON.stringify(l.entries.map((e) => [e.name, e.kind]).sort()) === JSON.stringify([["a.txt", "file"]]), "a listing: each entry by its name and the tree's kind; the Trash folder left out", l);
  const r = await io.read("/a.txt");
  ok(dec.decode(r.bytes) === "alpha" && r.etag === (await sha(enc.encode("alpha"))), "a read: its bytes, its etag the bytes' SHA-256", r.etag);
  const w = await io.write("/a.txt", enc.encode("beta"), { etag: r.etag });
  ok(!w.conflict && w.etag === (await sha(enc.encode("beta"))) && dec.decode(files.get("/a.txt").b) === "beta", "a write on the etag read: written, the new etag said", w);
  const stale = await io.write("/a.txt", enc.encode("gamma"), { etag: r.etag });
  ok(stale.conflict === true && stale.etag === (await sha(enc.encode("beta"))) && dec.decode(files.get("/a.txt").b) === "beta", "a write on a stale etag: a conflict, nothing written, what's there now said", stale);
  let queued = false;
  const made = await io.write("/b.ipynb", enc.encode("{}"), { create: true, person: true, queued: () => { queued = true; } });
  ok(!made.conflict && files.has("/b.ipynb") && queued && calls.some((c) => c[0] === "person" && c[1] === "/b.ipynb"), "the person's New: made as the person's own (createByPerson), told as soon as it's there", calls);
  await io.write("/in.ipynb", enc.encode("{}"), { create: true });
  ok(calls.some((c) => c[0] === "create" && c[1] === "/in.ipynb") && !calls.some((c) => c[0] === "person" && c[1] === "/in.ipynb"), "a file brought in (an upload, a copy): create, never as the person's own", calls);
  const again = await io.write("/b.ipynb", enc.encode("{}"), { create: true });
  ok(again.conflict === true, "create where the name is taken: a conflict, never written over");
  const plain = await io.write("/c.txt", enc.encode("c"));
  ok(!plain.conflict && dec.decode(files.get("/c.txt").b) === "c", "a write with no etag of a file that isn't there: made");
  ok((await io.exists("/a.txt")) && !(await io.exists("/nope.txt")) && (await io.exists("/")), "exists: by the location's versions");
  const undo = await io.trash("/a.txt");
  ok(!files.has("/a.txt") && files.has("/Trash/a.txt"), "Trash: to the location's Trash");
  await undo();
  ok(files.has("/a.txt") && !files.has("/Trash/a.txt"), "…its Undo: put back (restore)");
  await io.rename("/a.txt", "/z.txt");
  ok(files.has("/z.txt") && !files.has("/a.txt"), "rename: the location's own");
  await io.mkdir("/d");
  ok((await io.list("/")).entries.some((e) => e.name === "d" && e.kind === "dir"), "a new folder: the location's own, listed as a folder");
  await io.trash("/c.txt");
  const t = await io.trashList();
  ok(t.length === 1 && t[0].name === "c.txt" && t[0].path === "/Trash/c.txt" && typeof t[0].restore === "function" && dec.decode(await t[0].read()) === "c", "the Trash's list: each entry, readable, with its put back", t);
  const said = await t[0].restore();
  ok(files.has("/c.txt") && /Put back c\.txt/.test(said), "…put back from the list, said", said);
  ok(io.address("/z.txt") === "testbox:/z.txt" && placeIOOf(memLocation({ place: null }).loc).address("/z.txt") === null, "the canonical address (address.ts); a place without one, none");
}

// ---- a location without createByPerson or restore
{
  const { loc, files, calls } = memLocation({ person: false, caps: {} });
  delete loc.restore;
  const io = placeIOOf(loc);
  await io.write("/n.txt", enc.encode("n"), { create: true, person: true });
  ok(calls.some((c) => c[0] === "create" && c[1] === "/n.txt" && c[2] === null), "no createByPerson: create, as the person's (no author)", calls);
  const undo = await io.trash("/n.txt");
  let why = "";
  try { await undo(); } catch (e) { why = e.message; }
  ok(/can't put it back/.test(why) && files.has("/Trash/n.txt"), "no restore: its Undo says it can't put it back", why);
  ok((await io.trashList()).every((x) => x.restore === null), "…and its Trash's list offers no put back");
  ok((await io.trashList()).every((x) => !x.read), "…nor a read, where the location doesn't say its Trash is read");
}

// ---- a change says which file it means, and where the file is comes with the listing
{
  const { loc, files } = memLocation({ caps: { restore: true, pin: true } });
  const seen = [];
  const list = loc.list, trash = loc.trash;
  loc.list = async (d) => (await list(d)).map((e) => ({ ...e, id: `id:${e.path}`, pinned: true, cached: "partial", pending: "uploading", error: "damaged" }));
  loc.rename = async (a, b, x) => { seen.push(["rename", a, b, x]); return { path: b, id: "renamed" }; };
  loc.trash = async (p, x) => { seen.push(["trash", p, x]); return { ...(await trash(p)), id: "went" }; };
  loc.restore = async (p, x) => { seen.push(["restore", p, x]); return { path: p }; };
  loc.copy = async (a, b) => { seen.push(["copy", a, b]); return { path: b, size: 7, left: 2 }; };
  loc.pin = async (p, on) => { seen.push(["pin", p, on]); };
  const io = placeIOOf(loc);
  files.set("/a.txt", { b: enc.encode("alpha"), v: 1 });
  const [e] = (await io.list("/")).entries;
  ok(e.id === "id:/a.txt" && e.version === "1" && e.pinned === true && e.cached === "partial" && e.sending === "uploading" && e.error === "damaged", "a listing's entry: its id and version, whether it's kept, here, on its way, damaged", e);
  ok((await io.rename("/a.txt", "/b.txt", { id: "id:/a.txt" }))?.id === "renamed" && JSON.stringify(seen.at(-1)) === JSON.stringify(["rename", "/a.txt", "/b.txt", { id: "id:/a.txt" }]), "rename: the file meant passed on, its id after given back", seen);
  let why = "";
  await io.trash("/a.txt", { id: "id:/a.txt", sha256: await sha(enc.encode("other")) }).catch((x) => { why = x.message; });
  ok(/changed meanwhile/.test(why) && files.has("/a.txt") && !seen.some((c) => c[0] === "trash"), "Trash of a file whose bytes aren't those meant: refused, nothing asked of the location", why);
  const undo = await io.trash("/a.txt", { id: "id:/a.txt", sha256: await sha(enc.encode("alpha")) });
  ok(seen.at(-1)[2]?.id === "id:/a.txt", "…with those bytes: done, the file meant passed on", seen.at(-1));
  await undo();
  ok(JSON.stringify(seen.at(-1)) === JSON.stringify(["restore", "/Trash/a.txt", { id: "went" }]), "…its Undo puts back what went that time", seen.at(-1));
  const t = await io.trashList(); await t[0].restore();
  ok(seen.at(-1)[2]?.id === "id:/Trash/a.txt", "a put back from the Trash's list: the entry listed", seen.at(-1));
  ok(JSON.stringify(await io.copy?.("/a.txt", "/c.txt")) === JSON.stringify({ files: 1, bytes: 7, left: 2 }), "copy: the location's own, with what couldn't be copied");
  await io.pin?.("/a.txt", true);
  ok(JSON.stringify(seen.at(-1)) === JSON.stringify(["pin", "/a.txt", true]), "pin: the location's own");
  const by = placeIOOf(loc, { by: { author }, allow: () => true });
  ok(!by.copy && !placeIOOf(memLocation().loc).pin && !placeIOOf(memLocation().loc).copy, "an agent's copy is a read and a write, credited to it; a location without copy or pin offers none");
}

// ---- the machine-write gate: an agent's change outside this browser
{
  const by = { author };
  const refused = async (io, f) => { try { await f(io); return null; } catch (e) { return e.message; } };
  const noHistory = memLocation({ caps: { restore: true } });
  noHistory.files.set("/a.txt", { b: enc.encode("a"), v: 1 });
  const why1 = await refused(placeIOOf(noHistory.loc, { by, allow: () => true }), (io) => io.write("/a.txt", enc.encode("x")));
  ok(/doesn't keep history/.test(why1 ?? "") && dec.decode(noHistory.files.get("/a.txt").b) === "a", "no history kept there: an agent's write refused, nothing written", why1);
  const hist = memLocation({ caps: { restore: true, history: true } });
  hist.files.set("/a.txt", { b: enc.encode("a"), v: 1 });
  const why2 = await refused(placeIOOf(hist.loc, { by, allow: () => false }), (io) => io.write("/a.txt", enc.encode("x"), { create: true }));
  ok(/aren't allowed/.test(why2 ?? "") && !hist.calls.length, "history kept, but the person hasn't allowed it: refused before anything is asked of the place", why2);
  const why3 = await refused(placeIOOf(hist.loc, { by, allow: () => true }), (io) => io.write("/.ssh/config", enc.encode("x"), { create: true }));
  ok(/hidden files/.test(why3 ?? "") && !hist.calls.length, "allowed, but a hidden file: refused", why3);
  for (const verb of [(io) => io.mkdir("/.cache"), (io) => io.trash("/.bashrc"), (io) => io.rename("/a.txt", "/.a.txt")]) {
    const why = await refused(placeIOOf(hist.loc, { by, allow: () => true }), verb);
    ok(/hidden files/.test(why ?? ""), "…for each verb that changes the place (new folder, Trash, rename)", why);
  }
  const io = placeIOOf(hist.loc, { by, allow: () => true });
  const w = await io.write("/a.txt", enc.encode("x"));
  ok(!w.conflict && hist.calls.some((c) => c[0] === "write" && c[2] === "agent:test"), "history kept and allowed: written, with its author", hist.calls);
  await io.write("/new.txt", enc.encode("n"), { create: true });
  ok(hist.calls.some((c) => c[0] === "create" && c[1] === "/new.txt" && c[2] === "agent:test") && !hist.calls.some((c) => c[0] === "person"), "an agent's new file: create with its author, never as the person's", hist.calls);
  const br = memLocation({ kind: "browser", caps: { restore: true, history: true } });
  ok(agentWriteRefusal(br.loc, "/.x", { by, allow: () => false }) === null, "this browser: an agent's change isn't gated here (its own rules apply)");
  ok(agentWriteRefusal(noHistory.loc, "/.x", {}) === null, "the person's own change: never gated");
}

console.log(`${checks - failures}/${checks} passed${failures ? "" : ", all passed"}`);
process.exit(failures ? 1 : 0);
