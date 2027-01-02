// Once a day, the older copies of the agents' records (agents/older-copies-run.ts): what the rule is told of each conversation, that
// "count" removes nothing, and that a whole host goes on afterwards, on each of its subscriptions.
//   bun host/test/test-older-run.mjs
// ci: checks.1 order=69 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { olderDaily, olderOnce, recordsOf } from "../src/agents/older-copies-run.ts";
import { accountChoice } from "../src/agents/accounts.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("older-run"), home = tempHome();
const put = (f, text, at) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); utimesSync(f, at, at); return f; };
const S = "0b0e7c1a-1111-4222-8333-abcdefabcdef", DAY = 86_400_000, NOW = 1_800_000_000_000;
let n = 0;
/** a conversation that went from a to b and then to c, each copy last written an hour after the one before */
function made({ agent = "claude", last = NOW - 3 * DAY, turns = [[-2.9, -2.8]], meta = {}, on = "c" } = {}) {
  const dir = join(home, `h${++n}`), at = (id) => join(dir, id), rec = (id) => (agent === "claude" ? join(at(id), "projects", "-work", `${S}.jsonl`) : join(at(id), "sessions", "2026", "12", "31", `rollout-2026-12-31T01-02-03-${S}.jsonl`));
  for (const [i, [id, text]] of [["a", "one\n"], ["b", "one\ntwo\n"], ["c", "one\ntwo\nthree\n"]].entries()) put(rec(id), text, (last + (i - 1) * 3_600_000) / 1000);
  const m = { id: "chat1", agent, session: agent === "claude" ? S : "x".repeat(36), started: agent === "claude", ...(agent === "codex" ? { thread: S } : {}), places: turns.map(([b, e], i) => ({ in: S, id: `p${i}`, turn: `t${i}`, agent, at: NOW + e * DAY, ...(b === null ? {} : { began: NOW + b * DAY }) })), ...meta }, log = [];
  const o = { places: () => ["a", "b", "c"].map((id) => ({ id, agent, dir: at(id), made: true })), chats: () => [m], on: (k) => (k === agent ? on : undefined), running: () => false, log: (s) => log.push(s), now: () => NOW };
  return { o, m, log, rec, has: () => ["a", "b", "c"].filter((id) => existsSync(rec(id))).join(""), go: async (more = {}, how = "remove") => (await olderOnce({ ...o, ...more }, how)).go };
}
await part("what the rule is told", async () => {
  for (const agent of ["claude", "codex"]) {
    const h = made({ agent }), r = recordsOf(h.o);
    ok(r.length === 1 && r[0].session === S && r[0].on === "c" && r[0].settled && r[0].moved === NOW - 2.8 * DAY, `${agent}: on which it is, and that it had moved by the end of the first turn since`, r);
    ok((await h.go({}, "count")) === 1 && h.has() === "abc" && /^\[accounts\] older copies of the agents' records: 1 could go, 0\.00 GB; the newest other of each stays \(1, /.test(h.log[0]), "counted: nothing goes, and the log says how much it would be", h.log);
    ok((await h.go()) === 1 && h.has() === "bc" && / 1 of 1 removed, /.test(h.log[1]) && !h.log.join().includes(S) && !h.log.join().includes(home), "told to remove: the oldest goes; the log names no conversation and no folder", h.log);
  }
  const no = [["no turn since", { turns: [] }], ["a turn that began before the other copy was last written", { turns: [[-3.01, -2.9]] }], ["…and another, less than a day ago", { turns: [[-3.01, -2.9], [-.9, -.8]] }],
    ["a turn of the other program", { meta: { places: [{ in: S, id: "p", turn: "t", agent: "codex", at: NOW - 2 * DAY, began: NOW - 2.1 * DAY }] } }], ["a turn in another session", { meta: { places: [{ in: "other-session", id: "p", turn: "t", agent: "claude", at: NOW - 2 * DAY, began: NOW - 2.1 * DAY }] } }],
    ["a turn of which an older host kept the end alone, just after", { turns: [[null, -2.999]] }], ["its session is lost", { meta: { lost: { at: 1, agent: "claude" } } }], ["it goes on from another session", { meta: { from: { in: "other-session", id: "u" } } }], ["it's not known where it is", { on: undefined }], ["on one with an older copy", { on: "b" }]];
  for (const [what, x] of no) { const h = made(x); if ("on" in x && x.on === undefined) h.o.on = () => undefined; ok((await h.go()) === 0 && h.has() === "abc", `${what}: nothing goes`, h.log); }
  const h = made({ turns: [[null, -2.5]] }); ok((await h.go()) === 1, "an older host kept the end alone, hours after: enough");
  ok((await made().go({ running: () => true })) === 0, "a turn is under way: nothing goes");
  const g = made(); ok((await g.go({ chats: () => null })) === 0 && g.has() === "abc" && /not every conversation here can be read/.test(g.log[0]), "one conversation here can't be read: nothing goes, and it's said");
  const two = made(); ok((await two.go({ chats: () => [two.m, { ...two.m, id: "chat2", places: [] }] })) === 0, "another conversation has the same record, and isn't ready: nothing goes");
  const other = made(); ok((await other.go({ chats: () => [{ ...other.m, agent: "codex", thread: "t".repeat(36) }] })) === 1, "it's on the other program now: this one's record is judged by this one's subscription");
});
await part("once a day", async () => {
  const h = made(); let busy = true, runs = 0; const o = { ...h.o, loaded: () => busy, log: () => runs++ };
  const d = olderDaily(o, "count", { first: 1, every: 40, again: 5 }); await new Promise((r) => setTimeout(r, 60)); ok(runs === 0, "the computer is busy: later");
  busy = false; await until(() => runs >= 2, 3000); ok(runs >= 2, "then, and again the next day"); d.stop(); await new Promise((r) => setTimeout(r, 60)); const was = runs; await new Promise((r) => setTimeout(r, 120)); ok(runs === was, "stopped: no more");
});
await part("its folders", async () => {
  const dir = join(home, "acc"), ours = join(dir, "accounts", `claude-${"a".repeat(16)}`), theirs = join(home, "mine"), posing = join(home, `claude-${"b".repeat(16)}`);
  for (const d of [ours, theirs, posing]) mkdirSync(d, { recursive: true }); for (const d of [ours, posing]) writeFileSync(join(d, ".sagebrush-host-account"), `${d.slice(-23)}\n`);
  writeFileSync(join(dir, "accounts.json"), JSON.stringify({ v: 1, data: { accounts: [{ id: "one", agent: "claude", configDir: ours }, { id: "two", agent: "claude", configDir: theirs }, { id: "three", agent: "claude", configDir: posing }] } }));
  const a = accountChoice(dir, () => {}), l = a.folders(), is = (id) => l.find((x) => x.agent === "claude" && x.id === id);
  ok(is("one")?.made === true && is("two")?.made === false && is("three")?.made === false && is("default")?.made === false && l.some((x) => x.agent === "codex" && !x.made), "only one it made, in its own place, is one it may remove from; the programs' own are there, and never such a one", l); a.stop();
});
const STUBS = new URL("./stubs/", import.meta.url).pathname; for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_STRICT_RESUME: "1", CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });
await part("a whole host", async () => {
  const dir = join(home, "whole"), acc = (i) => join(dir, "accounts", `claude-${String(i).repeat(16)}`);
  for (const i of [1, 2, 3]) { mkdirSync(acc(i), { recursive: true }); writeFileSync(join(acc(i), ".sagebrush-host-account"), `claude-${String(i).repeat(16)}\n`); }
  writeFileSync(join(dir, "accounts.json"), JSON.stringify({ v: 1, data: { accounts: [1, 2, 3].map((i) => ({ id: `s${i}`, agent: "claude", configDir: acc(i) })) } }));
  const start = (more = {}) => startHost({ dir, name: "Studio", work: join(home, "whole-w"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, ...more });
  let H = start(), k = 0; const { id: c } = H.chats.create("claude", "The greenhouse");
  const ends = () => H.chats.get(c).after(0, 100_000).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event), say = async (text) => { const x = ends().length; H.chats.send(c, { id: `p${++k}`, text }); await until(() => ends().length > x && !H.chats.isRunning(c), 15_000); return ends().at(-1); };
  const copies = (i) => (existsSync(join(acc(i), "projects")) ? readdirSync(join(acc(i), "projects"), { recursive: true }).map(String).filter((f) => f.endsWith(".jsonl")).map((f) => join(acc(i), "projects", f)) : []);
  await say("the tomatoes are in bed four");
  const first = [1, 2, 3].find((i) => copies(i).length), order = [first, ...[1, 2, 3].filter((i) => i !== first)], onto = (i) => { H.stop(); const f = join(dir, "chat-accounts.json"), j = JSON.parse(readFileSync(f, "utf8")); const key = Bun.CryptoHasher.hash("sha256", `claude\0${acc(i)}`, "hex").slice(0, 16); j.data.chats = j.data.chats.map((x) => ({ ...x, id: `s${i}`, key })); writeFileSync(f, JSON.stringify(j)); H = start(); };
  for (const i of order.slice(1)) { onto(i); await say(`now on ${i}`); }
  ok(order.every((i) => copies(i).length === 1), "moved twice: a copy in each folder", order.map((i) => copies(i).length));
  const run = (o = {}) => ({ places: () => H.accounts.folders(), chats: () => H.chats.metas(), on: (a, id) => H.accounts.isOn(a, id), running: (id) => H.chats.isRunning(id), log: () => {}, ...o });
  ok((await olderOnce(run(), "remove")).go === 0, "moved today: nothing goes");
  const r = await olderOnce(run({ now: () => Date.now() + 2 * DAY }), "remove");
  ok(r.gone === 1 && copies(order[0]).length === 0 && copies(order[1]).length === 1 && copies(order[2]).length === 1, "two days later: the first one goes, the other two stay", r);
  const size = statSync(copies(order[2])[0]).size; onto(order[0]); const e = await say("back where it began");
  ok(e.outcome === "completed" && copies(order[0]).length === 1 && statSync(copies(order[0])[0]).size > size && !H.chats.get(c).after(0, 1e5).some((x) => x.method === "chat.notice" && /new session/.test(x.params.text)), "it goes back to the one whose copy is gone: it goes on from all it had, and nothing is said", e);
  H.stop();
});
done();
