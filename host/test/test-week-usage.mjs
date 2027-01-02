// ci: checks.1 order=77 runner=bun
// How the weekly limits of the host's sign-ins are used (agents/week-book.ts, ask-limits.ts, accounts.ts weeks): each number
// kept with its time, over a restart and another account's sign-in; the programs asked, without a turn, for a sign-in no
// agent works on (stand-ins, by the protocols of the real ones); and the verb and the agents' tool that tell it.
//   bun host/test/test-week-usage.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { accountChoice, ACCOUNTS } from "../src/agents/accounts.ts";
import { askLimits } from "../src/agents/ask-limits.ts";
import { WEEK_DAYS, WeekBook } from "../src/agents/week-book.ts";
import { startHost } from "../src/main.ts";
import { writeState } from "../src/state-file.ts";
import { usageText } from "../src/tools/usage-tools.ts";
import { ratesShown, weekRate } from "../../web/workspace/agent-chat/week-rate.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("week-usage");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = tempHome(), HOUR = 3_600_000, DAY = 24 * HOUR, now = Date.now(), secs = (ms) => Math.floor(ms / 1000);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
process.env.CLAUDE_CONFIG_DIR = join(home, "claude-own"); process.env.CODEX_HOME = join(home, "codex-own");

await part("the book", async () => {
  const f = join(home, "book.json"), R = secs(now + 3 * DAY), m = (u, more = {}) => ({ id: "a", seven_day: { utilization: u, resets_at: R }, whose: "one", ...more });
  let B = new WeekBook(f, () => {}, now - 30 * HOUR);
  B.note("claude/a", { id: "a" }, true, now - 30 * HOUR);
  ok(B.of("claude/a", now) === undefined && !existsSync(f), "no number said: nothing is noted");
  for (const [h, u] of [[29, 0.1], [26, 0.2], [20, 0.2], [10, 0.4], [4, 0.4]]) B.note("claude/a", m(u), true, now - h * HOUR);
  B.note("claude/a", m(0.4), false, now - HOUR);
  const want = [[now - 26 * HOUR, 0.2, R * 1000], [now - 20 * HOUR, 0.2, R * 1000], [now - 10 * HOUR, 0.4, R * 1000], [now - 4 * HOUR, 0.4, R * 1000]];
  ok(same(B.of("claude/a", now)?.samples, want) && B.since === now - 30 * HOUR, "of the last day: the number before it, each change, and when each was last heard before it", B.of("claude/a", now));
  B = new WeekBook(f, () => {}, now);
  ok(same(B.of("claude/a", now)?.samples.slice(0, 3), want.slice(0, 3)) && B.since === now - 30 * HOUR, "…also after a restart, with since when", B.of("claude/a", now));
  B.note("claude/a", m(0.05, { whose: "two" }), true, now - HOUR);
  ok(same(B.of("claude/a", now)?.samples.map((x) => x[1]), [0.05]) && B.gone(now).length === 1 && B.gone(now)[0].of === "one", "another account under the same id begins anew, and what the one before used is still there", [B.of("claude/a", now), B.gone(now)]);
  B.note("codex/c", { id: "c", seven_day: { utilization: 0.5, resets_at: R }, whose: "?ChatGPT" }, true, now);
  ok(B.of("codex/c", now)?.of === undefined, "a name that every sign-in has isn't told as whose it is");
  B.marked("codex/c", "x"); const x = B.of("codex/c", now)?.of; B.marked("codex/c", "y");
  ok(x === "x" && B.of("codex/c", now) === undefined && B.gone(now).some((g) => g.of === "x"), "…what its program says when it's asked is");
  B.note("claude/a", m(0.06, { whose: "two" }), true, now + 30 * DAY);
  ok(B.gone(now + 30 * DAY, WEEK_DAYS).length === 0 && JSON.parse(readFileSync(f, "utf8")).data.subs.length === 1, "four weeks later the old ones are dropped", readFileSync(f, "utf8"));
  const f2 = join(home, "book2.json"); for (const [h, u] of [[72, 0.1], [1, 0.1], [0, 0.7]]) new WeekBook(f2, () => {}, now - 72 * HOUR).note("claude/a", m(u, { seven_day: { utilization: u, resets_at: secs(now + 2 * DAY) } }), true, now - h * HOUR);
  const three = new WeekBook(f2, () => {}, now).of("claude/a", now)?.samples.map((x) => [(now - x[0]) / HOUR, x[1]]);
  ok(same(three, [[72, 0.1], [1, 0.1], [0, 0.7]]), "a number that only held, and then a restart: when it was last heard is still known", three);
  // (each start says the pool's number again first, as one not heard just now; and another's is written just before)
  const f3 = join(home, "book3.json"), open = (at) => { const b = new WeekBook(f3, () => {}, at); b.note("claude/a", m(0.1), false, at); return b; }, MIN = 60_000;
  new WeekBook(f3, () => {}, now - 72 * HOUR).note("claude/a", m(0.1), true, now - 72 * HOUR);
  let P = open(now - 61 * MIN); P.note("claude/b", { ...m(0.3), whose: "b" }, true, now - 61 * MIN); P.note("claude/a", m(0.1), true, now - 60 * MIN);
  P = open(now - 45 * MIN); P.note("claude/a", m(0.7), true, now);
  const held = P.of("claude/a", now)?.samples.map((x) => [(now - x[0]) / MIN, x[1]]);
  ok(same(held, [[72 * 60, 0.1], [60, 0.1], [0, 0.7]]), "…also when it was heard a minute after a start, and the host stopped soon after", held);
  writeFileSync(f, '{"v":99,"data":{}}'); const said = [], N = new WeekBook(f, (s) => said.push(s), now); N.note("claude/a", m(0.3), true, now);
  ok(said.length === 1 && N.of("claude/a", now)?.samples.length === 1 && readFileSync(f, "utf8") === '{"v":99,"data":{}}', "a newer host's file is left as it is, and it's counted all the same", said);
});

