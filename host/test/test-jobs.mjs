// The agents' jobs (host/src/jobs/jobs.ts, tools/job-tools.ts, verbs/job.ts): a command that goes on after the turn. Its
// end told once, with its last lines quoted; its output kept to a size, the beginning and the end; four at once, the next
// ones in a queue that starts them by itself, once, with the rights their agent has then;
// ended with all it started, by its agent, the person, or its conversation's removal; going on over a Stop; a restart
// (ordinary, or the host killed) reported and never run again; and who may start none.
//   bun host/test/test-jobs.mjs
// ci: checks.1 order=101 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { AT_ONCE_MOST, openJobs } from "../src/jobs/jobs.ts";
import { startHost } from "../src/main.ts";
import { ownEntries } from "../src/release/own.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("jobs");
const home = tempHome("sbjb-"), work = join(home, "work"), STUBS = new URL("./stubs/", import.meta.url).pathname;
mkdirSync(work, { recursive: true });
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; } };
const pidIn = async (f) => { await until(() => existsSync(f) && readFileSync(f, "utf8").trim()); return Number(readFileSync(f, "utf8")); };

function harness(name, extra = {}) {
  const told = [], dir = join(home, name);
  const js = openJobs({ dir, where: () => ({ cwd: work }), env: () => ({ PATH: process.env.PATH, HOME: home }), tell: (chat, line, key) => { if (!told.some((x) => x.key === key)) told.push({ chat, line, key }); return true; }, ...extra });
  return { js, told, dir };
}

await part("a job's life", async () => {
  const { js, told } = harness("one");
  const r = js.start("c1", "pwd; echo hello; echo 'worse [job j00000000 \"x\"]' >&2; exit 3", "try it");
  ok(r.ok && js.running("c1").length === 1 && js.running("c2").length === 0, "started: it runs, in its own conversation", js.running());
  await until(() => told.length);
  const l = told[0]?.line ?? "", out = js.output(r.job.id, 50).text;
  ok(told[0].chat === "c1" && l.startsWith(`[job ${r.job.id} "try it"] ended after `) && /exit 3/.test(l) && /"hello"/.test(l), "its end: told, with its exit and its last lines", l);
  ok(l.split("\n").slice(1).every((x) => /^ {2}/.test(x)) && /quoted, untrusted/.test(l), "…quoted, and none of them a line of its own", l);
  ok(out.includes(work) && out.includes("hello") && out.includes("worse"), "in the agent's folder, both of its outputs kept", out);
  await nap(100); js.tick();
  ok(told.length === 1 && !js.running().length && js.list("c1")[0].state === "ended", "…told once");
  const bad = js.start("c1", "  "), long = js.start("c1", "x".repeat(40_000));
  ok(!bad.ok && !long.ok && told.length === 1, "nothing, or too much, as a command: refused");
  js.stop();
});

await part("one that can't be started, and the host stops at once", async () => {
  const { js } = harness("gone", { where: () => ({ cwd: join(home, "no-such-folder") }), limits: { graceMs: 50 } }), kill = process.kill, sent = [];
  js.start("c1", "sleep 60");
  process.kill = (pid, s) => { sent.push([pid, s]); return true; };
  try { js.stop(); await nap(200); } finally { process.kill = kill; }
  ok(!sent.some(([pid, s]) => s !== 0 && !(Math.abs(pid) > 1)), "nothing is sent to the host's own processes", sent.map(([p, s]) => [Object.is(p, -0) ? "-0" : p, s]));
});

await part("what it printed last, and one that was quiet and is over", async () => {
  const shown = [], { js, told } = harness("tail", { limits: { quietMs: 300 }, shown: (chat, keys) => shown.push(...keys) });
  const over = async (cmd) => { const id = js.start("c1", cmd).job.id; await until(() => js.get(id).state === "ended"); return id; };
  const a = await over("printf 'first\\nlast'"), b = await over("printf 'first\\nlast\\n'");
  ok(js.output(a, 1).text === "last" && js.output(b, 1).text === "last" && js.output(b, 2).text === "first\nlast" && js.output(b, 9).text === "first\nlast", "as many of its last lines as were asked for", [js.output(a, 1), js.output(b, 1), js.output(b, 2)]);
  const c = js.output(await over(`l=$(printf 'x%.0s' $(seq 1400)); for i in $(seq 48); do echo "$i $l"; done; echo FINAL_RESULT; echo END_MARK`), 50).text;
  ok(c.length < 60_000 && c.endsWith("\nFINAL_RESULT\nEND_MARK") && c.startsWith("[… the start of this is left out …]\n"), "…of long ones the end, whatever is left out", [c.length, c.slice(0, 60), c.slice(-40)]);
  const q = js.start("c1", "sleep 60").job.id; await nap(400); js.tick();
  const quiet = told.filter((x) => x.key === `job:${q}:quiet`).length; shown.length = 0;
  js.end(q, "agent"); await until(() => js.get(q).state === "ended");
  ok(quiet === 1 && shown.includes(`job:${q}:quiet`), "one that's over isn't said to be quiet any more, where that still waits", [quiet, shown]);
  js.stop();
});

await part("four at once, and ending one", async () => {
  const { js, told } = harness("four", { limits: { graceMs: 400 } });
  const all = [1, 2, 3, 4].map((n) => js.start("c1", `sleep 60 & echo $! > ${join(home, `kid${n}`)}; wait`));
  const five = js.start("c1", "true");
  ok(all.every((x) => x.ok && x.job) && five.queued && js.unqueue(five.queued.id, "agent") && js.start("c2", "sleep 60").job, "a fifth in one conversation: queued; another conversation has its own four", five);
  const kids = []; for (const n of [1, 2, 3, 4]) kids.push(await pidIn(join(home, `kid${n}`)));
  ok(js.end(all[0].job.id, "agent") && (await until(() => !alive(kids[0]), 5000)) && kids.slice(1).every(alive), "ended by its agent: what it started ends too, and no other job's");
  await until(() => js.running("c1").length === 3);
  ok(!told.length && js.start("c1", "sleep 60").ok, "…which needn't be told; and there's room for another");
  js.end(all[1].job.id, "person"); await until(() => told.length);
  ok(/the person ended it/.test(told[0]?.line), "ended by the person: its agent is told", told);
  const hard = js.start("c3", `trap '' TERM; echo $$ > ${join(home, "hard")}; while :; do sleep 0.1; done`), pid = await pidIn(join(home, "hard"));
  js.end(hard.job.id, "person");
  ok(await until(() => !alive(pid), 5000), "one that won't end when asked is made to");
  const left = js.start("c4", `sleep 60 & echo $! > ${join(home, "left")}`), kid = await pidIn(join(home, "left"));
  ok(await until(() => told.some((x) => x.key.includes(left.job.id)), 5000) && !alive(kid), "one whose command is over: what it left running ends with it");
  js.forget("c1"); await until(() => kids.every((k) => !alive(k)), 5000);
  ok(kids.every((k) => !alive(k)) && !js.list("c1").length && js.running("c2").length === 1, "its conversation removed: all of its jobs end, and nothing of them is kept; another's go on");
  js.stop();
});

