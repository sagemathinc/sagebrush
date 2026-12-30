// ci: web-runner order=372 runner=bun
// Search in one chat (web/workspace/agent-chat/search.ts): a pure function over the thread's entries. What's searched
// (the person's messages, the agent's messages, tool rows' lines and bodies; not thinking), in the order the chat shows
// it (a steer inside its turn); case, whole words, offsets; a cap; the Turns view's filter; snippets; Search chats over
// this browser's chats (chat-search-ui.ts searchLocal), its caps said; and a big chat (3,000 turns, 8 MB of tool output) searched in
// well under a second.
//   bun web/workspace/agent-chat/test-search.mjs
import { fieldsOf, filterTurns, matcher, matches, matchingEntries, searchThread, snippet } from "./search.ts";

let failures = 0, passes = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (c || detail === undefined ? "" : "\n  " + JSON.stringify(detail).slice(0, 600))); if (!c) failures++; else passes++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const user = (id, text, extra = {}) => ({ kind: "user", id, text, mode: "sent", time: 1, ...extra });
const turn = (id, parts, tools = {}) => ({ kind: "turn", turn_id: id, state: "completed", outcome: "completed", parts, tools, attention: {}, started: 2 });
const thread = {
  id: "c1", title: "T", artifacts: [], applied_seq: 0,
  entries: [
    user("u1", "Please plot the Needle data"),
    turn("t1", [
      { kind: "thinking", text: "needle in my thoughts" },
      { kind: "message", id: "m1", revision: 1, text: "Looking for the needle now.", truncated: false },
      { kind: "tool", call: "c1" },
      { kind: "steer", id: "u2" },
      { kind: "tool", call: "c2" },
      { kind: "message", id: "m2", revision: 1, text: "Found NEEDLES: needle-1, needle_2, needled.", truncated: false },
    ], {
      c1: { call: "c1", tool: "terminal", summary: "grep -r needle .", status: "ok", output: "a.txt: a needle\nb.txt: haystack\nc.txt: Needle" },
      c2: { call: "c2", tool: "edit", name: "Edit", summary: "notes.md", status: "ok", output: "", diff: { path: "notes.md", before: "x", after: "the needle moved" } },
    }),
    user("u2", "stop: the needle is in c.txt", { mode: "steer" }),
    user("w2", "a haystack, by itself"),
    user("u3", "İstanbul and ſ (long s): CASE"),
  ],
};

// ---- what's searched, in the chat's order
const F = [...fieldsOf(thread)];
ok(same(F.map((f) => `${f.entry}:${f.part}:${f.field}:${f.key}`), ["u1:-1:text:", "t1:1:text:m1", "t1:2:summary:c1", "t1:2:body:c1", "u2:-1:text:", "t1:4:summary:c2", "t1:4:body:c2", "t1:5:text:m2", "w2:-1:text:", "u3:-1:text:"]),
  "fields: the person's messages, the agent's, tool lines and bodies, the steer inside its turn (not again on its own); no thinking", F.map((f) => `${f.entry}:${f.part}:${f.field}:${f.key}`));
ok(F.find((f) => f.entry === "u2").turn === "t1", "…the steer says the turn it's drawn in");
ok(F.find((f) => f.field === "summary" && f.key === "c2").text === "Edit notes.md" && F.find((f) => f.field === "summary" && f.key === "c1").text === "grep -r needle .", "…a tool's line as the chat shows it (a terminal's command; else its name and summary)");