// ---- stand-ins that answer as the real programs do, from files beside them
const bin = join(home, "bin"); mkdirSync(bin);
const stand = (name, body) => { const f = join(bin, name); writeFileSync(f, `#!/usr/bin/env node\nconst fs = require("fs"), args = process.argv.slice(2), at = process.env.${name === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"}, say = (o) => console.log(JSON.stringify(o)), has = (f) => { try { return fs.readFileSync(at + "/" + f, "utf8"); } catch { return null; } };\nconst lines = (f) => require("readline").createInterface({ input: process.stdin }).on("line", (l) => f(JSON.parse(l)));\n${body}`, { mode: 0o755 }); return f; };
const CODEX = stand("codex", `
if (args[0] === "login") { console.error(has("who") ? "Logged in using ChatGPT" : "Not logged in"); process.exit(has("who") ? 0 : 1); }
if (args[0] === "logout") { fs.rmSync(at + "/who"); process.exit(0); }
if (args[0] === "--version") { console.log("codex-cli 9.9.9"); process.exit(0); }
fs.appendFileSync(at + "/asked", "x"); let ready = false;
lines((m) => {
  if (m.method === "initialize") return say({ id: m.id, result: {} });
  if (m.method === "initialized") return void (ready = true);
  if (!ready) return say({ id: m.id, error: { code: -1, message: "Not initialized" } });
  if (m.method === "account/read") return say({ id: m.id, result: { account: { type: "chatgpt", email: has("who"), planType: "pro" } } });
  if (m.method !== "account/rateLimits/read") return say({ id: m.id, error: { code: -32601, message: "no" } });
  const r = has("limits"); if (r === "hangs") return; if (!r) return say({ id: m.id, error: { code: -32600, message: "authentication required" } });
  say({ method: "configWarning", params: {} }); say({ id: m.id, result: JSON.parse(r) });
});`);
const CLAUDE = stand("claude", `
if (args[0] === "auth") { const w = has("who"); console.log(JSON.stringify({ loggedIn: !!w, email: w, orgId: "o" })); process.exit(0); }
if (args[0] === "--version") { console.log("9.9.9 (Claude Code)"); process.exit(0); }
fs.appendFileSync(at + "/asked", "x");
lines((m) => { if (m.type === "user") fs.appendFileSync(at + "/turns", "x"); const r = has("limits"); say({ type: "control_response", response: r ? { subtype: "success", request_id: m.request_id, response: JSON.parse(r) } : { subtype: "error", request_id: m.request_id, error: "no" } }); });`);
const place = (name, files) => { const d = join(home, name); mkdirSync(d, { recursive: true }); for (const [k, v] of Object.entries(files)) writeFileSync(join(d, k), typeof v === "string" ? v : JSON.stringify(v)); return d; };
const R = secs(now + 2 * DAY), win = (p, mins, r = R) => ({ usedPercent: p, windowDurationMins: mins, resetsAt: r }), codexSays = (primary, secondary = null, more = {}) => ({ rateLimits: { primary, secondary }, accountId: "w", ...more });

