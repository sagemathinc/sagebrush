// The host's copies of its programs' own records, packed once they're quiet (agents/record-pack.ts): the plain one goes only
// after the packed one is on the disk, read back and equal; whatever ends in the middle leaves one of the two whole.
//   bun host/test/test-record-pack.mjs
// ci: checks.1 order=65 runner=bun
import "../../web/own-home.mjs";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { openPacker, packRecord, SMALL } from "../src/agents/record-pack.ts";
import { PIECE, recordCopy, recordText } from "../src/agents/record-packed.ts";
import { exeOf, switchTo } from "../src/release/upgrade.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("record-pack");
const home = tempHome(), HERE = new URL(".", import.meta.url).pathname;
const lines = (from, n) => Buffer.from(Array.from({ length: n }, (_, i) => JSON.stringify({ i: from + i, text: `line ${(from + i) * 7919 % 1000003} é` })).join("\n") + "\n");
const sum = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const at = (d, n = "r.jsonl") => { mkdirSync(join(home, d), { recursive: true }); return join(home, d, n); };
const wrong = async (f) => { try { return [await f(), null]; } catch (e) { return [null, e]; } };

await part("one copy", async () => {
  const f = at("one"), big = Buffer.concat(Array.from({ length: 9 }, (_, i) => lines(i * 100_000, 52_000)));
  writeFileSync(f, big); utimesSync(f, 1_700_000_000, 1_700_000_001.5);
  const r = await packRecord(f);
  ok(big.length > 2 * PIECE && r.was === big.length && r.is === statSync(`${f}.zst`).size && r.is < r.was / 3 && r.kept === 0, "packed, several pieces, and smaller", r);
  ok(!existsSync(f) && readdirSync(dirname(f)).join() === "r.jsonl.zst" && recordText(f) === big.toString(), "the plain one is gone, the packed one holds the very same, and nothing else is there", readdirSync(dirname(f)));
  ok(statSync(`${f}.zst`).mtimeMs === 1_700_000_001_500 && (process.platform === "win32" || (statSync(`${f}.zst`).mode & 0o777) === 0o600), "as old as it is, the host's alone");

  const more = Buffer.concat([big, lines(900_000, 10)]); writeFileSync(f, more);
  const r2 = await packRecord(f);
  ok(r2.kept === Math.floor(big.length / PIECE) && recordText(f) === more.toString() && !existsSync(f), "gone on with: the pieces that are as they were are taken over, and the whole is right", r2);
  const less = Buffer.concat([lines(5, 50_000), more.subarray(PIECE)]); writeFileSync(f, less);
  const r3 = await packRecord(f);
  ok(recordText(f) === less.toString() && !existsSync(f), "rewritten (summed up): what it is now, nothing of before", r3);
  writeFileSync(f, more.subarray(0, PIECE + 1000)); await packRecord(f); ok(recordText(f) === more.subarray(0, PIECE + 1000).toString(), "gone back, shorter: the same");

  // (a packed copy that the disk spoilt, its heads as they were: a piece taken over from it isn't believed)
  const z = readFileSync(`${f}.zst`); z[400] ^= 255; writeFileSync(`${f}.zst`, z); writeFileSync(f, more.subarray(0, PIECE + 1000)); const was = sum(f);
  const [, e] = await wrong(() => packRecord(f)); ok(e && existsSync(f) && sum(f) === was && !existsSync(`${f}.zst.part`), "a piece taken over from a spoilt copy: seen as it's read back, and the plain one stays", String(e));
});

await part("something else meanwhile", async () => {
  const f = at("two"), b = lines(0, 600_000); let n = 0;
  const during = async (k, act) => { writeFileSync(f, b); rmSync(`${f}.zst`, { force: true }); n = 0; return packRecord(f, () => { if (++n === k) act(); return false; }); };
  const calls = async () => { await during(-1, () => {}); return n; };
  const all = await calls(); ok(all >= 4, "a piece at a time, others run in between", all);
  for (let k = 1; k <= all; k++) {
    const r = await during(k, () => appendFileSync(f, "one more\n"));
    ok(r === "changed" && readFileSync(f).length === b.length + 9 && !existsSync(`${f}.zst`) && !existsSync(`${f}.zst.part`), `written to, at step ${k}: the plain one stays, and nothing else is there`, r);
  }
  for (const [what, act] of [["cut short", () => truncateSync(f, 100)], ["another put in its place", () => { rmSync(f); writeFileSync(f, lines(7, 5)); }], ["taken away", () => rmSync(f)]]) {
    const r = await during(all, act), left = existsSync(f) ? readFileSync(f).length : 0;
    ok(r === "changed" && !existsSync(`${f}.zst`) && left === (what === "cut short" ? 100 : what === "taken away" ? 0 : lines(7, 5).length), `${what}: left as it is now`, [r, left]);
  }
  writeFileSync(f, b); rmSync(`${f}.zst`, { force: true }); const r = await packRecord(f, () => true); ok(r === "stopped" && readFileSync(f).equals(b) && readdirSync(dirname(f)).join() === "r.jsonl", "told to stop: as it was", r);
});

