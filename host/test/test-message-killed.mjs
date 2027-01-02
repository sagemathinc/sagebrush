// A host that's killed, stopped or out of disk while it has another host's message (chats/chats.ts, messages/away.ts): what
// it says became of the message afterwards. Had, only if it's written down that its agent was being given it; else it waits
// there again, and runs once as the host is up. With the real conversations and the stand-ins of Claude Code and Codex: a kill is a copy of the
// host's folder, made after each line of its log.
//   bun host/test/test-message-killed.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Chats } from "../src/chats/chats.ts";
import { openMessages } from "../src/messages/messages.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("message-killed");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const s of ["claude", "codex"]) chmodSync(join(STUBS, s), 0o755);
process.env.STUB_REQUESTS = join(home, "requests.log");
process.env.STUB_LOG = join(home, "stub.log");
mkdirSync(join(home, "work"), { recursive: true });
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)) : []);
/** how often an agent was given a text with these words */
const texts = () => [...lines(process.env.STUB_REQUESTS).map((x) => x.text), ...lines(process.env.STUB_LOG).flatMap((x) => (x.turnStart ?? x.turnSteer)?.text ?? [])], given = (words) => texts().filter((t) => t.includes(words)).length;
const open = (dir, more = {}) => new Chats({
  dir, onEvent: () => {}, account: () => ({ id: "default", configDir: join(home, "accounts") }), ...more,
  claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub", configDirs: () => [undefined, join(home, "accounts")], onProcess: () => {} },
  codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [], homes: () => [undefined, join(home, "accounts")], onProcess: () => {} },
});
let n = 0;
const from = "docs@studio", fresh = () => join(home, `chats${++n}`), evs = (C, id) => C.get(id).after(0, 1e9);
const noted = (C, id, m) => evs(C, id).some((e) => e.method === "chat.receipt" && (e.params.ids ?? [e.params.id]).includes(m) && e.params.state === "dispatching");
/** Copies of the folder, one after each line written while f runs, with what is written of these messages in each. */
async function killed(C, id, dir, ids, f) {
  const l = C.get(id), append = l.append, at = [];
  l.append = (...a) => { const r = append.apply(l, a); const to = `${dir}-k${at.length}`; cpSync(dir, to, { recursive: true }); at.push({ to, line: `${a[0]} ${a[1]?.state ?? a[1]?.event?.type ?? ""}`, noted: ids.map((m) => noted(C, id, m)), came: ids.map((m) => evs(C, id).some((e) => e.method === "chat.message" && e.params.id === m)) }); return r; };
  await f(); l.append = append;
  return at;
}

