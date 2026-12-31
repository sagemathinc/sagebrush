// "Stop everything": the programs under this host stand still, and go on (host/src/agents/freeze.ts), and what that does
// with chats, terminals, watches and messages in a whole host (host/src/link/stop-here.ts).
//   bun host/test/test-freeze.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freezer } from "../src/agents/freeze.ts";
import { family, table } from "../src/agents/left.ts";
import { marked } from "../src/agents/marks.ts";
import { startedAt } from "../src/kernels/started.ts";
import { Drive } from "../src/drive/drive.ts";
import { startHost } from "../src/main.ts";
import { fingerprint } from "../src/sessions.ts";
import { browserCode } from "../../web/workspace/hostlink/device-code.ts";
import { keyOf, newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("freeze"), home = tempHome("sbfrz-"), nap = (ms) => new Promise((r) => setTimeout(r, ms));
const STUBS = new URL("./stubs/", import.meta.url).pathname, work = join(home, "work");
mkdirSync(work, { recursive: true });
const n = (f) => { try { return readFileSync(join(work, f), "utf8").length; } catch { return 0; } };
/** whether that file grows now */
const grows = async (f) => { const a = n(f); await nap(350); return n(f) > a; };
const device0 = (H) => H.transport.sessions.list().devices[0].key;
const counts = (f) => `while :; do printf x >> ${join(work, f)}; sleep 0.05; done`;

await part("programs", async () => {
  // (one under another, one of them in a session of its own, one that stood still already, and one that's spared)
  const sh = (code, more = {}) => spawn("/bin/bash", ["-c", code], { stdio: "ignore", ...more });
  const a = sh(`(${counts("a")}) & setsid bash -c '${counts("b")}' & wait`), own = sh(counts("own")), free = sh(`(${counts("free")}) & wait`);
  try {
    ok(await until(() => ["a", "b", "own", "free"].every((f) => n(f) > 2), 10_000), "four programs run");
    process.kill(own.pid, "SIGSTOP"); await nap(100);
    const F = freezer({ spared: () => [free.pid] });
    ok(F.freeze() === 0 && F.size >= 3, "all of them can be stopped", F.size);
    ok(!await grows("a") && !await grows("b"), "a program and what's under it stand still, also one in a session of its own");
    ok(await grows("free"), "the one that's spared goes on, with what's under it");
    const more = sh(counts("late")); await until(() => n("late") > 0, 5000);
    ok(F.freeze() === 0 && !await grows("late") && !await grows("a"), "asked again: what's new since, too"); 
    for (const p of family(table(), a.pid)) process.kill(p, "SIGCONT"); const woke = await grows("a");
    ok(woke && F.freeze() === 0 && !await grows("a"), "one that something woke meanwhile stands still again when it's asked again", woke);
    F.thaw();
    ok(await grows("a") && await grows("b") && await grows("late") && F.size === 0, "they go on");
    ok(!await grows("own"), "…but not the one that stood still before");
    ok(table().halted.has(own.pid) && !table().halted.has(a.pid), "…as the system says");
    more.kill("SIGKILL");
    const G = freezer({ known: () => new Map([[a.pid, "another start"], [process.pid, "x"]]), root: 2 ** 30 });
    ok(G.freeze() === 0 && G.size === 0 && await grows("a"), "a known one whose number another program has now isn't touched, nor this host");
  } finally {
    // (each by its own number)
    const t = table(), all = [a.pid, own.pid, free.pid]; for (const p of all) all.push(...(t.under.get(p) ?? []));
    for (const p of new Set(all)) try { process.kill(p, "SIGKILL"); } catch {}
  }
});

process.env.STUB_LOG = join(home, "stub.log"); process.env.STUB_REQUESTS = join(home, "requests.log"); process.env.STUB_HOLD = join(home, "hold");
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)) : []);
const given = () => [...lines(process.env.STUB_REQUESTS).map((x) => x.text), ...lines(process.env.STUB_LOG).filter((x) => x.turnStart).map((x) => x.turnStart.text)];
const times = (w) => given().filter((t) => t.includes(w)).length;
await part("a whole host", async () => {
  const dir = join(home, "host"), log = []; let H, port = 0;
  const S2 = () => H.transport.stopping;
  const boot = () => { H = startHost({ dir, name: "lab", home, work, port, origins: [], site: "https://sagebrush.space/", release: { version: "0.1.3", keys: { active: "", recovery: "" }, channel: "dev", service: true, exit() {} }, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (l) => log.push(l), kernels: { command: () => [process.execPath, join(STUBS, "sagebrush")] }, watches: { every: { pr: 1e9, repo: 1e9, tick: 1e9 } } }); port = H.transport.loopbackPort; };
  boot();
  const device = newDevice(), come = (more = {}) => pairedClient({ url: `ws://127.0.0.1:${port}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device }, { kind: "browser", ...more });
  try {
    const { client } = await come({ code: H.pairingLink().code });
    const call = async (m, p = {}) => { const r = await client.call(m, p); if (r.error) throw Object.assign(new Error(r.error.message), { data: r.error }); return r.result; };
    const [c, x, w] = ["claude", "codex", "claude"].map((a, i) => H.chats.create(a, `chat ${i}`).id), S = H.transport.stopping;
    writeFileSync(join(work, "w.log"), ""); await H.tools.call(w, "watch", { kind: "file", path: "w.log" });
    writeFileSync(process.env.STUB_HOLD, "hold on");
    H.chats.send(c, { id: "c1", text: "hold on, one" }); H.chats.send(x, { id: "x1", text: "hold on, two, till never" });
    ok(await until(() => times("hold on, ") === 2, 15_000), "two agents' turns run");
    await nap(300);
    const job = await H.tools.call(c, "job", { title: "counts", command: counts("job") });
    ok(await until(() => n("job") > 2, 10_000), "a job runs", job);
    const at = performance.now(), stopped = await S.pause(), took = performance.now() - at;
    ok(stopped.left === 0 && took < 12_000 && S.paused, "everything stopped, by the computer's command", [stopped, took, log.slice(-6)]);
    ok(!H.chats.busy() && !await grows("job"), "no turn runs, and the job stands still", H.chats.busy());
    const v = S.view("nobody"), g = H.transport.stopping.stops.paused && S.runsNow();
    ok(g.agents === 2 && g.jobs === 1, "what would go on is counted", [v, g]);
    H.chats.send(c, { id: "c2", text: "said while it's stopped" });
    appendFileSync(join(work, "w.log"), "news\n"); H.watches.tick(); await nap(150); H.watches.tick();
    await nap(600);
    ok(!times("said while") && !times("news") && !H.chats.busy(), "a message is taken and waits; no watch looks");
    // ---- the host starts again meanwhile
    client.ws?.close?.(); H.stop(); await nap(200); boot();
    await nap(700);
    ok(H.transport.stopping.paused && !H.chats.busy() && !times("Go on with what"), "it starts again: still stopped, and nothing begins");
    process.env.STUB_HOLD && writeFileSync(process.env.STUB_HOLD, "none");
    const r = await H.transport.stopping.resume(50);
    ok(!H.transport.stopping.paused && !("nothing" in r), "it goes on by the computer's command", r);
    ok(await until(() => { H.watches.tick(); return times("[after everything on this computer was stopped, and started again] Go on") === 1 && times("said while") === 1 && times("news") === 1 && !H.chats.busy(); }, 20_000), "each agent goes on, one with what was sent meanwhile, and the watch tells", given().slice(-5));
    ok(given().filter((t) => t.includes("cut off because")).every((t) => /everything on this computer was stopped at once by the person[^]*may have run half way/.test(t) && !/for an upgrade/.test(t)), "…told that its step may have run half way", given().slice(-4));
    ok(times("hold on, one") === 1 && times("hold on, two") === 1, "…and given nothing twice");
    // ---- stopped and gone on without a restart
    writeFileSync(process.env.STUB_HOLD, "hold on");
    H.chats.send(x, { id: "x3", text: "hold on, three, till never" }); await until(() => times("hold on, three") === 1, 10_000); await nap(300);
    await H.transport.stopping.pause(); ok(!H.chats.busy(), "stopped again: its turn is cut off");
    writeFileSync(process.env.STUB_HOLD, "none");
    H.chats.paused = "an update"; await H.transport.stopping.resume(50); await nap(400);
    ok(!H.chats.busy() && times("Go on with what") === 1, "gone on while an update waits: no turn begins before that");
    H.chats.paused = null;
    ok(await until(() => times("Go on with what") === 2 && !H.chats.busy(), 15_000), "…and it goes on after it", given().slice(-2));
    // ---- terminals: one that only a browser the person has answered for used, and one of another
    const STRANGER = Buffer.alloc(32, 7).toString("base64url");
    const view = (id, key) => ({ id, key, notify: () => true, onClose() {} }), size = { cols: 80, rows: 24 }, mine = view("m", H.transport.sessions.list().devices[0].key), other = view("o", STRANGER);
    const type = (v, id, f) => H.terms.input(v, id, new TextEncoder().encode(`${counts(f)}\n`));
    await H.terms.open(mine, "t1", size, { cwd: work }); await H.terms.open(mine, "t2", size, { cwd: work }); await H.terms.open(other, "t3", size, { cwd: work });
    type(mine, "t1", "t1"); type(mine, "t2", "t2"); type(other, "t3", "t3");
    [...H.terms.terms.values()].find((t) => t.id === "t2").hands.add(STRANGER);
    // (it was let in just now: the person says yes to it, and that was an hour ago, or a few minutes)
    const its = device0(H), since = (ms) => { H.transport.sessions.yesAgain(its); H.transport.sessions.devices.get(its).yes -= ms; H.transport.sessions.devices.get(its).added -= ms; S2().answered(its); };
    since(180_000);
    ok(await until(() => ["t1", "t2", "t3"].every((f) => n(f) > 2), 10_000), "three terminals run a program each");
    await S2().pause();
    ok(!await grows("t1"), "a browser that was let in three minutes before the stop: its terminal stands still");
    since(3_600_000); await nap(100); ok(!await grows("t1"), "…also once the person says yes to it meanwhile");
    await S2().resume(50); S2().answered(its);
    await S2().pause();
    const [g1, g2, g3] = await Promise.all(["t1", "t2", "t3"].map(grows));
    ok(g1 && !g2 && !g3, "stopped: the one that only the person's browser used goes on; one that another typed in, or opened, stands still", [g1, g2, g3]);
    ok(S2().runsNow().terminals === 2 && S2().runsNow().running.terminals === 1, "…and two are counted, and the one left running", S2().runsNow());
    await S2().resume(50);
    ok((await Promise.all(["t1", "t2", "t3"].map(grows))).every(Boolean), "gone on: all three run");
    const lets = [];
    // ---- what let go of the terminal, or of the agent's job, that started it
    {
      const quiet = (f) => `bash -c '${counts(f)}' >/dev/null 2>&1`, put = (v, id, l) => H.terms.input(v, id, new TextEncoder().encode(`${l}\n`));
      const t5 = view("5", Buffer.alloc(32, 5).toString("base64url")); since(3_600_000);
      await H.terms.open(t5, "t5", size, { cwd: work }); await H.terms.open(mine, "t6", size, { cwd: work });
      put(t5, "t5", `setsid ${quiet("let5")} &`); put(mine, "t6", `setsid ${quiet("let6")} &`);
      await H.tools.call(c, "job", { title: "lets go", command: `setsid ${quiet("letj")} & sleep 0.3` });
      const fs = ["let5", "let6", "letj"];
      ok(await until(() => fs.every((f) => n(f) > 2), 10_000), "three programs in sessions of their own, no longer under what started them", fs.map(n)); await nap(1500);
      const at = marked(), own = table(), under = family(own, process.pid), let_ = [...at.keys()].filter((p) => own.started.has(p) && !under.has(p));
      ok(let_.length >= 3, "…nor under the host", let_.length);
      await S2().pause(); const g = await Promise.all(fs.map(grows));
      ok(!g[0] && g[1] && !g[2], "stopped: they stand still too, but for the one from a terminal that goes on", g);
      await S2().resume(50); ok((await Promise.all(fs.map(grows))).every(Boolean), "…and go on after");
      H.terms.deviceRemoved(t5.key); await nap(100); ok(await grows("let5"), "a browser removed while nothing is stopped: what it put in the background goes on, as with ssh");
      await S2().pause(); H.terms.deviceRemoved(t5.key); await S2().resume(50);
      ok(!await grows("let5") && await grows("let6") && await grows("letj"), "…removed while everything is stopped: that ends, also when its terminal is long gone, and nothing of another's");
      lets.push(...let_);
    }
    // ---- a removed browser's terminal, that stands still
    {
      const gone = Buffer.alloc(32, 8).toString("base64url"), v = view("g", gone);
      await H.terms.open(v, "t4", size, { cwd: work }); H.terms.input(v, "t4", new TextEncoder().encode(`nohup bash -c '${counts("t4n")}' >/dev/null 2>&1 &\n`)); type(v, "t4", "t4"); await until(() => n("t4") > 2 && n("t4n") > 2, 10_000);
      await S2().pause(); const pid = [...H.terms.terms.values()].find((t) => t.id === "t4").p.pid, sub = table().under.get(pid) ?? [];
      const still = !await grows("t4"); H.terms.deviceRemoved(gone);
      ok(still && await until(() => !startedAt(pid), 10_000), "a browser that's removed while everything is stopped: its terminal ends then, though it stands still", [still, pid, sub]);
      ok(!await grows("t4n"), "…and what it put in the background to go on isn't woken by that");
      await S2().resume(50); ok(!await grows("t4") && !await grows("t4n"), "…and nothing of it goes on after");
    }
    // ---- the shell that every browser shares, in which one typed that is locked out meanwhile
    {
      const quiet = (f) => `bash -c '${counts(f)}' >/dev/null 2>&1`, put = (v, l) => H.terms.input(v, "main", new TextEncoder().encode(`${l}\n`)), key = Buffer.alloc(32, 9).toString("base64url"), v = view("s", key), fs = ["sh1", "sh2", "sh3"], no = (f) => { try { return JSON.stringify(f()); } catch (e) { return e.reason; } };
      await H.terms.open(v, "main", size); put(v, `setsid ${quiet("sh1")} &`); put(v, `nohup ${quiet("sh2")} &`); type(v, "main", "sh3");
      ok(await until(() => fs.every((f) => n(f) > 2), 10_000), "three programs in the shell: two put in the background, one in front", fs.map(n));
      ok(no(() => H.terms.endShell()) === "refused" && H.terms.inShell() === undefined && (await Promise.all(fs.map(grows))).every(Boolean), "while nothing is stopped it isn't ended with all that's in it, nor is that counted");
      await S2().pause(); const held = await Promise.all(fs.map(grows)), pid = [...H.terms.terms.values()].find((t) => t.id === "main").p.pid, had = H.terms.inShell();
      H.terms.deviceRemoved(key);
      // (two besides the shell, whose own loop is the third; each one's sleep only if it ran just then)
      ok(!held.some(Boolean) && had >= 2 && H.terms.inShell() === had && startedAt(pid), "stopped: they stand still, and are counted; locking out the browser that typed them ends none of them", [held, had]);
      const r = H.terms.endShell();
      ok(r.ended > had && r.left === 0 && await until(() => !startedAt(pid) && H.terms.inShell() === 0, 10_000) && !H.terms.list({ key }).some((t) => t.id === "main"), "the shell is ended while all stands still, with all that was started in it", [r, had]);
      ok(!(await Promise.all(fs.map(grows))).some(Boolean), "…and none of them is woken by that");
      await S2().resume(50);
      ok(!(await Promise.all(fs.map(grows))).some(Boolean) && await grows("let6"), "Start again: they stay ended, and what's of another terminal goes on");
      await H.terms.open(mine, "main", size); type(mine, "main", "sh4"); ok(await until(() => n("sh4") > 2, 10_000), "…and a new shell opens as ever");
      // (one let in an hour before the stop: the shell only it used runs on meanwhile)
      await S2().pause(); const runs = await grows("sh4"), shell = [...H.terms.terms.values()].find((t) => t.id === "main").p.pid;
      H.terms.deviceRemoved(mine.key); const still = await grows("sh4") && startedAt(shell), e = H.terms.endShell();
      ok(runs && still && e.ended >= 1 && e.left === 0 && await until(() => !startedAt(shell), 10_000) && !await grows("sh4"), "stopped: the shell that only a browser from an hour before used runs on, also when that browser is removed; ended with all that's in it, it ends", [runs, still, e]);
      await S2().resume(50); ok(!await grows("sh4"), "…and stays ended after Start again"); H.terms.removed.delete(mine.key);
      for (const p of lets) try { process.kill(p, "SIGKILL"); } catch {}
    }
    // ---- a program that saves a folder
    {
      const saver = join(home, "saver.sh"), out = join(work, "saved");
      writeFileSync(saver, `read x; echo half > ${out}.new; for i in 1 2 3 4 5 6 7 8; do printf x >> ${join(work, "sv")}; sleep 0.25; done; mv ${out}.new ${out}; echo '{"done":{"files":1}}'`);
      const run = () => { const d = new Drive({ dir: join(home, "drv"), host: "h", home, log() {}, saver: { command: "/bin/bash", args: [saver] } }); return { d, end: d.run({ look: {} }) }; };
      const a = run(); await until(() => n("sv") > 1, 5000);
      await S2().pause(); const still = !await grows("sv") && !existsSync(out); await S2().resume(50);
      const r = await a.end; ok(still && r.done?.files === 1 && readFileSync(out, "utf8") === "half\n" && n("sv") === 8, "one that saves a folder stands still half way, and ends right after Start again", [still, r]);
      a.d.close();
    }
    // ---- a removed browser's notebook, and what that put in a group of its own
    {
      const page = (id, b) => ({ id, device: Buffer.alloc(32, b).toString("base64url"), notify: () => true }), p1 = page("n1", 11), p2 = page("n2", 12), at = (n) => join(work, `${n}.ipynb`);
      for (const [p, k] of [[p1, "nb1"], [p2, "nb2"]]) { await H.kernels.start(p, k, at(k)); await H.kernels.send(p, k, { id: 1, code: `apart ${counts(k)}` }); }
      ok(await until(() => ["nb1", "nb2"].every((f) => n(f) > 2), 10_000), "two notebooks each started a program in a group of its own", ["nb1", "nb2"].map(n));
      await S2().pause(); const still = !(await Promise.all(["nb1", "nb2"].map(grows))).some(Boolean);
      H.kernels.deviceRemoved(p1.device); const woke = await grows("nb1"); await S2().resume(50); const g = await Promise.all(["nb1", "nb2"].map(grows));
      ok(still && !woke && !g[0] && g[1], "stopped, and the first browser removed: what its notebook started ends with it and isn't woken; another browser's goes on after", [still, woke, g]);
      H.kernels.stopAll(); for (const p of marked().keys()) if (!family(table(), process.pid).has(p)) try { process.kill(p, "SIGKILL"); } catch {}
    }
    // ---- the saved folder's own clock
    {
      const saver = join(home, "saver2.sh"), folder = join(home, "kept"); mkdirSync(folder, { recursive: true });
      writeFileSync(saver, `read x; printf x >> ${join(work, "saves")}; sleep 0.2; echo '{"failed":{"code":"error","message":"no"}}'`);
      let halted = false; const o = { dir: join(home, "drv2"), host: "h", home, log() {}, halted: () => halted, times: { start: 50, quiet: 20, longest: 50, gap: 50, every: 100, unwatched: 100, retry: 50, retryMost: 100 }, saver: { command: "/bin/bash", args: [saver] } };
      let d = new Drive(o); d.on({ folder, site: "http://localhost:1", volume: "vol1", grant: "g", git: true, skip: [], rate: 0 });
      ok(await until(() => n("saves") > 1, 5000), "a folder is saved, again and again");
      halted = true; await nap(500); const a = n("saves"); d.saveNow?.(); await nap(500);
      ok(n("saves") === a, "everything is stopped: no save begins", [a, n("saves")]);
      ok(/stopped/.test(await d.look({ folder, git: true, skip: [] }).then(() => "", (e) => e.message)), "…nor a look at another folder, and it says why");
      d.close(); d = new Drive(o); await nap(500); ok(n("saves") === a, "…nor when the host starts again then");
      halted = false; d.goOn(); ok(await until(() => n("saves") > a, 5000), "gone on: it's saved"); d.close();
      // (the host ends while its saver stands still)
      writeFileSync(saver, `read x; ${counts("sv3")}`); d = new Drive(o); await until(() => n("sv3") > 2, 5000);
      const pid = d.child.pid; await S2().pause(); const was = table().halted.has(pid); d.close();
      ok(was && await until(() => !startedAt(pid), 3000), "a saver that stands still ends with its host"); await S2().resume(50);
    }
    // ---- a host that ends while everything stands still
    {
      const own = spawn("/bin/bash", ["-c", counts("own2")], { stdio: "ignore" }); await until(() => n("own2") > 2, 5000);
      await S2().pause(); const was = !await grows("own2") && existsSync(join(dir, "frozen.json"));
      H.stop(); await nap(300); boot(); await until(() => S2().settled(), 1000); await S2().settled();
      const then = S2().paused && !await grows("own2"); await S2().resume(50);
      ok(was && then && await until(() => grows("own2"), 5000) && !existsSync(join(dir, "frozen.json")), "the host ends and starts again while a program stands still that outlives it: it still does then, and goes on after", [was, then]);
      await S2().pause(); H.stop(); const f = join(dir, "stop.json"), k = JSON.parse(readFileSync(f, "utf8")); k.data.paused = false; writeFileSync(f, JSON.stringify(k)); boot();
      ok(!S2().paused && await until(() => grows("own2"), 5000), "…also when that host isn't paused any more");
      own.kill("SIGKILL");
    }
    // ---- the commands, over the admin socket
    // (not under this host, as it isn't in a login of its own: there it would stand still itself)
    let k = 0;
    const cmd = async (...a) => {
      const f = join(home, `cmd${++k}`);
      spawn("/bin/sh", ["-c", '"$@" >"$0.out" 2>"$0.err" & echo $! >"$0.pid"; exit 0', f, process.execPath, new URL("../src/cli.ts", import.meta.url).pathname, ...a, "--dir", dir], { env: { ...process.env, HOME: home }, stdio: "ignore", detached: true });
      const read = (x) => { try { return readFileSync(`${f}.${x}`, "utf8"); } catch { return ""; } };
      await until(() => { const p = Number(read("pid")); return p && !startedAt(p); }, 30_000);
      return [read("out"), read("err")];
    };
    const p1 = await cmd("pause"), p2 = await cmd("pause");
    ok(/^If you typed this in a terminal opened in Sagebrush, that terminal stops too, [^]*\nEverything here is stopped: /.test(p1[0]) && /\nEverything here was stopped already/.test(p2[0]) && S2().paused, "sagebrush-host pause", [p1, p2]);
    const { client: back } = await come(), refused = await back.call("chat.list", {});
    ok(refused.error?.data?.reason === "stopped", "a browser that was here may do nothing", refused);
    const r1 = await cmd("resume");
    ok(/^Everything here goes on\. Now sign in again/.test(r1[0]) && !S2().paused, "sagebrush-host resume", r1);
    ok((await back.call("chat.list", {})).error?.data?.reason === "stopped", "…lets no browser in");
    const code = browserCode(H.transport.keys.id, Buffer.from(device0(H), "base64url")), y = await cmd("browsers", "yes", code);
    ok(/^Let in /.test(y[0]) && !(await back.call("chat.list", {})).error, "…browsers yes with the code it shows does", y);
    ok(Date.now() - H.transport.sessions.list().devices[0].yes < 60_000, "…and that yes is of today: at the next stop it counts from now");
    // ---- a command-line device: it goes on with the host if the yes was typed here, and only then
    const line = newDevice(), at1 = () => ({ url: `ws://127.0.0.1:${port}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: line });
    const l1 = (await pairedClient(at1(), { kind: "cli", name: "Firefox", code: H.pairingLink().code })).client, k1 = keyOf(line), its1 = () => H.transport.sessions.list().devices.find((d) => d.key === k1);
    H.transport.sessions.answerHere(k1); const older = () => { const d = H.transport.sessions.devices.get(k1); d.added -= 3_600_000; d.yes -= 3_600_000; };
    ok(!(await l1.call("chat.list", {})).error && !its1().line, "one that says it's a command-line device, said yes to in a browser: no note"); older();
    await S2().pause(); await S2().resume(50);
    ok((await l1.call("chat.list", {})).error?.data?.reason === "stopped", "…it owes, like a browser");
    // (a browser that's in adds a key of its own, and calls it a command-line device)
    const more = newDevice(), k2 = keyOf(more), SS = H.transport.sessions; S2().answered(its); SS.requestAdd(its, k2, { name: "cli", kind: "cli" }); SS.confirmAdd(its, k2, fingerprint(k2)); SS.devices.get(k2).added -= 3_600_000;
    await S2().pause(); await S2().resume(50);
    const l2 = (await pairedClient({ ...at1(), device: more }, { kind: "cli" })).client;
    ok(SS.devices.get(k2).kind === "cli" && !S2().stops.mayCall(k2) && S2().stops.me(k2) === "never" && (await l2.call("device.add", {})).error?.data?.reason === "stopped", "one added by a browser as a command-line device owes too, and lets nobody in meanwhile", [S2().stops.me(k2)]);
    l2.ws?.close?.();
    const y1 = await cmd("browsers", "yes", browserCode(H.transport.keys.id, Buffer.from(k1, "base64url")));
    ok(/^Let in Firefox, a command-line device \(/.test(y1[0]) && its1().line === true, "the yes typed here says what it let in, also with a name, and is noted", y1); older();
    await S2().pause(); const shut1 = (await l1.call("chat.list", {})).error?.data?.reason; await S2().resume(50);
    ok(shut1 === "stopped" && !(await l1.call("chat.list", {})).error, "…it goes on with the host at the next stop", shut1);
    l1.ws?.close?.();
    back.ws?.close?.();
  } finally { try { H.stop(); } catch {} }
});
done();