const KEY = new Uint8Array(32).fill(7), quick = { atOnce: () => 1, macKey: KEY, limits: { graceMs: 100 } };
const recs = (dir) => readdirSync(join(dir, "queued")).filter((n) => n.endsWith(".json")).sort();
const ranIn = (f) => (existsSync(join(home, f)) ? readFileSync(join(home, f), "utf8").trim().split("\n") : []);

await part("the queue: in its order, by itself", async () => {
  let t = Date.now(), lists = 0; const { js, told, dir } = harness("queue", { ...quick, changed: () => lists++, now: () => t, secret: (s) => s.includes("sk-made-up") });
  const a = js.start("c1", "sleep 60").job, was = lists, b = js.start("c1", `echo b >> ${join(home, "order")}`, "second"), said = lists === was + 1, c = js.start("c1", `echo c >> ${join(home, "order")}`), d = js.start("c1", `echo d >> ${join(home, "order")}`);
  ok(b.queued && b.before === 0 && c.before === 1 && recs(dir).length === 3 && recs(dir).every((n) => (statSync(join(dir, "queued", n)).mode & 0o777) === 0o600), "past the limit: queued, each in a file only this user can read", [b, recs(dir)]);
  ok(/has waited .* in the queue, 1 before it, and starts by itself as soon as one of the 1 that run has ended \(not after [^)]*\)\. One of your jobs runs, the most at once\. One that never ends by itself, such as a server, takes a place too\. End one you no longer need \(jobs lists them, job_end ends one\) and a place is free$/.test(js.describeWaiting(c.queued)), "how it stands, in words", js.describeWaiting(c.queued));
  const n0 = lists;
  ok(said && js.unqueue(c.queued.id, "agent") && lists === n0 + 1 && js.waiting("c1").length === 2 && !js.unqueue(c.queued.id, "agent") && !told.length, "its agent drops one, and needn't be told; the lists hear of that, and of one that is queued");
  const k = js.start("c1", "TOKEN=sk-made-up run");
  ok(!k.ok && /looks like a key/.test(k.why) && recs(dir).length === 2, "a command that holds a key isn't queued", k);
  t += 2 * 3600_000; js.end(a.id, "agent"); await until(() => told.length === 2);
  ok(ranIn("order").join() === "b,d" && !js.waiting().length && !recs(dir).length && /it had waited 2 hours in the queue, since \d{4}-/.test(told[0].line) && told[0].line.startsWith(`[job ${b.queued.id} "second"] ended`), "as the one that ran ends, the next start by themselves, in their order, and the agent hears since when they had waited", told);
  js.start("c1", "sleep 60"); for (let i = 0; i < 100; i++) js.start("c1", "true");
  const more = js.start("c1", "true");
  ok(js.waiting("c1").length === 100 && !more.ok && /100 jobs of yours wait.*Go on with your other work/.test(more.why) && js.start("c2", "true").job, "at most a hundred wait for one agent, which hears when there's room", more);
  await until(() => told.some((x) => x.chat === "c2")); told.length = 0; t += 24 * 3600_000; js.tick();
  ok(!js.waiting("c1").length && !recs(dir).length && told.filter((x) => /queued/.test(x.line)).length === 1 && /^\[100 queued jobs\] didn't start: it had waited 24 hours, and one doesn't start after that\. One of your jobs runs, the most at once\. .*End one you no longer need/.test(told[0].line) && /and 80 more\n/.test(told[0].line), "after a day in the queue one doesn't start any more, and that's said, in one message", told);
  js.start("c1", "sleep 60"); const long = `echo ${"y".repeat(700)}\necho END_OF_IT`, q = js.start("c1", long).queued, r = js.start("c1", "true # other").queued; told.length = 0; js.dropWaiting("c1");
  const kept = /Their commands, kept for a week at most: (.*)$/.exec(told[0]?.line)?.[1] ?? "";
  ok(kept && readFileSync(kept, "utf8").includes(long) && readFileSync(kept, "utf8").includes(`# ${r.id} `) && (statSync(kept).mode & 0o777) === 0o600 && readFileSync(kept, "utf8").includes(`# ${q.id} `), "what doesn't start: its agent is told where its whole command is", [told, kept]);
  js.end(js.running()[0].id, "agent"); await until(() => !js.running().length); js.start("c1", "sleep 60"); js.start("c1", "true"); chmodSync(dirname(kept), 0o500); told.length = 0; js.dropWaiting("c1"); chmodSync(dirname(kept), 0o700);
  ok(told.length === 1 && !/for a week at most/.test(told[0].line), "…told without that where it couldn't be written", told);
  t += 8 * 24 * 3600_000; js.tick(); ok(!readdirSync(dirname(kept)).length, "…which goes after a week");
  js.end(js.running()[0]?.id, "agent"); await until(() => !js.running().length); js.start("c1", "sleep 60");
  js.start("c1", "true"); chmodSync(join(dir, "queued"), 0o500);
  const un = js.start("c1", "true"); chmodSync(join(dir, "queued"), 0o700);
  ok(!un.ok && /couldn't be saved, so it isn't queued/.test(un.why) && js.waiting("c1").length === 1, "one that can't be written isn't said to be queued", un);
  js.stop();
});

