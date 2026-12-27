// A save of a host's folder (host/src/drive/save.ts) that is stopped, or answered by something that isn't the store: at
// every point in turn the copy is a whole version with every file that was saved, and the next save finishes.
//   bun web/cloud/hostdrive/test-drive-stops.mjs
// ci: checks.3 order=60 runner=bun
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { check } from "../../../host/test/kit.mjs";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-stops");
const root = mkdtempSync(join(tmpdir(), "sbdrives-"));
const { store, put, volumeStore, saveIn, copyOf, same } = await workshop(root);

{
  // (lists of files too large for one small object, read again by a save that has only the store: in parts, or whole)
  const v = await store.volume(), dir = join(root, "many"), want = {};
  for (let i = 0; i < 4000; i++) { const p = `d${i % 40}/${randomBytes(50).toString("hex")}`, b = Buffer.from(`file ${i}`); put(dir, p, b); want[p] = b; }
  const first = await saveIn(v, dir), one = Object.keys(want)[0];
  put(dir, one, "changed"); want[one] = Buffer.from("changed");
  const then = await saveIn(v, dir), s = await volumeStore(v, "ro");
  let large = 0;
  for (const k of await s.names("repo/data/")) if ((await s.get(`repo/data/${k}`)).body.length > 256 * 1024) large++;
  ok(!first.error && !then.error && large > 0 && same((await copyOf(v)).files, want), "4,000 files, their lists in a large object: read by the next save, and by who opens the copy", { large, first: String(first.error), then: String(then.error) });
}

