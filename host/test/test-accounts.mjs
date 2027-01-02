// The host's Claude Code and Codex sign-ins (host/src/agents/accounts.ts, verbs/accounts.ts), on the assembled host and
// over the real transport: listed, added, signed out, removed; what a turn then runs on; and that no answer, message or
// log line has a credential, a folder or a program's output.
//   bun host/test/test-accounts.mjs
// ci: checks.1 order=76 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ACCOUNTS, accountChoice } from "../src/agents/accounts.ts";
import { startHost } from "../src/main.ts";
import { ERR } from "../src/protocol.ts";
import { agentPrograms } from "../src/agents/programs.ts";
import { ownEntries } from "../src/release/own.ts";
import { readState, writeState } from "../src/state-file.ts";
import { VerbTable } from "../src/verbs.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

// (a key or another service in whoever runs this: the host then goes by none of what a sign-in's use is, agents/programs.ts)
for (const k of Object.keys(process.env)) if (/^(ANTHROPIC_|CLAUDE_CODE_(USE_|OAUTH_TOKEN))/.test(k)) delete process.env[k];

const { ok, done } = check("accounts");
// (a step that never comes back ends the program with nothing left to do: that's a failure, not a pass)
process.exitCode = 1;
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
writeFileSync(process.env.STUB_LOG, "");
// (stand-ins on the PATH: signed in where the sign-in's folder has a file "secret"; what they print has the secret in it)
const bin = join(home, "bin"), defaults = join(home, "defaults");
mkdirSync(bin); mkdirSync(defaults);
// (the computer's own Claude Code folder: a stand-in for ~/.claude)
process.env.CLAUDE_CONFIG_DIR = join(defaults, "claude");
const SECRET = "sk-canary-0123456789abcdef";
const program = (name, dirVar, status, out) => writeFileSync(join(bin, name), `#!/bin/sh
D="\${${dirVar}:-${defaults}/${name}}"
if [ "$1 $2" = "${status}" ]; then
  echo ${name} >> "${home}/asked"
  [ -e "${home}/hold-status" ] && while [ -e "${home}/hold-status" ]; do sleep 0.05; done
  if [ -e "$D/secret" ]; then ${out}; exit 0; fi
  ${name === "claude" ? `echo '{"loggedIn":false}'` : `echo "Not logged in"`}; exit 1
fi
if [ "$1 $2" = "auth logout" ] || [ "$1" = "logout" ]; then
  echo "logout $D" >> "${home}/logouts"
  while [ -e "${home}/hold-logout" ]; do sleep 0.05; done
  [ -e "${home}/fail-logout" ] && { echo "$(cat "$D/secret")" >&2; exit 1; }
  rm -f "$D/secret"; exit 0
fi
exec ${join(STUBS, name)} "$@"
`, { mode: 0o755 });
program("claude", "CLAUDE_CONFIG_DIR", "auth status", `echo "{\\"loggedIn\\":true,\\"email\\":\\"$(cat "$D/email" 2>/dev/null || echo person@example.com)\\",\\"subscriptionType\\":\\"$(cat "$D/plan" 2>/dev/null || echo max)\\",\\"token\\":\\"$(cat "$D/secret")\\",\\"configDirectory\\":\\"$D\\"$([ -e "$D/key" ] && echo ',\"authMethod\":\"api_key\"')}"`);
program("codex", "CODEX_HOME", "login status", `echo "API key configured - $(cat "$D/secret")"`);
for (const k of ["claude", "codex"]) { mkdirSync(join(defaults, k)); writeFileSync(join(defaults, k, "secret"), SECRET); }

