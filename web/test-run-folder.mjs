// A run's own temporary folder (run-folder.mjs): all that a run makes there lies in it and goes with the run; what a killed run
// left goes with the next one, and nothing else does: not a folder whose process still runs or that a program uses, nor one
// that can't be told for sure.
//   bun web/test-run-folder.mjs
// ci: checks.1 order=58 runner=bun
import { spawn } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ALL = mkdtempSync(join(tmpdir(), "sb-runfolder-")), TMP = new URL("./run-folder.mjs", import.meta.url).pathname, J = JSON.stringify;
const LINUX = process.platform === "linux";
let n = 0, failed = 0, k = 0;
const ok = (c, what, more) => { n++; if (!c) failed++; console.log(c ? `ok   ${what}` : `FAIL ${what}  ${J(more)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f) => { for (const end = Date.now() + 15_000; Date.now() < end; await sleep(20)) { const v = f(); if (v) return v; } return null; };
const base = () => { const d = join(ALL, `b${++k}`); mkdirSync(d); return d; };
const runs = (b) => readdirSync(b).filter((x) => x.startsWith("sb-run-"));
/** A program whose temporary folder is `b`, outside any run */
const start = (b, body, { env = {}, cmd = process.execPath, head = `import { runFolder } from ${J(TMP)}; process.umask(0); const dir = runFolder();` } = {}) => {
  const f = join(ALL, `p${++k}.mjs`); writeFileSync(f, `import fs from "node:fs"; import os from "node:os"; import { spawn, spawnSync } from "node:child_process"; ${head}\n${body}`);
  const e = { ...process.env, TMPDIR: b, ...env }; for (const x of ["SB_TEST_TMP", "KEEP", "SB_TEST_OWN_HOME"]) if (!(x in env)) delete e[x];
  const p = spawn(cmd, [f], { env: e, stdio: ["ignore", "pipe", "inherit"] }); let out = ""; p.stdout.on("data", (d) => { out += d; });
  return { p, out: () => out, over: new Promise((r) => p.on("close", (code) => r({ code, out }))) };
};
const LONG = `setInterval(() => { try { process.kill(${process.pid}, 0); } catch { process.exit(); } }, 200);`, UP = `console.log("up " + dir); ${LONG}`;
const next = async (b, o) => (await start(b, "", o).over).code;
const dead = async (b) => { const r = start(b, UP); await until(() => r.out().includes("up ")); r.p.kill("SIGKILL"); await r.over; return join(b, runs(b).at(-1)); };

// ---- what a run makes lies in its folder, and goes with it
for (const cmd of [process.execPath, "node"]) {
  const b = base(), r = await start(b, `const a = fs.mkdtempSync(os.tmpdir() + "/x-"); console.log(JSON.stringify([dir, a, String(spawnSync("sh", ["-c", "echo $TMPDIR"]).stdout).trim(), fs.statSync(dir).mode & 0o777]));`, { cmd }).over, [dir, a, its, mode] = JSON.parse(r.out);
  ok(new RegExp(`^${b}/sb-run-\\d+-[0-9a-z]{2}$`).test(dir) && a.startsWith(dir + "/x-") && its === dir && mode === 0o700 && readdirSync(b).length === 0, `${cmd === "node" ? "node" : "bun"}: a run's folder holds what it and its programs make, and is gone at its end`, [r, readdirSync(b)]); }
for (const [what, body] of [["ends with an error", "process.exit(3)"], ["throws", "throw new Error('meant: thrown by this test')"]]) { const b = base(), r = await start(b, body + ";", { head: `import { runFolder } from ${J(TMP)}; const dir = runFolder(); fs.writeFileSync(dir + "/x", "x"); console.error = () => {};` }).over; ok(r.code !== 0 && !readdirSync(b).length, `a run that ${what}: gone too`, [r, readdirSync(b)]); }
{ const b = base(), r = await start(b, `const c = spawnSync(process.execPath, ["-e", ${J(`import(${J(TMP)}).then((m) => console.log(m.runFolder(), process.env.TMPDIR))`)}], { env: { ...process.env, TMPDIR: dir + "/own" } }); console.log(String(c.stdout).trim() === "null " + dir + "/own", fs.existsSync(dir));`).over;
  ok(r.out.trim() === "true true", "what a run starts is part of it: no folder of its own, its $TMPDIR as it was given, and the run's stays", r); }
{ const b = base(); await start(b, "", { env: { KEEP: "1" } }).over; const [d] = runs(b); await next(b); ok(d && runs(b).join() === d, "KEEP=1: it stays, after the next run too", runs(b)); }

// ---- a run that was killed: the next one
{ const b = base(), d = await dead(b), out = join(ALL, "outside"); mkdirSync(out); writeFileSync(join(out, "x"), "x"); symlinkSync(out, join(d, "way")); mkdirSync(join(d, "shut/in"), { recursive: true }); chmodSync(join(d, "shut"), 0o500);
  const had = existsSync(d); await next(b); ok(had && !readdirSync(b).length && readFileSync(join(out, "x"), "utf8") === "x", "what a killed run left goes with the next, also what was made read-only, and nothing that a link leads to", readdirSync(b)); }
{ const b = base(), r = start(b, UP); await until(() => r.out().includes("up ")); const [d] = runs(b); await next(b); ok(runs(b).join() === d && existsSync(join(b, d)), "one that still runs keeps its own", runs(b)); r.p.kill("SIGKILL"); await r.over; }
{ // (the run is gone, a program that it started isn't: known by its folder, its words or its environment)
  const b = base(), r = start(b, `const c = spawn(process.execPath, ["-e", ${J(LONG)}], { detached: true, stdio: "ignore", env: { ...process.env } }); console.log("up " + c.pid); ${LONG}`); await until(() => r.out().includes("up ")); const pid = Number(r.out().split(" ")[1]); r.p.kill("SIGKILL"); await r.over;
  await next(b); const stays = runs(b).length; try { process.kill(pid, "SIGKILL"); } catch {} await until(() => { try { process.kill(pid, 0); return LINUX && / Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return true; } });
  await next(b); ok(stays === 1 && !runs(b).length, "a program that a killed run started still uses it: it stays until that has ended", [stays, runs(b)]); }

// ---- any doubt: it stays
{ const note = (d, f) => { const p = join(d, ".sb-run.json"), x = JSON.parse(readFileSync(p, "utf8")); writeFileSync(p, J({ ...x, ...f })); };
  const stays = async (what, f) => { const b = base(), d = await dead(b); f(d, b); const was = readdirSync(b).sort().join(); await next(b); ok(readdirSync(b).sort().join() === was, `it stays: ${what}`, [was, readdirSync(b)]); };
  await Promise.all([stays("no note in it", (d) => rmSync(join(d, ".sb-run.json"))), stays("a note that can't be read", (d) => writeFileSync(join(d, ".sb-run.json"), "{")), stays("another computer's", (d) => note(d, { host: "elsewhere" })),
    stays("another container's", (d) => note(d, { space: "pid:[1]" })), stays("a container isn't known", (d) => note(d, { space: null })), stays("a note of another process, which has ended", (d) => note(d, { pid: 999999999 })), stays("a note of a later kind", (d) => note(d, { v: 2 })),
    stays("a folder with another name", (d, b) => renameSync(d, join(b, "sb-hostpage-Ab12Cd"))), stays("a link with such a name", (d, b) => { renameSync(d, join(b, "real")); symlinkSync(join(b, "real"), d); })]);
  const goes = async (what, f) => { const b = base(), d = await dead(b); f(d, b); await next(b); ok(!readdirSync(b).length, `it goes: ${what}`, readdirSync(b)); };
  await goes("half removed, and that run was killed as well", (d, b) => { rmSync(join(d, ".sb-run.json")); renameSync(d, d.replace("sb-run-", "sb-run-gone-")); });
  if (LINUX) { await goes("the computer was started anew since", (d) => note(d, { boot: "before" }));
    // (as if the number had been given to this process since)
    await goes("its process's number is another's by now", (d, b) => { note(d, { pid: process.pid, start: "1" }); renameSync(d, join(b, `sb-run-${process.pid}-zz`)); }); } }

// ---- the helpers that suites use
for (const [what, file, body] of [["own-home.mjs", "./own-home.mjs", ""], ["the host tests' kit", "../host/test/kit.mjs", ""]]) { const b = base(), at = new URL(file, import.meta.url).pathname, head = `await import(${J(at)}); const dir = process.env.SB_TEST_TMP;`;
  const r = await start(b, `const a = fs.mkdtempSync(os.tmpdir() + "/x-"); console.log(a.startsWith(dir + "/") && dir.startsWith(${J(b + "/sb-run-")})); process.exit(0);`, { head }).over, left = readdirSync(b);
  const c = start(b, UP, { head }); await until(() => c.out().includes("up ")); const was = runs(b).length; c.p.kill("SIGKILL"); await c.over; await until(() => !alive(b)); await next(b);
  ok(r.out.trim() === "true" && !left.length && was === 1 && !runs(b).length, `a suite with ${what} has such a folder; killed, the next run removes it`, [r, left, was, runs(b)]); }
// (/tmp itself, as only there the run's folder has a short path; looked at by its exact name)
if (LINUX) { const at = new URL("./own-home.mjs", import.meta.url).pathname, r = await start("/tmp", `console.log(JSON.stringify([dir, process.env.HOME, fs.existsSync(process.env.HOME)])); process.exit(0);`, { head: `await import(${J(at)}); const dir = process.env.SB_TEST_TMP;` }).over, [dir, home, was] = JSON.parse(r.out);
  ok(was && home.startsWith(dir + "/sb-home-") && !existsSync(dir), "own-home.mjs: the home lies in the run's folder too", r); }
/** Whether any program still has a folder of `b` in its environment (Linux) */
function alive(b) { if (!LINUX) return false; for (const p of readdirSync("/proc")) if (/^\d+$/.test(p) && Number(p) !== process.pid) try { if (readFileSync(`/proc/${p}/environ`, "latin1").includes(`SB_TEST_TMP=${b}/`)) return true; } catch {} return false; }

rmSync(ALL, { recursive: true, force: true });
console.log(failed ? `run-folder: ${failed} of ${n} FAILED` : `run-folder: all ${n} passed`);
process.exit(failed ? 1 : 0);
