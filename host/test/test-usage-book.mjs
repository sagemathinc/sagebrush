// What the host's agents used, added up (host/src/chats/usage-book.ts), and its verbs, usage.get and usage.rows: each
// turn's last record counted once, live or from the logs, through restarts, kills and a lost or damaged file; days where the
// person is, a turn all on the day it ended, as the page has its own; a removed conversation's sums kept; numbers and ids only; the person's paired clients only.
//   bun host/test/test-usage-book.mjs
// ci: checks.1 order=67 runner=bun
import { Database } from "bun:sqlite";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ConversationLog } from "../src/chats/log.ts";
import { dayIn, QUARTER_HOUR, MAX_CHATS, PAGE_ROWS, UsageBook } from "../src/chats/usage-book.ts";
import { usesOf } from "../../web/workspace/agent-chat/use-sums.ts";
import { dayAt, dayOf, mineOf } from "../../web/agents/usage/data.ts";
import { PRICES_VERSION } from "../../web/workspace/agent-chat/prices.ts";
import { ownEntries } from "../src/release/own.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("usage-book");
const home = tempHome();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const OPUS = "claude-opus-5-6", T0 = Date.UTC(2026, 11, 20, 12);
const LETTERS = "abcdefghijklmnopqrstuvwxyz234567", idOf = (n) => { let s = ""; for (let i = 0; i < 16; i++) { s = LETTERS[n % 32] + s; n = Math.floor(n / 32); } return s; };
let k = 0, clock = T0;
const realNow = Date.now;
/** Logs on disk with a book beside them, its events told to it as the host's are. (The logs' times are `clock`.) */
const world = () => {
  const dir = join(home, `w${++k}`), chats = join(dir, "chats"), logs = new Map(), said = [];
  mkdirSync(chats, { recursive: true });
  const w = { dir, chats, logs, said, B: null };
  const hook = (l) => { l.onEvent = (e) => w.B?.added(e); };
  w.read = () => { logs.clear(); for (const n of readdirSync(chats)) if (/^[a-z2-7]{16}$/.test(n)) { const l = new ConversationLog(join(chats, n)); hook(l); logs.set(n, l); } };
  w.chat = (n, agent = "claude") => { const id = idOf(n), l = new ConversationLog(join(chats, id), { id, agent, title: "Secret title", created: T0, updated: T0, session: "00000000-0000-4000-8000-000000000000", started: true, log: 1 }); hook(l); logs.set(id, l); return id; };
  w.say = (id, turn, event) => { Date.now = () => clock; try { return logs.get(id).append("turn.event", { turn_id: turn, agent: logs.get(id).meta.agent, event }); } finally { Date.now = realNow; } };
  w.turn = (id, turn, ...uses) => { w.say(id, turn, { type: "turn_started" }); w.say(id, turn, { type: "text_delta", message: "m", revision: 0, text: 'my "type":"turn_usage" words' }); for (const u of uses) w.say(id, turn, u); w.say(id, turn, { type: "turn_finished", outcome: "completed" }); logs.get(id).close(); };
  w.start = async () => { w.B = new UsageBook({ dir: join(dir, "usage"), chatsDir: chats, ids: () => [...logs.keys()], get: (id) => logs.get(id) ?? null, log: (s) => said.push(s) }); await w.B.done(); return w.B; };
  w.again = async (between) => { w.B?.stop(); await between?.(); w.read(); return w.start(); };
  w.remove = (id) => { const l = logs.get(id); mkdirSync(join(chats, ".removed"), { recursive: true }); renameSync(l.dir, join(chats, ".removed", `${id}-${T0}`)); logs.delete(id); l.onEvent = null; w.B?.removed(id); };
  w.all = (tz = "UTC") => { const { reading, ...a } = w.B.get({ from: 0, to: T0 * 2, tz }); return a; };
  return w;
};
const rec = (models, more = {}) => ({ type: "turn_usage", usage: { input_tokens: 0, output_tokens: 0 }, models, ...more });
const use = (i, o, more = {}) => ({ model: OPUS, effort: "medium", input_tokens: i, output_tokens: o, ...more });