const dir = join(home, "state"), logs = [], answers = [];
const programs = { which: (n) => join(bin, n), platform: "none-none" };
const start = (more = {}) => startHost({ dir, name: "acct", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", programs, log: (s) => logs.push(s), ...more });
const H = start();
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
const call = async (m, p) => { const r = await client.call(m, p); answers.push(r); return r; };
const listed = async (agent) => (await call("accounts.list", {})).result?.agents?.find((a) => a.agent === agent);
const file = () => readState(join(dir, "accounts.json"), ACCOUNTS).accounts;
const folderOf = (agent, id) => file().find((a) => a.agent === agent && a.id === id)?.configDir;
const signInAt = (d) => writeFileSync(join(d, "secret"), SECRET);
const completed = (L) => L.after(0, 1e9).filter((e) => e.params.event?.type === "turn_finished").every((e) => e.params.event.outcome === "completed");
const finished = (L) => L.after(0, 1e9).filter((e) => e.params.event?.type === "turn_finished").length;
const ranOn = () => readFileSync(process.env.STUB_LOG, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.argv?.includes("-p")).map((x) => x.env.CLAUDE_CONFIG_DIR);
const OWN = join(defaults, "claude");

// ---- all of a host's window at once (host.facts), the programs asked behind it
{
  const facts = async () => { const t = Date.now(), r = (await call("host.facts", {})).result; return { ms: Date.now() - t, claude: r?.agents?.find((a) => a.agent === "claude"), r }; }, told = () => client.notes.filter((n) => n.method === "accounts.changed").length;
  writeFileSync(join(home, "hold-status"), "");
  const f0 = await facts();
  ok(f0.ms < 1000 && f0.r?.agents.length === 2 && f0.claude.asking === true && f0.r.devices.length === 1 && f0.r.devices[0].current === true, "a host just started: answers at once, saying what it hasn't heard yet; with the paired browsers, the caller's own marked", f0);
  const other = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  await other.client.call("device.leave", {}); await other.client.closed;
  const f01 = await facts();
  ok(f01.r.devices.length === 1 && f01.r.left?.length === 1 && f01.r.left[0].left > 0, "…and those that signed out, as they're listed apart", f01.r);
  rmSync(join(home, "hold-status"));
  ok(await until(() => told() > 0), "…the clients are told once the programs have said");
  await until(() => told() > 1, 1000);
  const f1 = await facts(), own = f1.claude.accounts[0];
  ok(f1.claude.installed && !f1.claude.asking && own.signedIn && own.who === "person@example.com, max" && !own.asking && own.key.length === 16, "…and then it has them", f1.claude);
  const n1 = told();
  rmSync(join(defaults, "claude", "secret")); writeFileSync(join(home, "hold-status"), "");
  await new Promise((r) => setTimeout(r, 5200));
  const f2 = await facts();
  ok(f2.ms < 1000 && f2.claude.accounts[0].signedIn && told() === n1, "signed out behind its back, the programs slow: as last heard, at once", f2);
  rmSync(join(home, "hold-status"));
  ok(await until(() => told() > n1) && (await facts()).claude.accounts[0].signedIn === false, "…asked again behind that: the clients are told, and it's put right");
  writeFileSync(join(defaults, "claude", "secret"), SECRET); await H.accounts.refresh("claude", "default");
  await new Promise((r) => setTimeout(r, 300)); const n2 = told(); await new Promise((r) => setTimeout(r, 5200)); await facts(); await new Promise((r) => setTimeout(r, 1000));
  ok(told() === n2, "asked again and nothing is otherwise: no one is told", [n2, told()]);
}

// ---- as it is on a new host
let l = await call("accounts.list", {});
ok(JSON.stringify(l.result?.agents, (k, v) => (k === "key" ? undefined : v)) === JSON.stringify([
  { agent: "claude", name: "Claude Code", installed: true, managed: true, ways: ["claudeai", "console", "sso"], accounts: [{ id: "default", signedIn: true, who: "person@example.com, max", removable: false, inUse: false, usage: {} }] },
  { agent: "codex", name: "Codex", installed: true, managed: true, accounts: [{ id: "default", signedIn: true, who: "an API key", removable: false, inUse: false, usage: {} }] },
]), "a new host: each program's own sign-in on this computer, and who as, in words of the host's", l);
ok(!existsSync(join(dir, "accounts.json")), "…listing writes nothing");
// (how much of it is used, as its program says: the clients are told once, and only when what they show is otherwise)
{
  const told = () => client.notes.filter((n) => n.method === "accounts.used").length, n = told(), at = Math.floor(Date.now() / 1000) + 7200;
  const say = (type, u) => H.accounts.report("claude", "default", { rateLimitType: type, utilization: u, resetsAt: at });
  say("five_hour", 0.42); say("seven_day", 0.07);
  ok(await until(() => told() > n), "how much of a sign-in is used was reported: the clients are told");
  const u = (await call("host.facts", {})).result.agents[0].accounts[0].usage, u2 = (await listed("claude")).accounts[0].usage;
  ok(u.five.used === 0.42 && u.five.resets === at * 1000 && u.week.used === 0.07 && Math.abs(u.at - Date.now()) < 60_000 && JSON.stringify(u2) === JSON.stringify(u), "…and both answers have it: each window, its reset, and when that was heard", [u, u2]);
  await new Promise((r) => setTimeout(r, 1500)); const n2 = told(); say("five_hour", 0.421); await new Promise((r) => setTimeout(r, 1200));
  ok(n2 === n + 1 && told() === n2, "told once for the two, and not for less than a percent", [n, n2, told()]);
  // (the notice has the numbers, for the sign-in they're of; and a page asks for all again only at accounts.changed, so
  //  numbers that move start no program, however long ago those were asked)
  {
    const last = client.notes.filter((x) => x.method === "accounts.used").at(-1)?.params.accounts ?? [], own = (await listed("claude")).accounts[0];
    ok(last.length === 1 && last[0].agent === "claude" && last[0].id === "default" && last[0].key === own.key && last[0].usage.five.used === 0.42 && last[0].usage.week.used === 0.07 && Object.keys(last[0]).length === 4, "…with the numbers in what they're told, and whose they are", last);
    { const at100 = told(); say("five_hour", 0.996); await until(() => told() > at100, 1500); const a = client.notes.filter((x) => x.method === "accounts.used").at(-1)?.params.accounts[0].usage.five.used, n = told(); say("five_hour", 1); await until(() => told() > n, 1500);
      ok(a === 0.996 && told() === n + 1 && client.notes.at(-1).params.accounts?.[0].usage.five.used === 1, "from 99.6% to all of it is a change (99% and 100%): told", [a, told() - n]); say("five_hour", 0.421); await until(() => told() > n + 1, 1500); }
    const starts = () => readFileSync(join(home, "asked"), "utf8").split("\n").length - 1, changed = () => client.notes.filter((x) => x.method === "accounts.changed").length;
    await new Promise((r) => setTimeout(r, 5200));
    let heard = changed(); const s0 = starts(), c0 = heard, t0 = told();
    for (const u of [0.5, 0.6, 0.7]) {
      say("five_hour", u); await until(() => told() + changed() > t0 + c0, 1500); await new Promise((r) => setTimeout(r, 700));
      if (changed() > heard) { heard = changed(); await call("host.facts", {}); await new Promise((r) => setTimeout(r, 700)); }
    }
    ok(told() === t0 + 3 && changed() === c0 && starts() === s0, "a number moves three times, long after the programs were asked: told three times, and no program is started", [told() - t0, changed() - c0, starts() - s0]);
    await call("host.facts", {}); ok(await until(() => starts() > s0), "(…and one who asks for all of it does have them asked)", starts() - s0);
    await new Promise((r) => setTimeout(r, 700));
  }
  await H.accounts.signOut("claude", "default"); ok(JSON.stringify((await listed("claude")).accounts[0].usage) === "{}", "signed out: whoever signs in next has their own");
  writeFileSync(join(defaults, "claude", "secret"), SECRET); await H.accounts.refresh("claude", "default");
}

// ---- a turn on the default, then one added
const c = H.chats.create("claude", "one"), L = H.chats.get(c.id);
H.chats.send(c.id, { id: "m1", text: "hello" });
ok(await until(() => finished(L) === 1) && ranOn().at(-1) === OWN, "a turn runs on the computer's own sign-in");
const a1 = await call("accounts.add", { agent: "claude", name: "Müller Lab / Work!" });
ok(/^m-ller-lab-work$/.test(a1.result?.id ?? ""), "added: an id made from the name", a1);
const d1 = folderOf("claude", "m-ller-lab-work");
ok(JSON.stringify(file().map((a) => a.id)) === '["default","m-ller-lab-work"]' && !file()[0].configDir, "the first one added lists the computer's own too, so it stays in use", file());
ok(/^claude-[0-9a-f]{16}$/.test(basename(d1)) && (statSync(d1).mode & 0o777) === 0o700 && (statSync(join(dir, "accounts")).mode & 0o777) === 0o700, "its folder: the host's own name for it, private to this user", d1);
ok(await until(() => client.notes.some((n) => n.method === "accounts.changed" && JSON.stringify(n.params) === "{}")), "clients are told that something changed, and nothing of what");
const two = await listed("claude");
ok(two?.accounts.length === 2 && two.accounts[1].signedIn === false && two.accounts[1].removable && !two.accounts[0].removable, "listed: not signed in yet, and only the added one can be removed", two);
for (let i = 0; i < 4; i++) { const x = H.chats.create("claude", `n${i}`); H.chats.send(x.id, { id: "m", text: "hello" }); await until(() => finished(H.chats.get(x.id)) === 1); }
ok(ranOn().every((x) => x === OWN), "one that isn't signed in is never picked for a turn", ranOn());

// ---- signing in: what a terminal on the host runs
const s = H.accounts.signIn("claude", "m-ller-lab-work");
ok(JSON.stringify(s) === JSON.stringify({ argv: [join(bin, "claude"), "auth", "login", "--claudeai"], env: { CLAUDE_CONFIG_DIR: d1 } }), "signIn: the program's own sign-in, with that sign-in's folder", s);
ok(JSON.stringify(H.accounts.signIn("claude", "default").env) === "{}" && H.accounts.signIn("claude", "nope") === null && JSON.stringify(H.accounts.signIn("codex", "default")) === JSON.stringify({ argv: [join(bin, "codex"), "login", "--device-auth"], env: {} }), "…the computer's own without one, and none for a sign-in that isn't there");
{
  const way = (w, k = "claude") => H.accounts.signIn(k, "default", w)?.argv.slice(1).join(" ") ?? null;
  ok([way("claudeai"), way("console"), way("sso")].join() === "auth login --claudeai,auth login --console,auth login --sso", "…by each of Claude Code's own ways, if the person chose one", [way("claudeai"), way("console"), way("sso")]);
  ok(way("email") === null && way("claudeai --email x") === null && way("") === null && way("console", "codex") === null, "…a way it doesn't have: nothing is run");
  const l = (await client.call("accounts.list", {})).result.agents;
  ok(l.find((a) => a.agent === "claude").ways?.join() === "claudeai,console,sso" && !("ways" in l.find((a) => a.agent === "codex")), "…and the list says which there are", l.map((a) => a.ways));
}
signInAt(d1);
const told = client.notes.filter((n) => n.method === "accounts.changed").length;
await H.accounts.refresh("claude", "m-ller-lab-work");
ok(await until(() => client.notes.filter((n) => n.method === "accounts.changed").length > told) && (await listed("claude")).accounts[1].signedIn, "once its terminal ended: known at once, and the clients told");

/** What a call names: the sign-in as the list has it now. */
const chosen = async (agent, id) => ({ agent, id, key: (await listed(agent)).accounts.find((a) => a.id === id)?.key ?? "0".repeat(16) });
// ---- sign out: its limits forgotten, its processes ended, refused while a turn runs on it
H.accounts.limited({ ...L.meta });
H.chats.send(c.id, { id: "m2", text: "hello again" });
ok(await until(() => finished(L) === 2) && ranOn().at(-1) === d1, "the default stays: with a second sign-in added both are used, the first until it is limited, then the other", ranOn());
const subs = () => L.after(0, 1e9).filter((e) => e.params.event?.type === "turn_usage").map((e) => e.params.event.subscription);
const moved = () => L.after(0, 1e9).filter((e) => e.method === "chat.notice" && /limit.*m-ller-lab-work/.test(e.params.text));
const snapshot = subs().at(-1);
ok(!subs()[0] && snapshot?.id === "m-ller-lab-work" && moved().length === 1 && !JSON.stringify(L.after(0, 1e9)).includes("person@example.com"), "only a multi-sign-in turn records its subscription, with one limit notice and no address");
ok(H.chats.claude.running(c.id), "(its process stays, for the next turn)");
H.chats.send(c.id, { id: "m3", text: "slow work" });
let r = await call("accounts.signout", await chosen("claude", "m-ller-lab-work"));
ok((await listed("claude")).accounts[1].chats?.includes(c.id), "the sign-in lists the chat running on it");
ok(r.error?.code === ERR.NOT_ALLOWED && /in use/.test(r.error.message) && existsSync(join(d1, "secret")) && (await listed("claude")).accounts[1].inUse, "signing out while a turn runs on it: refused, and nothing done", r);
r = await call("accounts.remove", await chosen("claude", "m-ller-lab-work"));
ok(r.error?.code === ERR.NOT_ALLOWED && existsSync(join(d1, "secret")), "…removing it too", r);
await until(() => finished(L) === 3);
writeFileSync(join(home, "fail-logout"), "");
r = await call("accounts.remove", await chosen("claude", "m-ller-lab-work"));
ok(r.error && /couldn't sign/.test(r.error.message) && existsSync(join(d1, "secret")) && file().length === 2, "the program can't sign out: said, nothing removed", r);
rmSync(join(home, "fail-logout"));
H.accounts.report("claude", "m-ller-lab-work", { status: "rejected" });
H.chats.send(c.id, { id: "m4", text: "hello" }); await until(() => finished(L) === 4);
ok(H.chats.claude.running(c.id) && ranOn().at(-1) === d1, "(the chat's idle process is on it)");
r = await call("accounts.signout", await chosen("claude", "m-ller-lab-work"));
ok(r.result?.signedOut === true && !existsSync(join(d1, "secret")) && existsSync(d1), "signed out with the program's own sign-out; its folder stays", r);
ok(!H.chats.claude.running(c.id), "…and the process that still had it in memory is ended");
const member = JSON.parse(readFileSync(join(dir, "pool-claude.json"), "utf8")).data.members.find((m) => m.id === "m-ller-lab-work");
ok(snapshot?.identity && (await call("accounts.who", { identity: snapshot.identity })).result?.who === "person@example.com, max" && moved().length === 1, "after sign-out the paired browser can still identify the turn, with no repeated notice");
ok(member && !member.limited_until, "…its limits are forgotten: whoever signs in there next has their own", member);

// ---- a turn that starts while the program signs out
signInAt(d1); await H.accounts.refresh("claude", "m-ller-lab-work");
writeFileSync(join(home, "hold-logout"), "");
const before = readFileSync(join(home, "logouts"), "utf8").split("\n").length;
const removing = call("accounts.remove", await chosen("claude", "m-ller-lab-work"));
await until(() => readFileSync(join(home, "logouts"), "utf8").split("\n").length > before);
H.chats.send(c.id, { id: "m5", text: "hello" }); await until(() => finished(L) === 5);
ok(completed(L), "every turn of a chat that moved between sign-ins went through, its history with it");
ok(ranOn().at(-1) === OWN, "while it's being removed, a turn runs on another", ranOn().at(-1));
ok(H.accounts.signIn("claude", "m-ller-lab-work") === null, "…and nobody can sign in to it");
rmSync(join(home, "hold-logout"));
r = await removing;
ok(r.result?.removed === true && !existsSync(d1) && !file().some((a) => a.id === "m-ller-lab-work"), "removed: signed out, off the list, its folder deleted", r);
ok((await call("accounts.who", { identity: snapshot.identity })).result?.who === "person@example.com, max", "…its name still known, as the computer's own sign-in had turns under the same one");
ok(JSON.stringify((await listed("claude")).accounts.map((a) => a.id)) === '["default"]' && existsSync(join(defaults, "claude", "secret")), "the computer's own sign-in is as it was");
await call("accounts.add", { agent: "codex", name: "twice" });
const both = await chosen("codex", "twice"), twice = await Promise.all([1, 2].map(() => call("accounts.remove", both)));
ok(twice.filter((x) => x.result?.removed).length === 1 && twice.filter((x) => /there's no/.test(x.error?.message ?? "")).length === 1, "removed twice at once: once, and the other is told it's gone", twice);
const a2 = await call("accounts.add", { agent: "claude", name: "Müller Lab / Work!" });
{
  const key = (await listed("claude")).accounts[1].key, was = two.accounts[1].key;
  const [x, y] = [await call("accounts.remove", { agent: "claude", id: a2.result.id, key: was }), await call("accounts.signout", { agent: "claude", id: a2.result.id, key: was })];
  ok(/^[0-9a-f]{16}$/.test(key) && key !== was && [x, y].every((z) => z.error?.code === ERR.NOT_ALLOWED && /another sign-in now/.test(z.error.message)) && (await listed("claude")).accounts.length === 2, "one added under a removed one's name isn't it: what was chosen before is refused", [key, was, x, y]);
  ok((await call("accounts.signout", { agent: "claude", id: a2.result.id, key })).result?.signedOut === true, "…chosen again, it's done");
}
ok(a2.result?.id === "m-ller-lab-work" && folderOf("claude", "m-ller-lab-work") !== d1, "the same name again: a new folder, never the old one's");

// ---- names, and what's refused
ok((await call("accounts.add", { agent: "claude", name: "Müller Lab / Work!" })).result?.id === "m-ller-lab-work-2", "a name taken gets the next number");
ok((await call("accounts.add", { agent: "claude", name: "default" })).result?.id === "default-2" && (await call("accounts.add", { agent: "codex", name: "../../etc" })).result?.id === "etc" && (await call("accounts.add", { agent: "codex", name: "実験室" })).result?.id === "codex", "never the default's name, never a path, and a name with none of a-z still gets one");
for (const [what, m, p] of [["an unknown program", "accounts.add", { agent: "gemini" }], ["a folder in the call", "accounts.add", { agent: "claude", configDir: "/tmp/x" }], ["a name that isn't text", "accounts.add", { agent: "claude", name: 7 }], ["an environment", "accounts.signout", { agent: "claude", id: "default", env: {} }], ["no id", "accounts.remove", { agent: "claude" }], ["no key", "accounts.remove", { agent: "claude", id: "m-ller-lab-work" }], ["no key", "accounts.signout", { agent: "claude", id: "m-ller-lab-work" }], ["a field on the list", "accounts.list", { all: true }]]) {
  r = await call(m, p);
  ok(r.error?.code === ERR.BAD_PARAMS, `refused: ${what}`, r);
}
r = await call("accounts.remove", await chosen("claude", "default"));
ok(r.error?.code === ERR.NOT_ALLOWED && /wasn't added here/.test(r.error.message) && existsSync(join(defaults, "claude", "secret")), "the computer's own can't be removed", r);
r = await call("accounts.signout", await chosen("claude", "nope"));
ok(r.error?.code === ERR.NOT_ALLOWED, "one that isn't there: said", r);
{
  const t = new VerbTable(), { registerAccountVerbs } = await import("../src/verbs/accounts.ts");
  registerAccountVerbs(t, H.accounts);
  const replies = await Promise.all(t.names().map((n) => t.call(n, {}, { peer: { kind: "host", id: "x" }, protocol: 1, signal: new AbortController().signal })));
  ok(t.names().length === 7 && replies.every((x) => x.error?.code === ERR.NOT_ALLOWED), "a peer host can call none of them");
  ok(!H.tools.names().some((n) => /account|sign/.test(n)), "no agent has a tool for them");
  const c0 = (await call("accounts.choice", {})).result, c1 = (await call("accounts.choice", { move: true })).result, bad = await call("accounts.choice", { move: "yes" }), more = await call("accounts.choice", { all: true });
  ok(c0?.ask === true && c0.move === false && c1?.ask === true && c1.move === true && bad.error && more.error, "how much is used is asked and no chat moves while its own has room, unless the person chooses otherwise", [c0, c1, bad, more]);
  ok(JSON.parse(readFileSync(join(dir, "subscriptions.json"), "utf8")).data.move === true && (await call("accounts.choice", { move: false })).result?.move === false, "…kept in a file");
  ok(ownEntries(dir).other.length === 0, "uninstalling knows the folders as the host's own", ownEntries(dir).other);
}

// ---- whether turns are paid by the piece (only then a number of turns holds: chats/turn-rate.ts)
{
  const A = accountChoice(join(home, "subs"), () => {}, { programs: H.programs }), on = (agent, id = "c") => A.byThePiece({ id, agent });
  const first = [on("claude"), on("codex")]; await until(() => on("codex"), 5000).catch(() => {});
  ok(!first[0] && !first[1] && !on("claude") && on("codex") && !on("open"), "not known: no; asked then, and Codex by an API key is, Claude with a plan isn't", [first, on("claude"), on("codex")]);
}
// ---- only a folder the host made is ever deleted
{
  const mine = join(home, "mine"); mkdirSync(mine); writeFileSync(join(mine, "thesis.txt"), "x");
  const d = join(home, "fs"), root = join(d, "accounts"), named = join(root, `claude-${"a".repeat(16)}`), odd = join(root, "claude-mine"), deep = join(root, `claude-${"b".repeat(16)}`, "in");
  mkdirSync(odd, { recursive: true }); mkdirSync(deep, { recursive: true }); symlinkSync(mine, named);
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, { id: "hand", agent: "claude", configDir: mine }, { id: "odd", agent: "claude", configDir: odd }, { id: "deep", agent: "claude", configDir: deep }, { id: "up", agent: "claude", configDir: join(root, "..", "accounts", "..", "..", "mine") }, { id: "link", agent: "claude", configDir: named }] });
  const A = accountChoice(d, () => {}, { programs: H.programs });
  const why = async (id) => { try { await A.remove("claude", id); return "removed"; } catch (e) { return e.message; } };
  for (const id of ["hand", "odd", "deep", "up"]) ok(/wasn't added here/.test(await why(id)), `a folder the host didn't make (${id}): can't be removed`);
  ok(await why("link") === "removed" && existsSync(join(mine, "thesis.txt")) && lstatSync(named).isSymbolicLink(), "a link in its place: off the list, what it leads to untouched");
  // (the names kept for past turns: with a sign-in go those only it had, not another's, nor one kept before it was written whose it was)
  const [a, b, c, d0] = ["a", "b", "c", "d"].map((x) => x.repeat(32)), kept = () => readState(join(d, "accounts.json"), ACCOUNTS);
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, { id: "gone", agent: "claude", configDir: join(root, `claude-${"e".repeat(16)}`) }],
    identities: { [a]: "one@example.com", [b]: "both@example.com", [c]: "own@example.com", [d0]: "old@example.com" }, signIns: { [a]: ["claude/gone"], [b]: ["claude/gone", "claude/default"], [c]: ["claude/default"] } });
  const N = accountChoice(d, () => {}, { programs: H.programs });
  ok(N.who(a) === "one@example.com", "(a name kept for a past turn is there while its sign-in is)");
  await N.remove("claude", "gone");
  ok(N.who(a) === undefined && !/one@/.test(readFileSync(join(d, "accounts.json"), "utf8")), "a sign-in removed: the name only it had is forgotten, in the file too", kept());
  ok([b, c, d0].every((x) => N.who(x)) && JSON.stringify(kept().signIns) === JSON.stringify({ [b]: ["claude/default"], [c]: ["claude/default"] }), "…and no other's", kept());
  // (the same name's form isn't enough: a folder of that form someone made by hand, with their notes in it)
  const d3 = join(home, "fs3"), theirs = join(d3, "accounts", `claude-${"c".repeat(16)}`), linked = join(home, "linked"); mkdirSync(theirs, { recursive: true }); mkdirSync(linked);
  writeFileSync(join(theirs, "notes.txt"), "x"); signInAt(linked); symlinkSync(linked, join(d3, "accounts", `claude-${"d".repeat(16)}`));
  const gone = join(d3, "accounts", `claude-${"e".repeat(16)}`);
  writeState(join(d3, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, { id: "theirs", agent: "claude", configDir: theirs }, { id: "linked", agent: "claude", configDir: join(d3, "accounts", `claude-${"d".repeat(16)}`) }, { id: "gone", agent: "claude", configDir: gone }] });
  const C = accountChoice(d3, () => {}, { programs: H.programs });
  const madeHere = (await C.add("claude", "made")).id, made = C.accounts().find((x) => x.id === madeHere).configDir;
  const o3 = ownEntries(d3);
  ok(o3.other.includes(theirs) && o3.own.includes(made) && !o3.own.includes(join(d3, "accounts")) && !o3.own.includes(theirs), "uninstalling: only the folders the host made are its own, never one that has just the form of their names", o3);
  const rem = Object.fromEntries((await C.list())[0].accounts.map((x) => [x.id, x.removable]));
  ok(!rem.default && !rem.theirs && rem.linked && rem.gone && rem.made, "…nor can such a one be removed; one replaced or deleted can be, to be rid of the entry", rem);
  const w3 = async (f) => { try { await f(); return "done"; } catch (e) { return e.message; } };
  ok(/wasn't added here/.test(await w3(() => C.remove("claude", "theirs"))) && existsSync(join(theirs, "notes.txt")), "…and removing it is refused, the notes there still");
  ok(/isn't the one Sagebrush made/.test(await w3(() => C.signOut("claude", "linked"))) && C.signIn("claude", "linked") === null && (await w3(() => C.remove("claude", "linked"))) === "done" && existsSync(join(linked, "secret")), "a link in its place: the program is never run on what it leads to, to sign out or in; removing takes it off the list");
  writeFileSync(join(theirs, ".sagebrush-host-account"), "something else\n");
  ok(!ownEntries(d3).own.includes(theirs) && /wasn't added here/.test(await w3(() => C.remove("claude", "theirs"))), "…a file of that name that says something else changes nothing");
  // (the whole folder of them a link elsewhere, with one the host made in it)
  const d4 = join(home, "fs4"); mkdirSync(d4); symlinkSync(join(d3, "accounts"), join(d4, "accounts"));
  ok(!ownEntries(d4).own.some((x) => x.startsWith(join(d4, "accounts"))), "uninstalling follows no link to find sign-ins' folders", ownEntries(d4));
  {
    const f = join(d3, "accounts.json"), l = C.accounts(), dir5 = join(home, "fs5"); mkdirSync(dir5);
    const E = accountChoice(dir5, () => {}, { programs: H.programs }); await E.add("claude", "x"); signInAt(E.accounts()[1].configDir);
    writeState(join(dir5, "accounts.json"), ACCOUNTS, { accounts: [...E.accounts(), { ...E.accounts()[1], id: "again" }] });
    const F = accountChoice(dir5, () => {}, { programs: H.programs }), at5 = F.accounts()[1].configDir;
    await F.remove("claude", "again");
    ok(existsSync(join(at5, "secret")) && F.accounts().length === 2 && l.length && existsSync(f), "another entry of the same folder goes on with it: the one removed only leaves the list");
    chmodSync(join(dir5, "accounts"), 0o500);
    const left = await F.remove("claude", "x"); chmodSync(join(dir5, "accounts"), 0o700);
    ok(left.folderLeft === true && existsSync(at5) && !existsSync(join(at5, "secret")) && F.accounts().length === 1, "its folder can't be deleted: signed out and off the list, and it says the folder is left", left);
  }
  ok(C.signIn("claude", "gone") !== null && readdirSync(gone).length === 1 && (await w3(() => C.remove("claude", "gone"))) === "done" && !existsSync(gone), "a folder that was deleted is made again as the host's, so it can still be removed");
  // (the folder for sign-ins itself a link)
  const d2 = join(home, "fs2"), away = join(home, "away"); mkdirSync(d2); mkdirSync(away); symlinkSync(away, join(d2, "accounts"));
  const B = accountChoice(d2, () => {}, { programs: H.programs });
  let m = ""; try { await B.add("claude", "x"); } catch (e) { m = e.message; }
  ok(/isn't a folder of its own/.test(m) && readdirSync(away).length === 0 && !existsSync(join(d2, "accounts.json")), "the folder for sign-ins is a link elsewhere: nothing is added there", m);
}

// ---- the list can't be written: nothing half done
{
  const d = join(home, "ro"); mkdirSync(d);
  const A = accountChoice(d, () => {}, { programs: H.programs });
  await A.add("claude", "one");
  const was = readFileSync(join(d, "accounts.json"), "utf8"), n = readdirSync(join(d, "accounts")).length;
  ok(JSON.parse(was).data.accounts.map((a) => a.id).join() === "default,one", "the first write already has both: no moment has the new one alone");
  renameSync(join(d, "accounts.json"), join(d, "kept")); mkdirSync(join(d, "accounts.json"));
  let m = ""; try { await A.add("claude", "two"); } catch (e) { m = e.message; }
  ok(m && A.accounts().length === 2 && readdirSync(join(d, "accounts")).length === n, "an add that can't be written: not in the list, and no folder left", m);
  const t = new VerbTable(), { registerAccountVerbs } = await import("../src/verbs/accounts.ts"), lines = [];
  registerAccountVerbs(t, A, (x) => lines.push(x));
  const x = await t.call("accounts.add", { agent: "claude" }, { peer: { kind: "browser", id: "x" }, protocol: 1, signal: new AbortController().signal });
  ok(x.error?.code === ERR.INTERNAL && !JSON.stringify([x, lines]).includes(home), "…and the client is told so without the folder's name, which isn't in the log either", [x, lines]);
}

// ---- changes asked at once, and the most there can be
{
  const d = join(home, "many"); mkdirSync(d);
  const A = accountChoice(d, () => {}, { programs: H.programs });
  const rs = await Promise.allSettled(Array.from({ length: 40 }, () => A.add("codex", "lab")));
  ok(rs.filter((x) => x.status === "fulfilled").length === 31 && A.accounts().length === 32 && new Set(A.accounts().map((a) => a.id)).size === 32 && readdirSync(join(d, "accounts")).length === 31, "forty at once: 32 kept in all, each with its own id and folder, the rest refused", rs.filter((x) => x.status === "fulfilled").length);
  ok(readState(join(d, "accounts.json"), ACCOUNTS).accounts.length === 32, "…and the file reads back");
}

// ---- a turn never waits for a program that's slow to say
{
  writeFileSync(join(home, "hold-status"), "");
  const d = join(home, "slow"); mkdirSync(d);
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, { id: "b", agent: "claude", configDir: join(home, "slow-b") }] });
  const t0 = Date.now(), A = accountChoice(d, () => {}, { programs: H.programs });
  const acc = A.account({ id: "aaaaaaaaaaaaaaaa", agent: "claude" });
  ok(["default", "b"].includes(acc.id) && Date.now() - t0 < 1000, "the program is slow to say who's signed in: a turn gets a sign-in at once", Date.now() - t0);
  rmSync(join(home, "hold-status"));
  ok(await until(() => A.account({ id: "bbbbbbbbbbbbbbbb", agent: "claude" }).id === "default"), "…and once it says that one isn't, the next turns use the other");
}

// ---- a program given as the host started, and one that isn't installed
{
  const G = start({ dir: join(home, "given"), given: { claude: join(bin, "claude") }, programs: { which: () => null, platform: "none-none" } });
  const g = await G.accounts.list();
  ok(g[0].managed === false && g[1].installed === false && G.accounts.signIn("claude", "default") === null && G.accounts.signIn("codex", "default") === null, "a program given to the host isn't the host's to sign in or out; one that isn't there is said not to be", g);
  const whys = []; for (const k of ["claude", "codex"]) for (const f of [() => G.accounts.add(k, "x"), () => G.accounts.signOut(k, "default")]) try { await f(); } catch (e) { whys.push(e.message); }
  ok(whys.length === 4 && whys.filter((x) => /isn't Sagebrush's to change/.test(x)).length === 2 && whys.filter((x) => /isn't installed/.test(x)).length === 2 && !existsSync(join(home, "given", "accounts")), "…and changing either is refused", whys);
  G.stop();
}

// ---- both out of turns for now: still never the one being signed out, nor one that isn't signed in
{
  const d = join(home, "limits"), b = join(home, "limits-b"); mkdirSync(d); mkdirSync(b); signInAt(b);
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, { id: "b", agent: "claude", configDir: b }] });
  const A = accountChoice(d, () => {}, { programs: H.programs }), m = { id: "aaaaaaaaaaaaaaaa", agent: "claude" };
  await A.list();
  A.account(m); A.limited(m);
  ok(A.account(m).id === "b", "(the chat moved to the other)");
  A.report("claude", "b", { status: "rejected" });
  rmSync(join(b, "secret")); await A.refresh("claude", "b");
  ok(A.account(m).id === "default", "both limited, and its own signed out: the chat leaves it for the one that is signed in", A.account(m));
}

