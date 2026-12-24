// The host's Claude Code and Codex sign-ins (host/src/agents/accounts.ts, verbs/accounts.ts), on the assembled host and
// over the real transport: listed, added, signed out, removed; what a turn then runs on; and that no answer, message or
// log line has a credential, a folder or a program's output.
//   bun host/test/test-accounts.mjs
// ci: checks.1 order=76 runner=bun
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ACCOUNTS, accountChoice } from "../src/agents/accounts.ts";
import { startHost } from "../src/main.ts";
import { ERR } from "../src/protocol.ts";
import { ownEntries } from "../src/release/own.ts";
import { readState, writeState } from "../src/state-file.ts";
import { VerbTable } from "../src/verbs.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("accounts");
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
program("claude", "CLAUDE_CONFIG_DIR", "auth status", `echo "{\\"loggedIn\\":true,\\"email\\":\\"person@example.com\\",\\"subscriptionType\\":\\"max\\",\\"token\\":\\"$(cat "$D/secret")\\",\\"configDirectory\\":\\"$D\\"}"`);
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
const ranOn = () => readFileSync(process.env.STUB_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.argv?.includes("-p")).map((x) => x.env.CLAUDE_CONFIG_DIR);
const OWN = join(defaults, "claude");

// ---- as it is on a new host
let l = await call("accounts.list", {});
ok(JSON.stringify(l.result?.agents) === JSON.stringify([
  { agent: "claude", name: "Claude Code", installed: true, managed: true, accounts: [{ id: "default", signedIn: true, who: "person@example.com, max", removable: false, inUse: false }] },
  { agent: "codex", name: "Codex", installed: true, managed: true, accounts: [{ id: "default", signedIn: true, who: "an API key", removable: false, inUse: false }] },
]), "a new host: each program's own sign-in on this computer, and who as, in words of the host's", l);
ok(!existsSync(join(dir, "accounts.json")), "…listing writes nothing");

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
signInAt(d1);
const told = client.notes.filter((n) => n.method === "accounts.changed").length;
await H.accounts.refresh("claude", "m-ller-lab-work");
ok(await until(() => client.notes.filter((n) => n.method === "accounts.changed").length > told) && (await listed("claude")).accounts[1].signedIn, "once its terminal ended: known at once, and the clients told");