// ---- case-insensitive by default
const r = searchThread(thread, "needle");
const where = (h) => `${h.entry}/${h.field}${h.key ? "/" + h.key : ""}@${h.start}`;
ok(r.hits.length === 11 && !r.capped, "'needle': 11 hits, any case", r.hits.map(where));
ok(!r.hits.some((h) => h.entry === "t1" && h.part === 0), "…none in the thinking");
ok(same(r.hits.slice(0, 3).map(where), ["u1/text@16", "t1/text/m1@16", "t1/summary/c1@8"]), "…in order, with offsets", r.hits.slice(0, 3).map(where));
const body = r.hits.filter((h) => h.field === "body" && h.key === "c1");
ok(body.length === 2 && body[0].nth === 0 && body[1].nth === 1 && thread.entries[1].tools.c1.output.slice(body[1].start, body[1].end) === "Needle", "…a tool's body: both, numbered within it (nth), offsets into its text", body);
ok(r.hits.findIndex((h) => h.entry === "u2") > r.hits.findIndex((h) => h.field === "body" && h.key === "c1") && r.hits.findIndex((h) => h.entry === "u2") < r.hits.findIndex((h) => h.key === "c2"), "…the steer's hit where the turn shows it");

// ---- exact case, whole word
ok(searchThread(thread, "Needle", { matchCase: true }).hits.length === 2, "exact case: 'Needle' twice", searchThread(thread, "Needle", { matchCase: true }).hits.map(where));
const ww = searchThread(thread, "needle", { wholeWord: true }).hits;
ok(ww.length === 8 && same(ww.filter((h) => h.key === "m2").map((h) => h.start), [15]), "whole word: not NEEDLES, needle_2 or needled (needle-1 counts)", ww.filter((h) => h.key === "m2").map(where));
ok(searchThread(thread, "NEEDLES", { matchCase: true, wholeWord: true }).hits.length === 1, "both together");
ok(searchThread(thread, "").hits.length === 0 && searchThread(thread, "zzz").hits.length === 0, "no query, or nothing found: no hits");
ok(searchThread(thread, "a.txt").hits.length === 1 && searchThread(thread, "(long").hits.length === 1 && searchThread(thread, "*").hits.length === 0, "the query is text, never a pattern");
// (a text whose lower case is longer (İ): offsets into the text itself)
const ist = searchThread(thread, "case").hits.find((h) => h.entry === "u3");
ok(ist && thread.entries.at(-1).text.slice(ist.start, ist.end) === "CASE", "a text that lower-cases to another length: offsets still the text's", ist);

// ---- a cap
const many = { ...thread, entries: [user("x", "ab ".repeat(50_000))] };
const capped = searchThread(many, "ab", { max: 1000 });
ok(capped.hits.length === 1000 && capped.capped, "at most max hits, and says so");
// (a field asked for (a result of Search chats, opened) is reached past the cap, at its true place among the matches)
{
  const beeps = { ...thread, entries: [user("b", "beep ".repeat(10_005)), turn("bt", [{ kind: "message", id: "bm", revision: 1, text: "last beep", truncated: false }])] };
  const plain = searchThread(beeps, "beep");
  ok(plain.capped && plain.hits.length === 10_000 && !plain.hits.some((h) => h.entry === "bt"), "a chat with more matches than the cap: said", [plain.capped, plain.hits.length]);
  const to = searchThread(beeps, "beep", { reach: { entry: "bt", part: 0, field: "text", key: "bm" } });
  ok(to.capped && to.hits.length === 10_001 && to.hits.at(-1).entry === "bt" && to.hits.at(-1).ord === 10_005 && to.total === 10_006, "…a field asked for: its hits too, at their place among all the matches", { n: to.hits.length, last: to.hits.at(-1), total: to.total });
  const near = searchThread(beeps, "beep", { reach: { entry: "b" } });
  ok(near.hits.length === 10_000 && near.capped, "…one before the cap: the cap as it is", near.hits.length);
}