{
  // (stopped after each write in turn: the copy is always a whole version, and the next save finishes)
  const v3 = await store.volume(), dir = join(root, "steps"), want = {};
  for (let i = 0; i < 9; i++) { const b = Buffer.alloc(300_000, i + 1); put(dir, `f${i}.bin`, b); want[`f${i}.bin`] = b; }
  const s = join(root, "s3"), step = { bytes: 700_000 };
  let bad = 0, stops = 0, last = 0;
  for (let n = 1; n < 60; n++) {
    const real = await volumeStore(v3); let left = n % 7;
    const dying = { get: (p) => real.get(p), names: (p) => real.names(p), create: async (p, b) => { if (left-- <= 0) throw new Error("stopped"); return real.create(p, b); }, swap: async (p, b, e) => { if (left-- <= 0) throw new Error("stopped"); const r = await real.swap(p, b, e); if (n % 2) throw new Error("stopped"); return r; } };
    const r = await saveIn(v3, dir, { state: s, step, store: dying });
    if (await real.get("HEAD")) { const c = await copyOf(v3); const k = Object.keys(c.files); if (k.length < last || !k.every((p) => c.files[p].equals(want[p]))) bad++; last = k.length; }
    if (r.error) stops++; else break;
  }
  const c = await copyOf(v3);
  ok(stops >= 4 && bad === 0 && same(c.files, want), "stopped at every point in turn: always a whole version, never fewer files, and at the end all of them", { stops, bad, files: Object.keys(c.files).length });
  const keys = await (await volumeStore(v3, "ro")).names("repo/keys/");
  ok(keys.length === 1, "and one key file, though the first save stopped after it: another would open nothing", keys.length);
}
/** The host's list can't be opened, as where there's no room beside it: the other file it needs leads nowhere. */
const noRoomFor = (s) => { rmSync(join(s, "saved.sqlite-wal"), { force: true }); symlinkSync(join(s, "nowhere", "x"), join(s, "saved.sqlite-wal")); };
{
  // (the host's list of what's saved can't be written: it's kept in memory for that save)
  const vl = await store.volume(), L = join(root, "nolist"), s = join(root, "sl"), want = { "a.txt": "one\n", "in/b.txt": "two\n" };
  for (const [p, t] of Object.entries(want)) put(L, p, t);
  await saveIn(vl, L, { state: s });
  put(L, "c.txt", "three\n"); want["c.txt"] = "three\n"; rmSync(join(L, "a.txt")); delete want["a.txt"];
  noRoomFor(s);
  const r = await saveIn(vl, L, { state: s });
  ok(!r.error && same((await copyOf(vl)).files, want) && !existsSync(join(s, "saved.sqlite")), "the host's list can't be written: the folder is saved all the same, and the list from before is gone", r.error?.message);
  put(L, "d.txt", "four\n"); want["d.txt"] = "four\n";
  const r2 = await saveIn(vl, L, { state: s });
  ok(!r2.error && same((await copyOf(vl)).files, want) && existsSync(join(s, "saved.sqlite")), "…and the next time it's made again", r2.error?.message);
}
if (process.getuid?.() !== 0) {
  // (which folder is which is known from the last save that could write it down, or not at all)
  const vd = await store.volume(), D = join(root, "ids"), s = join(root, "sd");
  put(D, "docs/old", "old\n"); await saveIn(vd, D, { state: s });
  mkdirSync(join(D, "docs2")); put(D, "docs2/new", "new\n"); rmSync(join(D, "docs"), { recursive: true }); renameSync(join(D, "docs2"), join(D, "docs"));
  noRoomFor(s); const two = await saveIn(vd, D, { state: s }), c2 = Object.keys((await copyOf(vd)).files).join(); rmSync(join(s, "saved.sqlite-wal"), { force: true });
  renameSync(join(D, "docs"), join(D, "moved")); chmodSync(join(D, "moved"), 0);
  const three = await saveIn(vd, D, { state: s }), c3 = Object.keys((await copyOf(vd)).files).join(); chmodSync(join(D, "moved"), 0o755);
  ok(!two.error && !three.error && c2 === "docs/new" && c3 === "docs/new", "which folder is which goes by the last version saved, also one that was saved without the host's list", [two.error?.message, three.error?.message, c2, c3]);
  // (the list from before can't be taken away: nothing is saved without it)
  put(D, "more", "more\n"); chmodSync(s, 0o500);
  const no = await saveIn(vd, D, { state: s }), c4 = Object.keys((await copyOf(vd)).files); chmodSync(s, 0o700);
  const then = await saveIn(vd, D, { state: s }), c5 = Object.keys((await copyOf(vd)).files);
  ok(no.error && !c4.includes("more") && !then.error && c5.includes("more") && c5.includes("moved/new"), "a list that can be neither written nor taken away: said, and saved once it can", [no.error?.message, c4, then.error?.message, c5]);
}
/** a store that answers these as not there, and counts what's written */
const without = (real, gone) => { const o = { sent: 0, get: (p) => (gone.includes(p) ? Promise.resolve(null) : real.get(p)), names: (p) => real.names(p), create: async (p, b) => { o.sent++; return real.create(p, b); }, swap: async () => { o.sent++; return "x"; } }; return o; };
{
  // (versions, and no HEAD: whatever this host knows of them, nothing is written beside them)
  const vh = await store.volume(), D = join(root, "nohead"), s = join(root, "sh"), real = await volumeStore(vh), got = [];
  put(D, "a.txt", "one\n"); await saveIn(vh, D, { state: s });
  rmSync(join(D, "a.txt")); put(D, "b.txt", "two\n");
  for (const gone of [["HEAD"], ["HEAD", "repo/config"]]) for (const state of [s, join(root, `sh-new${gone.length}`)]) {
    const st = without(real, gone), r = await saveIn(vh, D, { store: st, state });
    got.push(`${r.error?.code} ${st.sent}`);
  }
  ok(got.every((x) => x === "broken 0") && Object.keys((await copyOf(vh)).files).join() === "a.txt", "versions without a HEAD, with or without the rest, known to this host or not: said, and nothing is sent", got);
  const v0 = await store.volume(), r0 = await saveIn(v0, D);
  ok(!r0.error && (await copyOf(v0)).head.generation === 1 && !existsSync(join(r0.state, "start.json")), "a place with nothing in it is begun, and nothing is left of that here", r0.error?.message);
}
{
  // (a first save cut off at each thing it writes, just before it's there, and the last, HEAD, just after too; the folder
  //  is another by the next)
  const got = [];
  for (let n = 1, landed = false; n < 12; n++) {
    const v = await store.volume(), D = join(root, `first-${landed}-${n}`), s = join(root, `sf-${landed}-${n}`), real = await volumeStore(v); let left = n, sent = null;
    const cut = async (f) => { if (left <= 0) throw new Error("stopped"); if (--left) return f(); if (landed) await f(); throw new Error("stopped"); };
    // (once stopped, nothing is answered)
    const dying = { get: (p) => (left ? real.get(p) : Promise.reject(new Error("stopped"))), names: (p) => real.names(p), create: (p, b) => cut(() => real.create(p, b)), swap: (p, b, e) => { sent = JSON.parse(new TextDecoder().decode(b)).snapshot; return cut(() => real.swap(p, b, e)); } };
    put(D, "a.txt", "one\n"); put(D, "in/b.txt", "two\n");
    const r = await saveIn(v, D, { state: s, store: dying });
    if (!r.error) { if (landed) break; landed = true; n -= 2; continue; }
    rmSync(join(D, "a.txt")); put(D, "c.txt", "three\n");
    const r2 = await saveIn(v, D, { state: s }), c = r2.error ? null : await copyOf(v);
    // (one whose HEAD was sent, or may have been, is the version before)
    got.push([landed, n, !!sent, r2.error?.message ?? (same(c.files, { "in/b.txt": "two\n", "c.txt": "three\n" }) && (c.snap.parent ?? null) === sent && !existsSync(join(s, "start.json")) ? "ok" : [Object.keys(c.files), c.snap.parent, sent])]);
  }
  ok(got.length >= 6 && got.filter((x) => x[2]).length === 2 && got.every((x) => x[3] === "ok"), "a first save cut off at each write in turn: the next one goes on, after the version whose HEAD was on its way if there was one", got.filter((x) => x[3] !== "ok").concat([[got.length]]));
  {
    // (its config and key are there already, from a host that never came further; and then the config is gone)
    const v = await store.volume(), D = join(root, "first-config"), s1 = join(root, "sfc1"), s2 = join(root, "sfc2"), real = await volumeStore(v), stop = (on) => ({ get: (p) => real.get(p), names: (p) => real.names(p), create: (p, b) => (on(p) ? Promise.reject(new Error("stopped")) : real.create(p, b)), swap: () => Promise.reject(new Error("stopped")) });
    put(D, "a.txt", "one\n");
    await saveIn(v, D, { state: s1, store: stop((p) => p.startsWith("repo/data/")) });
    // (stopped right after its version, before a HEAD was to be sent)
    let on = true; const st = stop(() => !on), after = { ...st, create: async (p, b) => { const r = await st.create(p, b); if (p.startsWith("repo/snapshots/")) { on = false; throw new Error("stopped"); } return r; } };
    await saveIn(v, D, { state: s2, store: after });
    const there = (await real.names("repo/snapshots/")).length, lost = without(real, ["HEAD", "repo/config"]), no = await saveIn(v, D, { state: s2, store: lost }), then = await saveIn(v, D, { state: s2 });
    ok(there === 1 && no.error?.code === "broken" && !lost.sent && !then.error && same((await copyOf(v)).files, { "a.txt": "one\n" }), "a first save after one that only made the place, cut off: it goes on, and not where the config is gone since", [there, no.error?.code, lost.sent, then.error?.message]);
  }
}
{
  // (files moved, stopped after each step: what was saved is in every version, under the one name or the other)
  const vm = await store.volume(), M = join(root, "moves"), s = join(root, "sm"), texts = [..."abcdef"].map((c) => `text ${c}\n`);
  texts.forEach((t, i) => put(M, `old/${i}.txt`, t));
  put(M, "turns", "was a file\n"); texts.push("was a file\n");
  await saveIn(vm, M, { state: s });
  renameSync(join(M, "old"), join(M, "new")); renameSync(join(M, "turns"), join(M, "a-file")); put(M, "turns/in/it.txt", "in it\n"); put(M, "old", "now a file\n");
  const real = await volumeStore(vm); let lost = 0, versions = 0;
  const seen = { get: (p) => real.get(p), names: (p) => real.names(p), create: (p, b) => real.create(p, b), swap: async (p, b, e) => { const r = await real.swap(p, b, e); const c = Object.values((await copyOf(vm)).files).map(String); versions++; if (!texts.every((t) => c.includes(t))) lost++; return r; } };
  const r = await saveIn(vm, M, { state: s, step: { files: 1 }, store: seen });
  const want = { "a-file": "was a file\n", "turns/in/it.txt": "in it\n", old: "now a file\n", ...Object.fromEntries(texts.slice(0, 6).map((t, i) => [`new/${i}.txt`, t])) };
  ok(!r.error && versions === 9 && lost === 0 && same((await copyOf(vm)).files, want), "files that were moved are in every version there is on the way, a folder become a file and the other way too", [r.error?.message, versions, lost]);
}
{
  // (something else answers one of the requests with a page and "200 OK", a sign-in page's: nothing was stored by it, so
  //  nothing goes on as if it was)
  const page = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => { await r.arrayBuffer(); return new Response("<html>welcome</html>"); } });
  const full = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => { await r.arrayBuffer(); return new Response("<html>no</html>", { status: 412 }); } });
  const res = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8, 9].map(async (nth) => {
    const vol = await store.volume(), c = await store.mint(vol), dir = join(root, `page${nth}`), st = join(root, `ps${nth}`);
    put(dir, "a.txt", "one\n"); await saveIn(vol, dir, { state: st }); put(dir, "a.txt", "two, and more\n", 30);
    let n = 0, lied = false;
    const s = new VolumeStore({ volume: vol.volume, pace: new Pace(0), creds: async () => (++n === nth ? ((lied = true), { ...c, endpoint: page.url.origin }) : c) });
    const r = await saveIn(vol, dir, { state: st, store: s });
    return { lied, ok: !r.error && same((await copyOf(vol)).files, { "a.txt": "two, and more\n" }), why: r.error?.message };
  }));
  ok(res.filter((r) => r.lied).length >= 6 && res.every((r) => r.ok), "a page answered in the store's place: not taken for the store's answer, and asked again", res);
  // (a page with a version of its own, as many servers give)
  const tagged = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => { await r.arrayBuffer(); const b = "<html>welcome</html>"; return new Response(b, { headers: { etag: `"${new Bun.CryptoHasher("md5").update(b).digest("hex")}"` } }); } });
  const own = await Promise.all([1, 2, 3, 4].map(async (nth) => {
    const vol = await store.volume(), c = await store.mint(vol), dir = join(root, `own${nth}`), st = join(root, `os${nth}`);
    put(dir, "a.txt", "one\n"); await saveIn(vol, dir, { state: st }); put(dir, "a.txt", "two, and more\n", 30);
    // (its nth write)
    let n = 0, lied = false;
    const liar = new VolumeStore({ volume: vol.volume, pace: new Pace(0), creds: async () => { if (writing && ++n === nth) { lied = true; return { ...c, endpoint: tagged.url.origin }; } return c; } });
    let writing = false; const real = liar.call.bind(liar);
    liar.call = (m, ...x) => { writing = m === "PUT"; return real(m, ...x); };
    const r = await saveIn(vol, dir, { state: st, store: liar });
    return { lied, ok: !r.error && same((await copyOf(vol)).files, { "a.txt": "two, and more\n" }), why: r.error?.message };
  }));
  ok(own.filter((r) => r.lied).length >= 3 && own.every((r) => r.ok), "…nor one that has a version of its own: only the hash of what was sent, or what was sent read back, is", own);
  tagged.stop(true);
  const other = await store.volume(), c = await store.mint(other), at412 = new VolumeStore({ volume: other.volume, pace: new Pace(0), creds: async () => ({ ...c, endpoint: full.url.origin }) });
  ok((await at412.create("repo/data/x", Buffer.from("x")).catch((e) => e.status)) === 412, "nor is another program's refusal for \"it's there already\"");
  page.stop(true); full.stop(true);
  // (a write answered as only a read is: "no such key", in the store's own words)
  const none = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => { await r.arrayBuffer(); return new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 }); } });
  const vol = await store.volume(), k = await store.mint(vol), dir = join(root, "none"), st = join(root, "none-s");
  put(dir, "a.txt", "one\n"); await saveIn(vol, dir, { state: st }); put(dir, "a.txt", "two, and more\n", 30);
  let data = false;
  const lies = new VolumeStore({ volume: vol.volume, pace: new Pace(0), creds: async () => (data ? { ...k, endpoint: none.url.origin } : k) }), real = lies.call.bind(lies);
  lies.call = (m, p, ...x) => { data = m === "PUT" && p.includes("/repo/data/"); return real(m, p, ...x); };
  const r = await saveIn(vol, dir, { state: st, store: lies }), then = await copyOf(vol);
  const at404 = new VolumeStore({ volume: vol.volume, pace: new Pace(0), creds: async () => ({ ...k, endpoint: none.url.origin }) });
  ok(r.error?.status === 404 && then.head.generation === 1 && same(then.files, { "a.txt": "one\n" }) && (await at404.names("repo/keys/").catch((e) => e.status)) === 404, "a write, or a list, answered with \"no such key\": it failed, and the version before stays", [r.error?.message, then.head.generation]);
  const r2 = await saveIn(vol, dir, { state: st });
  ok(!r2.error && same((await copyOf(vol)).files, { "a.txt": "two, and more\n" }), "…and the next save goes on", r2.error?.message);
  none.stop(true);
}
done();