await part("the programs asked", async () => {
  const ask = (k, d, off, ms) => askLimits(k, k === "codex" ? CODEX : CLAUDE, { [k === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"]: d }, home, off, ms);
  const week = (r) => r?.infos.find((x) => x.rateLimitType === "seven_day");
  const a = await ask("codex", place("cx-a", { who: "a@example.com", limits: codexSays(win(12, 300), win(34, 10080)) }));
  ok(week(a)?.utilization === 0.34 && week(a).resetsAt === R && a.infos.length === 2 && /^[0-9a-f]{32}$/.test(a.mark) && !JSON.stringify(a).includes("example"), "Codex: both windows, and whose they are as a hash alone", a);
  const b = await ask("codex", place("cx-b", { who: "b@example.com", limits: codexSays(win(56, 10080), null, { rateLimitsByLimitId: { other: { primary: win(1, 10080) }, codex: { primary: win(57, 10080), secondary: null } } }) }));
  ok(week(b)?.utilization === 0.57 && b.mark !== a.mark, "…a plan with a week alone, said first; Codex's own limit among several; another person of the same workspace is another", b);
  ok((await ask("codex", place("cx-a2", { who: "a@example.com", limits: codexSays(win(1, 10080)) }))).mark === a.mark, "…the same one on another computer is the same");
  ok(await ask("codex", place("cx-out", {})) === null, "…signed out: it says nothing");
  const t = Date.now(), late = await ask("codex", place("cx-slow", { who: "s@example.com", limits: "hangs" }), undefined, 700);
  ok(late === null && Date.now() - t < 5000, "…one that doesn't answer is let go", [late, Date.now() - t]);
  const off = new AbortController(), p = ask("codex", place("cx-slow", {}), off.signal); setTimeout(() => off.abort(), 200);
  ok(await p === null, "…and one that's to end now ends");
  const d = place("cl-a", { who: "a@example.com", limits: { rate_limits: { five_hour: { utilization: 3, resets_at: new Date(R * 1000).toISOString() }, seven_day: { utilization: 41, resets_at: new Date(R * 1000).toISOString() } } } }), c = await ask("claude", d);
  ok(week(c)?.utilization === 0.41 && week(c).resetsAt === R && !existsSync(join(d, "turns")), "Claude Code: the same, and no turn", c);
  ok(await ask("claude", place("cl-none", { who: "n@example.com" })) === null && (await ask("claude", place("cl-null", { who: "n@example.com", limits: { rate_limits: null } })))?.infos.length === 0, "…one too old for it, and one with no numbers: nothing is made up");
});

await part("the host's sign-ins", async () => {
  const dir = join(home, "state"); mkdirSync(dir);
  const A = place("s-a", { who: "a@example.com", limits: codexSays(win(12, 300), win(34, 10080)) }), B = place("s-b", { who: "b@example.com" }), C = place("s-c", { who: "c@example.com", limits: codexSays(win(9, 10080)) }), O = place("s-out", { limits: codexSays(win(9, 10080)) });
  place("codex-own", { who: "own@example.com", limits: codexSays(win(70, 10080)) }); place("claude-own", { who: "me@example.com", limits: { rate_limits: { seven_day: { utilization: 41, resets_at: new Date(R * 1000).toISOString() } } } });
  const list = [{ id: "default", agent: "codex" }, ...[["a", A], ["b", B], ["c", C], ["out", O], ["a-again", A]].map(([id, configDir]) => ({ id, agent: "codex", configDir }))];
  writeState(join(dir, "accounts.json"), ACCOUNTS, { accounts: list });
  const H = startHost({ dir, name: "lab", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", programs: { which: (n) => join(bin, n), platform: "none-none" }, limits: { firstMs: 50, everyMs: 200, oldMs: 700 }, log: () => {} });
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  const weeks = async () => (await client.call("usage.weeks", {})).result, asked = (d) => (existsSync(join(d, "asked")) ? readFileSync(join(d, "asked"), "utf8").length : 0);
  let w; await until(async () => { w = await weeks(); return w.subs.filter((s) => s.samples.length).length === 4 && asked(B) > 0; }, 20_000);
  const by = (id, k = "codex") => w.subs.find((s) => s.agent === k && s.id === id && !s.gone), last = (s) => s?.samples.at(-1)?.[1];
  ok(last(by("default")) === 0.7 && last(by("a")) === 0.34 && last(by("c")) === 0.09 && last(by("default", "claude")) === 0.41, "each signed-in one is asked, without a chat: the page has its number", w);
  ok(by("b")?.samples.length === 0 && !by("out") && asked(O) === 0, "one that doesn't say is there without a number; one that's signed out isn't asked", w.subs);
  ok(!by("a-again") && new Set(w.subs.map((s) => s.of).filter(Boolean)).size === 4, "two entries of one folder are one; whose each is, is told", w.subs);
  ok(!JSON.stringify(w.subs.map(({ who: _, ...s }) => s)).includes("example.com") && !JSON.stringify(w).includes(home), "no address but in the name the page has anyway, and no folder");
  ok(w.now >= w.since && w.now - w.since < 60_000 && Math.abs(w.now - Date.now()) < 5000, "since when it's noted, and the host's time");
  const n = asked(B); await until(() => asked(A) >= 3, 15_000);
  ok(asked(B) - n < asked(A), "one that doesn't answer is asked less and less often", [asked(A), n, asked(B)]);
  const said = await H.tools.call("cccccccccccccccc", "usage_rate", {}).catch((e) => String(e)), text = typeof said === "string" ? said : said.text;
  ok(/^Claude: 1 of 1 subscription with room now\. About 0\.6 of 1 weekly limit left\./.test(text) && /\nCodex: 3 of 3 subscriptions with room now\. About 1\.9 of 3 weekly limits left\. No weekly number yet: b\./.test(text) && /isn't known yet/.test(text), "an agent's tool says the same in words, and no rate this early", text);
  // ---- signed out
  const c = (await client.call("accounts.list", {})).result.agents.find((x) => x.agent === "codex").accounts.find((x) => x.id === "c");
  writeFileSync(join(C, "limits"), "hangs"); const k = asked(C); await until(() => asked(C) > k, 15_000);
  H.accounts.weeks(); const t = Date.now(), out = await client.call("accounts.signout", { agent: "codex", id: "c", key: c.key });
  w = await weeks();
  ok(Date.now() - t < 20_000, "signing out ends its asking first, and doesn't wait for it", [out, Date.now() - t]);
  ok(out.result?.signedOut === true && w.subs.filter((s) => s.id === "c").every((s) => s.gone) && w.subs.some((s) => s.id === "c" && s.samples.length), "…what it had used still counts, and it's not one of those here", [out, w.subs]);
  H.stop();
  const again = accountChoice(dir, () => {}); const back = again.weeks().subs.find((s) => s.id === "a");
  ok(last(back) === 0.34 && existsSync(join(dir, "week-usage.json")), "a host that starts again has the numbers", back);
  ok(/No subscription is signed in/.test(usageText({ now, since: now, subs: [] })), "with none: said so");
});

await part("whose number it is", async () => {
  // (a program that answers when the test lets it)
  const setUp = async (name, ids, oldMs = 150) => {
    const dir = join(home, name); mkdirSync(dir); const d = join(dir, "x"); mkdirSync(d);
    writeState(join(dir, "accounts.json"), ACCOUNTS, { accounts: ids.map((id) => ({ id, agent: "codex", configDir: d })) });
    const S = { asks: [], who: "ChatGPT", dir };
    const programs = { findAsync: async (k) => (k === "codex" ? { bin: "x", version: "9", how: "host", pathDirs: [] } : null), find: () => null, statusAsync: async () => ({ signedIn: true, who: S.who }), signOutAsync: async () => true, signInCommand: () => null };
    S.A = accountChoice(dir, () => {}, { programs, limits: { firstMs: 10, everyMs: 50, oldMs, ask: (k, b, e, c, off) => new Promise((r) => { S.asks.push((v) => r(v)); }) } });
    await S.A.list(); return S;
  };
  const say = (used, r = R) => ({ rateLimitType: "seven_day", status: "allowed", utilization: used, resetsAt: r }), at = (S) => S.A.weeks().subs.filter((x) => !x.gone), last = (S) => at(S)[0]?.samples.at(-1)?.[1];
  const a = await setUp("late", ["a"]); await until(() => a.asks.length === 1);
  await a.A.refresh("codex", "a"); a.asks[0]({ infos: [say(0.95)], mark: "A" });
  await until(() => a.asks.length === 2, 5000); ok(last(a) === undefined, "signed in anew while its program was asked: that answer isn't the new account's", a.A.weeks());
  a.asks[1]({ infos: [say(0.1)], mark: "B" }); await until(() => last(a) === 0.1); ok(at(a)[0].of === "B", "…its own is", a.A.weeks());
  await until(() => a.asks.length === 3, 5000); a.asks[2]({ infos: [{ rateLimitType: "five_hour", status: "allowed", utilization: 0.2, resetsAt: R }], mark: "C" });
  await until(() => a.A.weeks().subs.some((x) => x.gone && x.of === "B"));
  ok(at(a).every((x) => !x.samples.length) && a.A.weeks().subs.length === 2, "another account with no week said: the one before's isn't taken for it", a.A.weeks()); a.A.stop();
  const g = await setUp("guess", ["a"]); await until(() => g.asks.length === 1); g.asks[0]({ infos: [say(0.6)], mark: "G" }); await until(() => last(g) === 0.6);
  g.A.report("codex", "a", { status: "rejected" }); const no = at(g)[0]; g.A.report("codex", "a", { rateLimitType: "five_hour", status: "rejected", utilization: 1, resetsAt: secs(now + HOUR) }); const until1 = at(g)[0]; g.A.stop();
  ok(no.limited > now && no.unsaid === true && until1.limited === secs(now + HOUR) * 1000 && !until1.unsaid, "limited, and it didn't say until when: the host's guess is told as one", [no, until1]);
  const sum = (...l) => weekRate(l.map((x) => ({ name: "a", who: "a", since: now, samples: [], ...x })), now).subs[0];
  ok(sum({ limited: now + 5, unsaid: true }).unsaid === true && sum({ limited: now + 5, unsaid: true }, { limited: now + 5 }).unsaid === undefined && sum({ limited: now + 9, unsaid: true }, { limited: now + 5 }).unsaid === true, "…in the sums too");
  // (its answers are given here one by one: two without a number, then one with)
  const v = await setUp("vain", ["a"], 20); await until(() => v.asks.length === 1); const before = at(v)[0]; v.asks[0](null); await until(() => v.asks.length === 2, 5000);
  const first = at(v)[0].failing; await sleep(30); v.asks[1](null); await until(() => v.asks.length === 3, 5000); const still = at(v)[0].failing; v.asks[2]({ infos: [say(0.3)], mark: "V" }); await until(() => last(v) === 0.3);
  ok(before.failing === undefined && first >= now && still === first && at(v)[0].failing === undefined, "asked in vain: since when is told, the first time of them, until it says a number", [before, first, still, at(v)[0]]);
  const five = (used, r = R) => { v.A.report("codex", "a", { rateLimitType: "five_hour", status: "allowed", utilization: used, resetsAt: r }); return at(v)[0].rose; };
  const none = [five(0.15), five(0.14), five(0.15)], rose = five(0.16); await sleep(5); const later = [five(0.15), five(0.16)], anew = five(0.01, R + 5 * 3600);
  await until(() => v.asks.length === 4, 5000); v.asks[3]({ infos: [say(0.3), { rateLimitType: "five_hour", status: "allowed", utilization: 0.2, resetsAt: R + 5 * 3600 }], mark: "W" }); await until(() => at(v)[0]?.of === "W"); const other = at(v)[0].rose;
  five(0.3, R + 5 * 3600); const again = at(v)[0].rose; await v.A.signOut("codex", "a"); v.A.report("codex", "a", { rateLimitType: "five_hour", status: "allowed", utilization: 0.4, resetsAt: R + 5 * 3600 });
  const out = v.A.weeks().subs.filter((x) => x.rose); v.A.stop();
  ok(other === undefined && again >= now && !out.length, "another account under the same id, or signed out: what the one before used in its 5 hours says nothing of it", [other, again, out]);
  ok(none.every((x) => x === undefined) && rose >= now && later.every((x) => x === rose) && anew > rose, "its 5 hours: when they last rose, and one percent back and up again is no rise", [none, rose, later, anew]);
  const q = await setUp("soon", ["a"], 600_000); await until(() => q.asks.length === 1);
  await q.A.refresh("codex", "a"); q.asks[0](null); await sleep(1000);
  ok(q.asks.length === 2, "…and the new one is asked at once, not when the one before would be again", q.asks.length); q.A.stop();
  const z = await setUp("off", ["a"]); await until(() => z.asks.length === 1); z.A.choice({ ask: false }); z.asks[0]({ infos: [say(0.5)], mark: "Z" }); await sleep(600); const quiet1 = z.asks.length;
  z.A.choice({ ask: true }); ok(quiet1 === 1 && last(z) === undefined && await until(() => z.asks.length === 2, 5000), "asking turned off: no program is asked, and what's on its way isn't taken; on again: it is", [quiet1, last(z)]); z.A.stop();
  const t = await setUp("twice", ["one", "two"]); await until(() => t.asks.length === 1);
  t.A.report("codex", "two", say(0.2)); t.A.report("codex", "one", say(0.4));
  t.asks[0](null); await sleep(30); const k = t.asks.length;
  for (let i = 0; i < 40 && t.asks.length === k; i++) { t.A.report("codex", "one", say(0.4)); await sleep(20); }
  ok(t.asks.length > k, "heard of all the time, and still asked once whose it is", t.asks.length); t.asks.at(-1)(null);
  await t.A.signOut("codex", "one"); const l = t.A.weeks().subs;
  ok(l.length === 1 && l[0].gone && l[0].samples.map((x) => x[1]).join().startsWith("0.2,0.4"), "one folder listed twice: noted once, and gone once", l); t.A.stop();
});

await part("in words", async () => {
  const say = (used, more = []) => usageText({ now, since: now - 2 * DAY, subs: [{ agent: "claude", id: "a", samples: [[now - DAY, used[0], now + DAY], [now, used[1], now + DAY]] }, ...more] }), b = { agent: "claude", id: "b", samples: [] };
  const t = say([0.09, 0.25]);
  ok(/^Claude: 1 of 1 .* 0\.16 weekly limits used a day over the last 24 hours; 0\.14 a day renew\..* one more or less decides it\. The most that lasts the coming week: 0\.16 a day/.test(t), "a rate just under the most that lasts isn't shown as more than that", t);
  const part = say([0.09, 0.25], [{ agent: "claude", id: "new", samples: [[now - 2 * HOUR, 0.1, now + DAY], [now, 0.2, now + DAY]] }]);
  ok(/At least 0\.24 weekly limits used a day over the last 24 hours/.test(part) && /some of the use isn't known yet/.test(part) && !/they last|used up/.test(part), "where some of the use isn't known: at least", part);
  const idle = say([0.3, 0.3]), short = usageText({ now, since: now - DAY, subs: [0.81, 0.76].map((u, i) => ({ agent: "claude", id: `${i}`, samples: [[now - 3.1 * HOUR, u, now + (70 + i) * HOUR], [now, u, now + (70 + i) * HOUR]] })) });
  ok(/ Under 0\.01 weekly limits used a day over the last 24 hours/.test(idle) && !/\b0 weekly/.test(idle), "no step of a percent in a day: under so much, never 0", idle);
  ok(/ Under 0\.16 weekly limits used a day over the 3 hours/.test(short) && /Whether that lasts can't be said/.test(short) && !/they last|times the rate/.test(short), "…and in three hours that leaves open whether it lasts", short);
  const near = say([0.715, 0.86]);
  ok(/one more or less decides it/.test(near) && !/used up|they last/.test(near), "a percent decides whether it lasts: neither is said", near);
  const quiet = usageText({ now, since: now - DAY, subs: [{ agent: "claude", id: "a", samples: [[now - 9 * HOUR, 0.2, now + DAY], [now - 5 * HOUR, 0.4, now + DAY]] }] });
  ok(/ About 1\.2 weekly limits used a day over the 4 hours/.test(quiet) && /The oldest of these numbers is from 5 hours ago/.test(quiet), "not heard for five hours: the rate is over the time before", quiet);
  const all = say([0.5, 1]), some = say([0.5, 1], [b]);
  ok(/All are used up now\./.test(all) && /No weekly number yet: b\./.test(some) && /All with a known number are used up now\./.test(some), "one that's unknown isn't said to be used up", [all, some]);
  const low = [0.016, 0.0159, 0.26, 0.004, 1.99].map((perDay) => [perDay, ratesShown({ perDay, lasts: 3, least: true }).perDay]);
  ok(low.every(([x, s]) => +s > 0 && +s <= x) && low[0][1] === "0.01" && low[2][1] === "0.26" && low[3][1] === "0.004", "what's at least so much isn't rounded up", low);
  const pairs = [[0.16, 1 / 6], [0.1664, 0.16666], [0.1641, 0.1638], [2.04, 1.96], [1.95, 1.97], [0.0004, 2]].map(([perDay, lasts]) => [perDay, lasts, ratesShown({ perDay, lasts })]);
  ok(pairs.every(([p, l, s]) => p <= l === +s.perDay <= +s.lasts && +s.lasts <= l && +s.perDay > 0), "what's shown says which of the two is the higher, and never more than what lasts", pairs);
});
done();
