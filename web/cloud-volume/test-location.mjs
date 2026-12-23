// ci: web-runner order=493 runner=bun
// A Cloud volume as a Files location (web/cloud-volume/location.ts) over the mock source (mock-source.ts): what the
// Files section reads, and the Cloud fault cases at this layer: an offline volume, a
// locked one (never shown as empty), a damaged file, HEAD moving while a file or a folder is open, a credential running
// out mid-read, a full device. No browser.
//   bun web/cloud-volume/test-location.mjs
import { mockCloud, MOCK_CHUNK } from "./mock-source.ts";
import { cloudLocation, registerCloudVolumes, CLOUD_KIND, CLOUD_TRASH_DIR, CLOUD_READ_ONLY, CloudNotFound } from "./location.ts";
import { CLOUD_ERROR_WORDS, CloudSourceError } from "./source.ts";
import { locations } from "../workspace/locations.ts";

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; if (!c) { failures++; console.log("FAIL " + msg + (detail !== undefined ? "  " + JSON.stringify(detail) : "")); } };
const code = async (p) => { try { await p; return "none"; } catch (e) { return e instanceof CloudSourceError ? e.code : e instanceof CloudNotFound ? "not_found" : "other: " + e.message; } };
const dec = new TextDecoder();
const hex = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
let clock = 1_000_000;
const now = () => clock;
const big = new Uint8Array(MOCK_CHUNK * 2 + 7).map((_, i) => (i * 7) % 256);
const make = () => mockCloud({ now, volumes: [{ vid: "v1", name: "Research", files: { "/a.txt": "aaa", "/data/x.csv": "1,2\n", "/data/big.bin": big, "/Trash/mine.txt": "my own Trash folder" } }] });

// ---- the node: id, label, kind, read-only in slice 1
{
  const m = make(), loc = await cloudLocation(m.source, { vid: "v1", name: "Research" });
  ok(loc.id === "cloud:v1" && loc.label === "Research" && loc.kind === CLOUD_KIND && loc.caps.range && loc.caps.pin && !loc.caps.restore, "the node: cloud:<vid>, the volume's name, range and pin", { id: loc.id, caps: loc.caps });
  ok(loc.status() === "online" && loc.writable() === false, "online, and read-only (slice 1's writes go through C2)");
  const refused = await Promise.all([loc.writeIfUnchanged("/a.txt", new Uint8Array(1), "x"), loc.create("/n", new Uint8Array()), loc.rename("/a.txt", "/b"), loc.trash("/a.txt"), loc.mkdir("/d"), loc.unlink("/a.txt")].map((p) => code(p)));
  ok(refused.every((r) => r === "other: " + CLOUD_READ_ONLY), "each write verb refuses, in words", refused);
  ok(dec.decode((await loc.read("/a.txt")).bytes) === "aaa", "…and nothing was changed", null);
}

// ---- listing and reading
{
  const m = make(), loc = await cloudLocation(m.source, { vid: "v1", name: "Research" });
  const top = await loc.list("/");
  ok(JSON.stringify(top.map((e) => [e.path, e.kind])) === JSON.stringify([["/Trash", "folder"], ["/data", "folder"], ["/a.txt", "file"]]), "the top folder (a folder the person named Trash is just a folder)", top.map((e) => e.path));
  const a = top.find((e) => e.path === "/a.txt");
  ok(a.size === 3 && a.version === "0" && a.cached === "none" && a.pinned === false && a.pending === undefined && a.error === undefined, "an entry: size, version (its generation), not here, not kept", a);
  ok((await loc.list("/data/")).map((e) => e.path).join() === "/data/big.bin,/data/x.csv", "a folder given with a trailing /");
  const r = await loc.read("/data/big.bin");
  ok(r.bytes.length === big.length && r.bytes.every((b, i) => b === big[i]) && r.version === "0" && r.sha256 === (await hex(big)), "a read: every byte, its version, its SHA-256", { len: r.bytes.length, v: r.version });
  ok(dec.decode(await loc.readRange("/data/x.csv", 2, 3)) === "2", "a range: just those bytes");
  ok((await code(loc.read("/nope"))) === "not_found" && (await code(loc.read("/data"))) === "not_found" && (await code(loc.readRange("/nope", 0, 1))) === "not_found", "a path that isn't a file: not found (a folder isn't read as one)");
  const vs = await loc.versions(["/a.txt", "/nope"]);
  ok(JSON.stringify(vs) === JSON.stringify([{ path: "/a.txt", version: "0" }, { path: "/nope", missing: true }]), "versions: each path's, or missing", vs);
}

