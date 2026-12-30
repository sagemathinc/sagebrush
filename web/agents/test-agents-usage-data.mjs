// ci: web-hosts.1 order=61 runner=bun
// The Usage window's sums (web/agents/usage/data.ts): the days of a range as the calendar here has them, through a change
// to and from summer time; this browser's own turns; the bars, by day, week or month; the numbers up the side; the file,
// which never begins a formula. And the computers asked: each once, the answer to a range no longer looked at dropped,
// one away or too old said, what one said last kept while it's away.
//   bun web/agents/test-agents-usage-data.mjs
process.env.TZ = "America/Los_Angeles";
const { apiOf, bars, csv, dayAt, dayOf, mineOf, openUsage, stretch, partedAnswer, summed, ticks, tokens } = await import("./usage/data.ts");

let fails = 0, checks = 0;
const ok = (cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), H = 3_600_000;
const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

// ---- the days of a range
{
  const now = at(2026, 12, 24, 15);
  const days = (r, t = now) => { const { from, to } = stretch(r, t); return [dayOf(from), dayOf(to - 1), new Date(from).getHours(), new Date(to).getHours()]; };
  ok(same(days("today"), ["2026-12-24", "2026-12-24", 0, 0]) && same(days("7"), ["2026-12-18", "2026-12-24", 0, 0]) && same(days("30"), ["2026-11-25", "2026-12-24", 0, 0]) && same(days("month"), ["2026-12-01", "2026-12-24", 0, 0]), "today, 7 and 30 days and this month: whole days, today the last", [days("today"), days("7"), days("30"), days("month")]);
  // (March 8 and November 1, 2026: a day of 23 hours, and one of 25)
  ok(same(days("7", at(2026, 3, 10)), ["2026-03-04", "2026-03-10", 0, 0]) && same(days("7", at(2026, 11, 3)), ["2026-10-28", "2026-11-03", 0, 0]), "…from midnight to midnight through both changes of the clock");
  const { from, to } = stretch("today", at(2026, 11, 1));
  ok(to - from === 25 * H, "…a day of 25 hours whole");
  ok(stretch("all").to - stretch("all").from < 3700 * 24 * H, "all time is a stretch the host takes");
}

// ---- this browser's own
const OPUS = "claude-opus-5-6", models = (...l) => ({ models: l.map(([model, input_tokens, output_tokens, more]) => ({ model, input_tokens, output_tokens, ...more })) });
const turns = [
  { chat: "a", agent: "Claude Code", at: at(2026, 12, 24, 0, 1), event: { ...models([OPUS, 1000, 100, { cost_usd: 0.5 }], ["claude-haiku-5-5", 10, 1, { est_usd: 0.01, prices: "2026-12-01" }]), paid: "plan" } },
  { chat: "a", agent: "Claude Code", at: at(2026, 12, 23, 23, 59), event: { ...models([OPUS, 2000, 200, { cost_usd: 1 }]), paid: "plan" } },
  { chat: "b", agent: "Open model", at: at(2026, 12, 24, 9), event: models(["qwen", 300, 30, { from: "browser" }], ["made-up-9", 7, 1]) },
  { chat: "c", agent: "Codex", at: at(2026, 1, 2), event: { usage: { input_tokens: 50, output_tokens: 5 } }, model: "gpt-9" },
  { chat: "e", agent: "Open model", at: at(2026, 12, 24, 10), event: models(["z/glm", 100, 10, { from: "openrouter", cost_usd: 0.02 }], ["z/old", 100, 10, { from: "openrouter", est_usd: 0.03, prices: "2026-12-01" }]) },
  { chat: "e", agent: "Codex", at: at(2026, 12, 24, 11), event: { ...models(["gpt-x", 100, 10, { cost_usd: 0.4 }]), paid: "key" } },
  { chat: "e", agent: "Claude Code", at: at(2026, 12, 24, 11), event: { ...models([OPUS, 100, 10, { cost_usd: 0.8 }]), paid: "plan" } },
  { chat: "d", agent: "", at: NaN, event: models([OPUS, 5, 5]) },
];
{
  const { from, to } = stretch("today", at(2026, 12, 24)), { answer: x, rows } = mineOf(turns, from, to);
  const a = x.chats.find((c) => c.chat === "a");
  ok(x.chats.length === 3 && a.usd === 0.51 && tokens(a) === 1111 && x.days.every((d) => d.day === "2026-12-24"), "today's turns by chat, one of a minute before midnight not among them", x.chats);
  ok(rows.length === 8 && rows.find((r) => r.src === "browser").none === 0 && rows.find((r) => r.model === "made-up-9").none === 8, "a model in the browser is free; one with no price is said to have none");
  ok(x.first === at(2026, 1, 2), "the first there ever was, before the days asked for too");
}

