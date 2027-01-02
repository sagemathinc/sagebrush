// `sagebrush host` assembled (host/src/main.ts): the transport, the device and conversation verbs, the conversations
// on the drivers, and the agents' tool endpoint, in one process; the pairing link (its pairing in the fragment only);
// and the subscription each turn runs on (agents/accounts.ts: the pool, sticky, a limited one left for another).
//   bun host/test/test-host.mjs
// ci: checks.1 order=57 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNTS, accountChoice } from "../src/agents/accounts.ts";
import { CLAUDE_CHOICES, codexCatalog, modelChoices } from "../src/agents/models.ts";
import { startHost } from "../src/main.ts";
import { adminCall } from "../src/release/ask.ts";
import { readPending, writePending } from "../src/release/upgrade.ts";
import { VERSION } from "../src/release/version.ts";
import { ERR } from "../src/protocol.ts";
import { writeState } from "../src/state-file.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";
// (the host's own: not among those the OS hands to outgoing connections, one of which may have it while a host restarts)
import { choosePort } from "../src/link/port.ts";

const { ok, done } = check("host");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");

// ================= the model choices: an empty Codex catalog isn't kept (Codex installed after the first ask)
{
  let bin = join(home, "no-codex-here");
  const choices = modelChoices({ codexBin: () => bin });
  ok((await choices.get()).codex.models.length === 0, "no Codex yet: no Codex models");
  bin = join(STUBS, "codex");
  ok((await choices.get()).codex.models.map((m) => m.slug).join() === "gpt-stub,gpt-stub-mini", "Codex installed later: its catalog is read on the next ask, without a restart");
}

// ================= the subscriptions
{
  const dir = join(home, "acct");
  const none = accountChoice(join(home, "acct-none"));
  const meta = (id, agent = "claude") => ({ id, agent, title: "", created: 0, updated: 0, log: 1, session: "", started: false });
  ok(none.account(meta("aaaaaaaaaaaaaaaa")).id === "default", "no subscriptions listed: the program's own default sign-in");
  mkdirSync(dir, { recursive: true });
  writeState(join(dir, "accounts.json"), ACCOUNTS, { accounts: [{ id: "work", agent: "claude", configDir: "/tmp/cw" }, { id: "home", agent: "claude", configDir: "/tmp/ch" }, { id: "gpt", agent: "codex" }] });
  // (each program says it's signed in with a plan: a conversation moves only to a sign-in known to be a subscription)
  const plans = { statusAsync: async () => ({ signedIn: true }) }, A = accountChoice(dir, () => {}, { programs: plans });
  const first = A.account(meta("aaaaaaaaaaaaaaaa"));
  ok(["work", "home"].includes(first.id) && first.configDir?.startsWith("/tmp/c"), "a Claude conversation: one of the Claude subscriptions, with its config folder", first);
  ok(A.account(meta("aaaaaaaaaaaaaaaa")).id === first.id, "the next turn: the same one (sticky)");
  ok(A.account(meta("bbbbbbbbbbbbbbbb", "codex")).id === "gpt", "a Codex conversation: a Codex subscription");
  A.limited(meta("aaaaaaaaaaaaaaaa"));
  ok(A.account(meta("aaaaaaaaaaaaaaaa")).id === first.id, "its turn ended limited, the programs not heard yet: it stays");
  await sleep(0);
  const moved = A.account(meta("aaaaaaaaaaaaaaaa"));
  ok(moved.id !== first.id && ["work", "home"].includes(moved.id), "…the other one known to be a subscription: the next turn moves to it", moved);
  A.limited(meta("aaaaaaaaaaaaaaaa"));
  ok(["work", "home"].includes(A.account(meta("aaaaaaaaaaaaaaaa")).id), "both limited: it keeps one (the turn says why), never none");
  const refused = (accounts) => { const d = join(home, `bad-${Math.random().toString(36).slice(2)}`); mkdirSync(d); writeFileSync(join(d, "accounts.json"), JSON.stringify({ v: 1, data: { accounts } })); try { accountChoice(d); return null; } catch (x) { return x; } };
  ok(/twice/.test(refused([{ id: "x", agent: "claude" }, { id: "x", agent: "claude" }])?.message ?? ""), "an id listed twice for one program: the file is refused");
  ok(refused([{ id: "../x", agent: "claude" }]) && refused([{ id: "x", agent: "gemini" }]) && refused([{ id: "x", agent: "claude", configDir: "" }]), "an id with odd characters, an unknown program, an empty config folder: refused");
}