// ---- HEAD moving: a file read keeps the version it read; a folder's listing and the feed see the new one
{
  const m = make(), loc = await cloudLocation(m.source, { vid: "v1", name: "Research" });
  let changes = 0;
  const off = loc.onChange(() => changes++);
  const before = await loc.read("/a.txt");
  clock += 1000;
  m.commit("v1", { "/a.txt": "changed", "/data/new.txt": "n" }, { device: "laptop" });
  ok(changes >= 1, "HEAD moved elsewhere: the node is told", changes);
  const [v] = await loc.versions(["/a.txt"]);
  ok(v.version === "1" && v.version !== before.version, "…the file's version now differs from the one read (the open file keeps its own)", { before: before.version, now: v.version });
  const after = await loc.read("/a.txt");
  ok(dec.decode(after.bytes) === "changed" && after.version === "1" && after.sha256 !== before.sha256, "…and a new read is the new file, with its version");
  ok((await loc.list("/data")).some((e) => e.path === "/data/new.txt"), "…and the open folder lists what came");
  off(); const was = changes;
  m.commit("v1", { "/b.txt": "b" });
  ok(changes === was, "after the unsubscribe, nothing told");
}
{
  // (a commit landing between a read's HEAD and its bytes: the bytes are the version given, never the newer file's
  //  under the older version)
  const m = make();
  const src = { ...m.source, head: async (vid) => { const h = await m.source.head(vid); m.commit("v1", { "/a.txt": "newer" }); return h; } };
  const loc = await cloudLocation(src, { vid: "v1", name: "Research" });
  const r = await loc.read("/a.txt");
  ok(dec.decode(r.bytes) === "aaa" && r.version === "0", "HEAD moving mid-read: the bytes and the version are one generation's", { bytes: dec.decode(r.bytes), v: r.version });
}

// ---- faults
{
  const m = make(), loc = await cloudLocation(m.source, { vid: "v1", name: "Research" });
  let told = 0; loc.onChange(() => told++);
  m.setState("v1", "offline");
  ok((await code(loc.list("/"))) === "offline" && loc.status() === "offline" && told === 1, "offline: the listing refused (never empty), the node offline, and told", { st: loc.status(), told });
  m.setState("v1", "locked");
  ok((await code(loc.list("/"))) === "locked" && (await code(loc.read("/a.txt"))) === "locked" && loc.status() === "locked", "locked: refused, never shown as empty; the node says locked");
  m.setState("v1", "ok");
  await loc.list("/");
  await new Promise((r) => setTimeout(r, 0));
  ok(loc.status() === "online", "back: online once a call goes through");
  m.damage("v1", "/data/big.bin", "corrupt");
  ok((await code(loc.read("/data/big.bin"))) === "corrupt" && loc.status() === "online", "a damaged file: the read fails (nothing of it given); the volume stays online");
  const row = (await loc.list("/data")).find((e) => e.path === "/data/big.bin");
  ok(row.error === CLOUD_ERROR_WORDS.corrupt, "…and its row says so, in words", row);
  m.damage("v1", "/data/big.bin", null);
  m.expireCredential("v1", MOCK_CHUNK, true);
  ok((await loc.read("/data/big.bin")).bytes.length === big.length && m.renewals === 1, "the credential running out mid-read: renewed inside, the read whole");
  m.expireCredential("v1", MOCK_CHUNK, false);
  ok((await code(loc.read("/data/big.bin"))) === "credential_expired", "…renewal failing: credential_expired, nothing given");
}
{
  const m = make(), loc = await cloudLocation(m.source, { vid: "v1", name: "Research" });
  m.setState("v1", "locked");
  const loc2 = await cloudLocation(m.source, { vid: "v1", name: "Research" });
  ok(loc2.status() === "locked", "a volume locked when the node is made: locked from the start");
}

// ---- Keep on this device, transfers, Trash
{
  const m = make(), loc = await cloudLocation(m.source, { vid: "v1", name: "Research" });
  let told = 0; loc.onChange(() => told++);
  await loc.pin("/data", true);
  ok((await loc.list("/data")).every((e) => e.pinned) && told === 1, "Keep on this device: what's in the folder kept; the node told");
  await loc.pin("/data/", false);
  ok((await loc.list("/data")).every((e) => !e.pinned), "…and no longer");
  m.fillDevice(true);
  ok((await code(loc.pin("/a.txt", true))) === "quota", "this device full: Keep on this device refuses (quota)");
  m.setTransfer("v1", "/a.txt", { dir: "up", done: 1, total: 3 });
  m.setTransfer("v1", "/data/x.csv", { dir: "down", done: 1, total: 4 });
  const top = await loc.list("/"), data = await loc.list("/data");
  ok(top.find((e) => e.path === "/a.txt").pending === "uploading" && data.find((e) => e.path === "/data/x.csv").pending === undefined, "a transfer going up: uploading; one coming down isn't a pending write");
  clock += 5000;
  m.commit("v1", { "/data/x.csv": null }, { trash: true });
  ok(loc.trashDir === CLOUD_TRASH_DIR && !CLOUD_TRASH_DIR.startsWith("/"), "Cloud's Trash is listed outside the volume's paths");
  const t = await loc.list(CLOUD_TRASH_DIR);
  ok(t.length === 1 && t[0].path === `${CLOUD_TRASH_DIR}${clock}/data/x.csv` && t[0].kind === "file", "Trash: what went there, under the Trash's own path (when it went, where it was)", t);
  ok((await loc.list("/Trash")).map((e) => e.path).join() === "/Trash/mine.txt", "…and the person's own /Trash folder is still theirs");
}