// ---- letters beyond ASCII: a word's letter is a whole letter, and case is Unicode's
{
  const at = (q, text, o) => { const xs = []; matcher(q, o)(text, (a, b) => { xs.push(text.slice(a, b)); }); return xs; };
  ok(at("foo", "𝑥foo", { wholeWord: true }).length === 0 && at("foo", "foo𝑥", { wholeWord: true }).length === 0, "whole words: a letter outside the first 65,536 (𝑥) on either side is a letter", [at("foo", "𝑥foo", { wholeWord: true }), at("foo", "foo𝑥", { wholeWord: true })]);
  ok(at("foo", "😀foo😀", { wholeWord: true }).length === 1, "…and an emoji isn't one");
  ok(same(["οσ", "ΟΣ", "ος"].map((q) => at(q, "ΟΣ οσ ος").length), [3, 3, 3]), "any case: σ, ς and Σ are one letter, whichever is typed", ["οσ", "ΟΣ", "ος"].map((q) => at(q, "ΟΣ οσ ος").length));
  ok(at("οσ", "ΟΣ", { matchCase: true }).length === 0 && at("ΟΣ", "ΟΣ", { matchCase: true }).length === 1, "…exact case: only as typed");
}

// ---- the Turns view's filter
ok(same([...matchingEntries(thread, "stop")], ["u2", "t1"]), "matchingEntries: a steer's hit counts for its turn too", [...matchingEntries(thread, "stop")]);
ok(same(filterTurns(thread, "haystack").map((e) => e.kind === "user" ? e.id : e.turn_id), ["t1", "w2"]), "filterTurns: the entries that match, in order");
ok(filterTurns(thread, "").length === thread.entries.length, "…an empty query: all of them");

// ---- snippets: plain text, one line, cut with …
const long = "line one\n\n   " + "word ".repeat(40) + "the NEEDLE here " + "tail ".repeat(40);
const at = long.indexOf("NEEDLE");
const s = snippet(long, at, at + 6, 30);
ok(s.text.slice(s.start, s.end) === "NEEDLE" && s.text.startsWith("…") && s.text.endsWith("…") && !/\n|  /.test(s.text) && s.text.length < 80, "snippet: the match in context, whitespace collapsed, cut with …", s);
const s2 = snippet("needle", 0, 6);
ok(s2.text === "needle" && s2.start === 0 && s2.end === 6, "…a short text whole");

// ---- matcher: stops when told
let n = 0; matcher("a")("aaaa", () => ++n < 2);
ok(n === 2, "matcher stops when its callback says false");

// ---- Search chats over this browser's chats (chat-search-ui.ts): a result per field with a match, its snippet and count
{
  // (the page's module, without its DOM: only searchLocal is used here)
  const { searchLocal } = await import("../../agents/chat-search-ui.ts");
  const other = { id: "c2", title: "Other chat", artifacts: [], applied_seq: 0, entries: [user("o1", "nothing to see"), turn("ot", [{ kind: "message", id: "om", revision: 1, text: "a needle, and another needle", truncated: false }])] };
  const res = searchLocal([thread, other], "needle").hits;
  ok(res.some((h) => h.chat === "c1") && res.some((h) => h.chat === "c2" && h.entry === "ot" && h.n === 2 && h.title === "Other chat"), "Search chats: each chat's fields with a match, how many in each, the chat's title", res.map((h) => [h.chat, h.entry, h.field, h.n]));
  const sn = res.find((h) => h.chat === "c2").snippet;
  ok(sn.text.slice(sn.start, sn.end) === "needle", "…each with its first match's snippet", sn);
  ok(searchLocal([thread, other], "needle", { matchCase: true, wholeWord: true }).hits.every((h) => h.chat === "c1" || h.n === 2) && searchLocal([thread, other], "zzz").hits.length === 0 && searchLocal([thread], "").hits.length === 0, "…case and whole words as in one chat; nothing found, or no query: no results");
  const five = searchLocal([thread, other], "e", {}, 5);
  ok(five.hits.length === 5 && five.more, "…at most max results, and says there are more", five.more);
  // (a message a steer split: its two parts, one message id, told apart)
  const split = { id: "c3", title: "Split", artifacts: [], applied_seq: 0, entries: [turn("st", [{ kind: "message", id: "sm", revision: 1, text: "first kiwi", truncated: false }, { kind: "steer", id: "su" }, { kind: "message", id: "sm", revision: 1, text: "second kiwi", truncated: false }]), user("su", "go on", { mode: "steer" })] };
  ok(same(searchLocal([split], "kiwi").hits.map((h) => [h.key, h.part]), [["sm", 0], ["sm", 2]]), "…each result says its part: two of one message are two places", searchLocal([split], "kiwi").hits.map((h) => [h.key, h.part]));
  // (its caps are said: a chat's results, a field's matches)
  const notes = (n) => ({ id: "n" + n, title: "Notes", artifacts: [], applied_seq: 0, entries: Array.from({ length: n }, (_, i) => user("n" + i, "a mango", { mode: "note" })) });
  const n51 = searchLocal([notes(51)], "mango"), n50 = searchLocal([notes(50)], "mango");
  ok(n51.hits.length === 50 && n51.more && n51.cut.has("n51") && n50.hits.length === 50 && !n50.more && !n50.cut.size, "…51 notes: 50 results, said to be the first of more; 50: all of them", { n51: [n51.hits.length, n51.more], n50: [n50.hits.length, n50.more] });
  const loud = searchLocal([{ ...split, entries: [user("l1", "beep ".repeat(1001)), user("l2", "beep ".repeat(1000))] }], "beep").hits;
  ok(loud[0].n === 1000 && loud[0].more && loud[1].n === 1000 && !loud[1].more, "…1,001 matches in one message: at least 1,000; 1,000 are 1,000", loud.map((h) => [h.n, h.more]));
}

