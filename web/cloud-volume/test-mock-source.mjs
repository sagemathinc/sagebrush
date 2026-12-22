// ci: web-runner order=492 runner=bun
// The mock Cloud source (web/cloud-volume/mock-source.ts) behaves as the interface (source.ts) says, so the Files
// panel's tests against it mean something; and each of its controls does what the panel's fault tests need. No browser.
//   bun web/cloud-volume/test-mock-source.mjs
import { mockCloud, readAll, MOCK_CHUNK } from "./mock-source.ts";
import { CLOUD_ERROR_WORDS, CloudSourceError } from "./source.ts";

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; if (!c) { failures++; console.log("FAIL " + msg + (detail !== undefined ? "  " + JSON.stringify(detail) : "")); } };
const code = async (p) => { try { await p; return "none"; } catch (e) { return e instanceof CloudSourceError ? e.code : "not a CloudSourceError: " + e; } };
const dec = new TextDecoder();
let clock = 1_000_000;
const now = () => clock;
const big = new Uint8Array(MOCK_CHUNK * 3 + 5).map((_, i) => i % 251);
const make = () => mockCloud({ now, volumes: [{ vid: "v1", name: "Research", files: { "/a.txt": "aaa", "/data/x.csv": "1,2\n", "/data/big.bin": big, "/deep/in/z.txt": "z" } }] });

// ---- listing
{
  const m = make(), s = m.source;
  ok(JSON.stringify(await s.volumes()) === JSON.stringify([{ vid: "v1", name: "Research" }]), "volumes: id and name");
  const top = await s.list("v1", "/");
  ok(JSON.stringify(top.map((e) => [e.path, e.kind])) === JSON.stringify([["/data", "folder"], ["/deep", "folder"], ["/a.txt", "file"]]), "the top folder: folders first, then files", top.map((e) => e.path));
  const data = top.find((e) => e.path === "/data");
  ok(data.size === 4 + big.length && data.cache === "none" && data.pinned === false, "a folder's size is everything under it; nothing cached or kept yet", data);
  ok((await s.list("v1", "/deep")).map((e) => e.path).join() === "/deep/in", "a folder holding only a folder lists it");
  ok((await s.stat("v1", "/data/x.csv")).size === 4 && (await s.stat("v1", "/nope")) === null, "stat: an entry, or null");
  ok((await code(s.list("v1", "/nope"))) === "missing", "listing a folder that isn't there: missing");
}

// ---- HEAD moves; `at` reads a generation as it was; versions
{
  const m = make(), s = m.source, told = [];
  const off = s.onHead("v1", (h) => told.push(h));
  clock += 1000;
  const g = m.commit("v1", { "/a.txt": "changed", "/new.txt": "n" }, { device: "laptop" });
  ok(g === 1 && told.length === 1 && told[0].generation === 1 && told[0].device === "laptop" && (await s.head("v1")).generation === 1, "a commit moves HEAD and tells the feed's listeners", told);
  ok(dec.decode(await readAll(s.read("v1", "/a.txt"))) === "changed" && dec.decode(await readAll(s.read("v1", "/a.txt", { at: 0 }))) === "aaa", "read at HEAD, and at generation 0 (the open file keeps its version)");
  ok((await s.list("v1", "/", 0)).every((e) => e.path !== "/new.txt") && (await s.list("v1", "/")).some((e) => e.path === "/new.txt"), "list at a generation: as it was then");
  ok((await s.stat("v1", "/a.txt")).version === 1 && (await s.stat("v1", "/data/x.csv")).version === 0, "an entry's version: the generation that last changed it");
  const vs = await s.versions("v1", "/a.txt");
  ok(JSON.stringify(vs.map((x) => [x.generation, x.size])) === JSON.stringify([[0, 3], [1, 7]]), "versions: one per change", vs);
  off(); m.commit("v1", { "/b.txt": "b" });
  ok(told.length === 1, "after the unsubscribe, nothing told");
}

// ---- ranges, and the stream in pieces
{
  const s = make().source;
  ok(dec.decode(await readAll(s.read("v1", "/data/x.csv", { start: 2, end: 3 }))) === "2", "a range: just those bytes");
  const all = await readAll(s.read("v1", "/data/big.bin"));
  ok(all.length === big.length && all.every((b, i) => b === big[i]), "a file over several pieces, whole and in order");
}

