// The real thing, killed at every step: host's side (client.ts), keeper, a stand-in agent. First without a death, counting
// the actions; then once for each action of the host's side, killed before it and after it, and once for each of the
// keeper's. What the log, the agent's session and the processes are at the end must be right each time.
//   bun kill-steps.ts [at a time]
import { chmodSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { KEEPER, kit, pool } from "./kill-kit.ts";
const AT = Number(process.argv[2] ?? 16), msgs = [{ id: "m1", lines: 3 }, { id: "m2", lines: 4, big: 300_000, pad: "y".repeat(100_000) }, { id: "m3", lines: 2 }], ids = msgs.map((m) => m.id);
async function once(die: string, keeperDies = 0, twice = "", o: { env?: Record<string, string>; then?: string; now?: boolean; asked?: boolean } = {}) {
  const k = kit(), E = { ACTS: "1", ...o.env };
  k.say(...msgs);
  const over = () => k.done(ids) && (!o.now || (existsSync(join(k.dir, "floors")) && readdirSync(join(k.dir, "k")).every((n) => { try { return JSON.parse(k.read(`k/${n}/about`)).keeper >= 2; } catch { return false; } })));
  // (a release with a floor that is above the keeper which runs, in the middle of its turn)
  if (o.now) void k.until(() => k.log().filter((e) => e.t === "line").length >= 3).then(() => writeFileSync(join(k.dir, "floors"), "2 0 2"));
  // (the person's word: start it again)
  if (o.asked) void k.until(() => k.log().filter((e) => e.t === "line").length >= 3).then(() => writeFileSync(join(k.dir, "again"), ""));
  const first = k.start({ ...(die ? { DIE: die } : {}), ...(keeperDies ? { SB_KEEPER_DIE: String(keeperDies) } : {}), ...E });
  let died = "";
  if (die) { died = await Promise.race([first, k.until(over).then(() => "")]); if (died) { if (twice) { const r = k.start({ DIE: twice, ...E }); await Promise.race([r, k.until(() => k.done(ids))]); k.kill(); } k.start(E); } }
  else if (keeperDies) { // (only the first keeper: the host's side that started it is replaced once it's gone, so the next has no such order)
    await k.until(() => k.keeperPid() > 0 || k.done(ids), 3000); const p = k.keeperPid(); if (p) await k.until(() => { try { process.kill(p, 0); return k.done(ids); } catch { return true; } }, 20_000); k.kill(); await Bun.sleep(5); if (o.then) { const r = k.start({ DIE: o.then, ...E }); died = await Promise.race([r, k.until(() => k.done(ids)).then(() => "")]); k.kill(); } k.start(E); }
  const ok = await k.until(over); if (ok) await Bun.sleep(60);
  // (a keeper may have died as the last word was said: then that's still being seen to)
  let left = k.wrong(ids); for (let i = 0; left.length && i < 20; i++) { if (k.dead()) k.start(E); await Bun.sleep(100); left = k.wrong(ids); }
  const wrong = [...(ok ? [] : ["it never came to an end"]), ...left], acts = Number(k.read("acts").split("\n").slice(0, -1).at(-1)?.split(" ")[1] ?? 0), log = k.log();
  if (wrong.length) { console.log(`${die || `keeper ${keeperDies}`} ${twice}: ${wrong.join("; ")}\n${k.read("log").split("\n").map((l) => l.slice(0, 150)).join("\n")}\n${k.read("acts").split("\n").slice(-12).join("\n")}`); }
  k.end();
  return { wrong, acts, died, overs: log.filter((e) => e.t === "over").length };
}
const t = Date.now(), clean = await once("");
if (clean.wrong.length) process.exit(1);
const N = clean.acts + 2, hosts = Array.from({ length: N }, (_, i) => [`before:${i + 1}`, `after:${i + 1}`]).flat();
const a = await pool(hosts, AT, (d) => once(d));
const K = 60, b = await pool(Array.from({ length: K }, (_, i) => i + 1), AT, (n) => once("", n));
// both, and the host's side twice: a sample, the same each time
const c = await pool(Array.from({ length: 60 }, (_, i) => i), AT, (i) => once(i % 2 ? `after:${3 + ((i * 7) % (N - 4))}` : `before:${3 + ((i * 11) % (N - 4))}`, i % 3 ? 5 + ((i * 13) % 45) : 0, `after:${1 + ((i * 5) % 14)}`));
// the way back after a dead keeper, the host's side killed before and after each action of it
const d = await pool(Array.from({ length: 36 }, (_, i) => i), AT, (i) => once("", 24, "", { then: `${i % 2 ? "after" : "before"}:${1 + (i >> 1)}` }));
// a ring and files so small that everything goes around and into the next: the keeper killed at each action
const tiny = { OPTS: "--ring=777 --segment=5000" }, e = await pool(Array.from({ length: 40 }, (_, i) => i), AT, (i) => once(i % 4 ? "" : `after:${1 + (i >> 1)}`, i % 4 ? 5 + i * 9 : 0, "", { env: tiny }));
// ended by a floor in the middle of a turn, the host's side killed at each action
const f = await pool(Array.from({ length: 80 }, (_, i) => i), AT, (i) => once(`${i % 2 ? "after" : "before"}:${1 + (i >> 1)}`, 0, "", { now: true }));
const g = await pool(Array.from({ length: 60 }, (_, i) => i), AT, (i) => once(`${i % 2 ? "after" : "before"}:${5 + (i >> 1)}`, 0, "", { asked: true }));
// something at the socket that hangs up at once, for ever: it's tried again, but with a pause
const h = kit(), hd = join(h.dir, "k", "a.1"); mkdirSync(hd, { recursive: true }); writeFileSync(join(hd, "began"), "keeper 1 1 1 -\n"); writeFileSync(join(hd, "about"), JSON.stringify({ keeper: 1, program: "stand-in", version: "1.0", host: "", mark: "", cgroup: null }));
const rude = createServer((c) => c.destroy()).listen(join(hd, "s")); h.start({ ACTS: "1" }); await Bun.sleep(2000); h.kill(); rude.close();
const tries = h.read("acts").split("\n").filter((l) => /^before.*"connect"/.test(l)).length; h.end(); if (tries < 2 || tries > 25) console.log(`a keeper that hangs up was tried ${tries} times in 2 s`);
// two hosts at once (the lock on the host's folder forbids it; if it ever were): the later one stays, the earlier is told
const w = kit(), wd = join(w.dir, "k", "x"); mkdirSync(wd, { recursive: true }); spawn(KEEPER, ["run", wd, w.dir, "--", "cat"], { stdio: "ignore", detached: true, env: { ...process.env, SB_KEEPER: "w".repeat(24) } }).unref();
await w.until(() => existsSync(join(wd, "agent")));
const said = async (...l: string[]) => { const c = connect(join(wd, "s")); let t = ""; c.on("data", (b) => (t += b)); c.on("error", () => {}); for (const x of l) { c.write(x); await Bun.sleep(60); } return { c, t: () => t }; };
const late = await said("hello 5\n", "write 1 4\nabc\n"), early = await said("hello 4\n", "write 2 4\nxyz\n"); late.c.write("write 2 4\ndef\n"); late.c.write("write 1 4\nabc\n"); await Bun.sleep(150);
const got = w.read("k/x/out.000000000000000"); let two = early.t() === "stale 5\n" && got === "abc\ndef\n"; w.end(); if (!two) console.log(`two hosts at once: ${JSON.stringify([early.t(), late.t(), got])}`);
// the keepers' folder may not be written in for some seconds, as the host starts and as a dead keeper is cleaned up: tried again
// with a pause, and all is well once it may
const r = kit(), rk = join(r.dir, "k"); mkdirSync(rk); chmodSync(rk, 0o500); r.say({ id: "m1", lines: 3 }); r.start({ ACTS: "1" }); await Bun.sleep(2500);
const n1 = r.read("acts").split("\n").length; chmodSync(rk, 0o700); let well = await r.until(() => r.done(["m1"])); const rp = r.keeperPid(); chmodSync(rk, 0o500); process.kill(rp, "SIGKILL"); await Bun.sleep(1500); const n2 = r.read("acts").split("\n").length; chmodSync(rk, 0o700);
r.say({ id: "m2", lines: 2 }); well = (await r.until(() => r.done(["m1", "m2"]))) && well; const rw = r.wrong(["m1", "m2"]); r.end();
if (!well || rw.length || n1 > 20 || n2 > 80) { console.log(`a folder without rights: ${well} ${n1} ${n2} ${rw}`); two &&= false; }
const bad = (two ? 0 : 1) + (tries < 2 || tries > 25 ? 1 : 0) + [...a, ...b, ...c, ...d, ...e, ...f, ...g].filter((x) => x.wrong.length).length;
console.log(JSON.stringify({ hangsUp: tries, hostActions: clean.acts, hostKilled: a.filter((x) => x.died === "SIGKILL").length, keeperKilled: b.filter((x) => x.overs).length, sampled: c.length, wayBack: d.filter((x) => x.died === "SIGKILL").length, tiny: e.length, asked: g.filter((x) => x.overs).length, floor: f.filter((x) => x.died === "SIGKILL" && x.overs).length, wrong: bad, seconds: Math.round((Date.now() - t) / 1000) }));
process.exit(bad ? 1 : 0);