// ---- a call started again: found once, where its row is; a Python call without a summary: by its code's line, as shown
{
  const call = (over) => ({ call: "c", tool: "terminal", summary: "second", status: "ok", output: "watermelon", ...over });
  const th = (t) => ({ id: "r", title: "r", artifacts: [], applied_seq: 0, entries: [turn("t", [{ kind: "tool", call: "c" }, { kind: "message", id: "m", revision: 0, text: "again" }, { kind: "tool", call: "c" }], { c: t })] });
  const w = searchThread(th(call()), "watermelon").hits, s = searchThread(th(call()), "second").hits;
  ok(w.length === 1 && w[0].part === 0 && s.length === 1, "a call started again is found once, at its row", [w, s]);
  const p = searchThread(th(call({ tool: "run_python", summary: "", input: "# a check\nprint(241)", output: "241" })), "print(241)").hits;
  ok(p.length === 1 && p[0].field === "summary", "a Python call without a summary: found by the line its row shows", p);
}

// ---- a tool whose output came as a list or a record, not a text: its JSON, in the search as in the chat
{
  const { searchLocal } = await import("../../agents/chat-search-ui.ts"), { apply, newThread } = await import("./events.ts"), { toolHtml } = await import("./view.ts");
  const said = (body) => { const t = newThread("l1", "L"); let seq = 0; for (const e of [{ type: "turn_started" }, { type: "tool_call_started", call: "k", tool: "terminal", name: "Bash", summary: "ls" }, { type: "tool_call_finished", call: "k", status: "ok", body }]) apply(t, { ...e, seq: ++seq, turn_id: "t" }, 1); return t; };
  for (const [body, shown] of [[["papaya"], '["papaya"]'], [{ fruit: "papaya" }, '{"fruit":"papaya"}']]) {
    const t = said(body);
    let got; try { got = searchLocal([t], "papaya").hits.map((h) => [h.field, h.snippet.text]); } catch (e) { got = String(e); }
    ok(same(got, [["body", shown]]) && searchThread(t, "papaya").hits.length === 1, `a tool's output that is ${shown}: found, its snippet its JSON`, got);
    let html; try { html = toolHtml(t.entries[0].tools.k, true).replace(/&quot;/g, '"'); } catch (e) { html = String(e); }
    ok(html.includes(`<pre class="out">${shown}</pre>`), "…and drawn so in the chat", html);
  }
}

