// ci: web-hosts.1 order=64 runner=bun
// A host's link as it moves from one connection to another (page/host-live.ts), with stand-ins for the connections: what
// each tells reaches the link's users once and only from the one in use, the one moved from stays until its calls are
// answered, and calls made as a better way breaks wait for the relay and come back unsent when there is none. A better way
// that only doesn't answer is given as long as the relay's, and closed after that. An update of the host asked for as the
// link changes its way (page/host-update.ts) never holds the messages back for good. Calls whose order counts (a chat's
// messages and settings, a file's changes: hostlink/in-turn.ts) arrive in it, whichever ways they went, also when one is lost
// and goes again. A connection that has closed is never the link's, or not for long; and a link forgotten isn't kept.
//   bun web/agents/test-agents-host-moves.mjs
import { check } from "../../host/test/kit.mjs";

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k) };
globalThis.location = new URL("http://localhost/agents/");
globalThis.document = { visibilityState: "visible", addEventListener() {}, body: { classList: { toggle() {} } } };
// (no site and no relay answers)
globalThis.fetch = async () => { throw new Error("offline"); };
// (openHost by `dial`, where a test gives one)
let dial = null;
globalThis.dialHost = (r, o) => dial?.(r, o);
Bun.plugin({ name: "dial", setup: (b) => b.onLoad({ filter: /hostlink\/hosts\.ts$/ }, async (f) => {
  const was = await Bun.file(f.path).text(), now = was.replace("export async function openHost(", "export const openHost: typeof openHost0 = (r, o) => globalThis.dialHost(r, o) ?? openHost0(r, o);\nasync function openHost0(");
  if (was === now) throw new Error("openHost isn't where it was");
  return { contents: now, loader: "ts" };
}) });
const { callerOf, connection, dropLink, hostConn, linkOf } = await import("./page/host-live.ts");