// ---- how much is used is of the person signed in, not of the place they're signed in at
{
  const d = join(home, "whose"), b = join(home, "whose-b"), cx = join(home, "whose-cx"), at = Math.floor(Date.now() / 1000) + 90 * 3600; for (const x of [d, b, cx]) mkdirSync(x); signInAt(b); signInAt(cx);
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, { id: "b", agent: "claude", configDir: b }, { id: "cx", agent: "codex", configDir: cx }] });
  const told = [], open = () => accountChoice(d, () => {}, { programs: H.programs, used: (l) => told.push(...l) });
  let A = open(); await A.list();
  const week = async (agent = "claude", id = "b") => (await A.list()).find((x) => x.agent === agent).accounts.find((x) => x.id === id).usage.week?.used, as = (who) => writeFileSync(join(b, "email"), who), full = (agent = "claude", id = "b") => A.report(agent, id, { status: "rejected", rateLimitType: "seven_day", resetsAt: at });
  as("one@example.com"); await A.list(); full();
  writeFileSync(join(b, "plan"), "pro"); const plan = await week();
  rmSync(join(b, "secret")); await A.list(); signInAt(b); const back = await week();
  ok(plan === 1 && back === 1, "the same person with another plan, or signed out and in again: what they used stays", [plan, back]);
  rmSync(join(b, "secret")); await A.list(); as("two@example.com"); signInAt(b); told.length = 0;
  const two = await week(); await until(() => told.length, 2000);
  ok(two === undefined && JSON.stringify((await A.list())[0].accounts[1].usage) === "{}" && A.freeAt({ id: "x", agent: "claude" }) === null, "another person signs in there: nothing is known of theirs yet, and it's no longer limited", two);
  ok(told.length === 1 && told[0].id === "b" && JSON.stringify(told[0].usage) === "{}", "…and the clients are told", told);
  full(); as("three@example.com"); ok((await week()) === undefined, "…also when no one saw the sign-out between");
  full(); A = open(); await until(async () => (await week()) === 1, 2000); const kept = await week(); as("four@example.com"); A = open();
  ok(kept === 1 && (await week()) === undefined, "the host restarted: the same person's are kept, another's aren't", kept);
  ok(!/@example/.test(readFileSync(join(d, "pool-claude.json"), "utf8")), "…and the file of the numbers has no address in it");
  // (Codex doesn't say who: the numbers go with a sign-out, and with a sign-in made anew)
  full("codex", "cx"); const same = await week("codex", "cx"); rmSync(join(cx, "secret")); await A.list(); signInAt(cx); const after = await week("codex", "cx");
  full("codex", "cx"); await A.refresh("codex", "cx"); const anew = await week("codex", "cx");
  ok(same === 1 && after === undefined && anew === undefined, "a program that doesn't say who it is: gone once signed out, or signed in again", [same, after, anew]);
}

