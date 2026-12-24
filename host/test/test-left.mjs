// A host that was killed outright, and one that can't tell just now: what its agents' programs left running is ended
// (host/src/agents/left.ts), Claude Code's conversation goes on, and a sign-in check that got no answer isn't a no.
// (State files that can't be read: test-state-file.mjs; a relay that can't check: test-relay.mjs.)
//   bun host/test/test-left.mjs
// ci: checks.1 order=91 runner=bun
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ClaudeDriver } from "../src/agents/claude.ts";
import { runningPrograms } from "../src/agents/left.ts";
import { Checker } from "../src/checks/checks.ts";
import { startedAt } from "../src/kernels/started.ts";
import { adminCall } from "../src/release/ask.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("left");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STUBS = new URL("./stubs/", import.meta.url).pathname, linux = process.platform === "linux";
const script = (name, text) => { const f = join(home, name); writeFileSync(f, `#!/bin/sh\n${text}\n`); chmodSync(f, 0o755); return f; };
const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };

// ================= what a killed host left running
{
  const file = join(home, "programs.json"), me = runningPrograms(file);
  const start = (cmd) => spawn("sh", ["-c", cmd], { stdio: "ignore", detached: true });
  const a = start("sleep 60 & sleep 60"), b = start("sleep 60"); await sleep(200);
  me.onProcess(a.pid, true); me.onProcess(b.pid, true); me.onProcess(b.pid, false);
  // (the list as another host, now gone, wrote it)
  const kept = JSON.parse(readFileSync(file, "utf8")), of = (x) => writeFileSync(file, JSON.stringify({ ...kept, ...x }));
  of({ by: { pid: process.ppid, started: startedAt(process.ppid) } });
  { runningPrograms(file).endLeft(); ok(alive(a.pid) && JSON.parse(readFileSync(file, "utf8")).by.pid === process.ppid, "a host still running on this folder keeps its own"); }
  of({ by: { pid: process.ppid, started: "before" }, runs: [{ ...kept.runs[0], started: "another start" }] }); runningPrograms(file).endLeft();
  ok(alive(a.pid), "a process that was given the same id since isn't ended");
  const under = () => spawnSync("ps", ["-o", "pid=", "--ppid", String(a.pid)], { encoding: "utf8" }).stdout.trim().split(/\s+/).filter(Boolean).map(Number), kids = linux ? under() : [];
  of({ by: { pid: process.ppid, started: "before" } }); runningPrograms(file).endLeft();
  ok(await until(() => a.signalCode === "SIGKILL" && !kids.some(alive), 3000) && (!linux || kids.length > 0), "what a host that's gone left running is ended, with what it had started", kids);
  ok(alive(b.pid), "…and one that was over for the host isn't");
  try { process.kill(-b.pid, "SIGKILL"); } catch {}
}

// ================= Claude Code's conversation, as the host was killed
{
  const log = join(home, "claude-runs"), was = process.env.STUB_LOG, work = join(home, "work-s"), account = { id: "default", configDir: join(home, "claude-s") };
  const make = (id, bin) => new ClaudeDriver({ cwd: work, bin: () => bin, privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "x", session: () => ({ id, started: false }), started() {} });
  process.env.STUB_LOG = log;
  const how = async (id, line) => {
    const at = join(account.configDir, "projects", work.replace(/[^A-Za-z0-9]/g, "-")); mkdirSync(at, { recursive: true });
    if (line) writeFileSync(join(at, `${id}.jsonl`), JSON.stringify(line) + "\n");
    const D = make(id, join(STUBS, "claude")), outcome = await D.turn("s", "t1", "hello", () => {}, account).done; D.stopAll();
    const argv = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).findLast((l) => l.argv).argv;
    return [outcome, argv.includes("--resume") ? "goes on" : argv.includes("--session-id") ? "begins" : ""].join();
  };
  const ids = [1, 2].map((n) => `00000000-0000-4000-8000-00000000010${n}`);
  ok(await how(ids[0], { type: "user", message: { content: "before the host was killed" } }) === "completed,goes on", "the host killed before it noted that Claude Code had begun: the conversation goes on");
  ok(await how(ids[1], null) === "completed,begins", "…and one that never began does now");
  if (was === undefined) delete process.env.STUB_LOG; else process.env.STUB_LOG = was;
}

// ================= gh that doesn't answer in time isn't signed out
{
  const state = join(home, "gh-state"), gh = script("gh", `[ "$(cat ${state})" = slow ] && sleep 2; [ "$1" = auth ] && exit 0; echo '{"state":"OPEN"}'`);
  let now = Date.now();
  const C = new Checker({ gh: () => gh, timeoutMs: 500, now: () => now, resolvePath: () => null, inside: () => false, log() {} });
  writeFileSync(state, "fast");
  const get = (n) => C.ghJson(["pr", "view", String(n)], 0);
  ok((await get(1)).status === "ok", "gh answers");
  writeFileSync(state, "slow"); now += 11 * 60_000; await get(2); writeFileSync(state, "fast");
  ok((await get(3)).status === "ok", "its sign-in check too late once: what was known stands");
}

// ================= the whole host, killed while its agents work
{
  const dir = join(home, "state"), port = await freePort(), pids = join(home, "pids");
  // (stand-ins that start a command, wait for it, and never answer)
  const agent = script("busy-agent", `[ "$1" = --version ] && { echo "9.9.9"; exit 0; }\nsleep 300 &\necho "$$ $!" >> ${pids}\nwait`);
  const start = async () => {
    const p = spawnTracked(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, "run", "--dir", dir, "--work", join(home, "w"), "--port", String(port), "--name", "left"], { env: { ...process.env, HOME: home, SB_CLAUDE: agent, SB_CODEX: agent }, stdio: "ignore" });
    ok(await until(() => adminCall(dir, "status").then((s) => s?.pid === p.pid, () => false), 30_000), "(the host is up)");
    return p;
  };
  const H = await start(), q = new URLSearchParams((await adminCall(dir, "pair")).link.split("#")[1]);
  const { client: c } = await pairedClient({ url: `ws://127.0.0.1:${port}/sagebrush`, hostId: q.get("host"), hostKey: new Uint8Array(Buffer.from(q.get("key"), "base64url")), device: newDevice() }, { code: q.get("pair") });
  for (const agent of ["claude", "codex"]) await c.call("chat.send", { conversation: (await c.call("chat.create", { agent })).result.conversation.id, id: `m-${agent}`, text: "work" });
  const list = () => (existsSync(pids) ? readFileSync(pids, "utf8").trim().split(/\s+/).map(Number) : []);
  ok(await until(() => list().length === 4, 15_000) && list().every(alive), "(both agents at work, each with a command)", list());
  // (whatever becomes of the host)
  process.on("exit", () => { for (const p of list()) try { process.kill(p, "SIGKILL"); } catch {} });
  H.kill("SIGKILL"); await until(() => H.signalCode === "SIGKILL");
  const commands = [list()[1], list()[3]];
  ok(commands.every(alive), "killed outright: its agents' commands still run");
  await start();
  ok(await until(() => !list().some(alive), 5000), "started again: what it had left running is ended", list().filter(alive));
}
done();