// ================= the models a client may choose
{
  ok(codexCatalog("not json").length === 0 && codexCatalog("{}").length === 0 && codexCatalog(JSON.stringify({ models: "x" })).length === 0, "Codex's catalog: output that isn't a catalog gives no models (its default only)");
  const many = codexCatalog(JSON.stringify({ models: Array.from({ length: 60 }, (_, i) => ({ slug: `m${i}`, visibility: "list", priority: i })) }));
  ok(many.length === 40 && many[0].slug === "m0", "…at most 40 models, by priority");
  ok(codexCatalog(JSON.stringify({ models: [{ slug: "-m", visibility: "list" }, { slug: "ok", visibility: "list", display_name: "x".repeat(200) }] })).map((m) => `${m.slug}:${m.name.length}`).join() === "ok:60", "…a slug that could be read as a flag left out; names cut to 60 characters");
}

// ================= the host, in this process
{
  const H = startHost({ dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "0.1.0-dev", keys: { active: "", recovery: "" }, channel: "dev", service: false }, log: () => {} });
  const p = H.pairingLink();
  const u = new URL(p.link);
  ok(u.origin === "https://sagebrush.space" && u.pathname === "/agents/" && u.search === "" && new URLSearchParams(u.hash.slice(1)).get("pair") === p.code && new URLSearchParams(u.hash.slice(1)).get("host") === H.transport.keys.id, "the pairing link: the page, with the pairing in the fragment only (never the query)", p.link);
  ok(H.tools.names().includes("ask_person") && H.endpoint.url.startsWith("http://127.0.0.1:"), "the agents' tools: ask_person, on a loopback endpoint");
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client, reply } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: p.code });
  ok(reply?.result?.paired === "new", "a browser pairs with the link's code", reply);
  const cr = await client.call("chat.create", { agent: "claude", title: "first" });
  const id = cr.result?.conversation?.id;
  ok(/^[a-z2-7]{16}$/.test(id ?? ""), "chat.create works on the assembled host", cr);
  ok(/called test-host\b/.test(H.chats.claude.o.system(id)) && H.chats.claude.o.system(id).includes("test-host:~/"), "its agents are told the computer's name and how its files are named");
  await client.call("chat.send", { conversation: id, id: "m1", text: "hello host" });
  ok(await until(() => client.notes.some((n) => n.method === "chat.event" && n.params.event.params.event?.type === "turn_finished"), 15_000), "a turn runs on the stub agent, its events notified to the client");
  ok(client.notes.some((n) => n.method === "chat.event" && n.params.event.params.event?.text === "stub reply to: hello host"), "…with the reply");
  // (the agent's own tool, through the host's endpoint, for its conversation)
  const r = await H.tools.call(id, "ask_person", { question: "Shall I go on?" });
  ok(/^Asked \(q1\)/.test(r.text) && await until(() => client.notes.some((n) => n.method === "chat.event" && n.params.event.method === "chat.ask")), "ask_person: the question reaches the client as a chat.event");
  // (what a client may choose per conversation: the Claude models and levels, Codex's catalog from the program itself)
  const models = (await client.call("chat.models", {})).result;
  ok(models?.claude?.models?.map((m) => m.slug).join() === CLAUDE_CHOICES.map((m) => m.slug).join() && /^claude-opus-\d/.test(CLAUDE_CHOICES[0].slug) && models.claude.models.every((m) => /\d$/.test(m.name)) && models.claude.efforts.includes("high"), "chat.models: the Claude models by exact version, and Claude Code's thinking levels", models);
  ok(models?.codex?.models?.map((m) => m.slug).join() === "gpt-stub,gpt-stub-mini" && models.codex.models[0].isDefault === true, "…and Codex's own catalog (its listed models, by priority; a hidden one and one that isn't a plain option left out)", models?.codex);
  ok(models?.codex?.models?.[0]?.efforts?.join() === "medium", "…each Codex model with its levels, a level that isn't a plain option left out");
  const list = await client.call("chat.list", {});
  ok(list.result?.chats?.[0]?.asking === "Shall I go on?", "…and chat.list shows the conversation waiting for the person");
  // (upgrades, from a paired device: the status, and an upgrade refused when the host isn't under a service)
  const hs = await client.call("host.status", {});
  ok(hs.result?.version === "0.1.0-dev" && hs.result?.service === false && hs.result?.installed === false, "host.status: the version, not under a service, not installed", hs);
  ok(hs.result?.turns === 0 && (await client.call("host.check", {})).result?.version === "0.1.0-dev", "…how many turns run; host.check answers the same, at once", hs);
  const hu = await client.call("host.upgrade", { when: "now" });
  ok(hu.result?.ok === false && /service/.test(hu.result?.error), "host.upgrade not under a service: refused, saying why", hu);
  ok((await client.call("host.upgrade", { when: "soon" })).error?.code === -32602, "host.upgrade: when is idle or now");
  H.chats.paused = "the host is restarting";
  let sp = await client.call("chat.send", { conversation: id, id: "m2", text: "during an upgrade" });
  ok(sp.result?.state === "queued" && !H.chats.isRunning(id), "while the host drains for an upgrade, chat.send is taken, and waits (test-update-waits.mjs)", sp);
  H.chats.refuses = true;
  sp = await client.call("chat.send", { conversation: id, id: "m3", text: "during a rollback" });
  ok(sp.error?.code === ERR.NOT_ALLOWED && /restarting/.test(sp.error.message), "…and while it drains to go back to an older version, refused, saying why", sp);
  H.chats.paused = null;
  H.stop();
  ok(await until(async () => { try { await fetch(`${H.endpoint.url}/tools/list`, { method: "POST" }); return false; } catch { return true; } }, 5000), "stop(): the tool endpoint is closed");
}