// ---- offline: a file that was all on this device opens (whole and in part), under the version seen; one that wasn't
//      doesn't
{
  const m = make(), loc = await cloudLocation(m.source, { vid: "v1", name: "Research" });
  m.setCached("v1", "/a.txt", "all");
  await loc.list("/"); await loc.list("/data");
  m.setState("v1", "offline");
  const r = await loc.read("/a.txt").catch((e) => e);
  ok(dec.decode(r.bytes ?? new Uint8Array()) === "aaa" && r.version === "0", "offline: a file all here reads whole, at the version seen", r.code ?? r.version);
  ok(dec.decode(await loc.readRange("/a.txt", 1, 3).catch(() => new Uint8Array())) === "aa", "…and a range of it");
  ok((await code(loc.read("/data/x.csv"))) === "offline" && (await code(loc.readRange("/data/x.csv", 0, 1))) === "offline", "…one not all here: offline");
  ok((await code(loc.read("/never-listed.txt"))) === "offline", "…one never seen: offline");
}

// ---- offline, a file changed elsewhere: its bytes and its version always agree (never the new bytes under the old
//      version); what's remembered follows versions() and reads
{
  const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { "/d/a.txt": "old" } }] });
  const loc = await cloudLocation(m.source, { vid: "v", name: "V" });
  await loc.pin("/d", true);
  m.setCached("v", "/d/a.txt", "all");
  const r0 = await loc.read("/d/a.txt");
  m.commit("v", { "/d/a.txt": "new" }, { device: "laptop" });
  m.setCached("v", "/d/a.txt", "all");
  await loc.list("/");
  // (what's remembered is still generation 0's entry: offline, that version isn't the one here, so it's refused)
  m.setState("v", "offline");
  const stale = await loc.read("/d/a.txt").then((r) => ({ text: dec.decode(r.bytes), version: r.version }), (e) => e.code);
  ok(dec.decode(r0.bytes) === "old" && r0.version === "0" && stale === "offline", "offline, the remembered version (0) not the one here (1): refused, never 'new' as version 0", stale);
  ok((await code(loc.readRange("/d/a.txt", 0, 2))) === "offline", "…and a range of it refused too, never part of 'new' taken as version 0's");
  m.setState("v", "ok");
  const [v] = await loc.versions(["/d/a.txt"]);
  m.setState("v", "offline");
  const now1 = await loc.read("/d/a.txt").then((r) => ({ text: dec.decode(r.bytes), version: r.version }), (e) => e.code);
  ok(v.version === "1" && now1.text === "new" && now1.version === "1", "…once versions() has seen version 1: offline it reads 'new' as version 1", now1);
  ok(dec.decode(await loc.readRange("/d/a.txt", 1, 3)) === "ew", "…and a range of it, of that version");
}

// ---- a path inside Trash is never listed as a live folder
{
  const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { "/x/f.txt": "f" } }] });
  const loc = await cloudLocation(m.source, { vid: "v", name: "V" });
  const when = clock + 1000;
  const m2 = mockCloud({ now, volumes: [{ vid: "w", name: "W", files: { [`/trash:${when}/x/live.txt`]: "live", "/x/gone.txt": "g" } }] });
  const loc2 = await cloudLocation(m2.source, { vid: "w", name: "W" });
  clock = when; m2.commit("w", { "/x/gone.txt": null }, { trash: true });
  ok((await code(loc2.list(`trash:${when}/x`))) === "not_found" && (await code(loc.list("trash:1/x"))) === "not_found", "listing a path inside Trash: not found, never the live folder named like it");
}