// ---- what was paid, and the API price of what a subscription includes: two numbers
{
  const { from, to } = stretch("today", at(2026, 12, 24)), { answer: x } = mineOf(turns, from, to), near = (a, b) => Math.abs(a - b) < 1e-9;
  const e = summed(x.chats.filter((c) => c.chat === "e")), a = summed(x.chats.filter((c) => c.chat === "a")), all = summed(x.days);
  ok(near(e.spent, 0.45) && near(apiOf(e), 0.8), "a chat with both: what was charged (OpenRouter's, a key's), and the API price of the subscription's part", e);
  ok(near(e.guess, 0.43), "…and how much of what was charged is an estimate: all but what OpenRouter said", e.guess);
  ok(a.spent === 0 && near(apiOf(a), 0.51) && near(all.spent, 0.45) && near(apiOf(all), 1.31), "a subscription's chat: nothing paid; the days say the same as the chats", [a, all]);
  // (a host's answer: what's charged is known by each day's kind; of a chat only where it says so)
  const day = (src, paid, usd) => ({ day: "2026-12-24", agent: "x", model: "m", src, paid, usd }), chats = [{ chat: "c", usd: 3 }, { chat: "n", input: 1 }];
  const said = partedAnswer({ days: [day("", "plan", 1), day("", "key", 2)], chats: [{ chat: "c", usd: 3, spent: 2, guess: 2 }], more: 0, first: 1, split: true });
  ok(summed(said.days).spent === 2 && summed(said.days).guess === 2 && summed(said.chats).spent === 2, "a host's: the same", said);
  const old = (...days) => partedAnswer({ days, chats, more: 0, first: 1 }).chats;
  const keyed = old(day("", "key", 3))[0], mixed = old(day("", "key", 2), day("openrouter", "", 1))[0];
  ok(keyed.guess === 3 && mixed.spent === 3 && mixed.guess === undefined && mixed.maybeGuess === true,
    "an older host's API key cost stays an estimate, without inventing a breakdown for mixed charges", [keyed, mixed]);
  ok(apiOf(summed(old(day("", "plan", 3)))) === 3 && summed(old(day("openrouter", "", 3))).spent === 3 && summed(old(day("", "plan", 1), day("", "key", 2))).apart === 3, "an older host doesn't say it of a chat: known where all it has is of one sort, else said to be not known", old(day("", "plan", 1), day("", "key", 2)));
}

// Costs, unpriced tokens and payment methods are independent, even within one chat.
{
  const when = at(2026, 12, 24), turn = (paid, model, input, more) => ({
    chat: "x", at: when, agent: "x", event: { ...models([model, input, 0, more]), paid },
  });
  const { answer, rows } = mineOf([
    turn("", "m", 10, { cost_usd: 0.03 }), turn("plan", "m", 10, { cost_usd: 0.02 }),
    turn("", "z/unknown", 11_000, { from: "openrouter" }), turn("plan", "no-price", 9), turn("", "no-price", 4),
  ], when, when + 1);
  const [chat] = answer.chats;
  ok(chat.apart === 0.03 && apiOf(chat) === 0.02 && chat.spent === 0 && rows.find((r) => r.usd === 0.03).apart === 0.03,
    "unknown payment is separate from a subscription, even for the same model in a chat", chat);
  ok(chat.paidNone === 11_000 && chat.apartNone === 4 && chat.none === 11_013,
    "unpriced tokens split independently of known costs", chat);
  const old = (days, c, split) => partedAnswer({ days, chats: [c], first: when, more: 0, split }).chats[0];
  const missing = old(rows.filter((r) => r.src), { chat: "x", none: 11_000 }, true);
  ok(missing.paidNone === 11_000, "older host with only unpriced OpenRouter tokens assigns them to Paid", missing);
  const mixed = old(rows, { chat: "x", usd: 0.05, none: chat.none }, true);
  ok(mixed.unclear && mixed.apart === 0.05 && mixed.apartNone === chat.none && apiOf(mixed) === 0,
    "knowing an older host's charged portion doesn't make its remainder a subscription", mixed);
}