// ================= another computer asks its relay to be this host (a stand-in relay): a page is told, and the status has it
{
  let ask = null;
  const relay = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { open(ws) { ws.send(JSON.stringify({ t: "challenge", nonce: "n" })); }, message(ws, m) { if (JSON.parse(String(m)).t === "register") { ws.send(JSON.stringify({ t: "ok", id: H.transport.keys.id })); ask = () => ws.send(JSON.stringify({ t: "there", q: "q" })); } } } });
  const H = startHost({ dir: join(home, "two-state"), name: "two", work: join(home, "two-work"), port: 0, relay: { url: `ws://127.0.0.1:${relay.port}` }, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "0.1.0-dev", keys: { active: "", recovery: "" }, channel: "dev", service: false }, log: () => {} });
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  const before = (await client.call("host.status", {})).result;
  const up = await until(() => H.transport.link.up && ask);
  ask?.();
  const told = await until(() => client.notes.some((n) => n.method === "host.status" && n.params.twice === true));
  ok(before?.version === "0.1.0-dev" && !("twice" in before) && up && told && (await client.call("host.status", {})).result?.twice === true, "another computer asks to run as this host: an open page is told at once, and host.status says so", client.notes.filter((n) => n.method === "host.status"));
  H.stop(); relay.stop(true);
}

