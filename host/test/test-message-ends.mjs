// What the sender of a message to another host's agent hears, where the message's own state (messages/away.ts) and the end of
// the turn that had it (messages/ends.ts, chats/turnends.ts) meet: nothing is said to have ended that comes again, nothing is
// done twice, and no tag is said that the two don't share. Two hosts' messages in one process with stand-ins for the
// conversations, and then the real ones with the stand-in of Claude Code.
//   bun host/test/test-message-ends.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Chats } from "../src/chats/chats.ts";
import { openEnds } from "../src/messages/ends.ts";
import { openMessages } from "../src/messages/messages.ts";
import { mkChats } from "./chats-kit.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("message-ends");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("./stubs/", import.meta.url).pathname;
let folders = 0;

/** Two hosts that work together, A (studio) and B (big). H.fate: what became of a message there; H.lines: what its agents
 *  were told, [conversation, line]; H.deaf: they can't be told now. wire: every call. */
function pair() {
  const dir = join(home, `w${++folders}`), W = { on: true, joined: true, wire: [], say: null };
  const make = (i, name) => {
    const H = { i, id: "ab"[i].repeat(26), place: name, chats: mkChats(Date.now), fate: new Map(), lines: [], deaf: false, dir: join(dir, name) };
    mkdirSync(H.dir, { recursive: true });
    Object.assign(H.chats, {
      ids: () => [...H.chats.all.keys()], stateOf: (c) => (H.chats.all.has(c) ? { is: H.chats.isRunning(c) ? "working" : "idle", at: Date.now() - 120_000 } : null), isStuck: () => false, isSoon: () => false,
      fateOf: (c, id) => H.fate.get(id) ?? null, endsOf: () => [...H.fate.values()].flatMap((f) => f.end ?? []), lastReply: () => "", openModelsOf: () => null, saidBetter: () => {},
    });
    return H;
  };
  const [A, B] = [make(0, "studio"), make(1, "big")];
  W.A = A; W.B = B;
  for (const [H, X] of [[A, B], [B, A]]) {
    const others = {
      place: H.place, list: () => (W.joined ? [{ id: X.id, name: X.place, connected: W.on }] : []), secret: () => Buffer.from("k".repeat(32)),
      call: async (id, method, params) => {
        if (!W.on || !W.joined) return { closed: { code: 1, reason: "" } };
        const p = JSON.parse(JSON.stringify(params)), r = W.say?.(method, p) ?? (method === "peer.agents" ? X.M.sharing(H.id, p) : method === "peer.message" ? X.M.receive(H.id, p) : method === "peer.became" ? { states: p.messages.map((m) => X.M.became(H.id, m)) } : method === "peer.ended" ? (X.E.receive(H.id, p), {}) : { ids: X.E.waits(H.id, p.ids) });
        W.wire.push({ to: X.i, method, p, r: JSON.parse(JSON.stringify(r)) });
        return { result: JSON.parse(JSON.stringify(r)) };
      },
    };
    H.E = openEnds({ dir: H.dir, chats: H.chats, wake: (c, line) => { if (H.deaf) return false; H.lines.push([c, line]); return true; }, handleOf: (c) => H.M?.handleOf(c), tagsOf: (c) => H.M?.tagsOf(c) ?? [], held: (id) => H.M?.heldFor(id), host: H.id, place: (id) => H.M?.placeNow(id), others, times: { tick: 3_600_000 } });
    H.M = openMessages({ dir: H.dir, chats: H.chats, others, ends: H.E, retryMs: 3_600_000, alert: (c, t, about, again) => H.chats.notice(c, t, about, again) });
  }
  W.agent = (H, handle, tags, busy = false) => { const c = `${"ab"[H.i]}${"abcdefgh"[H.chats.all.size]}`.repeat(8); H.chats.add(c, busy); const r = H.M.setAgent(c, { handle, tags }); if (!r.ok) throw new Error(r.why); return c; };
  W.end = () => { for (const H of [A, B]) { H.M.stop(); H.E.stop(); } };
  return W;
}
const asked = (H) => JSON.parse(readFileSync(join(H.dir, "ends.json"), "utf8")).data.asked, ended = (turn, kind) => ({ is: "ended", end: { turn, at: Date.now(), kind, steps: 0 } });
/** …and as its agent is told */
const heard = (H, c) => H.lines.filter(([x]) => x === c).map(([, l]) => l);