// ---- an API key is paid by the piece: a conversation is on one by the person's choice, or where there's nothing else
{
  const HOUR = 3_600_000, at = (h) => Math.floor((Date.now() + h * HOUR) / 1000), m = { id: "dddddddddddddddd", agent: "claude" };
  // (each of `kinds` a sign-in, by its first letter: "sub" or "key"; "out": not signed in)
  const of = async (name, kinds) => {
    const d = join(home, name), accounts = []; mkdirSync(d);
    for (const [id, kind] of Object.entries(kinds)) {
      const configDir = join(home, `${name}-${id}`); mkdirSync(configDir); if (kind !== "out") signInAt(configDir); if (kind === "key") writeFileSync(join(configDir, "key"), "");
      accounts.push({ id, agent: "claude", configDir });
    }
    writeState(join(d, "accounts.json"), ACCOUNTS, { accounts });
    return d;
  };
  const choice = (d) => accountChoice(d, () => {}, { programs: H.programs });
  const used = (A, id, type, u, h) => A.report("claude", id, { rateLimitType: type, utilization: u, resetsAt: at(h) });
  const full = (A, id, h) => A.report("claude", id, { status: "rejected", rateLimitType: "five_hour", resetsAt: at(h) });
  const inHours = (A) => (A.freeAt(m) - Date.now()) / HOUR, signOut = (name, id) => rmSync(join(home, `${name}-${id}`, "secret"));
  {
    const A = choice(await of("key-limit", { a: "sub", k: "key" })); await A.list();
    const first = A.account(m).id; used(A, "a", "five_hour", 0.95, 3); const nearly = A.account(m);
    full(A, "a", 3); const next = A.account(m), free = inHours(A), till = (A.usedUpTill(m) - Date.now()) / HOUR;
    ok(first === "a" && nearly.id === "a" && next.id === "a" && !next.limitedFrom && !next.nearlyFrom, "its subscription nearly used up, then at its limit, and beside it a key: it stays, and no move is said", [first, nearly, next]);
    ok(free > 2.9 && free < 3.01 && till > 2.9 && till < 3.01, "…and it can go on as its own resets, not at once", [free, till]);
  }
  {
    const A = choice(await of("key-three", { a: "sub", k: "key", b: "sub" })); await A.list();
    const first = A.account(m).id; full(A, first, 3); const other = first === "a" ? "b" : "a", next = A.account(m);
    ok(next.id === other && next.limitedFrom === first, "a second subscription beside the key: it goes on there", [first, next]);
    full(A, other, 2); const last = A.account(m).id, free = inHours(A);
    ok(last === other && free > 1.9 && free < 2.01, "…that one at its limit too: not on the key, and on as the first of them resets", [last, free]);
  }
  {
    const A = choice(await of("key-unknown", { a: "sub", k: "key" })), first = A.account(m).id; full(A, "a", 3); const next = A.account(m).id;
    ok(first === "a" && next === "a", "just started, nothing known of the other yet: not taken", [first, next]);
    await A.list(); ok(A.account(m).id === "a", "…nor once it's known to be a key");
  }
  {
    const B = choice(await of("sub-unknown", { a: "sub", b: "sub" })); B.account(m); full(B, "a", 3); const before = B.account(m).id; await B.list(); const after = B.account(m).id;
    ok(before === "a" && after === "b", "…and one that turns out to be a subscription: taken from then on", [before, after]);
  }
  {
    const A = choice(await of("key-first", { k: "key", a: "sub" })); await A.list(); const first = A.account(m).id; full(A, "a", 3); const late = A.account({ id: "eeeeeeeeeeeeeeee", agent: "claude" }).id;
    ok(first === "a" && late === "a", "a new conversation, none chosen for it: on the subscription, though the key comes first, and though it's used up", [first, late]);
  }
  {
    const d = await of("key-first-start", { k: "key", a: "sub" }); { const A = choice(d); await A.list(); used(A, "a", "seven_day", 0.9, 90); full(A, "a", 3); A.stop(); }
    const B = choice(d), first = B.account(m).id; ok(first === "a", "…also just started, by what the subscription said of its use before, and though it's used up", first);
  }
  {
    const A = choice(await of("key-out", { a: "sub", k: "key" })); await A.list(); const first = A.account(m).id; signOut("key-out", "a"); await A.refresh("claude", "a"); const next = A.account(m);
    ok(first === "a" && next.id === "a" && !next.signedOutFrom, "its own signed out, and only a key beside it: it stays, and no move is said", [first, next]);
  }
  {
    const A = choice(await of("key-leaving", { a: "sub", k: "key" })); await A.list(); const first = A.account(m).id, hold = join(home, "hold-logout"); writeFileSync(hold, ""); const out = A.signOut("claude", "a"); let why = "";
    await until(() => existsSync(join(home, "logouts")) && readFileSync(join(home, "logouts"), "utf8").includes("key-leaving-a")); try { why = A.account(m).id; } catch (e) { why = e.message; } finally { rmSync(hold); } await out;
    ok(first === "a" && /is being signed out here/.test(why), "…while it's being signed out: no turn, rather than one on the key", why);
  }
  {
    const A = choice(await of("key-none", { o: "out", k: "key" })); await A.list(); ok(A.account(m).id === "k", "a new one, and only a key is signed in: on the key");
  }
  {
    const A = choice(await of("key-key", { k: "key", l: "key" })); await A.list(); const first = A.account(m).id; full(A, first, 3); const next = A.account(m).id; signOut("key-key", first); await A.refresh("claude", first);
    ok(next === first && A.account(m).id === first, "from one key to another: not by itself, at a limit or signed out", [first, next]);
  }
  {
    const d = await of("key-chosen", { a: "sub", k: "key" }), A = choice(d); await A.list(); A.beginOn("claude", m.id, "k"); const first = A.account(m).id; full(A, "k", 3); const at3 = A.account(m).id; A.stop();
    const B = choice(d); await B.list(); const after = B.account(m).id;
    ok(first === "k" && at3 === "k" && after === "k", "on a key by choice: it stays there, at a limit and after a restart", [first, at3, after]);
  }
  {
    const d = await of("key-moved", { k: "key", a: "sub" }); { const A = choice(d); await A.list(); A.beginOn("claude", m.id, "k"); A.stop(); }
    const f = join(d, "chat-accounts.json"), j = JSON.parse(readFileSync(f, "utf8")); for (const c of (j.data ?? j).chats) delete c.chosen; writeFileSync(f, JSON.stringify(j));
    const B = choice(d); await B.list(); const back = B.account(m).id; ok(back === "a", "on a key that wasn't chosen for it: back on the subscription", back);
  }
  {
    // (as the conversation says it)
    const K = start({ dir: await of("key-said", { a: "sub", k: "key" }) }), x = K.chats.create("claude", "key"); await K.accounts.list();
    const turn = async () => { const n = finished(K.chats.get(x.id)); K.chats.send(x.id, { id: `k${n}`, text: "hello" }); await until(() => finished(K.chats.get(x.id)) > n); };
    await turn(); full(K.accounts, "a", 2); await turn(); const said = K.chats.get(x.id).after(0, 1e9).filter((e) => e.method === "chat.notice").map((e) => e.params.text);
    ok(said.length === 0 && K.accounts.account({ id: x.id, agent: "claude" }).id === "a", "…and the conversation says no switch", said); K.stop();
  }
}