// ---- whole words that begin inside a match that wasn't
{
  const at = (text, q, o = {}) => { const out = []; matcher(q, { wholeWord: true, ...o })(text, (a, b) => void out.push([a, b])); return out; };
  const steps = (text, q, step, o = {}) => [...matches(text, q, { wholeWord: true, ...o }, step)].filter(Boolean);
  ok(same(at("into to to", "to to"), [[5, 10]]), "\"to to\" in \"into to to\": the words after the one it ends", at("into to to", "to to"));
  ok(same(at("𝑥a a a", "a a"), [[4, 7]]) && same(at("𝑥𝑥 𝑥 𝑥", "𝑥 𝑥"), [[5, 10]]), "…letters of two code units too", [at("𝑥a a a", "a a"), at("𝑥𝑥 𝑥 𝑥", "𝑥 𝑥")]);
  // (against looking at every place, one after the other)
  let seed = 7, wrong = [];
  const r = (n) => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) >>> 8) % n, make = (n) => Array.from({ length: n }, () => ["a", "a", " ", " ", "𝑥", "-"][r(6)]).join("");
  const word = (c) => c !== undefined && /[\p{L}\p{N}_]/u.test(c), before = (s, i) => word([...s.slice(0, i)].at(-1)), after = (s, i) => word([...s.slice(i)][0]);
  for (let k = 0; k < 4000; k++) {
    const text = make(4 + r(30)), q = make(1 + r(6)), want = [];
    for (let i = 0; i + q.length <= text.length; ) if (text.startsWith(q, i) && !before(text, i) && !after(text, i + q.length)) { want.push([i, i + q.length]); i += q.length; } else i++;
    for (const got of [at(text, q), steps(text, q, 3), steps(text, q, 7)]) if (!same(got, want)) wrong.push({ text, q, want, got });
  }
  ok(!wrong.length, "4,000 texts of a few letters: every whole-word match, at once and a step at a time", wrong.slice(0, 3));
}

// ---- a big chat: 3,000 turns, 8 MB of tool output
const big = { id: "big", title: "big", artifacts: [], applied_seq: 0, entries: [] };
const chunk = "lorem ipsum dolor sit amet ".repeat(100);
for (let i = 0; i < 3000; i++) {
  big.entries.push(user(`bu${i}`, `question ${i}`));
  big.entries.push(turn(`bt${i}`, [{ kind: "message", id: `bm${i}`, revision: 1, text: `answer ${i}${i === 2999 ? " the last needle" : ""}`, truncated: false }, { kind: "tool", call: `bc${i}` }], { [`bc${i}`]: { call: `bc${i}`, tool: "terminal", summary: `cat f${i}`, status: "ok", output: chunk + (i === 1500 ? " haystack-needle " : "") } }));
}
const mb = big.entries.reduce((n, e) => n + (e.kind === "turn" ? Object.values(e.tools)[0].output.length : 0), 0) / 1e6;
let t0 = performance.now();
const bh = searchThread(big, "needle");
const first = performance.now() - t0;
t0 = performance.now();
const bh2 = searchThread(big, "Needle", { wholeWord: true });
const again = performance.now() - t0;
ok(mb > 8 && bh.hits.length === 2 && bh.hits[0].entry === "bt1500" && bh.hits[0].field === "body" && bh.hits[1].entry === "bt2999", `a big chat (6,000 entries, ${mb.toFixed(1)} MB of tool output): both needles found`, bh.hits);
ok(first < 1000 && again < 1000, `…fast: ${first.toFixed(0)} ms, then ${again.toFixed(0)} ms`, { first, again });
ok(bh2.hits.length === 2 && searchThread(big, "needl", { wholeWord: true }).hits.length === 0, "…whole words: both ('-' isn't a word letter), and never part of one", bh2.hits.length);
const ip = searchThread(big, "ipsum");
ok(ip.capped && ip.hits.length === 10_000, "…a query everywhere: capped at 10,000 hits", ip.hits.length);

console.log(failures ? `${failures} FAILED (${passes} passed)` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