// ---- sign out: its limits forgotten, its processes ended, refused while a turn runs on it
H.accounts.limited({ ...L.meta });
H.chats.send(c.id, { id: "m2", text: "hello again" });
ok(await until(() => finished(L) === 2) && ranOn().at(-1) === d1, "the default stays: with a second sign-in added both are used, the first until it is limited, then the other", ranOn());
ok(H.chats.claude.running(c.id), "(its process stays, for the next turn)");
H.chats.send(c.id, { id: "m3", text: "slow work" });
let r = await call("accounts.signout", { agent: "claude", id: "m-ller-lab-work" });
ok(r.error?.code === ERR.NOT_ALLOWED && /in use/.test(r.error.message) && existsSync(join(d1, "secret")) && (await listed("claude")).accounts[1].inUse, "signing out while a turn runs on it: refused, and nothing done", r);
r = await call("accounts.remove", { agent: "claude", id: "m-ller-lab-work" });
ok(r.error?.code === ERR.NOT_ALLOWED && existsSync(join(d1, "secret")), "…removing it too", r);
await until(() => finished(L) === 3);
writeFileSync(join(home, "fail-logout"), "");
r = await call("accounts.remove", { agent: "claude", id: "m-ller-lab-work" });
ok(r.error && /couldn't sign/.test(r.error.message) && existsSync(join(d1, "secret")) && file().length === 2, "the program can't sign out: said, nothing removed", r);
rmSync(join(home, "fail-logout"));
H.accounts.report("claude", "m-ller-lab-work", { status: "rejected" });
H.chats.send(c.id, { id: "m4", text: "hello" }); await until(() => finished(L) === 4);
ok(H.chats.claude.running(c.id) && ranOn().at(-1) === d1, "(the chat's idle process is on it)");
r = await call("accounts.signout", { agent: "claude", id: "m-ller-lab-work" });
ok(r.result?.signedOut === true && !existsSync(join(d1, "secret")) && existsSync(d1), "signed out with the program's own sign-out; its folder stays", r);
ok(!H.chats.claude.running(c.id), "…and the process that still had it in memory is ended");
const member = JSON.parse(readFileSync(join(dir, "pool-claude.json"), "utf8")).data.members.find((m) => m.id === "m-ller-lab-work");
ok(member && !member.limited_until, "…its limits are forgotten: whoever signs in there next has their own", member);

// ---- a turn that starts while the program signs out
signInAt(d1); await H.accounts.refresh("claude", "m-ller-lab-work");
writeFileSync(join(home, "hold-logout"), "");
const before = readFileSync(join(home, "logouts"), "utf8").split("\n").length;
const removing = call("accounts.remove", { agent: "claude", id: "m-ller-lab-work" });
await until(() => readFileSync(join(home, "logouts"), "utf8").split("\n").length > before);
H.chats.send(c.id, { id: "m5", text: "hello" }); await until(() => finished(L) === 5);
ok(completed(L), "every turn of a chat that moved between sign-ins went through, its history with it");
ok(ranOn().at(-1) === OWN, "while it's being removed, a turn runs on another", ranOn().at(-1));
ok(H.accounts.signIn("claude", "m-ller-lab-work") === null, "…and nobody can sign in to it");
rmSync(join(home, "hold-logout"));
r = await removing;
ok(r.result?.removed === true && !existsSync(d1) && !file().some((a) => a.id === "m-ller-lab-work"), "removed: signed out, off the list, its folder deleted", r);
ok(JSON.stringify((await listed("claude")).accounts.map((a) => a.id)) === '["default"]' && existsSync(join(defaults, "claude", "secret")), "the computer's own sign-in is as it was");
const twice = await call("accounts.add", { agent: "codex", name: "twice" }).then(() => Promise.all([1, 2].map(() => call("accounts.remove", { agent: "codex", id: "twice" }))));
ok(twice.filter((x) => x.result?.removed).length === 1 && twice.filter((x) => /there's no/.test(x.error?.message ?? "")).length === 1, "removed twice at once: once, and the other is told it's gone", twice);
const a2 = await call("accounts.add", { agent: "claude", name: "Müller Lab / Work!" });
ok(a2.result?.id === "m-ller-lab-work" && folderOf("claude", "m-ller-lab-work") !== d1, "the same name again: a new folder, never the old one's");

// ---- names, and what's refused
ok((await call("accounts.add", { agent: "claude", name: "Müller Lab / Work!" })).result?.id === "m-ller-lab-work-2", "a name taken gets the next number");
ok((await call("accounts.add", { agent: "claude", name: "default" })).result?.id === "default-2" && (await call("accounts.add", { agent: "codex", name: "../../etc" })).result?.id === "etc" && (await call("accounts.add", { agent: "codex", name: "実験室" })).result?.id === "codex", "never the default's name, never a path, and a name with none of a-z still gets one");
for (const [what, m, p] of [["an unknown program", "accounts.add", { agent: "gemini" }], ["a folder in the call", "accounts.add", { agent: "claude", configDir: "/tmp/x" }], ["a name that isn't text", "accounts.add", { agent: "claude", name: 7 }], ["an environment", "accounts.signout", { agent: "claude", id: "default", env: {} }], ["no id", "accounts.remove", { agent: "claude" }], ["a field on the list", "accounts.list", { all: true }]]) {
  r = await call(m, p);
  ok(r.error?.code === ERR.BAD_PARAMS, `refused: ${what}`, r);
}
r = await call("accounts.remove", { agent: "claude", id: "default" });
ok(r.error?.code === ERR.NOT_ALLOWED && /wasn't added here/.test(r.error.message) && existsSync(join(defaults, "claude", "secret")), "the computer's own can't be removed", r);
r = await call("accounts.signout", { agent: "claude", id: "nope" });
ok(r.error?.code === ERR.NOT_ALLOWED, "one that isn't there: said", r);
{
  const t = new VerbTable(), { registerAccountVerbs } = await import("../src/verbs/accounts.ts");
  registerAccountVerbs(t, H.accounts);
  const replies = await Promise.all(t.names().map((n) => t.call(n, {}, { peer: { kind: "host", id: "x" }, protocol: 1, signal: new AbortController().signal })));
  ok(t.names().length === 4 && replies.every((x) => x.error?.code === ERR.NOT_ALLOWED), "a peer host can call none of them");
  ok(!H.tools.names().some((n) => /account|sign/.test(n)), "no agent has a tool for them");
  ok(ownEntries(dir).other.length === 0, "uninstalling knows the folders as the host's own", ownEntries(dir).other);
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
  ok(whys.length === 4 && whys.filter((x) => /isn't the host's to change/.test(x)).length === 2 && whys.filter((x) => /isn't installed/.test(x)).length === 2 && !existsSync(join(home, "given", "accounts")), "…and changing either is refused", whys);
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

// ---- the computer's own, the only one: signing it out while a chat works on it
{
  const K = start({ dir: join(home, "own") }), x = K.chats.create("claude", "own");
  K.chats.send(x.id, { id: "m", text: "slow work" });
  let m = ""; try { await K.accounts.signOut("claude", "default"); } catch (e) { m = e.message; }
  ok(/in use/.test(m) && existsSync(join(defaults, "claude", "secret")), "the computer's own sign-in is in use too while a chat works on it", m);
  await until(() => finished(K.chats.get(x.id)) === 1);
  await K.accounts.signOut("claude", "default");
  ok(!existsSync(join(defaults, "claude", "secret")) && !K.chats.claude.running(x.id), "…then it's signed out, its idle process ended");
  K.stop();
}

// ---- nothing that must stay here left
const said = JSON.stringify([answers, client.notes, logs]);
ok(!said.includes("sk-canary") && !said.includes(SECRET.slice(-8)), "no answer, message or log line has the secret, or its end");
ok(!said.includes(join(dir, "accounts")) && !said.includes("CLAUDE_CONFIG_DIR") && !said.includes("CODEX_HOME"), "…or a sign-in's folder, or the variable that names it");
ok(!logs.some((x) => x.includes("person@example.com")), "…and the log doesn't say who");
chmodSync(dir, 0o700);
H.stop();
done();