// ---- nearly full isn't at its limit: what's left is used, and the person is told which of the two it was
{
  const HOUR = 3_600_000, at = (h) => Math.floor((Date.now() + h * HOUR) / 1000), m = { id: "bbbbbbbbbbbbbbbb", agent: "claude" };
  const of = async (name, two) => {
    const d = join(home, name), b = join(home, `${name}-b`); mkdirSync(d); mkdirSync(b); signInAt(b);
    writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, ...(two ? [{ id: "b", agent: "claude", configDir: b }] : [])] });
    return d;
  };
  const used = (A, id, type, u, h) => A.report("claude", id, { rateLimitType: type, utilization: u, resetsAt: at(h) });
  const full = (A, id, h) => A.report("claude", id, { status: "rejected", rateLimitType: "five_hour", resetsAt: at(h) });
  const inHours = (A) => (A.freeAt(m) - Date.now()) / HOUR;
  for (const [type, u] of [["five_hour", 0.92], ["seven_day", 0.985]]) {
    const A = accountChoice(await of(`nearly-${type}`, true), () => {}, { programs: H.programs }); await A.list();
    const first = A.account(m).id; used(A, "b", type, u, 4); full(A, "default", 3);
    const free = inHours(A), next = A.account(m);
    ok(first === "default" && free < 0.01 && next.id === "b" && next.limitedFrom === "default" && !next.nearlyFrom, `its own at its limit, the other at ${u * 100}% of its ${type === "five_hour" ? "5 hours" : "week"}: it goes on there at once`, [first, free, next]);
    ok(A.account(m).id === "b", "…and stays there");
    full(A, "b", 1); const both = inHours(A);
    ok(both > 0.9 && both < 1.01, "both at their limit: when the first of them ends", both);
  }
  {
    const A = accountChoice(await of("used-up-till", true), () => {}, { programs: H.programs }); await A.list(); const till = () => { const t = A.usedUpTill(m); return t && (t - Date.now()) / HOUR; };
    const none = till(); A.account(m); const fresh = till(); full(A, "b", 1); const other = till(); full(A, "default", 3); const both = till(); const C = accountChoice(await of("used-up-own", true), () => {}, { programs: H.programs }); await C.list(); C.account(m); full(C, "default", 3);
    ok(none === null && fresh === null && other === null && both > 0.9 && both < 1.01 && C.usedUpTill(m) === null, "used up till: only where no subscription it may run on takes a turn, and then till the first does", [none, fresh, other, both, C.usedUpTill(m)]);
  }
  {
    const A = accountChoice(await of("nearly-one", false), () => {}, { programs: H.programs }); await A.list();
    A.account(m); used(A, "default", "seven_day", 0.985, 90); full(A, "default", 2);
    const a = inHours(A); ok(a > 1.9 && a < 2.01, "the only one, its 5 hours used up and its week at 98.5%: on as the 5 hours reset, not the week", a);
    used(A, "default", "seven_day", 1, 90); const b = inHours(A);
    ok(b > 89 && b < 90.01, "…its week used up too: as the week resets", b);
  }
  {
    const A = accountChoice(await of("full-by-numbers", true), () => {}, { programs: H.programs }); await A.list();
    A.account(m); used(A, "default", "seven_day", 1, 50); used(A, "b", "seven_day", 1, 80);
    const a = inHours(A); ok(a > 49 && a < 50.01, "its own week all used, by the numbers alone, and the other's for longer: as its own resets", a);
    used(A, "b", "seven_day", 1, 20); const b = inHours(A); ok(b > 19 && b < 20.01, "…the other's for less: as that resets", b);
    const B = accountChoice(await of("full-by-numbers-one", false), () => {}, { programs: H.programs }); await B.list();
    B.account(m); used(B, "default", "five_hour", 1, 2); const c = inHours(B); ok(c > 1.9 && c < 2.01, "…the only one, its 5 hours all used: as they reset", c);
    used(B, "default", "five_hour", 0.4, 2); ok(B.freeAt(m) === null, "…refused with room in its windows: not known");
  }
  {
    const A = accountChoice(await of("nearly-none", true), () => {}, { programs: H.programs }); await A.list();
    const first = A.account(m).id; for (const id of ["default", "b"]) { used(A, id, "five_hour", 0.2, 3); used(A, id, "seven_day", 0.3, id === "b" ? 60 : 140); }
    const next = A.account(m), other = A.account({ id: "cccccccccccccccc", agent: "claude" });
    ok(first === "default" && next.id === "default" && !next.limitedFrom && !next.nearlyFrom && other.id === "b", "the other's week ends sooner, and neither is nearly full: a new conversation goes there, one that has its own stays", [first, next, other]);
  }
  {
    const K = start({ dir: await of("nearly-said", true) }), x = K.chats.create("claude", "nearly"); await K.accounts.list();
    const turn = async () => { const n = finished(K.chats.get(x.id)); K.chats.send(x.id, { id: `n${n}`, text: "hello" }); await until(() => finished(K.chats.get(x.id)) > n); };
    const said = () => K.chats.get(x.id).after(0, 1e9).filter((e) => e.method === "chat.notice").map((e) => e.params.text);
    await turn(); used(K.accounts, "default", "five_hour", 0.91, 3); used(K.accounts, "b", "five_hour", 0.1, 3); await turn();
    ok(said().length === 1 && said()[0] === "The computer's own sign-in is nearly full (91% of its 5 hours used). Switched to “b”.", "moved off one that's nearly full: said so, not that its limit was reached", said());
    full(K.accounts, "b", 2); await turn();
    ok(said().length === 2 && said()[1] === "The usage limit for “b” was reached. Switched to the computer's own sign-in.", "…and off one at its limit, to what's left of the first", said());
    await K.accounts.refresh("claude", "b"); K.accounts.report("claude", "b", { status: "allowed", rateLimitType: "five_hour", utilization: 0, resetsAt: at(5) });
    const own = join(defaults, "claude", "secret"), had = readFileSync(own, "utf8"); rmSync(own); await K.accounts.refresh("claude", "default");
    try { await turn(); await turn(); } finally { writeFileSync(own, had); }
    ok(said().length === 3 && said()[2] === "The computer's own sign-in is signed out. Switched to “b”.", "moved off one that was signed out: said so, once", said());
    K.stop();
  }
  {
    // (going back to before a refusal chooses the subscription too: what the next turn runs on)
    const K = start({ dir: await of("nearly-back", true) }), x = K.chats.create("claude", "back"); await K.accounts.list();
    const turn = async (text) => { const n = finished(K.chats.get(x.id)); K.chats.send(x.id, { id: `b${n}`, text }); await until(() => finished(K.chats.get(x.id)) > n && !K.chats.isRunning(x.id)); };
    // (helpers live in the program's own process: with one at work it isn't ended for a better subscription)
    { const D = K.chats.claude, h = []; for (const t of ["hello", "helpers 2", "hello again", "helpers 0"]) { await turn(t); h.push(D.holds(x.id)); }
      ok(D.running(x.id) && JSON.stringify(h) === "[false,true,true,false]", "helpers that still work in the background are work of its own, also after another turn; none left, or only what the program runs for itself: not", h); }
    const said = () => K.chats.get(x.id).after(0, 1e9).filter((e) => e.method === "chat.notice").map((e) => e.params.text);
    await turn("remember pear"); await turn("poison one"); used(K.accounts, "default", "five_hour", 0.91, 3); used(K.accounts, "b", "five_hour", 0.1, 3);
    const back = await K.chats.backTo(x.id, K.chats.list().find((c) => c.id === x.id).stopped.turn); await turn("hello");
    ok(back === true && said().length === 1 && said()[0] === "The computer's own sign-in is nearly full (91% of its 5 hours used). Switched to “b”.", "moved off one that's nearly full as its agent went back: said so, once", [back, said()]);
    K.stop();
  }
}

// ---- the computer's own, the only one: signing it out while a chat works on it
{
  const K = start({ dir: join(home, "own") }), x = K.chats.create("claude", "own");
  await K.programs.findAsync("claude");
  K.chats.send(x.id, { id: "m", text: "slow work" });
  let m = ""; try { await K.accounts.signOut("claude", "default"); } catch (e) { m = e.message; }
  ok(/in use/.test(m) && existsSync(join(defaults, "claude", "secret")), "the computer's own sign-in is in use too while a chat works on it", m);
  await until(() => finished(K.chats.get(x.id)) === 1);
  await K.accounts.signOut("claude", "default");
  ok(!existsSync(join(defaults, "claude", "secret")) && !K.chats.claude.running(x.id), "…then it's signed out, its idle process ended");
  K.stop();
}

// ---- one place, two names; a place that isn't a whole path; a conversation that changed programs
{
  const d = join(home, "same"), work = join(home, "elsewhere"); mkdirSync(d); mkdirSync(join(work, "rel"), { recursive: true }); signInAt(join(work, "rel"));
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "one", agent: "codex" }, { id: "two", agent: "codex" }, { id: "rel", agent: "claude", configDir: "rel" }] });
  let runs = true; const dropped = [];
  const A = accountChoice(d, () => {}, { programs: H.programs, work, running: () => runs, drop: (k, id) => dropped.push(id) }), chat = "aaaaaaaaaaaaaaaa";
  A.account({ id: chat, agent: "codex" });
  const uses = async (k) => (await A.list()).find((x) => x.agent === k).accounts.map((x) => x.inUse).join();
  let m = ""; try { await A.signOut("codex", "two"); } catch (e) { m = e.message; }
  ok((await uses("codex")) === "true,true" && /in use/.test(m) && existsSync(join(defaults, "codex", "secret")), "two entries of one folder are one sign-in: a turn on one uses the other", m);
  const acc = A.account({ id: chat, agent: "claude" });
  ok(acc.configDir === join(work, "rel") && (await uses("codex")) === "false,false" && (await uses("claude")) === "true", "a conversation switched to the other program: only what it runs on now is in use", acc);
  A.account({ id: chat, agent: "open" });
  ok((await uses("claude")) === "false", "…switched to an open model: none of them is");
  runs = false;
  await A.signOut("claude", "rel");
  ok(!existsSync(join(work, "rel", "secret")) && readFileSync(join(home, "logouts"), "utf8").trim().endsWith(`logout ${join(work, "rel")}`), "a folder that isn't a whole path is the one the turns use, for signing out too");
  writeFileSync(join(home, "fail-logout"), "");
  ok(await A.signOut("claude", "rel").then(() => true, () => false), "a program that fails to sign out, but says it is signed out: it is"); rmSync(join(home, "fail-logout"));
  await A.signOut("codex", "two");
  ok(dropped.slice(-2).sort().join() === "one,two" && (await A.list())[1].accounts.every((x) => !x.signedIn), "…signed out together, the processes of both ended");
  signInAt(join(defaults, "codex")); signInAt(join(defaults, "claude"));
}

// ---- on a host: a folder that isn't a whole path, Codex's processes, a conversation removed
{
  const d = join(home, "wired"), rel = join(home, "work", "rel"); mkdirSync(d); mkdirSync(rel); signInAt(rel);
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, { id: "rel", agent: "claude", configDir: "rel" }] });
  const K = start({ dir: d }), x = K.chats.create("codex", "cx"), y = K.chats.create("claude", "cl");
  K.chats.send(x.id, { id: "m", text: "hello" }); await until(() => finished(K.chats.get(x.id)) === 1);
  const had = K.chats.codex.running(x.id);
  await K.accounts.signOut("codex", "default");
  ok(had && !K.chats.codex.running(x.id), "signing out of Codex ends its idle processes too");
  // (signed in again, with another account say, while a chat's process has the one before in memory)
  signInAt(join(defaults, "codex"));
  const again = async (text) => { const n = finished(K.chats.get(x.id)); K.chats.send(x.id, { id: `a${n}`, text }); await until(() => K.chats.isRunning(x.id) && K.chats.codex.running(x.id)); return () => until(() => finished(K.chats.get(x.id)) > n); };
  await (await again("hello"))();
  const idle = K.chats.codex.running(x.id), ends = await again("slow work");
  await K.accounts.refresh("codex", "default");
  ok(idle && !K.chats.codex.running(x.id) && K.chats.isRunning(x.id), "a sign-in's terminal ended, and it's signed in: the processes from before it are let go, one at work once its turn ends");
  await ends();
  ok(completed(K.chats.get(x.id)), "…which goes through");
  // (the next message may come before the program has said who is signed in, or that can't be found out)
  const as = (who) => writeFileSync(join(process.env.HOME, ".codex", "stub-signin"), who), says = (who) => JSON.stringify(K.chats.get(x.id).after(0, 1e9)).includes(`"as ${who}"`);
  as("one"); await (await again("as whom"))();
  as("two"); writeFileSync(join(home, "hold-status"), "");
  const asked = K.accounts.refresh("codex", "default"), next = await again("as whom");
  await next(); const early = existsSync(join(home, "hold-status")) && says("two");
  rmSync(join(home, "hold-status")); await asked;
  ok(says("one") && early, "a message sent as the sign-in's terminal ends, before the program has said who is signed in: on the new sign-in");
  as("three"); rmSync(join(defaults, "codex", "secret")); await K.accounts.refresh("codex", "default");
  signInAt(join(defaults, "codex")); await (await again("as whom"))();
  ok(says("three"), "…and after one that was found signed out, or couldn't be checked");
  K.accounts.account(y); K.accounts.limited(y);
  K.chats.send(y.id, { id: "m", text: "hello" }); await until(() => finished(K.chats.get(y.id)) === 1);
  ok(ranOn().at(-1) === rel, "a turn runs on that folder, from the folder agents work in", ranOn().at(-1));
  K.accounts.report("claude", "default", { status: "allowed", rateLimitType: "five_hour", resetsAt: Math.floor(Date.now() / 1000) + 3600, utilization: 0 });
  const stays = K.accounts.account(y).id; K.chats.remove(y.id);
  ok(stays === "rel" && K.accounts.account(y).id === "default", "a conversation removed: nothing of which sign-in it was on is kept", stays);
  await K.accounts.signOut("claude", "rel");
  ok(!existsSync(join(rel, "secret")), "…and signing out reaches the same folder");
  K.stop();
}

