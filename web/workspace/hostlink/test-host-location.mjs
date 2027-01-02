// ci: web-runner order=612 runner=bun
// A paired host's files as a Files location (web/workspace/hostlink/host-location.ts) against the assembled host
// (host/src/main.ts): its home folder at the top, folders listed (links shown as what they lead to; the host's own
// folder never), a file read and written only over the version read (a change made meanwhile is a conflict with what's
// there now, a file gone is missing, never a throw), create / rename / mkdir never over anything, the Trash and a
// restore, a folder's change told (fs.watch, this connection only), a refusal said in words, and the connection
// dropping (offline, nothing written) and coming back (the watches made again); and, while the host is off, its folder's
// saved copy listed and read in its place, read only, never over what was read from the host.
// Its files by address (address.ts): ~/… and the whole path are one file, one outside the home folder is refused in words.
//   bun web/workspace/hostlink/test-host-location.mjs
import "../../own-home.mjs";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync, utimesSync, statSync, truncateSync, chmodSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { startHost } from "../../../host/src/main.ts";
import { newDevice, pairedClient } from "../../../host/test/client.mjs";
import { check, until } from "../../../host/test/kit.mjs";
import { fileCache } from "../file-cache.ts";
import { hostLocation, HOST_TRASH_DIR, READ_MAX, WATCH_ALL, WATCH_MAX } from "./host-location.ts";
import { NotDevice } from "./drive-ask.ts";
import { LocationDoc } from "../location-doc.ts";
import { spaceFilesOf } from "../../agents/page/space-files.ts";
import { addressOf, HomeUnknown, names as nameable, OutsideHome, resolve, resolveSoon } from "../address.ts";
import { placeIOOf } from "../place-io.ts";
import { fileTools } from "../../agents/om/file-tools.ts";
import { download, DOWNLOAD_MAX, leftWords } from "../place-download.ts";
import { ENTRIES_MAX, walk } from "./host-download.ts";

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
/** The connection as if gone, at once, and there again (`on` false). */
const { online, ensure } = conn;
const away = (on) => { conn.online = on ? () => false : online; conn.ensure = on ? async () => false : ensure; for (const f of [...stateCbs]) f(); };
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

  // ---- its files by address (address.ts): under its home folder, one path here and one address, however it's written
  {
    mkdirSync(join(home, ".bell", "in"), { recursive: true });
    writeFileSync(join(home, ".bell", "codex-1"), "ring\n");
    const F = hostLocation(conn, { id: "fresh-home", label: "test host", place: "test-host" }), all = [F];
    const no = async (t) => { try { return `opened ${(await resolveSoon(t, all)).path}`; } catch (e) { return e; } };
    const r0 = resolve("test-host:~/.bell/codex-1:10", all);
    ok(r0.path === "/.bell/codex-1" && r0.shown === "test-host:~/.bell/codex-1:10" && dec((await F.read(r0.path)).bytes) === "ring\n", "host:~/…: the file at that path of its home folder, its lines kept, a hidden folder's too, and before the host has said where its home is", r0.path);
    ok(F.homes()[0] === home, "where its home folder is, once a file of it was read", F.homes());
    const G = hostLocation(conn, { id: "fresh-home2", label: "test host", place: "test-host" });
    let early = null; try { resolve(`test-host:${home}/notes.md`, [G]); } catch (e) { early = e; }
    ok(early instanceof HomeUnknown && nameable(`test-host:${home}/notes.md`, [G]) && !G.homes().length, "host:/abs before that: not known yet, and never read as a path of the home folder", early?.message);
    const r1 = await resolveSoon(`test-host:${home}/notes.md:3-4`, [G]);
    ok(r1.path === "/notes.md" && r1.shown === "test-host:~/notes.md:3-4" && dec((await G.read(r1.path)).bytes) === "# notes\n", "…the host is asked: the same file, by the same address as ~/…", r1);
    ok((await resolveSoon(`test-host:${home}`, all)).path === "/" && resolve("test-host:~", all).path === "/", "the home folder itself, either way: the top");
    const out = await no("test-host:/etc/hosts"), near = await no(`test-host:${home}x/a`);
    ok(out instanceof OutsideHome && near instanceof OutsideHome && /^test-host:\/etc\/hosts is outside the home folder of test host, which is all that Files shows of it$/.test(out.message), "a path outside its home folder: refused, said so", [String(out), String(near)]);
    ok(addressOf(F, "/proj/a.txt") === "test-host:~/proj/a.txt" && addressOf(F, "/") === "test-host:~" && addressOf(F, "/~/x") === "test-host:~/~/x" && resolve("test-host:~/~/x", all).path === "/~/x" && addressOf(F, "/data:10") === null, "its files' addresses are written ~/…, as an agent there reads them, and read back as the same file", [addressOf(F, "/proj/a.txt"), addressOf(F, "/")]);
    // (the browser's own models, by the same addresses)
    const T = fileTools({ locations: () => all, may: () => "read" });
    const got = await Promise.all([`~/.bell/codex-1`, `${home}/.bell/codex-1`].map((p) => T.call("read", { path: `test-host:${p}` })));
    ok(got.every((x) => !x.isError && /ring/.test(x.text)) && got[0].text === got[1].text, "the browser's models read it by either address", got.map((x) => x.text));
    const ls = await T.call("ls", { path: "test-host:~/.bell" }), top = await T.call("volumes", {}), etc = await T.call("read", { path: "test-host:/etc/hosts" });
    ok(!ls.isError && /in\/\n/.test(ls.text) && /test-host:~ /.test(top.text) && etc.isError && /outside the home folder/.test(etc.text), "…list its folders, are told of it as host:~, and why one outside isn't read", [ls.text, top.text, etc.text]);
    // (a home folder that is a link: the file by its path through the link, and by the real one, is one)
    const way = join(root, "way"), linked = { ...conn, call: async (m, p, ms) => (m === "fs.home" ? { result: { home: way, real: home } } : conn.call(m, p, ms)) };
    symlinkSync(home, way);
    const W = hostLocation(linked, { id: "linked", label: "test host", place: "test-host" }), both = await Promise.all([way, home].map((h) => resolveSoon(`test-host:${h}/proj/a.txt`, [W])));
    ok(both.every((r) => r.path === "/proj/a.txt" && r.shown === "test-host:~/proj/a.txt") && dec((await W.read("/proj/a.txt")).bytes) === "one\n" && (await resolveSoon(`test-host:${home}`, [W])).path === "/", "a home folder that is a link: its files by either path, the link's or the real one, are the same", both.map((r) => r.path));
    // The same connection after a move: the two folders have a file of the same name.
    let current = home;
    const M = hostLocation({ ...conn, online: () => conn.online(), call: (m, p, ms) => m === "fs.home" ? Promise.resolve({ result: { home: current } }) : conn.call(m, p, ms) }, { id: "move", label: "test host", place: "test-host" });
    const read = (dir) => fileTools({ locations: () => [M], may: () => "read" }).call("read", { path: `test-host:${dir}/notes.md` });
    await read(home);
    away(true);
    current = join(root, "moved");
    mkdirSync(current);
    writeFileSync(join(current, "notes.md"), "new home");
    away(false);
    const fresh = await read(current), old = await read(home);
    const moved = /home folder was .* and is .* now: reload this page/;
    ok([fresh, old].every((x) => x.isError && !/new home/.test(x.text)) && moved.test(old.text), "after reconnecting with another home folder, nothing is read by an address, and the page is to be loaded again", [fresh.text, old.text]);
    // (a path the page had already, as an open tab's: neither read, nor listed, nor a file made there)
    const held = await Promise.all([M.read("/notes.md"), M.list("/"), M.create("/made.md", enc("x"))].map((x) => x.then(() => "done", (e) => e.message)));
    ok(held.every((x) => moved.test(x)) && !existsSync(join(current, "made.md")) && !existsSync(join(home, "made.md")), "…nor by a path the page had already, and nothing is made there", held);
    away(true); current = home; away(false);
    ok(!(await read(home)).isError && dec((await M.read("/notes.md")).bytes) === "# notes\n", "…its first home folder again: as before");
    current = join(root, "moved");
    M.close();
    // (the first thing asked while it's away: what is asked for connects it again, and it has another home folder then)
    const all4 = [["read", "/notes.md"], ["ls", ""], ["open", "/notes.md"]], shown = [], first = [];
    for (const [tool, rest] of all4) {
      let there = true, at = home;
      const heard = new Set(), N = hostLocation({ ...conn, online: () => there, onState: (f) => { heard.add(f); return () => heard.delete(f); }, ensure: async () => { there = true; for (const f of heard) f(); return true; }, call: (m, p, ms) => m === "fs.home" ? Promise.resolve({ result: { home: at } }) : conn.call(m, p, ms) }, { id: "again", label: "test host", place: "test-host" });
      const ask = () => fileTools({ locations: () => [N], may: () => "read", open: (_, e) => shown.push(e.path) }).call(tool, { path: `test-host:${home}${rest}` });
      const was = await ask();
      there = false; for (const f of heard) f();
      at = current;
      const n = shown.length, r = await ask();
      first.push([!was.isError, r.isError && moved.test(r.text) && !/new home/.test(r.text), shown.length === n, there, tool, r.text]);
      N.close();
    }
    ok(first.every((x) => x.slice(0, 4).every(Boolean)), "…also when the first question is what connects it again: never the new home's file of that name", first);
    // (asked on one connection, answered once there's another, whose home folder is another)
    {
      let at = home, gen = 0, hold = null;
      const heard = new Set(), again = (h) => { at = h; gen++; for (const f of [...heard]) f(); };
      const K = hostLocation({ ...conn, gen: () => gen, onState: (f) => { heard.add(f); return () => heard.delete(f); }, call: (m, p, ms) => (m !== "fs.home" ? conn.call(m, p, ms) : hold === null ? new Promise((r) => { hold = () => r({ result: { home } }); }) : Promise.resolve({ result: { home: at } })) }, { id: "late", label: "test host", place: "test-host" });
      const late = K.read("/notes.md").then((r) => dec(r.bytes), (e) => e.message);
      await until(() => hold, 3000);
      again(current); hold();
      ok((await late) === "new home" && K.homes()[0] === current, "an answer from the connection before isn't taken for this one's", [await late, K.homes()]);
      K.close();
    }
    F.close(); G.close(); W.close();
  }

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
    rmSync(dir(3), { recursive: true }); await until(() => n[3] === 1, 3000); mkdirSync(join(home, "f", String(3))); write(3, "two"); await new Promise((r) => setTimeout(r, 300)); await L.list("/many/2");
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
  {
    // (the same location over a connection whose host said that it takes a file in pieces)
    const said = [], over = {};
    const inPieces = { ...conn, saves: () => 1, call: (m, p, ms) => { said.push(m); return over[m]?.(p) ?? conn.call(m, p, ms); } };
    const M = hostLocation(inPieces, { id: H.transport.keys.id, label: "test host", place: "test-host" });
    const text = (c, n) => enc(`${c}é\r\n`.repeat(n / 5)), onDisk = (p) => readFileSync(join(home, p)), count = (m) => said.filter((x) => x === m).length;
    const one = text("a", 200_000), moved = [];
    await M.create("/proj/large.txt", one);
    const v1 = (await M.read("/proj/large.txt")).sha256;
    ok(count("fs.part") > 1 && count("fs.write") === 1 && Buffer.compare(onDisk("proj/large.txt"), one) === 0, "a large new file: sent in pieces, and it's what was meant", said);
    const two = text("b", 300_000), w = await M.writeIfUnchanged("/proj/large.txt", two, v1, undefined, undefined, { moved: (n) => moved.push(n) });
    ok(w.ok && w.version === (await L.read("/proj/large.txt")).sha256 && Buffer.compare(onDisk("proj/large.txt"), two) === 0 && moved.length > 1 && moved.at(-1) === two.length && moved.every((n, i) => !i || n > moved[i - 1]), "a large save: in pieces, told how much has arrived", [w, moved]);
    const no = await M.writeIfUnchanged("/proj/large.txt", one, v1);
    ok(no.conflict && no.current.version === w.version && Buffer.compare(onDisk("proj/large.txt"), two) === 0, "over a version that isn't there any more: a conflict, nothing written", no);
    ok((await M.writeIfUnchanged("/proj/not-there.txt", one, v1)).missing === true, "a file that's gone: missing");
    said.length = 0;
    const waited = [], [x, y] = await Promise.all([M.create("/proj/large-2.txt", one), M.writeIfUnchanged("/proj/large.txt", one, w.version, undefined, undefined, { moved: (n) => waited.push(n) })]);
    ok(waited[0] === undefined && waited.at(-1) === one.length, "the one that waits is told that the other moves, then of its own bytes", waited);
    ok(x.version && y.ok && count("fs.write") === 2 && said.lastIndexOf("fs.part") > said.indexOf("fs.write") && Buffer.compare(onDisk("proj/large-2.txt"), one) === 0 && Buffer.compare(onDisk("proj/large.txt"), one) === 0, "two at once: one after the other, both in pieces", said);
    // (what hasn't been handed to the connection counts as on its way)
    inPieces.takes = (n) => n; inPieces.left = () => 0; const lefts = [], both = () => lefts.push([M.left(), M.takes(0)]);
    y.version = (await M.writeIfUnchanged("/proj/large.txt", one, y.version, undefined, undefined, { moved: both })).version;
    ok(lefts[0][0] > 0 && lefts[0][0] < one.length && Math.abs(lefts[0][1] - lefts[0][0] * 4 / 3) < 1 && lefts.at(-1)[0] === 0 && M.left() === 0 && M.takes(3) === 4, "what is still to be sent is said, and counted for the time", lefts);
    said.length = 0; let n = 0;
    over["fs.part"] = (p) => (++n === 3 ? conn.call("fs.drop", { save: p.save }).then(() => conn.call("fs.part", p)) : undefined);
    const again = await M.writeIfUnchanged("/proj/large.txt", two, y.version);
    ok(again.ok && count("fs.write") === 1 && Buffer.compare(onDisk("proj/large.txt"), two) === 0, "the host has lost the pieces: the file goes in one call", [again, said]);
    said.length = 0; const stop = new AbortController();
    over["fs.part"] = () => { if (count("fs.part") === 2) stop.abort(); };
    const why = await reason(M.writeIfUnchanged("/proj/large.txt", one, again.version, undefined, undefined, { signal: stop.signal }));
    ok(why === "offline" && !count("fs.write") && Buffer.compare(onDisk("proj/large.txt"), two) === 0 && (await until(() => H.files.pieces.bytes === 0, 2000)), "given up: nothing written, and the host keeps nothing of it", [why, said]);
    said.length = 0; const stop2 = new AbortController(), news = [];
    over["fs.part"] = () => { if (count("fs.part") === 2) stop2.abort(); };
    ok((await reason(M.create("/proj/large-3.txt", one, undefined, { signal: stop2.signal }))) === "offline" && !count("fs.write") && !existsSync(join(home, "proj/large-3.txt")), "a new file given up: not made", said);
    delete over["fs.part"];
    await M.create("/proj/large-3.txt", one, undefined, { moved: (n) => news.push(n) });
    ok(news.at(-1) === one.length && news.length > 1 && Buffer.compare(onDisk("proj/large-3.txt"), one) === 0, "…and one told how much of it has arrived", news);
    said.length = 0;
    over["fs.part"] = () => Promise.resolve({ closed: { code: 1006, reason: "" } });
    ok((await reason(M.writeIfUnchanged("/proj/large.txt", one, again.version))) === "offline" && !count("fs.write"), "the connection lost among the pieces: said so, nothing written");
    delete over["fs.part"];
    said.length = 0;
    ok((await M.writeIfUnchanged("/proj/large.txt", enc("small"), again.version)).ok && said.join() === "fs.write", "a small file: in one call", said);
    M.close();
    for (const f of ["large.txt", "large-2.txt", "large-3.txt"]) unlinkSync(join(home, "proj", f));
  }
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

  // ---- the files this browser keeps (file-cache.ts): the location's reads, writes, moves and deletions
  {
    const rows = new Map(), k = (a, b) => JSON.stringify([a, b]);
    const cache = fileCache({ get: async (a, b) => rows.get(k(a, b)), put: async (r) => void rows.set(k(r.place, r.path), r), del: async (a, b) => void rows.delete(k(a, b)), seen: async () => [...rows.values()].map((r) => ({ place: r.place, path: r.path, at: 1, size: r.bytes.length })), clear: async () => rows.clear() });
    const calls = [];
    let answered = null; // (told of each answer before the location has it)
    const K = hostLocation({ ...conn, call: async (m, p, ms) => { calls.push(m); const r = await conn.call(m, p, ms); answered?.(m); return r; } }, { id: H.transport.keys.id, label: "test host", place: "test-host", cache });
    const text = async (p) => { const r = await K.recent(p); return r && dec(r.bytes); };
    writeFileSync(join(home, "keep.txt"), "first\n");
    ok((await K.recent("/keep.txt")) === null && L.recent === undefined, "nothing is kept of a file not read yet, nor by a location without a cache");
    const r1 = await K.read("/keep.txt");
    ok((await text("/keep.txt")) === "first\n" && (await K.recent("/keep.txt/")).sha256 === r1.sha256 && (await K.versions(["/keep.txt"]))[0].version === (await K.recent("/keep.txt")).version, "a file read is kept, with the version the host has");
    const w = await K.writeIfUnchanged("/keep.txt", enc("second\n"), r1.sha256);
    ok((await text("/keep.txt")) === "second\n" && (await K.recent("/keep.txt")).sha256 === w.sha256, "a file written is kept as written");
    writeFileSync(join(home, "keep.txt"), "theirs, longer\n");
    ok((await text("/keep.txt")) === "second\n" && (await K.versions(["/keep.txt"]))[0].version !== (await K.recent("/keep.txt")).version, "changed on the host: the kept one is known to be another version");
    ok("conflict" in (await K.writeIfUnchanged("/keep.txt", enc("mine\n"), (await K.recent("/keep.txt")).sha256)) && readFileSync(join(home, "keep.txt"), "utf8") === "theirs, longer\n", "a write on the kept version is a conflict, nothing written over");
    await K.create("/made.txt", enc("made\n"));
    ok((await text("/made.txt")) === "made\n" && (await K.versions(["/made.txt"]))[0].version === (await K.recent("/made.txt")).version, "a file made here is kept");
    await K.rename("/made.txt", "/moved.txt");
    ok((await K.recent("/made.txt")) === null && (await K.recent("/moved.txt")) === null, "moved: kept under neither name");
    await K.read("/moved.txt"); await K.trash("/moved.txt");
    ok((await K.recent("/moved.txt")) === null, "in the Trash: not kept");
    await K.read("/keep.txt"); rmSync(join(home, "keep.txt"));
    await K.versions(["/keep.txt"]);
    ok((await K.recent("/keep.txt")) === null, "found gone on the host: not kept");
    // (the 3D view's reads of a host's file: a refusal in the view's own words; the host away, the kept one)
    {
      let gone = false;
      const S = spaceFilesOf(hostLocation({ ...conn, online: () => !gone, ensure: async () => !gone, call: (m, p, ms) => (gone ? Promise.resolve({ closed: { code: 1006, reason: "not connected" } }) : conn.call(m, p, ms)) }, { id: H.transport.keys.id, label: "test host", place: "test-host", cache })), read = (max = 1000) => S.readUpTo("/room.space.json", max).then((r) => ({ text: dec(r.content), rev: r.entry.rev, kept: !!r.kept }), (e) => e.code);
      writeFileSync(join(home, "room.space.json"), "{}\n");
      const one = await read(), large = await read(2);
      ok(one.text === "{}\n" && !one.kept && large === "limit", "the 3D view's read of a host's file; one too large, as the view knows it", [one, large]);
      gone = true;
      const held = await read();
      gone = false;
      ok(held.text === "{}\n" && held.kept && held.rev === one.rev, "the host away: the space kept here, said to be that", held);
      rmSync(join(home, "room.space.json"));
      ok((await read()) === "missing", "deleted on the host: missing, as the view knows it", await read());
    }
    writeFileSync(join(home, "large.txt"), "x".repeat(100_000));
    await K.read("/large.txt"); calls.length = 0;
    const again = await K.read("/large.txt");
    ok(again.bytes.length === 100_000 && !calls.includes("fs.read"), "a larger file that hasn't changed isn't sent again", calls);
    writeFileSync(join(home, "large.txt"), "y".repeat(100_001));
    ok(dec((await K.read("/large.txt")).bytes) === "y".repeat(100_001), "one that has is");
    // (the host forgotten as the answer with one of its files comes)
    writeFileSync(join(home, "late.txt"), "late\n");
    let over = false;
    answered = (m) => { if (m === "fs.read" && !over) { over = true; K.close(); } };
    await K.read("/late.txt").catch(() => {});
    ok(over && ![...rows.values()].some((r) => r.path === "/late.txt") && (await K.recent("/large.txt")) === null, "a location let go keeps nothing more, not a file still on its way either, and shows nothing kept");
  }

  // ---- its folder saved in Cloud (host-copy.ts, a stand-in here): what's listed and read while the host is off
  {
    const drop = async () => { canReconnect = false; client.close(); await until(() => !conn.online(), 3000); for (const f of [...stateCbs]) f(); };
    const wake = async () => { canReconnect = true; await conn.ensure(); };
    if (!conn.online()) await wake();
    const files = { "/cc/a.txt": "a, saved\n", "/cc/b.txt": "b, saved\n" };
    let time = Date.now() - 60_000, there = true, late = false, looks = 0, forgot = 0, v = "saved:1";
    const copy = {
      look: async () => { looks++; return there ? { time } : null; }, older: () => late, about: () => null, home: () => home, forget() { forgot++; },
      list: async (d) => (d === home ? [{ name: "cc", dir: true, size: 0, mtime: 5, version: "saved:0" }] : d === home + "/cc" ? Object.keys(files).map((p) => ({ name: p.slice(4), dir: false, size: files[p].length, mtime: 5, version: v })) : null),
      read: async (a) => { const t = files[a.slice(home.length)]; return t === undefined ? null : { bytes: enc(t), version: v }; },
      version: async (a) => (files[a.slice(home.length)] === undefined ? null : v),
    };
    mkdirSync(join(home, "cc"));
    for (const n of ["a", "b", "live"]) writeFileSync(join(home, "cc", `${n}.txt`), `${n}, on the host\n`);
    const C = hostLocation(conn, { id: "copied", label: "test host", place: "t", copy, copyAfterMs: 100 });
    let toldC = 0; C.onChange(() => toldC++);
    ok(dec((await C.read("/cc/live.txt")).bytes) === "live, on the host\n" && looks === 0 && C.copied() === null, "the host on: its own files, and the copy isn't asked for");
    let textB = "", textA = "";
    const dB = new LocationDoc(C, "/cc/b.txt", { text: (t) => { textB = t; }, state() {} });
    await until(() => dB.state().kind === "clean", 5000);
    toldC = 0;
    await drop();
    ok(await until(() => C.copied() !== null && toldC > 0, 3000) && C.copied().time === time, "the host off: that a copy stands in is found by itself, told, with when it was saved");
    ok(C.status() === "offline" && !C.writable(), "…still offline, and nothing is written from here");
    ok((await C.list("/")).map((e) => e.path).join() === "/cc" && (await C.list("/cc")).map((e) => e.path).join() === "/cc/a.txt,/cc/b.txt", "its folders are listed from the copy");
    const source = placeIOOf(C);
    const liveOnly = await reason(source.read("/cc/a.txt", { live: true }));
    ok(liveOnly === "offline" && source.saved(), "a live read refuses a saved copy when the host goes away", liveOnly);
    const ra = await C.read("/cc/a.txt");
    ok(dec(ra.bytes) === "a, saved\n" && ra.version === v && C.copied("/cc/a.txt"), "a file is read from it, and said to be");
    ok((await C.versions(["/cc/a.txt"]))[0].version === v, "a file read from the copy is compared with the copy");
    ok(C.copied("/cc/b.txt") === null && (await reason(C.versions(["/cc/b.txt"]))) === "offline", "a file read from the host itself isn't: of it the copy says nothing");
    for (const f of [...stateCbs]) f();
    await new Promise((r) => setTimeout(r, 300));
    ok(textB === "b, on the host\n", "…so the document open on it keeps the host's text", textB);
    ok((await reason(C.read("/cc/live2.txt"))) === "offline" && (await reason(C.list("/other"))) === "offline", "what the copy doesn't have: not connected, never \"gone\"");
    ok((await reason(C.read("/cc/a.txt", { max: 1 }))) === "too_large" && (await C.read("/cc/a.txt", { max: 1000 })).version === v, "a file of the copy larger than is wanted: refused by its size");
    // (a download of it: the copy's too, whatever is shown of the file)
    const parts = []; await C.readInParts("/cc/b.txt", (b, size) => parts.push([dec(b), size]));
    const folder = await download(C, "/cc", true), inZip = dec(new Uint8Array(await folder.data.arrayBuffer()));
    ok(JSON.stringify(parts) === JSON.stringify([["b, saved\n", 9]]) && C.copied("/cc/b.txt") === null, "a file is downloaded from the copy", parts);
    ok(folder.name === "cc.zip" && inZip.includes("cc/a.txta, saved\n") && inZip.includes("cc/b.txtb, saved\n") && !inZip.includes("on the host"), "…and a folder, as a .zip", inZip);
    // (a part of the copy that isn't there: that file left out and said; and a folder begun from the copy is the copy's to
    //  its end, one begun from the host the host's, whichever is there meanwhile)
    const whole = copy.read;
    copy.read = async (a) => { if (a.endsWith("a.txt")) throw Object.assign(new Error("gone"), { kind: "MissingBlob" }); return whole(a); };
    const lacks = await download(C, "/cc", true).catch((e) => e);
    copy.read = whole;
    ok(lacks.data && leftWords(lacks.left) === "a.txt (not in the saved copy)" && dec(new Uint8Array(await lacks.data.arrayBuffer())).includes("b, saved"), "\u2026one of its files not whole in the copy: left out and said", lacks.left ?? String(lacks));
    await wake(); away(true); await until(() => C.copied() !== null, 3000);
    const zipOf = (moved) => download(C, "/cc", true, { moved: (m) => { if (m.done === 1) moved(); } }).then(async (d) => dec(new Uint8Array(await d.data.arrayBuffer())), (e) => String(e));
    const mixed = await zipOf(() => away(false));
    ok(conn.online() && mixed.includes("a, saved") && mixed.includes("b, saved") && !mixed.includes("on the host"), "\u2026the host back on the way: the copy's to its end", mixed);
    let off = 0;
    const live = await zipOf(() => { if (!off++) { away(true); setTimeout(away, 600, false); } });
    ok(["a", "b", "live"].every((n) => live.includes(`${n}, on the host`)) && !live.includes("saved"), "\u2026and the host gone for a moment on the way: waited for, never the copy's files among its own", live);
    await drop(); await until(() => C.copied() !== null, 3000);
    ok((await reason(C.readInParts("/cc/live2.txt", () => {}))) === "offline" && (await reason(C.walk("/other", { files: 9, bytes: 99 }))) === "offline", "…one it doesn't have isn't");
    ok((await reason(C.writeIfUnchanged("/cc/a.txt", enc("x"), ra.sha256))) === "offline" && (await reason(C.create("/cc/n.txt", enc("x")))) === "offline" && (await reason(C.trash("/cc/a.txt"))) === "offline", "nothing is changed through it");
    const dA = new LocationDoc(C, "/cc/a.txt", { text: (t) => { textA = t; }, state() {} });
    ok(await until(() => dA.state().kind === "clean" && textA === "a, saved\n", 5000), "a document opens from the copy", dA.state());
    toldC = 0;
    await wake();
    ok(await until(() => textA === "a, on the host\n", 8000) && C.copied() === null && C.writable(), "the host back: the document shows its file, live again", textA);
    ok(toldC > 0 && C.copied("/cc/a.txt") === null && dec((await C.read("/cc/a.txt")).bytes) === "a, on the host\n", "…and every read is the host's");
    // (a copy saved from another home folder: none of its files is taken for this one's)
    copy.home = () => join(home, "cc");
    await drop(); await until(() => C.copied() !== null, 3000);
    const other = await reason(C.read("/a.txt")), others = await reason(C.list("/"));
    ok(other === "home_moved" && others === "home_moved", "a copy of another home folder than the host's: nothing is read from it", { other, others });
    copy.home = () => home;
    await wake();
    there = false;
    await drop();
    await new Promise((r) => setTimeout(r, 400));
    ok(C.copied() === null && (await reason(C.list("/cc"))) === "offline", "no copy: offline, as before");
    there = true; toldC = 0; C.copyChanged();
    ok(await until(() => C.copied() !== null && toldC > 0, 3000), "a copy there is one of now, with the host still off: told at once", C.copied());
    there = false; toldC = 0; C.copyChanged();
    ok(await until(() => C.copied() === null && toldC > 0, 3000) && C.status() === "offline", "…and deleted: told at once too, and none stands in any more", C.copied());
    late = "older"; toldC = 0; C.copyChanged();
    ok(await until(() => C.notShown() && toldC > 0, 3000) && (await reason(C.list("/cc"))) === "offline" && C.copied() === null, "the copy that's offered is older than one seen before: told, and nothing is read from it");
    {
      const was = copy.look;
      copy.look = async () => { throw new NotDevice(); };
      await wake(); await drop(); await new Promise((r) => setTimeout(r, 400));
      const e = await C.list("/cc").then(() => null, (x) => x);
      ok(C.copied() === null && e?.reason === "offline" && /isn't one of your account's devices\. Approve it from another one first/.test(e.message), "a browser the site gives nothing of the copy: told why", e?.message);
      // (one that was asked about before: what the site gives this browser comes first)
      ok(late === "older" && C.notShown() === "barred" && C.older() === null, "…also where its copy was older than one seen before: that isn't asked about any more", C.notShown());
      copy.look = was; toldC = 0; C.copyChanged();
      ok(await until(() => C.notShown() === "older" && toldC > 0, 3000), "…and is again once this browser is one of the account's devices", C.notShown());
      // (the older copy is asked for, and just then this browser isn't one of them any more)
      copy.asks = () => ({ snapshot: "s1" }); copy.yes = () => { copy.look = async () => { throw new NotDevice(); }; };
      const why = await C.openOlder("s1").then(String, (x) => x.message);
      ok(/isn't one of your account's devices\. Approve it from another one first/.test(why), "the older copy is to be opened, and the site gives this browser nothing any more: told why", why);
      copy.look = was; delete copy.asks; delete copy.yes; C.copyChanged(); await until(() => C.notShown() === "older", 3000);
    }
    await wake();
    dA.close(); dB.close(); C.close();
    ok(forgot > 0 && C.copied() === null, "closed: what it held of the copy is let go", forgot);
  }

  // ---- for a download: a file of any size in parts, and a folder as a .zip
  {
    const big = Buffer.alloc(3_000_001); for (let i = 0; i < big.length; i += 4) big.writeUInt32LE((i * 2654435761) >>> 0, Math.min(i, big.length - 4));
    writeFileSync(join(home, "big.bin"), big);
    const got = async (p, o) => { const parts = []; await L.readInParts(p, (b, size) => { parts.push(b); o?.part?.(parts.length, size); }, o); return Buffer.concat(parts); };
    let sizes = new Set();
    ok(big.equals(await got("/big.bin", { part: (_, s) => sizes.add(s) })) && [...sizes].join() === String(big.length), "in parts: every byte, in order, with the whole size");
    writeFileSync(join(home, "none.txt"), "");
    ok((await got("/none.txt")).length === 0 && (await reason(got("/not-there"))) === "not_found", "an empty file; one that isn't there is an error");
    ok(big.equals(await got("/big.bin", { part: (n) => { if (n === 5) client.close(); } })), "the connection drops on the way: on from there once it's back, the same bytes");
    ok((await reason(got("/big.bin", { part: (n) => { if (n === 3) writeFileSync(join(home, "big.bin"), big.subarray(1)); } }))) === "conflict", "changed on the way: an error, never half of each");
    writeFileSync(join(home, "big.bin"), big);
    const stop = new AbortController(); let after = 0;
    ok((await reason(got("/big.bin", { signal: stop.signal, part: (n) => { if (n === 2) stop.abort(); if (n > 2) after++; } }))) === "stopped" && after === 0, "stopped: at once", after);
    truncateSync(join(home, "big.bin"), READ_MAX + 1);
    const said = await L.read("/big.bin").catch((e) => e), calls = [], call = conn.call;
    conn.call = (m, p, ms) => { calls.push(m); return call(m, p, ms); };
    const twice = await L.read("/big.bin").catch((e) => e);
    conn.call = call;
    ok(said.code === "too_large" && said.message === "too large to open here (64 MB)" && twice.code === "too_large" && !calls.includes("fs.read"), "too large to open: said with its size, and its bytes not asked for again", { said: said.message, calls });

    // (no more of it than is wanted: a larger one is refused by its first part, and it's opened all the same by who takes it)
    writeFileSync(join(home, "big.bin"), big);
    {
      const lens = []; conn.call = (m, p, ms) => { if (m === "fs.read") lens.push(p.length ?? 0); return call(m, p, ms); };
      const over = await L.read("/big.bin", { max: big.length - 1 }).catch((e) => e), asked = lens.length;
      ok(over.code === "too_large" && asked === 1 && lens[0] > 0 && lens[0] <= 1 << 17, "larger than is wanted: refused by its size, one small part read", { over: over.message, lens });
      ok(big.equals(Buffer.from((await L.read("/big.bin", { max: big.length })).bytes)) && lens.length === 3 && big.equals(Buffer.from((await L.read("/big.bin")).bytes)), "…as large as that, or with no limit: every byte", lens);
      const s0 = new AbortController(); conn.call = (m, p, ms) => { if (m === "fs.read") { lens.push(0); s0.abort(); } return call(m, p, ms); };
      const n0 = lens.length;
      ok((await reason(L.read("/big.bin", { max: big.length, signal: s0.signal }))) === "stopped" && lens.length === n0 + 1, "stopped: no other part is asked for", lens.length - n0);
      conn.call = call;
    }

    const tree = join(home, "tree");
    mkdirSync(join(tree, "a", "empty"), { recursive: true });
    writeFileSync(join(tree, "a", "b.bin"), big);
    writeFileSync(join(tree, ".hidden"), "h"); writeFileSync(join(tree, "zero"), ""); writeFileSync(join(tree, "caf\u00e9.txt"), "x\n");
    writeFileSync(join(tree, "..\\up.txt"), "back"); writeFileSync(join(tree, "no.txt"), "secret"); chmodSync(join(tree, "no.txt"), 0);
    symlinkSync(tree, join(tree, "round")); symlinkSync("/etc/hostname", join(tree, "out"));
    const seen = [], z = await download(L, "/tree", true, { moved: (m) => seen.push({ ...m }) }), at = join(root, "t.zip");
    writeFileSync(at, new Uint8Array(await z.data.arrayBuffer()));
    const inside = JSON.parse(execFileSync("python3", ["-I", "-c", "import zipfile,sys,json,hashlib\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps({i.filename:[i.file_size,hashlib.sha256(z.read(i)).hexdigest(),i.date_time[0]] for i in z.infolist()}))", at]).toString());
    const root0 = process.getuid?.() === 0;
    ok(z.name === "tree.zip" && Object.keys(inside).filter((x) => x !== "tree/no.txt").sort().join() === ["tree/", "tree/.hidden", "tree/.._up.txt", "tree/a/", "tree/a/b.bin", "tree/a/empty/", "tree/caf\u00e9.txt", "tree/zero"].sort().join(), "a folder's .zip: its files, hidden and empty ones too, names no unzip could take for a path elsewhere", Object.keys(inside));
    ok(inside["tree/a/b.bin"][1] === createHash("sha256").update(big).digest("hex") && inside["tree/a/b.bin"][2] === new Date().getFullYear(), "\u2026with their bytes and times", inside["tree/a/b.bin"]);
    ok(leftWords(z.left) === (root0 ? "2 links" : "no.txt (can't be read) and 2 links"), "\u2026and says what was left out: the links, and what can't be read, by name", z.left);
    ok(seen.at(-1).done === seen.at(-1).total - (root0 ? 0 : 1) && seen.at(-1).size >= big.length, "\u2026told how far it is", seen.at(-1));
    ok((await reason(L.walk("/tree", { files: 3, folders: 100, bytes: 1e9 }))) === "too_large" && (await reason(L.walk("/tree", { files: 100, folders: 1, bytes: 1e9 }))) === "too_large" && (await reason(L.walk("/tree", { files: 100, folders: 100, bytes: 1000 }))) === "too_large", "more files, or bytes, than one download takes: refused before any is read");

    // ---- each file in its own folder, whatever this device can't call it
    const names = async (z) => { const at = join(root, "n.zip"); writeFileSync(at, new Uint8Array(await z.data.arrayBuffer())); return JSON.parse(execFileSync("python3", ["-I", "-c", "import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps({i.filename:z.read(i).decode() for i in z.infolist()}))", at]).toString()); };
    for (const [d, f] of [["a:b", "first.txt"], ["a_b", "second.txt"], ["a_b/x:y", "third.txt"], ["a_b/x_y", "fourth.txt"]]) { mkdirSync(join(home, "alike", d), { recursive: true }); writeFileSync(join(home, "alike", d, f), f); }
    const alike = await names(await download(L, "/alike", true));
    ok(JSON.stringify(Object.keys(alike).sort()) === JSON.stringify(["alike/", "alike/a_b (2)/", "alike/a_b (2)/second.txt", "alike/a_b (2)/x_y (2)/", "alike/a_b (2)/x_y (2)/fourth.txt", "alike/a_b (2)/x_y/", "alike/a_b (2)/x_y/third.txt", "alike/a_b/", "alike/a_b/first.txt"]), "folders whose names come out the same: each apart, with its own files", alike);

    // ---- what changes while it's downloaded: that one left out and said, the others there
    mkdirSync(join(home, "moving", "gone"), { recursive: true });
    for (const n of ["1.txt", "2.txt", "3.txt"]) writeFileSync(join(home, "moving", n), n);
    writeFileSync(join(home, "moving", "gone", "4.txt"), "4");
    let turned = false;
    const moving = await download(L, "/moving", true, { moved: (m) => { if (m.done !== 1 || turned) return; turned = true; unlinkSync(join(home, "moving", "2.txt")); mkdirSync(join(home, "moving", "2.txt")); rmSync(join(home, "moving", "gone"), { recursive: true }); writeFileSync(join(home, "moving", "gone"), ""); } }).catch((e) => e);
    const had = moving.data ? await names(moving) : {};
    ok(had["moving/1.txt"] === "1.txt" && had["moving/3.txt"] === "3.txt" && !("moving/2.txt" in had) && !("moving/gone/4.txt" in had), "a file that's a folder by the time it's read, and a folder that's a file: the others are saved", moving.data ? had : moving.reason);
    ok(!!moving.data && /^2\.txt \(changed meanwhile\) and gone\/4\.txt \((changed|gone) meanwhile\)$/.test(leftWords(moving.left)), "\u2026and those two are said to be left out, by name", moving.left);
    let gap = 0; const twoFiles = await download(L, "/moving", true, { moved: (m) => { if (m.done === 1 && !gap++) { away(true); setTimeout(away, 300, false); } } }).catch((e) => e);
    ok(gap > 0 && !!twoFiles.data && (await names(twoFiles))["moving/3.txt"] === "3.txt", "the connection drops between two files: the rest once it's back", twoFiles.message);
    if (!root0) {
      mkdirSync(join(home, "shut")); writeFileSync(join(home, "shut", "only.txt"), "x"); chmodSync(join(home, "shut", "only.txt"), 0);
      ok((await reason(download(L, "/shut", true))) === "denied", "none of its files can be read: an error, not a .zip of nothing");
    }

    // ---- stopped: nothing more is asked for, and nothing waited for
    const count = (hold) => { const c = { sent: [], conn: { ...conn, call: (m, p, ms) => { c.sent.push(m); return m === hold ? new Promise((go) => { c.go = () => go(conn.call(m, p, ms)); }) : conn.call(m, p, ms); } } }; return c; };
    writeFileSync(join(home, "big.bin"), big);
    const c1 = count("fs.home"), L1 = hostLocation(c1.conn, { id: "other", label: "test host", place: "x" }), s1 = new AbortController();
    const held = reason(L1.readInParts("/big.bin", () => {}, { signal: s1.signal }));
    await until(() => !!c1.go);
    s1.abort();
    const soon = await Promise.race([held, new Promise((r) => setTimeout(r, 1000, "still waiting"))]);
    c1.go(); await new Promise((r) => setTimeout(r, 100));
    ok(soon === "stopped" && !c1.sent.includes("fs.read"), "stopped before the host has said where its home is: at once, and nothing read after", { soon, sent: c1.sent });
    const c2 = count(), L2 = hostLocation(c2.conn, { id: "other2", label: "test host", place: "y" }), s2 = new AbortController();
    let parts = 0, asked = 0;
    const r2 = await reason(L2.readInParts("/big.bin", () => { if (++parts === 2) { s2.abort(); asked = c2.sent.length; } }, { signal: s2.signal }));
    await new Promise((r) => setTimeout(r, 100));
    ok(r2 === "stopped" && parts === 2 && c2.sent.length === asked, "stopped as a part arrives: no other part is asked for", { r2, parts, after: c2.sent.length - asked });
    let up; const c3 = { sent: [], online: () => false, ensure: () => new Promise((r) => { up = r; }), call: async (m) => { c3.sent.push(m); return { result: { home: "/h" } }; }, onNotify: () => () => {}, onState: () => () => {} };
    const L3 = hostLocation(c3, { id: "other3", label: "test host", place: "z" }), s3 = new AbortController(), r3 = reason(L3.readInParts("/x", () => {}, { signal: s3.signal }));
    await until(() => !!up);
    s3.abort();
    const soon3 = await Promise.race([r3, new Promise((r) => setTimeout(r, 1000, "still waiting"))]);
    ok(soon3 === "stopped", "\u2026and while the host is being reached: at once", soon3);
    up(false); L1.close(); L2.close(); L3.close();
  }

  // The page asks for the comparison even if the host predates the checked reply.
  {
    const d = "/checked", one = join(home, d, "one");
    mkdirSync(join(home, d, "empty"), { recursive: true }); writeFileSync(one, "one");
    symlinkSync("one", join(home, d, "inside")); symlinkSync("../notes.md", join(home, d, "outside")); symlinkSync("gone", join(home, d, "gone"));
    const io = placeIOOf(L), l = await io.listWhole(d, { live: true });
    const rows = [["empty", -1, ""], ...["gone", "inside"].map(n => [n,-2,l.links?.get(n)]), ["one", 3, (await io.read(d + "/one")).etag], ["outside", -2, l.links?.get("outside")]];
    const folder = { files: 1, sum: createHash("sha256").update(JSON.stringify(rows)).digest("hex") };
    const sent = [], original = conn.call;
    conn.call = async (...args) => { const r = await original(...args); if (args[0] === "fs.trash") sent.push([args[1],r.result]); return r; };
    const undo = await io.trash(d, { folder }).catch(e => e.message);
    conn.call = original;
    ok(typeof undo === "function" && l.links?.size === 3 && sent[0]?.[0].expect?.sum === folder.sum && sent[0][1]?.checked === true, "the host checks files, empty folders and relative links in the Trash", [sent, String(undo)]);
    if (typeof undo === "function") await undo();
    writeFileSync(one,"newer");
    const why = await reason(io.trash(d, {folder}));
    ok(why === "conflict" && existsSync(one) && readFileSync(one, "utf8") === "newer", "a changed original is restored and the conflict reaches the page", why);
    // (its time over, the host at it still: the word the Files tree says "may be in the Trash" by; the host finishes)
    {
      const now = await io.listWhole(d, { live: true });
      const rows2 = rows.map(([p, n, v]) => (p === "one" ? [p, 5, now.entries.find((e) => e.name === "one").version] : [p, n, v]));
      const folder2 = { files: 1, sum: createHash("sha256").update(JSON.stringify(rows2)).digest("hex") };
      let done; conn.call = (...args) => { const r = original(...args); if (args[0] !== "fs.trash") return r; done = r; return Promise.resolve({ timeout: true }); };
      const code = await io.trash(d, { folder: folder2 }).then(() => null, (e) => e.code); conn.call = original;
      const r = await done;
      ok(code === "offline" && r.result?.checked === true && !existsSync(join(home, d)), "no answer to a checked folder in time: the page has no answer to go by, and the host finishes", [code, r]);
    }
    let asked = 0, got;
    const old = hostLocation({ ...conn, call: async (m,p) => {
      if (m === "fs.trash") { asked++; got = p.expect; return {result:{id:"old", path:p.path}}; }
      return {result:m === "fs.home" ? {home:"/old"} : {items:[]}};
    } }, { id:"old",label:"old",place:"old" });
    const did = await placeIOOf(old).trash("/folder", {folder});
    ok(asked === 1 && got?.sum === folder.sum && typeof did === "function", "older host without checked accepts one request and the page does not repeat it");
    old.close();
  }

  // ---- a folder of more files than the host gives at once: its list says it isn't whole; the whole one has every file, or is refused
  {
    mkdirSync(join(home, "great-many"));
    for (let i = 0; i < 5200; i++) writeFileSync(join(home, "great-many", `f${i}.txt`), "x");
    const io = placeIOOf(L), some = await io.list("/great-many"), { entries: all } = await io.listWhole("/great-many", { live: true });
    ok(some.truncated === true && some.entries.length === 5000, "a folder of 5,200 files: its list says it isn't whole", [some.truncated, some.entries.length]);
    ok(all.length === 5200 && new Set(all.map((e) => e.name)).size === 5200 && all.every((e) => e.kind === "file" && e.version), "\u2026and the whole one has every file, each with its version", all.length);
    writeFileSync(join(home, "great-many", "one-more.txt"), "x");
    ok((await io.listWhole("/great-many", { live: true })).entries.some((e) => e.name === "one-more.txt"), "\u2026one added since is in the next");
    mkdirSync(join(home, "linked"));
    writeFileSync(join(home, "linked", "a.txt"), "x");
    symlinkSync(join(home, "linked", "a.txt"), join(home, "linked", "to-a")); symlinkSync(join(home, "nowhere"), join(home, "linked", "to-nothing")); symlinkSync(join(home, ".sagebrush-host"), join(home, "linked", "to-host"));
    const linked = await io.listWhole("/linked", { live: true });
    ok(linked.left === 2 && linked.entries.map((e) => e.name).join() === "a.txt,to-a", "\u2026and says how many links in it can't be followed (one leads nowhere, one into the host's own folder)", linked);
    ok(!("truncated" in (await io.list("/"))), "a list that is whole doesn't say otherwise");
    // (hosts that answer otherwise: `answer` is what they say to fs.list)
    const entries = Array.from({ length: 5 }, (_, i) => ({ name: `f${i}`, kind: "file", size: 1, mtime: 1, etag: "e" }));
    const from = async (answer) => { const c = { online: () => true, ensure: async () => true, onNotify: () => () => {}, onState: () => () => {}, call: async (m) => (m === "fs.list" ? answer() : { result: { home: "/h" } }) }; const X = hostLocation(c, { id: "whole", label: "old host", place: "o" }); try { return await placeIOOf(X).listWhole("/d", { live: true }).then((l) => l.entries.length, (e) => e.message); } finally { X.close(); } };
    const is = [await from(() => ({ result: { entries, total: 5, version: "1" } })), await from(() => ({ result: { entries, truncated: true } })), await from(() => ({ result: { entries } })), await from(() => ({ result: { entries, total: 5, version: "1", truncated: true } })), await from(() => { throw new Error("no answer in time"); })];
    ok(is[0] === 5 && /more than Sagebrush there lists/.test(is[1]) && /doesn't say whether/.test(is[2]) && /more than Sagebrush there lists/.test(is[3]) && typeof is[4] === "string", "a list cut short, one from a host that doesn't say how many there are, and one that doesn't come: none is taken for whole", is);
  }

  // ---- a folder's listing, by a stand-in for the host: pages of at most 5000, a version that changes with the folder
  {
    const file = (name, size = 0) => ({ name, kind: "file", size, mtime: 0 }), dir = (name) => ({ name, kind: "dir" });
    /** folders by path; `change(path, offset)`: called before each answer */
    const host = (folders, change = () => {}) => { const v = {}; return async (_m, { path, offset, limit }) => { change(path, offset, () => { v[path] = (v[path] ?? 0) + 1; }); const e = folders[path]; if (e instanceof Error) throw e; return { entries: e.slice(offset, offset + Math.min(limit, 5000)), total: e.length, version: String(v[path] ?? 0) }; }; };
    const abs = async (p) => p, quick = { wait: async () => {} }, code = (reason) => Object.assign(new Error(reason), { reason, code: reason });
    const go = (folders, change, max = DOWNLOAD_MAX) => walk(host(folders, change), abs, "/d", max, quick);
    const many = (n, p = "f") => Array.from({ length: n }, (_, i) => file(p + String(i).padStart(5, "0")));

    const d = many(2006); let cut = 0;
    const w = await go({ "/d": d }, (_p, offset, changed) => { if (offset && cut < 4) { cut++; d.shift(); changed(); } });
    ok(w.files.length === 2006 - cut && cut > 0 && d.every((e, i) => w.files[i].path === `/d/${e.name}`), "a folder that changes between two pages of its list: every file that's still there", { files: w.files.length, cut });
    const never = (path) => (p, offset, changed) => { if (p === path && offset) changed(); };
    const r = await go({ "/d": many(6000) }, never("/d")).catch((e) => e);
    ok(r.reason === "conflict" && /kept changing/.test(r.message), "one that never holds still: an error, never some of its files", r.files?.length ?? r.message);
    const sub = await go({ "/d": [file("a"), dir("busy"), dir("ok")], "/d/busy": many(6000), "/d/ok": [file("b")] }, never("/d/busy"));
    ok(sub.files.map((f) => f.path).join() === "/d/a,/d/ok/b" && sub.folders.join() === "/d/ok" && sub.left.others === 1 && sub.left.first[0].path === "/d/busy/", "\u2026one inside it: left out and said, the rest there", sub.left);
    const short = await walk(async (_m, { offset }) => ({ entries: offset ? [] : [file("a")], total: 3, version: "1" }), abs, "/d", DOWNLOAD_MAX, quick).catch((e) => e);
    ok(short.reason === "conflict", "a list that ends before its own total: an error, never taken for all", short.files ?? short.message);
    const turned = await go({ "/d": [file("a"), dir("was"), dir("no"), dir("left")], "/d/was": code("not_a_folder"), "/d/no": code("denied"), "/d/left": code("not_found") });
    ok(turned.files.length === 1 && leftWords(turned.left) === "/d/was/ (changed meanwhile), /d/no/ (can't be read) and /d/left/ (gone meanwhile)", "a folder that's a file by then, closed, or gone: left out, each with why", turned.left);
    ok((await reason(go({ "/d": [file("a"), dir("s")], "/d/s": code("offline") }))) === "offline", "\u2026the host away: an error, never a folder left out");
    const odd = await go({ "/d": [file("a"), file(".."), file("x/y"), { name: "pipe", kind: "other" }, { name: "l", kind: "link" }] });
    ok(odd.files.length === 1 && odd.left.others === 3 && odd.left.links === 1, "names that can't be kept, and what isn't a file: counted as left out", odd.left);

    // ---- the limit: 20,000 files and 20,000 folders, wherever they are
    const n = DOWNLOAD_MAX.files, tooMany = async (f) => { const e = await go(f).catch((x) => x); return e.reason === "too_large" ? e.message : `${e.files?.length ?? e} files`; };
    const full = async (f) => { const e = await go(f).catch((x) => x); return e.files?.length === n; };
    ok(n === 20_000 && (await full({ "/d": many(n) })) && (await full({ "/d": [dir("s")], "/d/s": many(n) })) && (await full({ "/d": [...many(n), { name: "l", kind: "link" }] })) && (await full({ "/d": [dir("s"), dir("t"), ...many(10_000)], "/d/s": many(4000), "/d/t": [dir("u"), ...many(5999)], "/d/t/u": many(1) })), "20,000 files: taken, in one folder or several, links not counted");
    const said = [await tooMany({ "/d": many(n + 1) }), await tooMany({ "/d": [dir("s")], "/d/s": many(n + 1) }), await tooMany({ "/d": [dir("s"), ...many(n)], "/d/s": many(1) })];
    ok(said.every((x) => /^more than 20,000 files,/.test(x)), "\u2026one more: refused, wherever it is", said);
    const dirs = Array.from({ length: n }, (_, i) => dir(`d${i}`)), empty = Object.fromEntries(dirs.map((x) => [`/d/${x.name}`, []]));
    const both = await go({ ...empty, "/d": [...dirs, ...many(n)] }).catch((e) => e);
    ok(both.files?.length === n && both.folders.length === n, "20,000 folders beside them: taken too", both.message);
    const more = await tooMany({ ...empty, "/d": [...dirs, dir("e")], "/d/e": [] });
    ok(/^more than 20,000 folders,/.test(more), "\u2026one more folder: refused, said as folders", more);
    // (links and what isn't a file: left out, but looked at, so they're bounded too)
    const links = (n) => Array.from({ length: n }, (_, i) => ({ name: `l${i}`, kind: "link" })), half = ENTRIES_MAX / 2;
    const all = await go({ "/d": [dir("s"), ...links(half - 1)], "/d/s": links(half) }).catch((e) => e);
    ok(all.left?.links === ENTRIES_MAX - 1, "links, as many as are looked at for one download: counted as left out", all.message);
    const over = await tooMany({ "/d": [dir("s"), ...links(half)], "/d/s": links(half) });
    ok(/^more than 100,000 files, folders and links,/.test(over), "\u2026one more, in one folder or several: refused", over);
    for (const kind of ["link", "other", undefined]) {
      let asked = 0;
      const e = await walk(async (_m, { offset, limit }) => { if (++asked > 200) throw code("denied"); return { entries: Array.from({ length: limit }, (_, i) => ({ name: `x${offset + i}`, kind })), total: offset + 2 * limit, version: "1" }; }, abs, "/d", DOWNLOAD_MAX, quick).catch((e) => e);
      ok(e.reason === "too_large" && asked === 51, `a list of nothing but ${kind === "link" ? "links" : kind ? "what isn't a file" : "what has no kind"}, and no end: given up`, { asked, said: e.message });
    }
  }
} finally {
  clearInterval(pump);
  L.close();
  try { client?.close(); } catch {}
  await H.stop?.();
  if (process.env.KEEP !== "1") rmSync(root, { recursive: true, force: true });
}
done();
