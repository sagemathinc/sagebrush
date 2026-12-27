// Messages between a host's agents and the person's agents outside, on the host's side (messages/outside.ts): its rules one by
// one, with stand-ins for the conversations and for the program of the agent outside. The clock is the test's own.
//   bun host/test/test-outside-messages.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { openClock } from "../src/clock.ts";
import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openMessages, PER_MINUTE } from "../src/messages/messages.ts";
import { mkChats } from "./chats-kit.mjs";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("outside-messages");
const home = tempHome(), P = `pj-${"a".repeat(16)}`, P2 = `pj-${"b".repeat(16)}`, ID = "x".repeat(26), ID2 = "y".repeat(26);
let n = 0;

/** A host with its agents, and those outside it lets in (W.lets). tell: how often each was told that there's something. */
function world(o = {}) {
  const W = { t: 1_900_000_000_000, lets: [{ key: "k", id: ID, name: "sagebrush", called: "sagebrush", computer: "work laptop", on: true, projects: [P] }], on: new Set([ID]), told: [], placed: {}, lines: [], dir: join(home, `w${++n}`, "messages") }, now = () => W.t;
  mkdirSync(W.dir, { recursive: true });
  W.chats = mkChats(now, o.lazy);
  W.open = () => { W.M?.stop(); const clock = openClock(join(W.dir, ".."), { steady: now, wall: () => W.t + (W.skew ?? 0) });
    W.M = openMessages({ dir: W.dir, chats: W.chats, clock, log: (l) => W.lines.push(l), retryMs: 3_600_000, listMs: 40, alert: (c, text, about, again) => W.chats.notice(c, text, about, again), outsiders: { list: () => W.lets.map((x) => (x.until && x.until <= W.t ? { ...x, ended: true } : x)), instead: (id) => W.lets.find((x) => x.id === W.placed[id]), connected: (id) => W.on.has(id), tell: (id) => { W.told.push(id); W.auto?.(id); } } }); W.D = W.M.outside; };
  W.open();
  W.agent = (name, tags = [P], busy = false) => { const c = `${"abcdefgh"[W.chats.all.size]}`.repeat(16); W.chats.add(c, busy); const r = W.M.setAgent(c, { handle: name, tags }); if (!r.ok) throw new Error(r.why); return c; };
  W.send = (c, text, to = "sagebrush@outside", mins) => Promise.resolve(W.M.send(c, to, text, mins));
  W.held = () => JSON.parse(readFileSync(join(W.dir, "agents.json"), "utf8")).data.heldAway?.length ?? 0;
  return W;
}

for (const [age, shift] of [[120, -3600], [5, 3600], [5, null]]) {
  const W = world(), a = W.agent("tests"); W.on.clear();
  await W.send(a, "one minute only", "sagebrush@outside", 1);
  W.t += age * 1000; W.skew = (shift ?? -3600) * 1000;
  if (shift === null) W.open();
  W.on.add(ID);
  ok(W.D.take(ID).messages.length === Number(shift > 0) && (shift !== null || W.chats.notices(a).length), `outside expiry at +${age}s, wall shift ${shift ?? "while down"}`);
  W.M.stop();
}

{
  const W = world(), a = W.agent("tests"); W.on.clear();
  for (const text of ["received", "missing"]) await W.send(a, text, "sagebrush@outside", 1);
  W.on.add(ID); const first = W.D.take(ID).messages;
  W.skew = -3600000; W.open();
  const waiting = W.D.take(ID).messages.length === 0 && W.held() === 2;
  W.D.hello(ID, undefined, [first[0].id]);
  ok(waiting && !W.D.take(ID).messages.length && !W.held() && W.chats.notices(a).length === 1 && /missing/.test(W.chats.notices(a)[0]), "unknown ages wait for the outside receipt and only the missing id is declined");
  W.M.stop();
}