// ---- the bars
{
  const day = (d, usd) => ({ day: d, agent: "", model: "", src: "", paid: "", usd, input: 1 });
  const b = bars([day("2026-12-20", 1), day("2026-12-20", 2), day("2026-12-24", 5)], dayAt("2026-12-18"), dayAt("2026-12-25"));
  ok(b.length === 7 && b[2].sums.usd === 3 && b[0].sums.usd === 0 && b[6].from === "2026-12-24" && b[6].sums.usd === 5, "a bar for each day, those with nothing too", b.map((x) => [x.from, x.sums.usd]));
  ok(bars([], dayAt("2026-10-28"), dayAt("2026-11-04")).map((x) => x.from).join().startsWith("2026-10-28,2026-10-29,2026-10-30,2026-10-31,2026-11-01,2026-11-02,2026-11-03"), "…each once when the clock changes");
  const all = stretch("all", at(2026, 12, 24)), w = bars([day("2026-09-01", 1), day("2026-12-24", 2)], all.from, all.to), m = bars([day("2025-02-10", 1), day("2026-12-24", 2)], all.from, all.to);
  ok(w[0].from === "2026-08-30" && w[1].from === "2026-09-06" && w.at(-1).to === "2026-12-24" && w.length === 17 && w.reduce((s, x) => s + x.sums.usd, 0) === 3, "all time: by week when there are months of it, from the first", [w.length, w[0], w.at(-1)]);
  ok(m.length === 23 && m[0].from === "2025-02-01" && m[0].to === "2025-02-28" && m[0].sums.usd === 1 && m.at(-1).sums.usd === 2, "…by month when there are years", [m.length, m[0]]);
  ok(bars([], all.from, all.to).length === 1, "…and nothing at all: one");
}
ok([[0.0007, 0.00075], [3, 3], [7, 7.5], [40, 40], [101, 150], [12_345, 15_000]].every(([v, t]) => { const l = ticks(v); return l[0] === 0 && l.at(-1) >= v && l.at(-1) === t && l.length <= 5; }), "the numbers up the side are round, and the highest bar fits", [0.0007, 3, 7, 40, 101, 12_345].map(ticks));
ok(csv(["a", "b"], [["=1+1", 2], [' "x", y', -3], ["@SUM", 0], ["\t=2", 1], ["plain", 0.5]]) === "a,b\r\n'=1+1,2\r\n\" \"\"x\"\", y\",-3\r\n'@SUM,0\r\n\"'\t=2\",1\r\nplain,0.5\r\n", "a file: quotes where they're needed, and no text begins a formula", csv(["a", "b"], [["=1+1", 2], [' "x", y', -3], ["@SUM", 0], ["\t=2", 1], ["plain", 0.5]]));

