// An update from the published stable release to this version, and back: what a person has with the one is there with the
// other, and the older one still starts and works after the newer one has written.
//   bun host/test/from-stable.mjs            the stable release for this system, downloaded (on a runner of GitHub's; else
//                                            OLD= says where it is), and this tree from source
//   OLD=/path NEW=/path bun host/test/…      two programs that are here already, either or both
//   bun host/test/from-stable.mjs --installed
//                                            the stable release installed as a service (systemd's, or a LaunchAgent), which
//                                            then takes the release the dev channel has by itself (`upgrade --now`) and goes
//                                            back (`rollback --now`). On a runner of GitHub's only: it makes a service
//   bun host/test/from-stable.mjs --adopted  the same updates with no service: a loop that starts the host again, as
//                                            the Docker image's entrypoint does. Anywhere
// Not one of ci's suites: it downloads a release (about 100 MB) from https://get.sagebrush.space/host/stable, its sha256
// the manifest's. .github/workflows/host-from-stable.yml runs it on Linux and on both kinds of Mac.
// A home, chats and an agent (host/test/stubs/claude) of its own; nothing of the person's is read. Each version is started as the
// service starts it and asked to end as the service asks it (SIGTERM), or updated, once in the middle of a turn each way.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { check, freePort, spawnTracked, tempHome, until as wait } from "./kit.mjs";
import { homedir } from "node:os";
import { newDevice, pairedClient } from "./client.mjs";
import { unb64u } from "../src/relay/wire.ts";