for (const agent of ["claude", "codex"]) {
  // ================= killed at any line, from its coming to its turn's end
  {
    const dir = fresh(), C = open(dir), id = C.create(agent, "t").id, m = `ap-${agent}1`, words = `one for ${agent}`;
    const at = await killed(C, id, dir, [m], async () => { C.send(id, { id: m, text: words, from }); await until(() => !C.isRunning(id), 15_000); });
    C.stopAll();
    const wrong = []; let first = null;
    for (const k of at) {
      const D = open(k.to), b = D.became(id, m), right = b === (k.noted[0] ? "had" : "queued");
      if (!right) wrong.push([k.line, b, k.noted[0]]); else if (!k.noted[0]) first = k;
      D.stopAll();
      const again = open(k.to); if (again.became(id, m) !== b) wrong.push([k.line, "at the next start", again.became(id, m)]); again.stopAll();
    }
    ok(at.length > 3 && first && !wrong.length, `${agent}: killed after each line of a turn (${at.length}): had where it's written that its agent is being given it, else it waits again; every later start says the same`, [at.map((k) => [k.line, k.noted[0]]), wrong]);
    const D = open(first.to), was = given(words), r = D.send(id, { id: m, text: words, from }); D.resume(); await until(() => !D.isRunning(id), 15_000);
    ok(r === "duplicate" && given(words) === was + 1 && D.became(id, m) === "had" && D.send(id, { id: m, text: words, from }) === "duplicate", `${agent}: …it runs as the host is up: its agent is given it, once, also if it's brought again`, [r, was, given(words)]);
    D.stopAll();
  }
  // ================= …and two that come while a turn runs, and go into it (given, and not known to be read: they wait
  //  here, for a turn that says that they may have come already)
  {
    const dir = fresh(), C = open(dir), id = C.create(agent, "t").id, ids = [`ap-${agent}2`, `ap-${agent}3`];
    C.send(id, { id: `p${agent}`, text: "hold the line" });
    const at = await killed(C, id, dir, ids, async () => { ids.forEach((m, i) => C.send(id, { id: m, text: `behind ${i}`, from, priority: "urgent" })); await until(() => !C.isRunning(id) && ids.every((m) => noted(C, id, m)), 20_000); });
    C.stopAll();
    const wrong = [];
    for (const k of at) { const D = open(k.to); ids.forEach((m, i) => { const b = D.became(id, m), is = (s) => evs(D, id).some((e) => e.method === "chat.receipt" && e.params.id === m && e.params.state === s); if (k.came[i] && b !== (k.noted[i] ? (is("read") ? "had" : "queued") : is("queued") ? "queued" : "dropped")) wrong.push([k.line, m, b, k.noted[i]]); }); D.stopAll(); }
    ok(at.length > 5 && at.at(-1).noted.every(Boolean) && !wrong.length, `${agent}: …two that came into a turn: the same, and one it isn't known to have read waits here`, [at.map((k) => [k.line, ...k.noted]), wrong]);
  }
  // ================= …and the disk is full from the second line of that on
  {
    const dir = fresh(), C = open(dir), id = C.create(agent, "t").id, ids = [`ap-${agent}4`, `ap-${agent}5`], words = `half noted for ${agent}`, l = C.get(id), append = l.append;
    C.send(id, { id: `p${agent}`, text: "hold the line" }); ids.forEach((m, i) => C.send(id, { id: m, text: `${words} ${i}`, from }));
    let n = 0; l.append = (m, p, ...r) => { if (n > 1 || (p?.state === "dispatching" && ++n > 1)) throw new Error("the disk is full"); return append.call(l, m, p, ...r); };
    await until(() => n > 0 && !C.isRunning(id), 20_000); C.stopAll();
    const D = open(dir), was = given(words), had = ids.map((m) => D.became(id, m) === "had"); D.stopAll();
    ok(had.every((x) => x === (was > 0)), `${agent}: two given together, and only the first could be noted: both had, or neither`, [had, was]);
  }
  // ================= it can't be written down: its agent isn't given it, and nothing after it goes before it
  {
    const dir = fresh(), C = open(dir), id = C.create(agent, "t").id, l = C.get(id), append = l.append, words = `no room for ${agent}`;
    let full = true;
    l.append = (m, p, ...r) => { if (full && p?.state === "dispatching" && p.id === "ap-a") throw new Error("the disk is full"); return append.call(l, m, p, ...r); };
    C.send(id, { id: "ap-a", text: words, from }); const second = C.send(id, { id: "ap-b", text: `${words}, the second`, from });
    await until(() => !C.isRunning(id), 15_000);
    ok(second === "queued" && !given(words) && C.became(id, "ap-a") === "dropped" && C.became(id, "ap-b") === "dropped", `${agent}: a full disk as it's to be given: it isn't, and the next one waits behind it`, [second, given(words), C.became(id, "ap-a"), C.became(id, "ap-b")]);
    full = false; for (const m of ["ap-a", "ap-b"]) C.send(id, { id: m, text: m === "ap-a" ? words : `${words}, the second`, from });
    await until(() => !C.isRunning(id) && C.became(id, "ap-b") === "had", 15_000);
    ok(C.became(id, "ap-a") === "had" && C.became(id, "ap-b") === "had" && given(words) >= 1, `${agent}: …both come again once there's room`, [C.became(id, "ap-a"), C.became(id, "ap-b")]);
    C.stopAll();
  }
}
// ================= while Codex starts: its turn has begun, and it has nothing yet
{
  const begin = () => { const dir = fresh(), C = open(dir), id = C.create("codex", "t").id; C.send(id, { id: "ap-s", text: "while it starts", from }); return { dir, C, id, was: C.became(id, "ap-s") }; };
  const a = begin(); await until(() => a.C.became(a.id, "ap-s") === "had", 15_000);
  ok(a.was === "starting" && noted(a.C, a.id, "ap-s"), "its turn has begun and its agent has nothing yet: that's what is said, and had once it's given", [a.was, a.C.became(a.id, "ap-s")]); a.C.stopAll();
  const b = begin(); b.C.stopAll(); await until(() => !b.C.isRunning(b.id), 5000); const D = open(b.dir);
  ok(D.became(b.id, "ap-s") === "queued" && !noted(D, b.id, "ap-s"), "the host stops just then: it waits there again", D.became(b.id, "ap-s")); D.stopAll();
  const u = begin(); u.C.paused = "restarting"; u.C.interruptAll(); await until(() => !u.C.isRunning(u.id), 5000); u.C.stopAll(); const U = open(u.dir);
  ok(U.became(u.id, "ap-s") === "queued" && !noted(U, u.id, "ap-s"), "…or restarts for an upgrade", U.became(u.id, "ap-s")); U.stopAll();
  // (…and where that's called off: it goes on by itself, and runs once, also if it's brought again)
  const v = begin(), g1 = given("while it starts"); v.C.paused = "restarting"; v.C.interruptAll(); await until(() => !v.C.isRunning(v.id), 5000); const held = v.C.became(v.id, "ap-s"); v.C.paused = null;
  const r1 = v.C.send(v.id, { id: "ap-s", text: "while it starts", from }); await until(() => v.C.became(v.id, "ap-s") === "had" && !v.C.isRunning(v.id), 15_000);
  ok(held === "starting" && r1 === "duplicate" && given("while it starts") === g1 + 1, "…a restart that's called off: its agent is given it then, once", [held, r1, given("while it starts") - g1]); v.C.stopAll();
  // (something had gone wrong in its turn, and the host is killed again and again)
  { const w = begin(), l = w.C.get(w.id), said = []; l.append("turn.event", { turn_id: evs(w.C, w.id)[0].params.turn_id, agent: "codex", event: { type: "turn_error", code: "x", message: "something went wrong" } });
    for (const k of [1, 2, 3]) { const to = `${w.dir}-t${k}`; cpSync(k === 1 ? w.dir : `${w.dir}-t${k - 1}`, to, { recursive: true }); if (k === 1) w.C.stopAll(); const X = open(to); said.push(X.became(w.id, "ap-s")); }
    ok(said.join() === "queued,queued,queued", "…killed again and again after something went wrong in its turn: each start says that it waits", said); }
  // (with one of the person's between them: each keeps its place)
  { const w = begin(); w.C.send(w.id, { id: "p-s", text: "the person's own" }); w.C.send(w.id, { id: "ap-t", text: "and another", from }); w.C.stopAll(); await until(() => !w.C.isRunning(w.id), 5000);
    const X = open(w.dir), b = ["ap-s", "p-s", "ap-t"].map((m) => X.became(w.id, m)), order = X.queued.get(w.id)?.map((x) => x.id); X.stopAll();
    ok(b.join() === "queued,queued,queued" && order?.join() === "ap-s,p-s,ap-t", "…with a message of the person's that waits: all of them go on waiting here, in their order", [b, order]); }
  const c = begin(), at = await killed(c.C, c.id, c.dir, ["ap-s"], async () => { c.C.interrupt(c.id); await until(() => !c.C.isRunning(c.id), 5000); }), now = c.C.became(c.id, "ap-s"); c.C.stopAll(); const E = open(c.dir);
  ok(now === "stopped" && E.became(c.id, "ap-s") === "stopped", "the person stops it just then: stopped, also after a restart", [now, E.became(c.id, "ap-s")]); E.stopAll();
  const said = (l, id) => l.map((k) => { const X = open(k.to), b = X.became(id, "ap-s"); X.stopAll(); return [k.line, b]; }), then = said(at, c.id);
  ok(then.length > 1 && then.every(([, b]) => b === "stopped"), "…and where the host is killed after any line of that", then);
  // (a host that stops, or restarts for an upgrade, just after the person's Stop: that Stop stands, also for what waited)
  for (const [how, end] of [["stops", (C) => C.stopAll()], ["restarts", (C) => { C.paused = "restarting"; C.interruptAll(); }]]) {
    const w = begin(), all = (C) => ["ap-s", "ap-t"].map((m) => C.became(w.id, m)).join(); w.C.send(w.id, { id: "ap-t", text: "behind it", from });
    const l3 = await killed(w.C, w.id, w.dir, ["ap-s"], async () => { w.C.interrupt(w.id); end(w.C); await until(() => !w.C.isRunning(w.id), 5000); }), now = all(w.C), X = open(w.dir), later = all(X);
    const each = l3.map((k) => { const Y = open(k.to), b = all(Y); Y.stopAll(); return [k.line, b]; }); X.stopAll(); w.C.stopAll();
    ok(now === "stopped,stopped" && later === now && each.length && each.every(([, b]) => b === now), `…and the host ${how} just after the person's Stop: both stopped, whenever it's killed`, [now, later, each]);
  }
  const h = begin(), at2 = await killed(h.C, h.id, h.dir, ["ap-s"], async () => { h.C.stopAll(); await until(() => !h.C.isRunning(h.id), 5000); }), then2 = said(at2, h.id);
  ok(then2.length && then2.every(([, b]) => b === "queued"), "…a host that stops, killed after any line of that: it waits there again", then2);
  // (its program is being installed: the turn waits, over a restart too)
  let go; const dir = fresh(), wait = () => () => new Promise((r) => { go = r; }), P = open(dir, { prepare: wait }), id = P.create("codex", "t").id;
  P.send(id, { id: "ap-i", text: "once it's installed", from }); const w1 = P.became(id, "ap-i");
  const l = P.get(id); l.append("turn.event", { turn_id: evs(P, id).find((e) => e.method === "chat.message").params.turn_id, agent: "codex", event: { type: "model_prep", state: "load", program: "Codex", text: "Installing Codex" } });
  P.stopAll(); const Q = open(dir, { prepare: () => null }); Q.resume(); await until(() => Q.became(id, "ap-i") === "had" && given("once it's installed") > 0, 15_000);
  ok(w1 === "starting" && given("once it's installed") === 1, "one whose program is being installed as the host stops: it waits on, and its agent is given it, once", [w1, given("once it's installed"), Q.became(id, "ap-i")]); Q.stopAll(); go?.();
}
// ================= what the person is told of a message, and what its agent is told with it
{
  const dir = fresh(), id = open(dir).create("claude", "t").id; let C = open(dir); const notices = () => evs(C, id).filter((e) => e.method === "chat.notice").length;
  const one = [C.notice(id, "it wasn't delivered", "am-1"), C.notice(id, "it wasn't delivered", "am-1", true), notices(), C.notice(id, "another wasn't", "am-2", true), notices(), C.notice("a".repeat(16), "x", "am-3")];
  ok(one.join() === "true,true,1,true,2,true", "a line about a message is said once, also where a host killed in between doesn't know that it was; none for a conversation that's gone", one);
  // (a question the person closed: told with this message, whose agent then did something: not told again)
  C.ask(id, [{ text: "Which one?" }]); C.dismiss(id, "q1");
  const told = () => given("The person closed your question"), t0 = told();
  C.send(id, { id: "ap-q", text: "hold the line", from }); await until(() => evs(C, id).some((e) => e.params.event?.type === "tool_call_started"), 15_000);
  C.interrupt(id); await until(() => !C.isRunning(id), 15_000); C.stopAll(); C = open(dir); C.send(id, { id: "p-q", text: "and now" }); await until(() => !C.isRunning(id) && given("and now") === 1, 15_000);
  ok(t0 === 0 && told() === 1, "that the person closed a question is told to its agent with this message, and not again after its turn was stopped and this host started again", [t0, told()]);
  C.stopAll();
}
// ================= a conversation that's removed, and the host killed as it goes
{
  const dir = fresh(), mdir = join(home, "messages"), other = "b".repeat(26), others = { place: "big-server", list: () => [{ id: other, name: "Studio", connected: true }], call: async () => ({ closed: {} }), secret: () => new Uint8Array(32) };
  let M, dies = false;
  const C = open(dir, { onRemoving: (chat, had) => M.keepHad(chat, had), onRemove: (chat) => { if (!dies) M.forget(chat); } }), id = C.create("claude", "t").id;
  M = openMessages({ dir: mdir, chats: C, others }); M.setAgent(id, { handle: "tests", tags: ["t"] });
  const { createHmac } = await import("node:crypto"), tags = [createHmac("sha256", new Uint8Array(32)).update("t").digest("hex").slice(0, 32)];
  const got = M.receive(other, { id: "am-1", from: "docs", tags, to: "tests", text: "had, and then removed" });
  await until(() => !C.isRunning(id), 15_000);
  chmodSync(mdir, 0o500); let no; try { C.remove(id); } catch (e) { no = e.message; } chmodSync(mdir, 0o700);
  ok(/^it can't be removed now: which messages from other computers it had/.test(no) && C.get(id) && C.became(id, C.get(id).after(0, 9)[0].params.id) === "had", "which messages it had can't be written down: it isn't removed yet, and that's said", no);
  dies = true; C.remove(id); M.stop(); C.stopAll();
  const D = open(dir), N = openMessages({ dir: mdir, chats: D, others });
  ok(/^start/.test(got.state) && N.became(other, { id: "am-1", to: "tests" })?.state === "started" && N.became(other, { id: "am-2", to: "tests" }) === null && !N.handleFree("tests", ["t"]), "a conversation is removed and the host killed as it goes: which messages it had is still known", [got, N.became(other, { id: "am-1", to: "tests" })]);
  N.stop(); D.stopAll();
}
// ================= what waited here while the host was off is looked at again before its agent is given it
{
  const clock = Date.now, HOUR = 3_600_000, mdir = join(home, "again"), host = "c".repeat(26), list = [{ id: host, name: "Studio", connected: true }];
  const others = { place: "big-server", list: () => list, call: async () => ({ closed: {} }), secret: () => new Uint8Array(32) }, { createHmac } = await import("node:crypto"), tags = [createHmac("sha256", new Uint8Array(32)).update("t").digest("hex").slice(0, 32)];
  try {
    for (const agent of ["claude", "codex"]) {
      const dir = fresh(), chosen = []; let M;
      const up = () => { const C = open(dir, { works: (h, f) => M.works(h, f), contextNote: (_m, c) => ` (open: ${c})`, augment: (_m, text, all) => { chosen.push(text); return all; } }); M = openMessages({ dir: `${mdir}-${agent}`, chats: C, others, now: () => Date.now() }); return C; };
      const off = (C) => { M.stop(); C.stopAll(); }, on = async (id) => { const C = up(); C.resume(); await until(() => !C.isRunning(id) && !C.busy(), 15_000); return C; };
      const drops = (C, id) => evs(C, id).filter((e) => e.method === "chat.receipt" && e.params.state === "dropped").map((e) => e.params.reason).join(), notices = (C, id) => evs(C, id).filter((e) => e.method === "chat.notice").map((e) => e.params.text);
      let C = up(), k = 0;
      const chat = () => { const id = C.create(agent, "t").id, handle = `tests${++k}`; M.setAgent(id, { handle, tags: ["t"] }); return [id, (m, text, more = {}) => M.receive(host, { id: m, from: "docs", tags, to: handle, text, ...more }), (m) => M.became(host, { id: m, to: handle })]; };
      // ---- off for hours, or for over a day: not what's past its sender's deadline; the rest, wherever it's from, with how old it is
      const word = (x) => `${agent}, ${x}`;
      for (const [hours, name] of [[20, "most of a day"], [25, "over a day"]]) {
        const [id, take, was] = chat(), w = (x) => word(`${x}, ${name}`), all = ["good for an hour", "good for two days", "with no deadline", "from here"], day = hours < 24;
        const began = clock() + 48 * k * HOUR; Date.now = () => began + clock() % HOUR; C.paused = "the host is restarting";
        take("l1", w(all[0]), { left: HOUR }); take("l2", w(all[1]), { left: 48 * HOUR }); take("l3", w(all[2])); C.send(id, { id: "h1", text: w(all[3]), from: "near" });
        C.send(id, { id: "p1", text: w("the person's"), context: `${agent}-late.md` });
        off(C); Date.now = () => began + hours * HOUR + clock() % HOUR; C = await on(id);
        const got = all.map((x) => given(w(x))), says = ["l1", "l2", "l3"].map((m) => { const r = was(m); return `${r?.state}${r?.late ? "/late" : ""}`; });
        ok(got.join() === "0,1,1,1", `${agent}: the host was off for ${name}: one past its sender's deadline isn't given, the others are, once`, got);
        if (day) ok(given(`(open: ${agent}-late.md)`) === 1, "…and the person's behind them goes with what was open beside it"); else ok(given(w("the person's")) === 0, "…the person's own of the day before isn't");
        const one = texts().find((t) => t.includes(w(all[3]))) ?? "", at = all.slice(1).map((x) => one.indexOf(w(x)));
        ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2] && one.split(`written ${hours} hours ago (`).length === 4 && !one.slice(0, at[0]).split("\n").at(-2).startsWith(">"), "…in one turn, the oldest first, each with how long ago it was written", one.slice(0, 900));
        const by = chosen.filter((t) => t.includes(w(all[3]))); ok(by.length > 0 && all.slice(1).every((x) => by.at(-1).includes(w(x))) && !by.some((t) => /hours ago|still holds/.test(t)), "…but notes are chosen by what was written alone, not by the host's line on its age", by);
        ok(says.join() === "stopped/late,started,started" && take("l1", w(all[0])).late === true && given(w(all[0])) === 0, "…its host is told that it was too old, also if it brings it again", says);
        off(C); C = await on(id); ok(was("l1")?.late === true && drops(C, id).split(",").filter((x) => x === "late").length === 1 && given(w(all[1])) === 1, "…and the start after that says the same", drops(C, id));
      }
      // ---- its host was taken out meanwhile
      C.paused = null; const [gone, bring, became] = chat();
      C.paused = "the host is restarting"; bring("g1", word("from one taken out")); bring("g2", word("another from there")); C.send(gone, { id: "p2", text: word("and the person's own"), context: `${agent}-beside.md` });
      // (one that came before it was noted which host it's from)
      const [old] = chat(); C.send(old, { id: "ap-older", text: word("from an older one"), from }); C.send(old, { id: "ap-older2", text: word("from no host"), from: "docs@nowhere" });
      off(C); const [kept] = list.splice(0); C = await on(gone);
      ok(given(word("from one taken out")) + given(word("another from there")) + given(word("from an older one")) === 0 && given(word("and the person's own")) === 1, `${agent}: its host doesn't work with this one any more: it isn't given; the person's own is`);
      ok(given(`(open: ${agent}-beside.md)`) === 1, "…with what was open beside it", given(`(open: ${agent}-beside.md)`));
      ok(notices(C, gone).join() === "2 messages from @docs@studio waited here, and weren't given to this agent: that computer doesn't work with this one any more." && became("g1")?.state === "stopped" && !became("g1").late, "…and the person is told, in one line", [notices(C, gone), became("g1")]);
      off(C); C = await on(gone); ok(notices(C, gone).length === 1 && notices(C, old).length === 2, "…once", [notices(C, gone), notices(C, old)]);
      list.push(kept); off(C); Date.now = clock;
    }
  } finally { Date.now = clock; }
}
done();