// ================= review round 1 (the assembled host): history across subscriptions, switching programs, reported
// limits, account ids, programs below their minimum, the pool's file failing, a failed start
{
  const finished = (L) => L.after(0, 1e9).filter((e) => e.method === "turn.event" && e.params.event.type === "turn_finished");
  const textsOf = (L) => L.after(0, 1e9).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text);
  const dir = join(home, "r1"), cfgA = join(home, "r1-cfgA"), cfgB = join(home, "r1-cfgB"), cx = join(home, "r1-codex");
  mkdirSync(dir, { recursive: true });
  writeState(join(dir, "accounts.json"), ACCOUNTS, { accounts: [{ id: "a", agent: "claude", configDir: cfgA }, { id: "b", agent: "claude", configDir: cfgB }, { id: "gpt", agent: "codex", configDir: cx }] });
  // (Codex's only subscription starts limited)
  writeFileSync(join(dir, "pool-codex.json"), JSON.stringify({ v: 1, data: { members: [{ id: "gpt", limited_until: Date.now() + 3_600_000, limited_by: "five_hour" }], samples: [] } }));
  const H = startHost({ dir, name: "r1", work: join(home, "r1-work"), origins: [], site: "https://sagebrush.space", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
  const c = H.chats.create("claude", "subscriptions"), L = H.chats.get(c.id);
  H.chats.send(c.id, { id: "m1", text: "hello" });
  ok(await until(() => finished(L).length === 1), "(a turn on the first subscription)");
  H.chats.send(c.id, { id: "m2", text: "limit me" });
  ok(await until(() => finished(L).length === 2), "(a turn its subscription limits)");
  const pool = JSON.parse(readFileSync(join(dir, "pool-claude.json"), "utf8")).data.members;
  const lim = pool.find((m) => m.limited_until);
  ok(lim?.five_hour?.resets_at === 1800000000 && lim.limited_by === "five_hour" && lim.limited_until > Date.now() + 6 * 86_400_000, "the limit Claude Code reported is kept: its own window and reset, not a guessed five hours", lim);
  H.chats.send(c.id, { id: "m3", text: "continue" });
  ok(await until(() => finished(L).length === 3), "(the next turn, on the other subscription)");
  ok(finished(L).at(-1).params.event.outcome === "completed" && /^stub reply to: \nThe person had written:\n> limit me\n[\s\S]*\ncontinue$/.test(textsOf(L).at(-1)), "on the other subscription the conversation resumes (its transcript kept and put back), told of what the limit cut short", [textsOf(L).at(-1), ...L.after(0, 1e9).filter((e) => e.params.event?.type === "turn_error").map((e) => e.params.event.message)]);
  ok(existsSync(join(dir, "chats", c.id, "agent", "claude-transcript.jsonl")), "…the transcript kept in the conversation's own folder");
  // (switched to the other program while its only subscription is limited: a turn starts there, never a stranded one)
  H.chats.set(c.id, { agent: "codex" });
  let r = null; try { r = H.chats.send(c.id, { id: "m4", text: "on codex now" }); } catch (e) { r = e.message; }
  ok(r === "started" && await until(() => finished(L).length === 4), "switched to Codex, whose subscription is limited: the turn starts (and says why if it can't), never an error", r);
  ok(textsOf(L).includes("codex reply to: on codex now"), "…and runs on Codex's subscription, never the Claude one it had");
  // (that Codex turn: its rollout kept, and the usage Codex reported in its pool)
  ok(existsSync(join(dir, "chats", c.id, "agent", "codex-rollout.jsonl")) && existsSync(join(dir, "chats", c.id, "agent", "codex-rollout.rel")), "a Codex turn: its rollout kept in the conversation's folder");
  const cpool = existsSync(join(dir, "pool-codex.json")) ? JSON.parse(readFileSync(join(dir, "pool-codex.json"), "utf8")).data.members : [];
  ok(cpool.find((m) => m.id === "gpt")?.five_hour?.utilization === 0.42, "…and the usage Codex reported is in its pool", cpool);
  // (the pool's file can't be written: a limited turn still ends, and the queued message runs)
  rmSync(join(dir, "pool-claude.json"), { force: true }); mkdirSync(join(dir, "pool-claude.json"));
  const q = H.chats.create("claude", "pool unwritable"), Q = H.chats.get(q.id);
  H.chats.send(q.id, { id: "q1", text: "slow limit again" });
  await sleep(300);
  ok(H.chats.send(q.id, { id: "q2", text: "queued after" }) === "queued", "(a message queued behind a limited turn)");
  ok(await until(() => textsOf(Q).some((x) => x.startsWith("stub reply to: queued after\n") && x.split("> slow limit again").length === 2)), "the pool's file can't be written: the limited turn ends, and the queued message still runs, with the request that got no answer");
  H.stop();
  // (account ids that aren't strings: the file is refused)
  const bad = (accounts) => { const d = join(home, `r1bad-${Math.random().toString(36).slice(2)}`); mkdirSync(d); writeFileSync(join(d, "accounts.json"), JSON.stringify({ v: 1, data: { accounts } })); try { accountChoice(d); return null; } catch (x) { return x; } };
  ok(bad([{ agent: "claude" }]) && bad([{ id: 23, agent: "claude" }]), "an account with no id, or a number for one: the file is refused");
  // (only a program the host checked: one on the PATH below its minimum is never run; the turn says so)
  const old = join(home, "r1-old");
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, "claude"), `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "2.1.100 (Claude Code)"; exit 0; fi\nexec ${join(STUBS, "claude")} "$@"\n`, { mode: 0o755 });
  const runsBefore = readFileSync(process.env.STUB_LOG, "utf8").split("\n").filter((l) => l.includes('"argv":["-p"')).length;
  const H2 = startHost({ dir: join(home, "r1-old-state"), name: "old", work: join(home, "r1-work"), origins: [], site: "https://sagebrush.space", programs: { which: (n) => (n === "claude" ? join(old, "claude") : null), platform: "none-none" }, log: () => {} });
  const o = H2.chats.create("claude", "old"), O = H2.chats.get(o.id);
  H2.chats.send(o.id, { id: "o1", text: "hello" });
  ok(await until(() => finished(O).length === 1), "(a turn with only an old Claude Code on the PATH)");
  const said = O.after(0, 1e9).find((e) => e.params.event?.type === "model_prep" && e.params.event.state === "failed")?.params.event.text ?? "";
  const runsAfter = readFileSync(process.env.STUB_LOG, "utf8").split("\n").filter((l) => l.includes('"argv":["-p"')).length;
  ok(said === "Couldn't install Claude Code: there's none for this kind of computer (none-none)" && runsAfter === runsBefore, "only an old Claude Code on the PATH: never run; the pinned one is needed, and the turn says that there's none for this kind of host", said);
  H2.stop();
  // (a start that fails after the tool endpoint is up: nothing is left listening, and the process can exit)
  const sdir = join(home, "r1-fail");
  mkdirSync(sdir, { recursive: true }); writeFileSync(join(sdir, "chats"), "a file where the chats folder goes");
  const main = new URL("../src/main.ts", import.meta.url).pathname;
  const p = spawnTracked(process.execPath, ["-e", `const { startHost } = await import(${JSON.stringify(main)}); try { startHost({ dir: ${JSON.stringify(sdir)}, name: "x", work: ${JSON.stringify(join(home, "r1-work"))}, origins: [], site: "https://sagebrush.space", log: () => {} }); console.log("started"); } catch (e) { console.log("failed:", e.code ?? e.message); }`], { stdio: ["ignore", "pipe", "pipe"] });
  let pout = ""; p.stdout.on("data", (d) => { pout += d; });
  ok(await until(() => p.exitCode !== null, 4000) && /failed/.test(pout), "a start that fails after the tool endpoint is up: it throws, and nothing is left running (the process exits)", [pout, p.exitCode]);
  if (p.exitCode === null) p.kill("SIGKILL");
}

