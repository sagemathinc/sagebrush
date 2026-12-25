// ci: web-runner order=612 runner=bun
// A paired host's files as a Files location (web/workspace/hostlink/host-location.ts) against the assembled host
// (host/src/main.ts): its home folder at the top, folders listed (links shown as what they lead to; the host's own
// folder never), a file read and written only over the version read (a change made meanwhile is a conflict with what's
// there now, a file gone is missing, never a throw), create / rename / mkdir never over anything, the Trash and a
// restore, a folder's change told (fs.watch, this connection only), a refusal said in words, and the connection
// dropping (offline, nothing written) and coming back (the watches made again).
//   bun web/workspace/hostlink/test-host-location.mjs
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync, utimesSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { startHost } from "../../../host/src/main.ts";
import { newDevice, pairedClient } from "../../../host/test/client.mjs";
import { check, until } from "../../../host/test/kit.mjs";
import { hostLocation, HOST_TRASH_DIR, WATCH_ALL, WATCH_MAX } from "./host-location.ts";
import { LocationDoc } from "../location-doc.ts";

const { ok, done } = check("host-location");
// (the host's home and a folder outside it, both in one temp folder, removed at the end unless KEEP=1)
const root = mkdtempSync(join(tmpdir(), "sbhost-loc-")), home = join(root, "home"), outside = join(root, "outside");
mkdirSync(home);
const STUBS = new URL("../../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "test host", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
const device = newDevice();

// (a connection as the page's link gives it: the client may drop, and ensure() opens a new one with the same device)
let client = (await pairedClient({ ...at, device }, { kind: "browser", code: H.pairingLink().code })).client;
const notifyCbs = new Set(), stateCbs = new Set();
let canReconnect = true, fed = 0;
const pump = setInterval(() => { if (!client) return; for (; fed < client.notes.length; fed++) { const n = client.notes[fed]; for (const f of notifyCbs) f(n.method, n.params); } }, 10);
const conn = {
  call: (m, p, ms) => (client ? client.call(m, p, ms) : Promise.resolve({ closed: { code: 1006, reason: "not connected" } })),
  online: () => !!client && !client.closeInfo,
  async ensure() {
    if (conn.online()) return true;
    if (!canReconnect) return false;
    const r = await pairedClient({ ...at, device }, { kind: "browser" });
    if (!r.client || r.reply.error) return false;
    client = r.client; fed = 0;
    for (const f of stateCbs) f();
    return true;
  },
  onNotify(cb) { notifyCbs.add(cb); return () => notifyCbs.delete(cb); },
  onState(cb) { stateCbs.add(cb); return () => stateCbs.delete(cb); },
};
const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b);
/** Another connection of this browser to the host (its own watches), with its own notifications. */
async function otherConn() {
  const c = (await pairedClient({ ...at, device }, { kind: "browser" })).client;
  const nf = new Set(); let k = 0;
  const t = setInterval(() => { for (; k < c.notes.length; k++) { const n = c.notes[k]; for (const f of nf) f(n.method, n.params); } }, 10);
  return { client: c, stop: () => { clearInterval(t); c.close(); }, conn: { call: (m, p, ms) => c.call(m, p, ms), online: () => !c.closeInfo, ensure: async () => !c.closeInfo, onNotify(cb) { nf.add(cb); return () => nf.delete(cb); }, onState() { return () => {}; } } };
}
const until2 = (f, ms) => until(f, ms);
const L = hostLocation(conn, { id: H.transport.keys.id, label: "test host", place: "test-host" });
let told = 0;
L.onChange(() => told++);
const reason = async (p) => { try { await p; return "ok"; } catch (e) { return e.reason ?? e.message; } };