const { ok, done } = check("agents-host-moves"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const record = { id: "a".repeat(26), name: "lab box", key: "A".repeat(43), relay: "wss://relay.example", paired: 1 };
const stand = (name) => { let end; const c = { name, waiting: 0, ended: null, closed: new Promise((r) => { end = r; }), call: async (m) => ({ result: `${name} ${m}` }), alive: async () => true, silent: () => 0, dated: false, close(code, reason) { c.ended ??= Object.assign([code, reason], { code, reason }); end({ code, reason }); } }; return c; };
const hello = { result: {} };

const L = linkOf(record), told = [], states = [];
L.notify.add((m) => told.push(m)); L.state.add(() => states.push(!!L.client));
const relay = connection(L), near = connection(L), one = stand("relay"), two = stand("near");
relay.onNotify("early"); relay.take(one, "relay", hello);
relay.onNotify("a"); near.onNotify("a");
one.waiting = 1;
near.take(two, "near", hello);
relay.onNotify("b"); near.onNotify("b");
ok(told.join() === "a,b" && L.gen === 2 && states.join() === "true,true", "each notification reaches the link's users once, from the connection in use, before a move and after; and a move is told as an opening, never as a close", [told, L.gen, states]);
await sleep(1300);
const stays = one.ended;
let answers = 0; const counts = () => answers++;
L.answers.add(counts);
relay.onClose({ code: 1006, reason: "" });
await sleep(50);
const none = answers;
relay.onTimeout();
await sleep(50);
ok(none === 0 && answers === 1 && L.client === two && states.length === 2, "a call on the one moved from gets no answer in time: the host is asked on the way there is now, and what the call was for is looked at again", [none, answers, states]);
one.waiting = 0;
await sleep(1200);
ok(stays === null && one.ended?.join() === "1000,moved" && L.client === two, "the one moved from stays while a call of its waits for an answer, and is closed after; nothing it says then touches the link", [stays, one.ended]);

// (the same as the one moved from was just being asked whether it's there)
{
  const a = stand("relay"), b = stand("near"), way = connection(L);
  a.alive = async () => { await sleep(400); return true; };
  way.take(a, "relay", hello); a.waiting = 1; answers = 0;
  way.onSilent(); near.take(b, "near", hello); way.onTimeout();
  await sleep(700);
  ok(answers === 1 && L.client === b, "…also when that happens as the one moved from was being asked", answers);
  a.waiting = 0; await sleep(1100); states.length = 2; L.answers.delete(counts);
}

// (…and one that breaks meanwhile, or is closed with a call waiting: users who had caught up already do so again)
{
  const a = stand("relay"), b = stand("near"), gen = L.gen, n = states.length;
  connection(L).take(a, "relay", hello); a.waiting = 1; near.take(b, "near", hello);
  const before = [L.gen, states.length];
  a.close(4408, "it stopped answering"); await sleep(50);
  ok(before.join() === [gen + 2, n + 2].join() && L.gen === gen + 3 && states.length === n + 3 && L.client === b, "one moved from that ends without an answer to its calls: told as an opening, so that what they were for is looked at again", [before, L.gen, states]);
  states.length = 2;
}
const t0 = performance.now();
near.onClose({ code: 1006, reason: "" });
const during = !!L.client && states.length === 2, call = L.client?.call("chat.list", {}), r = await call, ms = performance.now() - t0;
ok(during && r?.unsent === true && !!r.closed && L.client === null && states.join() === "true,true,false" && ms < 5000, "a better way breaks: nothing is told and calls wait while the relay is dialed; there's none: they come back unsent, and it's told once", { during, r, states, ms });

// (a host that stands still for a while: the page asks after a second and a half, and again beside the relay, not there here)
{
  const still = async (awake) => {
    const c = stand("direct"), t = performance.now(), way = connection(L), left = () => awake - (performance.now() - t);
    // (as host-client.ts: true once the host answers, false after `ms`; which of them is known as it's asked, for a timer may
    //  end a fraction of a millisecond early)
    c.alive = async (ms, slow) => { const by = Math.max(0, left()), says = slow && setTimeout(slow, 3000); await sleep(Math.min(ms, by)); clearTimeout(says); return by <= ms; };
    c.silent = () => performance.now() - t;
    way.take(c, "direct", hello); L.record = { ...record };
    const quiet = [], look = () => quiet.push(L.quiet); L.tried.add(look);
    way.onSilent();
    const over = await Promise.race([c.closed.then(() => Math.round(performance.now() - t)), sleep(awake + 500).then(() => 0)]);
    L.tried.delete(look);
    return { over, quiet: quiet.join(), kept: !c.ended, end: c.ended };
  };
  const three = await still(3000), six = await still(6000), ever = await still(30_000);
  ok(three.over === 0 && three.kept && three.quiet === "true,false" && six.over === 0 && six.kept && six.quiet === "true,false", "a better way whose host stands still for 3 seconds, or 6, is kept, and its calls with it; with no relay to be had it's shown as not answering, till it does", [three, six]);
  ok(ever.over > 9000 && ever.over < 11_500 && ever.end?.[0] === 4408, "…one that doesn't answer for 10 seconds is closed", ever);
}
// ---- an update asked for as the link changes its way
globalThis.window = { setTimeout, addEventListener() {} };
const { updatesOf } = await import("./page/host-update.ts");
{
  const now = { version: "0.1.3", ready: "0.1.4", channel: "dev", service: true, turns: 0, notebooks: 0, terminals: 0 };
  const later = () => { let give; const p = new Promise((r) => { give = r; }); return [p, give]; };
  const host = (status, upgrade) => { const c = stand("host"); c.call = async (m) => (m === "host.status" ? status() : m === "host.upgrade" ? upgrade() : { result: {} }); return c; };
  /** Update pressed, the link gone over to another way (or its way broken, the relay there at once), then the answer. */
  const pressed = async (n, breaks, answer, status = now) => {
    const l = linkOf({ ...record, id: n.repeat(26) }), [p, give] = later(), w = connection(l);
    w.take(host(() => ({ result: now }), () => p), breaks ? "direct" : "relay", hello);
    const u = updatesOf(l);
    await sleep(20);
    const all = u.update(false, "0.1.4"), held = u.holds();
    if (breaks) w.onClose({ code: 1006, reason: "" });
    connection(l).take(host(() => ({ result: status }), () => ({ error: { code: 1, message: "asked twice" } })), breaks ? "relay" : "direct", hello);
    await sleep(20);
    give(answer);
    await all; await sleep(20);
    const r = { held, holds: u.holds(), step: u.going?.step, said: u.said };
    dropLink(l.record.id);
    return r;
  };
  const no = await pressed("b", false, { result: { ok: false, error: "its program didn't pass the check" } });
  ok(no.held && !no.holds && no.said === "Not updated: its program didn't pass the check.", "the host says no to an update after the page went over to another way: it's said, and messages go again", no);
  const yes = await pressed("c", false, { result: { ok: true, to: "0.1.4" } });
  ok(yes.holds && yes.step === "draining", "…it says yes: the update is under way", yes);
  const lost = await pressed("d", true, { closed: { code: 1006, reason: "" } });
  ok(lost.held && !lost.holds && lost.said === "It isn't known whether the update to 0.1.4 began.", "…the answer went with the way that broke: that's said, and messages go again", lost);
  const began = await pressed("e", true, { closed: { code: 1006, reason: "" } }, { ...now, draining: { to: "0.1.4", now: false, waiting: 1, paused: true } });
  ok(began.holds && began.step === "draining", "…and it had begun: the host says so on the other way", began);
  const over = await pressed("g", true, { closed: { code: 1006, reason: "" } }, { ...now, version: "0.1.4", ready: undefined });
  ok(!over.holds && over.said === "Updated from 0.1.3.", "…or was done already by then", over);
  const l = linkOf({ ...record, id: "f".repeat(26) }), [p, give] = later();
  let first = true;
  connection(l).take(host(() => (first ? ((first = false), { result: now }) : p), () => ({})), "relay", hello);
  const u = updatesOf(l);
  await sleep(20);
  const sure = u.sure();
  connection(l).take(host(() => ({ result: now }), () => ({})), "direct", hello);
  give({ closed: { code: 1000, reason: "moved" } });
  ok(await sure === true, "the host asked how it is just before an update, as the way changes: asked again on the other one");
  dropLink(l.record.id);
}
// ---- calls whose order counts, as the link goes over to a faster way while some are still on their way
{
  const { HostChats } = await import("../workspace/hostlink/host-chats.ts");
  const chat = "abcdefgh22345672";
  /** a host, `came` what arrived there in the order it did; way(name, ms): a way to it that takes so long each way, `lose`:
   *  nothing that's still on its way arrives any more */
  const host = () => {
    const came = [], log = [], set = { folder: "~/a", model: "one", mode: "plan" }, under = {};
    let runs = null;
    const put = (method, params) => log.push({ seq: log.length + 1, t: 1, method, params: { conversation: chat, ...params } });
    /** a turn begins there, or the one that runs ends (none: null) */
    const turn = (id) => { put("turn.event", id ? { turn_id: id, event: { type: "turn_started" } } : { turn_id: runs, event: { type: "turn_finished", outcome: "completed" } }); runs = id; };
    const does = (m, p) => {
      if (m === "chat.list") return { chats: [{ id: chat, agent: "claude", title: "x", updated: 0, ...set }] };
      if (m === "chat.events") return { events: log.slice(p.after), last: log.length };
      if (p.turn && p.turn !== runs) throw new Error("the turn it was for has ended");
      if (m === "chat.cancel") return { state: log.some((e) => e.params.id === p.id) ? "started" : "withdrawn" };
      if (m === "messages.list") return { agents: [] };
      came.push(p.text ?? p.data ?? p.to ?? p.m ?? m);
      if (m === "chat.set") { const { conversation: _, from: __, ...to } = p; Object.assign(set, to); return { conversation: { id: chat, agent: "claude", title: "x", updated: 0, ...set } }; }
      if (m === "chat.send") { under[p.text] ??= { ...set }; if (log.some((e) => e.params.id === p.id)) return { state: "duplicate" }; log.push({ seq: log.length + 1, t: 1, method: "chat.message", params: { conversation: chat, id: p.id, text: p.text, author: "person" } }); return { state: "queued" }; }
      return {};
    };
    const answers = (m, p) => { try { return { result: does(m, p) }; } catch (e) { return { error: { code: -32000, message: e.message } }; } };
    const way = (name, ms) => {
      const c = stand(name); let lost = false;
      Object.assign(c, { ms, dated: true, waiting: 0, lose: () => { lost = true; }, call: async (m, p) => {
        if (c.ended) return { closed: c.ended, unsent: true };
        c.waiting++;
        const r = await Promise.race([sleep(c.ms).then(() => (lost ? new Promise(() => {}) : answers(m, p))).then((r) => sleep(c.ms).then(() => r)), c.closed.then((x) => ({ closed: x }))]);
        c.waiting--;
        return r;
      } });
      return c;
    };
    return { came, way, turn, set, under };
  };
  let n = 0;
  const page = async () => {
    const l = linkOf({ ...record, id: `m${String(++n).padStart(25, "a")}` }), h = host(), back = [], chats = new HostChats(callerOf(l), { back: (_, t) => back.push(t) }); let gen = 0;
    // (as the page does at every opening: host-agents.ts catchUp)
    l.state.add(() => { if (l.client && gen !== l.gen) { gen = l.gen; void chats.resume(); } });
    const far = h.way("relay", 200), near = h.way("near", 1);
    connection(l).take(far, "relay", hello);
    await chats.open(chat);
    return { l, h, far, near, back, chats, over: () => connection(l).take(near, "near", hello), files: hostConn(l.record), send: (t) => chats.send(chat, t).then((x) => x.state ?? x) };
  };
  {
    const { l, h, chats, over, send } = await page(), one = send("first");
    await sleep(15); over(); await sleep(85);
    const two = send("second"), three = send("third"), said = await Promise.all([one, two, three]);
    ok(h.came.join() === "first,second,third" && said.join() === "queued,queued,queued", "messages sent before and after the page goes over to a faster way arrive in the order they were sent", [h.came, said]);
    const t = performance.now(); l.client.ms = 300;
    void send("a"); void send("b"); await sleep(350);
    ok(h.came.slice(3).join() === "a,b" && performance.now() - t < 550, "…on one way none waits for another's answer", [h.came, performance.now() - t]);
    void chats; dropLink(l.record.id);
  }
  {
    // (the first never arrives: it's known only once the way it went has closed)
    const { l, h, far, over, send, back, chats } = await page();
    far.lose();
    const one = send("first");
    await sleep(15); over(); await sleep(50);
    const two = send("second"); await sleep(400);
    const before = h.came.join();
    far.close(4408, "it stopped answering");
    const said = [await one, await two]; await sleep(50);
    ok(before === "" && h.came.join() === "first,second" && !!said[0].unsure && said[1] === "queued" && !back.length && !chats.unansweredAll().length, "…also when the first is lost on the way that's left: it goes again, and then the second", [before, h.came, said, back]);
    dropLink(l.record.id);
  }
  {
    // (…or is given back to the person: what came after it isn't sent without it)
    const { l, h, far, over, send, back, chats } = await page();
    far.lose();
    const one = send("first");
    await sleep(15); over(); await sleep(50);
    const two = send("second"); await sleep(50);
    const id = chats.unansweredAll().find((x) => x.text === "first").id;
    for (const p of chats.sent.values()) if (p.id === id) p.at -= 1e9; // (long ago: it doesn't go by itself any more)
    far.close(4408, "it stopped answering");
    const said = [await one, await two]; await sleep(50);
    ok(h.came.filter((x) => x === "first" || x === "second").length === 0 && back.join() === "first" && /the message before it wasn't sent/.test(said[1].failed), "…and when it's given back, the second doesn't go without it", [h.came, said, back]);
    dropLink(l.record.id);
  }
  {
    // (…or guidance whose turn ended while it waited)
    const { l, h, over, send, chats } = await page();
    h.turn("t1"); await chats.catchUp(chat);
    const one = send("first"), runs = chats.turnIn(chat);
    await sleep(15); over(); await sleep(50);
    const guide = chats.send(chat, "guide", { steer: true }); await sleep(20);
    h.turn(null); await chats.catchUp(chat);
    const two = send("second"), said = [await one, await guide, await two];
    ok(runs === "t1" && h.came.join() === "first" && /has ended/.test(said[1].failed) && /the message before it wasn't sent/.test(said[2].failed), "guidance that waits while its turn ends isn't sent, nor what was written after it without it", [runs, h.came, said]);
    ok((await send("guide\n\nsecond")) === "queued" && h.came.join() === "first,guide\n\nsecond", "…and both go together after that", h.came);
    dropLink(l.record.id);
  }
  {
    // (…or one that stops the turn first: the Stop is lost with its way, so it isn't sent)
    const { l, h, far, over, send, chats } = await page();
    far.lose();
    const place = chats.place(chat), stop = chats.interrupt(chat, undefined, place).then((e) => { if (e) chats.notSent(place); return e; });
    await sleep(15); over(); await sleep(50);
    const two = send("second"); await sleep(300);
    far.close(4408, "it stopped answering");
    const said = [await stop, await two];
    ok(!!said[0] && !h.came.length && /the message before it wasn't sent/.test(said[1].failed), "a message that is to stop the turn first and can't: what was written after it doesn't go without it", [h.came, said]);
    dropLink(l.record.id);
  }
  {
    // (…while something else is done first, only messages wait for it: what it waits for may be a call after it)
    const { l, h, over, send, chats } = await page(); over(); await sleep(50);
    const place = chats.place(chat), two = send("second"), t = performance.now();
    await chats.dismiss(chat, "q"); const ms = performance.now() - t, before = h.came.join();
    const said = [(await chats.send(chat, "first", { place })).state, await two];
    ok(ms < 200 && before === "chat.dismiss" && said.join() === "queued,queued" && h.came.join() === "chat.dismiss,first,second", "a message that isn't ready to go yet: one after it waits, another call doesn't", [ms, before, said, h.came]);
    dropLink(l.record.id);
  }
  {
    // (on one way: its answer isn't there yet as the page hears that its turn has ended)
    const { l, h, over, send, chats } = await page();
    h.turn("t1"); await chats.catchUp(chat); over(); await sleep(50);
    l.client.ms = 100;
    h.turn(null); const heard = chats.catchUp(chat); await sleep(120);
    const guide = chats.send(chat, "guide", { steer: true }); await heard;
    const two = send("second"), three = send("third"), said = [await guide, await two, await three];
    ok(!h.came.length && /has ended/.test(said[0].failed) && said.slice(1).every((x) => /the message before it wasn't sent/.test(x.failed)), "guidance the host is about to refuse: what was written after it waits for that, and doesn't go without it", [h.came, said]);
    dropLink(l.record.id);
  }
  {
    // (three sent, all lost; as two of them go again, the first still has no answer on another way, and the second's turn ends)
    const { l, h, far, over, back, near, send, chats } = await page(), call = far.call, next = near.call, third = h.way("third", 1);
    h.turn("t1"); await chats.catchUp(chat);
    far.lose();
    far.call = (m, p) => (p.text === "first" ? sleep(20).then(() => ({ timeout: true })) : call(m, p));
    near.call = async (m, p) => { if (p.text === "first") await sleep(400); return next(m, p); };
    const said = [send("first"), chats.send(chat, "guidance", { steer: true, turn: "t1" }), send("after it")];
    await sleep(50); over(); await sleep(50); // (the first goes again, and takes long)
    connection(l).take(third, "near", hello); await sleep(20);
    far.close(4408, "it stopped answering"); await Promise.all(said); await chats.catchUp(chat); await sleep(20);
    const waits = h.came.join(), n = chats.unansweredAll().length;
    h.turn(null); await chats.catchUp(chat); await sleep(600);
    ok(waits === "" && n === 3 && h.came.filter((x) => x !== "chat.cancel").join() === "first" && back.join() === "guidance,after it" && !chats.unansweredAll().length, "…also one that goes again: when the one before it, going again too, is given back instead, it doesn't go without it, and comes back as well", [waits, n, h.came, back, chats.unansweredAll().map((x) => x.text)]);
    dropLink(l.record.id);
  }
  // (a setting changed while the page falls back from a silent way: what was sent before it is lost, and goes again)
  for (const [key, was, to] of [["folder", "~/a", "~/b"], ["model", "one", "two"], ["mode", "plan", ""]]) {
    const { l, h, far, over, send, chats } = await page();
    far.lose();
    const one = send("first");
    await sleep(15); over(); await sleep(50);
    far.close(4408, "it stopped answering");
    // (as the page's sheet does: no message goes till it's known whether the choice was kept)
    const t = performance.now(), changed = chats.set(chat, { [key]: to, ...(key === "mode" ? { from: was } : {}) });
    if (key !== "model") chats.changing(chat, changed.then((no) => ({ no, said: true })));
    const two = send("second"), said = [!!(await one).unsure, await changed, await two], ms = performance.now() - t;
    ok(said.join() === "true,,queued" && h.under.first?.[key] === was && h.under.second?.[key] === to && h.set[key] === to && !chats.unansweredAll().length && ms < 3000, `the ${key} changed while the page falls back from a silent way: the message sent before it, which goes again, runs under the old one, the next under the new`, [said, h.came, h.under, Math.round(ms)]);
    dropLink(l.record.id);
  }
  {
    // (changed after a second message, which waits for the first: neither waits for the other in a circle)
    const { l, h, far, over, send, chats } = await page();
    far.lose();
    const one = send("first");
    await sleep(15); over(); await sleep(50);
    const two = send("second"); await sleep(20);
    const t = performance.now(), changed = chats.set(chat, { folder: "~/b" });
    chats.changing(chat, changed.then((no) => ({ no, said: true })));
    far.close(4408, "it stopped answering");
    const said = [!!(await one).unsure, await two, await changed], ms = performance.now() - t;
    ok(said.join() === "true,queued," && h.came.join() === "first,second,chat.set" && h.under.first.folder === "~/a" && h.under.second.folder === "~/a" && h.set.folder === "~/b" && ms < 3000, "…two messages before it, the second waiting for the first: all three arrive in their order, and at once", [said, h.came, h.under, Math.round(ms)]);
    dropLink(l.record.id);
  }
  for (const no of [null, "the disk is full"]) {
    // (the first is still being kept as the second is made, and a message sent)
    const { l, h, send, chats } = await page(); let kept;
    chats.changing(chat, new Promise((r) => { kept = () => r({ no, said: false }); }));
    const zero = send("before"), two = chats.choose(chat, () => chats.set(chat, { model: "two" })), one = send("after");
    await sleep(450); const early = h.came.join(); kept();
    const said = [await zero, await two, await one].map((x) => x?.failed ?? x);
    ok(early === "" && said[1] === null && h.set.model === "two" && (no ? said[0].includes(no) && said[2].includes(no) && h.came.join() === "chat.set" : h.came.join() === "before,chat.set,after" && h.under.before.model === "one" && h.under.after.model === "two"),
      no ? "…the first isn't kept: neither message goes, and the second choice is made" : "a choice made while another is still being kept: the message sent before it runs without it, the one sent after it with it", [early, said, h.came, h.under]);
    dropLink(l.record.id);
  }
  for (const late of [false, true]) {
    // (the mode isn't kept; then the model is changed, once that's known or before, and only then a message sent)
    const { l, h, send, chats } = await page(); let kept;
    chats.changing(chat, new Promise((r) => { kept = () => r({ no: "the disk is full", said: false }); }));
    if (!late) { kept(); await sleep(20); }
    const model = chats.choose(chat, () => chats.set(chat, { model: "two" }));
    if (late) { await sleep(20); kept(); }
    const no = await model; await sleep(20);
    const one = await send("first"), came = h.came.join(), next = await send("second");
    ok(no === null && h.set.model === "two" && !!one.failed?.includes("the disk is full") && came === "chat.set" && next === "queued", `a mode that wasn't kept, then the model changed ${late ? "while that isn't known yet" : "after that"}: the next message is given back all the same, once`, [no, one, came, next, h.came]);
    dropLink(l.record.id);
  }
  {
    // (the message is given back; Stop meanwhile doesn't wait for the setting)
    const { l, h, far, over, send, back, chats } = await page();
    h.turn("t1");
    let claim; chats.on.shared = { claim: () => new Promise((r) => { claim = r; }), share() {}, fates: () => new Map() };
    far.lose();
    const one = send("first");
    await sleep(15); over(); await sleep(50);
    for (const p of chats.sent.values()) p.at -= 1e9; // (long ago: it doesn't go by itself any more)
    far.close(4408, "it stopped answering"); await one;
    const changed = ["folder", "model", "mode"].map((k) => chats.set(chat, { [k]: "new" })); await sleep(100);
    const before = h.came.join(), stop = await chats.interrupt(chat, "t1"), stopped = h.came.join();
    claim(undefined);
    const said = await Promise.all(changed);
    ok(before === "" && back.join() === "first" && said.every((x) => x === null) && !h.under.first && ["folder", "model", "mode"].every((k) => h.set[k] === "new"), "…and when that message is given back to the person instead: folder, model and mode arrive after that", [before, back, said, h.came, h.set]);
    ok(stop === null && stopped === "chat.interrupt", "…Stop pressed while they wait goes at once", [stop, stopped]);
    dropLink(l.record.id);
  }
  {
    // (the first is still held up by something else as the second is sent; the first arrives, the second is lost)
    const { l, h, far, over, back, send, chats } = await page(), call = far.call, place = chats.place(chat), two = send("second");
    far.call = (m, p) => (p.text === "second" ? far.closed.then((x) => ({ closed: x })) : call(m, p));
    await sleep(50);
    const one = await chats.send(chat, "first", { place }); over(); await sleep(50); far.close(4408, "it stopped answering");
    const said = [one.state, !!(await two).unsure]; await sleep(100);
    ok(said.join() === "queued,true" && h.came.join() === "first,second" && !back.length, "a message lost after the one before it arrived goes again, also when that one was held up as it was sent", [said, h.came, back]);
    dropLink(l.record.id);
  }
  {
    // (taken back while it waits)
    const { l, h, over, send, chats } = await page(), one = send("first");
    await sleep(15); over(); await sleep(50);
    const two = send("second"); await sleep(20);
    void chats.takeBack(chat, chats.unansweredAll().find((x) => x.text === "second").id);
    const said = [await one, await two]; await sleep(50);
    ok(!h.came.includes("second") && said[1] === "withdrawn", "…and one taken back while it waits never goes", [h.came, said]);
    dropLink(l.record.id);
  }
  {
    const { l, h, far, over, send, chats, files } = await page();
    void send("message"); void files.call("fs.write", { path: "/a/x", data: "x1" }); void files.call("kernel.send", { id: "k", m: "run 1" });
    await sleep(15); over(); await sleep(20);
    void chats.interrupt(chat); void files.call("fs.write", { path: "/b/y", data: "y" }); void files.call("fs.rename", { from: "/a", to: "/c" }); void files.call("kernel.send", { id: "k", m: "run 2" }); void files.call("kernel.send", { id: "other", m: "other" });
    await sleep(600);
    const at = (x) => h.came.indexOf(x), all = ["message", "x1", "run 1", "chat.interrupt", "y", "/c", "run 2", "other"].every((x) => at(x) >= 0);
    ok(all && at("message") < at("chat.interrupt") && at("x1") < at("/c") && at("run 1") < at("run 2") && at("y") < at("x1") && at("other") < at("run 1"), "Stop after a message, a folder moved after a file in it was written, a cell run after another: in their order too; and what has nothing to do with them doesn't wait", h.came);
    void far; dropLink(l.record.id);
  }
}
// ---- a connection that has closed already
{
  const l = linkOf({ ...record, id: "p".repeat(26) }), good = stand("relay"), dead = stand("direct");
  connection(l).take(good, "relay", hello);
  dead.close(1006, "the direct connection broke");
  const gen = l.gen, took = connection(l).take(dead, "direct", hello);
  ok(took === false && l.client === good && l.way === "relay" && l.gen === gen && !good.ended, "a way that closed before the page went over to it isn't taken: the relay stays", [took, l.way]);
  // (one that closed without telling the page: noticed as soon as it's asked, and the relay takes over)
  const silent = stand("direct"), way = connection(l), next = stand("relay again");
  way.take(silent, "direct", hello);
  silent.alive = async () => !silent.ended; silent.close(1006, "");
  let dials = 0; dial = async (r) => { dials++; await sleep(300); return { client: next, hello, way: { relay: r.relay } }; };
  const t = performance.now(); way.onSilent();
  while (l.client !== next && performance.now() - t < 5000) await sleep(20);
  ok(l.client === next && l.way === "relay" && dials === 1 && performance.now() - t < 1500, "one found closed though nobody told the page: the relay takes its place at once", { way: l.way, dials, ms: performance.now() - t });
  dial = null; dropLink(l.record.id);
}
// ---- the port broke, and answers again only half: the relay is dialed beside it, not after it
{
  const l = linkOf({ ...record, id: "q".repeat(26), port: 4321 }), way = connection(l), relay = stand("relay"), late = stand("port"), dialed = [];
  way.take(stand("near"), "near", hello);
  dial = async (r, o) => {
    dialed.push(r.relay ? "relay" : "port");
    if (r.relay) { await sleep(200); return { client: relay, hello, way: { relay: r.relay } }; }
    await sleep(5200); void o; return { client: late, hello, way: { port: r.port } };
  };
  const t = performance.now(); way.onClose({ code: 1006, reason: "" });
  const a = await callerOf(l).call("chat.list", {}), ms = performance.now() - t;
  ok(a.result === "relay chat.list" && ms < 1000 && dialed.sort().join() === "port,relay" && l.way === "relay", "a port that broke and then takes its time: the relay is dialed at the same moment, and what waited goes there", { a, ms, dialed, way: l.way });
  await sleep(5300);
  ok(late.ended?.reason === "not needed" && l.client === relay && !relay.ended, "…and the port, once it does answer, is let go", [late.ended, l.way]);
  dial = null; dropLink(l.record.id);
}
let seen = null;
// ---- links forgotten aren't kept by what looks for better ways
{
  document.addEventListener = (_, f) => { seen = f; };
  await import("./page/host-way.ts");
  const refs = [];
  (() => { for (let i = 0; i < 6; i++) { const l = linkOf({ ...record, id: `r${i}`.padEnd(26, "r") }); connection(l).take(stand("relay"), "relay", hello); refs.push(new WeakRef(l)); dropLink(l.record.id); } })();
  for (let i = 0; i < 10 && refs.some((r) => r.deref()); i++) { await sleep(300); Bun.gc(true); }
  // (the last one's may still be on the stack)
  ok(refs.filter((r) => r.deref()).length <= 1, "hosts that were forgotten: nothing keeps their links", refs.filter((r) => r.deref()).length);
}
// ---- the page looked away from and at again: no more tries of a better way than there would be
{
  const real = globalThis.setTimeout, had = globalThis.RTCPeerConnection; let made = 0;
  globalThis.RTCPeerConnection = class { constructor() { made++; throw new Error("none here"); } };
  // (the 30 seconds after the first failure are 5 here)
  globalThis.setTimeout = (f, ms, ...a) => real(f, ms === 30_000 ? 5000 : ms, ...a);
  const look = (on) => { document.visibilityState = on ? "visible" : "hidden"; seen(); }, away = async (ms) => { look(false); await sleep(ms); look(true); };
  const l = linkOf({ ...record, id: "s".repeat(26) }), counts = [];
  connection(l).take(stand("relay"), "relay", { result: { ...hello.result, direct: "on" } });
  // (due while nobody looks)
  await away(600); counts.push(made);
  await sleep(1300); counts.push(made);
  for (let i = 0; i < 3; i++) { await away(100); await sleep(1100); }
  counts.push(made);
  await sleep(2200); counts.push(made);
  ok(counts.join() === "0,1,1,2", "the page looked away from for a moment: a try that came due meanwhile is made then, and one that isn't due keeps its time", counts);
  globalThis.setTimeout = real; globalThis.RTCPeerConnection = had; dropLink(l.record.id);
}
const three = stand("relay"), four = stand("near");
three.waiting = 1;
connection(L).take(three, "relay", hello); connection(L).take(four, "near", hello);
dropLink(record.id);
ok(three.ended?.[1] === "forgotten" && four.ended?.[1] === "forgotten", "a host forgotten: its connection is closed, and one moved from that still waits", [three.ended, four.ended]);
done();
