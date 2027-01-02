// A saved copy put back (host/src/drive/restore.ts) asks for the packs of the files that come next while it writes those before: several at
// once, each once, no more of them in memory than it may keep, and what goes wrong with one is said as it was when they came one by one.
//   bun web/cloud/hostdrive/test-drive-packs.mjs
// ci: checks.3 order=62 runner=bun
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { restore } from "../../../host/src/drive/restore.ts";
import { Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { check } from "../../../host/test/kit.mjs";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-packs");
const root = mkdtempSync(join(tmpdir(), "sbpacks-"));
const { store, core, put, PASS, volumeStore, saveIn } = await workshop(root);
const unhandled = []; process.on("unhandledRejection", (e) => unhandled.push(String(e)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), MB = 1 << 20;
const v = await store.volume(), D = join(root, "from"), want = {};
// (a step of the save has two of these files, and a pack of their own)
for (let i = 10; i < 34; i++) { const p = `${i < 22 ? "a" : "b"}/f${i}`, b = randomBytes(700_000); put(D, p, b); want[p] = b; }
const saved = await saveIn(v, D, { step: { bytes: 1_400_000 } });
let n = 0;
/** Put back into a new folder. `get`: run before a pack is read, with how many are on their way; what was asked for is in `log` */
async function back(o = {}) {
  const s = await volumeStore(v, "ro"), real = s.get.bind(s), log = { asked: new Map(), open: 0, most: 0, bytes: 0, mostBytes: 0 }, to = join(root, `to${++n}`);
  if (o.beside) s.besideIn = o.beside;
  s.get = async (k) => {
    if (!k.startsWith("repo/data/")) return real(k);
    const nth = log.asked.size + 1; log.asked.set(k, (log.asked.get(k) ?? 0) + 1); log.open++; log.most = Math.max(log.most, log.open);
    try { await wait(60); const r = await real(k); return o.get ? await o.get(k, r, nth, log) : r; } finally { log.open--; }
  };
  const r = await restore({ folder: to, password: PASS, never: [], homes: [], generation: 0 }, { store: s, core: o.core ?? core, ...o.with }).catch((error) => ({ error }));
  return { r, log, to, all: Object.entries(want).filter(([p, b]) => { try { return readFileSync(join(to, p)).equals(b); } catch { return false; } }).length, left: existsSync(to) ? readdirSync(to, { recursive: true }).filter((x) => /restoring/.test(String(x))).length : 0 };
}
const said = (x) => [x.r.error ? `${x.r.error.kind ?? ""} ${x.r.error.message}` : x.r, [...x.log.asked.values()].join(""), x.log.most, x.all, x.left];
ok(!saved.error && saved.steps >= 8, "the copy has many packs", saved.error ?? saved.steps);

// (each into a folder of its own, all at the same time)
const [all, slowly, little, none] = await Promise.all([back(), back({ beside: () => false }), back({ with: { cache: 4_500_000 } }), back({ with: { cache: 1000 } })]);
{
  const x = all;
  ok(!x.r.error && x.all === 24 && x.r.files === 24 && x.log.most > 1 && x.log.most <= 4 && [...x.log.asked.values()].every((k) => k === 1), "several packs come at once, four at most, and each once", said(x));
}
{
  const x = slowly;
  ok(!x.r.error && x.all === 24 && x.log.most === 1, "one after the other where the line isn't fast enough, or the store asks for less", said(x));
}
{
  // (room for three of the packs: with the one that's in use, two may come)
  const x = little;
  ok(!x.r.error && x.all === 24 && x.log.most === 2 && [...x.log.asked.values()].every((k) => k === 1), "what's on its way counts as kept: with little room fewer come, and none twice", said(x));
  const y = none;
  ok(!y.r.error && y.all === 24 && y.log.most === 1, "with room for none, each comes when it's needed", said(y));
}
{
  // (one that isn't there, seen before its turn: what comes before it is put back, and it's said as when it's asked for in its turn)
  const names = [...all.log.asked.keys()], gone = names[Math.floor(names.length / 2)];
  const get = async (k, r) => (k === gone ? null : r), fails = async (k, r) => { if (k === gone) throw new Error("the line went"); return r; }, slow = async (k, r, i) => { if (i > 5) throw new Error("stopped"); return r; };
  const [x, y, z, w] = await Promise.all([back({ get }), back({ get, beside: () => false }), back({ get: fails }), back({ get: slow })]);
  ok(x.r.error && x.r.error.kind === y.r.error?.kind && x.r.error.message === y.r.error.message && x.all === y.all && x.all > 0 && x.all < 24 && !x.left, "a pack that's gone ends it where it would have, with the same words", [said(x), said(y)]);
  ok(z.r.error?.message === "the line went" && z.all === x.all && !z.left, "…and so does a line that goes", said(z));
  await wait(150);
  ok(w.r.error?.message === "stopped" && w.all > 0 && !w.left && !unhandled.length, "all that are on their way fail at once: said once", [said(w), unhandled]);
}
{
  // a large file, in pieces, whose list says which pack each is in
  const probe = await core.createConfig().then(async (c) => core.open(c, await core.createKey(PASS), PASS));
  if (!probe.parts) console.log("  (this core stores no files in parts: the rows for them wait for one that does)");
  else {
    const L = join(root, "large"), b = randomBytes(40 * MB + 5), lv = await store.volume(); put(L, "big", b);
    const s1 = await saveIn(lv, L, { step: { large: { over: 2 * MB, bytes: 4 * MB, ms: 1e9, turn: 1e9, quiet: 0 } } });
    const s = await volumeStore(lv, "ro"), real = s.get.bind(s), to = join(root, "large-back"), packs = new Map(); let open = 0, most = 0, asked = 0;
    const telling = { ...core, open: async (...a) => { const r = await core.open(...a), was = r.parts.pieces.bind(r.parts), parts = new Proxy(r.parts, { get: (t, k) => (k !== "pieces" ? (typeof t[k] === "function" ? t[k].bind(t) : t[k]) : async (snap, p, fetch) => {
            const l = await was(snap, p, fetch), out = []; let had = "";
      for (const x of l) { let id = had, bytes = 0; await t.part([x.id], async (k, range) => { const whole = (await real(`repo/${k}`)).body, got = range ? whole.slice(range.start, range.end + 1) : whole; id = k.split("/").at(-1); bytes = whole.length; packs.set(id, bytes); return got; }); out.push(id === had ? x : { ...x, pack: { id, bytes } }); had = id; }
      return out; }) }); return new Proxy(r, { get: (t, k) => (k === "parts" ? parts : typeof t[k] === "function" ? t[k].bind(t) : t[k]) }); } };
    s.get = async (k) => { if (!k.startsWith("repo/data/")) return real(k); open++; asked++; most = Math.max(most, open); try { await wait(60); return await real(k); } finally { open--; } };
    const r = await restore({ folder: to, password: PASS, never: [], homes: [], generation: 0 }, { store: s, core: telling, over: 2 * MB, cache: 36 * MB }).catch((error) => ({ error }));
    ok(!s1.error && !r.error && readFileSync(join(to, "big")).equals(b) && most > 1 && most <= 4 && asked <= packs.size + 1, "the packs of a large file's next pieces come several at once too", [s1.error, r.error ?? r, most, asked, [...packs.values()]]);
  }
}
{
  // the line's own measure: nothing beside another until it's known, and then only what ends within a minute
  const body = new Uint8Array(1_200_000), http = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async () => { await wait(300); return new Response(body, { headers: { etag: `"${"0".repeat(32)}"` } }); } });
  const c = { endpoint: `http://127.0.0.1:${http.port}`, bucket: "b", region: "r", accessKeyId: "a", secretAccessKey: "s", expires: 9e9 };
  const s = new VolumeStore({ volume: "v", creds: async () => c, pace: new Pace(0) }), before = s.besideIn(0, 1);
  await s.get("repo/data/00/x");
  // (at most 4 MB a second by the wait alone, so 240 MB a minute; and however slow this computer is, some)
  ok(!before && s.besideIn(0, 1) && !s.besideIn(0, 250e6) && !s.besideIn(250e6, 1), "the line is measured by what came in", [before, s.besideIn(0, 1), s.besideIn(0, 250e6)]);
  const p = new VolumeStore({ volume: "v", creds: async () => c, pace: new Pace(0), inPace: new Pace(5e6) }); await p.get("repo/data/00/x"); p.o.inPace.rate = 1000;
  ok(p.besideIn(0, 50_000) && !p.besideIn(0, 70_000), "…and held to the rate that's set for it");
  http.stop(true);
}
{
  // the disk fails once, wherever that is: it ends there, or each file is back or told of. (Little room, so that the lists of folders are fetched
  // again, by the look ahead too, while files wait to be placed)
  const fv = await store.volume(), F = join(root, "folders"), files = {};
  for (let i = 0; i < 12; i++) { const p = `d${i >> 1}/s${i % 2}/f${i}`, b = randomBytes(600_000); put(F, p, b); files[p] = b; }
  const s1 = await saveIn(fv, F, { step: { bytes: 1_200_000 } }), c = await store.mint(fv, { mode: "ro" });
  const one = async (n) => {
    const s = new VolumeStore({ volume: fv.volume, creds: async () => c, pace: new Pace(0) }), to = join(root, `fails${n}`); let k = 0; s.besideIn = () => true;
    const r = await restore({ folder: to, password: PASS, never: [], homes: [], generation: 0 }, { store: s, core, cache: 1000, disk: (w) => { if (w === "bytes" && ++k === n) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); } }).catch((error) => ({ error }));
    const there = Object.entries(files).filter(([p, b]) => { try { return readFileSync(join(to, p)).equals(b); } catch { return false; } }).length;
    return { n, reached: k >= n, silent: !r.error && there + (r.kept ?? 0) < 12, said: r.error ? String(r.error.kind ?? r.error.message) : [r.files, r.kept, there] };
  };
  const l = await Promise.all([1, 2, 3, 4, 5, 12].map(one));
  ok(!s1.error && l.every((x) => x.reached && !x.silent), "the disk fails once at any file: no file is lost without a word", l);
}
{
  // four that end together after 12 seconds: 6 MB in 12 s, 30 MB a minute. (The clock here goes ten times as fast)
  const real = performance.now.bind(performance), body = new Uint8Array(1_500_000), sum = createHash("md5").update(body).digest("hex");
  let come = 0, all, together;
  const http = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (q) => {
    if (q.method === "PUT") await q.arrayBuffer();
    const i = come++; if (i === 3) setTimeout(all, 1200);
    await together; await wait(i * 5);
    return new Response(q.method === "PUT" ? "" : body, { headers: { etag: `"${sum}"` } });
  } });
  const c = { endpoint: `http://127.0.0.1:${http.port}`, bucket: "b", region: "r", accessKeyId: "a", secretAccessKey: "s", expires: 9e9 }, rates = {};
  performance.now = () => real() * 10;
  try {
    for (const way of ["up", "down"]) {
      const s = new VolumeStore({ volume: "v", creds: async () => c, pace: new Pace(0) }); come = 0; together = new Promise((r) => (all = r));
      await Promise.all([0, 1, 2, 3].map((i) => (way === "up" ? s.create(`repo/data/00/x${i}`, body) : s.get(`repo/data/00/x${i}`))));
      const may = (n) => (way === "up" ? s.beside(0, n) : s.besideIn(0, n)); rates[way] = [may(1), may(60e6)];
    }
  } finally { performance.now = real; http.stop(true); }
  ok(rates.up.join() === "true,false" && rates.down.join() === "true,false", "four that end at once after a long time: the line isn't taken for a fast one", rates);
}
ok(!unhandled.length, "nothing fails unheard", unhandled);
store.stop();
done();