// ---- Trash entries are never live paths: one named like a live file in a folder called trash:, two of one name
{
  const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { "/trash:/x.txt": "live", "/x.txt": "gone", "/a/x.txt": "a", "/b/x.txt": "b" } }] });
  const loc = await cloudLocation(m.source, { vid: "v", name: "V" });
  clock += 1000; m.commit("v", { "/x.txt": null }, { trash: true });
  clock += 1000; m.commit("v", { "/a/x.txt": null, "/b/x.txt": null }, { trash: true });
  const t = await loc.list(loc.trashDir);
  const first = t.find((e) => e.path.endsWith("00/x.txt"));
  ok(t.length === 3 && new Set(t.map((e) => e.path)).size === 3 && t.some((e) => e.path.endsWith("/a/x.txt")) && t.some((e) => e.path.endsWith("/b/x.txt")), "two of one name from different folders: kept apart, each with where it was", t.map((e) => e.path));
  ok(first && (await code(loc.read(first.path))) === "not_found" && (await code(loc.readRange(first.path, 0, 1))) === "not_found", "reading a Trash entry never reads the live trash:/x.txt", first?.path);
  ok(first && (await code(loc.pin(first.path, true))).startsWith("other: What's in Trash") && !(await m.source.stat("v", "/trash:/x.txt")).pinned, "…nor does Keep pin it");
  ok(first && JSON.stringify((await loc.versions([first.path]))[0]) === JSON.stringify({ path: first.path, missing: true }), "…and its version is missing, not the live file's");
  ok(dec.decode((await loc.read("/trash:/x.txt")).bytes) === "live", "the live file in the folder named trash: still reads as itself");
}
{
  // (a live folder named exactly like a Trash entry's path ("trash:<when>"): the entry still never reads it)
  const when = clock + 1000;
  const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { [`/trash:${when}/x.txt`]: "live", "/x.txt": "gone" } }] });
  const loc = await cloudLocation(m.source, { vid: "v", name: "V" });
  clock = when; m.commit("v", { "/x.txt": null }, { trash: true });
  const [t] = await loc.list(loc.trashDir);
  ok(t.path === `trash:${when}/x.txt` && (await code(loc.read(t.path))) === "not_found", "a Trash entry whose path matches a live folder's name: still not read as the live file", t.path);
}

// ---- a status read answering late never undoes a newer one
{
  const m = make(), held = [];
  let hold = false;
  const src = { ...m.source, status: (vid) => (hold ? new Promise((res) => held.push(() => res(m.source.status(vid)))) : m.source.status(vid)) };
  const loc = await cloudLocation(src, { vid: "v1", name: "Research" });
  loc.onChange(() => {});
  hold = true;
  m.commit("v1", { "/n.txt": "n" });
  await new Promise((r) => setTimeout(r, 0));
  hold = false;
  m.setState("v1", "locked");
  await code(loc.list("/"));
  m.setState("v1", "ok");
  for (const f of held.splice(0)) f();
  await new Promise((r) => setTimeout(r, 10));
  ok(loc.status() === "locked", "an older status answer (online) after a newer refusal (locked): still locked", loc.status());
}

// ---- what the source is asked: paths as the volume has them; one feed subscription, dropped with the last listener
{
  const m = make(), asked = [];
  let subs = 0;
  const src = {
    ...m.source,
    list: (vid, p, at) => { asked.push(p); return m.source.list(vid, p, at); },
    stat: (vid, p, at) => { asked.push(p); return m.source.stat(vid, p, at); },
    keepOnDevice: (vid, p, on) => { asked.push(p); return m.source.keepOnDevice(vid, p, on); },
    onHead: (vid, cb) => { subs++; const off = m.source.onHead(vid, cb); return () => { subs--; off(); }; },
  };
  const loc = await cloudLocation(src, { vid: "v1", name: "Research" });
  await loc.list("/data/"); await loc.list("data"); await loc.read("/data//x.csv"); await loc.pin("/data/", true);
  ok(asked.every((p) => p === "/data" || p === "/data/x.csv"), "the source is asked for paths as the volume has them (no trailing or doubled /, a leading /)", asked);
  const a = loc.onChange(() => {}), b = loc.onChange(() => {});
  ok(subs === 1, "two listeners: one feed subscription", subs);
  a();
  ok(subs === 1, "…one gone: still subscribed", subs);
  b();
  ok(subs === 0, "…the last gone: the feed subscription dropped", subs);
  loc.onChange(() => {});
  ok(subs === 1, "…and taken again for a new listener", subs);
}

// ---- registered behind CLOUD_VOLUMES: one node per volume, gone again on unregister
{
  const m = mockCloud({ now, volumes: [{ vid: "v1", name: "Research" }, { vid: "v2", name: "Teaching" }] });
  const failed = [];
  const src = { ...m.source, status: async (vid) => { if (vid === "v2") throw new Error("no"); return m.source.status(vid); } };
  const off = await registerCloudVolumes(src, (vid) => failed.push(vid));
  ok(locations().map((l) => l.id).join() === "cloud:v1" && failed.join() === "v2", "each volume a node; one whose status can't be read is said, the others still registered", { ids: locations().map((l) => l.id), failed });
  off();
  ok(locations().length === 0, "unregistered: the nodes gone");
}

console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: Cloud as a Files location, ${checks} checks`);
process.exit(failures ? 1 : 0);
