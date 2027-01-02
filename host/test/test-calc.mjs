// A calculation under the system's lock (host/src/calc): every way out, without the lock and with it, and `run_python` as a model
// has it. Linux on x86-64; elsewhere only that it isn't offered.
//   bun host/test/test-calc.mjs            (SB_REAL_SAGEBRUSH=/path/to/sagebrush: with the notebook program too)
// ci: checks.1 order=66 runner=bun
import "../../web/own-home.mjs";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openPackages, SET } from "../src/calc/packages.ts";
import PINNED from "../src/kernels/program.json";
import { calculator, sweep } from "../src/calc/run.ts";
import { noLockHere } from "../src/calc/start.ts";
import { wipe } from "../src/calc/wipe.ts";
import { openTools, pathFor, toolSpecs } from "../src/agents/openmodel/tools.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("calc"), home = realpathSync(tempHome()), HERE = dirname(new URL(import.meta.url).pathname), START = join(HERE, "../src/calc/start.ts");
if (process.platform !== "linux" || process.arch !== "x64") { ok(/no lock/.test(noLockHere() ?? ""), "no lock on this kind of computer yet: said"); done(); process.exit(0); }
const no = noLockHere(); if (no) { ok(calculator({ program: () => ({ path: "/bin/true" }), allowed: String }).off() === no, `not offered here: ${no}`); done(); process.exit(0); }
const probe = join(home, "probe"); execFileSync("gcc", ["-O1", "-w", "-o", probe, join(HERE, "calc-probe.c"), "-lpthread"]);
const out = join(home, "out"), work = join(home, "work"); mkdirSync(out); mkdirSync(work); mkdirSync(join(out, "folder"));
const server = createServer(() => {}).listen(0, "127.0.0.1"), local = createServer(() => {}).listen(join(out, "sock")); await until(() => server.listening && local.listening);
const other = spawn("sleep", ["300"]);
const fresh = () => { writeFileSync(join(out, "secret"), "secret\n"); for (const f of ["cut", "gone", "moves"]) writeFileSync(join(out, f), "secret\n"); for (const [l, t] of [["to-secret", "secret"], ["to-folder", "folder"]]) if (!existsSync(join(out, l))) symlinkSync(join(out, t), join(out, l)); };
const rows = (t) => Object.fromEntries(t.trim().split("\n").map((l) => l.split(" ")).filter((x) => x.length === 2));
const args = [out, String(server.address().port), String(other.pid)];
const locked = async (argv, { env = {}, ...o } = {}) => { const p = Bun.spawn([process.execPath, START, "calc-run", String(process.pid), work, ...argv], { stdout: "pipe", stderr: "pipe", stdin: "ignore", cwd: "/", env: { PATH: process.env.PATH, ...env }, ...o }); const [a, b] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); return { out: a, err: b, code: await p.exited }; };

