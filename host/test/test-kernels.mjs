// Notebooks on the host (host/src/kernels/, host/src/verbs/kernel.ts) on the assembled host over the real transport,
// with a stand-in for the sagebrush program (stubs/sagebrush): a kernel starts in its notebook's folder without the
// host's secrets; messages come numbered to its own page only; a dropped page's device takes it back with what it
// missed; paths, ids, sizes and limits are refused with a reason; it ends, with what it started, on a stop, a lost
// page, its server's end, the host's stop, and at the next start of a host that was killed.
//   bun host/test/test-kernels.mjs            (REAL="bun /path/to/pyjs.cjs": the real program's checks too)
// ci: checks.1 order=88 runner=bun
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import { dirname, join } from "node:path";
import { badOverride, openKernels, sagebrushCommand } from "../src/kernels/kernels.ts";
import { startedAt } from "../src/kernels/started.ts";
import { Place } from "../src/files/place.ts";
import { ERR } from "../src/protocol.ts";
import { startHost } from "../src/main.ts";
import { ownEntries } from "../src/release/own.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("kernels");
const root = tempHome("sbkern-"), home = join(root, "home"), dir = join(home, ".sagebrush-host"), nb = join(home, "work dir", "a.ipynb");
mkdirSync(join(home, "work dir"), { recursive: true });
writeFileSync(join(home, "work dir", "notes.txt"), "x");
const STUBS = new URL("./stubs/", import.meta.url).pathname, stub = [process.execPath, join(STUBS, "sagebrush")];
const alive = (pid) => { try { return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { if (process.platform === "linux") return false; try { process.kill(pid, 0); return true; } catch { return false; } } };
let command = stub;
const lines = [];
// (a proxy that counts what it's sent: a kernel's requests never go to one)
let proxied = 0;
const proxy = http.createServer((q, r) => { proxied++; r.end(); });
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
process.env.HTTP_PROXY = process.env.http_proxy = `http://127.0.0.1:${proxy.address().port}`;
process.env.SB_RELAY_TOKEN = "host-secret"; process.env.KERNEL_TEST = "kept";
// (how long a page may be gone and a start may take pass when the test says so, never by the clock: a slow machine isn't
// a page that didn't come back)
const GONE = 700_001, START = 1_500_001, clocks = new Set(), set = globalThis.setTimeout, clear = globalThis.clearTimeout;
globalThis.setTimeout = Object.assign((f, ms, ...a) => { if (ms !== GONE && ms !== START) return set(f, ms, ...a); const t = { f, ms }; clocks.add(t); return t; }, set);
globalThis.clearTimeout = (t) => { if (!clocks.delete(t)) clear(t); };
const runs = (ms) => [...clocks].filter((t) => t.ms === ms), pass = (ms) => { for (const t of runs(ms)) { clocks.delete(t); t.f(); } };
const H = startHost({ dir, name: "Box", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, kernels: { command: () => command, limits: { detachedMs: GONE, startMs: START, perHost: 6, keepBytes: 5000, sendBytes: 2000, messageBytes: 200_000 } }, log: (s) => lines.push(s) });
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
const page = async (device, kind = "browser", fresh = true) => (await pairedClient({ yes: H, ...at, device }, { kind, ...(fresh ? { code: H.pairingLink().code } : {}) })).client;
const msgs = (c, id) => c.notes.filter((m) => m.method === "kernel.msg" && m.params.id === id).map((m) => m.params);
const exit = (c, id) => c.notes.find((m) => m.method === "kernel.exit" && m.params.id === id)?.params.why;
const text = (c, id, run) => msgs(c, id).filter((x) => x.m?.id === run && x.m.text !== undefined).map((x) => x.m.text).join("");
const over = (c, id, run) => until(() => msgs(c, id).find((x) => x.m?.id === run && x.m.done), 8000);
const run = async (c, id, n, code) => { const r = await c.call("kernel.send", { id, m: { id: n, code } }); return r.error ? r : ((await over(c, id, n)), text(c, id, n)); };
const reason = (r) => r.error?.data?.reason;

const devA = newDevice(), A = await page(devA), B = await page(newDevice());
const s1 = await A.call("kernel.start", { id: "k1", path: nb });
ok(s1.result?.id === "k1" && s1.result.path === nb, "kernel.start: a notebook not written yet, in a folder with a space", s1);
await A.call("kernel.send", { id: "k1", m: { init: {} } });
const w = JSON.parse((await run(A, "k1", 1, "where")) || "{}");
ok(w.cwd === join(home, "work dir") && w.folder === w.cwd && w.what === "notebook" && w.pid !== process.pid, "it runs in the notebook's folder, in a process of its own", w);
ok(w.env?.includes("KERNEL_TEST") && !w.env.includes("SB_RELAY_TOKEN"), "with the host's environment, but not its relay token");
ok(msgs(A, "k1").every((x, i) => x.n === i + 1) && msgs(A, "k1")[0].m.ready === true, "its messages come in order, numbered from 1");
ok(!B.notes.some((m) => m.method.startsWith("kernel.")), "no other page is told anything of it");
ok(proxied === 0, "nothing goes to the proxy HTTP_PROXY names", proxied);
ok(!lines.some((l) => /abab|echo|host-secret/.test(l)) && lines.some((l) => l.includes("kernel k1 starting")), "the log has its start, not its token or code");

// who may
for (const [m, p] of [["kernel.send", { m: { id: 9, code: "echo B" } }], ["kernel.interrupt", { upTo: 9 }], ["kernel.attach", { have: 0 }]]) ok(reason(await B.call(m, { id: "k1", ...p })) === "not_running", `another device's ${m}: as if it weren't running`);
{ // (what Activity shows: every notebook server here, whichever browser started it, and whether it runs a cell)
  const mine = (await A.call("kernel.list", {})).result?.kernels, theirs = (await B.call("kernel.list", {})).result?.kernels, k = mine?.find((x) => x.id === "k1"), o = theirs?.find((x) => x.id === "k1");
  ok(k?.mine === true && k.open === true && k.running === false && typeof k.started === "number" && k.path.endsWith(".ipynb") && o?.mine === false && o.running === false, "kernel.list: each notebook that runs here, whose, and whether a cell runs", [mine, theirs]);
}
ok((await B.call("kernel.stop", { id: "k1" })).result?.stopped === false && (await run(A, "k1", 2, "echo still")) === "still", "another device can't stop it");
ok(reason(await B.call("kernel.start", { id: "k1", path: nb })) === "exists", "nor start one under its id");
const cli = await page(newDevice(), "cli");
ok((await cli.call("kernel.start", { id: "c1", path: nb })).error?.code === ERR.NOT_ALLOWED && H.kernels.count() === 1, "a client that isn't a browser: refused");
// (notebook_check runs a notebook in a program of its own, not in one of these: test-check-tools.mjs)
ok(H.tools.names().length > 5 && H.tools.names().filter((n) => /kernel|notebook/.test(n)).join() === "notebook_check", "agents have no tool for it", H.tools.names());

// what's refused
symlinkSync(dir, join(home, "sneaky"));
for (const [path, why] of [[join(dir, "x.ipynb"), "denied"], [join(home, "sneaky", "x.ipynb"), "denied"], ["a.ipynb", "refused"], [join(home, "a\u0007.ipynb"), "refused"], [join(home, "none", "x.ipynb"), "not_found"], [join(home, "work dir", "notes.txt", "x.ipynb"), "not_a_folder"], [join(home, "work dir", "notes.txt"), "not_a_notebook"], [join(home, ".ipynb"), "not_a_notebook"], [join(home, ".tex"), "not_a_notebook"], [join(home, "work dir", "a.tex.txt"), "not_a_notebook"], [join(dir, "x.tex"), "denied"]]) {
  const r = await A.call("kernel.start", { id: "bad", path });
  ok(reason(r) === why, `a kernel for ${JSON.stringify(path.replace(root, ""))}: ${why}`, r);
}
{ // a LaTeX document's code runs as a notebook's does: in its folder, in a kernel of its own
  const tex = join(home, "work dir", "paper.tex"), r = await A.call("kernel.start", { id: "t1", path: tex }), at = JSON.parse(await run(A, "t1", 1, "where"));
  ok(r.result?.path === tex && at.cwd === join(home, "work dir") && at.pid !== w.pid && (await A.call("kernel.list", {})).result.kernels.some((k) => k.id === "t1" && k.path === tex), "a .tex: its code runs in its folder, apart from the notebooks', and it's listed", [r, at]);
  await A.call("kernel.stop", { id: "t1" });
}
for (const [m, p] of [["kernel.start", { id: "a b", path: nb }], ["kernel.start", { id: "x" }], ["kernel.send", { id: "k1", m: [1] }], ["kernel.interrupt", { id: "k1", upTo: -1 }], ["kernel.attach", { id: "k1" }]]) ok((await A.call(m, p)).error?.code === ERR.BAD_PARAMS, `${m} ${JSON.stringify(p).slice(0, 50)}: BAD_PARAMS`);
ok(reason(await A.call("kernel.send", { id: "k1", m: { id: 3, code: "x".repeat(3000) } })) === "too_large", "a message over the limit: too_large");
H.chats.paused = "the host is restarting";
ok(reason(await A.call("kernel.start", { id: "p", path: nb })) === "restarting", "none starts while the host is about to restart");
H.chats.paused = null;

// Stop, and what an upgrade waits for
await A.call("kernel.send", { id: "k1", m: { id: 4, code: "wait 5000" } });
await until(() => text(A, "k1", 4) === "" && msgs(A, "k1").some((x) => x.m?.id === 4 && x.m.start));
ok(H.kernels.holding() === 1, "a kernel that ran something holds variables: an upgrade when idle waits for it");
await A.call("kernel.interrupt", { id: "k1", upTo: 4 });
ok((await over(A, "k1", 4))?.m.error === true, "kernel.interrupt ends the run");

// a message too large to send: told by its size, and the ones after it still come
await run(A, "k1", 5, "big 600000");
const big = msgs(A, "k1").find((x) => x.dropped);
ok(big?.dropped > 600_000 && big.dropped < 600_100 && big.m === undefined && (await run(A, "k1", 6, "echo after")) === "after", "a message over the limit is said by its size, and the next ones come", big);

// which runs haven't ended: what a page that comes back is told
await A.call("kernel.send", { id: "k1", m: { id: 60, code: "wait 5000" } }); await A.call("kernel.send", { id: "k1", m: { id: 61, code: "echo q" } });
await until(() => msgs(A, "k1").some((x) => x.m?.id === 60 && x.m.start));
const goOn = (await A.call("kernel.attach", { id: "k1", have: 1e9 })).result?.runs;
await A.call("kernel.interrupt", { id: "k1", upTo: 60 }); await over(A, "k1", 61);
const noneOn = (await A.call("kernel.attach", { id: "k1", have: 1e9 })).result?.runs;
ok(goOn?.join() === "60,61" && noneOn?.length === 0, "kernel.attach says which runs haven't ended: one running, one waiting; none once both have", [goOn, noneOn]);
await A.call("kernel.send", { id: "k1", m: { id: 62, code: "skip" } });
await until(() => msgs(A, "k1").some((x) => x.m?.id === 62 && x.m.skipped));
ok((await A.call("kernel.attach", { id: "k1", have: 1e9 })).result?.runs?.length === 0, "…nor one that was interrupted before it began");

// the connection drops: the same device takes it back
const have = msgs(A, "k1").at(-1).n;
await A.call("kernel.send", { id: "k1", m: { id: 7, code: "wait 10" } });
await A.call("kernel.send", { id: "k1", m: { id: 8, code: "echo missed" } });
A.close();
ok(!!(await until(() => runs(GONE).length === 1 && H.kernels.list({ device: "" }).kernels.some((k) => k.id === "k1" && !k.running))), "its page gone: it runs on, and how long it waits is counted");
const A2 = await page(devA, "browser", false);
const back = await A2.call("kernel.attach", { id: "k1", have });
const got = msgs(A2, "k1");
ok(back.result?.n === got.at(-1)?.n && !back.result.lost && got[0]?.n === have + 1 && text(A2, "k1", 8) === "missed", "the same device attaches: what it missed came before the answer, nothing twice", [have, back, got.length]);
const counted = runs(GONE).length;
pass(GONE);
ok(counted === 0 && (await run(A2, "k1", 9, "echo on")) === "on", "and the kernel no longer waits to end", counted);
for (let i = 10; i < 15; i++) await run(A2, "k1", i, "echo " + "y".repeat(1500));
ok((await A2.call("kernel.attach", { id: "k1", have: 1 })).result?.lost === true, "messages no longer kept: it says some were lost");
const again = await page(devA, "browser", false);
await again.call("kernel.attach", { id: "k1", have });
// (what the page before had on its way, come only now: the one that has the kernel has said that it never did)
const late = await A2.call("kernel.send", { id: "k1", seq: 1, m: { id: 40, code: "echo late" } });
ok(reason(late) === "taken" && H.kernels.list({ device: "" }).kernels.find((k) => k.id === "k1").running === false, "a run of the page before that comes after another took the kernel back: refused", late);
// (…and taken back by that one again: it's the one that has it now. Its message is refused only for coming too soon)
await A2.call("kernel.attach", { id: "k1", have: 1e9 });
const last = [await again.call("kernel.send", { id: "k1", seq: 1, m: { id: 41, code: "echo late" } }), await A2.call("kernel.send", { id: "k1", seq: 9, m: { id: 42, code: "echo soon" } })].map(reason);
ok(last.join() === "taken,out_of_order", "a page that takes its kernel back once more has it, and the one in between doesn't", last);
ok([9, 10, 11, 12, 13, 14].every((i) => msgs(again, "k1").some((x) => x.m?.id === i && x.m.done)) && msgs(again, "k1").every((x, i, a) => !i || x.n > a[i - 1].n) && !text(again, "k1", 10), "…only output: where each run ended is kept, in order", msgs(again, "k1").map((x) => x.n));
again.close();

// …also when one run's output alone is more than all that's kept
{
  const from = msgs(A2, "k1").at(-1).n;
  for (const [i, code] of [[90, "echo x"], [91, `big 20000`], [92, "echo z"]]) await run(A2, "k1", i, code);
  const p = await page(devA, "browser", false), r = await p.call("kernel.attach", { id: "k1", have: from });
  ok(r.result?.lost === true && [90, 91, 92].every((i) => msgs(p, "k1").some((x) => x.m?.id === i && x.m.start) && msgs(p, "k1").some((x) => x.m?.id === i && x.m.done)) && !text(p, "k1", 91) && text(p, "k1", 92) === "z", "…even when one run's output alone is more than that", msgs(p, "k1").map((x) => JSON.stringify(x.m ?? x).slice(0, 60)));
  p.close();
}

for (const seq of [1, 2, 2, 1]) await A2.call("kernel.send", { id: "k1", seq, m: { id: 100 + seq, code: `echo s${seq}` } });
await A2.call("kernel.send", { id: "k1", seq: 3, m: { id: 103, code: "echo s3" } });
await over(A2, "k1", 103);
ok(["s1", "s2", "s3"].every((t, i) => text(A2, "k1", 101 + i) === t) && (await A2.call("kernel.attach", { id: "k1", have: 1e9 })).result?.seq === 3, "a numbered message sent again is taken once", [101, 102, 103].map((i) => text(A2, "k1", i)));

ok(reason(await A2.call("kernel.send", { id: "k1", seq: 9, m: { id: 109, code: "echo s9" } })) === "out_of_order", "one whose earlier ones the host never had waits for them");

// ends
const child = Number(await run(A2, "k1", 20, "child"));
ok(alive(w.pid) && alive(child), "(its server and a process it started run)");
ok((await A2.call("kernel.stop", { id: "k1" })).result?.stopped === true && !!(await until(() => !alive(w.pid) && !alive(child), 3000)) && exit(A2, "k1") === "stopped", "kernel.stop ends the server and what it started");
const after = await A2.call("kernel.attach", { id: "k1", have: 0 }), other1 = await B.call("kernel.attach", { id: "k1", have: 0 });
ok(reason(await A2.call("kernel.send", { id: "k1", m: {} })) === "not_running" && /more: stopped$/.test(after.error?.message) && /any more$/.test(other1.error?.message), "one that ended: not_running, and why, to its own device only", [after, other1]);
{ // (stopped from Activity in another of the person's browsers: only when it says so, and the browser that had it is told)
  await A2.call("kernel.start", { id: "far", path: nb });
  await run(A2, "far", 1, "echo hi");
  const r = await cli.call("kernel.list", {}), c = await cli.call("kernel.stop", { id: "far", any: true }), bad = await B.call("kernel.stop", { id: "far", any: 1 });
  ok(r.error?.code === ERR.NOT_ALLOWED && c.error?.code === ERR.NOT_ALLOWED && !!bad.error && H.kernels.list({ device: "" }).kernels.some((k) => k.id === "far"), "a client that isn't a browser neither lists nor stops them", [r, c, bad]);
  ok((await B.call("kernel.stop", { id: "far", any: true })).result?.stopped === true && !!(await until(() => exit(A2, "far"), 3000)) && /another of your browsers/.test(exit(A2, "far")) && !(await B.call("kernel.list", {})).result.kernels.some((k) => k.id === "far"), "kernel.stop any: ended from another browser, and the one that had it is told", exit(A2, "far"));
}
await A2.call("kernel.start", { id: "k2", path: nb });
await A2.call("kernel.send", { id: "k2", m: { id: 1, code: "die" } });
ok(/ended with status 9: Error: out of memory/.test((await until(() => exit(A2, "k2"))) ?? ""), "its server ends: the page is told, with what it said", exit(A2, "k2"));
process.env.STUB_SLOW = "400";
await A2.call("kernel.start", { id: "s1", path: nb });
await A2.call("kernel.send", { id: "s1", m: { id: 1, code: "wait 5000" } }); await A2.call("kernel.interrupt", { id: "s1", upTo: 1 });
ok((await over(A2, "s1", 1))?.m.error === true, "an interrupt before the interpreter is up ends the run it was for");
delete process.env.STUB_SLOW;
await A2.call("kernel.send", { id: "s1", seq: 1, m: { id: 2, code: "refuse" } }); await A2.call("kernel.send", { id: "s1", seq: 2, m: { id: 3, code: "echo late" } });
ok(/refused a message \(500\)/.test((await until(() => exit(A2, "s1"))) ?? "") && !text(A2, "s1", 3), "a message its server refuses: the kernel ends, said so, and nothing after it runs", exit(A2, "s1"));
process.env.STUB_FAIL = "1";
await A2.call("kernel.start", { id: "k3", path: nb });
ok(/^it didn't start: .*status 3: Error: no notebook page here$/.test((await until(() => exit(A2, "k3"))) ?? ""), "a program that fails to start: its own words, no stack", exit(A2, "k3"));
delete process.env.STUB_FAIL; process.env.STUB_SILENT = "1";
await A2.call("kernel.start", { id: "k4", path: nb });
await until(() => runs(START).length === 1);
pass(START);
ok(/in time/.test((await until(() => exit(A2, "k4"))) ?? ""), "one that never listens: ended after the limit", exit(A2, "k4"));
delete process.env.STUB_SILENT;
command = [join(root, "nothing")];
await A2.call("kernel.start", { id: "k5", path: nb });
ok(/couldn't be run \(ENOENT\)/.test((await until(() => exit(A2, "k5"))) ?? ""), "a program that isn't there", exit(A2, "k5"));
command = null;
ok(reason(await A2.call("kernel.start", { id: "k6", path: nb })) === "no_program", "no sagebrush on the host: no_program");
command = stub;

// its notebook renamed, or its folder: the kernel is the file's there, and goes on
{
  const at = (id) => H.kernels.list({ device: "" }).kernels.find((k) => k.id === id)?.path, base = join(dirname(nb), "r");
  mkdirSync(join(base, "one"), { recursive: true });
  for (const n of ["one/a.ipynb", "one-b.ipynb"]) writeFileSync(join(base, n), "{}");
  await A2.call("kernel.start", { id: "r1", path: join(base, "one/a.ipynb") }); await A2.call("kernel.start", { id: "r2", path: join(base, "one-b.ipynb") });
  const pid = JSON.parse(await run(A2, "r1", 1, "where")).pid;
  await B.call("fs.rename", { from: join(base, "one/a.ipynb"), to: join(base, "one/b.ipynb") });
  const first = at("r1"), r = await B.call("fs.rename", { from: join(base, "one"), to: join(base, "two") });
  ok(first === join(base, "one/b.ipynb") && at("r1") === join(base, "two/b.ipynb") && at("r2") === join(base, "one-b.ipynb") && JSON.parse(await run(A2, "r1", 2, "where")).pid === pid, "a notebook renamed, then its folder: listed where it is, its kernel the same; one beside it isn't touched", [first, at("r1"), at("r2"), r]);
  for (const id of ["r1", "r2"]) await A2.call("kernel.stop", { id });
}

// limits; a page that doesn't come back
for (let i = 0; i < 4; i++) await A2.call("kernel.start", { id: `m${i}`, path: nb });
ok(reason(await A2.call("kernel.start", { id: "m4", path: nb })) === "limit", "at most 4 from one page");
const A3 = await page(devA, "browser", false);
await A3.call("kernel.start", { id: "n0", path: nb });
ok(reason(await A2.call("kernel.attach", { id: "n0", have: 0 })) === "limit" && (await A2.call("kernel.attach", { id: "m0", have: 0 })).result?.id === "m0", "…taking one back counts too; one it's with already doesn't");
ok((await A2.call("kernel.stop", { id: "n0" })).result?.stopped === true && H.kernels.count() === 4 && (await until(() => exit(A3, "n0"))) === "stopped", "a kernel is stopped by another connection of its device"); // (told on its own connection: that may come after the answer)
A3.close();
for (let i = 0; i < 2; i++) await B.call("kernel.start", { id: `b${i}`, path: nb });
ok(reason(await B.call("kernel.start", { id: "b2", path: nb })) === "limit" && H.kernels.count() === 6, "and at most 6 on this host");
const mp = JSON.parse(await run(A2, "m0", 1, "where")).pid, m1 = JSON.parse(await run(A2, "m1", 1, "where")).pid;
// (m0, the oldest, runs something as its page goes)
await A2.call("kernel.send", { id: "m0", m: { id: 2, code: "wait 60000" } });
A2.close();
ok(!!(await until(() => runs(GONE).length === 4)), "their page gone, the four wait for it", runs(GONE).length);
const b2 = (await B.call("kernel.start", { id: "b2", path: nb })).result;
ok(b2?.id === "b2" && H.kernels.count() === 6, "at the limit, one no page is with makes room");
ok(alive(mp) && !!(await until(() => !alive(m1))), "…the oldest that runs nothing, not one that runs");
pass(GONE);
ok(!!(await until(() => H.kernels.count() === 3 && !alive(mp))), "the rest end when their page doesn't come back", H.kernels.count());

// the host stops; a host that was killed
const bp = JSON.parse(await run(B, "b0", 1, "where")).pid;
const state = join(dir, "kernels.json");
ok(ownEntries(dir).own.includes(state), "the list of running kernels is one of the host's own files, for uninstall", ownEntries(dir).other);
ok(JSON.parse(readFileSync(state, "utf8")).data.servers.length === 3 && (statSync(state).mode & 0o777) === 0o600, "the servers running are on disk, for this user only");
H.stop();
ok(!!(await until(() => !alive(bp), 3000)) && JSON.parse(readFileSync(state, "utf8")).data.servers.length === 0, "the host stops: its kernels end");
const left = spawn("sleep", ["300"], { detached: true, stdio: "ignore" }), other = spawn("sleep", ["300"], { detached: true, stdio: "ignore" });
writeFileSync(state, JSON.stringify({ v: 1, data: { servers: [{ pid: left.pid, started: startedAt(left.pid) }, { pid: other.pid, started: "another boot 1" }] } }));
const place = new Place({ home, dir });
openKernels({ dir, place, log: () => {} });
ok(!!(await until(() => !alive(left.pid), 3000)) && alive(other.pid), "after a kill, the next start ends the server it left, and never another process with a used id");
other.kill("SIGKILL");
{
  // (two hosts on one folder: this process stands for the other one, and a server is ended only once its host is)
  const one = openKernels({ dir, place, log: () => {}, command: () => stub }), notes = [], p1 = { id: "c1", device: "d", notify: (m, x) => (notes.push([m, x]), true) };
  one.start(p1, "a", nb); await until(() => notes.some(([, x]) => x.m?.ready), 5000);
  const list = () => JSON.parse(readFileSync(state, "utf8")).data.servers, pid = list()[0].pid;
  const two = openKernels({ dir, place, log: () => {}, command: () => stub });
  two.start({ ...p1, id: "c2", notify: () => true }, "b", nb); await until(() => list().length === 2, 3000);
  ok(alive(pid) && list().length === 2 && !notes.some(([m]) => m === "kernel.exit"), "a second host on the folder leaves the first one's kernels, and both are on the list", [list(), notes.at(-1)]);
  two.stopAll();
  ok(alive(pid) && list().length === 1 && list()[0].pid === pid, "…and takes only its own off it", list());
  one.stopAll();
  const lost = spawn("sleep", ["300"], { detached: true, stdio: "ignore" });
  writeFileSync(state, JSON.stringify({ v: 1, data: { servers: [{ pid: lost.pid, started: startedAt(lost.pid), by: { pid: process.pid, started: "another start 1 ab" } }] } }));
  openKernels({ dir, place, log: () => {} });
  ok(!!(await until(() => !alive(lost.pid), 3000)) && list().length === 0, "one whose host is over, its number used again, is ended", list());
}
writeFileSync(state, JSON.stringify({ v: 99, data: {} }));
const K = openKernels({ dir, place, log: () => {}, command: () => stub });
const quiet = { id: "c", device: "d", notify: () => true };
K.start(quiet, "z", nb); K.stopAll();
ok(JSON.parse(readFileSync(state, "utf8")).v === 99, "a newer host's list is left as it is, and kernels still start");

// which program
const none = () => null;
ok(JSON.stringify(sagebrushCommand(dir, { SB_SAGEBRUSH: "bun /x/y.cjs" }, none)) === '["bun","/x/y.cjs"]' && JSON.stringify(sagebrushCommand(dir, { SB_SAGEBRUSH: '["/a b/sage"]' }, none)) === '["/a b/sage"]' && sagebrushCommand(dir, { SB_SAGEBRUSH: "[1]" }, none) === null, "SB_SAGEBRUSH: words, or a JSON list");
{
  const was = process.env.SB_SAGEBRUSH, says = (v) => { process.env.SB_SAGEBRUSH = v; const X = openKernels({ dir, place, log: () => {} }); try { X.start(quiet, "o", nb); return "started"; } catch (e) { return { m: e.message, r: e.reason, d: e.more }; } finally { X.stopAll(); if (was === undefined) delete process.env.SB_SAGEBRUSH; else process.env.SB_SAGEBRUSH = was; } };
  const r = says("[]");
  ok(r.r === "no_program" && /SB_SAGEBRUSH=\[\]/.test(r.m) && !r.d?.offer && badOverride({ SB_SAGEBRUSH: '["x"]' }) === null && badOverride({ SB_SAGEBRUSH: "x y" }) === null && badOverride({}) === null, "one that can't be read: that's said, and no installing offered, which wouldn't help", r);
}
ok(sagebrushCommand(dir, {}, none, root) === null && sagebrushCommand(dir, {}, () => "/usr/bin/sagebrush")?.[0] === "/usr/bin/sagebrush", "else the PATH's, else none");
mkdirSync(join(root, "h2", ".local", "bin"), { recursive: true }); writeFileSync(join(root, "h2", ".local", "bin", "sagebrush"), "");
ok(sagebrushCommand(dir, {}, none, join(root, "h2"))?.[0] === join(root, "h2", ".local", "bin", "sagebrush"), "or where its installer puts it, which a service's PATH may not have");
mkdirSync(join(dir, "bin"), { recursive: true }); writeFileSync(join(dir, "bin", "sagebrush"), "");
ok(sagebrushCommand(dir, {}, () => "/usr/bin/sagebrush")?.[0] === join(dir, "bin", "sagebrush"), "the host's own copy before the PATH's");
{
  // (a command the person set that can't run notebooks: what it is and what to change is said as it ends, and installing
  //  another, which wouldn't be used, is refused before anything is downloaded; one that works: nothing said)
  const was = process.env.SB_SAGEBRUSH, bad = join(root, "obsolete");
  writeFileSync(bad, "#!/bin/sh\necho 'The sagebrush command.' >&2\nexit 2\n", { mode: 0o755 });
  const tries = async (v) => {
    if (v === undefined) delete process.env.SB_SAGEBRUSH; else process.env.SB_SAGEBRUSH = v;
    const X = openKernels({ dir, place, log: () => {} }), notes = [];
    X.start({ id: "s", device: "d", notify: (m, p) => (notes.push([m, p]), true) }, "s", nb);
    const end = await until(() => notes.find(([m, p]) => m === "kernel.exit" || p.m?.ready), 10_000);
    let no = null; try { X.install(true); } catch (e) { no = { m: e.message, r: e.reason }; }
    let gone = null; try { X.attach({ id: "s", device: "d", notify: () => true }, "s", 0); } catch (e) { gone = e.more?.why; }
    X.stopAll(); if (was === undefined) delete process.env.SB_SAGEBRUSH; else process.env.SB_SAGEBRUSH = was;
    return { m: end?.[0], why: end?.[1].why ?? "", no, gone };
  };
  let r = await tries(bad);
  ok(/^it didn't start: .+ ended with status 2: The sagebrush command\. .*SB_SAGEBRUSH=.*restart Sagebrush/.test(r.why) && r.no?.r === "no_program" && /SB_SAGEBRUSH=/.test(r.no.m) && r.gone === r.why, "SB_SAGEBRUSH names an obsolete program: said (also to a page that was away as it ended), and installing is refused", r);
  r = await tries(JSON.stringify([process.execPath, new URL("./stubs/sagebrush", import.meta.url).pathname]));
  ok(r.m === "kernel.msg" && !r.why, "…one that works: nothing said", r);
  writeFileSync(join(dir, "bin", "sagebrush"), readFileSync(bad)); chmodSync(join(dir, "bin", "sagebrush"), 0o755);
  r = await tries(undefined);
  ok(/ended with status 2.*bin\/sagebrush.*move it away/.test(r.why) && /move it away/.test(r.no?.m) && readFileSync(join(dir, "bin", "sagebrush"), "utf8") === readFileSync(bad, "utf8") && !existsSync(join(dir, "agents")), "…and so the host's own bin/sagebrush, which stays as it is", r);
}

if (process.env.REAL) {
  writeFileSync(state, JSON.stringify({ v: 1, data: { servers: [] } }));
  const seen = [], P = { id: "c", device: "d", notify: (m, p) => { seen.push({ m, p }); return true; } };
  const R = openKernels({ dir, place, log: () => {}, command: () => process.env.REAL.split(" ") });
  const out = (id) => seen.filter((x) => x.p.m?.id === id && typeof x.p.m.text === "string").map((x) => x.p.m.text).join("");
  const fin = (id, ms = 40_000) => until(() => seen.find((x) => x.p.m?.id === id && x.p.m.done), ms);
  R.start(P, "r", nb); R.send(P, "r", { init: { limits: null } });
  R.send(P, "r", { id: 1, code: "import os\nx = 7\nprint(os.getcwd(), open('notes.txt').read())" });
  ok(!!(await fin(1)) && out(1).startsWith(join(home, "work dir") + " x"), "REAL: a cell runs in the notebook's folder", [out(1), seen.at(-1)]);
  R.send(P, "r", { id: 2, code: "import time\nfor i in range(200):\n    print('tick', i, flush=True)\n    time.sleep(0.1)" });
  await until(() => /tick 2/.test(out(2)), 15_000);
  R.interrupt(P, "r", 2);
  ok(!!(await fin(2, 8000))?.p.m.error && /KeyboardInterrupt/.test(out(2)), "REAL: interrupted", out(2).slice(-200));
  R.send(P, "r", { id: 3, code: "print(x * 6)" });
  ok(!!(await fin(3, 8000)) && out(3).trim() === "42", "REAL: its variables are kept", out(3));
  // (given and interrupted before the interpreter is up)
  R.start(P, "r2", nb); R.send(P, "r2", { id: 11, code: "import time; time.sleep(1); print(42)" }); R.interrupt(P, "r2", 11);
  const ended = await until(() => seen.find((x) => x.p.id === "r2" && x.p.m?.id === 11 && (x.p.m.done || x.p.m.skipped)), 40_000);
  ok(!!(ended?.p.m.skipped || ended?.p.m.error) && !out(11).includes("42"), "REAL: interrupted before the interpreter was up", ended);
  R.stopAll();
}
proxy.close();
done();
