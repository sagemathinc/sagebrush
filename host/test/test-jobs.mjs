// The agents' jobs (host/src/jobs/jobs.ts, tools/job-tools.ts, verbs/job.ts): a command that goes on after the turn. Its
// end told once, with its last lines quoted; its output kept to a size, the beginning and the end; at most four at once;
// ended with all it started, by its agent, the person, or its conversation's removal; going on over a Stop; a restart
// (ordinary, or the host killed) reported and never run again; and who may start none.
//   bun host/test/test-jobs.mjs
// ci: checks.1 order=101 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openJobs } from "../src/jobs/jobs.ts";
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

await part("at most four, and ending one", async () => {
  const { js, told } = harness("four", { limits: { graceMs: 400 } });
  const all = [1, 2, 3, 4].map((n) => js.start("c1", `sleep 60 & echo $! > ${join(home, `kid${n}`)}; wait`));
  const five = js.start("c1", "true");
  ok(all.every((x) => x.ok) && !five.ok && /4 jobs/.test(five.why) && js.start("c2", "sleep 60").ok, "a fifth in one conversation: refused, saying which run; another conversation has its own four", five);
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
    ok((await client.call("job.end", { id: "nope" })).error && (await client.call("job.end", {})).error, "neither a job nor a conversation: refused");
    H.chats.set(other, { mode: "default" });
    const no = await call("job", { command: "true" }, other);
    ok(no.isError && /holds back/.test(no.text) && !readdirSync(join(home, "state", "jobs")).some((x) => x.endsWith(".log") && !x.startsWith(jid)), "an agent the person holds back starts none", no.text);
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
