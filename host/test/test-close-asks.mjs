// An agent asks for folders to be closed (host/src/drive/away-asks.ts askClose, close-question.ts, tools/close-tools.ts): one question for
// all of them, one at a time on this computer, answered by one word that the person's browser signs; each reason to refuse it, once; the
// host stopped in between; the order in which they go; and the one message to the agent at the end. With a stand-in for the putting
// away (drive/away.ts), which only notes what it's asked; then the signed word through a real host's channel and a real account's list.
//   bun host/test/test-close-asks.mjs
// ci: checks.1 order=79 runner=bun
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AWAY_LIMITS, openAwayAsks, shaOfAsk, UNTIMED, YOURS } from "../src/drive/away-asks.ts";
import { askText } from "../src/drive/ask-text.ts";
import { openClosed } from "../src/drive/closed.ts";
import { CLOSE_LIMITS, visible } from "../src/drive/close-question.ts";
import { channelText, folderYesList, foldersYesText } from "../src/link/vouch.ts";
import { openAdmission } from "../src/relay/admission.ts";
import { startRelay } from "../src/relay/relay.ts";
import { b64u, signer } from "../src/relay/wire.ts";
import { startHost } from "../src/main.ts";
import { accountOf } from "../src/sessions.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { registerAwayVerbs } from "../src/verbs/away.ts";
import { stopHere } from "../src/link/stop-here.ts";
import { registerCloseTools } from "../src/tools/close-tools.ts";
import { account } from "./account-kit.mjs";
import { keyOf, newDevice, pairedClient } from "./client.mjs";
import { check, freePort, tempHome, until } from "./kit.mjs";

const { ok, done } = check("close-asks");
process.exitCode = 1;
const home = realpathSync(tempHome()), work = join(home, "work"), A = "aaaaaaaaaaaaaaaa", B = "bbbbbbbbbbbbbbbb", HOUR = 3_600_000, sha256 = (s) => createHash("sha256").update(s).digest("hex");
let nth = 0;
const folder = (name = `f${++nth}`) => { const d = join(work, name); mkdirSync(d, { recursive: true }); return d; };
const HOST = { id: "h".repeat(26), key: b64u(randomBytes(32)) }, OF = { site: "https://sagebrush.space", account: "acc", generation: "one" };
const browser = () => { const s = signer(randomBytes(32)); return { id: b64u(s.pub), sign: s.sign }; };
function standIn(o = {}) {
  const S = { keys: new Map(), asked: [], put: [], looks: [], stops: {}, facts: {}, around: {}, heard: null, n: 0, runs: new Map(), free: 100e9, ...o };
  S.calls = {
    async awayLook(path) { S.looks.push(path); if (S.hold) await new Promise((r) => { S.go = r; }); return { id: `id-of-${path}`, sum: "s", folder: path, files: 12, folders: 2, links: 0, bytes: 5e9, stops: S.stops[path] ?? [], asks: [], again: [], againMore: 0, out: { n: 0, paths: [] }, needs: 5e9, free: 90e9, ...S.facts[path] }; },
    awayBegun: (key) => S.keys.has(key), async awayPut({ key, disk, yes, ...p }) { S.asked.push(key); (S.yes ??= []).push(yes); if (key && S.keys.has(key)) return { run: S.keys.get(key) }; const run = `r${++S.n}`; S.keys.set(key, run); S.put.push(p); S.runs.set(run, { run, kind: "away", folder: p.path, by: p.by, state: "running", at: Date.now() }); await S.onPut?.(run); return { run }; },
    awayStatus: (run) => S.runs.get(run) ?? null, awayBusy: () => [], async awayList() { return S.away ?? []; }, awayBar: () => S.bar ?? null, awayAbove: () => S.above ?? null, awayDue: () => S.due ?? 0, awayPlan: async (id) => { (S.planOf ??= []).push(id); if (S.plan === "fails") throw new Error("no line"); return S.plan ?? null; }, awayLeave: (id, on) => { const f = S.away?.find((x) => x.folder === id); if (!f) return false; if (on) { f.kept = true; S.bar = "kept"; } else { delete f.kept; S.bar = null; } return true; }, awayLies: (id, at) => S.lies?.[at] ?? "nothing", async awayPlace(run, w) { (S.texts ??= []).push([run, w]); return "put"; },
    async awayBack({ key, ...p }) { if (S.backFails) throw new Error(S.backFails); const run = `b${++S.n}`; (S.back ??= []).push(p); S.runs.set(run, { run, kind: "back", folder: p.folder, by: p.by, state: "running", at: Date.now() }); return { run, ...(S.turn ? { waits: "turn" } : {}) }; },
    async awayNames(id, o) { return { names: [{ path: "a/b.csv", size: 2000, mtime: 1 }, { path: "l", size: 0, mtime: 1, link: true }], found: 2, files: 9, more: !!S.more, ...(S.got = o, {}) }; }, async awayFile(o) { S.file = o; if (S.slow) await new Promise((r) => { S.go = r; }); if (S.fileFails) throw new Error(S.fileFails); }, onEnd(f) { S.heard = f; }, onNeeds() {}, awayNeeds: () => [],
  };
  S.end = (run, c) => { const r = { ...S.runs.get(run), ...c }; S.runs.set(run, r); return S.heard(r); };
  return S;
}
function asksOf(S, dir = `asks${++nth}`, o = {}) {
  const told = [], t = { add: o.add ?? 0 }, people = { [A]: { title: "Builder", handle: "builder", within: null, open: false }, [B]: { title: "Other", handle: null, within: null, open: false } };
  const book = openClosed({ dir: join(home, dir), here: (c) => !!people[c], now: () => Date.now() + t.add });
  const asks = openAwayAsks({ dir: join(home, dir), away: S.calls, macKey: new Uint8Array(32).fill(7), who: (c) => people[c] ?? null, nameFor: (c, to) => (people[c]?.named?.(to) ? people[c].handle : undefined), now: () => Date.now() + t.add, known: () => ["hunter2hunter2"], log: () => {}, halted: () => o.halted?.() ?? null, speeds: () => o.speeds ?? {}, fileMs: 50,
    tell: (chat, line, key) => { if (!told.some((x) => x.key === key)) told.push({ chat, line, key }); return true; },
    close: { made: async (d) => { (S.looked ??= []).push(d); return S.made?.(d) ?? true; }, computer: () => "Studio", host: o.host ?? HOST, stays: (f) => S.stays?.[f] ?? "", free: () => S.free, max: () => null, book, address: (p) => `studio:${p}`, line: () => 20e9,
      around: async (l) => (S.blind ? { known: new Map(), why: new Map(l.map((f) => [f, "the look broke off"])) } : { unseen: S.unseen, known: new Map(l.map((f) => [f, { last: 1, frees: 4e9, into: [], trees: 0, ...S.around[f] }])) }) } });
  return { asks, told, t, dir, people, book, last: () => told.at(-1)?.line ?? "",
    async ask(l, chat = A) { const r = asks.askClose(chat, { folders: l.map((p) => (typeof p === "string" ? { path: p, why: "it's finished" } : p)) }); await asks.settled(); return r.ok ? { ...r, r: asks.get(r.id) } : r; } };
}
const all = (r) => r.put.facts.map((f) => ({ folder: f.folder, leave: [], agreed: [] }));
/** `b`'s signed word to `r`, as the page makes it; `o` changes what is signed, `then` what is sent. */
const word = (b, r, yes = all(r), o = {}) => { const v = { of: OF, host: HOST.id, hostKey: HOST.key, id: r.id, sha: sha256(askText(r)), list: sha256(folderYesList(yes)), by: b.id, at: Date.now(), yes: randomBytes(16).toString("hex"), days: 60, ...o }; return { by: v.by, at: v.at, id: v.yes, days: v.days, sig: b.sign(foldersYesText(v)) }; };
/** …as it's sent */
const wire = ({ id, ...w }) => ({ ...w, yesId: id });
const from = (b, o = {}) => ({ identity: b.id, of: OF, may: () => true, has: async () => true, ...o });
const P = browser();