// ================= one record
ok(same(usesOf("claude", rec([use(1000, 500, { cache_read_tokens: 2000, cache_write_tokens: 300, cache_write_1h_tokens: 200, thinking_tokens: 50, cost_usd: 0.0165 })], { paid: "plan" })),
  [{ agent: "claude", model: OPUS, src: "", paid: "plan", input: 1000, read: 2000, write: 300, write1h: 200, output: 500, thinking: 50, usd: 0.0165, none: 0, guess: 0, missingSearches: 0 }]), "a record: each kind of token, and the cost its program said");
ok(same(usesOf("codex", rec([{ model: "gpt-6.3-astra", input_tokens: 10_000, output_tokens: 3000, est_usd: 5, prices: "2026-01-01" }, { model: "gpt-new", input_tokens: 7, output_tokens: 1 }])).map((x) => [x.model, x.usd, x.none]),
  [["gpt-6.3-astra", 5, 0], ["gpt-new", 0, 8]]), "…a cost by the prices of its day; a model with no price known: its tokens, said to have none");
ok(same(usesOf("open", rec([{ model: "z/glm", from: "own", input_tokens: 5, output_tokens: 1 }, { model: "z/glm", from: "openrouter", input_tokens: 5, output_tokens: 1, cost_usd: 0.1 }, { model: "q", from: "browser", input_tokens: 5, output_tokens: 1 }])).map((x) => [x.src, x.usd, x.none]),
  [["own", 0, 6], ["openrouter", 0.1, 0], ["browser", 0, 0]]), "…open models by where they ran: a cost only as their provider said it, and none in a browser");
ok(same(usesOf("claude", { type: "turn_usage", usage: { input_tokens: 10, output_tokens: 5, cache_read_tokens: 3 } }, OPUS), [{ agent: "claude", model: OPUS, src: "", paid: "", input: 10, read: 3, write: 0, write1h: 0, output: 5, thinking: 0, usd: 0, none: 18, guess: 0, missingSearches: 0 }]), "a record from before models were in it: its tokens, with no cost made up");
ok(same(usesOf("claude", rec([{ model: "<b>x</b>", input_tokens: -4, output_tokens: "9" }])), []), "…one that says nothing sane: nothing");

{
  const w = world(), a = w.chat(1), b = w.chat(2, "codex");
  w.turn(a, "t1", rec([use(100, 10, { cost_usd: 1 })], { paid: "plan" }));
  w.turn(a, "t2", rec([{ model: "z/glm", from: "openrouter", input_tokens: 5, output_tokens: 1, cost_usd: 0.25 }]));
  w.turn(a, "t3", rec([use(100, 10, { cost_usd: 2 })], { paid: "extra" }));
  w.turn(b, "t1", rec([use(100, 10, { cost_usd: 4 })], { paid: "plan" }));
  await w.start();
  const x = w.all(), of = (id) => { const c = x.chats.find((y) => y.chat === id); return [c.usd, c.spent, c.guess]; };
  ok(x.split === true && same(of(a), [3.25, 2.25, 2]) && same(of(b), [4, undefined, undefined]), "a conversation's cost: how much of it was charged by the token, and how much of that is an estimate; a subscription's is neither", x.chats);
  w.B.stop();
}

{
  const w = world(), a = w.chat(1, "open"), model = { model: "m/one", from: "openrouter", input_tokens: 10000, output_tokens: 1000 };
  w.turn(a, "a", rec([{ ...model, est_usd: 0.014, prices: "2026-12-20" }]));
  w.turn(a, "b", rec([{ ...model, cost_usd: 0.02 }]));
  w.turn(a, "c", rec([model]));
  await w.start();
  await w.again();
  const raw = w.all(), rows = w.B.rows({ from: 0, to: T0 * 2, tz: "UTC" }, 0).rows;
  ok(raw.chats[0].guess === 0.014 && raw.chats[0].spent === 0.034 && raw.days.some((d) => d.guess === 0.014) && rows.some((r) => r.guess === 0.014), "a saved OpenRouter estimate stays marked in the chat, day and file after restart", raw);
  const { keepOpenPrices } = await import("../../web/workspace/agent-chat/prices.ts");
  const { hostAnswer } = await import("../../web/agents/usage/data.ts");
  const was = globalThis.localStorage, store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  try {
    keepOpenPrices([[model.model, { in: 1, out: 4, at: "2026-12-20" }]], "2026-12-20");
    const shown = hostAnswer(raw), c = shown.chats[0];
    ok(raw.chats[0].none === 11000 && !c.none && Math.abs(c.spent - 0.048) < 1e-9 && c.guess === 0.028 && shown.days.some((d) => d.guess === 0.014 && d.spent === 0.014 && !d.none),
      "the browser prices only the host's unpriced tokens, beside a report and an earlier estimate", shown);
  } finally { if (was) globalThis.localStorage = was; else delete globalThis.localStorage; }
  w.B.stop();
}