// ---- faults: offline, locked (never empty), damaged, missing, the credential, this device full
{
  const m = make(), s = m.source;
  m.setState("v1", "offline");
  ok((await code(s.list("v1", "/"))) === "offline" && (await s.status("v1")).state === "offline", "offline: refused as offline, never an empty list");
  m.setState("v1", "locked");
  const st = await s.status("v1");
  ok(st.state === "locked" && st.generation === undefined && (await code(s.list("v1", "/"))) === "locked", "locked: said, never listed as empty", st);
  ok((await code(readAll(s.read("v1", "/a.txt")))) === "locked", "…and a read refuses too");
  m.setState("v1", "ok");
  m.damage("v1", "/data/big.bin", "corrupt");
  ok((await code(readAll(s.read("v1", "/data/big.bin")))) === "corrupt", "a damaged file: its stream fails (a reader keeps nothing of it)");
  ok((await s.stat("v1", "/data/big.bin")).error === "corrupt", "…and its entry says so");
  m.damage("v1", "/data/big.bin", "missing");
  ok((await code(readAll(s.read("v1", "/data/big.bin")))) === "missing", "a missing piece: the stream fails as missing");
  m.damage("v1", "/data/big.bin", null);
  m.expireCredential("v1", MOCK_CHUNK, true);
  const r = await readAll(s.read("v1", "/data/big.bin"));
  ok(r.length === big.length && m.renewals === 1, "the credential running out mid-read: renewed inside, the read whole, nothing surfaced", { len: r.length, renewals: m.renewals });
  m.expireCredential("v1", MOCK_CHUNK, false);
  ok((await code(readAll(s.read("v1", "/data/big.bin")))) === "credential_expired", "…and when renewal fails: credential_expired");
  m.fillDevice(true);
  ok((await code(s.keepOnDevice("v1", "/data", true))) === "quota", "this device full: Keep on this device refuses (quota)");
  ok(new CloudSourceError("quota").message === CLOUD_ERROR_WORDS.quota && /full/.test(CLOUD_ERROR_WORDS.quota), "each kind has the panel's words");
}

// ---- keep on this device, cache, transfers, Trash
{
  const m = make(), s = m.source;
  await s.keepOnDevice("v1", "/data", true);
  const x = await s.stat("v1", "/data/x.csv");
  ok(x.pinned && x.cache === "none" && (await s.stat("v1", "/data")).pinned, "kept: the folder and what's in it marked kept, but not here until fetched (cache none)", x);
  m.setCached("v1", "/data/x.csv", "all");
  ok((await s.stat("v1", "/data/x.csv")).cache === "all", "…and all here once fetched and checked");
  await s.keepOnDevice("v1", "/data", false);
  ok(!(await s.stat("v1", "/data/x.csv")).pinned, "no longer kept");
  m.setCached("v1", "/a.txt", "partial");
  ok((await s.stat("v1", "/a.txt")).cache === "partial" && (await s.stat("v1", "/")).cache === "partial", "a file partly here: partial, and so is its folder");
  m.setTransfer("v1", "/a.txt", { dir: "up", done: 1, total: 3 });
  ok(JSON.stringify((await s.stat("v1", "/a.txt")).transfer) === JSON.stringify({ dir: "up", done: 1, total: 3 }), "a transfer shown on its entry");
  m.setTransfer("v1", "/a.txt", null);
  ok((await s.stat("v1", "/a.txt")).transfer === undefined, "…and gone after");
  clock += 5000;
  m.commit("v1", { "/data/x.csv": null }, { trash: true });
  const t = await s.trash("v1");
  ok(t.length === 1 && t[0].from_path === "/data/x.csv" && t[0].trashed_ms === clock && t[0].path === "/x.csv", "Trash: where it was and when it went", t);
  ok((await s.stat("v1", "/data/x.csv")) === null && dec.decode(await readAll(s.read("v1", "/data/x.csv", { at: 0 }))) === "1,2\n", "gone from HEAD, still readable at its generation");
}

