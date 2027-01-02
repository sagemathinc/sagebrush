// ci: checks.1 order=69 runner=bun
// Older copies of the agents' own records (host/src/agents/older-copies.ts): how much they take, which of them may go, and that nothing
// goes whose every byte isn't in the record in use.
//   bun host/test/test-older-copies.mjs
import { appendFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { olderCopies, removeOlder, sizes, sizeWords } from "../src/agents/older-copies.ts";
import { placeTranscript } from "../src/agents/claude.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("older-copies"), home = tempHome();
let n = 0;
const put = (f, text, at) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); utimesSync(f, at, at); return f; };
const S = "0b0e7c1a-1111-4222-8333-abcdefabcdef";
/** a host's folder with subscriptions a, b, c, d; the conversation went from a to b, c and then d */
function made({ agent = "claude", own = "a one\n", texts = {} } = {}) {
  const dir = join(home, `h${++n}`), at = (id) => join(dir, "accounts", `${agent}-${id.repeat(16)}`);
  const rec = (id) => (agent === "claude" ? join(at(id), "projects", "-work", `${S}.jsonl`) : join(at(id), "sessions", "2026", "12", "31", `rollout-2026-12-31T01-02-03-${S}.jsonl`));
  const t = { a: own, b: own + "b two\n", c: own + "b two\nc three\n", d: own + "b two\nc three\nd four\n", ...texts };
  Object.keys(t).forEach((id, i) => put(rec(id), t[id], 1000 + i));
  const places = Object.keys(t).map((id) => ({ id, agent, dir: at(id), made: true })), chat = { session: S, agent, on: "d", settled: true, busy: false, moved: Date.now() - 2 * 86_400_000 };
  return { dir, at, rec, places, chat, look: (c = {}) => olderCopies(places, [{ ...chat, ...c }]), has: () => Object.keys(t).filter((id) => existsSync(rec(id))).join("") };
}
const yes = () => true;
for (const agent of ["claude", "codex"]) {
  const h = made({ agent }), l = await h.look(), before = readFileSync(h.rec("d"), "utf8");
  ok(l.go.length === 2 && l.stays.n === 1 && l.differs.n === 0 && h.has() === "abcd", `${agent}: all but the one in use and the newest other may go; looking changes nothing`, l);
  const r = await removeOlder(l, () => [h.chat], yes);
  ok(r.n === 2 && r.bytes === 6 + 12 && h.has() === "cd" && readFileSync(h.rec("d"), "utf8") === before && (await h.look()).go.length === 0, "…they go, and the others are as they were", r);
}
{
  const h = made();
  ok((await h.look({ busy: true })).go.length === 0 && (await h.look({ settled: false })).go.length === 0 && (await h.look({ on: "z" })).go.length === 0 && (await olderCopies(h.places, [])).go.length === 0, "a turn under way, none that ended well yet, a subscription without a record, a conversation nobody named: nothing goes");
  ok((await h.look({ on: "b" })).go.length === 0, "another one is newer than the one in use: nothing goes");
  h.places[0].made = false; ok((await h.look()).go.length === 1 && !(await h.look()).go.some((x) => x.file.includes("aaaa")), "the person's own folder isn't touched");
}
{
  const big = "x".repeat((1 << 20) + 7), h = made({ own: `${big}\n`, texts: { a: `${big.slice(0, -1)}y\n` } }), l = await h.look();
  ok(l.go.length === 1 && l.differs.n === 1 && l.differs.bytes === big.length + 1, "one byte is another, late in it: it stays, and is counted", l);
  const g = made({ texts: { a: "a one\nb two\nc three\nd four\nand more\n" } }); ok((await g.look()).go.length === 1 && (await g.look()).differs.n === 1, "longer than the one in use: it stays");
  const e = made({ texts: { a: "a one\nb two\nc three\nd four\n" } }); ok((await e.look()).go.length === 2, "the very same: it goes");
}
{ // (who uses it)
  const h = made(), other = { ...h.chat, on: "b" }, both = (c = {}) => olderCopies(h.places, [h.chat, { ...other, ...c }]), l = await both();
  ok(l.go.map((x) => x.file).join() === h.rec("a") && l.stays.n === 1, "another conversation is on an older copy: that one stays, and so does the newest other", l);
  const k = made({ texts: { e: "a one\nb two\nc three\nd four\ne five\n" } }), l2 = await olderCopies(k.places, [{ ...k.chat, on: "e" }, { ...k.chat, on: "b" }]); ok(l2.go.map((x) => x.file).join() === [k.rec("c"), k.rec("a")].join(), "…with more of them, only those go that nobody is on", l2);
  for (const c of [{ busy: true }, { settled: false }, { moved: Date.now() - 3_600_000 }, { on: "z" }]) { const l3 = await olderCopies(k.places, [{ ...k.chat, on: "e" }, { ...k.chat, on: "b", ...c }]); ok(l3.go.length === 0, `one of the two isn't ready (${JSON.stringify(c).slice(0, 14)}…): nothing goes`, l3); }
  ok((await made().look({ moved: Date.now() - 86_300_000 })).go.length === 0 && (await made().look({ moved: undefined })).go.length === 0 && (await made().look({ moved: Date.now() - 86_500_000 })).go.length === 2, "a day after the move, not before; and not where that isn't known");
  const big = "x".repeat(6 << 20), g = made({ own: `${big}\n` }); let turns = 0, on = true; const tick = () => { turns++; if (on) setImmediate(tick); }; tick(); const l4 = await g.look(); on = false; ok(l4.go.length === 2 && turns >= 10, "while two long ones are compared, other work goes on", turns);
  const m = made({ own: `${big}\n` }), l5 = await m.look(); let busy = false; const goes = removeOlder(l5, () => [m.chat], () => !busy); busy = true; ok((await goes).n === 0 && m.has() === "abcd", "a turn that begins while they're compared again: it stays");
}
{ // (it goes back between the look and the removing, and has no turn there yet)
  const h = made(), l = await h.look(), r = await removeOlder(l, () => [{ ...h.chat, on: "a" }], yes); ok(l.go.length === 2 && existsSync(h.rec("a")) && !existsSync(h.rec("b")) && r.n === 1, "it went back to that subscription meanwhile, without a turn yet: the record there stays", [r, h.has()]);
  const g = made(), k = await g.look(); ok((await removeOlder(k, () => [{ ...g.chat, busy: true }], yes)).n === 0 && (await removeOlder(k, () => [], yes)).n === 0 && g.has() === "abcd", "…a turn began, or nobody knows the conversation any more: nothing goes");
}
{ // (back to a subscription whose copy is gone)
  const h = made(), cwd = join(h.dir, "work"), kept = put(join(h.dir, "chats", "c", "agent", `${S}.jsonl`), "a one\nb two\nc three\nd four\ne five\n", 2000); await removeOlder(await h.look(), () => [h.chat], yes);
  const none = !existsSync(h.rec("a")), put1 = placeTranscript(kept, cwd, S, h.at("a")), at = readdirSync(join(h.at("a"), "projects"), { recursive: true }).filter((f) => String(f).endsWith(".jsonl")).map((f) => join(h.at("a"), "projects", String(f))); ok(none && put1 && at.length === 1 && readFileSync(at[0], "utf8") === readFileSync(kept, "utf8"), "a conversation goes back to a subscription whose copy is gone: its record is put there anew, whole, from this host's own copy", at);
}
{ // (between the look and the removing)
  const change = [["written to", (h) => appendFileSync(h.rec("a"), "more\n")], ["another file in its place", (h) => { renameSync(h.rec("a"), `${h.rec("a")}.was`); put(h.rec("a"), "a two\n", 1000); }],
    ["the one in use was cut", (h) => writeFileSync(h.rec("d"), "a o")], ["the one in use is another", (h) => writeFileSync(h.rec("d"), "d".repeat(400))],
    ["a link in its place", (h) => { renameSync(h.rec("a"), join(h.dir, "else")); symlinkSync(join(h.dir, "else"), h.rec("a")); }],
    ["its folder is a link now", (h) => { renameSync(h.at("a"), join(h.dir, "moved")); symlinkSync(join(h.dir, "moved"), h.at("a")); }]];
  for (const [what, f] of change) { const h = made(), l = await h.look(); f(h); await removeOlder(l, () => [h.chat], yes); ok(existsSync(h.rec("a")), `meanwhile: ${what}: it stays`); }
  const h = made(), l = await h.look(); let asked = 0; await removeOlder(l, () => [h.chat], () => ++asked > 1); ok(asked === 2 && h.has().length === 3, "asked before each: a no keeps that one", h.has());
}
{ // (links)
  const h = made(); renameSync(h.rec("a"), join(h.dir, "else")); symlinkSync(join(h.dir, "else"), h.rec("a")); ok((await h.look()).go.length === 1, "a record that's a link isn't one");
  const g = made(); renameSync(join(g.at("a"), "projects"), join(g.dir, "p")); symlinkSync(join(g.dir, "p"), join(g.at("a"), "projects")); ok((await g.look()).go.length === 1, "nor what a linked folder has");
  const k = made({ texts: { a: "a one\n" } }); renameSync(k.rec("a"), `${k.rec("a")}.x`); linkSync(k.rec("d"), k.rec("a")); ok((await k.look({ on: "d" })).go.every((x) => !x.file.includes("aaaa")), "a second name of the one in use isn't a copy");
  const two = made(); two.places.push({ ...two.places[3], id: "e" }); ok((await olderCopies(two.places, [two.chat])).go.length === 2, "one folder listed twice is one");
}
{ // (what lies beside a record)
  const h = made(), by = (id, f) => join(h.rec(id).slice(0, -6), f);
  put(by("a", "subagents/one.jsonl"), "s1\n", 1000); put(by("d", "subagents/one.jsonl"), "s1\ns2\n", 1003); put(by("a", "subagents/only.jsonl"), "s\n", 1000); put(by("a", "tool-results/r.txt"), "r1", 1000); put(by("d", "tool-results/r.txt"), "r2", 1003);
  const l = await h.look(); await removeOlder(l, () => [h.chat], yes);
  ok(!existsSync(by("a", "subagents/one.jsonl")) && existsSync(by("a", "subagents/only.jsonl")) && existsSync(by("a", "tool-results/r.txt")) && l.differs.n === 2 && existsSync(by("d", "tool-results/r.txt")), "beside it: only what is whole beside the one in use too", l);
}
{
  const h = made(); put(join(h.dir, "search", "index.db"), "x".repeat(50), 1); put(join(h.dir, "chats", "c", "log"), "x".repeat(70), 1); put(join(h.dir, "accounts", "claude-old", "settings.json"), "{}", 1);
  const s = sizes(h.dir); ok(s.search === 50 && s.chats === 70 && s.older === 6 + 12 + 20 && s.accounts === 6 + 12 + 20 + 27 + 2, "what takes the room, by kind", s);
  ok(sizeWords({ accounts: 3.21e9, older: 1.6e9, chats: 2e6, search: 1 }) === "On this disk: conversations 2 MB, the agents' own records of them 3.2 GB (1.6 GB of that are older copies, from before a conversation went on with another subscription), the search 1 MB." && !/older/.test(sizeWords({ accounts: 1, older: 0, chats: 0, search: 0 })), "…in words", sizeWords(s));
  ok(JSON.stringify(sizes(join(home, "none"))) === '{"accounts":0,"older":0,"chats":0,"search":0}', "a folder that isn't there: nothing");
}
done();