// ================= counted as it's logged, and the same from the logs
{
  const w = world(), a = w.chat(1), b = w.chat(2, "codex");
  w.turn(a, "t1", rec([use(100, 10, { cost_usd: 0.1 })]));
  await w.start();
  // (a long turn says what it used so far each minute: the last counts)
  w.turn(a, "t2", rec([use(50, 5, { cost_usd: 0.05 })]), rec([use(200, 20, { cost_usd: 0.2 }), { model: "claude-haiku-5-5", input_tokens: 9, output_tokens: 1, cost_usd: 0.01 }]));
  clock += 86_400_000;
  w.turn(b, "t1", rec([{ model: "gpt-new", input_tokens: 40, output_tokens: 2 }], { paid: "plan" }));
  const live = w.all();
  ok(same(live.days, [{ day: "2026-12-20", agent: "claude", model: "claude-haiku-5-5", src: "", paid: "", input: 9, output: 1, usd: 0.01 }, { day: "2026-12-20", agent: "claude", model: OPUS, src: "", paid: "", input: 300, output: 30, usd: 0.3 }, { day: "2026-12-21", agent: "codex", model: "gpt-new", src: "", paid: "plan", input: 40, output: 2, none: 42 }]), "each day's: by agent and model, a turn's last record only", live.days);
  ok(same(live.chats, [{ chat: a, input: 309, output: 31, usd: 0.31, apart: 0.31 }, { chat: b, input: 40, output: 2, none: 42 }]) && live.more === 0 && live.first === T0, "…and each conversation's, the dearest first", live);
  await w.again();
  ok(same(w.all(), live), "started again: the same, nothing twice");
  await w.again(() => rmSync(join(w.dir, "usage"), { recursive: true }));
  ok(same(w.all(), live), "its file lost: the same again, from the logs");
  await w.again(() => writeFileSync(join(w.dir, "usage", "usage.db"), "not a database".repeat(1000)));
  ok(same(w.all(), live) && w.said.some((s) => /made again/.test(s)), "…or damaged", w.said);
  // (what was logged while the book wasn't there; a turn begun before)
  w.say(a, "t3", { type: "turn_started" }); w.say(a, "t3", rec([use(10, 1, { cost_usd: 1 })]));
  w.B.stop(); w.B = null;
  w.say(a, "t3", rec([use(30, 3, { cost_usd: 3 })])); w.say(a, "t3", { type: "turn_finished", outcome: "interrupted" });
  await w.again();
  ok(w.all().chats[0].input === 339 && w.all().chats[0].usd === 3.31, "a turn whose host was killed in the middle: what it said last, once", w.all().chats);

  // ---- a removed conversation
  const before = w.all();
  w.remove(a);
  ok(same(w.all().days, before.days) && same(w.all().chats[0], { chat: a, gone: true, ...Object.fromEntries(Object.entries(before.chats[0]).slice(1)) }), "removed: what it used stays, and it's said to be gone", w.all().chats);
  await w.again();
  ok(same(w.all().days, before.days), "…through a restart");
  await w.again(() => rmSync(join(w.dir, "usage"), { recursive: true }));
  ok(same(w.all().days, before.days) && w.all().chats.find((c) => c.chat === a)?.gone, "…and when the file is made again, from the log put aside", w.all().chats);
  w.B.stop();
  const bytes = readdirSync(join(w.dir, "usage")).map((f) => readFileSync(join(w.dir, "usage", f), "latin1")).join("");
  ok(bytes.includes(a) && !/Secret|title|words/.test(bytes), "its file has ids and numbers: no title, no word of what was said");
}

