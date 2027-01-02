// What the drive suites share: the real store (web/cloud/store/serve.ts, on a folder), and a stand-in for the site's one
// route a host calls (POST /api/drive/v1/token), which mints with the volume's owner key as the site does with its own.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdirSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadCore } from "../../../host/src/drive/core-module.ts";
import { Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { save } from "../../../host/src/drive/save.ts";
import { withParts } from "./parts-kit.mjs";
import { partsOf } from "../../../web/workspace/cloud-core.ts";
import { spawnTracked, until } from "../../../host/test/kit.mjs";

export const ROOT = new URL("../../..", import.meta.url).pathname;

export async function startStore(dir, env = {}, args = []) {
  mkdirSync(dir, { recursive: true });
  const p = spawnTracked(process.execPath, [join(ROOT, "web/cloud/store/serve.ts"), "--port", "0", "--data", join(dir, "data"), "--key-file", join(dir, "store.key"), "--open-create", ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  p.stdout.on("data", (d) => { out += d; });
  await until(() => /listening on (\S+)/.test(out), 15_000);
  const url = /listening on (\S+)/.exec(out)?.[1];
  if (!url) throw new Error(`the store didn't start: ${out}`);
  const volume = async () => {
    const r = await fetch(`${url}/v1/volumes`, { method: "POST", body: "{}" });
    if (!r.ok) throw new Error(`a volume: ${r.status}`);
    return r.json();
  };
  const mint = async (v, o = {}) => {
    const t = String(Math.floor(Date.now() / 1000)), mode = o.mode ?? "rw", body = JSON.stringify({ volume: v.volume, mode, ttlSec: o.ttl ?? 3600 });
    const msg = `sb-mint\n${v.volume}\n${mode}\n${t}\n${createHash("sha256").update(body).digest("hex")}`;
    const r = await fetch(`${url}/v1/tokens`, { method: "POST", body, headers: { "x-sb-time": t, authorization: `SBOwner ${createHmac("sha256", Buffer.from(v.ownerKey, "base64url")).update(msg).digest("base64url")}` } });
    if (!r.ok) throw new Error(`a token: ${r.status} ${await r.text()}`);
    return r.json();
  };
  return { url, volume, mint, stop: () => p.kill() };
}

/** The site's token route for these grants: {grant: volume}. `down` answers 503, `odd` a page with that status; `slow`: ms before it answers;
 *  `given`: run once access is made, before it's answered. */
export function startSite(store) {
  const grants = new Map(), site = { down: false, slow: 0, asked: 0, minted: 0, ttl: 3600, grants, give(v) { const g = "hd_" + randomBytes(32).toString("base64url"); grants.set(g, v); return g; }, giveRead(v) { const g = "hr_" + randomBytes(32).toString("base64url"); grants.set(g, v); return g; } };
  const s = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    async fetch(req) {
      if (site.down) return new Response("down", { status: 503 });
      if (site.odd) return new Response("<html>sign in</html>", { status: site.odd });
      const v = grants.get((req.headers.get("authorization") ?? "").replace(/^Bearer /, ""));
      if (new URL(req.url).pathname !== "/api/drive/v1/token" || req.method !== "POST") return new Response("no", { status: 404 });
      if (!v) return Response.json({ error: "no such grant" }, { status: 401 });
      site.minted++;
      site.asked++;
      if (site.slow) await Bun.sleep(site.slow);
      const access = await store.mint(v, { ttl: site.ttl, mode: (req.headers.get("authorization") ?? "").startsWith("Bearer hr_") ? "ro" : "rw" });
      await site.given?.();
      return Response.json(access);
    },
  });
  site.url = `http://127.0.0.1:${s.port}`;
  site.stop = () => s.stop(true);
  return site;
}

/** For a suite with its own folder `root` (removed at its end): the store and the core, and what saves a folder in this
 *  process and reads its copy back. */
export async function workshop(root, o = {}) {
  if (process.env.KEEP !== "1") process.on("exit", () => rmSync(root, { recursive: true, force: true }));
  const store = await startStore(join(root, "store"), { SB_STORE_CREATE_PER_MIN: "1000" }), core = o.parts ? withParts(await loadCore()) : await loadCore();
  const old = (p, s = 60) => { const t = Date.now() / 1000 - s; utimesSync(p, t, t); };
  const put = (dir, path, bytes, s) => { const p = join(dir, path); mkdirSync(join(p, ".."), { recursive: true }); writeFileSync(p, bytes); old(p, s); return p; };
  const mv = (dir, a, b) => { const p = join(dir, b); mkdirSync(join(p, ".."), { recursive: true }); renameSync(join(dir, a), p); };
  const RULES = { git: false, skip: [], never: [], homes: [] }, PASS = "p".repeat(43);
  const counted = () => ({ sent: 0, got: 0 });
  async function volumeStore(v, mode = "rw", n = counted(), of = store) {
    const c = await of.mint(v, { mode });
    return new VolumeStore({ volume: v.volume, creds: async () => c, pace: new Pace(0), sent: (x) => { n.sent += x; }, got: (x) => { n.got += x; } });
  }
  let states = 0;
  const repos = new Map(), readers = new Map();
  /** One save in this process, its own list unless given one. (What's gone goes at once, unless `away` says how long it stays) */
  async function saveIn(v, folder, o = {}) {
    const n = counted(), state = o.state ?? join(root, `state${++states}`);
    const r = await save({ host: o.host ?? "hostA", folder, password: o.password ?? PASS, rules: { ...RULES, ...o.rules }, state, emptied: o.emptied, goes: o.goes, asked: o.asked, answer: o.answer, apart: o.apart, unsure: o.unsure, away: o.away ?? 0, about: o.about, last: o.last, whole: o.whole }, { store: o.store ?? (await volumeStore(v, "rw", n)), core: o.core ?? core, step: o.step, progress: o.progress, ...(o.mayAdd ? { mayAdd: o.mayAdd } : {}), ...(o.told ? { away: o.told } : {}), ...(o.now ? { now: o.now } : {}) }).catch((e) => ({ error: e }));
    return { ...r, sent: n.sent, got: n.got, state };
  }
  /** What the volume holds now, as a browser reads it: {path: text}, with modes and times. (`of`: another store than this one) */
  async function copyOf(v, password = PASS, of = store) {
    // (its access asked for once: a test looks many times, and the store gives a volume only so many a minute)
    let s = readers.get(v.volume), top = await s?.get("HEAD").catch(() => null);
    if (!top) { s = await volumeStore(v, "ro", counted(), of); readers.set(v.volume, s); top = await s.get("HEAD"); }
    const head = JSON.parse(new TextDecoder().decode(top.body));
    // (opened once for each volume: making the key out of the password is most of the work)
    const config = (await s.get("repo/config")).body, [k] = await s.names("repo/keys/"), as = `${v.volume} ${k} ${password}`;
    const repo = repos.get(as) ?? (await core.open(config, (await s.get(`repo/keys/${k}`)).body, password));
    repos.set(as, repo);
    const fetch = partsOf(async (key) => (await s.get(`repo/${key}`)).body);
    await repo.loadIndex(head.index, fetch);
    const snap = await repo.snapshot(head.snapshot, fetch), files = {}, nodes = {}, dirs = [""];
    while (dirs.length) { const d = dirs.pop(); for (const n of await repo.list(snap, d, fetch)) { const p = d ? `${d}/${n.name}` : n.name; if (n.type === "dir") dirs.push(p); else { nodes[p] = n; if (n.type === "file") files[p] = Buffer.from(await repo.read(snap, p, fetch)); } } }
    return { head, files, nodes, repo, snap, fetch };
  }
  const same = (files, want) => JSON.stringify(Object.keys(files).sort()) === JSON.stringify(Object.keys(want).sort()) && Object.entries(want).every(([p, b]) => files[p].equals(Buffer.from(b)));
  return { store, core, old, put, mv, RULES, PASS, volumeStore, saveIn, copyOf, same };
}