// ================= what an agent on another host does now
{
  const W = pair(), { A, B } = W, a = W.agent(A, "docs", ["landing"]), c = W.agent(A, "gems", ["store"]), t1 = W.agent(B, "tests", ["landing", "attic"], true), t2 = W.agent(B, "tests", ["store"]), near = W.agent(B, "near", ["landing"]), far = W.agent(B, "far", ["attic"]);
  // (two agents there have written to @tests, which hasn't answered: one shares a tag with @docs)
  for (const x of [near, far]) { await B.M.send(x, "tests", `from ${x}`, undefined, { expects: true }); const id = asked(B).at(-1).id; B.fate.set(id, ended(`t${x}`, null)); }
  B.E.ended(t1);
  const la = await A.M.reachableAway(a), lc = await A.M.reachableAway(c), its = la.find((x) => x.to === "tests@big")?.state, other = lc.find((x) => x.to === "tests@big")?.state, anew = (await A.M.reachableAway(a)).find((x) => x.to === "tests@big")?.state;
  ok(/^working for/.test(its) && /^idle for/.test(other) && /^working for/.test(anew), "two agents of one name there, each in a project of its own: an agent here is told what the one it may write to does", [its, other, anew]);
  ok(/hasn't answered @near@big /.test(its) && !/@far/.test(its), "…and whose messages that one hasn't answered: only of those that share a tag with the agent that asks", its);
  const wire = JSON.stringify(W.wire.map((x) => [x.p, x.r]));
  ok(W.wire.some((x) => x.method === "peer.agents" && x.r.agents.some((e) => e.does?.length)) && !/landing|store|attic|"far"/.test(wire.replaceAll(JSON.stringify(W.wire.find((x) => x.r.agents)?.x ?? ""), "")), "…no tag goes between hosts but as a hash, nor who only shares another", wire.slice(0, 900));
  W.end();
}
// ================= it can't be delivered any more
{
  const W = pair(), { A, B } = W, a = W.agent(A, "docs", ["t"]), b = W.agent(B, "tests", ["t"], true);
  const s1 = await A.M.send(a, "tests@big", "the first", undefined, { expects: true });
  ok(/^Delivered to @tests@big: it waits there/.test(s1) && asked(A).length === 1, "it waits there, in that agent's queue", s1);
  A.deaf = true; W.joined = false; A.M.hostsChanged();
  ok(asked(A).length === 1 && !heard(A, a).length && A.chats.notices(a).length === 1, "that host is taken out: the person is told; the agent can't be yet, so it's kept", [asked(A), A.chats.notices(a)]);
  A.deaf = false; A.M.hostsChanged(); A.M.hostsChanged();
  ok(heard(A, a).length === 1 && /@tests@.* may never have got your message of .*\("the first"\): that host doesn't work with this one any more\.$/.test(heard(A, a)[0]) && !asked(A).length && A.chats.notices(a).length === 1, "…and then its agent is told, once, that it may never have come: more isn't known", [heard(A, a), A.chats.notices(a)]);
  W.joined = true; await A.M.met(B.id); W.on = false;
  const s2 = await A.M.send(a, "tests@big", "the second", 0.0005, { after: 5 }), why = A.M.heldFor(asked(A)[0].id); await sleep(60); W.on = true; await A.M.met(B.id);
  ok(/^Held: big isn't connected now/.test(s2) && /isn't connected/.test(why) && heard(A, a).length === 2 && /@tests@big never got your message of .*its deadline passed\.$/.test(heard(A, a)[1]), "held till its time was over: its agent is told that it never came", [s2, why, heard(A, a)]);
  W.say = (m) => (m === "peer.message" ? { no: "several" } : null);
  const s3 = await A.M.send(a, "tests@big", "the third"); W.say = null;
  ok(/^Not delivered: big didn't take it: two agents there/.test(s3) && !asked(A).length && heard(A, a).length === 2, "refused at once: that's its answer, and nothing more is said", [s3, asked(A), heard(A, a)]);
  W.end();
}
// ================= dropped there, and it comes again
{
  const W = pair(), { A, B } = W, a = W.agent(A, "docs", ["t"]), b = W.agent(B, "tests", ["t"]);
  await A.M.send(a, "tests@big", "do it", undefined, { expects: true });
  const its = B.chats.all.get(b).log[0].id, said = () => W.wire.filter((x) => x.method === "peer.ended").length;
  B.fate.set(its, { is: "dropped", why: "restart" }); B.E.ended(b); await sleep(20);
  ok(!said() && !heard(A, a).length && asked(A).length === 1, "its agent never had it, as its program broke off: its sender's host brings it again, and nobody is told that it never came", [said(), heard(A, a)]);
  B.fate.set(its, ended("t9", "filter")); B.E.ended(b); await until(() => heard(A, a).length, 3000);
  ok(heard(A, a).length === 1 && /@tests@big's turn was cut short: flagged by the provider/.test(heard(A, a)[0]) && !asked(A).length, "…and how the turn that had it in the end ended is said, once", heard(A, a));
  await A.M.send(a, "tests@big", "and that"); const two = B.chats.all.get(b).queue[0]?.id ?? B.chats.all.get(b).log.at(-1).id;
  B.fate.set(two, { is: "dropped" }); B.E.ended(b); await until(() => heard(A, a).length > 1, 3000);
  ok(heard(A, a).length === 2 && /@tests@big never got .*the person stopped it/.test(heard(A, a)[1]), "the person's Stop: that is said", heard(A, a));
  W.end();
}
// ================= an agent outside
{
  const ID = "x".repeat(26), P = `pj-${"a".repeat(16)}`, dir = join(home, "out"), chats = mkChats(Date.now); mkdirSync(dir);
  const M = openMessages({ dir, chats, retryMs: 3_600_000, listMs: 20, alert: () => {}, others: { place: "studio", list: () => [{ id: "b".repeat(26), name: "Outside", connected: false }], call: async () => ({}), secret: () => null }, outsiders: { list: () => [{ key: "k", id: ID, name: "sage", called: "sage", computer: "laptop", on: true, projects: [P] }], instead: () => undefined, connected: () => false, tell: () => {} } }), c = chats.add("aa".repeat(8));
  M.setAgent(c, { handle: "docs", tags: [P] });
  const plain = await M.send(c, "sage@outside", "one"), s = await M.send(c, "sage@outside", "two", undefined, { expects: true });
  ok(/^Held: /.test(plain) && !/expect_reply/.test(plain) && /^Held: .* This host can't tell you whether an agent outside has begun or answers/.test(s) && "why" in M.whom(c, "sage@outside"), "an answer asked for from an agent outside: said that this host can't see to that", [plain, s]);
  M.stop();
}

// ================= the real conversations
chmodSync(join(STUBS, "claude"), 0o755); mkdirSync(join(home, "work"), { recursive: true });
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down") });
const open = (dir, more = {}) => new Chats({ dir, onEvent: () => {}, account: () => ({ id: "default", configDir: join(home, "accounts") }), goesOn: { waits: [500, 500], look: 60 }, ...more, claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub", onProcess: () => {} }, codex: { cwd: join(home, "work"), bin: () => "codex", overrides: [], onProcess: () => {} } });
const down = () => writeFileSync(join(home, "down"), ""), up = () => rmSync(join(home, "down"), { force: true }), evs = (C, id) => C.get(id).after(0, 1e9), told = () => { try { return readFileSync(`${process.env.STUB_LOG}.told`, "utf8"); } catch { return ""; } };
{
  // (the host is killed as the turn has begun, and before its agent was given the message: a copy of its folder then)
  const dir = join(home, "c1"), C = open(dir), id = C.create("claude", "t").id, m = "ap-killed", l = C.get(id), append = l.append; let copied = false;
  l.append = (...a) => { const r = append.apply(l, a); if (!copied && a[1].event?.type === "turn_started") { copied = true; cpSync(dir, `${dir}-k`, { recursive: true }); } return r; };
  C.send(id, { id: m, text: "hello", from: "docs@studio" }); await until(() => !C.isRunning(id), 15_000); C.stopAll();
  const D = open(`${dir}-k`), was = D.fateOf(id, m); D.resume(); await until(() => D.fateOf(id, m)?.is === "ended", 15_000);
  ok(copied && D.endsOf(id)[0]?.kind === "host" && was?.is === "queued" && D.fateOf(id, m).end.kind === null, "its host is killed before its agent had it: it waits there, whatever the end of that turn, and what's told is the end of the one that had it", [copied, was, D.fateOf(id, m), D.endsOf(id)]);
  D.stopAll();
}
{
  // (killed as the turn that goes on has begun, before and after its agent may have it)
  const dir = join(home, "c3"), C = open(dir), id = C.create("claude", "t").id, m = "ap-goes", l = C.get(id), append = l.append; let k = 0;
  C.resume(); down(); C.send(id, { id: m, text: "the third parser", from: "docs@studio" }); await until(() => C.goesOnAt(id), 15_000); up();
  l.append = (...a) => { const r = append.apply(l, a), p = a[1]; if (k === 0 && p.again || k === 1 && p.event?.type === "turn_started" || k === 2 && p.state === "dispatching") cpSync(dir, `${dir}-${++k}`, { recursive: true }); return r; };
  await until(() => C.endsOf(id).length === 2 && !C.isRunning(id), 15_000); C.stopAll();
  const its = () => told().split("\n").filter((x) => x.includes("the third parser")).length;
  for (const [j, what] of [[1, "with its message written"], [2, "with its turn begun"], [3, "as its agent may have it"]]) {
    const was = its(), D = open(`${dir}-${j}`), plan = D.goesOnAt(id); D.resume(); await until(() => D.endsOf(id).at(-1)?.kind === null, j < 3 ? 15_000 : 800); await sleep(300);
    const f = D.fateOf(id, m), l = D.endsOf(id);
    if (j < 3) ok(plan && its() === was + 1 && f.is === "ended" && f.end.kind === null && l.length === 2, `killed as it goes on, ${what}: it goes on after the start, once`, [plan, its() - was, f, l]);
    else ok(!plan && its() === was && f.end?.kind === "host" && evs(D, id).some((e) => e.method === "chat.notice"), `…${what}: never a second time, and the person is told`, [plan, its() - was, f, evs(D, id).slice(-4)]);
    D.stopAll();
  }
}
{
  // (killed between the end of a turn and the word that its agent isn't known to have had a wake that came into it)
  const dir = join(home, "c4"), C = open(dir), id = C.create("claude", "t").id, l = C.get(id), append = l.append, un = (X) => evs(X, id).filter((e) => e.params.state === "unread").length; let copied = false;
  l.append = (...a) => { const r = append.apply(l, a); if (!copied && a[1].event?.type === "turn_finished") { copied = true; cpSync(dir, `${dir}-k`, { recursive: true }); } return r; };
  C.resume(); C.send(id, { id: "p4", text: "do:gate-w,network the fourth parser" }); await until(() => C.takesWake(id) && told().includes("the fourth parser"), 15_000);
  const into = C.wakeInto(id, { id: "wake-four", text: "[job] marker-four" }); await sleep(100); writeFileSync(join(home, "gate-w"), ""); await until(() => C.goesOnAt(id), 15_000); C.stopAll();
  const D = open(`${dir}-k`), had = D.had(id, "wake-four"), once = un(D); D.resume(); await until(() => evs(D, id).some((e) => e.params.again) && !D.isRunning(id), 15_000); const m = evs(D, id).find((e) => e.params.again).params.text; D.stopAll(); const E = open(`${dir}-k`), after = un(E); E.stopAll();
  ok(into === true && had === "unread" && once === 1 && after === 1 && m.includes("the fourth parser") && !m.includes("marker-four"), "killed as a turn ended that a wake had come into: its watch gives it again, the turn that goes on doesn't", [into, had, once, after, m]);
}
{
  const C = open(join(home, "c2")), id = C.create("claude", "t").id, m = "ap-goeson"; C.resume(); down();
  C.send(id, { id: m, text: "do:gate-g the parser", from: "sage@outside" }); await until(() => C.goesOnAt(id), 15_000);
  const planned = C.turnOf(id, m); up(); let during = null; await until(() => C.isRunning(id), 15_000); during = [C.givenNow(id), C.turnOf(id, m)]; writeFileSync(join(home, "gate-g"), ""); await until(() => !C.isRunning(id), 15_000);
  ok(planned === "runs" && during.join() === `${m},runs` && C.turnOf(id, m) === "ended", "its turn was cut short and goes on by itself: it runs till that is over, and what's written meanwhile answers it", [planned, during, C.turnOf(id, m)]);
  // (dropped since: the one that sent it brings it again)
  down(); C.send(id, { id: "ap-lost", text: "the lexer", from: "docs@studio" }); await until(() => C.goesOnAt(id), 15_000); up();
  C.drop(C.get(id), [{ id: "ap-lost" }], "stopped"); await sleep(1200);
  ok(!C.goesOnAt(id) && !C.isRunning(id) && evs(C, id).filter((e) => e.params.again).length === 1 && !told().split("\n").some((l) => l.includes("go on with it now") && l.includes("the lexer")), "one that comes again from its sender's host isn't done by a turn that goes on too", [C.goesOnAt(id), evs(C, id).filter((e) => e.params.again).length]);
  C.stopAll();
}
done();
