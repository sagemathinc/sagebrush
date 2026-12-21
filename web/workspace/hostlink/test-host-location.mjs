// ci: web-runner order=612 runner=bun
// A paired host's files as a Files location (web/workspace/hostlink/host-location.ts) against the assembled host
// (host/src/main.ts): its home folder at the top, folders listed (links shown as what they lead to; the host's own
// folder never), a file read and written only over the version read (a change made meanwhile is a conflict with what's
// there now, a file gone is missing, never a throw), create / rename / mkdir never over anything, the Trash and a
// restore, a folder's change told (fs.watch, this connection only), a refusal said in words, and the connection
// dropping (offline, nothing written) and coming back (the watches made again).
//   bun web/workspace/hostlink/test-host-location.mjs
import { mkdirSync, readFileSync, symlinkSync, writeFileSync, utimesSync, statSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../../../host/src/main.ts";
import { newDevice, pairedClient } from "../../../host/test/client.mjs";
import { check, tempHome, until } from "../../../host/test/kit.mjs";
import { hostLocation, HOST_TRASH_DIR, WATCH_MAX } from "./host-location.ts";

const { ok, done } = check("host-location");
const home = tempHome();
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
  // (watches stay bounded: the oldest let go)
  for (let i = 0; i < WATCH_MAX + 5; i++) { mkdirSync(join(home, "many", String(i)), { recursive: true }); await L.list(`/many/${i}`); }
  ok(true, "listing more folders than the watch limit doesn't fail");

  // ---- big files
  const big = new Uint8Array(9 << 20).fill(65);
  ok((await reason(L.writeIfUnchanged("/proj/a.txt", big, "x"))) === "too_large", "a save bigger than one call: refused in words before it's sent");
  writeFileSync(join(home, "big.bin"), Buffer.alloc(9 << 20, 66));
  const rb = await L.read("/big.bin");
  ok(rb.bytes.length === 9 << 20 && rb.bytes[0] === 66 && rb.bytes[(9 << 20) - 1] === 66, "a file bigger than one read is read whole, slice by slice");

  // ---- offline, then back
  canReconnect = false;
  client.close();
  await until(() => !conn.online(), 3000);
  for (const f of stateCbs) f();
  ok(L.status() === "offline" && !L.writable(), "the connection gone: offline, not writable");
  const off = await reason(L.writeIfUnchanged("/notes.md", enc("lost?"), "x"));
  ok(off === "offline" && readFileSync(join(home, "notes.md"), "utf8") === "# notes\n", "a save while offline: refused as offline (the caller keeps the text), nothing written", off);
  ok((await reason(L.list("/"))) === "offline", "a listing while offline: refused as offline");
  canReconnect = true;
  const again = await L.list("/proj");
  ok(again.length > 0 && L.status() === "online", "the next listing connects again: online");
  // (the watch is made as the listing is answered: given a moment to be in place on the new connection)
  await new Promise((r) => setTimeout(r, 500));
  told = 0;
  writeFileSync(join(home, "proj", "after-reconnect.txt"), "x");
  ok(await until(() => told > 0, 5000), "after the connection came back its folders are watched again");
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
}
done();