// ================= days where the person is
{
  const w = world(), a = w.chat(3);
  await w.start();
  // (22:30 on the 20th in Los Angeles is 06:30 on the 21st in UTC, and noon in Kolkata)
  clock = Date.UTC(2026, 11, 21, 6, 30);
  w.turn(a, "t1", rec([use(1, 0)]));
  clock += 5400_000;
  w.turn(a, "t2", rec([use(10, 0)]));
  const by = (tz) => w.all(tz).days.map((d) => [d.day, d.input]);
  ok(same(by("UTC"), [["2026-12-21", 11]]) && same(by("America/Los_Angeles"), [["2026-12-20", 1], ["2026-12-21", 10]]), "a turn is on the day it was where the person is", [by("UTC"), by("America/Los_Angeles")]);
  const day = { from: Date.UTC(2026, 11, 20, 18, 30), to: Date.UTC(2026, 11, 21, 18, 30), tz: "Asia/Kolkata" };
  ok(w.B.get(day).days[0]?.input === 11 && w.B.get({ ...day, from: day.from - 86_400_000, to: day.from }).days.length === 0, "…also where a day begins at half past");
  ok(dayIn("America/New_York")(Date.UTC(2026, 10, 1, 4) / QUARTER_HOUR) === "2026-11-01" && dayIn("America/New_York")(Date.UTC(2026, 10, 2, 4, 30) / QUARTER_HOUR) === "2026-11-01", "…and on the day the clocks change");
  w.B.stop();
}

// ================= a turn that goes on past midnight
{
  const w = world(), a = w.chat(6), days = () => w.all().days.map((d) => [d.day, d.paid, d.input, d.usd]), want = [["2026-12-21", "extra", 120, 0.12]];
  await w.start();
  clock = Date.UTC(2026, 11, 20, 23, 59);
  w.say(a, "t1", { type: "turn_started" }); w.say(a, "t1", rec([use(100, 0, { cost_usd: 0.1 })], { paid: "plan" }));
  ok(same(days(), [["2026-12-20", "plan", 100, 0.1]]), "a turn still running, before midnight: on that day so far", days());
  await w.again();
  clock += 60_000;
  w.say(a, "t1", rec([use(120, 0, { cost_usd: 0.12 })], { paid: "extra" })); w.say(a, "t1", { type: "turn_finished", outcome: "completed" });
  const rows = () => w.B.rows({ from: 0, to: T0 * 2, tz: "UTC" }, 0).rows.map((r) => [r.day, r.paid, r.input, r.usd]);
  ok(same(days(), want) && same(rows(), want) && w.all().first === clock, "…its last record after midnight: all of it there, once, and nothing left or taken off the day before", [days(), rows(), w.all().first]);
  ok(same(w.all().chats, [{ chat: a, input: 120, usd: 0.12, guess: 0.12, spent: 0.12 }]) && w.B.get({ from: 0, to: Date.UTC(2026, 11, 21), tz: "UTC" }).chats.length === 0, "…its conversation too", w.all().chats);
  await w.again(() => rmSync(join(w.dir, "usage"), { recursive: true }));
  ok(same(days(), want) && same(rows(), want), "…the same when it's made again from the logs", [days(), rows()]);
  // (one an older host left, which counted by the half hour: made again)
  await w.again(() => { const db = new Database(join(w.dir, "usage", "usage.db")); db.run("UPDATE used SET half = half / 2"); db.run("PRAGMA user_version = 1"); db.close(); });
  ok(same(days(), want), "…and one from an older version is", days());
  // (one from a host that was never released: the same version, other columns)
  await w.again(() => { const db = new Database(join(w.dir, "usage", "usage.db")); db.run("DROP TABLE used"); db.run("CREATE TABLE used (slot INTEGER NOT NULL, chat INTEGER NOT NULL, agent TEXT NOT NULL, PRIMARY KEY (slot, chat, agent)) WITHOUT ROWID"); db.run("CREATE INDEX by_chat ON used (chat)"); db.run("INSERT INTO used VALUES (1, 1, 'claude')"); db.close(); });
  ok(same(days(), want) && w.said.at(-1).includes("other ones"), "…and one with other columns under the same version", [days(), w.said.at(-1)]);
  const kept = w.said.length; await w.again(); ok(same(days(), want) && w.said.length === kept, "…once: what it made is kept", w.said.slice(kept));
  w.B.stop();
}