// ---- a conversation held to a mode: another sign-in, the same folder of its own; never a sign-in's
{
  const d = join(home, "held"), h = join(home, "held-home"), work = join(h, "work"), rel = join(work, "rel"); mkdirSync(d); mkdirSync(rel, { recursive: true }); mkdirSync(join(h, "proj")); signInAt(rel);
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, { id: "rel", agent: "claude", configDir: "rel" }] });
  const K = start({ dir: d, home: h, work }), c = K.chats.create("claude", "held").id, own = join(realpathSync(h), "sagebrush-agents"), proj = join(realpathSync(h), "proj");
  let n = 0;
  const said = () => K.chats.get(c).after(0, 1e9).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text).join("\n");
  const turn = async (text) => { K.chats.send(c, { id: `h${++n}`, text }); await until(() => finished(K.chats.get(c)) === n); const l = readFileSync(process.env.STUB_LOG, "utf8").trim().split("\n").map((x) => JSON.parse(x)).filter((x) => x.argv?.includes("-p")).at(-1); return [l.cwd, l.env.CLAUDE_CONFIG_DIR]; };
  K.chats.set(c, { mode: "acceptEdits" });
  const a = await turn("remember pear");
  ok(JSON.stringify(a) === JSON.stringify([own, OWN]), "a sign-in's folder in the host's working folder: a conversation held to a mode works in one of its own", a);
  K.accounts.limited(K.chats.get(c).meta);
  const b = await turn("what fruit");
  ok(JSON.stringify(b) === JSON.stringify([own, rel]) && /what fruit: pear/.test(said()), "its sign-in limited: it goes on with the other, in the same folder, with all that was said", [b, said()]);
  K.chats.set(c, { folder: "~/proj" });
  const e = await turn("what fruit");
  ok(JSON.stringify(e) === JSON.stringify([proj, rel]), "a folder chosen since: there, on the same sign-in", e);
  const no = [work, rel].map((f) => { try { return K.chats.set(c, { folder: f }).folder; } catch (x) { return x.message; } });
  ok(no.every((x) => /keeps its own files there/.test(x)) && K.chats.get(c).meta.folder === proj, "a sign-in's folder, or one that holds it, can't be chosen", no);
  await K.accounts.signOut("claude", "rel"); K.accounts.report("claude", "default", { status: "allowed", rateLimitType: "five_hour", resetsAt: Math.floor(Date.now() / 1000) + 3600, utilization: 0 });
  const f = await turn("what fruit");
  ok(JSON.stringify(f) === JSON.stringify([proj, OWN]) && K.chats.get(c).meta.mode === "acceptEdits" && completed(K.chats.get(c)), "that sign-in signed out: back on the first, its folder and mode as they were", f);
  K.stop();
}

// ---- the only sign-in on its way out: no turn starts on it
{
  const K = start({ dir: join(home, "leaving") }), x = K.chats.create("claude", "leaving"), n = readFileSync(join(home, "logouts"), "utf8").length;
  writeFileSync(join(home, "hold-logout"), "");
  const out = K.accounts.signOut("claude", "default");
  await until(() => readFileSync(join(home, "logouts"), "utf8").length > n);
  let m = ""; try { K.chats.send(x.id, { id: "m", text: "hello" }); } catch (e) { m = e.message; }
  ok(/is being signed out here: send it again in a moment/.test(m) && !K.chats.isRunning(x.id), "while it's being signed out, a message is refused and says so", m);
  const t = new VerbTable(), { registerChatVerbs } = await import("../src/verbs/chat.ts"); registerChatVerbs(t, K.chats);
  const r = await t.call("chat.send", { conversation: x.id, id: "m", text: "hello" }, { peer: { kind: "browser", id: "x" }, protocol: 1, signal: new AbortController().signal });
  ok(r.error?.code === ERR.NOT_ALLOWED && /send it again/.test(r.error.message), "…to a client as a refusal, not a fault of the host", r);
  rmSync(join(home, "hold-logout")); await out;
  signInAt(join(defaults, "claude"));
  K.chats.send(x.id, { id: "m", text: "hello" });
  ok(await until(() => finished(K.chats.get(x.id)) === 1), "…and the same message, sent again after, runs");
  K.stop();
}

// ---- how much each is used is asked without a turn, and a conversation moves of itself by that
{
  const HOUR = 3_600_000, d = join(home, "asked-limits"); mkdirSync(d); mkdirSync(join(d, "one")); mkdirSync(join(d, "two"));
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "one", agent: "claude", configDir: join(d, "one") }, { id: "two", agent: "claude", configDir: join(d, "two") }] });
  const asked = [], used = {}, lines = [], clock = Date.now, told = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let off = 0, most = 0, now = 0, holds = false, runs = false, fail = false, hang = null; Date.now = () => clock() + off;
  const set = (id, week, hours, five = 0) => (used[id] = { five_hour: { utilization: five, resets_at: new Date(Date.now() + 4 * HOUR).toISOString() }, seven_day: { utilization: week, resets_at: new Date(Date.now() + hours * HOUR).toISOString() } });
  const programs = { find: () => ({ how: "path" }), findAsync: async () => ({ how: "path" }), signInCommand: () => ["x"], signOutAsync: async () => true, statusAsync: async () => ({ signedIn: true, who: "x" }),
    limitsAsync: async (env) => { const id = basename(env.CLAUDE_CONFIG_DIR); asked.push(id); most = Math.max(most, ++now); await (hang ?? sleep(5)); now--; return fail ? null : used[id]; } };
  const open = () => accountChoice(d, (s) => lines.push(s), { programs, running: () => runs, holds: () => holds, used: (l) => told.push(...l) });
  const chat = (n = "a") => ({ id: n.repeat(16), agent: "claude" }), later = () => sleep(60);
  try {
    set("one", 30, 100); set("two", 50, 90);
    const A = open(); A.choice({ move: true }); await later();
    ok(asked.sort().join() === "one,two" && most <= 2, "as the host starts, each is asked, also one never used here", asked);
    // (begun there by choice: it stays, also over a restart; the other one, that the host put there, may move)
    A.beginOn("claude", chat("z").id, "one"); set("two", 99, 100); set("one", 0, 1); off += 11 * 60_000; A.account(chat()); await later(); asked.length = 2;
    ok(A.account(chat()).id === "one", "(a new conversation begins on the better one)"); set("one", 30, 100); set("two", 50, 90); off += 11 * 60_000; A.account(chat()); await later(); asked.length = 2; A.ended(chat().id); await later();
    ok(asked.length === 2, "…and not again at the next turn");
    set("two", 50, 6); off += 11 * 60_000;
    ok(A.account(chat()).id === "one", "eleven minutes later: the turn doesn't wait for the answer"); A.ended(chat().id); await later();
    ok(asked.length === 4, "…that is asked for behind it", asked);
    ok(A.account(chat("z")).id === "one" && open().account(chat("z")).id === "one", "one begun there by choice: it stays, also after a restart"); await later(); asked.length = 4;
    holds = true;
    ok(A.account(chat()).id === "one", "while something it began still runs: it stays"); holds = false;
    const to = A.account(chat());
    ok(to.id === "two" && to.betterThan?.id === "one" && Math.abs(to.betterThan.left - 0.5) < 1e-9 && to.betterThan.resets > Date.now() && !to.limitedFrom && !to.nearlyFrom, "then it moves to the one whose week ends soonest, and why is said", to);
    ok(lines.some((l) => /moves from one to two: weeks 30\.0%.* its cache there/.test(l)) && !lines.some((l) => l.includes(d)), "…and logged, with no folder", lines);
    ok(A.account(chat()).id === "two" && !A.account(chat()).betterThan, "the next turn: there still, nothing said"); A.ended(chat().id);
    // (idle for an hour, its cache is gone: a smaller gain is enough)
    set("one", 30, 50); set("two", 50, 50); off += 11 * 60_000; A.account(chat()); A.ended(chat().id); await later();
    ok(A.account(chat()).id === "two", "one 1.4 times as good, the cache there: it stays"); A.ended(chat().id);
    off += 61 * 60_000; ok(A.account(chat()).id === "one", "…after an hour idle: it moves");
    // (a failure changes nothing, and isn't asked again as soon)
    await later(); fail = true; off += 11 * 60_000; A.account(chat()); await later(); const n = asked.length; off += 11 * 60_000; A.account(chat()); await later();
    ok(asked.length === n && Math.abs((await A.list())[0].accounts[0].usage.week.used - 0.3) < 1e-9, "one that can't say: the numbers stay, and it's asked again only later", asked.length - n);
    fail = false; off += 10 * 60_000; A.account(chat()); await later(); ok(asked.length === n + 2, "…then it is", asked.length - n);
    // (never faster by pressing: the same account signed in again and again, or the switch turned off and on)
    for (let i = 0; i < 5; i++) { await A.refresh("claude", "two"); A.choice({ ask: false }); A.choice({ ask: true }); A.account(chat()); await later(); }
    ok(asked.length === n + 2, "the same account signed in again five times, and asking turned off and on: not asked again within 10 minutes", asked.length - n);
    off += 11 * 60_000; await A.refresh("claude", "two"); await later(); ok(asked.at(-1) === "two" && asked.length === n + 4, "…after that: it is", asked.length - n);
    // (one that hangs: no second question beside it, not even after a sign-in, and nobody waits for it)
    let go; hang = new Promise((r) => (go = r)); off += 61 * 60_000; A.account(chat()); await later(); const h = asked.length;
    off += 61 * 60_000; A.account(chat()); await A.refresh("claude", "two"); await later();
    ok(asked.length === h && now === 2, "while a question hangs, that sign-in isn't asked again", [h, asked.length, now]);
    hang = null; go(); await later(); off += 11 * 60_000; A.account(chat()); await later(); ok(asked.length > h, "…and once it ended, it is");
    // (the switches: kept over a restart; without asking, what turns report counts, as before)
    {
      set("one", 80, 100); set("two", 10, 3); off += 11 * 60_000; A.account(chat("y")); await later(); A.ended(chat("y").id);
      const at = A.account(chat("x")).id, c = chat("w"); A.report("claude", "one", { rateLimitType: "seven_day", utilization: 0.1, resetsAt: Math.floor(Date.now() / 1000) + 2 * 3600 }); const its = A.account(c).id;
      A.report("claude", "one", { rateLimitType: "seven_day", utilization: 0.8, resetsAt: Math.floor(Date.now() / 1000) + 100 * 3600 }); A.choice({ move: false });
      ok(at === "two" && its === "one" && A.account(c).id === "one" && open().choice().move === false, "moving turned off: a chat stays while there's room, however much better the other is; also after a restart", [at, its]);
      A.choice({ move: true }); ok(A.account(c).id === "two", "…turned on: it moves");
      A.choice({ ask: false }); const b = asked.length; off += 2 * HOUR; A.account(chat()); await later(); const B = open(); await later();
      ok(asked.length === b && B.choice().ask === false && B.choice().move === true, "asking turned off: nothing is asked, also after a restart", asked.length - b);
      B.report("claude", "one", { rateLimitType: "seven_day", utilization: 0.05, resetsAt: Math.floor(Date.now() / 1000) + 3 * 3600 }); ok((await B.list())[0].accounts[0].usage.week.used === 0.05, "…and what a turn reports counts");
      A.choice({ ask: true });
    }
    // (turns begun together spread)
    set("one", 30, 50); set("two", 30, 50.5); off += 11 * 60_000; A.account(chat()); await later(); runs = true;
    const on = ["b", "c", "d", "e"].map((x) => A.account(chat(x)).id);
    ok(new Set(on).size === 2, "new conversations that begin at once don't all take the same one", on); runs = false;
  } finally { Date.now = clock; }
  // (what the real way of asking runs, on the stand-in)
  process.env.STUB_RATE_LIMITS = JSON.stringify({ five_hour: null, seven_day: { utilization: 12, resets_at: "2100-01-01T00:00:00Z" } });
  const P = agentPrograms({ dir: d, log: () => {}, which: (n) => join(STUBS, n), platform: "none-none" }), l = await P.limitsAsync({ CLAUDE_CONFIG_DIR: join(d, "one") });
  // (a key that pays for each request, or one sign-in for all: the answer wouldn't be about this subscription)
  const with_ = []; for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_OAUTH_TOKEN"]) { const was = process.env[k]; process.env[k] = "x"; with_.push(await P.limitsAsync({ CLAUDE_CONFIG_DIR: join(d, "one") })); if (was === undefined) delete process.env[k]; else process.env[k] = was; }
  ok(with_.every((x) => x === null), "with a key, another service or a sign-in for all in the environment: not known", with_);
  delete process.env.STUB_RATE_LIMITS;
  const how = JSON.parse(readFileSync(`${process.env.STUB_LOG}.limits`, "utf8").trim().split("\n").at(-1));
  ok(l?.seven_day?.utilization === 12 && how?.argv.includes("--strict-mcp-config") && how.argv[how.argv.indexOf("--setting-sources") + 1] === "", "asked of Claude Code with no settings, tool servers or session", [l, how?.argv]);
  ok(how.cwd === join(d, "state", "empty") && !readdirSync(how.cwd).length && !ownEntries(d).other.some((x) => x.startsWith(join(d, "state"))), "…in an empty folder", how.cwd);
  writeFileSync(join(how.cwd, "CLAUDE.md"), "x"); ok(await P.limitsAsync({ CLAUDE_CONFIG_DIR: join(d, "one") }) === null, "…and not at all if something is in it"); rmSync(join(how.cwd, "CLAUDE.md"));
  writeFileSync(join(d, "silent"), "#!/bin/sh\n[ \"$1\" = --version ] && { echo '2.1.354 (Claude Code)'; exit 0; }\nexec sleep 60\n", { mode: 0o755 });
  const t0 = clock(); ok(await agentPrograms({ dir: d, log: () => {}, which: () => join(d, "silent"), platform: "none-none", limitsMs: 300 }).limitsAsync() === null && clock() - t0 < 20_000, "a program that never answers is ended, and says nothing");
  ok(await agentPrograms({ dir: d, log: () => {}, which: () => "/bin/false", platform: "none-none" }).limitsAsync() === null, "a program that can't say: null");
}