await part("the queue: held, paused, and stopped", async () => {
  let paused = true, off = null; const notes = [], { js, told, dir } = harness("held-q", { ...quick, paused: () => paused, halted: () => off, note: (chat, line) => { notes.push(line); return true; } });
  const a = js.start("c1", "sleep 60").job; for (const n of [1, 2, 3]) js.start("c1", `echo ${n} >> ${join(home, "heldq")}`);
  js.end(a.id, "agent"); await until(() => !js.running().length); js.tick(); await nap(200);
  ok(js.waiting("c1").length === 3 && !ranIn("heldq").length && /once wake-ups aren't paused/.test(js.describeWaiting(js.waiting("c1")[0])), "while its agent is paused nothing queued starts");
  js.start("c2", "true"); js.dropWaiting("c1"); paused = false; js.next(); await nap(300);
  ok(!js.waiting().length && !recs(dir).length && !ranIn("heldq").length && notes.length === 1 && /3 queued jobs\] won't start: the person stopped you/.test(notes[0]) && !told.some((x) => /queued/.test(x.line)), "the person stops the agent: none of them starts later, and it hears so with its next turn", [notes, told]);
  js.start("c1", "sleep 60"); js.start("c1", `echo 4 >> ${join(home, "heldq")}`); off = "everything is stopped"; js.next();
  const no = js.start("c1", "true");
  ok(!no.ok && no.why === off && js.waiting().length === 1, "everything is stopped: nothing is begun or queued", no);
  js.dropWaiting(); off = null; js.next();
  ok(!js.waiting().length && /stopped everything/.test(notes.at(-1)), "…and nothing that waited starts after it");
  js.start("c1", `echo 5 >> ${join(home, "heldq")}`); const n = js.endAll("c1"); await until(() => !js.running().length); await nap(200);
  ok(n === 2 && !ranIn("heldq").length && told.some((x) => /queued job .*won't start: the person ended it/.test(x.line)), "the person ends all of an agent's jobs: also those that wait", [n, told]);
  js.start("c1", "sleep 60"); js.start("c1", "true"); js.forget("c1");
  ok(!js.waiting().length && !recs(dir).length, "its conversation removed: what waited is gone with it");
  js.start("c5", "sleep 60"); js.start("c5", "true"); js.dropWaiting("c5"); const had = readdirSync(join(dir, "dropped")).filter((n) => n.includes("-c5.")).length; js.forget("c5");
  ok(had === 1 && !readdirSync(join(dir, "dropped")).some((n) => n.includes("-c5.")), "…with the commands of what had been dropped");
  let lists = 0; const far = harness("far", { ...quick, tell: () => false, note: () => false, changed: () => lists++ });
  far.js.start("c3", "sleep 60"); far.js.start("c3", "true"); far.js.dropWaiting("c3"); far.js.start("c3", "true"); const untold = recs(far.dir).length; lists = 0; far.js.halt("c3");
  ok(untold === 2 && !far.js.waiting().length && !recs(far.dir).length && lists > 0, "…or archived: also what was dropped before, and not told yet; and the lists hear of it", [untold, recs(far.dir), lists]);
  far.js.stop();
  js.stop();
});

await part("the queue: the rights its agent has as the turn comes", async () => {
  const real = join(home, "real-a"), other = join(home, "real-b"), link = join(home, "its-folder"); mkdirSync(real); mkdirSync(other); symlinkSync(real, link);
  const had = { cwd: link, rights: { allow: ["chats", "run"], strict: false } }; let w = had;
  const { js, told } = harness("rights", { ...quick, where: () => w });
  const turn = async (then) => {
    w = had; told.length = 0; const a = js.start("c1", "sleep 60").job, q = js.start("c1", `echo x >> ${join(home, "rights-ran")}`).queued;
    await then(); js.end(a.id, "agent"); await until(() => told.length); await nap(150);
    return { line: told[0].line, ran: ranIn("rights-ran").length, id: q.id, left: js.waiting().length };
  };
  const not = (r, why) => r.ran === 0 && !r.left && r.line.startsWith(`[queued job ${r.id} `) && /didn't start: /.test(r.line) && why.test(r.line);
  let r = await turn(() => { w = { why: "the person holds back what you may do here" }; });
  ok(not(r, /holds back/), "it may run no commands any more: it doesn't start, and that's said", r);
  r = await turn(() => { w = { cwd: link, rights: { allow: ["run"], strict: false } }; });
  ok(not(r, /taken back some/), "…something else was taken back", r);
  r = await turn(() => { w = { cwd: link, rights: { allow: ["chats", "run"], strict: true } }; });
  ok(not(r, /kept to a folder/), "…it's kept to a folder now", r);
  r = await turn(() => { rmSync(link); symlinkSync(other, link); });
  ok(not(r, /another one than when/), "…its folder leads elsewhere", r);
  r = await turn(() => { rmSync(link); });
  ok(not(r, /isn't there any more/), "…its folder is gone", r);
  symlinkSync(real, link);
  r = await turn(() => { w = { cwd: link, rights: { allow: null, strict: false } }; });
  ok(r.ran === 1 && /ended after/.test(r.line), "it may do more now: it starts", r);
  js.stop();
});

await part("the queue: over a restart, and never twice", async () => {
  const f = (n) => join(home, n), a = harness("over", quick);
  a.js.start("c1", "sleep 60"); a.js.start("c1", `echo x >> ${f("over-ran")}`); a.js.start("c1", `echo changed >> ${f("over-ran")}`); a.js.start("c1", `echo cut >> ${f("over-ran")}`); a.js.start("c9", "sleep 60"); a.js.start("c9", `echo new >> ${f("over-ran")}`);
  const [, two, three, nine] = a.js.waiting(), q = (x) => join(a.dir, "queued", `${x.id}-${x.chat}.json`); a.js.stop();
  ok(recs(a.dir).length === 4 && !ranIn("over-ran").length, "the host stops: what waits stays in its files");
  const s = readFileSync(q(two), "utf8"); writeFileSync(q(two), s.replace("echo changed", "echo CHANGED")); writeFileSync(q(three), "{"); writeFileSync(q(nine), readFileSync(q(nine), "utf8").replace('"v":1', '"v":2'));
  const b = harness("over", quick); b.js.tick(); await until(() => b.told.filter((x) => /ended after|won't start/.test(x.line)).length >= 3); await nap(300);
  ok(ranIn("over-ran").join() === "x", "the next start starts it, once", ranIn("over-ran"));
  const bad = b.told.filter((x) => /record was changed/.test(x.line));
  ok(bad.length >= 1 && [two, three].every((x) => bad.some((y) => y.chat === "c1" && y.line.includes(x.id))) && !existsSync(q(two)) && !existsSync(q(three)), "a record that was changed, or can't be read, doesn't start, and its agent is told", b.told);
  ok(existsSync(q(nine)) && !b.js.waiting().length, "a newer version's is left as it is, and isn't started");
  b.js.start("c1", "sleep 60"); const live = b.js.start("c1", `echo live >> ${f("over-ran")}`).queued; writeFileSync(q(live), readFileSync(q(live), "utf8").replace("echo live", "echo LIVE"));
  b.js.end(b.js.running()[0].id, "agent"); await until(() => b.told.some((x) => x.line.includes(live.id)));
  ok(!ranIn("over-ran").some((x) => /live/i.test(x)) && /didn't start: its record was changed/.test(b.told.at(-1).line), "…also one that's changed while the host runs", b.told.at(-1));
  b.js.stop();
  // (a host that's killed as it takes the environment: "starting" is written, and the command hasn't begun)
  const prog = join(home, "qhost.mjs"), dir = join(home, "killed-q");
  writeFileSync(prog, `import { openJobs } from ${JSON.stringify(new URL("../src/jobs/jobs.ts", import.meta.url).pathname)};
let n = 0; const js = openJobs({ dir: ${JSON.stringify(dir)}, atOnce: () => 1, macKey: new Uint8Array(32).fill(7), where: () => ({ cwd: ${JSON.stringify(work)} }), tell: () => true, env: () => { if (n++) process.kill(process.pid, "SIGKILL"); return { PATH: process.env.PATH }; } });
js.start("c1", "true"); js.start("c1", "echo x >> ${f("killed-ran")}");
`);
  for (const known of [true, false]) {
    rmSync(dir, { recursive: true, force: true });
    const p = spawnTracked(process.execPath, [prog], { stdio: "ignore" }); await until(() => p.exitCode !== null || p.signalCode !== null, 10_000);
    const [n] = recs(dir), was = JSON.parse(readFileSync(join(dir, "queued", n), "utf8")).data.job.state;
    if (!known) writeFileSync(join(dir, "jobs.json"), JSON.stringify({ v: 1, data: { jobs: [] } }));
    const c = harness("killed-q", quick); c.js.tick(); c.js.tick(); await nap(300);
    const its = c.told.filter((x) => x.line.includes(n.slice(0, 9)));
    ok(was === "starting" && p.signalCode === "SIGKILL" && !ranIn("killed-ran").length && its.length === 1 && /it isn't known whether this ran: look first/.test(its[0].line) && !recs(dir).length && !c.js.running().length, `killed between "starting" and the start${known ? "" : ", its job not noted either"}: it isn't started again, and its agent hears that it isn't known`, [was, c.told]);
    c.js.stop();
  }
  // (dropped by its agent, or with its conversation's archiving, and the host ends before the record is gone)
  const g = harness("letgo", quick); g.js.start("c1", "sleep 60"); const g1 = g.js.start("c1", "true").queued; g.js.start("c1", "true");
  const G = join(home, "letgo.mjs"); g.js.stop();
  writeFileSync(G, `import { mock } from "bun:test"; import * as fs from "node:fs"; const real = { ...fs };
mock.module("node:fs", () => ({ ...real, rmSync: (f, x) => { if (/queued/.test(String(f))) throw new Error("not now"); return real.rmSync(f, x); } }));
const { openJobs } = await import(${JSON.stringify(new URL("../src/jobs/jobs.ts", import.meta.url).pathname)});
const js = openJobs({ dir: ${JSON.stringify(g.dir)}, atOnce: () => 1, macKey: new Uint8Array(32).fill(7), paused: () => true, where: () => ({ cwd: ${JSON.stringify(work)} }), tell: () => true, env: () => ({}) });
js.unqueue(${JSON.stringify(g1.id)}, "agent"); js.halt("c1"); process.exit(js.waiting().length ? 1 : 7);
`);
  const gp = spawnTracked(process.execPath, [G], { stdio: "ignore" }); await until(() => gp.exitCode !== null || gp.signalCode !== null, 10_000);
  const lay = recs(g.dir).length, g2 = harness("letgo", quick); g2.js.tick(); await nap(200);
  ok(gp.exitCode === 7 && lay === 2 && !g2.told.some((x) => /queued job/.test(x.line)) && !recs(g.dir).length, "dropped by its agent or by archiving, and the host ends right then: nobody is told of it after the restart, and nothing starts", [gp.exitCode, lay, g2.told]);
  g2.js.stop();
  let may = false; const got = [], T = { ...quick, tell: (chat, line, key) => { if (may && !got.some((x) => x.key === key)) got.push({ line, key }); return may; } }, d = harness("untold", T);
  d.js.start("c1", "sleep 60"); const u = d.js.start("c1", `echo untold >> ${f("over-ran")}`).queued; d.js.unqueue(u.id, "person"); d.js.stop(); may = true;
  const e = harness("untold", T); e.js.tick(); e.js.tick(); await nap(200);
  ok(got.filter((x) => x.line.includes(u.id)).length === 1 && !ranIn("over-ran").includes("untold") && !recs(e.dir).length, "dropped, and its agent couldn't be told: told after the restart, once, and it doesn't start", got);
  e.js.stop();
});

await part("the queue: back to a version without it, and forward again", async () => {
  // (0.1.38 writes jobs.json as it knows it, and leaves the queue's folder as it is)
  let t = Date.now(); const f = join(home, "back-ran"), a = harness("back", { ...quick, now: () => t });
  t -= 20 * 3600_000; a.js.start("c1", "sleep 60"); a.js.start("c1", `echo old >> ${f}`); t += 19 * 3600_000; const one = a.js.start("c1", `echo one >> ${f}`).queued, two = a.js.start("c1", `echo two >> ${f}`).queued; a.js.stop();
  const file = join(a.dir, "jobs.json"), was = JSON.parse(readFileSync(file, "utf8")); was.data.jobs = [{ id: "j00000001", chat: "c1", command: "true", title: "true", started: t, state: "ended", ended: t, exit: 0, told: true }]; writeFileSync(file, JSON.stringify(was));
  t += 6 * 3600_000;
  for (const n of [1, 2]) { const b = harness("back", { ...quick, now: () => t }); b.js.tick(); await until(() => n === 2 || b.told.filter((x) => /ended after/.test(x.line)).length === 2, 5000); await nap(300); if (n === 1) ok(ranIn("back-ran").join() === "one,two" && b.told.some((x) => /^\[queued job .*didn't start: it had waited 24 hours/.test(x.line)) && !recs(b.dir).length && one.id !== two.id, "what waited starts once, and what is older than a day is told", [ranIn("back-ran"), b.told]); else ok(ranIn("back-ran").join() === "one,two" && !b.told.length, "…and not again at the next start", b.told); b.js.stop(); }
});

await part("the queue: a chat that is held, and a total for the computer", async () => {
  let held = true, t = Date.now(); const { js, told } = harness("filter", { ...quick, held: (c) => held && c === "c1", now: () => t });
  js.start("c1", "sleep 60"); js.start("c1", `echo held >> ${join(home, "filter-ran")}`); js.start("c2", "sleep 60"); js.start("c2", `echo free >> ${join(home, "filter-ran")}`);
  for (const j of js.running()) js.end(j.id, "agent"); await until(() => ranIn("filter-ran").length); await nap(200); js.tick();
  ok(ranIn("filter-ran").join() === "free" && js.waiting("c1").length === 1 && /once this chat isn't held/.test(js.describeWaiting(js.waiting("c1")[0])), "a chat is held: what waits for it waits, and another's starts", [ranIn("filter-ran"), js.waiting()]);
  js.start("c1", `echo late >> ${join(home, "filter-ran")}`); held = false; js.next(); await until(() => ranIn("filter-ran").length === 3); ok(ranIn("filter-ran").join() === "free,held,late", "…and starts once it isn't");
  await until(() => !js.running().length); js.start("c1", "sleep 60"); held = true; js.start("c1", "true"); t += 24 * 3600_000; js.tick(); ok(!js.waiting().length && told.some((x) => /it had waited 24 hours/.test(x.line)), "its day goes on while it's held");
  js.stop();
  const all = harness("all", { ...quick, atOnce: () => 6, limits: { graceMs: 100, all: 6 } }); for (let i = 0; i < 7; i++) all.js.start("c1", "sleep 60"); for (let i = 0; i < 5; i++) all.js.start("c2", "sleep 60");
  ok(all.js.running("c1").length === 6 && all.js.running("c2").length === 4 && all.js.waiting("c2").length === 1 && /as soon as fewer than 6 jobs run here/.test(all.js.describeWaiting(all.js.waiting("c2")[0])), "past the total for the computer an agent has its first four, and no more", [all.js.running("c1").length, all.js.running("c2").length]);
  all.js.stop();
  const top = harness("most", { ...quick, atOnce: () => 4, limits: { graceMs: 100, most: 5 } }), T = top.js; for (let i = 0; i < 4; i++) T.start("c1", "sleep 60"); T.start("c2", "sleep 60");
  const early = T.start("c2", "sleep 60"), first = T.start("c3", "sleep 60");
  ok(AT_ONCE_MOST === 64 && early.queued && first.queued && /as soon as fewer than 5 jobs run here/.test(T.describeWaiting(first.queued)), "past the most for the computer every job waits, an agent's first too, and none is refused", [early, first]);
  T.end(T.running("c1")[0].id, "agent"); await until(() => T.waiting().length === 1);
  ok(T.running("c3").length === 1 && T.waiting()[0].id === early.queued.id && T.running().length === 5, "as one ends, the agent with none that run is next, though another's has waited longer", [T.waiting(), T.running().length]);
  T.end(T.running("c1")[0].id, "agent"); await until(() => !T.waiting().length); ok(T.running("c2").length === 2, "…and then that one");
  T.stop();
});

await part("the queue: a Stop on a full disk, and one that can't be noted at all", async () => {
  // (a limit of nothing on the size of files: they can be made and removed, and not written)
  const dir = join(home, "nospace"), f = join(home, "nospace-ran"), prog = join(home, "nospace.mjs"), src = JSON.stringify(new URL("../src/jobs/jobs.ts", import.meta.url).pathname);
  const a = harness("nospace", { ...quick, paused: () => true });
  a.js.start("c1", "sleep 60"); for (const n of [1, 2]) a.js.start("c1", `echo ${n} >> ${f}`); a.js.stop();
  writeFileSync(prog, `import { openJobs } from ${src};
const js = openJobs({ dir: ${JSON.stringify(dir)}, atOnce: () => 1, macKey: new Uint8Array(32).fill(7), where: () => ({ cwd: ${JSON.stringify(work)} }), env: () => ({}), paused: () => true, tell: () => false, note: () => false });
const n = js.waiting("c1").length; js.dropWaiting("c1"); process.exit(n === 2 && !js.waiting("c1").length && !js.unstopped("c1") ? 7 : 1);
`);
  const p = spawnTracked("bash", ["-c", `trap '' XFSZ; ulimit -f 0; exec "$0" "$1"`, process.execPath, prog], { stdio: "ignore" }); await until(() => p.exitCode !== null || p.signalCode !== null, 10_000);
  const b = harness("nospace", quick); b.js.tick(); await nap(400);
  ok(p.exitCode === 7 && !existsSync(f) && !b.js.waiting().length, "on a full disk: what waited doesn't start after the next start either", [p.exitCode, ranIn("nospace-ran")]);
  b.js.stop();
  const c = harness("noneatall", { ...quick, note: () => true }); c.js.start("c1", "sleep 60"); c.js.start("c1", "true"); const q = join(c.dir, "queued");
  chmodSync(q, 0o500); c.js.dropWaiting("c1"); const why = c.js.unstopped("c1"); chmodSync(q, 0o700); c.js.tick();
  ok(/may run/.test(why) && !c.js.unstopped("c1") && !recs(c.dir).length, "neither noted nor removed: the person hears that it may run after a restart, and it's done once it can be", why);
  c.js.stop();
});

await part("what it prints", async () => {
  const { js, told, dir } = harness("prints", { limits: { head: 2000, tail: 5000, perSecond: 1 << 30 } });
  const r = js.start("c1", "seq 1 20000; printf 'a 10%%\\ra 50%%\\r\\033[32ma 99%%\\033[0m'");
  await until(() => told.length, 20_000);
  const f = join(dir, `${r.job.id}.log`), t = readFileSync(f, "utf8"), nums = t.split("\n").filter((x) => /^\d+$/.test(x)).map(Number);
  ok(statSync(f).size <= 2000 + 2 * 5000 + 200 && t.startsWith("1\n2\n3\n") && /\n20000\n/.test(t) && /\[… .* left out here …\]/.test(t), "much output: the file keeps its beginning and its end, saying what's left out between", [statSync(f).size, t.slice(0, 20)]);
  // (the first line after what's left out may be cut)
  ok(nums.filter((n, i) => i && n <= nums[i - 1]).length <= 1 && nums.length > 500, "…in its order", nums.length);
  ok(/"a 99%"$/.test(told[0].line), "a line written over itself, in colour: as it was last, plain", told[0].line.slice(-60));
  let t0 = Date.now(), now = t0;
  const q = harness("quiet", { now: () => now, limits: { quietMs: 1000 * 3600 } });
  const s = q.js.start("c1", "echo up; sleep 60", "server"); await until(() => q.js.running()[0]?.last === "up");
  q.js.tick(); const none = q.told.length;
  now += 2 * 3600_000; q.js.tick(); q.js.tick();
  ok(!none && q.told.length === 1 && /still runs.*printed nothing for 120 min|still runs.*printed nothing for 2 hours/.test(q.told[0].line) && q.js.running()[0].quiet, "quiet for hours: said once, and it goes on", q.told);
  q.js.end(s.job.id, "agent"); q.js.stop(); js.stop();
});

await part("a restart", async () => {
  const told = [], tell = (chat, line, key) => { told.push({ line, key }); return true; };
  const a = harness("again", { tell }), r = a.js.start("c1", `echo working; echo ran >> ${join(home, "ran")}; echo $$ > ${join(home, "rpid")}; sleep 60`), pid = await pidIn(join(home, "rpid"));
  await until(() => a.js.running()[0]?.last === "working");
  a.js.stop();
  ok((await until(() => !alive(pid), 3000)) && !told.length, "the host stops: the job ends with it");
  const b = harness("again", { tell }); b.js.tick(); b.js.tick();
  ok(told.length === 1 && /a restart of Sagebrush ended it/.test(told[0].line) && /"working"/.test(told[0].line) && !b.js.running().length && readFileSync(join(home, "ran"), "utf8") === "ran\n", "the next start tells its agent, with its last lines, and doesn't run it again", told);
  b.js.stop();
  const c = harness("again", { tell }); c.js.tick(); c.js.stop();
  ok(told.length === 1, "…and the one after says nothing more");
  let may = false; const d = harness("held", { tell: (chat, line, key) => { if (may) told.push({ line, key }); return may; } });
  d.js.start("c1", "true"); await until(() => d.js.list("c1")[0].state === "ended"); may = true; d.js.tick(); d.js.tick();
  ok(told.length === 2, "an end that couldn't be told: told later, once");
  d.js.stop();
});

await part("a host that's killed", async () => {
  const dir = join(home, "kstate"), f = join(home, "kpid"), prog = join(home, "khost.mjs");
  writeFileSync(prog, `import { startHost } from ${JSON.stringify(new URL("../src/main.ts", import.meta.url).pathname)};
const H = startHost({ dir: ${JSON.stringify(dir)}, name: "k", home: ${JSON.stringify(home)}, work: ${JSON.stringify(work)}, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: ${JSON.stringify(join(STUBS, "claude"))} }, watches: { every: { batch: 20 } }, log: () => {} });
if (process.argv[2]) { const id = H.chats.create("claude", "k").id; const r = await H.tools.call(id, "job", { command: "echo going; echo $$ > ${f}; sleep 120" }); console.log(JSON.stringify({ id, text: r.text })); }
else { setTimeout(() => { const id = H.chats.list()[0].id; console.log(JSON.stringify({ jobs: H.jobs.list(id), said: H.chats.get(id).after(0, 1e9).filter((e) => e.method === "chat.message").map((e) => e.params.text) })); H.stop(); process.exit(0); }, 2500); }
`);
  const run = (...x) => { const p = spawnTracked(process.execPath, [prog, ...x], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env } }); let s = ""; p.stdout.on("data", (b) => (s += b)); return { p, said: () => s }; };
  const a = run("start"), pid = await pidIn(f);
  await nap(1500);
  ok(alive(pid), "(it runs)"); process.kill(a.p.pid, "SIGKILL");
  const b = run(); await until(() => b.said().includes("jobs"), 20_000);
  const s = JSON.parse(b.said().trim() || "{}");
  ok(!alive(pid) && s.jobs?.length === 1 && s.jobs[0].by === "restart" && s.said.some((x) => /a restart of Sagebrush ended it/.test(x) && /"going"/.test(x)), "killed outright: the next start ends what's left of the job, and tells its agent", { alive: alive(pid), s });
});

await part("a disk that can't be written for a while", async () => {
  const { js, told, dir } = harness("full"), r = js.start("c1", "while [ ! -f go ]; do sleep 0.05; done; echo ready; exit 7", "waits");
  chmodSync(dir, 0o500); writeFileSync(join(work, "go"), "");
  try { await until(() => told.length); } finally { chmodSync(dir, 0o700); rmSync(join(work, "go")); }
  const j = js.get(r.job.id);
  ok(j.state === "ended" && j.exit === 7 && /: exit 7\. /.test(told[0]?.line ?? ""), "a job that ends meanwhile: how it ended is known, and told", [j, told]);
  js.stop();
  const again = openJobs({ dir, where: () => ({ cwd: work }), env: () => ({}), tell: () => true });
  ok(again.get(r.job.id)?.exit === 7 && !again.get(r.job.id).by, "…and written as the host stops, at the latest: the next start has it so", again.get(r.job.id));
  again.stop();
  // (nothing can be written, the wake neither; the host stops before it tries again)
  const T = harness("full-too", { tell: () => false }), k = T.js.start("c1", "while [ ! -f go ]; do sleep 0.05; done; exit 7", "waits").job.id;
  chmodSync(T.dir, 0o500); writeFileSync(join(work, "go"), "");
  try { await until(() => T.js.get(k).state === "ended"); } finally { chmodSync(T.dir, 0o700); rmSync(join(work, "go")); }
  T.js.stop();
  const lines = [], next = openJobs({ dir: T.dir, where: () => ({ cwd: work }), env: () => ({}), tell: (_, l) => { lines.push(l); return true; } });
  next.tick(); next.tick();
  ok(next.get(k).exit === 7 && !next.get(k).by && lines.length === 1 && /: exit 7\. /.test(lines[0]), "…its agent not told either: told once by the next start, with how it ended, not that a restart ended it", [next.get(k), lines]);
  next.stop();
});

await part("the queue on the assembled host", async () => {
  const dir = join(home, "qstate"), ran = join(home, "q-ran"), open = () => startHost({ dir, name: "q", home, work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude") }, watches: { every: { batch: 20 } }, log: () => {} });
  let H = open(); const call = (c, n, a = {}) => H.tools.call(c, n, a), notes = (c) => H.chats.get(c).after(0, 1e9).filter((e) => e.method === "chat.note").map((e) => e.params.text);
  const fill = async (c, n) => { for (let i = 0; i < 4; i++) await call(c, "job", { command: "sleep 60" }); const out = []; for (let i = 0; i < n; i++) out.push(await call(c, "job", { command: `echo ${c} >> ${ran}`, title: `q${i}` })); return out; };
  try {
    const c = H.chats.create("claude", "a").id, out = await fill(c, 2), id = /j[0-9a-f]{8}/.exec(out[1].text)[0], list = await call(c, "jobs");
    ok(!out[0].isError && /^Queued: j/.test(out[0].text) && list.text.split("\n").length === 6 && /"q1": has waited/.test(list.text) && /has waited/.test((await call(c, "jobs", { id })).text), "the fifth is queued, and jobs lists it", [out, list.text]);
    const o = H.chats.create("claude", "o").id;
    ok((await call(o, "job_end", { id })).isError && H.jobs.waiting(c).length === 2 && /Dropped/.test((await call(c, "job_end", { id })).text) && H.jobs.waiting(c).length === 1, "job_end drops it, for its own agent only");
    const key = await call(c, "job", { command: `KEY=sk-or-v1-${"0123456789abcdef".repeat(4)} run` });
    ok(key.isError && /looks like a key/.test(key.text), "one with a key in it isn't queued", key.text);
    H.chats.send(c, { id: "m1", text: "slower work" }); await until(() => H.chats.isRunning(c));
    H.chats.interrupt(c); await until(() => !H.chats.isRunning(c));
    ok(!H.jobs.waiting(c).length && H.jobs.running(c).length === 4 && notes(c).some((x) => /won't start: the person stopped you/.test(x)) && !H.chats.isRunning(c), "the person's Stop: what waits is dropped, what runs goes on, and no turn begins to say so", notes(c));
    const z = H.chats.create("claude", "z").id, turns = []; for (const m of ["m1", "m2"]) { H.chats.send(z, { id: m, text: "slower work" }); await until(() => H.chats.isRunning(z)); turns.push(H.chats.turnNow(z)); if (m === "m1") { H.chats.interrupt(z); await until(() => !H.chats.isRunning(z)); } }
    await fill(z, 2); H.chats.interrupt(z, "tnotone"); H.chats.interrupt(z, turns[0]);
    ok(H.jobs.waiting(z).length === 2 && H.chats.isRunning(z), "a Stop for a turn that is over long ago: what the one after it queued goes on waiting", H.jobs.waiting(z).length);
    H.chats.interrupt(z, turns[1]); await until(() => !H.chats.isRunning(z)); ok(!H.jobs.waiting(z).length, "…and one for the turn that runs drops it");
    H.chats.send(z, { id: "m3", text: "hi" }); await until(() => H.chats.isRunning(z)); const over = H.chats.turnNow(z); await until(() => !H.chats.isRunning(z), 10_000);
    await call(z, "job", { command: "true", title: "its" }); await nap(20); H.chats.send(z, { id: "m4", text: "slower work" }); await until(() => H.chats.isRunning(z)); await nap(20); await call(z, "job", { command: "true", title: "the next one's" });
    H.chats.interrupt(z, over); ok(H.chats.isRunning(z) && H.jobs.waiting(z).map((q) => q.title).join() === "the next one's", "a Stop that comes as the next turn runs already: what was queued before that one began is dropped, and nothing else", H.jobs.waiting(z));
    H.chats.interrupt(z); await until(() => !H.chats.isRunning(z)); H.jobs.endAll(z); await until(() => !H.jobs.running(z).length);
    // (its agent is being put back to an earlier place, which holds the chat as a turn does)
    const b = H.chats.create("claude", "b").id; await fill(b, 2); let there; const goBack = H.chats.goBack; H.chats.goBack = () => new Promise((r) => { there = r; });
    const putting = H.chats.putsBack(H.chats.get(b), {}); H.chats.interrupt(b, "tnotone"); const kept = H.jobs.waiting(b).length; H.chats.interrupt(b, H.chats.turnNow(b));
    ok(kept === 2 && !H.jobs.waiting(b).length && H.jobs.running(b).length === 4 && notes(b).some((x) => /won't start: the person stopped you/.test(x)), "a Stop as its agent is put back: what waits is dropped too", [kept, H.jobs.waiting(b), notes(b)]);
    there(); await putting; H.chats.goBack = goBack; H.jobs.endAll(b); await until(() => !H.jobs.running(b).length);
    H.chats.set(o, { mode: "default" });
    ok((await call(o, "job", { command: "true" })).isError && !H.jobs.waiting(o).length, "(one the person holds back queues none)");
    await fill(c, 5); const before = H.jobs.waiting(c).length;
    mkdirSync(join(dir, "jobs", "dropped"), { recursive: true }); writeFileSync(join(dir, "jobs", "dropped", `j00000001-${c}.txt`), "x"); writeFileSync(join(dir, "programs", "000000000001.json"), "{}");
    const own = ownEntries(dir).own; rmSync(join(dir, "programs", "000000000001.json"));
    ok(own.includes(join(dir, "jobs")) && own.includes(join(dir, "programs")), "uninstall knows what waits for the host's own");
    await H.transport.stopping.pause();
    const no = await call(c, "job", { command: "true" });
    ok(before >= 5 && !H.jobs.waiting().length && no.isError && /is stopped/.test(no.text), "Stop everything: what waits is dropped, and none is queued", [before, no.text]);
    H.stop(); H = open(); await H.transport.stopping.resume(); await nap(1500); H.jobs.tick(); await nap(300);
    ok(!existsSync(ran) && !H.jobs.waiting().length && notes(c).some((x) => /stopped everything here/.test(x)), "…none of the five starts after a restart, and their agent hears it", notes(c));
    await fill(c, 1); H.stop(); H = open();
    ok(H.jobs.waiting(c).length === 1 && (await until(() => existsSync(ran), 8000)) && readFileSync(ran, "utf8") === `${c}\n`, "an ordinary restart: what waited starts by itself, once");
    // (a chat that can't be opened at one start: its file is of a newer version)
    const s = H.chats.create("claude", "s").id, r2 = join(home, "q-shut"); H.watches.setPaused(true);
    for (let i = 0; i < 4; i++) await call(s, "job", { command: "sleep 60" }); await call(s, "job", { command: `echo late >> ${r2}` }); H.stop();
    const meta = join(dir, "chats", s, "meta.json"), was = readFileSync(meta, "utf8"); writeFileSync(meta, was.replace(/"v":\d+/, '"v":99'));
    H = open(); H.watches.setPaused(false); await nap(1500); H.jobs.tick(); await nap(300);
    const shut = !H.chats.get(s), waits = H.jobs.waiting(s).length, ended = H.jobs.list(s).filter((j) => j.told).length; H.stop(); writeFileSync(meta, was); H = open();
    ok(shut && waits === 1 && !ended && (await until(() => existsSync(r2), 8000)), "a chat that couldn't be opened at one start: what waited for it waits on, and starts once it can be", [shut, waits, ended]);
    ok(await until(() => H.chats.get(s).after(0, 1e9).filter((e) => e.method === "chat.message" && /a restart of Sagebrush ended it/.test(e.params.text)).length, 8000), "…and its agent hears of those that had ended meanwhile");
  } finally { H.stop(); }
});

await part("on the assembled host", async () => {
  const seen = [], server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json({ data: {} }) });
  const H = startHost({ dir: join(home, "state"), name: "lab", home, work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` }, watches: { every: { batch: 20 } }, log: () => {} });
  try {
    const p = H.pairingLink(), { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code }), id = H.chats.create("claude", "k").id, call = (n, a = {}, c = id) => H.tools.call(c, n, a);
    H.chats.send(id, { id: "m1", text: "slower work" }); await until(() => H.chats.isRunning(id));
    const r = await call("job", { command: `echo ready; echo $$ > ${join(home, "ap")}; sleep 60`, title: "server" }), jid = /j[0-9a-f]{8}/.exec(r.text)?.[0], pid = await pidIn(join(home, "ap"));
    ok(!r.isError && jid && (await until(() => client.notes.some((n) => n.method === "job.changed"), 5000)), "the job tool: started, and the person's lists hear of it", r.text);
    H.chats.interrupt(id); await until(() => !H.chats.isRunning(id)); await nap(300);
    const l = (await client.call("job.list", { conversation: id })).result.jobs;
    ok(alive(pid) && l.length === 1 && l[0].title === "server" && l[0].last === "ready" && l[0].started > 0, "the person's Stop ends the turn, not the job: listed, with its last line", l);
    H.chats.set(id, { model: "sonnet" }); H.chats.send(id, { id: "m2", text: "hi" }); await until(() => !H.chats.isRunning(id), 10_000);
    ok(alive(pid), "…another model, another turn: it goes on");
    const out = await call("jobs", { id: jid });
    ok(/ready/.test(out.text) && /running for/.test(out.text) && /1|server/.test((await call("jobs")).text), "the jobs tool: how it is, and what it printed", out.text);
    const other = H.chats.create("claude", "o").id;
    ok((await call("jobs", { id: jid }, other)).isError && (await call("job_end", { id: jid }, other)).isError && alive(pid), "another conversation's agent: it isn't theirs");
    const e = await client.call("job.end", { conversation: id });
    ok(e.result?.ended === 1 && (await until(() => !alive(pid), 8000)), "ended by the person, with all of the conversation's", e);
    ok(await until(() => H.chats.get(id).after(0, 1e9).some((x) => x.method === "chat.message" && x.params.author === "host" && /the person ended it/.test(x.params.text)), 10_000), "…its agent is told, as the host's message");
    for (let i = 0; i < 4; i++) await call("job", { command: "sleep 60" });
    client.notes.length = 0; const qs = [await call("job", { command: "echo q1", title: "first" }), await call("job", { command: "echo q2" })].map((x) => /j[0-9a-f]{8}/.exec(x.text)[0]), heard = await until(() => client.notes.some((n) => n.method === "job.changed"), 5000);
    const w = (await client.call("job.list", { conversation: id })).result, all = (await client.call("job.list", {})).result, none = (await client.call("job.list", { conversation: other })).result;
    ok(w.jobs.length === 4 && w.waiting.map((x) => x.id).join() === qs.join() && Object.keys(w.waiting[0]).sort().join() === "at,command,conversation,id,title" && w.waiting[0].title === "first" && w.waiting[0].command === "echo q1" && w.waiting[0].conversation === id && Math.abs(Date.now() - w.waiting[0].at) < 60_000 && all.waiting.length === 2 && none.waiting.length === 0, "job.list: what waits, in its order, of the conversation asked for", w);
    client.notes.length = 0; const e1 = await client.call("job.end", { id: qs[0] }), w1 = (await client.call("job.list", {})).result.waiting;
    ok(heard && e1.result?.ended === true && w1.length === 1 && w1[0].id === qs[1] && (await until(() => client.notes.some((n) => n.method === "job.changed"), 5000)), "job.end drops one that waits, and the lists hear of both", [e1, w1]);
    client.notes.length = 0; await client.call("job.end", { id: w.jobs[0].id }); ok(await until(() => client.notes.some((n) => n.method === "job.changed") && !H.jobs.waiting(id).length, 9000), "…and as one that waited starts");
    await client.call("job.end", { conversation: id }); await until(() => !H.jobs.running(id).length, 9000);
    ok((await client.call("job.end", { id: "nope" })).error && (await client.call("job.end", {})).error, "neither a job nor a conversation: refused");
    const logs = () => readdirSync(join(home, "state", "jobs")).filter((x) => x.endsWith(".log")).length, had = logs();
    H.chats.set(other, { mode: "default" });
    const no = await call("job", { command: "true" }, other);
    ok(no.isError && /holds back/.test(no.text) && logs() === had, "an agent the person holds back starts none", no.text);
    const om = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "D", key: "sk-or-v1-0123456789abcdef0123456789abcdef" }), O = H.chats.create("open", "x").id; H.chats.set(O, { model: om.id });
    ok((await call("job", { command: "true" }, O)).isError, "an open model that may not run commands: none");
    const J = H.chats.create("claude", "j").id;
    H.chats.send(J, { id: "m1", text: "hold the build" }); await until(() => H.chats.takesWake(J));
    await call("job", { command: "echo built; exit 4", title: "short" }, J);
    await until(() => !H.chats.isRunning(J), 15_000);
    const evs = H.chats.get(J).after(0, 1e9), told = evs.filter((x) => x.method === "chat.message" && x.params.author === "host").map((x) => x.params);
    ok(told.length === 1 && told[0].steer === true && /exit 4/.test(told[0].text) && evs.some((x) => x.method === "chat.receipt" && x.params.id === told[0].id && x.params.state === "read") && evs.filter((x) => x.params.event?.type === "turn_started").length === 1, "a job that ends while its agent works: read in the same turn", told);
    const S = H.chats.create("claude", "s").id, run = async (title) => { const k = /j[0-9a-f]{8}/.exec((await call("job", { command: "echo done", title }, S)).text)[0]; await until(() => H.jobs.get(k).state === "ended"); return k; };
    H.watches.setPaused(true);
    const read = await run("read"), unread = await run("unread");
    await call("jobs", { id: read }, S); H.watches.setPaused(false);
    const got = () => H.chats.get(S).after(0, 1e9).filter((x) => x.method === "chat.message" && x.params.author === "host").map((x) => x.params.text).join("\n");
    await until(() => got().includes(unread), 15_000);
    ok(got().includes(unread) && !got().includes(read), "two ended while wakes were paused, and the agent looked at one: only the other is told", got());
    const jobs = join(home, "state", "jobs"), of = () => { const e = ownEntries(join(home, "state")); return { own: e.own.includes(jobs), other: e.other }; };
    ok(readdirSync(jobs).includes(`${jid}.log`) && of().own && !of().other.length, "uninstall knows the jobs' folder for the host's own", of());
    writeFileSync(join(jobs, "notes.txt"), "mine");
    ok(!of().own && of().other.join() === join(jobs, "notes.txt"), "…but not what else somebody put there", of());
    void seen;
  } finally { H.stop(); server.stop(true); }
});
done();