{ // ---- the person's own press: the same question, and no agent in it
  const own = async (x, f, b = from(P)) => { const r = x.asks.askOwn(f, b); await x.asks.settled(); return r.ok ? { ...r, r: x.asks.get(r.id) } : r; }, yes = (x, r, l = all(r)) => x.asks.approveClose(r.id, r.sha, l, word(P, r, l), from(P));
  const S = standIn(), x = asksOf(S), [f, g, h] = [folder(), folder(), folder()], agents = await x.ask([h]), a = await own(x, f), r = a.r;
  ok(agents.ok && a.ok && r.state === "waiting" && r.one === true && JSON.stringify(r.by) === JSON.stringify({ conversation: "", title: "", handle: null }) && r.why === "" && r.put.facts.length === 1 && r.put.facts[0].why === "" && r.computer === "Studio" && r.host === HOST.id && r.sum.files === 12 && r.room.need === 5e9 && r.sha === sha256(askText(JSON.parse(JSON.stringify(r)))), "while an agent's question waits: one folder, the same look, and the same text to sign, with nobody asking", r);
  ok((await own(x, f)).id === a.id && x.asks.list().filter((q) => q.by.conversation === "").length === 1 && x.asks.list(A).length === 1, "pressed again, or the page loaded anew: that one; it's on the list, and not among a conversation's");
  const y = await yes(x, r); ok(y.ok && S.put.length === 1 && S.put[0].path === f && S.put[0].signed.word.days === 60 && S.put[0].by === "", "the signed yes, and it's begun with the days it named", [y, S.put]);
  // (also if something answered to no name)
  x.people[""] = { title: "nobody", handle: null, within: null, open: false }; S.end("r1", { state: "removed", at: Date.now(), id32: "c1" }); delete x.people[""]; const over = x.asks.get(a.id);
  ok(over.state === "approved" && over.done && over.parts[0].state === "removed" && x.told.length === 0 && !("owed" in over), "closed: and no agent heard of the yes or of the end", [over, x.told]);
  const c = x.book.list().find((z) => z.path === f); ok(c?.by.conversation === "" && c.by.name === "the person" && JSON.stringify(S.texts) === JSON.stringify([["r1", { address: `studio:${f}` }]]), "it's on the list of closed folders as the person's, and the text at its place names no agent", [c, S.texts]);
  const d = await own(x, g); ok(x.asks.decline(d.id) && x.told.length === 0 && x.asks.get(d.id).state === "declined" && x.asks.decline(agents.id) === true, "a no to the person's own"); x.t.add += 7 * HOUR;
  const e = await own(x, g); x.asks.decline(e.id); const then = await x.ask([folder()]); ok(then.ok, "…keeps no agent from asking, as a no to an agent's does", then); x.asks.decline(then.id);
  ok((await own(x, g)).ok && !(await x.ask([folder()])).ok, "…and after a no to an agent the person can still press");
  const no = [x.asks.askOwn(h, "browser"), x.asks.askOwn(h, "account"), x.asks.askOwn(h, from(P, { may: () => false }))].map((z) => z.no); ok(no.join() === "browser,account,browser", "only from a browser of the account that may have things run here", no);
  const bad = [await own(x, join(work, "none")), await own(x, "rel"), await own(x, f + "\0")]; ok(bad.every((z) => !z.ok && typeof z.why === "string"), "no such folder", bad); }
{ // (what can't be closed, and the limits)
  const own = async (x, f) => { const r = x.asks.askOwn(f, from(P)); await x.asks.settled(); return r.ok ? { ...r, r: x.asks.get(r.id) } : r; }, S = standIn(), x = asksOf(S), [f, g, h] = [folder(), folder(), folder()];
  S.stays = { [f]: '"Paper" works there' }; S.stops[g] = [{ why: "special", n: 1, paths: ["a.sock"] }]; S.facts[h] = { needs: 95e9 };
  const a = await own(x, f), b = await own(x, g), c = await own(x, h);
  ok(!a.ok && a.why === 'it stays open: "Paper" works there', "an agent works in it: said at once", a);
  ok(b.r.state === "failed" && /^It can't be closed: it's a socket/.test(b.r.ended) && b.r.not[0].folder === g && /^It can't be closed: it needs 95 GB in your storage at Sagebrush, and 90 GB are free/.test(c.r.ended) && x.told.length === 0, "found by the look, or no room: the reason is the request's end, in words for the person", [b.r, c.r]);
  for (let i = 0; i < AWAY_LIMITS.perHour + 2; i++) x.asks.decline((await own(x, folder())).id); const n = await x.ask([folder()]); ok(n.ok, "the person's own count for no limit of the agents", n);
  const S2 = standIn({ hold: true }), y = asksOf(S2), k = folder(), q = y.asks.askOwn(k, from(P)); await until(() => S2.go); y.asks.stop(); S2.hold = false; S2.go(); const z = asksOf(S2, y.dir); await z.asks.settled();
  ok(z.asks.get(q.id)?.state === "waiting", "this host starts again while it looks: the question is still there, and looked at anew", z.asks.get(q.id));
  z.t.add = 25 * HOUR; ok(z.asks.get(q.id).state === "void" && z.told.length === 0, "it stands for a day, as any other"); }
{ // ---- asked once, for all; the yes; the one message
  const S = standIn(), x = asksOf(S), [f, g, h, i] = [folder(), folder(), folder(), folder()];
  S.facts[f] = { again: [{ path: "node_modules", files: 9, bytes: 1e9 }] }; S.around[f] = { again: { node_modules: 9e8 } };
  S.stays = { [h]: "\"Paper\" works there" }; S.stops[i] = [{ why: "special", n: 1, paths: ["a.sock"] }]; x.book.note(f, { chat: A, name: "x\u202ey" }, "old\nplots");
  const a = await x.ask([{ path: f, why: "done\u202e with\nhunter2hunter2" }, g, h, i]), r = a.r;
  ok(a.ok && r.state === "waiting" && r.one && r.computer === "Studio" && r.put.facts.map((y) => y.folder).join() === [f, g].join() && x.told.length === 0, "what can go is asked for in one question; the agent hears nothing yet", r);
  ok(!/hunter2|\u202e|\n/.test(r.put.facts[0].why) && /^x ?y$/.test(r.put.facts[0].kept[0].who) && r.put.facts[0].kept[0].note === "old plots" && r.put.facts[0].path === f, "the agent's words and the notes: one line each, without secrets and signs that nobody sees", r.put.facts[0]);
  ok(r.put.facts[0].cleaned[0].how === "npm install" && r.put.facts[0].cleaned[0].frees === 9e8 && r.sum.files === 24 && r.sum.bytes === 10e9 && r.sum.frees === 8e9 && r.sum.cleaned === 1e9 && r.room.need === 10e9 && r.room.free === 90e9, "what isn't stored, the sums, and the room for all together", [r.sum, r.room]);
  ok(r.sha === sha256(askText(JSON.parse(JSON.stringify(r)))) && r.expires - r.ready === 24 * HOUR, "the page sums the same from what it was sent; it stands for a day", r.sha);
  const other = await x.ask([folder()], B); ok(!other.ok && /another agent's question/.test(other.why) && other.why.includes(a.id), "one question at a time on this computer, whoever asks", other);
  ok(!(await x.asks.approve(a.id, r.sha)).ok, "an unsigned yes isn't one");
  const yes = [{ folder: f, leave: ["node_modules"], agreed: [] }, { folder: g, leave: [], agreed: [] }], y = await x.asks.approveClose(a.id, r.sha, yes, word(P, r, yes), from(P));
  ok(y.ok && S.put[0].signed.by === P.id && S.put.every((p) => p.signed.word.days === 60 && /^[0-9a-f]{32}$/.test(p.signed.word.id) && p.signed.word.id === S.put[0].signed.word.id) && JSON.stringify(S.put.map((p) => [p.path, p.leave])) === JSON.stringify([[f, ["node_modules"]], [g, []]]) && x.told.length === 0, "signed: both go, as the person said it; still no message", y);
  const kept = JSON.parse(readFileSync(join(home, x.dir, "requests.json"), "utf8")), had = (kept.data ?? kept).requests[0].signed; ok(had?.by === P.id && had.yes.length === 2 && had.sig.length > 80, "the word is kept as it was signed", had);
  S.end("r1", { state: "running" }); S.end("r1", { state: "removed", id32: "c1" }); ok(x.told.length === 0, "one of the two is over: no message"); S.free = 108e9; S.end("r2", { state: "stays", why: "changed" });
  const m = x.last();
  ok(x.told.length === 1 && m.startsWith(`[folder request ${a.id}] Closed 1 folder: "${f}" (4.0 GB stored, 1.0 GB cleaned and not stored). folder_open`) && /Free on this disk before: 100 GB, now: 108 GB/.test(m) && m.includes(`"${g}" (nothing was taken from it): something in it changed`) && m.includes(`"${h}" (nothing was taken from it): "Paper" works there`) && m.includes("a.sock") && !m.includes("\n"), "all over: one message, which names what was closed and each that wasn't, with why", m);
  ok(x.asks.get(a.id).done && S.end("r2", { state: "stays", why: "changed" }) && x.told.length === 1, "…once");
  ok((await x.ask([g], B)).ok, "then the next question may be asked");
}
{ // ---- opening: what's said of the plan and the room, how often, for whom, and when the person said to leave it closed
  const S = standIn(), x = asksOf(S), V = "ab".repeat(32), UNTIL = Date.UTC(2027, 2, 1, 12), AT = Date.UTC(2026, 11, 31, 12), shut = (path, id) => { mkdirSync(join(path, ".."), { recursive: true }); x.book.add({ folder: id, path, run: "r", at: AT, by: { conversation: A, name: "@builder" }, why: "done", files: 10, bytes: 4e9, cleaned: [] }); (S.away ??= []).push({ folder: id, name: path.split("/").pop(), computer: "Studio", here: false, files: 10, bytes: 4e9, at: 1, version: V, state: "final" }); (S.lies ??= {})[path] = "closed"; return path; };
  const open = (f, chat = A, o = {}) => x.asks.askOpen(chat, { folder: f, ...o }), p = (n) => shut(join(work, `plan/${n}`), n), says = async (plan, n) => { S.plan = plan; return (await open(p(n))).text; };
  const t1 = await says({ plan: false, until: UNTIL }, "q1"), t2 = await says({ plan: true, until: null }, "q2"), t3 = await says(null, "q3"), t4 = await says("fails", "q4");
  ok(/The account has no plan now, so it can't be closed again until there is one\. The stored copy stays until March 1, 2027 at least\.$/.test(t1), "no plan: it's said that it can't be closed again, and until when the copy stays", t1);
  ok(!/has no plan|If the account/.test(t2) && /The stored copy stays\.$/.test(t2) && [t3, t4].every((t) => /If the account has no plan by now, it can't be closed again\. The stored copy stays\.$/.test(t)), "with a plan nothing of that; where the site doesn't say, no more than that it may be so, and never a date", [t2, t3, t4]);
  const t5 = await says({ plan: true, until: null, goes: UNTIL }, "q6"); ok(/The stored copy is to be deleted, as the person asked: it goes on March 1, 2027\.$/.test(t5) && S.planOf.at(-1) === S.back.at(-1).folder, "a copy that the person asked to delete: it's said when it goes, and never that it stays; asked of this very folder", [t5, S.planOf]);
  const PAST = Date.UTC(2026, 10, 1, 12), t6 = await says({ plan: false, until: PAST }, "q7"), t7 = await says({ plan: true, until: null, goes: PAST }, "q8"); ok(/The stored copy was to stay until November 1, 2026\. That's over, and it may be deleted from now on\.$/.test(t6) && /The stored copy may be deleted from now on, as the person asked\.$/.test(t7), "that day is over: the copy may be deleted from now on, and it's never said that it stays", [t6, t7]);
  S.turn = true; const w = await says({ plan: true, until: null }, "q5"); ok(/It waits for its turn first, as two folders are opened at a time; the room on the disk is looked at again then/.test(w), "two are being opened: it's said that it waits", w); S.turn = false;
  const big = p("big"); S.free = 23e9; S.plan = { plan: false, until: UNTIL }; const n1 = (await open(big)).why; S.plan = { plan: true, until: null }; const n2 = (await open(big)).why; S.plan = { plan: false, until: PAST }; const n4 = (await open(big)).why; S.plan = null; const n3 = (await open(big)).why, had = S.back.length;
  ok(/^it needs 4\.0 GB, 23 GB are free on this disk, and 20 GB of that have to stay free\. Nothing was removed for it\. It stays closed, as since December 31, 2026; its stored copy stays until March 1, 2027 at least\. If you need one file, closed_file fetches it\. Tell the person if you need all of it$/.test(n1), "no room and no plan: its size, both dates, and no word of closing others", n1);
  ok(/Close others first/.test(n2) && /If the account has a plan, closing others first/.test(n3) && !/until/.test(n2 + n3), "…with a plan, closing others helps; a date that the site doesn't say isn't guessed", [n2, n3]);
  ok(/; its stored copy was to stay until November 1, 2026\. That's over, and it may be deleted from now on\. /.test(n4) && !/stays stored/.test(n4), "…and no room, when that day is over: the only copy isn't said to stay", n4); S.free = 100e9;
  for (let i = 0; i < AWAY_LIMITS.perHour + 2; i++) { const r = await open(p(`many${i}`)); if (!r.ok) ok(false, `opening number ${i}`, r); } const q = await x.asks.askBack(A, { folder: "big", to: join(work, "plan/else"), why: "x" }); ok(q.ok && S.back.length === had + AWAY_LIMITS.perHour + 2, "openings at their own place don't count in what may be asked in an hour", q);
  // (left closed)
  ok(x.asks.leaveClosed("big", true) && x.asks.get(q.id).state === "void" && /The person said to leave it closed: nothing was opened\./.test(x.last()), "the person leaves it closed: what an agent had asked for is over, and it hears why", [x.asks.get(q.id).state, x.last()]);
  const k = [await open(big), await x.asks.askBack(A, { folder: "big", to: join(work, "plan/else"), why: "x" })]; ok(k.every((r) => !r.ok && r.why === "the person said to leave it closed"), "…nobody opens it, or asks for it at another place", k); ok(!x.asks.leaveClosed("nope", true), "one that isn't closed here: no"); x.asks.leaveClosed("big", false); ok((await open(big)).ok, "taken back: it's opened");
  // (held to a folder: of others nothing, not that there are any)
  const mine = folder("plan/mine"), its = shut(join(mine, "data"), "its"), far = shut(join(work, "secret plan/theirs"), "far"); x.people[B] = { title: "Held", handle: null, within: mine, open: false };
  const tell = async (r) => { const z = await r; return z.ok ? z.text : z.why; }, none = [await tell(open(far, B)), await tell(open("far", B)), await tell(open(far, B, { to: join(mine, "x") })), await tell(x.asks.askBack(B, { folder: "far", to: join(mine, "x"), why: "x" })), await tell(x.asks.askBack(B, { folder: "theirs", to: join(mine, "x"), why: "x" })), await tell(x.asks.names(B, { folder: "far" }))], nope = await tell(x.asks.askBack(B, { folder: "nope", to: join(mine, "x"), why: "x" }));
  ok(none.every((t) => /none/.test(t) && !/studio|big|q1|many/i.test(t)) && none[3] === nope && none[4] === nope, "an agent that's held to a folder hears of a closed one elsewhere just what it hears of one that there isn't, by its path, its id or its name", [none, nope]);
  const out = await open(its, B, { to: join(work, "out") }); ok(!out.ok && out.why === `you may ask only for folders in "${mine}", where you work`, "…nor has its own put elsewhere", out);
  S.backFails = "Another folder is being brought back there: /home/x/secret plan"; const hid = await open(its, B); S.backFails = null; S.due = 77e9; const due = await open(its, B); S.due = 0; ok(!hid.ok && !/secret|Another/.test(hid.why) && !due.ok && !/77|secret|@/.test(due.why), "…and no refusal names another folder, or the room that others need", [hid, due]);
  const yes = await open(its, B); ok(yes.ok, "its own opens", yes);
}
{ // ---- on the list of what's closed; opened again; one file; what a folder is for
  const S = standIn(), x = asksOf(S), f = folder("done/plots"), g = folder(), V = "ab".repeat(32); S.facts[f] = { again: [{ path: "node_modules", files: 2, bytes: 1e9 }] };
  const a = await x.ask([{ path: f, why: "plots are in the paper" }, g]), yes = all(a.r); yes[0].leave = ["node_modules"]; await x.asks.approveClose(a.id, a.r.sha, yes, word(P, a.r, yes), from(P));
  S.end("r1", { state: "removed", id32: "c1" }); S.end("r2", { state: "stays", why: "changed" });
  const c = x.book.list(); ok(c.length === 1 && c[0].path === f && c[0].folder === "c1" && c[0].files === 10 && c[0].bytes === 4e9 && c[0].cleaned[0].how === "npm install" && c[0].by.name === "@builder" && x.book.inside(join(work, "done")).length === 1 && x.book.at(f)?.folder === "c1", "what was closed is on the list, without what wasn't stored; what stayed isn't", c);
  ok(S.texts.length === 1 && S.texts[0][0] === "r1" && S.texts[0][1].address === `studio:${f}` && S.texts[0][1].by === "@builder" && S.texts[0][1].why === "plots are in the paper", "a text is put at its place: who asked, and why", S.texts);
  S.end("r1", { state: "removed", id32: "c1" }); { const { heard } = S; ok(asksOf(S, x.dir).book.list().length === 1, "said twice, and after a restart: one line"); S.heard = heard; }
  S.away = [{ folder: "c1", name: "plots", computer: "Studio", here: false, files: 10, bytes: 4e9, at: 1, version: V, state: "final" }]; S.lies = { [f]: "closed" };
  const no = async (o, why, to) => { const r = await x.asks.askOpen(A, { folder: f, ...o }); ok(!r.ok && why.test(r.why) && !S.back?.length, to, r); };
  await no({ folder: g }, /none that's closed here lay at .*Closed are: "[^"]*plots"/, "one that isn't closed: said, with those that are");
  S.lies[f] = "folder"; await no({}, /something else lies at .* nothing is written over it\. Give `to`/, "something new lies there: not opened"); S.lies[f] = "closed";
  S.free = 23e9; await no({}, /it needs 4\.0 GB, 23 GB are free on this disk, and 20 GB of that have to stay free/, "the disk would be too full afterwards: said, with what helps"); S.free = null; await no({}, /can't be told now/, "…nor where that isn't known"); S.free = 100e9;
  S.due = 77e9; await no({}, /others are being opened or closed here now: .*too little/, "…nor with what others have still to write"); S.due = 0;
  for (const [bar, why] of [["gone", /isn't there any more\. Ask the person to open it in the browser$/], ["other", /is another one now, or lies on another disk\. Ask/], ["unknown", /wasn't written down when it was closed\. Ask/], ["shut", /nothing can be written/], ["differs", /wasn't the same as what was saved\. Ask/]]) { S.bar = bar; await no({}, why, `not without the person (${bar})`); } S.bar = null;
  S.away[0].state = "begun"; await no({}, /no such stored copy/, "one that isn't held for good"); S.away[0].state = "final";
  const o = await x.asks.askOpen(A, { folder: `studio:${f}/` }), n = x.told.length;
  ok(o.ok && S.back.length === 1 && S.back[0].to === f && S.back[0].alone === true && S.back[0].folder === "c1" && /^Begun .*4\.0 GB, 10 files.*Not stored, so to be made again: "node_modules" \(npm install\)\. If the account has no plan by now, it can't be closed again\. The stored copy stays\./.test(o.text) && x.asks.get(o.id).own, "at its own place: at once, without a question", o);
  ok(!(await x.asks.askOpen(A, { folder: "c1" })).ok && S.back.length === 1, "asked twice: one opening");
  S.end("b3", { state: "back", where: f }); ok(x.told.length === n + 1 && /is here again/.test(x.last()) && !/said yes/.test(x.told.map((t) => t.line).slice(n).join()) && x.book.list().length === 0, "it's there: one message, and it's off the list", x.told.slice(n));
  x.book.add({ ...c[0] }); const other = await x.asks.askOpen(A, { folder: f, to: join(work, "elsewhere") }); ok(other.ok && x.asks.get(other.id).state === "waiting" && !x.asks.get(other.id).own && S.back.length === 1, "at another place: the person is asked", other);
  ok(!("above" in x.asks.get(other.id).back), "…with nothing to name"); x.asks.decline(other.id); S.above = "other"; const far = await x.asks.askBack(A, { folder: "c1", to: f, why: "x" }), q = x.asks.get(far.id); ok(q.back.above === "other", "the folder above is another one now: the question says so", q); const yes1 = await x.asks.approve(far.id, q.sha); ok(S.back.at(-1).above === "other" && !S.back.at(-1).alone, "…and the yes is to that", [S.back.at(-1), yes1]); S.above = null; { const m = x.told.length; S.end(x.asks.get(far.id).parts[0].run, { state: "stays", why: "differs", names: ["a.txt"] }); ok(x.told.length === m + 1 && /wasn't opened: what came back isn't the same as what was saved: "a\.txt"\. It's still closed\. Only the person can open it all the same, in the browser\./.test(x.last()) && x.book.list().length === 1, "it came back otherwise: not open, still on the list, and the agent hears who can open it", x.last()); } S.away[0].odd = { names: ["a.txt"], total: 1 }; const odd = await x.asks.askBack(A, { folder: "c1", to: f, why: "x" }); ok(!odd.ok && /Ask the person to open it/.test(odd.why), "…an agent's question to open it again isn't put", odd); delete S.away[0].odd; S.back.length = 1; S.backFails = "offline"; const bad = await x.asks.askOpen(A, { folder: f }); ok(!bad.ok && /offline/.test(bad.why) && x.book.list().length === 1, "it couldn't be begun: said at once, and it's still closed", bad);
  // (names and one file)
  const names = await x.asks.names(A, { folder: f, find: "csv" }); ok(names.ok && /2 of its 9 files have that in their path/.test(names.text) && /"a\/b\.csv" 2\.0 KB\n"l" \(a link\)/.test(names.text) && S.got.find === "csv", "its files' names", names);
  const got = await x.asks.file(A, { folder: f, file: "a/b.csv", to: join(work, "b.csv") }); ok(got.ok && S.file.to === join(work, "b.csv") && /The folder stays closed/.test(got.text), "one file", got);
  for (const file of ["../x", "/etc/passwd", "a//b", "", "a/."]) ok(!(await x.asks.file(A, { folder: f, file, to: join(work, "b") })).ok, `not ${JSON.stringify(file)}`);
  S.slow = true; const m = x.told.length, slow = await x.asks.file(A, { folder: f, file: "big", to: join(work, "big") }); S.go(); await until(() => x.told.length > m, 1000); ok(slow.ok && /you get a message/.test(slow.text) && /^\[closed file\] "big" of .* is at /.test(x.last()), "a large one: a message later", [slow, x.last()]); S.slow = false;
  // (held to a folder)
  x.people[B] = { ...x.people[B], within: join(work, "held") }; folder("held");
  ok(x.asks.closed(B).length === 0 && x.asks.closed(A).length === 1 && !(await x.asks.askOpen(B, { folder: f })).ok && !(await x.asks.names(B, { folder: "c1" })).ok && !/plots/.test((await x.asks.names(B, { folder: "nope" })).why), "an agent that's held to a folder hears of none outside of it");
  ok(!(await x.asks.file(B, { folder: f, file: "a", to: join(work, "held", "a") })).ok && !x.asks.keep(B, { folder: g, for: "x" }).ok, "…nor takes a file of one, nor keeps one");
  // (no browser can open it)
  x.book.unopened("c1", "keys"); ok(x.book.troubles() === 0, "a browser that hasn't got the keys says nothing of the copy"); ok(!x.asks.forgetClosed("c1"), "one that opens isn't taken off the list");
  x.book.unopened("c1", "gone"); const stop = await x.ask([g]); ok(x.book.troubles() === 1 && !stop.ok && /nothing more is closed until the person has looked/.test(stop.why), "one that no browser can open: nothing more is closed", stop);
  const y = asksOf(S, x.dir); ok(y.book.troubles() === 1 && y.asks.forgetClosed("c1") && y.book.list().length === 0 && y.book.troubles() === 0 && JSON.stringify(JSON.parse(readFileSync(join(home, x.dir, "closed.json"), "utf8"))).includes("asideAt"), "…also after a restart, till the person takes it off the list: moved aside, not wiped");
  const z = await y.ask([g]); y.book.add({ ...c[0], folder: "c9" }); y.book.unopened("c9", "list"); ok(z.ok && (await y.asks.approveClose(z.id, z.r.sha, all(z.r), word(P, z.r), from(P))).no === "old", "found while a question was open: the yes isn't taken"); y.book.mended("c9"); ok(y.book.troubles() === 0, "a browser proves that it opens it: no trouble any more");
}
{ // ---- what a folder is for
  const S = standIn(), x = asksOf(S), f = folder(), g = folder(), day = 86_400_000, at = (d) => new Date(Date.now() + d * day).toISOString();
  ok(x.asks.keep(A, { folder: f, for: "worktree of\nhost 0.1.41" }).ok && x.asks.keep(B, { folder: g, for: "the run", until: at(2) }).ok, "said");
  for (const bad of [{ folder: f }, { folder: f, for: "" }, { folder: f, for: "x".repeat(201) }, { folder: "rel", for: "x" }, { folder: f, for: "x", until: at(8) }, { folder: f, for: "x", until: at(-1) }, { folder: f, for: "x", until: "soon" }]) ok(!x.asks.keep(A, bad).ok, `not ${JSON.stringify(bad).slice(0, 60)}`);
  const a = await x.ask([f, g]); ok(a.r.put.facts.length === 1 && a.r.put.facts[0].kept[0].note === "worktree of host 0.1.41" && a.r.put.facts[0].kept[0].until === undefined && /"Other" keeps it until .*UTC: "the run"/.test(a.r.not[0].why), "a note is shown and holds nothing; a time keeps it open", [a.r.put.facts, a.r.not]); x.asks.decline(a.id);
  ok(!x.asks.keep(A, { folder: g, release: true }).ok && x.book.kept(g).length === 1 && x.book.kept(work).length === 1 && x.book.kept(folder(`${g.split("/").pop()}/in`)).length === 1, "nobody takes back another's word; it holds for the folder around it, and those in it");
  delete x.people[B]; ok(x.book.kept(g).length === 0 && x.book.notes(g)[0].until === undefined && x.book.notes(g).length === 1, "its agent is archived: it doesn't hold any more, and the note stays"); x.people[B] = { title: "Other", handle: null, within: null, open: false };
  x.t.add = 3 * day; ok(x.book.kept(g).length === 0, "its time is over"); x.t.add = 0; ok(x.asks.keep(B, { folder: g, release: true }).ok && x.book.notes(g).length === 0, "taken back");
}
{ // ---- the person's own, pressed again while it's on its way
  const S = standIn(), x = asksOf(S), f = folder(), own = async (p = f) => { const r = x.asks.askOwn(p, from(P)); await x.asks.settled(); return r.id ?? r; }, a = await own(), r = x.asks.get(a); await x.asks.approveClose(a, r.sha, all(r), word(P, r), from(P));
  const ids = [await own()]; for (const c of [{ state: "waits", waits: "browser" }, { state: "saved", at: 5 }]) { S.end("r1", c); ids.push(await own()); } ok(ids.every((i) => i === a) && x.asks.get(a).parts[0].run === "r1" && S.put.length === 1, "under way, waiting for a browser, or saved and still here: the same one, with its run", ids);
  x.book.add({ folder: "c9", path: join(work, "z"), run: "r", at: 1, by: { conversation: A, name: "@a" }, why: "x", files: 1, bytes: 1, cleaned: [], trouble: { since: 1, last: 1, why: "gone" } }); const held = await own(), fresh = await own(folder()); x.asks.forgetClosed("c9"); ok(held === a && fresh.ok === false && /could open/.test(fresh.why), "also while nothing new may be closed here", [held, fresh]);
  const g = folder(), agent = await x.ask([g]), mine = await own(g); ok(agent.ok && mine !== agent.id && x.asks.get(mine).by.conversation === "" && await own() === a, "an agent's question for a folder isn't the person's own", [agent, mine]); x.asks.decline(mine);
  renameSync(f, `${f}-was`); mkdirSync(f); const other = await own(); ok(other !== a && x.asks.get(other).put.facts[0].disk !== r.put.facts[0].disk, "another folder there by now: a question of its own", other); x.asks.decline(other); renameSync(f, `${f}-other`); renameSync(`${f}-was`, f);
  const y = asksOf(S, x.dir), press = async () => { const r = y.asks.askOwn(f, from(P)); await y.asks.settled(); return r.id ?? r; }; ok(await press() === a, "…and after a restart");
  S.end("r1", { state: "stays", why: "changed" }); const next = await press(); ok(next !== a && y.asks.get(next).state === "waiting", "once it's over: a new question", [a, next]);
}
{ // ---- what couldn't begin within a day of the yes, or be through within ten, isn't in the question
  const H5 = 5e9 / 3600, at = (hours, k = "put") => ({ [k]: { at: 1, bytes: 1e9, ms: 1e3, usual: H5 / hours, limit: "line" } });
  const ask = async (speeds, n = 1, links) => { const S = standIn(), x = asksOf(S, undefined, { speeds }), l = Array.from({ length: n }, () => folder()); links?.(S, l); const a = await x.ask(l); return { S, x, l, r: a.r, in: (a.r.put.facts ?? []).map((y) => l.indexOf(y.folder)).join(), why: (p) => a.r.not?.find((y) => y.folder === l[p])?.why }; };
  { const a = await ask(at(30)); ok(a.r.state === "waiting" && a.in === "0" && !("time" in a.r.put), "30 hours, alone: asked for", a.r); }
  { const a = await ask(at(30), 2); ok(a.in === "0" && /the others before it take about 30 hours.*ask for it afterwards/.test(a.why(1)), "30 hours each: the first, and the second couldn't begin within the day", a.r.not); }
  { const a = await ask(at(20), 3); ok(a.in === "0,1" && /ask for it afterwards/.test(a.why(2)), "20 hours each: the second begins within the day, the third doesn't", a.r.not); }
  { const a = await ask(at(11 * 24)); ok(a.r.state === "failed" && !a.r.put.facts && /about 11 days, longer than the 10 days there are for saving; a part of it that stands alone can be closed by itself/.test(a.why(0)) && !/afterwards/.test(a.why(0)), "11 days: not asked for, and what can be done instead", a.r); }
  { const a = await ask(at(9 * 24)); ok(a.in === "0", "9 days: asked for", a.r.not); }
  { const S = standIn(), x = asksOf(S, undefined, { speeds: at(1) }), [f, g] = [folder(), folder()]; S.facts[f] = { bytes: 5e9 * 20 }; S.facts[g] = { bytes: 5e9 * 24 * 9.5 }; const r = (await x.ask([f, g])).r; ok(r.put.facts.map((y) => y.folder).join() === f && /ask for it afterwards/.test(r.not[0]?.why), "20 hours and then nine and a half days: together over ten, so the second is for afterwards", r.not); }
  { const a = await ask(at(30), 3, (S, [, g, h]) => { S.around[h] = { into: [g] }; }); ok(a.in === "0" || a.in === "2", "one with links into another that's left out…", [a.in, a.r.not]); ok(a.r.not.length === 2 && a.r.not.some((y) => /it can go only after ".*", which isn't asked for now/.test(y.why)), "…what goes only after it isn't asked for either, and that's the reason", a.r.not); }
  { const a = await ask({}, 2); ok(a.in === "0,1" && a.r.put.time === UNTIMED && /Saving has to be done within 14 days of your yes\. A folder that isn't saved by then stays as it is\.$/.test(UNTIMED) && a.r.sha === sha256(askText(JSON.parse(JSON.stringify(a.r)))) && a.r.sha !== sha256(askText(JSON.parse(JSON.stringify({ ...a.r, put: { ...a.r.put, time: undefined } })))), "never measured: asked for, it says so, and that's in what is signed", a.r); }
  { const a = await ask(at(30, "up")); ok(a.in === "0" && !("time" in a.r.put), "only ordinary saving was measured: reckoned by that", a.r); }
}
{ // ---- every reason to refuse a yes; and none of them starts anything or ends the question
  const S = standIn(), x = asksOf(S), f = folder(), g = folder(), l = folder("linker"), Q = browser();
  S.facts[f] = { asks: [{ why: "hard", n: 1, paths: ["a"] }], again: [{ path: "target", files: 1, bytes: 1 }] }; S.around[g] = { into: [join(l, "sub")] };
  const r = (await x.ask([g, f, l])).r, [first, second, third] = r.put.facts.map((y) => y.folder);
  ok([first, second, third].join() === [f, l, g].join() && r.put.facts[2].before.join() === l && r.put.facts[2].into === 1, "one that another folder of the question links into goes after it, and says so", r.put.facts.map((y) => [y.folder, y.before]));
  const Y = (folder, c = {}) => ({ folder, leave: [], agreed: folder === f ? ["hard"] : [], ...c }), good = [Y(f), Y(l), Y(g)], no = [];
  const send = async (why, yes, o = {}) => { const r2 = await x.asks.approveClose(o.id ?? r.id, o.sha ?? r.sha, yes, { ...word(o.signs ?? P, r, o.signed ?? yes, o.v), ...o.sent }, o.from ?? from(P)); no.push([why, r2.no ?? "taken", r2]); return r2; };
  await send("old", good, { id: "w00000000" }); await send("changed", good, { sha: "0".repeat(64) });
  await send("changed", []); await send("changed", [Y(f), Y(f)]); await send("changed", [Y(l), Y(f)]); await send("changed", [Y(join(work, "x"))]); await send("changed", [Y(f, { agreed: [] })]); await send("changed", [Y(f, { agreed: ["hard", "group"] })]); await send("changed", [Y(f, { leave: ["src"] })]); await send("changed", [Y(f, { leave: ["target", "target"] })]); await send("changed", [Y(f), Y(g)]);
  await send("signature", [Y(f)], { signed: good }); await send("signature", good, { signs: Q, v: { by: P.id } }); await send("signature", good, { v: { host: "i".repeat(26) } }); await send("signature", good, { v: { hostKey: b64u(randomBytes(32)) } }); await send("signature", good, { v: { id: "w00000000" } }); await send("signature", good, { v: { sha: "1".repeat(64) } }); await send("signature", good, { v: { of: { ...OF, account: "another" } } }); await send("signature", good, { v: { of: { ...OF, generation: "two" } } }); await send("signature", good, { sent: { at: Date.now() - 1 } }); await send("signature", good, { sent: { sig: "x" } }); await send("signature", good, { sent: { days: 61 } }); await send("signature", good, { sent: { id: "0".repeat(32) } });
  await send("browser", good, { from: "browser" }); await send("browser", good, { from: from(Q) }); await send("browser", good, { from: from(P, { may: () => false }) });
  await send("account", good, { from: "account" }); await send("account", good, { from: from(P, { has: async () => false }) }); await send("account", good, { from: from(P, { has: async () => { throw new Error("offline"); } }) });
  let n = 0; await send("browser", good, { from: from(P, { may: () => ++n < 2 }) });
  for (const by of [-1, 1]) await send("clock", good, { v: { at: Date.now() + by * (CLOSE_LIMITS.clockMs + 9000) } });
  ok(no.every(([want, got]) => want === got), `${no.length} words that aren't the person's yes to this: each refused, with its reason`, no.filter(([want, got]) => want !== got));
  ok(no.at(-1)[2].yours - no.at(-1)[2].here > CLOSE_LIMITS.clockMs, "a clock that differs: both times are said", no.at(-1)[2]);
  ok(S.put.length === 0 && x.asks.get(r.id).state === "waiting" && x.told.length === 0, "nothing began, and the question stands");
  const w = word(P, r, good), both = await Promise.all([x.asks.approveClose(r.id, r.sha, good, w, from(P)), x.asks.approveClose(r.id, r.sha, good, w, from(P))]);
  ok(both.filter((y) => y.ok).length === 1 && both.some((y) => y.no === "answered") && S.put.map((p) => p.path).join() === [f, l, g].join(), "the same yes twice at once: taken once, and in the order that was shown", both);
  const y = asksOf(S, x.dir); ok((await y.asks.approveClose(r.id, r.sha, good, w, from(P))).no === "answered" && S.put.length === 3, "the same yes after a restart: it's answered already");
  for (const run of ["r1", "r2", "r3"]) S.end(run, { state: "trashed" });
  const next = (await y.ask([f])).r; ok(next && (await y.asks.approveClose(next.id, next.sha, [Y(f)], w, from(P))).no === "signature", "…and it's none to another question", next);
  ok(/They lie in the Trash, so the room comes free only when the person empties it/.test(y.told[0]?.line), "in the Trash: said that it frees nothing yet", y.told);
  const S2 = standIn(), z = asksOf(S2, undefined, { host: { ...HOST, id: "j".repeat(26) } }), o = (await z.ask([g])).r; ok((await z.asks.approveClose(o.id, o.sha, [Y(g)], word(P, o, [Y(g)]), from(P))).no === "signature" && S2.put.length === 0, "a word for one computer isn't one for another");
}
{ // ---- one that a folder lies at again, and what a program makes again
  const S = standIn(), x = asksOf(S), V = "ab".repeat(32), close = async (f, id) => { const a = await x.ask([f]); await x.asks.approveClose(a.id, a.r.sha, all(a.r), word(P, a.r), from(P)); S.end(x.asks.get(a.id).parts[0].run, { state: "trashed", id32: id, at: Date.now() - 5000 }); }, lies = (id, at) => S.calls.awayLies(id, at);
  const f = folder(), g = folder(); S.lies = { [f]: "closed", [g]: "nothing" }; await close(f, "c1"); await close(g, "c2");
  ok(Date.now() - x.book.list()[0].at >= 5000 && x.book.gone(lies).length === 2 && x.book.gone(lies, (c) => c.path === g).length === 1, "two closed, since each left its place: neither lies there", x.book.list());
  S.runs.set("b9", { run: "b9", kind: "back", folder: "c1", by: null, state: "running", at: 1 }); S.lies[f] = "folder"; S.end("b9", { state: "back", where: f }); const at1 = x.book.list()[0].open; S.lies[f] = "nothing";
  ok(at1 > 0 && x.book.list().length === 2 && x.book.gone(lies).map((c) => c.path).join() === g, "the person brings it back by their own press, and it's deleted later: that isn't one that was closed; its copy stays on the list", x.book.list());
  { S.lies[g] = "other"; ok(x.book.gone(lies).length === 0 && x.book.gone(lies, () => true, true).map((c) => c.path).join() === g, "somebody wrote in the text at its place: for a save of the folder around it nothing lies there, and the list of files shows what does"); S.lies[g] = "nothing";
    const logs = [], at = join(home, x.dir), y = openClosed({ dir: at, log: (l) => logs.push(l) }), was = JSON.stringify(y.list()); S.lies[g] = "folder"; chmodSync(at, 0o500); let r, e; try { r = y.gone(lies, () => true, true); } catch (z) { e = z; } chmodSync(at, 0o700); S.lies[g] = "nothing";
    if (process.getuid?.() !== 0) ok(!e && r.length === 0 && JSON.stringify(y.list()) === was && logs.some((l) => /couldn't be noted/.test(l)), "that it lies there again can't be written down (a full disk): said in the log, and the others are told all the same", [e, r, logs]); }
  S.lies[g] = "folder"; const now1 = x.book.gone(lies).length; S.lies[g] = "nothing"; ok(now1 === 0 && x.book.gone(lies).length === 0 && x.book.list().length === 2, "…nor one taken out of the Trash by hand, once it was seen there", x.book.list());
  { const { heard } = S, y = asksOf(S, x.dir); ok(y.book.gone(lies).length === 0 && y.book.list().length === 2, "…also after a restart"); S.heard = heard; y.asks.stop(); }
  const h = folder(), k = folder(), again = [{ path: "node_modules", files: 9, bytes: 1e9 }, { path: "x/.cache", files: 1, bytes: 5 }]; S.facts[h] = S.facts[k] = { again }; S.made = (d) => d.endsWith("node_modules");
  const a = await x.ask([h, k]), cut = a.r.put.facts.map((q) => q.cleaned.map((c) => c.path).join()), yes = all(a.r); ok(cut.join("|") === "node_modules|node_modules", "only what is all as its program made it may be left out; the rest is stored", cut);
  ok(a.r.put.facts.every((q) => q.again.length && q.again.every((g) => q.cleaned.some((c) => c.path === g.path))), "every path that the question offers to leave out is one that a yes may leave out", a.r.put.facts.map((q) => q.again));
  for (const q of yes) q.leave = ["node_modules"]; S.made = (d) => d === join(h, "node_modules"); const n = S.put.length; await x.asks.approveClose(a.id, a.r.sha, yes, word(P, a.r, yes), from(P)); const [one, two] = x.asks.get(a.id).parts;
  ok(S.put.length === n + 1 && S.put.at(-1).path === h && one.run && two.state === "stays" && /"node_modules" isn't as its program made it/.test(two.why), "…and it's looked at once more before each begins: something laid into it meanwhile, and the folder stays", [one, two]); S.end(one.run, { state: "stays", why: "changed" });
}
{ // ---- what isn't asked for
  const S = standIn(), x = asksOf(S), f = folder(), g = folder(), h = folder();
  const forms = [undefined, [], "x", [{ path: f }], [{ path: f, why: "" }], [{ path: f, why: "\u200b" }], [{ path: f, why: "x".repeat(201) }], [{ path: "work", why: "x" }], Array(21).fill({ path: f, why: "x" }), [{ path: f, why: "x" }, { path: f, why: "y" }], [{ path: join(work, "none"), why: "x" }]].map((folders) => x.asks.askClose(A, { folders }));
  ok(forms.every((r) => !r.ok) && S.looks.length === 0, "a list of 1 to 20 real folders, each once and with a reason", forms.map((r) => r.why ?? r));
  x.people[B] = { ...x.people[B], open: true }; ok(!(await x.ask([f], B)).ok, "an open model may not");
  { const g = folder(); S.unseen = { unread: 2, other: 1, skipped: 0, some: ["/home/x/a\u202eb\nhunter2hunter2"] }; const y = await x.ask([g]), u = y.r.put.unseen, { unseen: _, ...less } = y.r.put; S.unseen = undefined;
    ok(u.unread === 2 && u.other === 1 && u.some.join() === "/home/x/ab [key]" && y.r.sha !== shaOfAsk({ ...y.r, put: less }), "what the look couldn't see into is in the question and in its sum: its names on one line, without this host's secrets", u); x.asks.decline(y.r.id); x.t.add += 7 * 3600_000; x.told.length = 0; }
  { // (held to one folder: it hears no other's name)
    const at = folder("mine"), own = [1, 2, 3, 4].map((i) => { const d = join(at, `d${i}`); mkdirSync(d); return d; }), was = x.people[A]; x.people[A] = { ...was, within: at };
    S.around[own[0]] = { into: ["/home/x/secret plan/a"] }; S.stays = { [own[1]]: "\"Hidden title\" works there, or did within a day", [own[3]]: YOURS }; x.people[B] = { ...x.people[B], open: false }; x.asks.keep(B, { folder: own[2], for: "hidden note", until: new Date(Date.now() + x.t.add + HOUR).toISOString() });
    const n = x.told.length, y = await x.ask(own), said = x.last(), hid = "it's in use, or something elsewhere needs it"; ok(x.told.length === n + 1 && !/secret plan|Hidden|@other|x\/a/.test(said) && said.split(hid).length === 3 && /you work in it/.test(said), "one that's held to a folder isn't told the name of another folder, agent or chat", said);
    { const c = folder("mine/shared"), d = folder("mine/noted"); x.people[B] = { ...x.people[B], title: "Neighbour", within: null }; S.stays[c] = { why: "\"Neighbour\" works there", told: "an agent works there", at: join(c, "in") }; x.asks.keep(B, { folder: d, for: "its data", until: new Date(Date.now() + x.t.add + HOUR).toISOString() }); const z = await x.ask([c, d]);
      ok(!z.r && /"an agent works there|: an agent works there/.test(z.why) && /an agent keeps it until/.test(z.why) && !/its data|Neighbour/i.test(z.why) && !z.why.includes(hid), "…but that an agent works in that folder, or keeps a note in it, is no secret to it; its title is, and what the note says", z.why);
      x.people[B] = { ...x.people[B], handle: "neighbour" }; const y = await x.ask([c, d]); x.people[B] = { ...x.people[B], handle: "nora", named: (to) => to === A }; const n = await x.ask([c, d]); ok(!/neighbour/i.test(y.why) && /@nora keeps it until/.test(n.why) && !/its data|Neighbour/i.test(n.why), "…nor is a name that it may not read told; one that it may is", [y.why, n.why]);
      x.asks.keep(B, { folder: work, for: "outer note", until: new Date(Date.now() + x.t.add + HOUR).toISOString() }); const e = folder("mine/free"), q = await x.ask([e]); ok(!q.r && !/outer note|Neighbour/.test(q.why) && q.why.includes(hid), "…a note on a folder around it is", q.why); x.asks.keep(B, { folder: work, release: true }); }
    ok(/secret plan/.test(y.r.not[0].why) && /Hidden title/.test(y.r.not[1].why) && /hidden note/.test(y.r.not[2].why) && y.r.not.every((x) => Object.keys(x).sort().join() === "folder,why"), "…and the person's question says all of it, and nothing that the page doesn't know", y.r.not);
    { const o = folder("mine/go"), l = folder("mine/later"), y = await x.ask([o, l]); S.stays = { [l]: "\"Hidden title\" works there" }; await x.asks.approveClose(y.id, y.r.sha, all(y.r), word(P, y.r, all(y.r), { at: Date.now() + x.t.add }), from(P)); const p = x.asks.get(y.id).parts[1]; S.end(x.asks.get(y.id).parts[0].run, { state: "stays", why: "changed" });
      ok(p.state === "stays" && /Hidden title/.test(p.why) && !/Hidden/.test(x.last()) && x.last().includes(hid), "…nor of what stayed after the yes", [p, x.last()]);
      const b = folder("mine/busy"), z = await x.ask([b]); await x.asks.approveClose(z.id, z.r.sha, all(z.r), word(P, z.r, all(z.r), { at: Date.now() + x.t.add }), from(P)); S.end(x.asks.get(z.id).parts[0].run, { state: "stays", why: "busy", who: ["Hidden title"] });
      ok(/Hidden title/.test(x.asks.get(z.id).parts[0].why) && !/Hidden/.test(x.last()) && x.last().includes(hid), "…nor who came to work in it", [x.asks.get(z.id).parts, x.last()]); S.stays = { [own[1]]: "\"Hidden title\" works there, or did within a day", [own[3]]: YOURS }; }
    x.people[A] = was; const z = await x.ask(own.slice(0, 3)); ok(/secret plan/.test(x.last()) && /Hidden title/.test(x.last()) && /hidden note/.test(x.last()), "…one that isn't hears them", [x.last(), z.r?.state]); S.stays = undefined; for (const d of own) delete S.around[d]; x.told.length = 0;
    x.people[B] = { ...x.people[B], open: true };
  }
  S.blind = true; const a = await x.ask([f]); ok(a.r.state === "failed" && /none of these can be closed.*whether something elsewhere needs it can't be told: the look broke off/.test(x.last()) && x.told.length === 1, "nobody knows what links into it: it stays, and the person isn't asked", x.last()); S.blind = false;
  S.around[f] = { into: [join(work, "elsewhere")] }; S.around[g] = { into: [f] }; S.around[h] = { trees: 2 };
  const b = await x.ask([f, g, h]); ok(b.r.state === "failed" && /there are links into it, which would lead nowhere: from "[^"]*elsewhere"/.test(x.last()) && x.last().includes(`from "${f}"`) && /2 places elsewhere need a git repository in it/.test(x.last()), "links from outside, and what depends on that one; worktrees", x.last());
  S.around = { [f]: { into: [g] }, [g]: { into: [f] } }; const c = await x.ask([f, g]); ok(c.r.state === "failed", "two that link into each other: neither", x.last());
  S.around = { [g]: { into: [f] } }; S.stops[f] = [{ why: "special", n: 1, paths: ["s"] }]; const d = await x.ask([f, g]); ok(d.r.state === "failed" && x.last().includes(`from "${f}"`), "one stays by what's in it: so does the one it links into", x.last()); S.around = {}; S.stops = {};
  S.facts[f] = { needs: 60e9 }; S.facts[g] = { needs: 60e9 }; const e = await x.ask([f, g]); ok(e.r.state === "failed" && /they need 120 GB in the person's storage at Sagebrush, and 90 GB are free there\. Ask for fewer/.test(x.last()), "each has room, all together don't: not asked", x.last());
}
{ // ---- a No, and time
  const S = standIn(), x = asksOf(S), f = folder(), a = await x.ask([f]);
  ok(x.asks.decline(a.id) && x.told.length === 1 && /The person said no: no folder was closed\. The folders stay as they are: don't delete, move or empty them another way\. Nobody asks again before \d{4}-\d\d-\d\d \d\d:\d\d UTC\./.test(x.last()), "no", x.last());
  ok((await x.asks.approveClose(a.id, a.r.sha, all(a.r), word(P, a.r), from(P))).no === "answered", "a yes after the no: answered already");
  for (const c of [A, B]) { const r = await x.ask([f], c); ok(!r.ok && /said no.*Nobody asks again before \d{4}-\d\d-\d\d \d\d:\d\d UTC/.test(r.why), "nobody asks again for six hours", r); }
  x.t.add = 6 * HOUR + 60_000; const b = await x.ask([f]); ok(b.ok, "…then one may");
  x.t.add += 24 * HOUR + 60_000; ok(x.asks.get(b.id).state === "void" && /within a day: no folder was closed/.test(x.last()) && (await x.asks.approveClose(b.id, b.r.sha, all(b.r), word(P, b.r), from(P))).no === "old", "a day without an answer: it's over, and said", x.last());
  ok((await x.ask([f], B)).ok, "…which isn't a no: the next may ask");
}
{ // ---- the host stops in between
  const S = standIn(), x = asksOf(S), f = folder(), g = folder(), a = await x.ask([f, g]);
  S.onPut = () => new Promise(() => {}); void x.asks.approveClose(a.id, a.r.sha, all(a.r), word(P, a.r), from(P)); await until(() => S.put.length === 1, 1000); x.asks.stop(); S.onPut = undefined;
  let y = asksOf(S, x.dir); await until(() => y.asks.get(a.id).state === "approved", 1000);
  ok(S.put.length === 2 && S.asked.length === 3 && S.asked[0] === S.asked[1] && y.told.length === 0, "between two folders: the first by its same key, so not twice, and then the second", S.asked);
  S.end("r1", { state: "removed" }); y.asks.stop(); y = asksOf(S, x.dir); S.end("r2", { state: "removed" }); ok(y.told.length === 1 && /Closed 2 folders/.test(y.last()), "one ended before a restart, one after: still one message, of both", y.told);
  y.asks.stop(); y = asksOf(S, x.dir); ok(y.told.length === 0, "nothing is told again");
  for (const what of ["another in its place", "somebody works there"]) { // (the first has begun, and is gone from its place already; the second hasn't)
    const S = standIn(), x = asksOf(S), f = folder(), g = folder(), a = await x.ask([f, g]), t0 = Date.now();
    S.onPut = () => new Promise(() => {}); void x.asks.approveClose(a.id, a.r.sha, all(a.r), word(P, a.r), from(P)); await until(() => S.put.length === 1, 1000); x.asks.stop(); S.onPut = undefined;
    renameSync(f, `${f}-gone`); if (what[0] === "a") { renameSync(g, `${g}-was`); mkdirSync(g); } else S.stays = { [g]: "\"Late\" works there" };
    const y = asksOf(S, x.dir); await until(() => y.asks.get(a.id).state === "approved", 1000); const [one, two] = y.asks.get(a.id).parts;
    ok(S.put.length === 1 && one.run === "r1" && one.state === "running" && !two.run && two.state === "stays" && /in its place now|"Late" works there/.test(two.why), `after a restart, one that hadn't begun is looked at again (${what}); one that had goes on`, y.asks.get(a.id).parts); y.asks.stop();
    ok(Math.abs(S.yes[0] - t0) < 5000 && S.yes.length === 2 && S.yes[0] === S.yes[1], "…and its day counts from the yes", S.yes);
  }
  { // (the yes written down, and nothing begun)
    const S = standIn(), x = asksOf(S), a = await x.ask([folder(), folder()]), real = S.calls.awayPut; let hit = 0; S.calls.awayPut = () => { hit++; return new Promise(() => {}); };
    void x.asks.approveClose(a.id, a.r.sha, all(a.r), word(P, a.r), from(P)); await until(() => hit === 1, 1000); x.asks.stop(); S.calls.awayPut = real;
    const late = asksOf(S, x.dir, { add: 25 * HOUR }); await until(() => late.asks.get(a.id).state === "approved", 1000);
    ok(S.put.length === 0 && /No folder was closed.*what became of it isn't known/.test(late.last()), "off for over a day after the yes: nothing begins", late.told); late.asks.stop();
  }
  { const S = standIn(), x = asksOf(S), f = folder(), g = folder(), a = await x.ask([f, g]); renameSync(f, `${f}-was`); mkdirSync(f); S.stays = { [g]: "\"Late\" works there" };
    const y = await x.asks.approveClose(a.id, a.r.sha, all(a.r), word(P, a.r), from(P)); ok(y.ok && S.put.length === 0 && x.told.length === 1 && /\(nothing was taken from it\): another folder is in its place now/.test(x.last()) && !/all of it/.test(x.last()) && /"Late" works there/.test(x.last()), "another folder in its place since, or somebody works there since: those stay", x.last()); }
  { const S = standIn(), x = asksOf(S), a = await x.ask([folder(), folder()]), only = [all(a.r)[1]]; await x.asks.approveClose(a.id, a.r.sha, only, word(P, a.r, only), from(P)); S.end("r1", { state: "saved" });
    ok(x.told.length === 1 && /Stored whole, as it was when it was compared, and not taken from this disk: .*Only the person moves it to the Trash/.test(x.last()) && !/still here/.test(x.last()) && /the person left it open/.test(x.last()), "one of two ticked, and it's stored but still here: both said", x.last()); }
}
ok(visible("a\u202eb\u2028c\u200bd\u3164e") === "a b c d e", "signs that nobody sees are blanks");
{ // ---- the tool
  const tools = {}, S = standIn(), x = asksOf(S), f = folder(); registerCloseTools({ register: (t) => { tools[t.name] = t; } }, x.asks);
  ok(Object.keys(tools).sort().join() === "closed_file,closed_folders,folder_close,folder_keep,folder_open" && Object.values(tools).every((t) => !t.uses), "five tools, none for open models", Object.keys(tools)); ok((await tools.closed_folders.handler(A, {})) === "No folder is closed on this computer.", "none is closed");
  x.book.add({ folder: "c1", path: f, run: "r", at: 1, by: { conversation: A, name: "@a\nb" }, why: "x", files: 1, bytes: 5e6, cleaned: [], trouble: { since: 1, last: 1, why: "gone" } }); const line = await tools.closed_folders.handler(A, {}); ok(line.split("\n").length === 1 && /closed 1970-01-01 00:00 UTC by "@a b", 5\.0 MB, 1 files; said: "x"; NO BROWSER/.test(line), "one line for each", line); x.asks.forgetClosed("c1");
  const t = tools.folder_close, r = await t.handler(A, { folders: [{ path: f, why: "done" }] }), no = await t.handler(B, { folders: [{ path: f, why: "done" }] }); await x.asks.settled();
  ok(/^Begun \(w[0-9a-f]{8}\)/.test(r) && no.isError && /^Not begun: /.test(no.text) && !t.uses, "folder_close asks, or says why not; it isn't offered to open models", [r, no]);
}
{ // ---- through a real host's channel, with the account's own list
  const port = await freePort(), origin = `ws://127.0.0.1:${port}`, relay = startRelay({ origin, port, admit: openAdmission }), X = await account(), one = await X.dev("Laptop"), two = await X.dev("Phone"); await X.start(one); await X.add(one, two);
  let mute = false; const table = new VerbTable(), S = standIn(), T = startTransport({ stateDir: join(home, "host"), verbs: table, host: { name: "h" }, loopback: { port: 0, origins: [] }, log: () => {},
    relay: { url: origin, chain: { token: "one", waitMs: 400, ask: async (head) => (mute ? { silent: "no" } : head === X.state.head ? { same: true } : { list: { site: X.of.site, account: X.of.account, entries: [...X.chain] } }) } } });
  const me = { id: T.keys.id, key: b64u(T.keys.noise.raw) }, x = asksOf(S, undefined, { host: me }); registerAwayVerbs(table, { calls: S.calls, asks: x.asks, halted: () => null, wordOf: T.wordOf }, "");
  const come = async (b) => { const device = newDevice(); return (await pairedClient({ url: `ws://127.0.0.1:${T.loopbackPort}/sagebrush`, yes: T, hostId: me.id, hostKey: T.keys.noise.raw, device }, { code: T.pairing().code, ...(b ? { identity: { of: X.of, key: b.id, sig: b.sign(channelText(X.of, me, keyOf(device), b.id, "browser")) } } : {}) })).client; };
  await until(() => T.link.up, 5000); const a = await come(one), b = await come(two), plain = await come(null); await until(() => T.chain.state().state === "ok", 3000);
  const say = async (c, r, who, o) => { const yes = all(r), v = await c.call("away.approve", { id: r.id, sha: r.sha, yes, ...wire(word(who, r, yes, { of: X.of, host: me.id, hostKey: me.key, ...o })) }); return v.error ? v.error.data?.no ?? v.error.message : v.result.parts.length; };
  await x.ask([folder()]); const r = (await a.call("away.requests", {})).result.requests[0], q = (await a.call("away.request", { id: r.id })).result.request;
  ok(await say(plain, q, P) === "browser" && await say(b, q, one) === "browser", "a browser that's nobody in the account, and one that sends another's word: refused", await say(plain, q, P));
  const forms = []; for (const o of [{ days: 0 }, { days: 1.5 }, { days: "60" }, { days: undefined }, { days: 36_501 }, { yesId: "x" }, { yesId: undefined }, { yesId: "A".repeat(32) }]) { const yes = all(q), v = await a.call("away.approve", { id: q.id, sha: q.sha, yes, ...wire(word(one, q, yes, { of: X.of, host: me.id, hostKey: me.key })), ...o }); forms.push(!!v.error && !v.error.data?.no); }
  ok(forms.every(Boolean), "a yes without its press or its days, or with others than whole days: refused by its form", forms);
  const bad = await a.call("away.approve", { id: q.id, sha: q.sha, yes: all(q), by: one.id, at: 1, sig: "x", folders: [] }), clock = await a.call("away.approve", { id: q.id, sha: q.sha, yes: all(q), ...wire(word(one, q, all(q), { of: X.of, host: me.id, hostKey: me.key, at: 5 })) });
  ok(bad.error && clock.error?.data?.no === "clock" && clock.error.data.yours === 5 && S.put.length === 0, "a field too many; and the clock, with both times", [bad.error, clock.error]);
  ok(await T.chain.has(X.of, one.id) && !(await T.chain.has(X.of, P.id)) && !(await T.chain.has({ ...X.of, generation: "older" }, one.id)), "the account's own list, asked: it has this browser, and not another, nor for keys that were begun anew since");
  const OF1 = accountOf(X.of); ok(await T.stands(one.id, OF1) === true && await T.stands(P.id, OF1) === false && await T.stands(one.id, accountOf({ ...X.of, generation: "older" })) === false, "asked about again later: it may still have things run here");
  mute = true; ok(await T.stands(one.id, OF1) === null, "…no answer: it can't be told"); ok(await say(a, q, one) === "account" && S.put.length === 0, "the account's list gives no answer: nothing is closed"); mute = false;
  await X.remove(one, two); const gone = await say(b, q, two).catch(() => "closed"); ok(["account", "browser", "closed"].includes(gone) || /isn't|removed|closed/.test(String(gone)), "one that was removed from the account a moment ago: refused, though it's still connected", gone);
  ok(S.put.length === 0 && await say(a, q, one) === 1 && S.put.length === 1 && S.put[0].signed.by === one.id && S.put[0].signed.of === OF1, "the person's own browser: taken, and who signed goes with it", S.put);
  { const f = folder(), u = await a.call("away.own", { path: f }), id = u.result?.id; await until(() => x.asks.get(id)?.state === "waiting", 3000); const r = (await a.call("away.request", { id })).result?.request, odd = await a.call("away.own", { path: f, why: "x" }), rel = await a.call("away.own", { path: "x" }); ok(r?.by.conversation === "" && r.put.facts[0].folder === f && odd.error && rel.error && (await say(a, r, one)) === 1, "away.own, from a browser of the account: the question, and the same signed yes", [u, r, odd, rel]); }
  { // (the person's own press, and a plain yes: each run is told which browser it was)
    const f = folder(), n = S.put.length; await a.call("away.put", { path: f, id: "0".repeat(16) }); const pl = await plain.call("away.put", { path: folder(), id: "0".repeat(16) });
    const u = x.asks.askPut(A, { path: folder(), why: "x" }); await until(() => x.asks.get(u.id)?.state === "waiting", 3000); const w = x.asks.get(u.id), y = await a.call("away.approve", { id: u.id, sha: w.sha });
    ok(S.put.length === n + 3 && [0, 2].every((i) => S.put[n + i].signed?.by === one.id && S.put[n + i].signed.of === OF1) && !S.put[n + 1].signed && !("where" in x.asks.get(u.id)), "a folder put away by a press, or by a plain yes to an agent: it's known which of the account's browsers it was; of another nothing is said", [pl, S.put.length - n, y]);
  }
  a.close(); ok(await T.stands(one.id, OF1) === true && await T.stands(two.id, OF1) === false, "its page closed: that stops nothing; the one that was removed doesn't count");
  await T.stopping.pause(); const held = await T.stands(one.id, OF1); await T.stopping.resume(50); const since = await T.stands(one.id, OF1); ok(held === null && since === false, "all is paused: whether the browser that said yes may still have things run can't be told; and once it goes on, one that hasn't signed in again since may not", [held, since]);
  T.stop(); relay.stop();
}
{ // ---- a whole host: its tools, and what they see of this disk
  const STUBS = new URL("./stubs/", import.meta.url).pathname; process.env.STUB_LOG = join(home, "stub.log"); process.env.STUB_REQUESTS = join(home, "requests.jsonl"); writeFileSync(process.env.STUB_REQUESTS, "");
  const house = join(home, "house"), old = join(house, "old"), at = join(house, "at"), S = standIn(); for (const d of [old, at, join(at, "in"), join(house, ".prog")]) mkdirSync(d, { recursive: true });
  for (const d of [old, join(at, "in"), join(house, ".prog")]) writeFileSync(join(d, "big"), Buffer.alloc(110e6, 7));
  const open = async (name, more) => {
    const H = startHost({ dir: join(home, name), name: "lite", work: house, home: house, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, ...more });
    const { client } = await pairedClient({ yes: H, url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
    return { H, call: async (m, p = {}) => { const r = await client.call(m, p); return r.error ? { error: r.error.message } : r.result; } };
  };
  for (const system of ["darwin", "win32"]) {
    const M = await open(`on-${system}`, { away: S.calls, closing: true, system }), c = (await M.call("chat.create", { agent: "claude", title: "Mac" })).conversation.id, names = M.H.tools.list().map((t) => t.name), no = await M.H.tools.call(c, "folder_close", { folders: [{ path: old, why: "done" }] });
    ok(!names.some((n) => /^(folder_(close|open)|closed_folders)$/.test(n)) && no.isError && !existsSync(join(home, `on-${system}`, "folder-requests", "closed.json")), `${system}: no agent is offered to close a folder, since nothing would be taken away there`, [names.filter((n) => /fold/.test(n)), no]); await M.H.stop();
    // (a day ago much less lay on this disk: it fills up, and its one agent is told as it starts again)
    const f = statfsSync(home), total = f.blocks * f.bsize, free = f.bavail * f.bsize, ago = (h) => ({ at: Date.now() - h * HOUR, total, free: free + (3 * free * h) / 25 }); mkdirSync(join(home, `on-${system}`, "drive"), { recursive: true }); writeFileSync(join(home, `on-${system}`, "drive", "disk-free.json"), JSON.stringify({ v: 1, samples: [25, 12, 4].map(ago) }));
    const told = []; const N = await open(`on-${system}`, { away: S.calls, closing: true, roomTells: true, system, log: (s) => told.push(s) }), base = join(home, `on-${system}`), heard = () => readdirSync(base, { recursive: true }).filter((n) => n.includes(c) || n.startsWith("watches")).map((n) => join(base, n)).filter((n) => statSync(n).isFile()).map((n) => readFileSync(n, "utf8")).join("\n");
    await until(() => /at this rate/.test(heard()), 4000); const t = heard(); ok(/at this rate/.test(t) && /tell the person its path and size/.test(t) && !/folder_close|folder_open/.test(t), `…${system}: and one that's told that the disk fills up hears of no such tool`, [t.slice(-1500), ["room-told.json", "disk-free.json"].map((n) => existsSync(join(home, `on-${system}`, "drive", n)) && readFileSync(join(home, `on-${system}`, "drive", n), "utf8")), told.filter((l) => /room/.test(l))]); await N.H.stop();
  }
  const { H, call } = await open("on", { away: S.calls, closing: true, system: "linux" });
  const a = (await call("chat.create", { agent: "claude", title: "Builder" })).conversation.id, b = (await call("chat.create", { agent: "claude", title: "Held" })).conversation.id;
  await call("chat.set", { conversation: a, folder: at }); await call("chat.set", { conversation: b, mode: "plan", folder: at });
  const tool = async (c, n, x = {}) => { const r = await H.tools.call(c, n, x); return typeof r === "string" ? r : r.text; };
  ok(/^Noted for/.test(await tool(a, "folder_keep", { folder: old, for: "last year's run" })), "a note");
  const room = await tool(a, "disk_room"); ok(/house\/old"/.test(room) && /last year's run/.test(room) && /at\/in"[^\n]*an agent works in it or around it/.test(room) && /it's in a hidden folder of the home folder/.test(room), "disk_room names the folders, the note, who works where, and what stays", room);
  ok(/house"[^\n]*a note by "@builder", on "[^"]*house\/old" in it/.test(await tool(a, "disk_room", { folder: house })), "…and which folder in it a note is on", await tool(a, "disk_room", { folder: house }));
  const held = await tool(b, "disk_room"), out = await tool(b, "disk_room", { folder: old }); ok(/at"[^\n]*agents: an agent/.test(held) && !/Builder|@held|"Held"/i.test(held) && !/house\/old|last year/.test(held) && /You may ask only for folders in/.test(out), "one that's held to its folder hears of that one only, and no conversation's title", [held, out]);
  { // (another agent's name for it, which may say what it's for; then the two share a project; then the person's own name for it)
    const M = H.messages, line = async () => /at"[^\n]*/.exec(await tool(b, "disk_room"))?.[0] ?? "", as = async (p) => { const r = M.setAgent(a, p); ok(r.ok, "(set)", r); return line(); };
    const g = await as({ handle: "secret-merger" }), s = await as({ tags: ["paper"] }); M.setAgent(b, { tags: ["paper"] }); const t = await line(); M.setAgent(b, { tags: [] }); M.setAgent(a, { tags: [] }); const e = await line();
    ok(!/merger/.test(g + s + e) && /agents: [^\n]*an agent/.test(g) && /"@secret-merger"/.test(t), "a name that another agent gave isn't told one that's held to its folder, but where they share a project or tag", [g, s, t, e]);
    ok(!M.directory().some((x) => "person" in x), "…and the page isn't told whose choice a name was"); }
  { await call("messages.set", { conversation: a, handle: "anna" }); const x = await tool(b, "disk_room"); ok(/at"[^\n]*agents: ("@anna" [^,]*, an agent|an agent [^,]*, "@anna")/.test(x), "…but a name that the person gave it", x); }
  { const n = await tool(b, "folder_close", { folders: [{ path: join(at, "in"), why: "x" }] }), m = /\((w[0-9a-f]{8})\)/.exec(n)?.[1], r = () => call("away.request", { id: m }).then((x) => JSON.stringify(x.request ?? x)); if (m) await until(async () => !/"state":"looking"/.test(await r()), 3000); const x = n + (m ? await r() : ""); ok(/@anna works there/.test(x) && !/Builder/.test(x), "…nor in the reason why a folder can't be closed", x); }
  ok(["disk.json", "disk-free.json"].every((n) => (statSync(join(home, "on", "drive", n)).mode & 0o777) === 0o600), "both files are this user's alone");
  const t = await tool(a, "folder_close", { folders: [{ path: old, why: "done" }, { path: at, why: "x" }] }), id = /\((w[0-9a-f]{8})\)/.exec(t)?.[1]; await until(async () => (await call("away.request", { id })).request.state === "waiting", 3000); const q = (await call("away.request", { id })).request;
  ok(q.computer === "lite" && q.put.facts.length === 1 && q.put.facts[0].kept[0].note === "last year's run" && /"Held" works there|works there/.test(q.not[0].why), "folder_close: one can go; one where agents work can't", q);
  { const u = await tool(a, "folder_close", { folders: [{ path: join(at, "in"), why: "x" }] }); ok(/another agent's question|your question/.test(u), "one question at a time", u); }
  { const u = await call("away.own", { path: join(at, "in") }); ok(/can't answer for the person/.test(u.error), "away.own from a browser that isn't one of the account's: no", u); }
  ok(/signs/.test((await call("away.approve", { id, sha: q.sha })).error) && (await call("away.approve", { id, sha: q.sha, yes: all(q), ...wire(word(P, q)) })).error && S.put.length === 0, "a browser that isn't one of the account's: no");
  ok(/only a browser|isn't one/.test((await call("away.leave", { folder: "x", closed: true })).error) && /true or false/.test((await call("away.leave", { folder: "x" })).error), "\"Leave it closed\" is the person's, for a folder that's closed here");
  { let n = 0; const H = stopHere({ chats: { halted: null, busy: () => 0, interruptAll() {} }, terms: () => null, kernels: () => null, jobs: () => null, sensors: () => null, watches: () => null, messages: () => null, drive: () => null, opening: () => ({ awayHalt() { n++; } }), spared: () => undefined, trusted: () => false, endsMs: 1, againMs: 1, root: 999_999_999 }); await H.freeze(); ok(n === 1, "\"Stop everything\" ends the openings"); H.go(); }
  ok((await call("away.folders")).folders.length === 0 && /isn't one|only a browser/.test((await call("away.forget", { folder: "x" })).error), "the list; nothing to take off it");
  { // (one that was closed, in the list of the files where it was)
    await call("away.decline", { id });
    // (two that were at work after it, and look free: the one is stopped by its provider's filter, the other has no credit)
    const more = []; for (const [title, text] of [["Stopped", "do:filter"], ["Used up", "do:credit"]]) { const c = (await call("chat.create", { agent: "claude", title })).conversation.id; more.push(c); await call("chat.set", { conversation: c, folder: at }); H.chats.send(c, { id: `m-${title.length}`, text }); await until(() => H.chats.stateOf(c)?.is === "ended", 8000); }
    const ends = more.map((c) => H.chats.stateOf(c)); ok(ends[0].kind === "filter" && H.chats.stopHeld(more[0]) && ends[1].kind === "credit", "(one that's held back, and one out of credit)", ends);
    const C = { folder: "v".repeat(24), run: "r1", at: 5, by: { conversation: a, name: "@builder" }, why: "done", files: 3, bytes: 9, cleaned: [] }; H.stop(); const f = join(home, "on", "folder-requests", "closed.json"), was = JSON.parse(readFileSync(f, "utf8")), key = Object.keys(was).find((k) => was[k]?.closed);
    const list = [{ ...C, path: join(house, "gone") }, { ...C, folder: "w".repeat(24), path: join(house, "back") }, { ...C, folder: "x".repeat(24), path: join(house, "at", "deep") }]; (key ? was[key] : was).closed = list; writeFileSync(f, JSON.stringify(was)); S.lies = { [join(house, "back")]: "folder" };
    const free = join(home, "on", "drive", "disk-free.json"), fj = JSON.parse(readFileSync(free, "utf8")), told = join(home, "on", "drive", "room-told.json"); ok(!existsSync(told), "a disk that doesn't fill up, as far as is known: nobody is told");
    // (as if there had been far more room a day ago)
    fj.samples = [{ at: Date.now() - 25 * 3600_000, free: 1e15, total: 0 }]; writeFileSync(free, JSON.stringify(fj)); H.stop();
    const again = await open("on", { away: S.calls, closing: true, roomTells: true }), l = await again.call("fs.list", { path: house }), p = await again.call("fs.list", { path: house, limit: 1 }), none = await again.call("fs.list", { path: old });
    ok(l.closed?.length === 1 && l.closed[0].name === "gone" && l.closed[0].by === "@builder" && l.closed[0].files === 3 && JSON.stringify(p.closed) === JSON.stringify(l.closed) && !("closed" in none), "the list of a folder's files says which ones in it were closed; not one that's there again, nor one deeper in", [l.closed, p, none.closed]);
    await until(() => existsSync(told), 3000); const t = JSON.parse(readFileSync(told, "utf8")), who = (t.told ?? t.data?.told ?? {}).chats; await until(async () => JSON.stringify(await again.call("chat.events", { conversation: a, after: 0 })).includes("Only you are told"), 5000);
    ok(who?.length === 1 && who[0] === a && !JSON.stringify(await again.call("chat.events", { conversation: b, after: 0 })).includes("Only you are told"), "the disk fills up: the one agent that may ask and can begin is told; not the held one, nor one that its provider stopped, nor one without credit, though they were at work later", [t, a, b, more]); again.H.stop();
  }
  { // (what's kept back for a full disk: in main.ts it's only joined. test-reserve.mjs has the rest)
    const kept = (n) => join(home, n, "drive", "reserve"), r = await open("kept", { away: S.calls, roomTells: true, reserve: true }), d = join(home, "kept", "drive");
    writeFileSync(kept("kept"), "x".repeat(1 << 20)); ok(statSync(kept("kept")).size === 1 << 20 && existsSync(d), "a reserve");
    // (a write of the host's own meets a person's limit)
    const { writeFileAtomic } = await import("../src/state-file.ts"), no = Object.assign(new Error("a limit"), { code: "EDQUOT" }); let said = null; try { writeFileAtomic(join(d, "x.json"), "{}", () => { throw no; }); } catch (e) { said = e; }
    await until(() => statSync(kept("kept")).size === 0, 5000); ok(said === no && statSync(kept("kept")).size === 0, "a write of the host's met a limit: the reserve is given up, and the write says its error as ever");
    r.H.stop(); const w = await open("kept", { away: S.calls, roomTells: true }); ok(!existsSync(kept("kept")), "not wanted any more: it's removed"); w.H.stop();
    mkdirSync(join(home, "alone", "drive"), { recursive: true }); writeFileSync(kept("alone"), "x"); const s = await open("alone", { away: S.calls, reserve: true }); ok(!existsSync(kept("alone")), "none where nobody would be told"); s.H.stop(); }
  const off = await open("off", { away: S.calls }); ok(!off.H.tools.names().some((n) => /^folder_(close|open|keep)|^closed_/.test(n)) && off.H.tools.names().includes("disk_room"), "without the look for links: no agent has the tools for closing"); off.H.stop();
}
done();