// ---- as the host starts for the first time: whose each is isn't known yet as it's asked, and learning that is no change
for (const marked of [true, false]) {
  const d = join(home, `cold-${marked}`), id = (e) => basename(e.CLAUDE_CONFIG_DIR), tick = () => new Promise((r) => setTimeout(r, 30)); mkdirSync(d); for (const x of ["one", "two"]) mkdirSync(join(d, x));
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: ["one", "two"].map((x) => ({ id: x, agent: "claude", configDir: join(d, x) })) });
  const asks = [], off = new Set(), programs = { find: () => ({ how: "path" }), findAsync: async () => ({ how: "path" }), signInCommand: () => ["x"], signOutAsync: async (k, e) => { off.add(id(e)); return true; },
    statusAsync: async (k, e) => (off.has(id(e)) ? { signedIn: false } : { signedIn: true, who: id(e), ...(marked ? { mark: `mark-${id(e)}` } : {}) }), limitsAsync: async (e) => { asks.push(id(e)); return { seven_day: { utilization: 20, resets_at: new Date(Date.now() + 86_400_000).toISOString() } }; } };
  const A = accountChoice(d, () => {}, { programs }); await tick(); const at = asks.length;
  for (let i = 0; i < 3; i++) { await A.refresh("claude", "one"); await tick(); }
  ok(at === 2 && asks.length === 2, `a first start, ${marked ? "each account by its mark" : "no marks"}: each is asked once, and the same one signed in again right after isn't`, asks);
  await A.signOut("claude", "one"); off.delete("one"); await A.refresh("claude", "one"); await tick();
  ok(asks.length === 2, "…nor signed out and in again", asks);
}

// ---- a question about a sign-in that's another one by the time it's answered; and one that waited till there's nobody to ask
{
  const d = join(home, "changed"), ids = ["one", "two", "three", "four", "five"], id = (e) => basename(e.CLAUDE_CONFIG_DIR), tick = () => new Promise((r) => setTimeout(r, 20)); mkdirSync(d);
  for (const x of ids) mkdirSync(join(d, x));
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: ids.map((x) => ({ id: x, agent: "claude", configDir: join(d, x) })) });
  let mark = "A", asks = []; const off = new Set(["three"]);
  const programs = { find: () => ({ how: "path" }), findAsync: async () => ({ how: "path" }), signInCommand: () => ["x"], signOutAsync: async (k, e) => { off.add(id(e)); return true; },
    statusAsync: async (k, e) => (off.has(id(e)) ? { signedIn: false } : { signedIn: true, mark: `${id(e)}-${id(e) === "one" ? mark : "A"}` }),
    limitsAsync: (e) => new Promise((r) => asks.push({ id: id(e), says: (u, h = 24) => r({ seven_day: { utilization: u, resets_at: new Date(Date.now() + h * 3_600_000).toISOString() } }) })) };
  const A = accountChoice(d, () => {}, { programs }); await tick();
  ok(asks.map((x) => x.id).join() === "one,two", "(two asked, the others wait)", asks);
  await A.signOut("claude", "four"); renameSync(join(d, "five"), join(d, "five-was")); await tick();
  asks[1].says(20); await tick();
  ok(!asks.some((x) => x.id === "three" || x.id === "four"), "one found signed out while it waited, and one signed out meanwhile: not asked", asks.map((x) => x.id));
  mark = "B"; await A.refresh("claude", "one"); await tick();
  ok(asks.filter((x) => x.id === "one").length === 1, "another account signed in while the question is out: no second one beside it");
  asks[0].says(90); await tick();
  const week = async () => (await A.list())[0].accounts[0].usage.week?.used;
  ok(await week() === undefined, "…the answer, of the account before, isn't taken for the new one's", await week());
  const again = asks.filter((x) => x.id === "one"); ok(again.length === 2, "…which is asked for its own at once", asks.map((x) => x.id));
  again[1]?.says(12); await tick(); ok(await week() === 0.12, "…and that one is taken", await week());
}

// ---- a turn under way keeps its subscription, whatever is heard meanwhile; the next one moves, and the chat says why
{
  const d = join(home, "under-way"), rel = join(home, "under-way-b"); mkdirSync(d); mkdirSync(rel); signInAt(rel);
  writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, { id: "b", agent: "claude", configDir: rel }] });
  const K = start({ dir: d }), c = K.chats.create("claude", "under way").id, HOUR = 3600, events = () => K.chats.get(c).after(0, 1e9);
  const used = (id, week, hours) => K.accounts.report("claude", id, { rateLimitType: "seven_day", utilization: week, resetsAt: Math.floor(Date.now() / 1000) + hours * HOUR });
  const ran = () => readFileSync(process.env.STUB_LOG, "utf8").trim().split("\n").map((x) => JSON.parse(x)).filter((x) => x.argv?.includes("-p") && [rel, OWN].includes(x.env.CLAUDE_CONFIG_DIR)).map((x) => x.env.CLAUDE_CONFIG_DIR);
  K.accounts.choice({ move: true }); await K.accounts.list(); used("default", 0.2, 50); used("b", 0.6, 100);
  const before = ran().length;
  K.chats.send(c, { id: "u1", text: "slow remember plum" }); await until(() => ran().length === before + 1);
  used("b", 0.2, 3);
  await until(() => finished(K.chats.get(c)) >= 1 && !K.chats.isRunning(c));
  const during = ran().slice(before);
  ok(during.length === 1 && during[0] === OWN && finished(K.chats.get(c)) === 1 && !/Switched/.test(JSON.stringify(events())), "a turn stays on the one it began on to its end, though the other became much the better meanwhile", during);
  K.chats.send(c, { id: "u2", text: "what fruit" }); await until(() => ran().length === before + 2 && !K.chats.isRunning(c));
  const says = JSON.stringify(events());
  ok(ran().at(-1) === rel && /Switched from the computer's own sign-in to “b”: 80% of its week is left, and that resets in 3 hours\./.test(says) && /what fruit: plum/.test(says), "the next turn is on the other, with all that was said, and the chat says why", [ran().at(-1), says.match(/Switched[^"]*/)?.[0]]);
  ok(events().filter((e) => e.method === "chat.notice" && /Switched/.test(e.params.text)).every((e) => e.params.signIns === true), "…in a line marked as one that names sign-ins");
  K.stop();
}