// ---- the computers
{
  const say = (usd) => ({ days: [{ day: dayOf(Date.now()), agent: "claude", model: OPUS, src: "", paid: "plan", usd, input: 10 }], chats: [{ chat: "x", usd, input: 10 }], more: 0, first: 1 });
  const asked = [];
  const box = (id, answer) => { const link = { client: null, down: "it's asleep" }; link.client = answer && { call: async (m, p) => { asked.push([id, m, p]); return answer(m, p); } }; return { r: { id, name: id }, link }; };
  let hold = null;
  const l = [box("one", async (m, p) => { const result = m === "usage.get" ? say(p.to - p.from < 8 * 24 * H ? 1 : 4) : { rows: [{ ...say(1).days[0], chat: `r${p.at}` }], next: p.at < 2 ? p.at + 1 : null }; if (hold && p.to - p.from < 8 * 24 * H) await hold; return { result }; }),
    box("old", async () => ({ error: { code: -32601, message: "no such method" } })), box("away", null)];
  let dials = 0, drawn = 0;
  const U = openUsage({ hosts: () => l.map((x) => x.r), link: (r) => l.find((x) => x.r === r).link, open: async () => { dials++; return false; }, mine: () => turns, changed: () => drawn++ });
  const settle = () => new Promise((r) => setTimeout(r, 20)), of = (id) => U.places().find((p) => p.id === id);
  U.refresh(true); await settle();
  ok(of("one").answer.days[0].usd === 1 && of("old").old && /older host program/.test(of("old").no) && /isn't connected/.test(of("away").no) && of("").answer && dials === 1 && drawn > 0, "every computer asked: the answer, or why there's none", U.places());
  ok(asked[0][2].tz === "America/Los_Angeles", "…for days as they are here");
  // (two computers of one name: a row says which of them it's from)
  l.push(box("two", l[0].link.client.call)); l.at(-1).r.name = "one"; U.refresh(); await settle();
  { const n = asked.length, { rows } = await U.rows(["one", "two"]); asked.length = n;
    ok(same([...new Set(rows.map((r) => `${r.place} ${r.placeId}`))], ["one one", "one two"]), "two computers of one name: each row says which it's from", rows.map((r) => [r.place, r.placeId])); }
  l.pop(); U.refresh(); await settle(); asked.length = 2;
  U.refresh(); await settle();
  ok(dials === 1 && asked.length === 4, "asked again as time goes: one away isn't dialed again and again", [dials, asked.length]);
  // (a slow answer to the days before)
  let go; hold = new Promise((r) => { go = r; });
  U.refresh(); U.set("30"); await settle(); go(); hold = null; await settle();
  ok(of("one").answer.days[0].usd === 4, "a late answer for the days no longer looked at is dropped", of("one"));
  const was = l[0].link.client; l[0].link.client = null; U.refresh(); await settle();
  ok(of("one").answer.days[0].usd === 4 && /isn't connected/.test(of("one").no), "what one said last stays while it's away, and that is said");
  l[0].link.client = was; U.set("7"); await settle();
  const f = await U.rows(["one", "away", ""]);
  ok(f.not.join() === "away" && f.rows.filter((r) => r.place === "one").map((r) => r.chat).join() === "r0,r1,r2", "the file: page after page of each, and who couldn't be asked", [f.not, f.rows.length]);
  // Use the same rates for the download and the displayed answer, even after a newer list arrives.
  const wasStore = globalThis.localStorage, store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  try {
    const { keepOpenPrices } = await import("../workspace/agent-chat/prices.ts");
    const row = { day: dayOf(Date.now()), agent: "open", src: "openrouter", paid: "", model: "m/one", input: 10000, output: 1000, none: 11000 };
    const rate = (n) => keepOpenPrices([[row.model, { in: n, out: 4 * n, at: row.day }]], row.day);
    for (const byPayment of [false, true]) l.push(box(byPayment ? "newer" : "earlier", async (m) => ({
      result: m === "usage.get" ? { days: [row], chats: [{ chat: "c", ...row, ...(byPayment ? { paidNone: row.none, unpriced: [row] } : {}) }], more: 0, first: 1, split: true, ...(byPayment ? { byPayment } : {}) }
        : { rows: [{ chat: "c", ...row }], next: null },
    })));
    rate(1); U.refresh(); await settle(); rate(10);
    const file = (await U.rows(["newer", "earlier"])).rows;
    const agree = (id, usd) => [of(id).answer.days[0], of(id).answer.chats[0], file.find((y) => y.placeId === id)].every((r) =>
      r && (r.spent ?? 0) === usd && (r.guess ?? 0) === usd && r.none === (usd ? 0 : 11000) && r.paidNone === r.none);
    ok(agree("newer", 0.014) && agree("earlier", 0), "file and window agree on the list used and which hosts have separate counts", file);
    l.splice(-2);
  } finally { if (wasStore) globalThis.localStorage = wasStore; else delete globalThis.localStorage; }
  // A computer's old answer (even one still on the way) must not become today's.
  const realNow = Date.now;
  try {
    Date.now = () => at(2026, 12, 24, 23, 59);
    U.set("today"); await settle();
    let release;
    hold = new Promise((r) => { release = r; });
    U.refresh();
    l[0].link.client = null;
    Date.now = () => at(2026, 12, 25, 0, 0);
    U.refresh();
    const away = of("one");
    ok(!away.answer && /isn't connected/.test(away.no), "yesterday's total isn't today's while a computer is away", away);
    release(); hold = null; await settle();
    ok(!of("one").answer, "an answer sent before midnight and received after it stays out of Today", of("one"));
  } finally { Date.now = realNow; }
  U.forget();
  ok(U.places().length === 1 && !U.places()[0].answer, "forgotten: nothing of it stays");
  U.stop();
}
console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
process.exit(fails ? 1 : 0);
