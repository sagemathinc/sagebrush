// The shipped keeper on a disk that stands still: a file system of its own, frozen (fsfreeze; needs root, so by hand and
// on a machine of one's own). An agent writes as fast as it can all the while.
//   sudo bun still-disk.ts <keeper>       prints one line of JSON; exit 1 if something isn't as it should be
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { tmpdir } from "node:os";
const KEEPER = process.argv[2], base = mkdtempSync(join(tmpdir(), "still-")), at = join(base, "m"), sh = (c: string, ...a: string[]) => { const r = spawnSync(c, a, { encoding: "utf8" }); if (r.status) throw new Error(`${c} ${a}: ${r.stderr}`); return r.stdout; };
mkdirSync(at); sh("truncate", "-s", "3G", join(base, "disk")); sh("mkfs.ext4", "-q", join(base, "disk")); sh("mount", "-o", "loop", join(base, "disk"), at);
const wrong: string[] = [], must = (ok: boolean, what: string) => { if (!ok) wrong.push(what); };
const mem = (pid: number) => { const t = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"), n = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(t)![1]); return { rss: n("Rss"), own: n("Private_Dirty") + n("Private_Clean") }; };
const wait = async (ok: () => boolean, ms = 5000) => { const t = performance.now(); while (!ok()) { if (performance.now() - t > ms) return -1; await Bun.sleep(1); } return performance.now() - t; };
const alive = (pid: number) => { try { return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, "utf8")); } catch { return false; } };
/** somebody at the keeper's socket: what it said last, and how long it takes to say how things are */
async function talk(dir: string) { const c = connect(join(dir, "s")); let last = "", n = 0; c.on("data", (b) => { last = b.toString().trimEnd().split("\n").at(-1)!; n++; }); c.on("error", () => {}); await new Promise((r) => c.on("connect", r)); return { c, last: () => last.split(" ").map((x) => (/^\d+$/.test(x) ? Number(x) : x)) as any[], async ask(epoch: number) { const was = n, t = performance.now(); c.write(`hello ${epoch}\n`); await wait(() => n > was, 3000); return n > was ? performance.now() - t : -1; } }; }
async function begin(name: string, mark: string, ...agent: string[]) {
  const dir = join(at, name); mkdirSync(dir);
  spawn(KEEPER, ["run", dir, base, "--", ...agent], { stdio: "ignore", detached: true, env: { ...process.env, SB_KEEPER: mark } }).unref();
  await wait(() => existsSync(join(dir, "agent")) && existsSync(join(dir, "s")));
  return { dir, pid: Number(readFileSync(join(dir, "began"), "utf8").split(" ")[2]), agent: Number(readFileSync(join(dir, "agent"), "utf8").split(" ")[0]) };
}
const out = (dir: string) => Buffer.concat(readdirSync(dir).filter((n) => /^out\.\d+$/.test(n)).sort().map((n) => readFileSync(join(dir, n))));
const res: Record<string, unknown> = {};
let frozen = false; const freeze = () => { sh("fsfreeze", "-f", at); frozen = true; }, thaw = () => { sh("fsfreeze", "-u", at); frozen = false; };
try {
  // 1. nothing to do, and a slow agent: what a keeper takes
  const q = await begin("quiet", "q".repeat(24), "sh", "-c", "echo one; exec sleep 1000"); await Bun.sleep(300);
  res.idleKB = mem(q.pid);
  // 2. an agent that writes without a stop, numbered lines
  const f = await begin("fast", "f".repeat(24), "awk", "BEGIN{for(i=1;i<=60000000;i++)print i\" some words to make the line a little longer\"}"), t = await talk(f.dir);
  res.answersMs = await t.ask(1); await Bun.sleep(500);
  freeze(); await Bun.sleep(1500);
  const a = t.last()[5]; await Bun.sleep(1500); const b = t.last()[5];
  must(a === b, "it says that more is on disk while the disk stands still"); res.stillFullKB = mem(f.pid);
  const io = () => Number(/wchar: (\d+)/.exec(readFileSync(`/proc/${f.agent}/io`, "utf8"))![1]), w0 = io(); await Bun.sleep(300); must(io() === w0, "the agent isn't held back"); res.heldBytes = w0 - b;
  must(w0 - b <= (256 << 10) + (64 << 10) + 65536, "more is held than the ring and the pipe take");
  let worst = 0; for (let i = 0; i < 50; i++) { const ms = await t.ask(1); worst = Math.max(worst, ms < 0 ? 1e9 : ms); } res.answersWhileStillMs = Math.round(worst * 100) / 100; must(worst < 100, "it doesn't answer while the disk stands still");
  // a signal gets through while the disk stands still
  const q2 = await talk(q.dir); await q2.ask(1); q2.c.write("signal 15\n"); res.signalWhileStillMs = Math.round(await wait(() => !alive(q.agent))); must(!alive(q.agent), "a signal waits for the disk");
  thaw(); must((await wait(() => t.last()[5] > b)) >= 0, "it doesn't go on"); must((await wait(() => existsSync(join(q.dir, "ended")))) >= 0, "the end wasn't written afterwards");
  await Bun.sleep(1000);
  // 3. ended by force while the disk stands still
  freeze(); await Bun.sleep(700);
  const t0 = performance.now(), e = spawnSync(KEEPER, ["end", `SB_KEEPER=${"f".repeat(24)}`]); res.endWhileStillMs = Math.round(performance.now() - t0); must(e.status === 0, `end: ${e.status}`); must(!alive(f.agent), "the agent outlives its keeper");
  thaw(); must((await wait(() => !existsSync(`/proc/${f.pid}`))) >= 0, "the keeper is still there");
  const o = out(f.dir), lines = o.toString("latin1").split("\n"); lines.pop();
  must(lines.every((l, i) => l === `${i + 1} some words to make the line a little longer`), "the output isn't what the agent wrote"); res.lines = lines.length;
  // 4. to its end, with the disk standing still now and then, and full in the middle (a second a try)
  const n = 3_000_000, g = await begin("whole", "g".repeat(24), "awk", `BEGIN{for(i=1;i<=${n};i++)print i}`), tg = await talk(g.dir); await tg.ask(1);
  for (let i = 0; i < 4; i++) { freeze(); await Bun.sleep(80); thaw(); await Bun.sleep(40); }
  must((await wait(() => existsSync(join(g.dir, "ended")), 30_000)) >= 0, "it never ended");
  const all = out(g.dir).toString("latin1").split("\n"); all.pop(); must(all.length === n && all.every((l, i) => l === String(i + 1)), `of ${n} lines ${all.length} are there`); res.wholeMB = Math.round(all.length * 7.6 / 1e6);
} catch (e) { wrong.push(String(e)); }
if (frozen) thaw();
for (const m of ["q", "f", "g"]) spawnSync(KEEPER, ["end", `SB_KEEPER=${m.repeat(24)}`]);
await Bun.sleep(100); spawnSync("umount", [at]); rmSync(base, { recursive: true, force: true });
console.log(JSON.stringify({ ...res, wrong })); process.exit(wrong.length ? 1 : 0);
