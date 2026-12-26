// ci: web-runner order=412 runner=bun
// TimeTravel of a text file, without a page: its versions (log.ts), who they are by where that's known (own-files.ts),
// and what its Changes show (panel.ts's line diff's input).
//   bun web/timetravel/test-text-log.mjs
import { createImmerDbCodec, PatchHistory } from "../notebook/patch-history.js";
import { TextLog } from "./log.ts";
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
  A.begin(base, null); A.typed("a1\nb\nc\n", base);
  const B = await open(s);
  B.begin(base, null); B.typed("a\nb\nc2\n", base);
  ok("TL-tabs", B.head() === "a1\nb\nc2\n" && texts(B).length === 3, "another tab's version meanwhile: put together, neither's edit undone in it", texts(B));
  ok("TL-tabs-told", A.head() === B.head(), "…and the other tab has it", A.head());
  B.typed("X\nb\nc2\n", "a\nb\nc2\n");
  ok("TL-same-line", B.head() === "X\nb\nc2\n" && texts(B).includes("a1\nb\nc2\n"), "the same line in both: the text as it is here, the other's still a version", texts(B));
}
{
  const enc = new TextEncoder(), kept = [
    { id: 1, t: 10, author: undefined, text: "mine" }, { id: 2, t: 20, author: AGENT, step: "before", text: "mine 2" }, { id: 3, t: 20, author: AGENT, step: "after", text: "its\r\nown" },
    { id: 4, t: 30, author: { ...AGENT, label: "x\u202e" }, step: "after", text: "forged" },
  ];
  const ws = { pathOfFile: async (f) => (f === "f1" ? { ok: true, path: "/a.md" } : { ok: false, why: "none" }), history: async () => kept, versionById: async (_p, id) => enc.encode(kept.find((v) => v.id === id).text) };
  const h = ownHistory(() => ws, () => "f1");
  ok("TO-key", h.key() === fileHistoryKey("f1") && !/:s\d+$/.test(fileHistoryKey("s12")) && ownHistory(() => ws, () => undefined).key() === null, "kept by the file, not its name", h.key());
  const e = await h.earlier(0), late = await h.earlier(20);
  ok("TO-earlier", e.length === 2 && e[0].by.step === "before" && e[1].by.at === 20 && late.length === 0, "what agents here wrote before, with their names and when; nothing else, nor what is known already", e);
  ok("TO-who", (await h.who("its\nown"))?.author?.label === "Claude Code" && (await h.who("something else")) === null, "a change is an agent's only if it's the text that agent wrote");
  ok("TO-gone", (await ownHistory(() => ws, () => "f2").who("its\nown")) === null && (await ownHistory(() => null, () => "f1").earlier(0)).length === 0, "a file that's gone, or no files open: nobody's");
}
console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
process.exit(fails ? 1 : 0);