// ================= from an agent here
{
  const W = world(), a = W.agent("tests"), inbox = [];
  W.auto = (id) => queueMicrotask(() => { const { messages } = W.D.take(id); inbox.push(...messages); W.D.took(id, messages.map((m) => m.id)); });
  const s = await W.send(a, "Did #53 land?");
  ok(s === "Delivered to @sagebrush@outside: it's on its computer." && inbox.length === 1 && inbox[0].from === "tests" && inbox[0].text === "Did #53 land?" && inbox[0].projects.join() === P && !W.held(), "on its computer: then it's delivered, and this host lets go of it", [s, inbox]);
  ok(/1 of yours|unread/.test(JSON.stringify(W.D.reachable(a))) && W.D.reachable(a)[0].unread === 1 && W.D.list()[0].unread === 1, "…and not read yet", W.D.reachable(a));
  W.D.read(ID, [inbox[0].id]); W.D.read(ID, [inbox[0].id]);
  ok(!W.D.reachable(a)[0].unread, "…until it says so");
  W.t += 5000; const again = await W.send(a, "Did #53 land?"); W.t += 20_000; const later = await W.send(a, "Did #53 land?");
  ok(/5 s ago already/.test(again) && /^Delivered/.test(later) && inbox.length === 2, "the same text 5 s later is that one, 25 s later a new one", [again, later]);
  await W.send(a, "ready?"); W.t += 30_000; W.skew = -3_600_000; const back = await W.send(a, "ready?");
  ok(back === "Delivered to @sagebrush@outside: it's on its computer." && inbox.length === 4, "…and also where this host's clock was put back an hour since: it goes, and isn't called delivered", [back, inbox.length]);
  W.M.stop();
}
{
  const W = world(), a = W.agent("tests"), b = W.agent("docs"); W.on.clear();
  const s = [await W.send(a, "one"), await W.send(b, "two"), await W.send(a, "three"), await W.send(a, "one")];
  ok(/^Held: @sagebrush@outside isn't connected now, and hasn't been yet\. It goes as soon as it can\.$/.test(s[0]) && /already held/.test(s[3]) && W.held() === 3, "not connected: held here, once each, and said so", s);
  W.open(); W.on.add(ID);
  const first = W.D.take(ID).messages, second = W.D.take(ID).messages;
  ok(first.map((m) => m.text).join() === "one,two,three" && JSON.stringify(first) === JSON.stringify(second), "after a restart of this host it gets them in their order; what it was given and never said it has comes again, under the same ids", [first, second]);
  W.D.took(ID, [first[0].id]); W.D.took(ID, [first[0].id]);
  ok(W.D.take(ID).messages.map((m) => m.text).join() === "two,three" && W.D.list()[0].unread === 1, "what it said it has doesn't, and saying it twice changes nothing");
  // (its answer to took was lost, then it connects again and says what it has)
  W.D.hello(ID, undefined, [first[1].id]);
  ok(W.D.take(ID).messages.map((m) => m.text).join() === "three" && W.held() === 1, "…also said as it connects again");
  W.M.stop();
}
{
  const W = world(), a = W.agent("tests"), out = W.agent("loner", [P2]); W.on.clear();
  ok(/There's no agent @sagebrush@outside in a project with you/.test(await W.send(out, "x")) && /no agent @nobody@outside/.test(await W.send(a, "x", "nobody@outside")) && !W.D.reachable(out).length, "an agent of another project can't write to it, nor sees it");
  ok(/credential/.test(await W.send(a, `ghp_${"a".repeat(36)}`)), "what looks like a credential isn't sent");
  await W.send(a, "#1 landed"); await W.send(a, "#2 landed"); await W.send(a, "#3 landed"); W.t += 1; for (let i = 0; i < 2; i++) { await W.send(a, "same"); W.D.took(ID, W.D.take(ID).messages.map((m) => m.id)); W.t += 21_000; }
  ok(/3 times in a row/.test(await W.send(a, "same")) && W.D.list()[0].unread === 5, "the guards are as between hosts: the third same one is refused, #1, #2, #3 landed aren't");
  let r = ""; for (let i = 0; i < PER_MINUTE + 1; i++) r = await W.send(a, `note ${i}`);
  ok(/more than 30 messages in a minute/.test(r), "…and so many a minute", r);
  W.M.stop();
}
// ================= what waits, when things change
{
  const W = world(), a = W.agent("tests"); W.on.clear();
  await W.send(a, "only for a minute", undefined, 1); await W.send(a, "for good"); W.t += 61_000;
  ok(W.D.take(ID).messages.map((m) => m.text).join() === "for good" && W.chats.notices(a).length === 1 && /The message from @tests to @sagebrush@outside wasn't delivered: its deadline passed\. It began: "only for a minute"/.test(W.chats.notices(a)[0]), "past its deadline: not given, and its sender's conversation says so", W.chats.notices(a));
  // (given, no answer, and its deadline passes: it may be there, so nothing is said until it's known)
  W.D.took(ID, W.D.take(ID).messages.map((m) => m.id)); await W.send(a, "given", undefined, 1); const g = W.D.take(ID).messages; W.t += 61_000; W.D.tidy();
  const quiet = W.chats.notices(a).length === 1; W.D.hello(ID, undefined, g.map((m) => m.id));
  ok(quiet && !W.held() && W.chats.notices(a).length === 1, "one it was given isn't called undelivered as its deadline passes: it had it");
  await W.send(a, "given too", undefined, 1); W.D.take(ID); W.t += 61_000; W.D.hello(ID, undefined, []); W.D.tidy();
  ok(W.chats.notices(a).length === 2 && !W.D.take(ID).messages.length, "…unless it says, as it connects again, that it hasn't", W.chats.notices(a));
  await W.send(a, "left the project"); W.M.setAgent(a, { tags: [P2] });
  ok(!W.D.take(ID).messages.length && /wasn't delivered: you aren't in a project with it any more/.test(W.chats.notices(a).at(-1)), "its sender left the project before it went: not given, and said");
  W.M.setAgent(a, { tags: [P] }); W.M.setPaused(true);
  ok(/^Held: the person paused/.test(await W.send(a, "while paused")) && !W.D.take(ID).messages.length, "the person paused messages: held, and not given");
  W.told.length = 0; W.M.setPaused(false);
  ok(W.told.join() === ID && W.D.take(ID).messages.length === 1, "…until they go on: then it's told");
  W.M.stop();
}
{
  const W = world(), a = W.agent("tests"); W.on.clear(); await W.send(a, "for the old computer"); await W.send(a, "and this"); W.D.take(ID);
  // (moved to another computer: a new key and id, under the same name)
  W.lets = [{ ...W.lets[0], key: "k2", id: ID2 }]; W.placed[ID] = ID2; W.M.hostsChanged();
  ok(!W.D.take(ID).messages.length && W.D.take(ID2).messages.map((m) => m.text).join() === "for the old computer,and this" && !W.chats.notices(a).length, "on another computer: what waited goes to the one in its place, in its order", W.chats.notices(a));
  W.D.took(ID2, [W.D.take(ID2).messages[0].id]); W.lets = []; W.M.hostsChanged();
  ok(W.chats.notices(a).length === 1 && /@sagebrush@outside may not have been delivered: the person doesn't let @sagebrush@outside in any more\. It began: "and this"/.test(W.chats.notices(a)[0]) && !W.held(), "ended: what waited is over, and said; it had been given out, so nobody can say that it didn't come", W.chats.notices(a));
  W.lets = [{ key: "k3", id: ID, name: "sagebrush", called: "sagebrush", computer: "c", on: true, projects: [P], until: W.t + 1000 }];
  await W.send(a, "before its last day"); W.t += 2000; const s = await W.send(a, "after it"); W.D.tidy();
  ok(/^Not sent: @sagebrush@outside was let in until 2030-/.test(s) && W.held() === 1 && W.D.reachable(a)[0].ended, "its last day has passed: nothing new is taken, and what waits stays, for the person can let it in for longer", s);
  W.M.stop();
}
{
  const W = world(), a = W.agent("tests"); W.on.clear();
  chmodSync(W.dir, 0o500); const s = await W.send(a, "no room"); chmodSync(W.dir, 0o700);
  ok(/^Not sent: it couldn't be held/.test(s) && !W.D.take(ID).messages.length, "it can't be written here: refused at once, never half kept", s);
  await W.send(a, "to be taken"); const l = W.D.take(ID).messages; chmodSync(W.dir, 0o500); let threw = false; try { W.D.took(ID, l.map((m) => m.id)); } catch { threw = true; } chmodSync(W.dir, 0o700);
  ok(threw && W.D.take(ID).messages.length === 1, "that it was taken can't be written: its program is told so, and says it again");
  W.M.stop();
}
{
  // (its program has it, that it does isn't heard, and the person ends its access: at that moment, while its sender waits)
  const W = world(), a = W.agent("tests"), inbox = []; W.auto = (id) => queueMicrotask(() => { inbox.push(...W.D.take(id).messages); W.lets = []; W.M.hostsChanged(); });
  const s = await W.send(a, "in flight");
  ok(inbox.length === 1 && s === "It may not have been delivered: the person doesn't let @sagebrush@outside in any more." && !W.chats.notices(a).length && !W.held(), "ended with a message on its way: its sender is told that it may not have come, not that it didn't", s);
  W.lets = [{ key: "k", id: ID, name: "sagebrush", called: "sagebrush", computer: "c", on: true, projects: [P] }]; W.auto = (id) => queueMicrotask(() => { W.D.take(id); W.D.leave(id); });
  const l = await W.send(a, "it leaves"); W.D.hello(ID, undefined, []); W.auto = () => { W.lets = []; W.M.hostsChanged(); };
  const never = await W.send(a, "never given");
  ok(l === "It may not have been delivered: it disconnected itself." && /^Not delivered: the person doesn't let/.test(never), "…so too where it disconnects itself; and one that never went wasn't delivered", [l, never]);
  W.M.stop();
}
// ================= to an agent here
{
  const W = world(), a = W.agent("tests"), b = W.agent("docs", [P], true), other = W.agent("secret", [P2]);
  const bring = (id, to, text, after) => W.D.receive(ID, { id, to, text, ...(after ? { after } : {}) });
  const r = bring("m1", "tests", "Please run the suite.");
  ok(r.state === "started" && r.turn === "runs" && W.chats.all.get(a).busy && W.chats.all.get(a).log[0].from === "sagebrush@outside" && W.chats.texts(a).join() === "Please run the suite.", "one from outside begins a turn by itself, as its sender's word", [r, W.chats.all.get(a).log]);
  ok(bring("m1", "tests", "Please run the suite.").state === "started" && W.chats.texts(a).length === 1, "brought twice, it's one");
  W.told.length = 0; W.chats.finish(a); W.D.happened(a); W.D.happened(a);
  ok(W.told.join() === ID && W.D.became(ID, { id: "m1", to: "tests" }).turn === "ended", "as its turn ends its sender is nudged, once, and hears how it ended");
  ok(bring("m2", "docs", "Later, please.").state === "queued" && W.chats.waiting(b).join() === "Later, please.", "to one that's busy: it waits in its queue");
  W.told.length = 0; W.D.happened(b); W.chats.stop(b);
  ok(W.told.join() === ID && W.D.became(ID, { id: "m2", to: "docs" }).state === "stopped" && bring("m2", "docs", "Later, please.").state === "stopped", "the person stops that agent: it never got to it, and its sender hears that");
  ok(bring("m3", "secret", "x").no === "agent" && bring("m4", "nobody", "x").no === "agent" && !W.chats.texts(other).length, "an agent of another project isn't there for it");
  ok(bring("m5", "tests", `ghp_${"a".repeat(36)}`).no === "credential" && bring("m6", "tests", " ").no === "message", "nor what looks like a credential, nor an empty one");
  ok(bring("m7", "tests", "second", "m6x").later === "order" && bring("m7", "tests", "second", "m1").state === "started", "one before it that's missing here goes first");
  W.chats.finish(a, "failed"); ok(W.D.became(ID, { id: "m7", to: "tests" }).turn === "failed", "a turn that failed is told as that");
  ok(W.D.agents(ID).map((x) => `${x.handle}:${x.busy}`).join() === "docs:false,tests:false" && W.D.agents(ID)[0].projects.join() === P, "it sees who is in its projects, and who is busy; nobody else", W.D.agents(ID));
  W.M.setAgent(a, { handle: "suites" });
  ok(W.D.became(ID, { id: "m1", to: "tests" }).state === "started" && bring("m8", "tests", "x").no === "agent" && bring("m8", "suites", "x").state === "started", "renamed: what it had is known still, and it's written to by its new name");
  W.M.setPaused(true); ok(bring("m9", "suites", "y").later === "paused", "messages paused: later"); W.M.setPaused(false);
  bring("r1", "suites", "again"); bring("r2", "suites", "again");
  ok(bring("r3", "suites", "again").no === "repeat", "the same a third time in a row: refused");
  let l; for (let i = 0; i < PER_MINUTE; i++) l = bring(`q${i}`, "suites", `text ${i}`); ok(l.later === "rate" && /more than 30 messages in a minute/.test(W.lines.join()), "too many in a minute: later, and the person is told", l);
  W.M.stop();
}
// ================= an answer says what it answers; and its key used from two places
{
  const W = world(), a = W.agent("tests"); W.on.clear();
  W.D.receive(ID, { id: "q1", to: "tests", text: "Is it green?" }); await W.send(a, "All green.");
  const re = W.D.take(ID).messages[0].re; W.chats.finish(a); await W.send(a, "By the way.");
  ok(re?.length === 1 && W.D.take(ID).messages[1].re === undefined, "what an agent writes in the turn that had its message is an answer to that", re);
  const t1 = W.D.hello(ID, undefined, []), lost = W.D.hello(ID, t1.ticket, []), t2 = W.D.hello(ID, t1.ticket, []);
  ok(!t1.twice && !lost.twice && !t2.twice, "connected again and again, also where the answer to a hello was lost: one place");
  const t3 = W.D.hello(ID, t2.ticket, []), copy = W.D.hello(ID, t1.ticket, []);
  ok(!t3.twice && copy.twice === W.t && W.D.list()[0].twice === W.t && /used from another place/.test(W.lines.join()), "a copy of its folder shows an old ticket: said, on this host and to the program");
  W.open(); ok(W.D.list()[0].twice === W.t, "…kept over a restart"); W.D.known(ID); ok(!W.D.list()[0].twice, "…until the person has seen it");
  const F = world(); F.lets = []; F.M.hostsChanged(); ok(!F.D.receive(ID, { id: "a", to: "tests", text: "x" }).state && !F.D.take(ID).messages.length, "one that isn't let in brings and gets nothing"); F.M.stop();
  W.M.stop();
}
done();