// ================= the same days as the page has for its own chats, in any zone
{
  const zone = process.env.TZ, w = world(), a = w.chat(7), turns = [], DAY = 86_400_000;
  await w.start();
  let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  // (around the days the clocks change there, and around the zones' midnights: each turn says twice what it used)
  const zones = [["Asia/Kathmandu", "2026-06-10"], ["Pacific/Chatham", "2026-04-05"], ["Pacific/Chatham", "2026-09-27"], ["Australia/Eucla", "2026-06-10"], ["Australia/Lord_Howe", "2026-10-04"], ["America/New_York", "2026-03-08"], ["America/New_York", "2026-11-01"], ["America/Santiago", "2026-09-06"], ["Europe/Berlin", "2026-10-25"], ["UTC", "2026-06-10"]];
  const starts = [];
  try {
    for (const [tz, day] of zones) { process.env.TZ = tz; for (const by of [-1, 0, 1, 2]) starts.push(dayAt(day, by)); }
    for (const at of [...new Set(starts)].sort((x, y) => x - y)) for (const off of [-1, 0, 1, 5 * 60_000 + rnd(9 * 60_000), 14 * 60_000]) {
      const n = turns.length + 1;
      clock = at + off; w.say(a, `t${n}`, rec([use(n, 0)]));
      clock += rnd(40 * 60_000); w.say(a, `t${n}`, rec([use(n * 2, 1)]));
      turns.push({ chat: a, agent: "claude", at: clock, event: rec([use(n * 2, 1)]) });
    }
    const off = [];
    for (const [tz, day] of zones) for (const by of [-1, 0, 1]) {
      process.env.TZ = tz;
      const from = dayAt(day, by), to = dayAt(day, by + 1), sum = (l) => l.map((d) => [d.day, d.input, d.output]), mine = sum(mineOf(turns, from, to).answer.days), its = sum(w.B.get({ from, to, tz }).days);
      if (!mine.length || !same(mine, its) || mine.some((d) => d[0] !== dayOf(from))) off.push([tz, day, by, mine, its]);
    }
    // (100 tokens at five past midnight in Kathmandu, 5:45 from UTC: today's, and none of yesterday's)
    process.env.TZ = "Asia/Kathmandu";
    const K = w.chat(8), today = dayAt("2026-12-20"), d = (from, to) => w.B.get({ from, to, tz: "Asia/Kathmandu" }).days.map((x) => [x.day, x.input]);
    clock = today + 5 * 60_000; w.turn(K, "t1", rec([use(100, 0)]));
    ok(same(d(today, today + DAY), [["2026-12-20", 100]]) && d(today - DAY, today).length === 0, "a day that begins at a quarter past or to: what was used just after midnight is that day's alone", [d(today, today + DAY), d(today - DAY, today)]);
    ok(!off.length, "each day has what the page's own counting has, in zones of quarter hours and where the clocks change", off.slice(0, 3));
  } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
  w.B.stop();
}

// ================= a model whose price came later
{
  const w = world(), a = w.chat(4), b = w.chat(5);
  clock = T0;
  w.turn(a, "t1", rec([use(1_000_000, 0)])); w.turn(b, "t1", rec([use(1_000_000, 0, { cost_usd: 9 })]));
  await w.start();
  w.remove(b);
  const right = w.all();
  // (as a host with an older table left it: no price then)
  await w.again(() => { const db = new Database(join(w.dir, "usage", "usage.db")); db.run("UPDATE used SET usd = 0, none = 1000000 WHERE chat = (SELECT n FROM chats WHERE id = ?)", [a]); db.run("UPDATE chats SET prices = '2020-01-01'"); db.close(); });
  ok(same(w.all(), right) && right.days[0].usd === 13, "a newer table of prices: a conversation that had a model without one is counted again, the others stay", [w.all(), right]);
  w.B.stop();
  const db = new Database(join(w.dir, "usage", "usage.db"));
  ok(db.query("SELECT DISTINCT prices FROM chats").all().map((x) => x.prices).join() === PRICES_VERSION, "…once");
  db.close();
}