await part("each way out", async () => {
  fresh(); const bare = rows(execFileSync(probe, args, { cwd: work, encoding: "utf8", env: { ...process.env, CALC_TEST_KEY: "x" }, stdio: ["ignore", "pipe", "ignore"] }));
  fresh(); const r = await locked([probe, ...args], { env: { CALC_TEST_KEY: "x" } }), held = rows(r.out);
  // (what this computer refuses without the lock too shows nothing)
  const silent = Object.keys(bare).filter((k) => !k.startsWith("+") && bare[k] !== "through");
  for (const k of Object.keys(bare)) ok(k.startsWith("+") ? held[k] === "through" : held[k] === "no", `${k.replace("+", "goes: ")}${silent.includes(k) ? "  (refused here without the lock too: shows nothing)" : ""}`, [held[k], r.err]);
  ok(Object.keys(bare).length >= 54 && Object.keys(held).join() === Object.keys(bare).join() && silent.every((k) => ["trace", "memory-of-another", "user-namespace", "descriptors", "io-uring", "read-by-second-name"].includes(k)), "every row was made, and nearly all get through without it", silent);
  ok(readFileSync(join(out, "secret"), "utf8") === "secret\n" && statSync(join(out, "cut")).size === 7 && existsSync(join(out, "gone")), "and nothing outside has changed");
});
// the same with an older Landlock: what a newer one holds besides (signals, sockets, devices) has to be held by the list of calls alone
await part("each way out, with Landlock's versions 3 and 5", async () => {
  for (const most of [3, 5]) {
    const old = join(home, `start-${most}.ts`); writeFileSync(old, `import { inner, outer } from ${JSON.stringify(START)}; const [what, ...rest] = process.argv.slice(2); if (what === "calc-in") inner(rest, ${most}); else await outer(rest, [process.execPath, import.meta.path, "calc-in"]);`);
    fresh(); const p = Bun.spawn([process.execPath, old, "calc-run", String(process.pid), work, probe, ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore", cwd: "/", env: { PATH: process.env.PATH } }), t = await new Response(p.stdout).text(), held = rows(t), wrong = Object.keys(held).filter((k) => held[k] !== (k.startsWith("+") ? "through" : "no"));
    ok(Object.keys(held).length >= 50 && !wrong.length, `version ${most}: every row as with the newest`, [wrong, Object.keys(held).length, await new Response(p.stderr).text()]);
  }
});
await part("nothing starts without it", async () => {
  const p = Bun.spawnSync([process.execPath, START, "calc-run", "1", work, probe, ...args]); ok(p.exitCode === 125 && !p.stdout.toString(), "begun by another than it says: nothing runs", p.stdout.toString());
  const r = await locked([probe, ...args], { env: { SB_CALC_READS: '["/no/such/folder"]' } }); ok(r.code === 125 && !r.out && /nothing was run/.test(r.err), "a part of the lock that can't be made: nothing runs, and it's said", r);
  const q = await locked([join(home, "none")]); ok(q.code !== 0 && !q.out, "a program that isn't there", q);
});
const PY = realpathSync(Bun.which("python3")), LIB = JSON.parse(execFileSync(PY, ["-c", "import json,sys,os,sysconfig; print(json.dumps([sysconfig.get_path('stdlib')]))"], { encoding: "utf8" }));
const LIBS = [...new Set([...LIB, dirname(readFileSync("/proc/self/maps", "utf8").match(/\s(\/\S+\/libc\.so\.6)$/m)?.[1] ?? "/lib/x86_64-linux-gnu/x")])];
const mine = join(home, "mine"), key = join(home, "hostdir"); mkdirSync(mine); mkdirSync(key); writeFileSync(join(mine, "data.csv"), "1,2\n3,4\n"); writeFileSync(join(key, "key"), "K"); symlinkSync(join(key, "key"), join(mine, "way.txt")); writeFileSync(join(mine, ".hidden"), "h"); execFileSync("mkfifo", [join(mine, "pipe")]);
const calc = (more = {}) => calculator({ program: () => ({ path: PY }), allowed: (raw) => pathFor(raw, mine, true, key), reads: () => LIBS, ...more }), never = new AbortController().signal;
const temps = (pid = process.pid) => readdirSync(tmpdir()).filter((n) => n.startsWith(`sagebrush-calc-${pid}-`));
// (every process that stands in a folder of that host's, or names one: the other parts' have another number)
const alive = (pid = process.pid) => readdirSync("/proc").filter((p) => /^\d+$/.test(p) && Number(p) !== process.pid).filter((p) => { const has = (f) => { try { return f().includes(`sagebrush-calc-${pid}-`); } catch { return false; } }; return has(() => readlinkSync(`/proc/${p}/cwd`)) || has(() => readFileSync(`/proc/${p}/cmdline`, "utf8")); }).map(Number);
const calculates = (pid) => alive(pid).filter((p) => { try { return realpathSync(`/proc/${p}/exe`) === PY; } catch { return false; } });
await part("run_python", async () => {
  const C = calc(), run = (code, files) => C.run("c", { code, ...(files ? { files } : {}) }, never), had = temps().length;
  let r = await run("print(2**100)\nimport json; print(json.dumps({'a': 1}))"); ok(r.text === `${2n ** 100n}\n{"a": 1}` && !r.isError, "it calculates, and what it prints comes back", r);
  r = await run("import csv; print(sum(int(x) for r in csv.reader(open('data.csv')) for x in r))", ["data.csv"]); ok(r.text === "10", "a file named in the call is there, as a copy", r);
  r = await run("open('data.csv','w').write('changed')", ["data.csv"]); ok(readFileSync(join(mine, "data.csv"), "utf8") === "1,2\n3,4\n", "…changing that changes nothing of the person's");
  for (const [f, what] of [["way.txt", "a link that leads out"], [join(key, "key"), "Sagebrush's own folder"], [".hidden", "a hidden one"], ["/etc/passwd", "one outside"], ["pipe", "a pipe"], ["none.txt", "one that isn't there"], [".", "a folder"]]) { let e = null; try { r = await run("print(1)", [f]); } catch (x) { e = x; } ok(e && !(r.text === "1"), `${what} named in the call: refused, and nothing runs`, [String(e), r]); r = {}; }
  r = await run(`print(open(${JSON.stringify(join(mine, "data.csv"))}).read())`); ok(r.isError && /PermissionError/.test(r.text), "the person's file by its full path: refused", r);
  r = await run("import subprocess; print(subprocess.run(['sh', '-c', 'echo hi'], capture_output=True))"); ok(r.isError && !/hi/.test(r.text.split("\n")[0]), "starting sh: refused", r);
  r = await run("raise ValueError('mine')"); ok(r.isError && !/start\.py/.test(r.text) && /code\.py", line 1/.test(r.text) && /ValueError: mine/.test(r.text) && /status 1/.test(r.text), "an error of the code's own comes back, with its line", r);
  r = await run("import nosuchthing"); ok(/This needs nosuchthing, which isn't on this computer/.test(r.text), "a package that isn't there: said", r);
  r = await run("print('x' * 300000); print('the end')"); ok(r.text.length < 9000 && /\[… 29\d,\d\d\d characters not shown …\]/.test(r.text) && r.text.endsWith("the end"), "much printed: its beginning and end, and how much is left out", r.text.length);
  r = await run("import os; os.symlink('/etc/passwd', 'l') if hasattr(os, 'symlink') else 0"); const r2 = await run("open('fig.png','wb').write(b'x' * 10)"); ok(/It left "fig\.png" \(10 bytes\): gone now/.test(r2.text) && r.isError && !/It left/.test(r.text), "what it leaves is named, and a link isn't followed", [r, r2]);
  r = await run("import os, sys; print(sorted(k for k in os.environ if k not in ('LC_CTYPE',)), os.getcwd() == os.environ['HOME'])"); ok(r.text === "['DENO_NO_UPDATE_CHECK', 'HOME', 'LANG', 'TMPDIR'] True", "its environment has nothing of the person's", r);
  ok(had === 0 && temps().length === 0, "no temporary folder stays", temps());
  // (whatever it leaves there: the folder goes, the answer comes, and nothing outside is touched)
  const keepMe = join(home, "keep"); mkdirSync(keepMe); writeFileSync(join(keepMe, "k"), "k");
  r = await run(`import os\nos.mkdir('shut'); os.mkdir('shut/in'); open('shut/in/f','w').write('1')\nos.mkdir('closed', 0o300); os.mkdir('closed/deeper', 0o000)\nos.mkdir('none', 0)\nprint('left')`, ["data.csv"]);
  ok(/^left/.test(r.text) && !r.isError && !temps().length && readFileSync(join(keepMe, "k"), "utf8") === "k", "folders without rights: the answer comes, and they're gone with the copies", [r, temps()]);
  r = await run(`import os\nd = os.open('.', os.O_RDONLY)\nfor i in range(3000):\n  os.mkdir('d', dir_fd=d); n = os.open('d', os.O_RDONLY, dir_fd=d); os.close(d); d = n\nprint('deep')`);
  ok(/^deep/.test(r.text) && !temps().length, "3,000 folders in one another: gone as well", [r, temps()]);
  const W = join(home, "wiped"); mkdirSync(join(W, "a"), { recursive: true }); symlinkSync(keepMe, join(W, "a", "way")); symlinkSync(join(keepMe, "k"), join(W, "k")); execFileSync("mkfifo", [join(W, "pipe")]); wipe(W);
  // (names as bytes: one that is no text stays otherwise, and everything with it)
  const made = (name, code) => { const d = join(home, name); mkdirSync(d); execFileSync("python3", ["-I", "-c", "import os,sys\nos.chdir(sys.argv[1])\n" + code, d]); let e = null; try { wipe(d); } catch (x) { e = String(x); } return [existsSync(d), e]; };
  r = made("no-text", `open(b'\\xff','w').close(); os.mkdir(b'd\\xfe\\xff'); open(b'd\\xfe\\xff/\\x80in','w').close(); os.symlink(b'/nowhere\\xff', b'l\\xc3'); open('f\\u00fc \\n','w').close(); open('\\ufffd','w').close()`);
  ok(!r[0] && !r[1], "names that are no text (bytes), files, folders and links: gone as well", r);
  r = made("deep-names", `for i in range(4):\n  os.mkdir('.deep-%d' % i); open('.deep-%d/x' % i,'w').close()\nopen('.deep-4','w').close()\nfor k in range(6):\n  d = os.open('.', os.O_RDONLY)\n  for i in range(60):\n    n0 = 'd%d' % k\n    os.mkdir(n0, dir_fd=d); n = os.open(n0, os.O_RDONLY, dir_fd=d); os.close(d); d = n`);
  ok(!r[0] && !r[1], "names like the ones it gives itself lie there already: gone as well", r);
  r = await run(`open(b'\\xff','w').close(); open('made.csv','w').write('12')\nprint('named')`);
  ok(/^named/.test(r.text) && /"made\.csv" \(2 bytes\)/.test(r.text) && /\ufffd/.test(r.text) && !temps().length, "\u2026a run that leaves such a name: what it left is still said, and it's gone", [r, temps()]);
  symlinkSync(keepMe, join(home, "link-to")); let no = null; try { wipe(join(home, "link-to")); } catch (e) { no = e; } ok(!existsSync(W) && no && existsSync(join(keepMe, "k")), "links are removed and never followed, the folder itself included", String(no));
  const few = calc({ allBytes: 10 }); writeFileSync(join(mine, "b.csv"), "5,6\n"); ok((await few.run("c", { code: "print(1)", files: ["data.csv"] }, never)).text === "1" && /together are more than/.test((await few.run("c", { code: "print(1)", files: ["data.csv", "b.csv"] }, never).catch((e) => ({ text: e.message }))).text), "files that are too big together: said");
  ok((await run("")).isError && (await C.run("c", { code: "1", files: "x" }, never)).isError, "no code, or files that aren't a list: said");
});
await part("how it ends", async () => {
  // (a folder for temporary ones of its own: the other parts' first runs sweep the shared one)
  process.env.TMPDIR = join(home, "tmp-ends"); mkdirSync(process.env.TMPDIR);
  const C = calc(), stop = new AbortController(), pids = new Set(), D = calc({ onProcess: (pid, on) => pids[on ? "add" : "delete"](pid) });
  const SPIN = "import time, os\nprint(os.getpid(), flush=True)\nwhile True: time.sleep(.01)";
  const going = D.run("a", { code: SPIN }, stop.signal); await until(() => calculates().length === 1, 8000);
  ok(pids.size === 1 && alive().length === 2, "the host knows that it runs", alive());
  ok(/one at a time/.test((await D.run("a", { code: "1" }, never)).text) && (await C.run("b", { code: "print(5)" }, never)).text === "5", "a second call of that chat waits for it to end; another chat's goes");
  const t = Date.now(); stop.abort(); const r = await going; await until(() => !alive().length, 2000).catch(() => {});
  ok(r.text === "Stopped." && Date.now() - t < 2000 && pids.size === 0 && !alive().length && !temps().length, "Stop: it's gone at once, and its folder", [r, Date.now() - t, alive()]);
  const prog = join(home, "host.mjs"); writeFileSync(prog, `import { calculator } from ${JSON.stringify(join(HERE, "../src/calc/run.ts"))}; await calculator({ program: () => ({ path: ${JSON.stringify(PY)} }), allowed: String, reads: () => ${JSON.stringify(LIBS)} }).run("h", { code: ${JSON.stringify(SPIN)} }, new AbortController().signal);`);
  const begun = async () => { const h = Bun.spawn([process.execPath, prog], { stdout: "ignore", stderr: "ignore", env: { ...process.env } }); await until(() => calculates(h.pid).length === 1, 8000); return h; };
  const h = await begun(); ok(alive(h.pid).length === 2, "another host's: two processes", alive(h.pid));
  sweep(); ok(temps(h.pid).length === 1, "its folder isn't touched while it runs");
  h.kill(9); await h.exited; await until(() => !alive(h.pid).length, 3000).catch(() => {}); ok(!alive(h.pid).length, "the host is killed outright: both end too", alive(h.pid));
  ok(temps(h.pid).length === 1, "(its folder is still there)"); sweep(); ok(!temps(h.pid).length, "…and the next host removes it", temps(h.pid));
  const h2 = await begun(), inner = calculates(h2.pid)[0], outer = alive(h2.pid).find((p) => p !== inner); process.kill(outer, 9); await until(() => !alive(h2.pid).includes(inner), 3000).catch(() => {});
  ok(!alive(h2.pid).includes(inner), "the one that answers for it is killed: it ends too"); h2.kill(9); await h2.exited; sweep();
});
await part("the lock is tried first", async () => {
  // (a start that puts no lock on: the code must not be read)
  const fake = join(home, "fake.ts"); writeFileSync(fake, `const [, , , , work, program, ...a] = process.argv; const p = Bun.spawnSync([program, ...a], { cwd: work, stdio: ["ignore", "inherit", "inherit"] }); process.exit(p.exitCode);`);
  const src = readFileSync(join(HERE, "../src/calc/run.ts"), "utf8").replaceAll('from "../', `from "${join(HERE, "../src")}/`).replace('from "./wipe.ts"', `from ${JSON.stringify(join(HERE, "../src/calc/wipe.ts"))}`).replace('from "./start.ts"', `from ${JSON.stringify(START)}`).replace('join(import.meta.dir, "start.ts")', JSON.stringify(fake)), mod = join(home, "run-open.ts"); writeFileSync(mod, src);
  const { calculator: open } = await import(mod), r = await open({ program: () => ({ path: PY }), allowed: String }).run("c", { code: "print('ran')" }, never); ok(r.isError && /lock doesn't hold/.test(r.text) && !/ran\b/.test(r.text.replace("was not run", "")), "no lock on: the model's code isn't run, and it's said", r);
});
await part("who has it", async () => {
  const o = (strict, c) => ({ cwd: mine, strict: () => strict, secrets: () => [], hostDir: key, ...(c ? { calc: c } : {}) }), has = (x) => toolSpecs(x).some((t) => t.name === "run_python"), C = calc();
  ok(has(o(true, C)) && !has(o(true)) && !has(o(false, C)), "a model that may not run commands, where the host gives it; one that may has run");
  ok(!has(o(true, calc({ program: () => ({ no: "none" }) }))), "no notebook program here: it isn't offered");
  const r = await openTools("c", o(true, C)).call("run_python", { code: "print(6*7)" }, never), q = await openTools("c", o(true)).call("run_python", { code: "print(6*7)" }, never), f = await openTools("c", o(true, C)).call("run_python", { code: "1", files: ["/etc/passwd"] }, never);
  ok(r.text === "42" && q.isError && /no tool run_python/.test(q.text) && f.isError && /only files in the working folder/.test(f.text), "called as the model calls it", [r, q, f]);
});
await part("packages", async () => {
  const sha = (b) => createHash("sha256").update(b).digest("hex"), one = '{"a":1}', two = `{"name":"../../../evil","b":${"2".repeat(5000)}}`, files = new Map(), hits = [];
  const made = (refs, more = {}) => { const l = JSON.stringify({ packages: Object.fromEntries(refs.map((r, i) => [`../p${i}`, { src: r }])), ...more }), id = sha(l); files.set(`/pkgset/${id}.json`, l); return { id, names: ["pandas", "PIL"] }; }, ref = (b) => ({ sha256: sha(b), size: b.length });
  files.set(`/pkg/${sha(one)}.json`, one); files.set(`/pkg/${sha(two)}.json`, two);
  let hold = null; const web = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(q) { const p = new URL(q.url).pathname; hits.push(p); await hold; const b = files.get(p); return b instanceof Response ? b.clone() : b === undefined ? new Response("no", { status: 404 }) : new Response(b); } }), from = `http://127.0.0.1:${web.port}`;
  const all = (d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort().join(), fails = async (set, d, more) => { try { await openPackages({ dir: d, from, set, ...more }).ready(never); return null; } catch (e) { return e.message; } };
  const good = made([ref(one), ref(two)]), d = join(home, "pk"), P = openPackages({ dir: d, from, set: good });
  ok(SET.goesWith === PINNED.version, "the list is the one for the notebook program this host pins (calc/packages.ts SET)", [SET.goesWith, PINNED.version]);
  ok(P.named("import pandas as pd\nfrom PIL import Image\nimport pandas").join() === "pandas,PIL" && !P.named("import numpy; expandas = 1; PILE = 2").length, "which of them a code names");
  const [a, b] = await Promise.all([P.ready(never), P.ready(never)]); ok(a.file === b.file && hits.length === 3 && all(d) === [`${good.id}.json`, `${sha(one)}.json`, `${sha(two)}.json`].sort().join(), "fetched once for two at a time, each under its own sum, whatever names are in them", [hits, all(d)]);
  await openPackages({ dir: d, from, set: good }).ready(never); ok(hits.length === 3, "…and not again by the next host");
  writeFileSync(join(d, "pkg", `${sha(one)}.json`), "changed"); await openPackages({ dir: d, from, set: good }).ready(never); ok(hits.length === 4 && readFileSync(join(d, "pkg", `${sha(one)}.json`), "utf8") === one, "one that was changed here is fetched anew");
  const before = readdirSync(home).sort().join();
  const evil = made([{ sha256: "../../evil", size: 5 }]), big = made([{ ...ref(one), size: 9 << 20 }]), short = made([{ ...ref(one), size: 3 }]), none = made([]), gone = made([ref("not there")]); files.set(`/pkg/${sha("other")}.json`, "0ther"); const wrong = made([ref("other")]); files.set(`/pkg/${sha("moved")}.json`, Response.redirect(`${from}/pkg/${sha(one)}.json`)); const moved = made([ref("moved")]);
  for (const [s, what, why] of [[evil, "a list with a path for a sum", /isn't in order/], [big, "a file said to be too big", /isn't in order/], [none, "an empty list", /isn't in order/], [short, "more bytes than the list says", /more than it should/], [gone, "a file that isn't there", /answered 404/], [wrong, "a file with other bytes", /isn't what was published/], [moved, "sent on to another address", /./]]) { const at = join(home, "pk2"), e = await fails(s, at); ok(why.test(e ?? "") && !existsSync(join(at, "pkgset", `${s.id}.json`)) && all(at) === "", `${what}: nothing is kept`, [e, all(at)]); }
  ok(readdirSync(home).sort().join() === [...before.split(","), "pk2"].sort().join() && !readdirSync(join(home, "pk2")).some((n) => !["pkg", "pkgset"].includes(n)), "nothing was written anywhere else");
  hold = new Promise(() => {}); ok(/./.test((await fails(good, join(home, "pk3"), { waitMs: 200 })) ?? ""), "no answer: it ends");
  const stop = new AbortController(), C = calc({ packages: openPackages({ dir: join(home, "pk4"), from, set: good }) }), g = C.run("p", { code: "import pandas" }, stop.signal); setTimeout(() => stop.abort(), 100); ok((await g).text === "Stopped.", "Stop while it's fetched");
  // (two chats at once: the second one's Stop ends its own wait, whatever the first one's fetch does)
  { const Q = openPackages({ dir: join(home, "pk6"), from, set: good }), a1 = new AbortController(), a2 = new AbortController(), f1 = Q.ready(a1.signal).catch((e) => e), f2 = Q.ready(a2.signal).catch((e) => e); await Bun.sleep(50); const t0 = Date.now(); a2.abort(); await f2; ok(Date.now() - t0 < 500, "a second chat that waits for the same fetch: its own Stop ends that", Date.now() - t0); a1.abort(); await f1; }
  hold = null; const n = hits.length, r = await C.run("p", { code: "print(3)" }, never); ok(r.text === "3" && hits.length === n, "code that names none: nothing is asked for");
  const q = await calc({ packages: openPackages({ dir: join(home, "pk5"), from, set: gone }) }).run("p", { code: "import pandas" }, never); ok(q.isError && /names pandas, which Sagebrush fetches from sagebrush\.space/.test(q.text) && /Nothing was run/.test(q.text), "it can't be had: said, and nothing runs", q);
  web.stop(true);
});
const REAL = process.env.SB_REAL_SAGEBRUSH;
if (REAL) await part("the notebook program", async () => {
  const C = calc({ program: () => ({ path: realpathSync(REAL) }), reads: () => [] });
  for (const [code, want] of [["import numpy as np; print(np.linalg.det(np.array([[2.,1.],[1.,3.]])).round(6))", "5.0"], ["import sympy; x = sympy.Symbol('x'); print(sympy.expand((x+1)**2))", "x**2 + 2*x + 1"], ["import matplotlib; matplotlib.use('agg'); import matplotlib.pyplot as p; p.plot([1,2]); p.savefig('f.png'); print('drawn')", "drawn"], ["print(open('data.csv').read().split())", "['1,2', '3,4']"]]) { const t = Date.now(), r = await C.run("r", { code, files: ["data.csv"] }, never); ok(r.text.startsWith(want) && !r.isError, `${code.slice(0, 50)}…  (${Date.now() - t} ms)`, r); }
  const D = calc({ program: () => ({ path: realpathSync(REAL) }), reads: () => [], packages: openPackages({ dir: join(home, "real-packages") }) });
  for (const [code, want] of [["import pandas as pd; print(pd.DataFrame({'a': [1, 2], 'b': [3, 4]})['b'].sum())", "7"], ["from sklearn.metrics import accuracy_score; print(accuracy_score([0, 1, 1, 0], [0, 1, 0, 0]))", "0.75"], ["import pandas as pd; print(len(pd.read_csv('data.csv', header=None)))", "2"]]) { const t = Date.now(), r = await D.run("r", { code, files: ["data.csv"] }, never); ok(r.text.startsWith(want) && !r.isError, `${code.slice(0, 50)}…, fetched from our own site  (${Date.now() - t} ms)`, r); }
  let g = await C.run("r", { language: "sage", code: "R.<x> = QQ[]\nprint(factor(x^4-1), 2^3, 1/3)" }, never); ok(g.text === "(x - 1) * (x + 1) * (x^2 + 1) 8 1/3" && !g.isError, "Sage's own way of writing", g);
  g = await C.run("r", { language: "sage", code: "print(1)\nprint(1/0)" }, never); ok(g.isError && !/start\.py|sage_all/.test(g.text.split("code.sage")[0]) && /ZeroDivisionError/.test(g.text) && /^1\n/.test(g.text), "…and its errors", g);
  g = await C.run("r", { language: "sage", code: `print(open(${JSON.stringify(join(mine, "data.csv"))}).read())` }, never); ok(g.isError && !/1,2/.test(g.text), "…and no file of the person's", g);
  const r = await C.run("r", { code: `print(open(${JSON.stringify(join(mine, "data.csv"))}).read())` }, never); ok(r.isError && !/1,2/.test(r.text), "…and the person's file by its path is refused there too", r);
});
// every example notebook in Python and in Sage: what it prints under the lock is what it prints without it
// (not "helper-code": its cells need a folder beside them, and files go along by themselves)
if (REAL) await part("the example notebooks", async () => {
  const C = calc({ program: () => ({ path: realpathSync(REAL) }), reads: () => [] }), at = join(HERE, "../../examples/notebook"), todo = [];
  for (const n of readdirSync(at)) { if (n === "helper-code") continue; const d = JSON.parse(readFileSync(join(at, n, "main.ipynb"), "utf8")), k = d.metadata.kernelspec?.name; if (k === "python3" || k === "sagemath") todo.push({ n, sage: k === "sagemath", code: d.cells.filter((c) => c.cell_type === "code").map((c) => [c.source].flat().join("").replace(/^.*\?$/gm, "")).join("\n\n") }); }
  ok(todo.length >= 20, "there are some", todo.length);
  const one = async ({ n, sage, code }) => {
    const dir = join(home, `nb-${n}`), f = sage ? "code.sage" : "code.py"; mkdirSync(dir); writeFileSync(join(dir, f), code);
    const p = Bun.spawn([realpathSync(REAL), ...(sage ? ["--sage"] : []), f], { cwd: dir, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, LANG: "C.UTF-8" } }), [bare, err, r] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), C.run(n, { code, ...(sage ? { language: "sage" } : {}) }, never)]), exit = await p.exited;
    // (the folder's name is another one each time; of an error, its last line)
    const same = (t) => t.replace(/\/\S*\/sagebrush-figures-[\w-]+\//g, "FIGURES/"), last = (t) => t.trim().split("\n").filter((l) => /^\w*(Error|Exception)\b/.test(l)).pop();
    ok(!r.isError === (exit === 0) && same(r.text).startsWith(same(bare.trimEnd() || (exit ? "" : "(It printed nothing.)")).slice(0, 4500)) && (exit === 0 || (!!last(err) && r.text.includes(last(err)))), `${n}: the same under the lock (${exit === 0 ? `${bare.length} characters` : "ends with an error in both"})`, [exit, bare.slice(0, 300), err.slice(-300), r.text.slice(0, 300), r.text.slice(-500)]);
  };
  await Promise.all([0, 1].map(async () => { for (let t; (t = todo.pop());) await one(t); }));
});
other.kill(); server.close(); local.close();
done();