const { ok: row, done } = check("from-stable");
const HERE = dirname(fileURLToPath(import.meta.url)), STABLE = "https://get.sagebrush.space/host/stable";
const home = tempHome("sbhost-stable-"), dir = join(home, "H"), bin = join(home, "bin"), port = await freePort();
const INSTALLED = process.argv.includes("--installed"), ADOPTED = process.argv.includes("--adopted"), UPDATES = INSTALLED || ADOPTED, DEV = "https://get.sagebrush.space/host/dev";
if (INSTALLED && !(process.env.GITHUB_ACTIONS === "true" && process.env.RUNNER_ENVIRONMENT === "github-hosted")) { console.error("--installed makes a service, and is for a runner of GitHub's that's thrown away: nothing was done"); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (what's printed never has a pairing link in it, nor a part of one: always taken out first, and cut to length after)
const plain = (s) => String(s).replace(/https?:\S*#\S*/g, "(link)").replace(/\b(pair|key|host)=[^\s&]+/g, "$1=…");
/** A row; what it says of a failure is made plain before it's cut to length. */
const ok = (is, what, detail) => row(is, what, detail === undefined ? undefined : plain(typeof detail === "string" ? detail : JSON.stringify(detail)));
const until = (fn, ms = 40_000) => wait(async () => { try { return await fn(); } catch { return false; } }, ms, 150).catch(() => false);

async function stable() {
  if (process.env.OLD) return process.env.OLD;
  // (its sum is the manifest's, whose signature isn't looked at here: only where nothing of anybody's is)
  if (process.env.GITHUB_ACTIONS !== "true") { console.error("OLD=/path of the stable release's program is needed here: it's downloaded only on a runner of GitHub's"); process.exit(2); }
  const get = async (name) => { const r = await fetch(`${STABLE}/${name}`); if (!r.ok) throw new Error(`${name}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
  const m = JSON.parse((await get("manifest.json")).toString("utf8")), f = m.files[`${process.platform}-${process.arch}`];
  if (!f) throw new Error(`the stable release has nothing for ${process.platform}-${process.arch}`);
  const b = await get(f.name), sum = createHash("sha256").update(b).digest("hex");
  if (sum !== f.sha256) throw new Error(`${f.name}: its sha256 is ${sum}, not the manifest's`);
  const p = join(home, f.name);
  writeFileSync(p, b); chmodSync(p, 0o755);
  return p;
}
mkdirSync(bin);
writeFileSync(join(bin, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${join(HERE, "stubs/claude")}" "$@"\n`); chmodSync(join(bin, "claude"), 0o755);
// (a service is made in the home the system knows)
const env = { HOME: INSTALLED ? homedir() : home, ...(process.env.XDG_RUNTIME_DIR ? { XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR } : {}), PATH: `${bin}:${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`, LANG: "C.UTF-8", TMPDIR: home };
const OPTS = [`--port=${port}`, "--relay=ws://127.0.0.1:9", `--work=${home}`];
const OLD = { name: "stable", cmd: [await stable()], more: [] };
const NEW = { name: "this version", cmd: process.env.NEW ? [process.env.NEW] : [process.execPath, join(HERE, "../src/main.ts")], more: ["--direct=off"] };

/** The installed host's own command: {code, out}. */
const host = (args, exe = join(dir, "bin/current")) => { const r = spawnSync(exe, [...args, "--dir", dir], { env, encoding: "utf8", timeout: 240_000 }); return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` }; };
/** The two versions' numbers: what's installed first, and what the dev channel has. */
const V = UPDATES ? { stable: spawnSync(OLD.cmd[0], ["version"], { env, encoding: "utf8" }).stdout.trim(), dev: (await (await fetch(`${DEV}/manifest.json`)).json()).version } : {};
const version = () => /^sagebrush-host (\S+) on /.exec(host(["upgrade", "--status"]).out)?.[1];

/** Releases that end a turn for an update and leave nothing for the next version to go on with. */
const STAYS_CUT = new Set(["0.1.22"]);

let child, log = "", c, way;
const device = newDevice();
async function start(v) {
  console.log(`\n${v.name}`);
  log = "";
  if (INSTALLED) {
    const r = host(["install", "--name", "sagebrush-host-trial", "--update-url", DEV, "--channel", "dev", ...OPTS], v.cmd[0]);
    ok(r.code === 0, "installed, under its service", plain(r.out).slice(-600));
    log = r.out;
  } else if (ADOPTED) {
    const r = host(["adopt"], v.cmd[0]);
    ok(r.code === 0, "put in its folder", plain(r.out).slice(-600));
    const loop = 'while :; do code=0; x="$0/start"; [ -x "$x" ] || x="$0/current"; "$x" run "$@" || code=$?; [ "$code" = 75 ] || exit "$code"; done';
    child = spawnTracked("/bin/sh", ["-c", loop, join(dir, "bin"), `--dir=${dir}`, "--name=lab", `--update-url=${DEV}`, "--channel=dev", ...OPTS], { env: { ...env, SB_HOST_SERVICE: "1" }, stdio: ["ignore", "pipe", "pipe"] });
    for (const s of [child.stdout, child.stderr]) s.on("data", (b) => { log += b; });
  } else {
    child = spawnTracked(v.cmd[0], [...v.cmd.slice(1), `--dir=${dir}`, "--name=lab", ...OPTS, ...v.more], { env, stdio: ["ignore", "pipe", "pipe"] });
    for (const s of [child.stdout, child.stderr]) s.on("data", (b) => { log += b; });
  }
  await connect();
}
async function connect() {
  if (way) {
    c = await until(async () => { const r = await pairedClient(way, {}); return r.reply?.result ? r.client : null; });
    if (!ok(c, "it starts, and the paired browser is let in", plain(log).slice(-600))) throw new Error("it didn't start");
    return;
  }
  // (the link the host prints itself once it's up)
  const link = await until(async () => { if (ADOPTED) { await sleep(500); log += host(["pair"]).out; } return /https?:\/\/\S+#\S+(?=\s)/.exec(log)?.[0]; });
  if (!link) throw new Error(`no link: ${plain(log).slice(-600)}`);
  const q = new URLSearchParams(link.slice(link.indexOf("#") + 1));
  way = { url: `ws://127.0.0.1:${port}/sagebrush`, hostId: q.get("host"), hostKey: unb64u(q.get("key"), 32), device };
  const r = await pairedClient(way, { code: q.get("pair") });
  c = r.client;
  if (!ok(r.reply?.result, "it starts, and a browser is paired", r.reply)) throw new Error("not paired");
}
async function stop() {
  const over = new Promise((r) => child.on("exit", (code) => r({ code }))), t0 = Date.now();
  child.kill("SIGTERM");
  const e = await Promise.race([over, sleep(30_000)]);
  ok(e, "asked to end, it ends", `still there after ${Date.now() - t0} ms`);
  try { c.close(); } catch {}
}
/** From `from` to `to`: stopped and started, or as its own update and its way back. */
async function change(from, to) {
  if (!UPDATES) { await stop(); files(`after ${from.name}`); return start(to); }
  const was = version(), r = host([to === NEW ? "upgrade" : "rollback", "--now", "--wait", "200"]), is = version();
  console.log(`\n${to.name} (${was} -> ${is})\n     ${plain(r.out.trim()).replaceAll("\n", "\n     ")}`);
  const [a, b] = to === NEW ? [V.stable, V.dev] : [V.dev, V.stable];
  ok(r.code === 0 && a && b && a !== b && was === a && is === b, to === NEW ? `it updates itself, ${a} -> ${b}` : `it goes back, ${a} -> ${b}`, { was, is, V });
  try { c.close(); } catch {}
  files(`after ${from.name}`);
  await connect();
}
const call = async (m, p = {}) => { const r = await c.call(m, p, 15_000); if (!r.result) throw new Error(`${m}: ${JSON.stringify(r).slice(0, 300)}`); return r.result; };
const events = async (id) => (await call("chat.events", { conversation: id })).events;
const said = async (id) => JSON.stringify(await events(id));
/** What came of the message `text` in chat `id`: how often it's there, how each turn after it ended, and what was replied after it. */
async function after(id, text) {
  const all = await events(id), mine = (e) => e.method === "chat.message" && e.params.text === text, at = all.findIndex(mine), rest = at < 0 ? [] : all.slice(at + 1);
  const of = (type) => rest.map((e) => e.params.event).filter((v) => v?.type === type);
  return { times: all.filter(mine).length, outcomes: of("turn_finished").map((v) => v.outcome), reply: of("text_delta").map((v) => v.text ?? "").join(""), errors: of("turn_error").map((v) => v.message ?? ""), running: !!(await call("chat.list")).chats.find((x) => x.id === id)?.running };
}
/** The turns from the message `text` on: which messages each was given, how it ended and who by, and its reply; and the
 *  host's own messages that have a cut turn go on. */
async function turnsOf(id, text) {
  const all = await events(id), at = all.findIndex((e) => e.method === "chat.message" && e.params.text === text), rest = at < 0 ? [] : all.slice(at), turns = new Map();
  for (const { method, params: p } of rest) {
    if (method === "chat.message" && p.turn_id || method === "turn.event") { if (!turns.has(p.turn_id)) turns.set(p.turn_id, { turn: p.turn_id, of: [], reply: "" }); }
    const t = turns.get(p.turn_id), v = p.event;
    if (method === "chat.message" && t) t.of.push(p.id);
    if (v?.type === "text_delta") t.reply += v.text ?? "";
    if (v?.type === "turn_finished") Object.assign(t, { outcome: v.outcome, by: v.ended?.by, why: v.ended?.why });
  }
  return { times: rest.filter((e) => e.method === "chat.message" && e.params.text === text).length, turns: [...turns.values()], goesOn: rest.filter((e) => e.method === "chat.message" && e.params.author === "host").map((e) => e.params.id), running: !!(await call("chat.list")).chats.find((x) => x.id === id)?.running };
}
async function talk(id, mid, text) {
  await call("chat.send", { conversation: id, id: mid, text });
  let x;
  await until(async () => (x = await after(id, text)).outcomes.length && !x.running);
  ok(x?.times === 1 && x.outcomes[0] === "completed" && x.reply.includes(`stub reply to: ${text}`), `a turn, and its reply: "${text}"`, x);
}

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => { const p = join(d, e.name); return e.isDirectory() ? walk(p) : e.isFile() ? [p] : []; });
let last = {};
function files(when) {
  const now = Object.fromEntries(walk(dir).filter((f) => f.endsWith(".json")).map((f) => { let v; try { v = JSON.parse(readFileSync(f, "utf8")).v ?? "none"; } catch { v = "unreadable"; } return [relative(dir, f), v]; }));
  const d = [...Object.keys(now).filter((k) => last[k] !== now[k]).map((k) => `${k} ${last[k] === undefined ? "new, " : `${last[k]} -> `}${now[k]}`), ...Object.keys(last).filter((k) => !(k in now)).map((k) => `${k} gone`)];
  console.log(`     the forms of its files, ${when}: ${d.join("; ") || "as before"}`);
  last = now;
}

/** A tool of the agent in chat `id`, called as its program would. */
async function tool(id, name, args) {
  // (a host keeps it in the home it runs with: an installed one's is the system's, not this trial's)
  const f = walk(join(env.HOME, ".sagebrush-host-private")).filter((x) => x.endsWith("mcp.json") && x.includes(id)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  if (!f) throw new Error(`${name}: no mcp.json`);
  const s = Object.values(JSON.parse(readFileSync(f, "utf8")).mcpServers)[0], p = spawnTracked(s.command, s.args ?? [], { env: { ...env, ...s.env }, stdio: ["pipe", "pipe", "ignore"] }), got = new Map();
  let buf = "";
  p.stdout.on("data", (b) => { buf += b; for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) try { const m = JSON.parse(buf.slice(0, i)); got.set(m.id, m); } catch {} });
  const ask = (n, method, params) => { p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`); return until(() => got.get(n)); };
  await ask(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const r = (await ask(2, "tools/call", { name, arguments: args }))?.result, text = r?.content?.map((x) => x.text).join("\n") ?? "no answer";
  p.kill();
  if (!r || r.isError) throw new Error(`${name}: ${text}`);
  return text;
}
const use = async (id, name, args) => { try { const t = await tool(id, name, args); ok(true, `an agent's ${name}`); return t; } catch (e) { ok(false, `an agent's ${name}`, plain(e.message)); return ""; } };
const has = async (what, get, ...words) => { let t; try { t = await get(); } catch (e) { t = e.message; } const not = words.filter((w) => !t.includes(w)); ok(!not.length, what, { missing: not, in: plain(t).slice(0, 250) }); };
const count = async (what, id, text, n = 1) => { const k = (await events(id)).filter((e) => e.method === "chat.message" && String(e.params.text).includes(text)).length; ok(k === n, what, `${k} times`); };

let A, B, C, thread;
const watches = async () => readFileSync(join(dir, "watches/watches.json"), "utf8");
const board = async () => JSON.stringify(await call("board.list")) + JSON.stringify(await call("board.thread", { thread }));
/** The service looks for its channel's release now, rather than at its own time, and downloads it. */
async function download() {
  if (!UPDATES) return;
  const r = host(["upgrade", "--check"]);
  ok(r.code === 0, "it finds the newer release and downloads it", plain(r.out));
  console.log(`     ${plain(r.out.trim())}`);
}
/** What the stable release was given at the start. */
async function first() {
  await has("the chats and their titles", async () => JSON.stringify(await call("chat.list")), "Ospreys", "Herons");
  await has("what was said in them", async () => (await said(A)) + (await said(B)), "count roses", "count tulips");
  await has("names and tags", async () => JSON.stringify(await call("messages.list")), '"osprey"', '"heron"', '"work"');
  await count("a message between them, once", B, "letter-one");
  await has("a question that waits", async () => JSON.stringify(await call("chat.questions", { conversation: A })), "Blue or green");
  await has("a thread on the board and its answer", board, "The quokka suite", "nine minutes");
  await has("a note in memory", async () => JSON.stringify(await call("memory.list")), "Numbats sleep at noon");
  await has("the watches", watches, "look at the kiln", "kiln.log");
  await has("a sensor's proposal", async () => JSON.stringify(await call("sensor.pending")), "count files");
}
/** What this version wrote. */
async function second() {
  await has("its chat and its turns", async () => JSON.stringify(await call("chat.list")) + (await said(A)) + (await said(B)) + (await said(C)), "Plovers", "count lilies", "count asters", "count daisies");
  await count("its message, once", B, "letter-two");
  await has("its question", async () => JSON.stringify(await call("chat.questions", { conversation: B })), "Red or grey");
  await has("its note, thread and watch", async () => JSON.stringify(await call("memory.list")) + JSON.stringify(await call("board.list")) + (await watches()), "Wombats dig", "The kiln is hot", "look at the oven");
}
/** A turn that's running as `from` gives way to `to`. An update (or its way back) that couldn't wait: it's cut off, and after an
 *  update (but for STAYS_CUT) goes on by itself in one more turn, to its reply; after going back it doesn't. Just stopped and started: it's over, said to have been cut off, and isn't run again. */
async function midTurn(from, to, id, mid, words) {
  const text = `slower ${words}`;
  await call("chat.send", { conversation: id, id: mid, text });
  await sleep(1500);
  const x = await after(id, text);
  ok(x.times === 1 && x.running && !x.outcomes.length && !x.reply, `a turn is running ("${text}")`, x);
  await change(from, to);
  let y;
  const over = (z) => z.turns.length > 0 && z.turns.every((t) => t.outcome) && !z.running;
  if (UPDATES) {
    const goes = to === NEW && !STAYS_CUT.has(V.stable);
    await until(async () => (y = await turnsOf(id, text)).turns.length === (goes ? 2 : 1) && over(y), 60_000);
    // (one turn more than there should be has time to begin)
    await sleep(3000); y = await turnsOf(id, text);
    const [cut, next] = y.turns;
    ok(/^(interrupted|error)$/.test(cut?.outcome) && cut.by === "host" && cut.why === "upgrade" && !cut.reply, "…the update cuts it off, and the chat says so", y);
    if (goes) ok(y.turns.length === 2 && y.goesOn.join() === `on-${cut.turn}` && next.of.join() === y.goesOn.join() && next.outcome === "completed" && next.reply.includes("stub reply to: ") && !y.running, "…and the host has it go on after it, once, to a reply of its own", y);
    else ok(y.turns.length === 1 && !y.goesOn.length && !y.running, to === NEW ? `…and after ${V.stable} it stays so: nothing begins by itself` : "…and going back it stays so: nothing begins by itself", y);
  } else {
    await until(async () => over(y = await turnsOf(id, text)));
    await sleep(3000); y = await turnsOf(id, text);
    const [cut] = y.turns;
    ok(y.turns.length === 1 && /^(interrupted|error)$/.test(cut.outcome) && cut.by === "host" && cut.why === "stopped" && !cut.reply && !y.running, "…it's cut off by the host's stop, once, and not run again", y);
  }
  console.log("     how it went:", plain(JSON.stringify(y)));
  ok(y?.times === 1, "…the person's message there once", y);
}

try {
  await start(OLD);
  const make = async (title, handle) => { const id = (await call("chat.create", { agent: "claude", title })).conversation.id; await call("messages.set", { conversation: id, handle, tags: ["work"] }); return id; };
  A = await make("Ospreys", "osprey"); B = await make("Herons", "heron");
  await talk(A, "m1", "count roses"); await talk(B, "m2", "count tulips");
  writeFileSync(join(home, "kiln.log"), "a\n");
  await use(A, "send_message", { to: "heron", text: "letter-one" });
  await use(A, "memory_write", { kind: "fact", description: "Numbats sleep at noon", body: "Seen twice." });
  thread = /t[0-9a-f]{10}/.exec(await use(A, "board_post", { title: "The quokka suite is slow", text: "Who knows why?", kind: "question" }))?.[0];
  await use(B, "board_reply", { thread, text: "It takes nine minutes." });
  await use(A, "watch", { kind: "time", in_minutes: 600, note: "look at the kiln" });
  await use(A, "watch", { kind: "file", path: join(home, "kiln.log"), note: "kiln.log" });
  await use(A, "ask_person", { question: "Blue or green?" });
  await use(B, "sensor_propose", { kind: "script", title: "count files", purpose: "to see", language: "sh", script: "echo 3", schedule: { kind: "interval", minutes: 60 } });
  await sleep(2500); await first();
  await download();
  await midTurn(OLD, NEW, B, "m3", "count larks");
  await sleep(2500); await first();
  await talk(A, "m4", "count lilies"); await talk(B, "m5", "count asters");
  await use(A, "send_message", { to: "heron", text: "letter-two" });
  await use(A, "memory_write", { kind: "fact", description: "Wombats dig at dusk", body: "Seen." });
  await use(A, "board_post", { title: "The kiln is hot", text: "Mind it." });
  await use(B, "watch", { kind: "time", in_minutes: 700, note: "look at the oven" });
  await use(B, "ask_person", { question: "Red or grey?" });
  C = (await call("chat.create", { agent: "claude", title: "Plovers" })).conversation.id;
  await talk(C, "m6", "count daisies");
  await sleep(2500);
  await midTurn(NEW, OLD, C, "m7", "count wrens");
  await sleep(2500); await first(); await second();
  await talk(A, "m8", "count poppies"); await talk(C, "m9", "count violets"); await talk(B, "m10", "count crocuses");
  await use(B, "send_message", { to: "osprey", text: "letter-three" });
  await sleep(2500);
  await download(); await change(OLD, NEW);
  await sleep(2500); await first(); await second();
  await has("what stable wrote in between", async () => (await said(A)) + (await said(C)), "count poppies", "count violets", "letter-three");
  await count("…its message once", A, "letter-three");
  await talk(A, "m11", "count irises");
  if (!INSTALLED) await stop();
  files("at the end");
} catch (e) { ok(false, "it went through to the end", plain(e.stack).slice(0, 600)); console.log(plain(log).slice(-800)); }
finally {
  // (its service isn't among what the kit ends, and an install that stopped half-way may have made it)
  if (INSTALLED) { const r = [join(dir, "bin/current"), OLD.cmd[0]].map((exe) => existsSync(exe) && host(["uninstall", "--name", "sagebrush-host-trial"], exe)).find((x) => x && x.code === 0); ok(r, "uninstalled", "its service may still be there"); }
}
done();