// ================= any order of turns, restarts, kills, losses and removals: always what the logs say
{
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const w = world(), want = new Map(), open = new Map(); let n = 10, bad = null;
  await w.start();
  const total = () => { const s = {}; for (const [, x] of want) for (const [m, v] of Object.entries(x)) s[m] = (s[m] ?? 0) + v; return s; };
  for (let step = 0; step < 600 && !bad; step++) {
    const ids = [...w.logs.keys()], id = ids[rnd(ids.length)], r = rnd(100);
    clock += rnd(6 * QUARTER_HOUR);
    if (!ids.length || r < 6) w.chat(n++);
    else if (r < 80) {
      const t = open.get(id) ?? { turn: `t${step}`, m: {} }, m = `m-${rnd(3)}`;
      if (!open.has(id)) { open.set(id, t); w.say(id, t.turn, { type: "turn_started" }); }
      t.m[m] = (t.m[m] ?? 0) + 1 + rnd(50);
      w.say(id, t.turn, rec(Object.entries(t.m).map(([model, i]) => ({ model, input_tokens: i }))));
      want.set(`${id} ${t.turn}`, { ...t.m });
      if (rnd(2)) { w.say(id, t.turn, { type: "turn_finished", outcome: "completed" }); open.delete(id); if (rnd(2)) w.logs.get(id).close(); }
    } else if (r < 86) { w.remove(id); open.delete(id); if (rnd(2)) await w.B.done(); }
    else if (r < 92) await w.again();
    else if (r < 95) { if (existsSync(join(w.dir, "old"))) await w.again(() => { rmSync(join(w.dir, "usage"), { recursive: true }); cpSync(join(w.dir, "old"), join(w.dir, "usage"), { recursive: true }); }); }
    else if (r < 97) await w.again(() => { rmSync(join(w.dir, "old"), { recursive: true, force: true }); cpSync(join(w.dir, "usage"), join(w.dir, "old"), { recursive: true }); });
    else if (r < 98) await w.again(() => rmSync(join(w.dir, "usage"), { recursive: true }));
    if (step % 10 === 0) {
      await w.B.done();
      const got = {}; for (const d of w.all().days) got[d.model] = (got[d.model] ?? 0) + (d.input ?? 0);
      const s = total();
      if (Object.keys(s).some((m) => s[m] !== got[m])) bad = { step, s, got };
    }
  }
  ok(!bad, "600 steps of turns, restarts, an older copy of the file put back, losses and removals: always the logs' sums", bad);
  w.B.stop();
}

