// ci: web-runner order=412 runner=bun
// TimeTravel of a text file, without a page: its versions (log.ts), who they are by where that's known (own-files.ts),
// and what its Changes show (panel.ts's line diff's input).
//   bun web/timetravel/test-text-log.mjs
import { createImmerDbCodec, PatchHistory } from "../notebook/patch-history.js";
import { keeper } from "./main.ts";
import { textHistory } from "./text-history.ts";
import { TextLog } from "./log.ts";
import { needed, once, signOf } from "./once.ts";
import { fileHistoryKey, ownHistory } from "./own-files.ts";

let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""}`); };
// (the store of one file, as every tab of it sees it: IdbPatchStore's part of it)
const shelf = () => {
  const rows = [], subs = new Set();
  return { rows, tab() { return {
    loadInitial: async () => ({ patches: structuredClone(rows), hasMore: false }),
    append(env) { env = structuredClone(env); rows.push(env); for (const [t, f] of subs) if (t !== this) f(structuredClone(env)); return true; },
    subscribe(f) { const e = [this, f]; subs.add(e); return () => subs.delete(e); },
    async clear() { rows.length = 0; },
  }; } };
};
const open = (s) => new TextLog({ PatchHistory, createImmerDbCodec }, s.tab()).init();
const texts = (l) => l.versions().map((v) => l.textAt(v.time));
const AGENT = { kind: "agent", actor: "agent:claude", label: "Claude Code", place: "this browser", person: null };
{
  const s = shelf(), tab = s.tab();
  let clear;
  tab.onClear = (f) => { clear = f; return () => {}; };
  const log = await new TextLog({ PatchHistory, createImmerDbCodec }, tab).init();
  log.begin("base", null); log.typed("before", "base");
  // Another tab clears history. Receive a file change while this tab is reading back the reset.
  const gate = Promise.withResolvers(), read = tab.loadInitial;
  tab.loadInitial = async () => { await gate.promise; return read(); };
  await tab.clear();
  const clearing = clear();
  log.came("after", { elsewhere: true });
  gate.resolve(); await clearing; await log.close();
  const reloaded = await open(s);
  ok("TL-change-during-clear", reloaded.head() === "after", "a change received while another tab clears history is kept", texts(reloaded));
  await reloaded.close();
}
{
  const s = shelf(), tab = s.tab(), append = tab.append.bind(tab);
  let full = false;
  tab.append = (env) => full || append(env); // accepted now, possibly refused when the transaction ends
  tab.appended = async () => full ? { refused: "full" } : { kept: true };
  const l = await new TextLog({ PatchHistory, createImmerDbCodec }, tab).init();
  const base = "one\ntwo\nthree", first = "ONE\ntwo\nthree", second = "ONE\ntwo\nTHREE";
  await l.begin(base, null);
  full = true;
  await l.typed(first, base);
  ok("TL-abort", l.head() === base && l.versions().length === 1, "a transaction that aborts leaves only the stored versions", texts(l));
  full = false;
  await l.typed(second, first);
  await l.close();
  const again = await open(s);
  ok("TL-resume", again.head() === second && again.versions().length === 2, "after storage recovers the next edit includes the full current text", texts(again));
  await again.close();
}
// A lazy bundle whose writer is supplied by the test. Each history can fail its first few loads.
// (what keeps the versions is the bundle's own, main.ts; the history it opens is a stand-in. `offline`: how often the bundle can't
//  be fetched first, `failures`: how often the history can't be opened)
globalThis.keeperOf = keeper;
const writerModule = "data:text/javascript;base64," + btoa('export function keeper(o, ...a) { if (o.offline > 0) { o.offline--; throw "offline (expected)"; } return globalThis.keeperOf(o, ...a, (key, o) => { if (o.failures > 0) { o.failures--; throw "offline (expected)"; } return o; }); }');
{
  const events = [];
  const h = textHistory({ module: writerModule, failures: 1, key: () => "retry", text: () => "ab",
    came: (text, base) => events.push([base, text].join("-")), show: () => events.push("shown"), close() {} });
  h.opened("ab"); h.came("a12b"); h.came("ab");
  await h.show(true); await h.close();
  ok("TL-retry", events.join() === "ab-a12b,a12b-ab,shown", "a retry keeps the initial text and edits in order before showing history", events);
  const none = [], g = textHistory({ module: writerModule, offline: 2, failures: 1, key: () => "none", text: () => "abcd", say: (t) => none.push(t),
    came: (text, base) => none.push([base, text].join("-")), show: () => none.push("shown"), close: () => none.push("closed") });
  g.opened("a"); g.came("ab"); await new Promise((r) => setTimeout(r, 20)); g.came("abc"); await new Promise((r) => setTimeout(r, 20)); g.came("abcd"); await new Promise((r) => setTimeout(r, 20));
  await g.show(true); await g.close();
  ok("TL-offline", none.join() === "a-ab,ab-abc,abc-abcd,shown,closed", "the bundle can't be fetched, then the history can't be opened: every change is kept, in order, once it can", none);
}
{
  const old = globalThis.window;
  globalThis.window = globalThis;
  try {
    for (const failures of [0, 1]) {
      const events = [];
      const h = textHistory({ module: writerModule, failures, key: () => "first", typed: (text, base) => events.push(base, text), close: () => events.push("closed"), show() {} });
      h.opened("original"); h.typed("last"); await h.close();
      ok(failures ? "TL-close-retry" : "TL-close-first", events.join() === "original,last,closed", failures ? "close retries a failed load even when there is no next edit" : "closing flushes the first edit and releases its history before returning", events);
    }
  } finally { if (old === undefined) delete globalThis.window; else globalThis.window = old; }
}
{
  // (a view that may close next: what it has typed is written first, though what writes it isn't here yet; and it goes on after)
  const events = [], gate = Promise.withResolvers();
  const h = textHistory({ module: writerModule, key: () => "may close", ready: () => gate.promise, came: async (text) => { await Bun.sleep(5); events.push(text); }, close: () => events.push("closed") });
  h.opened("a"); await h.kept();
  h.came("ab");
  const kept = h.kept().then(() => events.push("kept"));
  await Bun.sleep(20); events.push("let"); gate.resolve(); await kept;
  h.came("abc"); await h.kept(); await h.close();
  ok("TL-kept", events.join() === "let,ab,kept,abc,closed", "kept: once what came so far is written, and the history goes on", events);
  const bad = textHistory({ module: writerModule, offline: 9, key: () => "x" }); bad.opened("a"); bad.came("ab");
  ok("TL-kept-away", await Promise.race([bad.kept().then(() => true), Bun.sleep(1000)]) === true, "…and where that can't be fetched, nobody waits for it");
}
{
  // (a rename waits for the file's closing history, even as its bundle is being fetched)
  const events = [];
  let moves = Promise.resolve();
  const h = textHistory({ module: writerModule, key: () => "old", ready: () => moves, came: () => events.push("written"), close: () => events.push("closed") });
  h.opened("base"); h.came("change");
  await Promise.resolve();
  moves = h.close().then(() => events.push("moved"));
  await Promise.race([moves, Bun.sleep(1000)]);
  ok("TL-moving", events.join() === "written,closed,moved", "the history closes before its own rename, even on first load", events);
}

{
  const s = shelf(), l = await open(s);
  ok("TL-none", l.versions().length === 0 && l.head() === null, "a new file: no versions");
  l.begin("one\n", null); l.typed("one\ntwo\n", "one\n"); l.typed("one\ntwo\n", "one\n");
  ok("TL-first", JSON.stringify(texts(l)) === JSON.stringify(["one\n", "one\ntwo\n"]), "the text as it was opened is the first version, the edit the next; the same text again is none", texts(l));
  l.came("zero\none\ntwo\n", { author: AGENT, step: "after" });
  const v = l.versions();
  ok("TL-by", v[2].by.author?.label === "Claude Code" && !v[1].by.author && !v[0].by.elsewhere, "an agent's change has its name, the person's none", v);
  l.typed("", "zero\none\ntwo\n"); l.typed("again", "");
  ok("TL-empty", texts(l).at(-2) === "" && l.head() === "again", "an emptied file is a version too", texts(l));
  await l.close();
  const m = await open(s);
  ok("TL-kept", texts(m).length === 5 && m.versions()[2].by.author?.label === "Claude Code", "opened again: all of it there");
  m.begin("changed while nobody looked", null); m.typed("changed while nobody looked, then here", "changed while nobody looked");
  ok("TL-meanwhile", texts(m).length === 7 && m.versions()[5].by.elsewhere === true && !m.versions()[6].by.elsewhere, "changed while it wasn't open: a version of its own, before the edit", m.versions().map((x) => x.by));
  await m.clear("now");
  ok("TL-clear", JSON.stringify(texts(m)) === '["now"]', "cleared: only the text as it is", texts(m));
}
{
  // (two tabs, both with "a b c" by lines open)
  const s = shelf(), A = await open(s), base = "a\nb\nc\n";
  // (B had it open before A's edit)
  const read = Date.now();
  A.begin(base, null, read); A.typed("a1\nb\nc\n", base);
  const B = await open(s);
  B.begin(base, null, read); B.typed("a\nb\nc2\n", base);
  ok("TL-tabs", B.head() === "a1\nb\nc2\n" && texts(B).length === 3, "another tab's version meanwhile: put together, neither's edit undone in it", texts(B));
  ok("TL-tabs-told", A.head() === B.head(), "…and the other tab has it", A.head());
  B.typed("X\nb\nc2\n", "a\nb\nc2\n");
  ok("TL-same-line", B.head() === "X\nb\nc2\n" && texts(B).includes("a1\nb\nc2\n"), "the same line in both: the text as it is here, the other's still a version", texts(B));
}
{
  // (edited and closed; put back as it was by something else; opened again, and edited in another line)
  const s = shelf(), A = await open(s), base = "a\nb\nc\n", t = Date.now() - 9000;
  A.begin(base, null, t); A.typed("a1\nb\nc\n", base, t + 1000); await A.close();
  const B = await open(s);
  B.begin(base, null, t + 5000); B.typed("a\nb\nc2\n", base, t + 6000);
  const l = texts(B);
  ok("TL-put-back", l.join("|") === [base, "a1\nb\nc\n", base, "a\nb\nc2\n"].join("|") && B.versions()[2].by.elsewhere === true, "put back elsewhere while it was closed: a version, and what is typed is made on it, never a text the file never had", l);
  await B.close();
}
{
  // (two edits a minute apart, which waited and are written together)
  const s = shelf(), l = await open(s), t = Date.now() - 600_000;
  l.begin("a", null, t); l.typed("ab", "a", t + 1000); l.typed("abc", "ab", t + 61_000); l.came("abcd", { elsewhere: true }, t + 90_000);
  const ms = (x) => x.versions().map((v) => v.ms - t), here = ms(l);
  await l.close();
  const m = await open(s), later = ms(m);
  ok("TL-dated", here.join() === "0,1000,61000,90000" && later.join() === here.join(), "a version has the time it was typed or came at, not when it was written; opened again too", [here, later]);
  await m.close();
}
{
  const enc = new TextEncoder(), kept = [
    { id: 1, t: 10, author: undefined, text: "mine" }, { id: 2, t: 20, author: AGENT, step: "before", text: "mine 2" }, { id: 3, t: 20, author: AGENT, step: "after", text: "its\r\nown" },
    { id: 4, t: 30, author: { ...AGENT, label: "x\u202e" }, step: "after", text: "forged" },
  ];
  const ws = { pathOfFile: async (f) => (f === "f1" ? { ok: true, path: "/a.md" } : { ok: false, why: "none" }), history: async () => kept.map((v) => ({ ...v, fid: "f1" })), versionById: async (_p, id) => enc.encode(kept.find((v) => v.id === id).text) };
  const h = ownHistory(() => ws, () => "f1");
  ok("TO-key", h.key() === fileHistoryKey("f1") && !/:s\d+$/.test(fileHistoryKey("s12")) && ownHistory(() => ws, () => undefined).key() === null, "kept by the file, not its name", h.key());
  const e = await h.earlier(0), late = await h.earlier(20);
  ok("TO-earlier", e.length === 2 && e[0].by.step === "before" && e[1].by.at === 20 && e[1].text === "its\nown" && late.length === 0, "what agents here wrote before, with their names and when; nothing else, nor what is known already", e);
  const cleared = await h.earlier(0, 2);
  ok("TO-cleared", cleared.length === 1 && cleared[0].by.step === "after", "agents’ writes with the same time on both sides of a clear use the file version number", cleared);
  ok("TO-who", (await h.who("its\nown"))?.author?.label === "Claude Code" && (await h.who("something else")) === null, "a change is an agent's only if it's the text that agent wrote");
  ok("TO-gone", (await ownHistory(() => ws, () => "f2").who("its\nown")) === null && (await ownHistory(() => null, () => "f1").earlier(0)).length === 0, "a file that's gone, or no files open: nobody's");
  const marked = ownHistory(() => ({ ...ws, versionById: async () => enc.encode("\ufeffits\r\nown") }), () => "f1", true);
  ok("TO-tex", (await marked.earlier(0)).every((x) => x.text === "\ufeffits\nown") && (await marked.who("\ufeffits\nown"))?.author?.label === "Claude Code", "for the LaTeX editor: with its byte-order mark, and its line ends, as that editor has them", await marked.earlier(0));
  const replaced = ownHistory(() => ({ ...ws, history: async () => kept.map((v) => ({ ...v, fid: "other" })) }), () => "f1");
  ok("TO-replaced", !(await replaced.earlier(0)).length && !(await replaced.who("its\nown")), "a replacement between path lookup and history lookup contributes no versions or author");
}
{
  // ("A one" = the browser A made "one"; "~B one": it came into B's; the same letters: the same document)
  const at = (l) => l.split(", ").map((x, i) => { const [log, text] = x.replace("~", "").split(" "); return { time: `t${String(i).padStart(3, "0")}`, ms: i, meta: x.startsWith("~") ? { elsewhere: true } : null, base: null, where: log, log, sign: text }; });
  const shows = (l) => once(at(l)).map((v) => `${v.where} ${v.sign}`).join(", ");
  const is = (id, l, want, msg) => ok(id, shows(l) === want, msg, [l, shows(l), want]);
  is("TW-next", "A one, A two, ~B two, B three", "A one, A two, B three", "what came from another browser is shown once, as that one's");
  is("TW-before", "A one, ~B two, A two", "A one, A two", "…also where the copy's id is the earlier one");
  is("TW-open", "A one, A two, B two, B three", "A one, A two, B three", "what a file had as a browser first opened it is the version of the one that wrote it");
  // One browser saw the edit while the browser that made it was still waiting for the save to finish.
  const slow = at("A zero, A one, ~A two, B one, B two");
  const signs = new Set(needed(slow));
  const merged = once(slow.map((v) => signs.has(v.time) ? v : { ...v, sign: undefined }));
  ok("TW-slow", merged.map((v) => v.time).join() === "t000,t001,t004", "an edit seen before its writer kept the opening version and the edit: each version once, the writer's", merged);
  ok("TW-slow-same", merged[1].same?.includes("t003") && merged[2].same?.includes("t002"), "both copies still lead to the versions shown", merged);
  is("TW-repeat", "A one, A two, B one, B two", "A one, A two, B one, B two", "two independent edits with the same texts stay separate");
  is("TW-different", "A one, ~A two, B one, B three", "A one, A two, B one, B three", "a different edit after opening the same file stays separate");
  is("TW-return", "B zero, A one, ~A two, B one, B two", "B zero, A one, A two, B one, B two", "returning to earlier text in an existing history stays visible");
  ok("TW-partial", once(slow.map((v, i) => i === 3 ? { ...v, base: "earlier" } : v)).length === 5, "the first version here has an earlier base outside the loaded range: keep it");
  ok("TW-author", once(slow.map((v, i) => i === 3 ? { ...v, meta: { author: { label: "Editor" } } } : v)).length === 5, "an attributed edit is not a copy of the opening text");
  ok("TW-other-base", once(slow.map((v, i) => i === 4 ? { ...v, base: "another" } : v)).length === 5, "an edit made on a different version stays separate");
  ok("TW-wait", once(slow.map((v, i) => i === 4 ? { ...v, sign: undefined } : v)).length === 5, "until the edit is known keep both versions");
  is("TW-run", "B zero, A one, A two, ~B one, ~B two, B three", "B zero, A one, A two, B three", "several of them, taken in after more were made");
  is("TW-back", "A one, A two, A one", "A one, A two, A one", "one browser that has a text again: each is a version");
  is("TW-program", "A one, B two, ~B one", "A one, B two, B one", "a program put an earlier text back, after this browser's own change: shown");
  is("TW-program-only", "B zero, A one, A two, ~B one", "B zero, A one, A two, B one", "…and where nothing says that it's a copy");
  is("TW-own", "A one, B two, B one", "A one, B two, B one", "a person made an earlier text again: shown");
  is("TW-both", "A one, ~A two, ~B two", "A one, A two", "a program's change that both took in: once");
  is("TW-three", "A one, ~B one, ~C one, A two", "A one, A two", "three browsers: once");
  const l = at("A one, ~B one"); l[0].sign = l[1].sign = undefined;
  ok("TW-unknown", once(l).length === 2, "where it isn't known what a version is, all are shown");
  const run = "B zero, A one, A two, ~B one, ~B two, B three, B four, B five", asked = needed(at(run));
  const all = at(run), some = once(all.map((v) => (asked.includes(v.time) ? v : { ...v, sign: undefined })));
  ok("TW-enough", some.map((v) => v.time).join() === once(all).map((v) => v.time).join() && !asked.includes("t006") && !asked.includes("t007"), "…and that is enough", [some.length, asked]);
  ok("TW-sign", signOf({ a: 1, b: [2, { c: 3, d: 4 }] }) === signOf({ b: [2, { d: 4, c: 3 }], a: 1 }) && signOf("one") !== signOf("two") && signOf({ a: [1, 2] }) !== signOf({ a: [2, 1] }), "a document's sign: the same whatever order its fields are in, and another for another");
  const s = once(at("A one, ~B two, A two"));
  ok("TW-same", s[1].time === "t002" && s[1].same.join() === "t001" && !("same" in s[0]), "the one shown knows which it stands for", s);
}
console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
process.exit(fails ? 1 : 0);
