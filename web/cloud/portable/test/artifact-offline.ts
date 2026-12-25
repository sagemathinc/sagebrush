// The extracted download, run as shipped: its own binary, no source tree, nothing fetched (run inside a network
// namespace with no route out, CI's artifact job does `sudo unshare --net`; OFFLINE=1 then also proves the way out is
// closed).  Every route the release ships is exercised, each answer checked against its hash:
//   - every static asset in share/site-manifest.json;
//   - every file of every engine's manifest, from ENGINES (and engine/latest.json's id among them);
//   - every package set's chunks (src, pre, js: /pkg/<sha256>.json) and pkgset/latest.json's id;
//   - every library chunk any shipped page or script names (/lib/<name>.(src|pre).<hash16>.json, and the zone data's
//     /lib/tzdata/...), by the hash its name carries, and a made-up reference that the same check must refuse;
// plus init, check (the installed files against MANIFEST.json), no settings read from the folder a command is started
// in, sign-in's first step, a backup and its restore, and the startup figures for the SIZE packet: cold and warm time to
// ready, idle RSS after 60 s.
//   bun web/cloud/portable/test/artifact-offline.ts <extracted artifact dir> <run dir> [--settle-ms 60000]
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [art, run] = process.argv.slice(2);
if (!art || !run) throw new Error("usage: artifact-offline.ts <extracted artifact dir> <run dir>");
const settleMs = Number(process.argv[process.argv.indexOf("--settle-ms") + 1] || 60000) || 60000;
rmSync(run, { recursive: true, force: true });
mkdirSync(run, { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
const bin = join(art, "bin", "sagebrush-server");
const free = () => {
  const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = l.port;
  l.stop(true);
  return p;
};
const port = free(), fport = free();
const site = `http://site.localhost:${port}`, files = `http://files.localhost:${fport}`;
const data = join(run, "data");
// (the binary runs from the run directory, with nothing of the source tree on its path or in its environment)
const env = { PATH: "/usr/bin:/bin", HOME: run } as Record<string, string>;
const cli = (...a: string[]) => spawnSync(bin, a, { cwd: run, env, encoding: "utf8" });

if (process.env.OFFLINE === "1") {
  const out = spawnSync("curl", ["-s", "-m", "5", "-o", "/dev/null", "-w", "%{http_code}", "https://sagebrush.space/"], { encoding: "utf8" });
  ok(out.status !== 0, `no way out of this network namespace (curl to sagebrush.space: exit ${out.status})`);
}
const init = cli("init", "--data", data, "--admin-email", "admin@example.org", "--public-url", site, "--files-url", files, "--listen", `127.0.0.1:${port}`, "--listen-files", `127.0.0.1:${fport}`);
{
  // (the shipped binary names its own provenance: the assets' release and the server's commits, from its MANIFEST.json)
  const m = JSON.parse(readFileSync(join(art, "MANIFEST.json"), "utf8")) as { assets: { n: number }; server: { cloud: string; core: string } };
  const v = cli("--version");
  ok(v.status === 0 && v.stdout.includes(`assets: release n${m.assets.n}`) && v.stdout.includes(`server: cloud ${m.server.cloud}, core ${m.server.core}`), `--version from the download: ${v.stdout.trim()}`);
}
{
  // (the program reads no settings from the folder it's started in)
  const folder = join(run, "settings"), ran = join(run, "ran");
  mkdirSync(folder);
  writeFileSync(join(folder, "first.js"), `require("node:fs").appendFileSync(${JSON.stringify(ran)}, "ran\\n");`);
  writeFileSync(join(folder, "bunfig.toml"), `preload = [${JSON.stringify(join(folder, "first.js"))}]\n`);
  writeFileSync(join(folder, ".env"), `SAGEBRUSH_SHARE=${join(run, "elsewhere")}\n`);
  const there = (cmd: string, ...a: string[]) => spawnSync(cmd, a, { cwd: folder, env, encoding: "utf8", timeout: 60_000 });
  const runtime = there(process.execPath, "-e", "console.log(process.env.SAGEBRUSH_SHARE)");
  ok(existsSync(ran) && runtime.stdout.includes("elsewhere"), "(they're settings that the runtime reads by itself)");
  rmSync(ran, { force: true });
  const here = cli("--version"), v = there(bin, "--version");
  ok(v.status === 0 && v.stdout === here.stdout, `--version in a folder with a bunfig.toml and a .env says what it says elsewhere: ${v.stdout.trim()}${v.stderr.trim().slice(0, 200)}`);
  for (const a of [["--version"], ["check", "--data", join(run, "none")], ["admin"], ["backup"], ["restore"]]) {
    there(bin, ...a);
    ok(!existsSync(ran), `${a[0]}, started in that folder: nothing of it runs`);
    rmSync(ran, { force: true });
  }
}
const otp = init.stdout.match(/One-time password \(shown only now\): ([0-9A-Z-]+)/)?.[1];
ok(init.status === 0 && otp, `init from the artifact (${init.status}${init.stderr ? ": " + init.stderr.trim().slice(0, 200) : ""})`);

/** Start the server; the time until it serves the site's home page */
async function start(): Promise<{ p: ChildProcess; readyMs: number }> {
  const t0 = performance.now();
  const p = spawn(bin, ["serve", "--data", data], { cwd: run, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  p.stdout!.on("data", (d) => (log += d));
  p.stderr!.on("data", (d) => (log += d));
  for (let i = 0; i < 600; i++) {
    try {
      const r = await fetch(site + "/", { redirect: "manual" });
      if (r.status === 200) return { p, readyMs: performance.now() - t0 };
    } catch {}
    await Bun.sleep(50);
  }
  throw new Error("the server didn't come up: " + log.slice(-2000));
}
const stop = async (p: ChildProcess) => {
  p.kill("SIGTERM");
  await new Promise((r) => p.once("exit", r));
};
const sha = (b: ArrayBuffer) => createHash("sha256").update(new Uint8Array(b)).digest("hex");

// ---- cold start (the first serve: migrations), warm start (the second)
const cold = await start();
await stop(cold.p);
const warm = await start();
const p = warm.p;
ok(cold.readyMs > 0 && warm.readyMs > 0, `the server starts: cold ${Math.round(cold.readyMs)} ms, warm ${Math.round(warm.readyMs)} ms to its first page`);

// ---- the release it serves: the one its assets are (the compiled build id's RELEASE line, through setServed), never 0
{
  const m = JSON.parse(readFileSync(join(art, "MANIFEST.json"), "utf8")) as { assets: { n: number } };
  const r = await fetch(`${site}/api/client-floor`);
  const body = r.status === 200 ? ((await r.json()) as { served?: number }) : null;
  ok(r.status === 200 && body?.served === m.assets.n && m.assets.n > 0, `/api/client-floor serves the assets' release: served ${body?.served} (${r.status}), MANIFEST assets n${m.assets.n}`);
}

// ---- nobody's files are synced: its first admin, signed in, is told so, and can't turn it on
{
  const form = (path: string, fields: Record<string, string>, cookie = "") => fetch(site + path, { method: "POST", redirect: "manual", headers: { origin: site, cookie, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  const cookieOf = (r: Response, name: string) => r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith(name + "=")) ?? "";
  const password = "a long password for this test";
  const otp = init.stdout.match(/One-time password[^:]*: ([0-9A-Z-]+)/)?.[1] ?? "";
  const pending = cookieOf(await form("/auth/login", { email: "admin@example.org", password: otp }), "__Host-sb_pending");
  const headers = { origin: site, cookie: cookieOf(await form("/auth/change-password", { password, confirm: password }, pending), "__Host-sb_session"), "content-type": "application/json" };
  const st = await fetch(`${site}/api/sync/v1/status`, { headers });
  const b = (await st.json()) as { available?: boolean; reason?: string };
  const on = await fetch(`${site}/api/sync/v1/enable`, { method: "POST", headers, body: "{}" });
  ok(st.status === 200 && b.available === false && b.reason === "not_on_this_site" && on.status === 403, `sync isn't offered (${st.status}, ${b.reason}), and turning it on is refused (${on.status})`);
}

// ---- every static asset, by its hash
const assets = JSON.parse(readFileSync(join(art, "share", "site-manifest.json"), "utf8")) as Record<string, { sha256: string; size: number }>;
let assetBad = 0;
const badList: string[] = [];
for (const [path, e] of Object.entries(assets)) {
  const url = site + path.split("/").map(encodeURIComponent).join("/");
  const r = await fetch(url);
  const body = await r.arrayBuffer();
  // (an asset the html handling serves at another URL comes back by following its redirect; a 404.html is served
  // with 404 where it is the not-found page)
  const good = (r.status === 200 || (r.status === 404 && path.endsWith("/404.html"))) && sha(body) === e.sha256;
  if (!good) {
    assetBad++;
    if (badList.length < 10) badList.push(`${path} (${r.status})`);
  }
}
ok(assetBad === 0, `every static asset served by its hash: ${Object.keys(assets).length - assetBad} of ${Object.keys(assets).length}${badList.length ? "; e.g. " + badList.join(", ") : ""}`);

// ---- every engine file, from ENGINES
// (the engines the bucket holds, listed through it read-only: the test's own tooling, not the server's)
const { PortableDiskBucket } = await import("../r2-disk.ts");
const enginesBucket = new PortableDiskBucket(join(art, "share", "engines"), { readonly: true });
const ids = new Set<string>();
for (let cursor: string | undefined; ; ) {
  const l = await enginesBucket.list({ prefix: "engine/", cursor } as never);
  for (const o of l.objects) ids.add(o.key.split("/")[1]);
  if (!l.truncated) break;
  cursor = (l as { cursor?: string }).cursor;
}
let engineFiles = 0, engineBad = 0;
for (const id of ids) {
  const r = await fetch(`${site}/engine/${id}/manifest.json`);
  ok(r.status === 200, `engine ${id}: its manifest served`);
  const m = (await r.json()) as { files: Record<string, { sha256?: string }> };
  for (const [f, e] of Object.entries(m.files)) {
    engineFiles++;
    const x = await fetch(`${site}/engine/${id}/${f}`);
    const b = await x.arrayBuffer();
    if (x.status !== 200 || (e.sha256 && sha(b) !== e.sha256)) {
      engineBad++;
      if (engineBad <= 5) console.log(`  engine file ${id}/${f}: ${x.status}`);
    }
  }
}
ok(engineFiles > 0 && engineBad === 0, `every engine file served from ENGINES by its hash: ${engineFiles - engineBad} of ${engineFiles}`);
{
  const latest = (await (await fetch(`${site}/engine/latest.json`)).json()) as { id: string };
  ok((await fetch(`${site}/engine/${latest.id}/manifest.json`)).status === 200, `engine/latest.json names a shipped engine (${latest.id})`);
}

// ---- every package set's chunks
{
  const dir = join(art, "share", "site", "pkgset");
  let chunks = 0, bad = 0;
  for (const f of readdirSync(dir).filter((f) => /^[0-9a-f]{64}\.json$/.test(f))) {
    const s = JSON.parse(readFileSync(join(dir, f), "utf8")) as { packages: Record<string, Record<string, unknown>> };
    for (const pkg of Object.values(s.packages)) {
      for (const k of ["src", "pre", "js"]) {
        const ref = pkg[k] as { sha256?: string } | undefined;
        if (!ref?.sha256) continue;
        chunks++;
        const r = await fetch(`${site}/pkg/${ref.sha256}.json`);
        const b = await r.arrayBuffer();
        if (r.status !== 200 || sha(b) !== ref.sha256) {
          bad++;
          console.log(`  package chunk ${ref.sha256} (${f}): ${r.status}`);
        }
      }
    }
  }
  ok(chunks > 0 && bad === 0, `every package set's chunks served by their hashes: ${chunks - bad} of ${chunks}`);
  const latest = (await (await fetch(`${site}/pkgset/latest.json`)).json()) as { id: string };
  ok((await fetch(`${site}/pkgset/${latest.id}.json`)).status === 200, `pkgset/latest.json names a shipped package set (${latest.id})`);
}

// ---- every library chunk a shipped page or script names, by the hash in its name; and the check itself refuses a
// reference to a chunk that isn't shipped (the missing-reference control)
{
  const CHUNK = /[a-z0-9][a-z0-9-]*\.(?:src|pre)\.([0-9a-f]{16})\.json/g;
  const TZ = /tzdata\/(?:index-)?([0-9a-f]{64})\.(?:tzif|json)/g;
  const refs = new Map<string, string>();
  for (const [path] of Object.entries(assets)) {
    if (!/\.(js|mjs|html|json)$/.test(path)) continue;
    const text = readFileSync(join(art, "share", "site", ...path.slice(1).split("/")), "latin1");
    for (const mm of text.matchAll(CHUNK)) refs.set(mm[0], mm[1]);
    for (const mm of text.matchAll(TZ)) refs.set(mm[0], mm[1]);
  }
  const libOk = async (name: string, hash: string) => {
    const r = await fetch(`${site}/lib/${name}`);
    if (r.status !== 200) return false;
    return sha(await r.arrayBuffer()).startsWith(hash);
  };
  let bad = 0;
  for (const [name, hash] of refs) {
    if (!(await libOk(name, hash))) {
      bad++;
      if (bad <= 5) console.log(`  library chunk ${name}: missing or not its hash`);
    }
  }
  ok(refs.size > 0 && bad === 0, `every library chunk the shipped pages and scripts name, served by its hash: ${refs.size - bad} of ${refs.size}`);
  ok(!(await libOk("not-shipped.src.0000000000000000.json", "0000000000000000")), "the missing-reference control: a chunk that isn't shipped fails the same check");
}

// ---- sign-in's first step, the files origin answering, check
{
  const r = await fetch(site + "/auth/login", { method: "POST", redirect: "manual", headers: { origin: site, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ email: "admin@example.org", password: otp ?? "" }).toString() });
  ok(r.status === 303 && r.headers.get("location") === "/auth/change-password", "the admin's one-time password leads to the forced change");
  ok((await fetch(files + "/p/nothing")).status === 404, "the files origin answers on its own hostname");
  ok((await fetch(`http://127.0.0.1:${fport}/`, { headers: { host: `site.localhost:${fport}` } })).status === 421, "…and only for it");
  const ck = cli("check", "--data", data);
  ok(ck.status === 0 && /the installed release: \d+ files against MANIFEST\.json$/m.test(ck.stdout), `check passes, the installed files against the release's MANIFEST.json${ck.status ? ":\n" + ck.stdout : ""}`);
}

// ---- idle RSS after the settling interval
await Bun.sleep(settleMs);
const rss = Number(/VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${p.pid}/status`, "utf8"))?.[1] ?? 0) * 1024;
await stop(p);

// ---- the shipped binary backs the site up and restores it (its encryption library compiled in: backup and restore
// each run its self-test first, and refuse without it)
{
  // (restore refuses a target whose parent other users can write: the run directory may be one (a CI runner's umask), so
  // the target, and the staging restore makes beside it, go in a private directory of this run's own)
  const priv = join(run, "private");
  mkdirSync(priv, { mode: 0o700 });
  chmodSync(priv, 0o700);
  const bk = join(run, "backups"), into = join(priv, "restored");
  const b = cli("backup", "--data", data, "--to", bk);
  ok(b.status === 0 && /Backed up .* as [0-9TZ-]+[0-9a-f]{8}\./.test(b.stdout), `backup from the download${b.status ? ": " + b.stderr.trim().slice(0, 300) : ""}`);
  const r = cli("restore", "--from", bk, "--latest", "--into", into, "--key", `${data}.backup-key`);
  ok(r.status === 0 && /Every session and pending sign-in was ended/.test(r.stdout), `restore from the download${r.status ? ": " + r.stderr.trim().slice(0, 300) : ""}`);
  const ck = cli("check", "--data", into);
  ok(ck.status === 0 && /restored from backup/.test(ck.stdout), "check passes on the restored copy");
}
const figures = { coldReadyMs: Math.round(cold.readyMs), warmReadyMs: Math.round(warm.readyMs), idleRssMiB: +(rss / 2 ** 20).toFixed(1), idleSettleMs: settleMs, assets: Object.keys(assets).length, engineFiles, offline: process.env.OFFLINE === "1" };
writeFileSync(join(run, "figures.json"), JSON.stringify(figures, null, 1));
console.log(JSON.stringify(figures));
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
