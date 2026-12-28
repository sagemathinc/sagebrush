// A real power cut, as the disk sees it: host's side, keeper and agent on a file system of their own; at some moment its
// device is stopped where it is (nothing is flushed), copied, and everything ended. The copy is what a computer finds
// that comes up again: it's mounted, the host's side starts on it, and it must come to a right end. Needs root.
//   sudo bun power-cut.ts <keeper> [how many]     prints one line of JSON
process.env.KEEPER = process.argv[2];
const { kit } = await import("./kill-kit.ts");
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const sh = (c: string, ...a: string[]) => { const r = spawnSync(c, a, { encoding: "utf8" }); if (r.status) throw new Error(`${c} ${a.join(" ")}: ${r.stderr}`); return r.stdout.trim(); };
let seed = Number(process.env.SEED ?? 7); const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const wrong: string[] = [], N = Number(process.argv[3] ?? 10); let lost = 0, cut = 0, forgotten = 0, half = 0;
for (let i = 0; i < N; i++) {
  const base = mkdtempSync(join(tmpdir(), "power-")), a = join(base, "a"), b = join(base, "b"), dm = `power${process.pid}-${i}`; mkdirSync(a); mkdirSync(b);
  sh("truncate", "-s", "200M", join(base, "disk")); sh("mkfs.ext4", "-q", join(base, "disk"));
  const loop = sh("losetup", "-f", "--show", join(base, "disk")); sh("dmsetup", "create", dm, "--table", `0 ${200 * 2048} linear ${loop} 0`); sh("mount", "-o", "commit=1", `/dev/mapper/${dm}`, a);
  const k = kit(a), ids: string[] = [], n = 2 + Math.floor(rnd() * 5);
  try {
    k.say(...Array.from({ length: n }, (_, j) => { ids.push(`m${j + 1}`); return { id: `m${j + 1}`, lines: 5 + Math.floor(rnd() * 60), ms: Math.floor(rnd() * 25), ...(rnd() < 0.3 ? { big: 100_000 } : {}) }; }));
    k.start(); await Bun.sleep(300 + rnd() * 5000);
    if (rnd() < 0.3) { k.kill(); await Bun.sleep(rnd() * 300); }
    sh("dmsetup", "suspend", "--noflush", "--nolockfs", dm); copyFileSync(join(base, "disk"), join(base, "disk2")); sh("dmsetup", "resume", dm);
    // (what the log had of messages is synced; the text of them is the test's)
    const was = k.log().length, sess = k.read("session").split("\n").filter(Boolean);
    k.kill(); for (const p of readdirSync("/proc")) if (/^\d+$/.test(p) && Number(p) !== process.pid) try { if (readFileSync(`/proc/${p}/cmdline`, "utf8").includes(k.dir)) process.kill(Number(p), "SIGKILL"); } catch {}
    await Bun.sleep(100);
    sh("mount", "-o", "loop", join(base, "disk2"), b);
    const dir = join(b, k.dir.slice(a.length + 1)); if (!readdirSync(b).includes(k.dir.slice(a.length + 1))) { half++; continue; }
    const c = kit(b, dir); for (const f of readdirSync(k.dir)) if (f === "inbox" || f.startsWith("wrote.")) copyFileSync(join(k.dir, f), join(dir, f));
    const log = c.log(), sess2 = c.read("session").split("\n").filter(Boolean); if (log.length < was) lost++;
    // (what the agent's own session forgot of a turn the log has the end of isn't given again)
    const seen = new Set(log.flatMap((e) => (e.t === "line" && e.done ? e.done : []))), gone = sess.filter((x) => !sess2.includes(x) && seen.has(x));
    c.start({ ACTS: "1" });
    const ok = await c.until(() => c.done(ids), 40_000); await Bun.sleep(60);
    const now = c.read("session").split("\n"), w = c.wrong(ids.filter((x) => now.includes(x) || !gone.includes(x)));
    if (gone.length) forgotten++; if (c.log().some((e) => e.t === "over")) cut++;
    if (!ok || w.length) { wrong.push(`${i}: ${ok ? "" : "no end; "}${w.join("; ").slice(0, 400)}`); if (process.env.SHOW) console.error(c.log().map((e) => JSON.stringify(e).slice(0, 140)).join("\n") + "\n" + c.read("acts").split("\n").slice(-12).join("\n") + c.read("told") + c.read("crash")); }
    c.kill(); for (const p of readdirSync("/proc")) if (/^\d+$/.test(p) && Number(p) !== process.pid) try { if (readFileSync(`/proc/${p}/cmdline`, "utf8").includes(dir)) process.kill(Number(p), "SIGKILL"); } catch {}
    await Bun.sleep(100);
  } catch (e) { wrong.push(`${i}: ${e}`); }
  finally { k.kill(); for (let n = 0; n < 20 && [a, b].some((x) => spawnSync("umount", [x]).status === 32 && spawnSync("mountpoint", ["-q", x]).status === 0); n++) await Bun.sleep(100); spawnSync("dmsetup", ["remove", "--retry", dm]); spawnSync("losetup", ["-d", loop]); rmSync(base, { recursive: true, force: true }); }
}
console.log(JSON.stringify({ cuts: N, logShorter: lost, goneOn: cut, sessionForgot: forgotten, nothingThere: half, wrong })); process.exit(wrong.length ? 1 : 0);