// ================= the command line
{
  const p = spawnTracked(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, "run", "--dir", join(home, "cli"), "--work", join(home, "cliwork"), "--port", "0", "--origin", "http://localhost:9", "--name", "cli host"], { env: { ...process.env, SB_CLAUDE: join(STUBS, "claude"), SB_CODEX: join(STUBS, "codex"), SB_RELAY_TOKEN: "never-on-argv" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  p.stdout.on("data", (d) => { out += d; });
  ok(await until(() => /#[^ \n]*pair=/.test(out), 15_000) && !/\?[^ \n]*pair=/.test(out), "`sagebrush host` prints the pairing link, its pairing in the fragment", out);
  ok(/loopback port \d+/.test(out), "…and the loopback port");
  ok(!existsSync(join(home, "cli", "drive", "own-room")), "…and no room is kept back for its own writes: that is off");
  p.kill("SIGTERM");
  ok(await until(() => p.exitCode !== null, 5000) && p.exitCode === 0, "SIGTERM: it stops cleanly", p.exitCode);
}
// ================= under its service: no link in the log, and a taken port is waited for
{
  const dir = join(home, "svc");
  const start = (args, env = {}) => {
    const p = spawnTracked(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, "run", "--dir", dir, "--work", join(home, "cliwork"), ...args], { env: { ...process.env, SB_CLAUDE: join(STUBS, "claude"), SB_CODEX: join(STUBS, "codex"), SB_HOST_SERVICE: "1", SB_TRIAL_SECONDS: "8", ...env }, stdio: ["ignore", "pipe", "pipe"] });
    const r = { p, out: "" };
    p.stdout.on("data", (d) => { r.out += d; }); p.stderr.on("data", (d) => { r.out += d; });
    return r;
  };
  const stop = async (r) => { r.p.kill("SIGTERM"); await until(() => r.p.exitCode !== null, 5000); return r.p.exitCode; };
  const P = choosePort(), sq = Bun.listen({ hostname: "127.0.0.1", port: P, socket: { data() {} } });
  mkdirSync(dir, { recursive: true });
  writePending(dir, { from: "0.0.1", to: VERSION, attempts: 0, at: Date.now() });
  let r = start(["--port", String(P)]);
  const s = await until(async () => { const x = await adminCall(dir, "status"); return x?.waiting && x; }, 15_000);
  await sleep(4000);
  ok(s?.waiting?.port === P && /is taken/.test(s.waiting.why) && r.p.exitCode === null && r.out.split("is taken").length === 2 && !/#pair=/.test(r.out), "its port taken, under the service: the host stays, says so once, and answers the command line", { s, out: r.out });
  ok(readPending(dir)?.attempts === 0, "…and its start isn't counted against a new version", readPending(dir));
  sq.stop(true);
  const up = await until(async () => { const x = await adminCall(dir, "status"); return x && !x.waiting && x; }, 15_000);
  ok(up?.port === P && up.pid === r.p.pid && await until(() => !readPending(dir), 10_000), "the port free again: the same process starts, on it, and is healthy once it has stayed up", up);
  ok(/is running/.test(r.out) && !/#pair=/.test(r.out) && / pair /.test(r.out), "under the service no pairing link is in the log: it names the command that makes one", r.out);
  ok(await stop(r) === 0 && !existsSync(join(dir, "state", "admin.json")), "SIGTERM: it stops cleanly");
  r = start(["--port", String(P)], { SB_HOST_SERVICE: "" });
  ok(await until(() => /#pair=/.test(r.out), 15_000), "in a terminal it prints a link");
  await stop(r);
  if (process.getuid?.() !== 0) {
    // (a port this user can't have, and one that can't be kept: the same waiting.  Where the port may be had, as in most
    //  containers, the child lets go of it: left listening, it never ended, and this test with it)
    const low = Bun.spawnSync([process.execPath, "-e", "try { Bun.listen({ hostname: '127.0.0.1', port: 1, socket: { data() {} } }).stop(true); } catch (e) { process.stdout.write(String(e.code)); }"], { timeout: 15_000 }).stdout.toString();
    if (low === "EACCES") {
      r = start(["--port", "1"]);
      ok(await until(async () => /EACCES/.test((await adminCall(dir, "status"))?.waiting?.why ?? ""), 15_000) && r.p.exitCode === null, "a port this user may not listen on: waits, saying so", r.out);
      await stop(r);
    } else console.log(`     (left out: a port this user may not listen on; port 1 is ${low || "allowed"} here)`);
    const Q = choosePort(), pf = join(dir, "state", "loopback-port.json");
    rmSync(pf); mkdirSync(pf); writeFileSync(join(pf, "x"), "");
    // (a port given is given at the next start too: it's no reason not to start. One the host chose would be another one then)
    r = start(["--port", String(Q)]);
    ok(await until(async () => (await adminCall(dir, "status"))?.port === Q, 15_000) && r.out.split("couldn't write down port").length === 2, "a port given that can't be written down (a full disk): the host is up on it, and says so once", r.out);
    await stop(r);
    rmSync(pf, { recursive: true });
    chmodSync(join(dir, "state"), 0o500);
    r = start([]);
    ok(await until(() => /couldn't keep the loopback port/.test(r.out), 15_000) && !/is running/.test(r.out), "one the host chose, which can't be kept: it isn't up on it, and waits", r.out);
    chmodSync(join(dir, "state"), 0o700);
    ok(await until(() => /is running/.test(r.out), 15_000) && JSON.parse(readFileSync(pf, "utf8")).data.port > 0, "…until it can", r.out);
    await stop(r);
  }
}
// ================= the loopback port: chosen at the first start, then kept
{
  const dir = join(home, "ports"), runs = [];
  const start = (...args) => {
    const p = spawnTracked(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, "run", "--dir", dir, "--work", join(home, "cliwork"), ...args], { env: { ...process.env, SB_CLAUDE: join(STUBS, "claude"), SB_CODEX: join(STUBS, "codex"), SB_HOST_SERVICE: "" }, stdio: ["ignore", "pipe", "pipe"] });
    const r = { p, out: "" };
    p.stdout.on("data", (d) => { r.out += d; }); p.stderr.on("data", (d) => { r.out += d; });
    runs.push(r);
    return r;
  };
  const portOf = async (r) => { await until(() => /#pair=\S+\n/.test(r.out) || r.p.exitCode !== null, 15_000); return Number(/loopback port (\d+)/.exec(r.out)?.[1]); };
  const stop = async (r) => { r.p.kill("SIGTERM"); await until(() => r.p.exitCode !== null, 5000); };
  const kept = () => JSON.parse(readFileSync(join(dir, "state", "loopback-port.json"), "utf8")).data.port;
  let r = start();
  const P = await portOf(r);
  ok(P > 0 && kept() === P, "a first start with no --port: a port chosen, and kept", { P, out: r.out });
  const second = start();
  ok(await until(() => second.p.exitCode !== null, 15_000) && second.p.exitCode === 1 && second.out.includes(`port ${P} on 127.0.0.1 is taken`) && second.out.includes(`process ${r.p.pid}`) && !/#pair=/.test(second.out), "a second host on the same folder: the port is taken, said with who has it; it doesn't start on another", second.out);
  await stop(r);
  r = start();
  ok(await portOf(r) === P, "started again: the same port", r.out);
  await stop(r);
  let Q = P;
  while (Q === P) Q = choosePort();
  r = start("--port", String(Q));
  ok(await portOf(r) === Q && kept() === Q, "--port wins, and is kept…", r.out);
  await stop(r);
  r = start();
  ok(await portOf(r) === Q, "…by the next start without it", r.out);
  await stop(r);
  r = start("--port", "0");
  const any = await portOf(r);
  ok(any > 0 && any !== Q && kept() === Q, "--port 0 (tests): any port, this time only", any);
  await stop(r);
  writeFileSync(join(dir, "state", "loopback-port.json"), "not json");
  r = start();
  ok(await until(() => r.p.exitCode !== null, 15_000) && r.p.exitCode === 1 && /loopback-port\.json/.test(r.out) && readFileSync(join(dir, "state", "loopback-port.json"), "utf8") === "not json", "a port file it can't read: it says so and doesn't start (never another port quietly)", r.out);
}

// ================= started by hand, and asked for a link before its own is there: a script does both
{
  const { createServer } = await import("node:net"), quiet = createServer(() => {}); // (a relay that says nothing: it's waited for)
  await new Promise((r) => quiet.listen(0, "127.0.0.1", r));
  const run = (name) => { const dir = join(home, name), p = spawnTracked(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, "run", "--dir", dir, "--work", join(home, "cliwork"), "--port", "0", "--relay", `ws://127.0.0.1:${quiet.address().port}`], { stdio: ["ignore", "pipe", "pipe"] }), r = { dir, p, out: "" }; for (const s of [p.stdout, p.stderr]) s.on("data", (b) => { r.out += b; }); return r; };
  const a = run("by-script"), b = run("by-person"), link = (await until(() => adminCall(a.dir, "pair").catch(() => null), 20_000))?.link;
  const early = /#\S*pair=/.test(a.out);
  await until(() => [a, b].every((r) => /For another link/.test(r.out)), 20_000);
  ok(!early && !/#\S*pair=/.test(a.out) && /#\S*pair=/.test(b.out), "started by hand: its own link only where none was asked for meanwhile, as it would end that one", [early, a.out.replace(/pair=\w+/g, "pair=…"), b.out.replace(/pair=\w+/g, "pair=…")]);
  const q = new URLSearchParams(link.split("#")[1]), port = Number(/loopback port (\d+)/.exec(a.out)[1]);
  const { reply, client } = await pairedClient({ url: `ws://127.0.0.1:${port}/sagebrush`, hostId: q.get("host"), hostKey: new Uint8Array(Buffer.from(q.get("key"), "base64url")), device: newDevice() }, { code: q.get("pair") });
  ok(!!reply?.result, "…and the one that was asked for pairs", reply?.error); client?.close?.();
  for (const r of [a, b]) r.p.kill("SIGTERM"); await until(() => [a, b].every((r) => r.p.exitCode !== null), 10_000); quiet.close();
}
done();