// ---- edge cases: offline reads, kept bytes, folder versions, ranges, credential limits, replaced files
{
  // (#1: a file all here opens offline; one not here doesn't; a folder listing still needs the volume)
  const m = make(), s = m.source;
  m.setCached("v1", "/a.txt", "all");
  m.setState("v1", "offline");
  ok(dec.decode(await readAll(s.read("v1", "/a.txt"))) === "aaa", "#1: a file all on this device reads offline");
  ok((await code(readAll(s.read("v1", "/data/x.csv")))) === "offline", "…one not here doesn't");
  m.setState("v1", "ok");
}
{
  // (#2: a stored generation keeps its bytes, whatever the caller does to its buffer after)
  const buf = Uint8Array.of(65);
  const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { "/a": buf } }] });
  buf[0] = 66; m.commit("v", { "/a": buf }); buf[0] = 67;
  ok(dec.decode(await readAll(m.source.read("v", "/a", { at: 0 }))) === "A" && dec.decode(await readAll(m.source.read("v", "/a"))) === "B", "#2: generations keep the bytes given then (A, B), never the buffer's later C");
}
{
  // (#3: a folder's version is its last change, a removal included; it never goes back)
  const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { "/d/a": "a" } }] });
  m.commit("v", { "/d/b": "b" }); m.commit("v", { "/d/b": null });
  ok((await m.source.stat("v", "/d")).version === 2 && (await m.source.list("v", "/")).find((e) => e.path === "/d").version === 2, "#3: a folder's version after a removal: that commit's (2), not back to 0");
}
{
  // (#4: ranges in whole bytes; one that isn't a number is the file's end; the stream always ends)
  const s = make().source;
  ok(dec.decode(await readAll(s.read("v1", "/a.txt", { end: 1.5 }))) === "aa", "#4: a fractional end rounds up and the read ends");
  ok(dec.decode(await readAll(s.read("v1", "/a.txt", { start: NaN }))) === "aaa" && dec.decode(await readAll(s.read("v1", "/a.txt", { start: 5 }))) === "", "…a start that isn't a number is 0; one past the end reads nothing");
}
{
  // (#5: a credential that runs out after N bytes gives exactly N)
  const m = make();
  m.expireCredential("v1", 1, false);
  const r = m.source.read("v1", "/data/big.bin").getReader();
  const first = await r.read();
  let failed = "";
  try { await r.read(); } catch (e) { failed = e.code; }
  ok(first.value.length === 1 && failed === "credential_expired", "#5: expiry after 1 byte: 1 byte, then credential_expired", { got: first.value?.length, failed });
}
{
  // (#6: a file replaced elsewhere: what was here was the old one's: not all here)
  const m = make(), s = m.source;
  m.setCached("v1", "/a.txt", "all");
  m.commit("v1", { "/a.txt": "xyz123" }, { device: "laptop" });
  ok((await s.stat("v1", "/a.txt")).cache === "none", "#6: replaced by another device: no longer all here");
}
{
  // (#7: a folder whose only file is empty and here: all here)
  const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { "/d/e": "" } }] });
  m.setCached("v", "/d/e", "all");
  ok((await m.source.stat("v", "/d")).cache === "all", "#7: a folder of empty files all here: all");
}

// ---- buffers: Buffer inputs copied, read pieces copied, whole-byte credential limits
{
  // (Buffer inputs: Buffer.slice shares storage, so a stored generation must be a copy)
  const buf = Buffer.from("A");
  const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { "/a": buf } }] });
  buf[0] = 66; m.commit("v", { "/a": buf }); buf[0] = 67;
  ok(dec.decode(await readAll(m.source.read("v", "/a", { at: 0 }))) === "A" && dec.decode(await readAll(m.source.read("v", "/a"))) === "B", "r2: a Buffer given: generations keep A and B, never the Buffer's later C");
}
{
  // (a read's pieces are copies: a reader changing one never changes history), Buffer- and Uint8Array-stored
  for (const [what, given] of [["Buffer", Buffer.from("xyz")], ["Uint8Array", Uint8Array.of(120, 121, 122)]]) {
    const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { "/a": given } }] });
    const r = m.source.read("v", "/a").getReader();
    const { value } = await r.read(); value.fill(0); await r.cancel();
    const again = dec.decode(await readAll(m.source.read("v", "/a", { at: 0 })));
    ok(again === "xyz" && (await m.source.versions("v", "/a"))[0].size === 3, `r2: a read's piece changed by its reader (${what} stored): history still xyz`, again);
  }
}
{
  // (a fractional credential limit rounds up to whole bytes and the read ends; one that isn't a number is refused)
  const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { "/a": Buffer.from("abcdef") } }] });
  m.expireCredential("v", 1.5, false);
  const r = m.source.read("v", "/a").getReader();
  const got = []; let failed = "", reads = 0;
  try { for (;;) { const x = await r.read(); if (x.done || ++reads > 10) break; got.push(x.value.length); } } catch (e) { failed = e.code; }
  ok(JSON.stringify(got) === "[2]" && failed === "credential_expired", "r2: expiry after 1.5 bytes: 2 bytes, then credential_expired (never empty pieces)", { got, failed });
  m.expireCredential("v", 2.5, true);
  ok(dec.decode(await readAll(m.source.read("v", "/a"))) === "abcdef" && m.renewals === 1, "…renewed: the read whole");
  let refused = 0;
  for (const bad of [NaN, Infinity, -1]) { try { m.expireCredential("v", bad); } catch (e) { if (e instanceof RangeError) refused++; } }
  ok(refused === 3, "…NaN, Infinity and a negative refused", refused);
}

// ---- offline, a file all here opens as the version that's here: at an older generation with another version of it,
//      it needs the volume
{
  const m = mockCloud({ now, volumes: [{ vid: "v", name: "V", files: { "/a": "old", "/b": "b" } }] });
  m.commit("v", { "/a": "new" });
  m.commit("v", { "/b": "b2" });
  m.setCached("v", "/a", "all");
  m.setState("v", "offline");
  ok(dec.decode(await readAll(m.source.read("v", "/a"))) === "new" && dec.decode(await readAll(m.source.read("v", "/a", { at: 1 }))) === "new", "offline: the version here opens, at HEAD or at a generation with that same version");
  ok((await code(readAll(m.source.read("v", "/a", { at: 0 })))) === "offline", "…at a generation with another version of it: offline (needs the volume)");
}

console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: the mock Cloud source, ${checks} checks`);
process.exit(failures ? 1 : 0);