try {
  mkdirSync(join(home, "proj", "sub"), { recursive: true });
  writeFileSync(join(home, "proj", "a.txt"), "one\n");
  writeFileSync(join(home, "notes.md"), "# notes\n");
  symlinkSync(join(home, "proj"), join(home, "proj-link"));
  symlinkSync(join(home, ".sagebrush-host", "host-keys.json"), join(home, "keys-link"));

  ok(L.id === `machine:${H.transport.keys.id}` && L.kind === "machine" && L.place.name === "test-host" && L.trashDir === HOST_TRASH_DIR, "a machine location: its id, kind, place name and Trash");
  ok(L.status() === "online" && L.writable(), "online while connected");

  // ---- listing: the home folder at the top
  const top = await L.list("/");
  const names = top.map((e) => e.path).sort();
  ok(names.includes("/proj") && names.includes("/notes.md") && names.includes("/work"), "the top is the host's home folder", names);
  ok(top.find((e) => e.path === "/proj")?.kind === "folder" && top.find((e) => e.path === "/notes.md")?.kind === "file" && top.find((e) => e.path === "/notes.md")?.size === 8, "folders and files, with sizes");
  ok(top.find((e) => e.path === "/proj-link")?.kind === "folder", "a link to a folder is shown as a folder");
  ok(!names.includes("/.sagebrush-host"), "the host's own folder is never listed", names);
  ok(!names.includes("/keys-link"), "a link into the host's own folder isn't offered as a file");
  const sub = await L.list("/proj");
  ok(sub.map((e) => e.path).sort().join() === "/proj/a.txt,/proj/sub", "a folder's entries, by their paths from the top", sub.map((e) => e.path));

  // ---- reading and writing only over the version read
  const r1 = await L.read("/proj/a.txt");
  ok(dec(r1.bytes) === "one\n" && r1.version && r1.sha256 === r1.version, "read: the bytes, and the host's etag as both version and base", r1.version);
  const w1 = await L.writeIfUnchanged("/proj/a.txt", enc("two\n"), r1.sha256);
  ok("ok" in w1 && w1.version !== r1.version && readFileSync(join(home, "proj", "a.txt"), "utf8") === "two\n", "write over the version read: written, a new version", w1);
  const stale = await L.writeIfUnchanged("/proj/a.txt", enc("three\n"), r1.sha256);
  ok("conflict" in stale && stale.current.sha256 === w1.version && readFileSync(join(home, "proj", "a.txt"), "utf8") === "two\n", "write over an older version: a conflict with what's there now, nothing written", stale);
  // (a change made on the host in place, its time put back: still a change)
  const before = statSync(join(home, "proj", "a.txt"));
  writeFileSync(join(home, "proj", "a.txt"), "TWO\n");
  utimesSync(join(home, "proj", "a.txt"), before.atime, before.mtime);
  const sameTime = await L.writeIfUnchanged("/proj/a.txt", enc("mine\n"), w1.version);
  ok("conflict" in sameTime && readFileSync(join(home, "proj", "a.txt"), "utf8") === "TWO\n", "a change in place with its time put back is still a conflict; theirs is kept", sameTime);
  const v = await L.versions(["/proj/a.txt", "/proj/gone.txt"]);
  ok(v[0].version === sameTime.current.version && v[1].missing === true, "versions: the etag now, or missing", v);
  const miss = await L.writeIfUnchanged("/proj/gone.txt", enc("x"), "x");
  ok("missing" in miss, "a write to a file that's gone: missing, not a throw", miss);
  ok((await reason(L.read("/proj/gone.txt"))) === "not_found", "reading a file that's gone: refused, saying not_found");

  // ---- the host's own folder: refused, in words
  const deny = await reason(L.read("/.sagebrush-host/host-keys.json"));
  ok(deny === "denied", "the host's own folder can't be read through the location", deny);
  ok((await reason(L.writeIfUnchanged("/.sagebrush-host/x", enc("x"), "e"))) !== "ok", "nor written");
  ok((await reason(L.read("/../etc/passwd"))) !== "ok", "a path through .. is refused before it's sent");

  // ---- create, mkdir and rename: never over anything
  const c = await L.create("/proj/new.txt", enc("new\n"));
  ok(c.path === "/proj/new.txt" && c.kind === "file" && readFileSync(join(home, "proj", "new.txt"), "utf8") === "new\n", "create: a new file", c);
  ok((await reason(L.create("/proj/new.txt", enc("again")))) === "exists" && readFileSync(join(home, "proj", "new.txt"), "utf8") === "new\n", "create over an existing name: refused, the file kept");
  const m = await L.mkdir("/proj/dir2");
  ok(m.kind === "folder" && statSync(join(home, "proj", "dir2")).isDirectory(), "mkdir: a folder");
  ok((await reason(L.rename("/proj/new.txt", "/notes.md"))) === "exists" && readFileSync(join(home, "notes.md"), "utf8") === "# notes\n", "rename onto an existing name: refused, nothing replaced");
  const mv = await L.rename("/proj/new.txt", "/proj/moved.txt");
  ok(mv.path === "/proj/moved.txt" && readFileSync(join(home, "proj", "moved.txt"), "utf8") === "new\n", "rename: moved", mv);

  // ---- the Trash and a restore
  const t = await L.trash("/proj/moved.txt");
  ok(t.path.startsWith(HOST_TRASH_DIR + "/") && t.path.endsWith("/proj/moved.txt"), "trash: where it went, as trash:/<id>/<where it was>", t.path);
  const tl = await L.list(HOST_TRASH_DIR);
  ok(tl.some((e) => e.path === t.path && e.kind === "file"), "the Trash lists it", tl.map((e) => e.path));
  writeFileSync(join(home, "proj", "moved.txt"), "someone else's\n");
  const back = await L.restore(t.path);
  ok(back.path === "/proj/moved (restored).txt" && readFileSync(join(home, "proj", "moved.txt"), "utf8") === "someone else's\n", "restore beside a newer file of the name: neither lost", back.path);
  ok((await reason(L.restore("/proj/a.txt"))) !== "ok", "restore of something not in the Trash: refused");
  ok((await reason(L.unlink(t.path))) === "refused", "emptying the Trash isn't offered: refused in words, nothing lost");

  // ---- changes told
  told = 0;
  writeFileSync(join(home, "proj", "made-elsewhere.txt"), "x");
  ok(await until(() => told > 0, 5000), "a change in a listed folder is told (the folder is watched)");
  told = 0;
  writeFileSync(join(home, "outside.txt"), "x"); // (the top is watched too: listed above)
  ok(await until(() => told > 0, 5000), "…and in the top folder");
  // (a file open whose folder was never listed: written again on the host, in place or put in its stead)
  mkdirSync(join(home, "unlisted")); writeFileSync(join(home, "unlisted", "report.md"), "Original report 10");
  const dU = new LocationDoc(L, "/unlisted/report.md", { text() {}, state() {} }); await dU.ready();
  writeFileSync(join(home, "unlisted", "report.md"), "Revised report 42");
  ok(await until(() => dU.text() === "Revised report 42", 5000), "a file open from a folder never listed, written again there: its new text is shown", dU.text());
  writeFileSync(join(home, "unlisted", "next"), "Third report 7"); renameSync(join(home, "unlisted", "next"), join(home, "unlisted", "report.md"));
  ok(await until(() => dU.text() === "Third report 7", 5000), "…also when another is put in its place", dU.text());
  // (watches stay bounded: the oldest let go)
  for (let i = 0; i < WATCH_MAX + 5; i++) { mkdirSync(join(home, "many", String(i)), { recursive: true }); await L.list(`/many/${i}`); }
  ok(true, "listing more folders than the watch limit doesn't fail");
  writeFileSync(join(home, "unlisted", "report.md"), "Fourth report 8");
  ok(await until(() => dU.text() === "Fourth report 8", 5000), "…and an open file is still followed", dU.text());
  // (more files open than folders listed are kept for: each still followed, whatever is listed; past what the host takes
  //  of a connection, looked at every few seconds)
  {
    const n = Array(WATCH_ALL + 2).fill(0), offs = [], dir = (i) => join(home, "f", String(i)), write = (i, t) => writeFileSync(join(dir(i), "a.txt"), t);
    for (let i = 0; i < n.length; i++) { mkdirSync(join(home, "f", String(i)), { recursive: true }); write(i, "one"); }
    const follow = (i) => { let v = null; const look = async () => { const [x] = await L.versions([`/f/${i}/a.txt`]); if (v !== null && x.version !== v) n[i]++; v = x.version ?? "gone"; }; offs[i] = L.onChange(look, `/f/${i}/a.txt`); return look(); };
    for (let i = 0; i < WATCH_MAX + 5; i++) await follow(i);
    for (const i of [0, 1]) await L.list(`/many/${i}`);
    write(0, "two"); ok(await until(() => n[0] === 1, 3000), `with ${WATCH_MAX + 5} files open, each in a folder of its own, and others listed: the first is still followed`);
    // (its folder removed, and made again)
    rmSync(dir(1), { recursive: true }); ok(await until(() => n[1] === 1, 3000), "an open file's folder removed: told"); offs[1]();
    mkdirSync(join(home, "f", String(1))); write(1, "two"); await follow(1); await new Promise((r) => setTimeout(r, 300)); n[1] = 0; write(1, "three");
    ok(await until(() => n[1] === 1, 3000), "…made again, and the file opened again: followed as before");
    rmSync(dir(2), { recursive: true }); await until(() => n[2] === 1, 3000); mkdirSync(join(home, "f", String(2))); write(2, "two");
    ok(await until(() => n[2] === 2, 8000), "…or left open meanwhile: found again after a few seconds");
    n[2] = 0; await new Promise((r) => setTimeout(r, 300)); write(2, "three"); ok(await until(() => n[2] === 1, 2000), "…and followed from then on");
    rmSync(dir(3), { recursive: true }); await until(() => n[3] === 1, 3000); mkdirSync(dir(3)); write(3, "two"); await new Promise((r) => setTimeout(r, 300)); await L.list("/many/2");
    ok(await until(() => n[3] === 2, 2000), "…and at once when a folder is listed meanwhile, which asks for it again");
    for (let i = WATCH_MAX + 5; i < n.length; i++) await follow(i);
    write(n.length - 1, "two"); ok(await until(() => n[n.length - 1] === 1, 9000), "one more than can be watched: seen after a few seconds");
    // (closed: its folder, never listed, is let go)
    let any = 0; offs.push(L.onChange(() => any++)); offs[0](); await new Promise((r) => setTimeout(r, 400)); any = 0; write(0, "three"); await new Promise((r) => setTimeout(r, 700));
    ok(any === 0, "a file closed: its folder, never listed, isn't watched any more", any);
    for (const f of offs) f();
  }

  // ---- big files
  const big = new Uint8Array(9 << 20).fill(65);
  ok((await reason(L.writeIfUnchanged("/proj/a.txt", big, "x"))) === "too_large", "a save bigger than one call: refused in words before it's sent");
  writeFileSync(join(home, "big.bin"), Buffer.alloc(9 << 20, 66));
  const rb = await L.read("/big.bin");
  ok(rb.bytes.length === 9 << 20 && rb.bytes[0] === 66 && rb.bytes[(9 << 20) - 1] === 66, "a file bigger than one read is read whole, slice by slice");

  // ---- one version for a file, however asked; refusals with the code callers act on; paths with a trailing "/"
  const lv = (await L.list("/proj")).find((e) => e.path === "/proj/a.txt")?.version;
  const rv = (await L.read("/proj/a.txt")).version;
  ok(lv && lv === rv && lv === (await L.versions(["/proj/a.txt"]))[0].version, "a file's version is the same listed, read and in versions() (the host's etag)", { lv, rv });
  let ce; try { await L.read("/proj/nope.txt"); } catch (e) { ce = e; }
  ok(ce?.code === "not_found" && ce?.reason === "not_found", "a refusal carries its word as .code (what location-doc looks at) and .reason", { code: ce?.code });
  ok(JSON.stringify((await L.list("/proj/")).map((e) => e.path).sort()) === JSON.stringify((await L.list("/proj")).map((e) => e.path).sort()), "a folder path with a trailing / is the folder");
  ok((await L.versions([HOST_TRASH_DIR + "/x/y", "/../etc"])).every((v) => v.missing === true), "versions() of a Trash item or a path it can't name: missing, not a throw");
  // (a permission refused isn't a file gone: versions() throws it (denied), so the page says it and reads again later)
  mkdirSync(join(home, "locked")); writeFileSync(join(home, "locked", "abc.txt"), "abc");
  execFileSync("chmod", ["000", join(home, "locked")]);
  let vd; try { vd = await L.versions(["/locked/abc.txt"]); } catch (e) { vd = e; }
  execFileSync("chmod", ["755", join(home, "locked")]);
  if (process.getuid?.() !== 0) ok(vd instanceof Error && vd.code === "denied", "versions() of a file whose folder can't be read: denied (an error), never missing", vd?.code ?? vd);

  // ---- a document over a host file: a file gone is gone (not away); a copy kept beside one already there
  const dGone = new LocationDoc(L, "/proj/nope.md", { text() {}, state() {} });
  ok(await until(() => dGone.state().kind !== "loading", 5000) && dGone.state().kind === "gone", "opening a host file that isn't there: gone, said (not 'away')", dGone.state());
  writeFileSync(join(home, "k.md"), "orig");
  writeFileSync(join(home, "k (copy).md"), "an older copy");
  const dK = new LocationDoc(L, "/k.md", { text() {}, state() {} });
  await until(() => dK.state().kind === "clean", 5000);
  writeFileSync(join(home, "k.md"), "theirs changed");
  dK.edit("mine unsaved");
  await dK.save();
  const keptK = await dK.close();
  ok(keptK === null && readFileSync(join(home, "k (copy 2).md"), "utf8") === "mine unsaved" && readFileSync(join(home, "k (copy).md"), "utf8") === "an older copy", "closed with text not saved over a change: kept as \"k (copy 2).md\", the older copy kept too", readdirSync(home).filter((n) => n.startsWith("k")));

  // ---- the Trash: an item's kind and size; one from outside the home folder isn't restored here
  mkdirSync(join(home, "tdir", "in"), { recursive: true });
  writeFileSync(join(home, "five.txt"), "12345");
  const tf = await L.trash("/five.txt"), td = await L.trash("/tdir");
  ok(tf.kind === "file" && tf.size === 5 && td.kind === "folder", "trash: what went, its kind and size, as the Trash lists it", { tf, td });
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, "far.txt"), "far");
  const tOut = await conn.call("fs.trash", { path: join(outside, "far.txt") });
  const farPath = (await L.list(HOST_TRASH_DIR)).find((e) => e.path.startsWith(`${HOST_TRASH_DIR}/${tOut.result.id}/`))?.path;
  const outR = await reason(L.restore(farPath));
  ok(farPath && outR === "refused" && !existsSync(join(outside, "far.txt")), "a Trash item from outside the home folder: refused here (restore it on the host), not restored somewhere unseen", { farPath, outR });
  // (a location fresh on the connection, its home not yet asked: the Trash's names still from the home folder)
  const LT = hostLocation(conn, { id: "fresh", label: "t", place: "t" });
  const tnames = (await LT.list(HOST_TRASH_DIR)).map((e) => e.path);
  ok(tnames.some((p) => p.endsWith("/five.txt") && !p.includes(home)), "the Trash listed first thing: names from the home folder, not the host's absolute paths", tnames.slice(0, 3));
  LT.close();

  // ---- a folder removed and made again while it's shown: watched again on its next listing
  mkdirSync(join(home, "build"));
  await L.list("/build"); await new Promise((r) => setTimeout(r, 300));
  rmSync(join(home, "build"), { recursive: true }); await new Promise((r) => setTimeout(r, 500));
  mkdirSync(join(home, "build")); await L.list("/build"); await new Promise((r) => setTimeout(r, 300));
  told = 0;
  writeFileSync(join(home, "build", "new.txt"), "x");
  ok(await until(() => told > 0, 3000), "a folder removed and made again: watched again when it's listed again");

  // ---- a location closed lets its folders go on the connection (a new one for the host shares it)
  const X = await otherConn();
  for (let i = 0; i < 40; i++) mkdirSync(join(home, "w", `a${i}`), { recursive: true });
  for (let i = 0; i < 15; i++) mkdirSync(join(home, "w", `b${i}`), { recursive: true });
  const L1 = hostLocation(X.conn, { id: "x1", label: "t", place: "t" }); L1.onChange(() => {});
  for (let i = 0; i < 40; i++) await L1.list(`/w/a${i}`);
  await new Promise((r) => setTimeout(r, 300));
  L1.close();
  await new Promise((r) => setTimeout(r, 300));
  const L2 = hostLocation(X.conn, { id: "x2", label: "t", place: "t" }); let told2 = 0; L2.onChange(() => told2++);
  for (let i = 0; i < 15; i++) await L2.list(`/w/b${i}`);
  await new Promise((r) => setTimeout(r, 500)); told2 = 0;
  writeFileSync(join(home, "w", "b14", "z.txt"), "z");
  ok(await until(() => told2 > 0, 3000), "a location closed lets its watches go: the next one on the connection watches its folders");
  L2.close(); X.stop();

  // ---- offline, then back
  // (a document open, typed into while offline: kept, said, and saved when the host is back)
  writeFileSync(join(home, "o.md"), "orig");
  const dO = new LocationDoc(L, "/o.md", { text() {}, state() {} });
  await until(() => dO.state().kind === "clean", 5000);
  canReconnect = false;
  client.close();
  await until(() => !conn.online(), 3000);
  for (const f of stateCbs) f();
  ok(L.status() === "offline" && !L.writable(), "the connection gone: offline, not writable");
  const off = await reason(L.writeIfUnchanged("/notes.md", enc("lost?"), "x"));
  ok(off === "offline" && readFileSync(join(home, "notes.md"), "utf8") === "# notes\n", "a save while offline: refused as offline (the caller keeps the text), nothing written", off);
  ok((await reason(L.list("/"))) === "offline", "a listing while offline: refused as offline");
  dO.edit("typed while offline"); await dO.save();
  ok(dO.state().kind === "failed" && dO.unsaved() && readFileSync(join(home, "o.md"), "utf8") === "orig", "typed while offline: kept, said (not connected), nothing written", dO.state());
  canReconnect = true;
  const again = await L.list("/proj");
  ok(again.length > 0 && L.status() === "online", "the next listing connects again: online");
  ok(await until(() => readFileSync(join(home, "o.md"), "utf8") === "typed while offline" && dO.state().kind === "clean", 5000), "the host back: the text typed offline is saved, the document clean", { state: dO.state(), file: readFileSync(join(home, "o.md"), "utf8") });
  // (the watch is made as the listing is answered: given a moment to be in place on the new connection)
  await new Promise((r) => setTimeout(r, 500));
  told = 0;
  writeFileSync(join(home, "proj", "after-reconnect.txt"), "x");
  ok(await until(() => told > 0, 5000), "after the connection came back its folders are watched again");
  // (written while the host was away, and once more the moment that is shown)
  {
    canReconnect = false; client.close(); await until(() => !conn.online(), 3000); for (const f of stateCbs) f();
    writeFileSync(join(home, "unlisted", "report.md"), "While it was away");
    let next = false; const text = () => { if (!next && dU.text() === "While it was away") { next = true; writeFileSync(join(home, "unlisted", "report.md"), "Right after that"); } return dU.text(); };
    canReconnect = true; void L.list("/proj"); const t0 = Date.now(); while (Date.now() - t0 < 5000 && text() !== "Right after that") await new Promise((r) => setTimeout(r, 1));
    ok(next && dU.text() === "Right after that", "a file written as the connection came back, and again at once: the last text", dU.text());
  }
  writeFileSync(join(home, "unlisted", "report.md"), "Fifth report 9");
  ok(await until(() => dU.text() === "Fifth report 9", 5000), "…and an open file's");
  dU.dispose(); await new Promise((r) => setTimeout(r, 400)); told = 0; writeFileSync(join(home, "unlisted", "report.md"), "x"); await new Promise((r) => setTimeout(r, 600));
  ok(dU.text() === "Fifth report 9" && told === 0, "one that's closed isn't followed, nor its folder", told);
  // (dropped again, with nothing asked of it: tried again by itself, and told when it's back)
  client.close();
  await until(() => !conn.online(), 3000);
  for (const f of stateCbs) f();
  told = 0;
  ok(L.status() === "offline", "(dropped again)");
  ok(await until(() => L.status() === "online" && told > 0, 9000), "a host that can be reached again is connected again by itself (tried again after a few seconds), and told");
} finally {
  clearInterval(pump);
  L.close();
  try { client?.close(); } catch {}
  await H.stop?.();
  if (process.env.KEEP !== "1") rmSync(root, { recursive: true, force: true });
}
done();
