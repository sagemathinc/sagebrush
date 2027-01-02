// A save of a host's folder (host/src/drive/save.ts) that is cut off with several objects on their way and the next step sealed;
// files stored first in versions of their own (apart); and the line that goes away under three writes: always whole versions.
//   bun web/cloud/hostdrive/test-drive-cut.mjs
// ci: checks.3 order=61 runner=bun
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadCore } from "../../../host/src/drive/core-module.ts";
import { restore } from "../../../host/src/drive/restore.ts";
import { createAll, Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { save } from "../../../host/src/drive/save.ts";
import { check, spawnTracked } from "../../../host/test/kit.mjs";
import { workshop } from "./drive-kit.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms)), sum = (b) => createHash("sha256").update(b).digest("hex"), isData = (p) => p.startsWith("repo/data/");
const real = (volume, creds) => new VolumeStore({ volume, creds: async () => creds, pace: new Pace(0) });
if (process.argv[2] === "child") {
  // ---- one save in a process of its own, which says when three objects are on their way, and is then killed
  const j = JSON.parse(await Bun.stdin.text()), s = real(j.volume, j.creds); let open = 0;
  const slow = { get: (p) => s.get(p), names: (p) => s.names(p), swap: (...a) => s.swap(...a), beside: () => true, create: async (p, b, x) => { if (isData(p) && ++open === 3) { console.log("three"); await wait(60_000); } if (isData(p) && open < 3) await wait(200); return s.create(p, b, x); } };
  await save(j.job, { store: slow, core: await loadCore(), step: j.step });
  console.log("done"); process.exit(0);
}

const { ok, done } = check("drive-cut"), root = mkdtempSync(join(tmpdir(), "sbcut-"));
const { store, core, put, volumeStore, saveIn, copyOf, same, PASS } = await workshop(root);
const unhandled = []; process.on("unhandledRejection", (e) => unhandled.push(String(e)));

// ---- a step of three packs and the folders' lists, and then a small one
const MB = 1_000_000, STEP = { bytes: 34 * MB }, made = (name) => { const dir = join(root, name), want = {}; for (let i = 0; i < 38; i++) { const n = `in/f${String(i).padStart(2, "0")}`, b = randomBytes(i < 34 ? MB : 50_000); put(dir, n, b, 1000 - i); want[n] = b; } return { dir, want, state: `${dir}-state` }; };
{
  const v = await store.volume(), f = made("stops"), s = await volumeStore(v); let bad = [], stops = 0, last = 0, most = 0;
  for (let n = 0; n < 20; n++) {
    // (each stop a write later than the last one; what is on its way then ends, or doesn't, by turns)
    let left = n, open = 0; const step = () => { if (left-- <= 0) throw new Error("stopped"); };
    const dying = { get: (p) => s.get(p), names: (p) => s.names(p), beside: () => true, swap: async (...a) => { step(); return s.swap(...a); },
      create: async (p, b, x) => { if (isData(p)) most = Math.max(most, ++open); try { await wait(5); step(); const r = await s.create(p, b, x); if (n % 2) step(); return r; } finally { if (isData(p)) open--; } } };
    const r = await saveIn(v, f.dir, { state: f.state, step: STEP, store: dying });
    if (await s.get("HEAD")) { const c = (await copyOf(v)).files, k = Object.keys(c); if (k.length < last || !k.every((p) => c[p].equals(f.want[p]))) bad.push(n); last = k.length; }
    if (!r.error) break;
    stops++;
  }
  ok(stops >= 5 && most >= 3 && !bad.length && same((await copyOf(v)).files, f.want), "stopped at each write in turn with three on their way: always a whole version, never fewer files, and at the end all of them", { stops, most, bad, last });
}
{
  const v = await store.volume(), f = made("killed"), creds = await store.mint(v), RULES = { git: false, skip: [], never: [], homes: [] };
  const p = spawnTracked(process.execPath, [new URL(import.meta.url).pathname, "child"], { stdio: ["pipe", "pipe", "inherit"] }), gone = new Promise((r) => p.once("exit", (_, how) => r(how)));
  p.stdin.end(JSON.stringify({ volume: v.volume, creds, step: STEP, job: { host: "hostA", folder: f.dir, password: PASS, rules: RULES, state: f.state } }));
  let said = ""; await Promise.race([new Promise((r) => p.stdout.on("data", (d) => { said += d; if (said.includes("three")) r(); })), gone, wait(15_000)]);
  p.kill("SIGKILL"); const how = await gone, s = await volumeStore(v), head = await s.get("HEAD"), then = await saveIn(v, f.dir, { state: f.state, step: STEP });
  ok(said.trim() === "three" && how === "SIGKILL" && head === null && !then.error && same((await copyOf(v)).files, f.want), "killed with three on their way: there's no version yet, and the next save makes it", [said, how, !!head, then.error?.message]);
}

// ---- what's new doesn't fit beside what's gone: stored first, in versions that HEAD doesn't name
{
  /** all that is in a folder: a file's bytes, rights and time; a folder with nothing in it */
  const all = (d, p = "", out = {}) => { const l = readdirSync(join(d, p)); if (p && !l.length) out[p] = "nothing in it"; for (const n of l) { const q = p ? `${p}/${n}` : n, s = lstatSync(join(d, q)); if (s.isDirectory()) all(d, q, out); else out[q] = `${sum(readFileSync(join(d, q)))} ${(s.mode & 0o777).toString(8)} ${Math.floor(s.mtimeMs)}`; } return out; };
  const changed = async (name) => {
    const v = await store.volume(), dir = join(root, name), state = `${dir}-state`, old = {};
    for (const n of "abcdef") put(dir, `d/${n}`, (old[`d/${n}`] = randomBytes(3000)));
    put(dir, "was/in/x", (old["was/in/x"] = randomBytes(100)));
    const first = await saveIn(v, dir, { state });
    for (const n of "abcdef") rmSync(join(dir, `d/${n}`));
    for (const n of "pqrstu") put(dir, `d/${n}`, randomBytes(3000));
    rmSync(join(dir, "was"), { recursive: true }); put(dir, "was", "a file now"); mkdirSync(join(dir, "none/here"), { recursive: true });
    chmodSync(join(dir, "d/q"), 0o700); utimesSync(join(dir, "d/r"), 1e9, 1e9);
    // (six files are some 1,050 bytes of that folder's list)
    return { v, dir, state, old, first, step: { list: 1500, files: 1 } };
  };
  const heads = async (v, stop) => { const s = await volumeStore(v), l = []; return { l, store: { get: (p) => s.get(p), names: (p) => s.names(p), beside: () => true, create: (...a) => s.create(...a), swap: async (p, b, e) => { if (stop !== undefined && l.length >= stop) throw new Error("the line is down"); const r = await s.swap(p, b, e); if (r) l.push(JSON.parse(new TextDecoder().decode(b))); return r; } } }; };
  const x = await changed("apart"), h = await heads(x.v), r = await saveIn(x.v, x.dir, { state: x.state, step: x.step, store: h.store }), to = join(root, "apart-back");
  const b = await restore({ folder: to, password: PASS, never: [], homes: [], generation: 1 }, { store: await volumeStore(x.v, "ro"), core }).catch((e) => ({ error: e.message })), was = h.l.filter((q) => q.snapshot === h.l[0].snapshot).length;
  const got = b.error ? {} : all(to), want = all(x.dir);
  ok(!x.first.error && !r.error && was >= 4 && Object.keys(want).length === 8 && JSON.stringify(Object.entries(got).sort()) === JSON.stringify(Object.entries(want).sort()), "files that fit only once others are gone, a file where a folder was, an empty folder, rights and times: put back as they are", [x.first.error?.message, r.error?.message, was, b.error, Object.keys(want).filter((k) => want[k] !== got[k])]);
  const y = await changed("apart-stopped"), k = await heads(y.v, 3), s1 = await saveIn(y.v, y.dir, { state: y.state, step: y.step, store: k.store }), between = (await copyOf(y.v)).files, s2 = await saveIn(y.v, y.dir, { state: y.state, step: y.step });
  ok(s1.error?.message === "the line is down" && k.l.length === 3 && same(between, y.old) && !s2.error && same((await copyOf(y.v)).files, Object.fromEntries(Object.keys(want).filter((p) => p !== "none/here").map((p) => [p, readFileSync(join(y.dir, p))]))), "…stopped in the middle: the copy is as it was, and the next save finishes", [s1.error?.message, k.l.length, Object.keys(between), s2.error?.message]);
}

// ---- the line itself: what lies between the program and the store ends connections
{
  let how = null, cut = 0, asked = 0;
  const at = new URL(store.url), line = http.createServer((req, res) => {
    asked++; const parts = [], isPut = req.method === "PUT" && req.url.includes("/repo/data/"), mine = isPut && (how === "before" || how === "after") && cut < 3 ? (cut++, how) : how === "gone" && isPut ? "before" : null;
    req.on("error", () => {}); req.on("data", (d) => parts.push(d)); req.on("end", async () => {
      // (all three are there before the first is cut)
      if (mine === "before") { for (let i = 0; i < 100 && cut < 3 && how !== "gone"; i++) await wait(10); return req.socket.destroy(); }
      const on = http.request({ host: at.hostname, port: at.port, method: req.method, path: req.url, headers: req.headers }, (r) => { const l = []; r.on("data", (d) => l.push(d)); r.on("end", () => { if (mine === "after") return req.socket.destroy(); res.writeHead(r.statusCode, r.headers); res.end(Buffer.concat(l)); }); });
      on.on("error", () => req.socket.destroy()); on.end(Buffer.concat(parts));
    });
  });
  await new Promise((r) => line.listen(0, "127.0.0.1", r));
  const over = async (v) => { const c = await store.mint(v), to = new URL(c.endpoint); to.port = line.address().port; const s = real(v.volume, { ...c, endpoint: to.href.replace(/\/$/, "") }); s.beside = () => true; return s; };
  const three = () => Array.from({ length: 3 }, () => { const bytes = randomBytes(300_000), sha256 = sum(bytes); return { path: `repo/data/${sha256.slice(0, 2)}/${sha256}`, bytes, sha256 }; });
  const v = await store.volume(), direct = await volumeStore(v), there = async (l) => (await Promise.all(l.map(async (x) => { const g = await direct.get(x.path); return !!g && Buffer.compare(g.body, x.bytes) === 0; }))).filter(Boolean).length, got = [];
  for (const mode of ["before", "after"]) { how = mode; cut = 0; asked = 0; const l = three(), e = await createAll(await over(v), l).then(() => null, (x) => x.message); got.push([e, cut, asked, await there(l)].join()); }
  ok(got.join(" ") === ",3,6,3 ,3,6,3", "three writes cut off before the store has them, or after: each is sent once more, and all are there", got);
  // (for good: 1, 2 and 4 seconds are waited between the tries)
  const g = await store.volume(), dir = join(root, "gone"); for (let i = 0; i < 8; i++) put(dir, `f${i}`, randomBytes(100_000));
  how = "gone"; const r = await saveIn(g, dir, { state: `${dir}-state`, step: { bytes: 200_000 }, store: await over(g) }), then = asked; await wait(2500);
  const quiet = asked === then, none = await (await volumeStore(g)).get("HEAD"); how = null;
  const last = await saveIn(g, dir, { state: `${dir}-state`, step: { bytes: 200_000 }, store: await over(g) });
  ok(r.error?.code === "Unreachable" && quiet && none === null && !last.error && Object.keys((await copyOf(g)).files).length === 8, "the line gone for good: one error, nothing asked after it and no version; once it's back the next save finishes", [r.error?.message, quiet, !!none, last.error?.message]);
  line.closeAllConnections(); line.close();
}
ok(!unhandled.length, "nothing goes wrong unheard", unhandled);
done();