await part("ended in the middle", async () => {
  const f = at("three"), b = lines(0, 200_000), prog = join(home, "packs.mjs");
  writeFileSync(prog, `import fs from "node:fs"; import { mock } from "bun:test"; let n = 0; const die = Number(process.argv[3]), real = { ...fs };
    const step = (k) => (...a) => { if (++n === die) process.kill(process.pid, "SIGKILL"); const r = real[k](...a); if (++n === die) process.kill(process.pid, "SIGKILL"); return r; };
    mock.module("node:fs", () => ({ ...real, default: real, writeSync: step("writeSync"), fsyncSync: step("fsyncSync"), renameSync: step("renameSync"), rmSync: step("rmSync") }));
    const { packRecord } = await import(${JSON.stringify(join(HERE, "../src/agents/record-pack.ts"))}); await packRecord(process.argv[2]); console.log("steps", n);`);
  const run = (die) => { const p = Bun.spawnSync([process.execPath, prog, f, String(die)], { stdout: "pipe", stderr: "pipe" }); return { text: p.stdout.toString(), code: p.exitCode, err: p.stderr.toString() }; };
  writeFileSync(f, b); const steps = Number(run(0).text.match(/steps (\d+)/)?.[1]);
  let bad = [], both = 0, packed = 0, killed = 0;
  for (let k = 1; k <= steps; k++) {
    rmSync(`${f}.zst`, { force: true }); rmSync(`${f}.zst.part`, { force: true }); writeFileSync(f, b); utimesSync(f, 1_700_000_000, 1_700_000_001.5);
    const r = run(k); if (r.code !== 0) killed++;
    const one = existsSync(f) && readFileSync(f).equals(b), two = existsSync(`${f}.zst`);
    if (one && two) both++; if (!one && two) packed++;
    if (!(one || two) || recordText(f) !== b.toString()) bad.push([k, one, two]);
    await packRecord(f).catch((e) => { if (existsSync(f)) bad.push([k, String(e)]); });
    if (readdirSync(dirname(f)).join() !== "r.jsonl.zst" || recordText(f) !== b.toString()) bad.push([k, readdirSync(dirname(f))]);
  }
  ok(steps >= 14 && killed === steps && both > 0 && packed > 0 && !bad.length, `killed at each of its ${steps} steps: the whole record is there each time, and the next try ends it`, { steps, killed, both, packed, bad });
});

await part("the disk is full", async () => {
  const f = at("four"), prog = join(home, "full.mjs");
  writeFileSync(f, randomBytes(3 << 20)); const was = sum(f);
  writeFileSync(prog, `import fs from "node:fs"; import { mock } from "bun:test"; let n = 0; const real = { ...fs };
    mock.module("node:fs", () => ({ ...real, default: real, writeSync: (fd, b) => { if (++n > 3) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }); return real.writeSync(fd, b.subarray(0, 1000)); } }));
    const { packRecord } = await import(${JSON.stringify(join(HERE, "../src/agents/record-pack.ts"))}); try { await packRecord(process.argv[2]); } catch (e) { console.log(e.code); }`);
  const p = Bun.spawnSync([process.execPath, prog, f]); ok(p.stdout.toString().trim() === "ENOSPC" && sum(f) === was && readdirSync(dirname(f)).join() === "r.jsonl", "the plain one stays, and what was begun is gone", [p.stdout.toString(), p.stderr.toString()]);
});

await part("round after round", async () => {
  const T = Date.now() + 3_600_000, log = []; let off = false;
  const dirs = ["a", "b", "c", "d", "e"].map((x) => dirname(at(`r/${x}`))), big = lines(0, 4000);
  for (const d of dirs) writeFileSync(join(d, "r.jsonl"), big);
  writeFileSync(join(dirs[1], "r.jsonl"), big.subarray(0, SMALL - 1)); rmSync(join(dirs[2], "r.jsonl")); symlinkSync(join(dirs[0], "r.jsonl"), join(dirs[2], "r.jsonl")); writeFileSync(join(dirs[3], "other.jsonl"), big);
  let clock = Date.now();
  const P = openPacker({ folders: () => dirs, names: ["r.jsonl"], off: () => off, log: (s) => log.push(s), now: () => clock, times: { rest: 1, first: 1e9 } });
  ok((await P.round()).copies === 0 && !existsSync(join(dirs[0], "r.jsonl.zst")), "made a moment ago: none yet");
  clock = T; off = true; ok((await P.round()).copies === 0, "everything is stopped: none"); off = false;
  const r = await P.round(); ok(r.copies === 3 && r.was === 3 * big.length && r.is < r.was / 3, "quiet: each, and how much it was and is", r);
  ok(lstatSync(join(dirs[2], "r.jsonl")).isSymbolicLink() && existsSync(join(dirs[1], "r.jsonl")) && !existsSync(join(dirs[1], "r.jsonl.zst")) && existsSync(join(dirs[3], "other.jsonl")), "a link, a small one and anything of another name stay");
  ok(log.length === 1 && /^\[records\] 3 copies packed: \d+ bytes are \d+ now$/.test(log[0]), "one line in the log, with no name", log);
  ok((await P.round()).copies === 0 && log.length === 1, "again: nothing to do, nothing said");
  await P.stop();
});