// ---- what's known, when an answer is late or a file can't be written (a stand-in for the programs)
{
  const mk = (name, st = {}) => {
    const d = join(home, `f-${name}`); mkdirSync(d);
    const w = { d, inn: { default: true }, changed: 0, held: null };
    const id = (env) => { const c = Object.values(env)[0]; return c ? "other" : "default"; };
    w.programs = { find: () => ({ how: "path" }), findAsync: async () => ({ how: "path" }), signInCommand: () => ["x"], signOutAsync: async (k, env) => { w.inn[id(env)] = false; return true; },
      statusAsync: async (k, env) => { const was = { signedIn: !!w.inn[id(env)] }; if (w.held && k === "claude") await w.held; return was; } };
    w.open = () => (w.A = accountChoice(d, () => {}, { programs: w.programs, changed: () => w.changed++, ...st }));
    w.open(); return w;
  };
  const chat = (n = "a") => ({ id: n.repeat(16), agent: "claude" });
  const claude = async (w) => (await w.A.list())[0].accounts;
  const refused = async (f) => { try { await f(); return ""; } catch (e) { return e.message; } };
  {
    const w = mk("first"); w.inn.default = false;
    await w.A.list(); await w.A.add("claude", "work"); w.inn.other = true; await w.A.refresh("claude", "work");
    ok(w.A.account(chat()).id === "work", "the computer's own already known to be signed out: the first turn after adding one uses that one");
  }
  {
    const w = mk("late"); w.inn.default = false;
    let go; w.held = new Promise((r) => (go = r));
    const first = w.A.list(); await new Promise((r) => setTimeout(r, 20)); w.held = null; w.inn.default = true;
    await w.A.refresh("claude", "default");
    ok((await claude(w))[0].signedIn === true, "signed in while an older question was still out: the list says signed in"); go(); await first;
    ok((await claude(w))[0].signedIn === true, "…and the late answer changes nothing");
  }
  {
    const w = mk("pool"); writeState(join(w.d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }] }); w.open();
    mkdirSync(join(w.d, "pool-claude.json"));
    await w.A.signOut("claude", "default"); await w.A.refresh("claude", "default");
    ok(w.A.account(chat()).id === "default", "the pool's file can't be written as one is signed out: the pool still has it");
    const v = mk("pool2"); await v.A.add("claude", "work"); v.inn.other = true; await v.A.refresh("claude", "work");
    rmSync(join(v.d, "pool-claude.json"), { force: true }); mkdirSync(join(v.d, "pool-claude.json"));
    await v.A.signOut("claude", "work"); v.inn.other = true; await v.A.refresh("claude", "work"); v.A.account(chat()); v.A.limited(chat());
    ok(v.A.account(chat()).id === "work", "…nor is one of two lost: signed in again, it's used");
  }
  {
    const w = mk("limit"); w.A.account(chat()); w.A.limited(chat());
    await w.A.add("claude", "work"); w.inn.other = true; await w.A.refresh("claude", "work");
    ok(w.A.account(chat()).id === "work", "the computer's own at its limit when the first one is added: the next turn uses that one");
    w.inn = { default: true, other: true }; w.open(); await w.A.list();
    ok(w.A.account(chat("b")).id === "work", "…and after a restart before any turn is limited again: its limit was written as the first one was added");
    let n = w.changed; await w.A.signOut("claude", "work"); const out = w.changed > n;
    n = w.changed; await w.A.remove("claude", "work");
    ok(out && w.changed > n && !readFileSync(join(w.d, "pool-claude.json"), "utf8").includes("work"), "clients are told of a sign-out and of a removal, and the pool forgets the one removed");
  }
  {
    // (a program that fails, or takes too long, says nothing of being signed out)
    const bad = join(home, "bad-claude"), d = join(home, "f-says"); mkdirSync(d);
    writeFileSync(bad, `#!/bin/sh\n[ "$1" = --version ] && { echo 9.9.9; exit 0; }\necho oops >&2; exit 139\n`, { mode: 0o755 });
    const st = await agentPrograms({ dir: d, log: () => {}, which: () => bad, platform: "none-none" }).statusAsync("claude");
    ok(st.unknown === true, "a status check that fails is no answer", st);
    const w = mk("crash"); await w.A.add("claude", "work"); w.inn.other = true; await w.A.refresh("claude", "work"); await w.A.list();
    const on = w.A.account(chat()).id, real = w.programs.statusAsync; w.programs.statusAsync = async () => ({ signedIn: false, unknown: true });
    const l = await claude(w);
    ok(l.every((x) => x.signedIn) && w.A.account(chat()).id === on, "…so what was known of a sign-in stays, and its chat stays on it", l);
    // (asked again as turns start, once what's known is old)
    w.programs.statusAsync = real; w.inn.default = false; const clock = Date.now;
    try { Date.now = () => clock() + 11 * 60_000; w.A.account(chat()); await new Promise((r) => setTimeout(r, 50)); ok(w.A.account(chat()).id === "work", "what's known is asked again as a turn starts, once it's old"); }
    finally { Date.now = clock; }
  }
  {
    // (two entries of one sign-in, and one of its own)
    for (const how of ["said", "at the turn's end"]) {
      const w = mk(`shared-${how.length}`); writeState(join(w.d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "one", agent: "claude" }, { id: "two", agent: "claude" }, { id: "work", agent: "claude", configDir: join(w.d, "w") }] });
      w.inn.other = true; w.open(); await w.A.list();
      const on = w.A.account(chat()).id; if (how === "said") w.A.report("claude", on, { status: "rejected" }); else w.A.limited(chat());
      ok(on === "one" && w.A.account(chat()).id === "work", `two entries of one sign-in are limited together (${how})`);
    }
  }
  {
    const w = mk("dumb"); await w.A.add("claude", "work"); w.inn.other = true; await w.A.refresh("claude", "work");
    w.programs.statusAsync = async () => ({ signedIn: false, unknown: true });
    await w.A.refresh("claude", "work");
    ok((await claude(w))[1].signedIn === true, "its terminal ended and the program can't say: one that was signed in stays so");
    const v = mk("dumb2"); v.inn.default = false; await v.A.list(); await v.A.add("claude", "work");
    v.programs.statusAsync = async () => ({ signedIn: false, unknown: true });
    await v.A.refresh("claude", "work");
    ok(v.A.account(chat()).id === "work", "…and one that wasn't may be by now: it's tried");
    const u = await claude(v);
    ok(u[0].signedIn === false && !("unknown" in u[0]) && u[1].signedIn === false && u[1].unknown === true, "…the list says which one the program couldn't say it of, and never that it's signed out", u);
  }
  {
    const w = mk("swapped"); await w.A.add("claude", "work"); w.inn.other = true; await w.A.refresh("claude", "work"); await w.A.list();
    w.A.account(chat()); w.A.limited(chat()); const on = w.A.account(chat()).id, at = w.A.accounts()[1].configDir;
    renameSync(at, `${at}-was`); symlinkSync(`${at}-was`, at);
    ok(on === "work" && w.A.account(chat()).id === "default", "a link in its folder's place: no turn runs there");
    writeState(join(w.d, "accounts.json"), ACCOUNTS, { accounts: [w.A.accounts()[1]] }); w.open();
    ok(/isn't the one it made/.test(await refused(async () => w.A.account(chat()))), "…and with no other: refused, and why");
  }
  {
    const w = mk("newer"); writeFileSync(join(w.d, "pool-claude.json"), JSON.stringify({ v: 99, data: {} }));
    const m = await refused(() => w.A.add("claude", "x"));
    ok(/nothing was added/.test(m) && !existsSync(join(w.d, "accounts.json")) && !existsSync(join(w.d, "accounts")) && w.A.accounts().length === 0, "the pool's file is a newer host's: nothing is added, no folder left", m);
  }
  {
    let deep = join(home, "long"); while (deep.length < 995) deep = join(deep, "x".repeat(Math.min(200, 995 - deep.length)));
    mkdirSync(deep, { recursive: true });
    const w = mk("long"), A = accountChoice(deep, () => {}, { programs: w.programs });
    const m = await refused(() => A.add("claude", "x"));
    ok(/too long a path/.test(m) && !existsSync(join(deep, "accounts")) && accountChoice(deep).accounts().length === 0, "a folder with too long a path: refused, and the host still starts", m);
  }
  {
    const w = mk("half"); await w.A.add("claude", "work"); w.inn.other = true; await w.A.refresh("claude", "work");
    w.A.account(chat()); w.A.limited(chat());
    const on = w.A.account(chat()).id, n = w.changed;
    renameSync(join(w.d, "accounts.json"), join(w.d, "kept")); mkdirSync(join(w.d, "accounts.json"));
    const m = await refused(() => w.A.remove("claude", "work"));
    ok(on === "work" && m && w.changed > n && w.A.account(chat()).id === "default" && (await claude(w))[1].signedIn === false, "signed out, but the list can't be written: the clients are told, and no turn picks it", { on, m });
  }
  {
    // (when a limit ends: with two windows used up, once the later of them has begun anew, whichever was said last)
    const w = mk("two-windows"), secs = (h) => Math.floor(Date.now() / 1000) + h * 3600, W = secs(96), F = secs(1), none = w.A.limitReset(chat()); w.A.account(chat());
    const say = (rateLimitType, status, utilization, resetsAt) => { w.A.report("claude", "default", { status, rateLimitType, utilization, resetsAt }); return w.A.limitReset(chat()); };
    const got = [none, say("seven_day", "allowed", 0.4, W), say("five_hour", "rejected", 1, F), say("seven_day", "rejected", 1, W), say("five_hour", "rejected", 1, F), say("seven_day", "allowed", 0, secs(168)), say("five_hour", "allowed", 0, secs(5))];
    ok(JSON.stringify(got) === JSON.stringify([undefined, undefined, F * 1000, W * 1000, W * 1000, F * 1000, undefined]), "a limit's end: the later reset of the windows that are used up, also when the sooner one is reported last; one with room doesn't count", got.map((x) => x && (x - Date.now()) / 3_600_000));
    for (const used of [undefined, 1]) {
      say("seven_day", "rejected", 1, W);
      say("seven_day", "allowed", used, W);
      const next = say("five_hour", "rejected", 1, F);
      ok(next === F * 1000, "a week allowed again " + (used === undefined ? "without a number" : "at full utilization") + " no longer delays the reset", next);
    }
    // (…a window of another length too, also once the host has started again)
    const own = join(home, "f-three-weeks"), named = (a) => a.limitReset(chat()), L = secs(21 * 24); mkdirSync(own);
    writeState(join(own, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }] });
    const one = accountChoice(own); one.account(chat());
    const tell = (rateLimitType, resetsAt) => { one.report("claude", "default", { status: "rejected", rateLimitType, utilization: 1, resetsAt }); return named(one); };
    const long = [tell("minutes_30240", L), tell("five_hour", F)], again = accountChoice(own); again.account(chat()); long.push(named(again));
    ok(long.every((x) => x === L * 1000), "a limit's end: three weeks for a window that long, also with the five hours reported after it, and after the host has started again", long.map((x) => x && (x - Date.now()) / 3_600_000));
  }
  {
    // (an outdated program on the PATH that takes its time to say its version)
    const old = join(home, "old-claude"), count = join(home, "asked"), d = join(home, "f-old"); mkdirSync(d); writeFileSync(count, "");
    writeFileSync(old, `#!/bin/sh\necho x >> "${count}"\nsleep 0.5\necho 1.0.0\n`, { mode: 0o755 });
    writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: ["a", "b", "c"].map((id) => ({ id, agent: "claude", configDir: join(d, id) })) });
    const p = agentPrograms({ dir: d, log: () => {}, which: () => old, platform: "none-none" });
    const t0 = Date.now(), A = accountChoice(d, () => {}, { programs: p }); A.account(chat());
    const ms = Date.now() - t0;
    const got = await p.findAsync("claude");
    ok(ms < 300 && got === null && readFileSync(count, "utf8").trim().split("\n").length === 1, "an outdated program slow to say its version: the host starts and a turn begins without waiting, and it's asked once", { ms });
  }
}

// ---- a conversation's subscription, over a restart of the host
{
  const c = { id: "dddddddddddddddd", agent: "claude" }, soon = () => Math.floor(Date.now() / 1000) + 3 * 3600;
  const d = join(home, "over"), b = join(home, "over-b"), f = join(d, "chat-accounts.json"), log = []; mkdirSync(d); mkdirSync(b); signInAt(b);
  const list = (dirB) => writeState(join(d, "accounts.json"), ACCOUNTS, { accounts: [{ id: "default", agent: "claude" }, { id: "b", agent: "claude", configDir: dirB }] });
  const open = async () => { const A = accountChoice(d, (x) => log.push(x), { programs: H.programs }); await A.list(); return A; };
  const used = (A, id, u) => A.report("claude", id, { rateLimitType: "five_hour", utilization: u, resetsAt: soon() });
  list(b);
  let A = await open(); used(A, "default", 0.5); used(A, "b", 0.1);
  const first = A.account(c).id; used(A, "default", 0.1); used(A, "b", 0.5);
  A = await open(); const again = A.account(c), fresh = A.account({ id: "eeeeeeeeeeeeeeee", agent: "claude" }).id;
  ok(first === "b" && again.id === "b" && fresh === "default", "after a restart a conversation goes on with its own subscription, where a new one takes the other", [first, again, fresh]);
  used(A, "b", 0.91); A = await open(); const moved = A.account(c);
  ok(moved.id === "default" && moved.nearlyFrom?.id === "b", "…and moved off it by the first turn after one, it's told why", moved);
  A.forget(c.id); ok(!readFileSync(f, "utf8").includes(c.id) && readFileSync(f, "utf8").includes("eeeeeeeeeeeeeeee"), "a conversation that's gone isn't kept there");
  ok((statSync(f).mode & 0o777) === 0o600 && !readFileSync(f, "utf8").includes(b), "the file is the person's alone, and names no folder");
  // (the same name, another folder: another sign-in)
  used(A, "b", 0); used(A, "default", 0.5); A.account({ ...c, id: "ffffffffffffffff" });
  const other = join(home, "over-c"); mkdirSync(other); signInAt(other); list(other);
  A = await open(); used(A, "default", 0); used(A, "b", 0.5);
  ok(A.account({ ...c, id: "ffffffffffffffff" }).id === "default", "an id that's another sign-in by now isn't taken for its own");
  for (const [what, text] of [["a newer host's file", JSON.stringify({ v: 99, data: {} })], ["one that's no such file", "{"]]) {
    writeFileSync(f, text); log.length = 0; A = await open(); const got = A.account({ ...c, id: "abababababababab" });
    ok(!!got.id && readFileSync(f, "utf8") === text && log.some((x) => x.includes("couldn't be read")), `${what}: the host starts, says so in its log, and leaves it as it is`, [got, log]);
  }
}

// ---- nothing that must stay here left
const said = JSON.stringify([answers, client.notes, logs]);
ok(!said.includes("sk-canary") && !said.includes(SECRET.slice(-8)), "no answer, message or log line has the secret, or its end");
ok(!said.includes(join(dir, "accounts")) && !said.includes("CLAUDE_CONFIG_DIR") && !said.includes("CODEX_HOME"), "…or a sign-in's folder, or the variable that names it");
ok(!logs.some((x) => x.includes("person@example.com")), "…and the log doesn't say who");
chmodSync(dir, 0o700);
H.stop();
done();
