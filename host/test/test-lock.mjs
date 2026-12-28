// One host at a time on a folder (lock.ts): a second one says so and ends, having changed nothing; and the lock goes with
// the host, however it ends, also while something it started lives on.
//   bun host/test/test-lock.mjs
// ci: checks.1 order=57 runner=bun
import "../../web/own-home.mjs";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lockFile } from "../src/lock.ts";
import { writePending } from "../src/release/upgrade.ts";
import { VERSION } from "../src/release/version.ts";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("lock"), home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const said = (p) => { const r = { p, out: "", err: "" }; p.stdout.on("data", (d) => { r.out += d; }); p.stderr.on("data", (d) => { r.err += d; }); r.over = new Promise((ok) => p.once("exit", (code) => ok(code))); return r; };
const start = (dir, args = [], env = {}) => said(spawnTracked(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, "run", "--dir", dir, "--work", join(home, "work"), "--port", "0", ...args], { env: { ...process.env, SB_CLAUDE: join(STUBS, "claude"), SB_CODEX: join(STUBS, "codex"), ...env }, stdio: ["ignore", "pipe", "pipe"] }));
const up = (r) => until(() => /is running|#pair=/.test(r.out), 15_000);
/** Every file of the folder: its words, and when it was written. */
const all = (d) => readdirSync(d, { withFileTypes: true, recursive: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort().map((f) => `${f} ${statSync(f).mtimeMs} ${readFileSync(f, "latin1")}`);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

// ================= two hosts
{
  const dir = join(home, "two"), a = start(dir);
  ok(await up(a), "a host runs", a.err); await sleep(500);
  // (one that would be counted against a new version, if the folder were its)
  writePending(dir, { from: "0.0.1", to: VERSION, attempts: 0, at: Date.now() });
  const was = all(dir), t0 = performance.now(), b = start(dir), code = await Promise.race([b.over, sleep(15_000)]), ms = performance.now() - t0;
  ok(code === 1 && b.err.includes(`another host works on ${dir} already (process ${a.p.pid})`) && /a folder of its own \(--dir\)/.test(b.err) && !b.out.includes("is running"), "a second on its folder: says that one works there, which, and what to do, and ends", [code, b.err]);
  ok(JSON.stringify(all(dir)) === JSON.stringify(was) && a.p.exitCode === null && ms < 12_000, "…it changed nothing there, and the first runs on", ms);
  const c = start(join(home, "other")); ok(await up(c), "one on another folder runs beside it", c.err); c.p.kill("SIGKILL");
  // (one that's just ending is waited for)
  const d = start(dir); await sleep(1000); a.p.kill("SIGTERM");
  ok(await up(d) && await a.over === 0, "one that starts as the other ends waits for it, and runs", d.err);
  d.p.kill("SIGKILL"); await d.over;
  const e = start(dir); ok(existsSync(lockFile(dir)) && await up(e), "one that was killed leaves its file, and no lock", e.err); e.p.kill("SIGKILL"); await e.over;
}
// ================= what a host started lives on
{
  const dir = join(home, "child"), p = said(spawnTracked(process.execPath, ["-e", `import { lockFolder } from ${JSON.stringify(new URL("../src/lock.ts", import.meta.url).pathname)}; import { spawn } from "node:child_process"; const l = await lockFolder(${JSON.stringify(dir)}); const c = spawn("sleep", ["60"], { detached: true, stdio: "ignore" }), b = Bun.spawn(["sleep", "60"], { stdio: ["ignore", "ignore", "ignore"] }); console.log(JSON.stringify([l.held, c.pid, b.pid])); setInterval(() => {}, 1000);`], { stdio: ["ignore", "pipe", "pipe"] }));
  await until(() => p.out.includes("]"), 10_000); const [held, ...its] = JSON.parse(p.out);
  const { lockFolder } = await import("../src/lock.ts"), other = await lockFolder(dir, 0);
  p.p.kill("SIGKILL"); await p.over; const now = await lockFolder(dir, 0), live = its.every(alive);
  for (const pid of its) { try { process.kill(pid, "SIGKILL"); } catch {} }
  ok(held && !other.held && other.taken && now.held && live, "a host that's killed while what it started lives on: its folder is free at once", [held, other, now.held, live]);
  if (now.held) now.letGo();
}
// ================= whatever opens files by names it's given, in the host's own process
{
  const dir = join(home, "opened"), src = new URL("../src/", import.meta.url).pathname, p = said(spawnTracked(process.execPath, ["-e", `
    import { linkSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs"; import { join } from "node:path";
    import { lockFile, lockFolder } from "${src}lock.ts"; import { Place } from "${src}files/place.ts"; import { openWatches } from "${src}watches/watches.ts"; import { Checker } from "${src}checks/checks.ts";
    const dir = ${JSON.stringify(dir)}, h = join(dir, "..", "at-home"); mkdirSync(join(h, "sub"), { recursive: true }); writeFileSync(join(h, "sub", "a.txt"), "a");
    const l = await lockFolder(dir), f = lockFile(dir); linkSync(f, join(h, "hard")); linkSync(f, join(h, "sub", "hard")); symlinkSync(f, join(h, "soft")); symlinkSync(dir, join(h, "folder"));
    const place = new Place({ home: h, dir }), r = {};
    const ways = { read: (x) => place.read(x), stat: (x) => place.stat(x), copy: (x) => place.copy(x, join(h, "to-" + Math.random())) };
    for (const x of [f, join(h, "hard"), join(h, "soft"), join(h, "folder", "state", "host.lock"), join(h, "sub")]) for (const w in ways) { if (x.endsWith("sub") && w !== "copy") continue; try { await ways[w](x); r[w + " " + x.slice(h.length)] = "opened"; } catch {} }
    let ok = false; try { place.read(join(h, "sub", "a.txt")); ok = true; } catch {}
    const hostPath = (p) => join(h, p), ws = openWatches({ dir: join(dir, "watches"), hostPath, checker: new Checker({ resolvePath: hostPath, inside: () => true, cacheMs: 0 }), deliver: () => true, every: { pr: 1e7, repo: 1e7, tick: 1e7, batch: 30, read: 0 } }); ws.add("c", { kind: "file", path: "/hard" });
    for (let i = 0; i < 100 && !ws.overview().every((x) => x.checked); i++) await Bun.sleep(20); if (!ws.overview().every((x) => x.checked)) r.watch = "never looked";
    console.log(JSON.stringify([l.held, r, ok])); setInterval(() => {}, 1000);`], { stdio: ["ignore", "pipe", "pipe"] }));
  await until(() => p.out.includes("]") || p.p.exitCode !== null, 10_000); const [held, r, ok1] = JSON.parse(p.out || "[]"), { lockFolder } = await import("../src/lock.ts"), other = await lockFolder(dir, 0); p.p.kill("SIGKILL"); await p.over;
  ok(held && ok1 && r && !Object.keys(r).filter((k) => k !== "copy /soft").length && other.taken === true, "Files and file watches never open the lock's file, by any name that leads to it: it's held on", [held, r, other, p.err.slice(0, 600)]);
}
// ================= a disk with no locks
{
  const dir = join(home, "none"); mkdirSync(lockFile(dir), { recursive: true }); writeFileSync(join(lockFile(dir), "x"), "");
  const r = start(dir, ["--keepers", "on"]);
  ok(await up(r) && /can't be locked/.test(r.err) && /don't run on while it's away/.test(r.err) && !existsSync(join(dir, "state", "tool-keys.json")), "a folder that can't be locked: said, and the host runs as before there was a lock, its agents ending with it", r.err);
  r.p.kill("SIGKILL"); await r.over;
  const no = start(join(home, "odd"), ["--keepers", "maybe"]); ok(await no.over === 2 && /--keepers: on or off/.test(no.err), "--keepers is on or off", no.err);
}
done();