const STUBS = join(HERE, "stubs"), CLAUDE = join(home, "claude"), CODEX = join(home, "codex");
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_STRICT_RESUME: "1", CODEX_HOME: CODEX, CLAUDE_CONFIG_DIR: CLAUDE });
const start = (dir, more = {}) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, ...more });
let n = 0;
const log = (H, c) => H.chats.get(c).after(0, 100_000), ends = (H, c) => log(H, c).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event), notices = (H, c) => log(H, c).filter((e) => e.method === "chat.notice").map((e) => e.params.text);
const say = async (H, c, text) => { const k = ends(H, c).length; H.chats.send(c, { id: `p${++n}`, text }); await until(() => ends(H, c).length > k && !H.chats.isRunning(c), 15_000); return ends(H, c).at(-1); };
const files = (d) => (existsSync(d) ? readdirSync(d, { recursive: true }).map(String).filter((f) => f.endsWith(".jsonl")).map((f) => join(d, f)) : []);
await part("a whole host", async () => {
  let H = start("h"); const chats = [];
  for (const [kind, name] of [["claude", "claude-transcript.jsonl"], ["codex", "codex-rollout.jsonl"]]) { const { id } = H.chats.create(kind, "The greenhouse"); await say(H, id, "the tomatoes are in bed four"); chats.push([id, join(home, "h", "chats", id, "agent", name)]); }
  await new Promise((r) => setTimeout(r, 300)); ok(chats.every(([, f]) => existsSync(f) && !existsSync(`${f}.zst`)), "off unless it's said: the copies stay plain"); H.stop();
  const was = chats.map(([, f]) => readFileSync(f, "utf8"));
  H = start("h", { packs: { first: 1, every: 50, quiet: 1, rest: 1, small: 1 } });
  await until(() => chats.every(([, f]) => existsSync(`${f}.zst`) && !existsSync(f)), 10_000).catch(() => {});
  ok(chats.every(([, f], i) => !existsSync(f) && recordText(f) === was[i]), "on: both are packed, and hold the same", chats.map(([, f]) => readdirSync(dirname(f))));
  for (const f of [...files(join(CLAUDE, "projects")), ...files(join(CODEX, "sessions"))]) rmSync(f);
  for (const [i, [c, f]] of chats.entries()) {
    const e = await say(H, c, "still there?"); await until(() => recordCopy(f)?.endsWith(".zst") && !existsSync(f), 10_000).catch(() => {});
    ok(!existsSync(f) && e.outcome === "completed" && !notices(H, c).length && recordText(f).startsWith(was[i]) && recordText(f).length > was[i].length, `${i ? "Codex" : "Claude Code"}: its own record gone, it goes on from the packed one, and the next copy is packed in turn`, [e, notices(H, c)]);
  }
  H.stop();
  // (the restart after an update, or with new options: nothing is packed from then on, as after an ordinary stop)
  const dir = join(home, "h"), v = "0.0.9", codes = []; mkdirSync(dirname(exeOf(dir, v)), { recursive: true }); writeFileSync(exeOf(dir, v), "#!/bin/sh\n"); switchTo(dir, v);
  H = start("h", { packs: { first: 1, every: 50, quiet: 1, rest: 1, small: 1 }, release: { version: v, keys: { active: "", recovery: "" }, channel: "dev", service: true, exit: (c) => codes.push(c) } });
  const f = chats[0][1], plain = () => { rmSync(`${f}.zst`, { force: true }); writeFileSync(f, was[0]); }; plain();
  const before = await until(() => !existsSync(f), 10_000).catch(() => false), asked = H.admin.upgrade({ when: "now", install: v }); await until(() => codes.length, 10_000).catch(() => {});
  plain(); await new Promise((r) => setTimeout(r, 1000)); ok(before && asked.ok && codes.length === 1 && existsSync(f) && !existsSync(`${f}.zst`), "the restart after an update stops it too", [before, asked, codes, readdirSync(dirname(f))]);
  try { H.stop(); } catch {}
});
done();