// ================= a log that can't be read
{
  const w = world(), a = w.chat(1), bad = w.chat(2), c = w.chat(3), gone = w.chat(4), sum = () => w.all().days.reduce((s, d) => s + d.input, 0);
  for (const id of [a, bad, c, gone]) w.turn(id, "t1", rec([use(10, 1, { cost_usd: 1 })]));
  w.remove(gone);
  // (its closed chunk is a folder now: reading it fails, as a bad sector would)
  const tear = (dir) => { const d = join(dir, "chunks"), [n] = readdirSync(d); rmSync(join(d, n)); mkdirSync(join(d, n)); };
  tear(join(w.chats, bad)); tear(join(w.chats, ".removed", `${gone}-${T0}`));
  await w.start();
  const first = w.all(), log = () => w.said.filter((s) => /isn't counted/.test(s)).length;
  ok(sum() === 20 && same([...first.unread].sort(), [bad, gone].sort()) && !w.B.get({ from: 0, to: 1, tz: "UTC" }).reading, "conversations whose logs can't be read: the others are counted, and it says which aren't", first);
  w.turn(bad, "t2", rec([use(10, 1, { cost_usd: 1 })])); w.turn(a, "t2", rec([use(5, 1, { cost_usd: 1 })]));
  await w.B.done();
  ok(sum() === 25 && log() === 2, "…each said once, not tried over and over, and the others go on being counted", [sum(), w.said]);
  w.B.stop();
  // (one the host couldn't open at all isn't in its lists)
  w.logs.delete(bad); await w.start();
  ok(sum() === 25 && w.all().unread.includes(bad), "…nor is one the host couldn't open forgotten: it's said", w.all().unread);
  w.B.stop();
}

// ================= many conversations
{
  const w = world(), N = 3000;
  await w.start();
  w.B.stop();
  const db = new Database(join(w.dir, "usage", "usage.db"));
  db.transaction(() => { for (let c = 1; c <= N; c++) { db.run("INSERT INTO chats VALUES (?, ?, 1, '', '[]', 1, ?)", [c, idOf(c + 1000), PRICES_VERSION]); for (let i = 0; i < 40; i++) db.run("INSERT INTO used VALUES (?, ?, 'claude', ?, '', 'plan', 0, '', 5, 6, 7, 1, 8, 2, 0.5, 0, 0, 0)", [Math.floor((T0 - i * 7 * 86_400_000) / QUARTER_HOUR) + (c % 40), c, i % 2 ? OPUS : "claude-sonnet-5-6"]); } })();
  db.close();
  await w.start();
  const t = performance.now(), a = w.B.get({ from: T0 - 400 * 86_400_000, to: T0 + 86_400_000, tz: "America/Los_Angeles" }), ms = performance.now() - t;
  ok(a.chats.length === MAX_CHATS && a.more === N - MAX_CHATS && a.days.reduce((s, d) => s + d.input, 0) === N * 40 * 5, "3,000 conversations: all in the days, the most used by name, and how many more");
  ok(ms < 1500, `…a year of them is added up in ${Math.round(ms)} ms`);
  const ask = { from: 0, to: T0 * 2, tz: "UTC" }; let at = 0, rows = 0, input = 0, pages = 0;
  while (at !== null) { const p = w.B.rows(ask, at); rows += p.rows.length; input += p.rows.reduce((s, r) => s + r.input, 0); at = p.next; pages++; }
  ok(rows === N * 40 && input === N * 40 * 5 && pages === Math.ceil((N * 40) / PAGE_ROWS), "…and every row, a page at a time", { rows, pages });
  w.B.stop();
}

// ================= the verbs, on a host
{
  const S = new URL("./stubs/", import.meta.url).pathname, dir = join(home, "state");
  const H = startHost({ dir, name: "lab box", home, work: join(home, "work"), site: "http://x", port: 0, given: { claude: join(S, "claude"), codex: join(S, "codex") }, log: () => {} });
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client: c } = await pairedClient({ ...at, device: newDevice() }, { code: H.transport.pairing().code });
  const chat = (await c.call("chat.create", { agent: "claude" })).result.conversation.id;
  await c.call("chat.send", { conversation: chat, id: "m1", text: "hello" });
  const day = { from: realNow() - 86_400_000, to: realNow() + 86_400_000, tz: "UTC" };
  let a;
  await until(async () => { a = (await c.call("usage.get", day)).result; return a?.chats.length; }, 20_000);
  ok(a?.chats[0]?.chat === chat && a.days[0]?.agent === "claude" && a.days[0].model === OPUS && a.days[0].usd > 0 && a.days[0].output > 0, "a paired client asks: a turn just run is in it", a);
  const r = (await c.call("usage.rows", day)).result;
  ok(r?.rows[0]?.chat === chat && r.next === null, "…and whole", r);
  for (const [p, what] of [[{ ...day, tz: "Mars/Olympus" }, "a time zone there isn't"], [{ ...day, to: 1 }, "an end before its start"], [{ from: 0, to: 8e15, tz: "UTC" }, "more than ten years"], [{}, "nothing"]])
    ok((await c.call("usage.get", p)).error?.code === -32602, `${what}: refused`);
  await c.call("chat.remove", { conversation: chat });
  ok((await c.call("usage.get", day)).result.chats[0]?.gone === true, "the conversation removed: what it used stays");
  ok(ownEntries(dir).other.length === 0, "uninstall knows the file for the host's own", ownEntries(dir).other);
  const stranger = await pairedClient({ ...at, device: newDevice() }, {});
  ok(!(await stranger.client?.call("usage.get", day, 1500))?.result, "one that isn't paired gets nothing");
  c.close(); H.stop();
}
done();
