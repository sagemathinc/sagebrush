// What's sent to a host that waits to update (docs/install.md, Upgrades; chats.ts `paused`): taken, kept on disk in its
// order, and begun once it has started again: the person's messages, another agent's, a wake. Once, whenever the host dies
// on the way; still there to be taken back; and the turns an update "now" cuts off go on after it, once, unless the person
// stopped them. With the real admin (release/admin.ts) in a whole host, its service being this file, and stand-in agents.
//   bun host/test/test-update-waits.mjs
// ci: checks.1 order=101 runner=bun
import "../../web/own-home.mjs";
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Chats } from "../src/chats/chats.ts";
import { startHost } from "../src/main.ts";
import { adminCall } from "../src/release/ask.ts";
import { exeOf, layout, linkVersion, markHealthy, startupCheck, switchTo } from "../src/release/upgrade.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("update-waits");
const home = tempHome("sbupw-"), STUBS = new URL("./stubs/", import.meta.url).pathname, nap = (ms) => new Promise((r) => setTimeout(r, ms));
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_REQUESTS = join(home, "requests.log");
process.env.STUB_HOLD = join(home, "hold");
process.env.STUB_OUT = join(home, "signed-out");
mkdirSync(join(home, "work"), { recursive: true });
// Hold Codex at startup (before the handoff) and Claude before its transcript. A process still
// starting as the update is cancelled can go on to take the next turn.
process.env.STUB_BEFORE_TAKE = join(home, "before-take");
const beforeTake = () => writeFileSync(process.env.STUB_BEFORE_TAKE, ""), allowTake = () => rmSync(process.env.STUB_BEFORE_TAKE, { force: true });
/** turns whose words say "hold on" run until they're let go */
const hold = () => writeFileSync(process.env.STUB_HOLD, "hold on"), letGo = () => rmSync(process.env.STUB_HOLD, { force: true });
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
/** every text an agent was given, in order */
const given = () => [...lines(process.env.STUB_REQUESTS).map((x) => x.text), ...lines(process.env.STUB_LOG).filter((x) => x.turnStart).map((x) => x.turnStart.text)];
const times = (words) => given().filter((t) => t.includes(words)).length;
const evs = (C, id) => C.get(id).after(0, 1e9), turns = (C, id) => evs(C, id).filter((e) => e.params.event?.type === "turn_started").length;
const receipts = (C, id, m) => evs(C, id).filter((e) => e.method === "chat.receipt" && e.params.id === m).map((e) => `${e.params.state}${e.params.reason ? `/${e.params.reason}` : ""}`).join();
const ends = (C, id) => evs(C, id).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event);
const waitFor = async (what, ready) => { if (!await until(ready, 15_000)) throw Error("timed out waiting for " + what); };
const PAUSED = "the host is restarting (upgrading to 0.1.4) once its running turns have ended: try again after that";
const GO_ON = "[after the host's update] Go on with what you were doing.";

/** Under keepers an update leaves Claude Code's turns alone: it's another agent's that it waits for and cuts off, and those
 *  of a host that hadn't keepers yet. */
const KEPT = !!globalThis.KEPT;
/** a whole host, whose service is this file */
const whole = (name) => {
  const dir = join(home, name), log = [];
  const put = (v) => { mkdirSync(dirname(exeOf(dir, v)), { recursive: true, mode: 0o700 }); writeFileSync(exeOf(dir, v), "#!/bin/sh\n"); chmodSync(exeOf(dir, v), 0o755); };
  put("0.1.3"); put("0.1.4"); switchTo(dir, "0.1.3");
  let H, port = 0, starts = 0;
  const boot = () => {
    const v = linkVersion(layout(dir).current);
    startupCheck(dir, v);
    H = startHost({ dir, name: "lab", home, work: join(home, "work"), port, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (l) => log.push(l), watches: { every: { pr: 3_600_000, repo: 3_600_000, tick: 3_600_000, batch: 20, read: 0 } },
      release: { version: v, keys: { active: "", recovery: "" }, channel: "dev", service: true, exit: () => { const h = H; setTimeout(() => { try { h.stop(); } catch {} boot(); }, 50); } } });
    port = H.transport.loopbackPort; starts++;
    markHealthy(dir, v);
  };
  boot();
  return { dir, get H() { return H; }, get port() { return port; }, get starts() { return starts; } };
};
// ================= one with everything that can come while it waits
await part("a whole host", async () => {
  const W = whole("host"), { dir, port, H: H0 } = W; let H = H0; const now = () => (H = W.H);
  try {
    const { client } = await pairedClient({ url: `ws://127.0.0.1:${port}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
    const [busy, idle, other, woken] = ["busy", "idle", "other", "woken"].map((t) => H.chats.create(t === "other" || KEPT && t !== "woken" ? "codex" : "claude", t).id);
    for (const [c, handle] of [[busy, "busy"], [idle, "idle"], [other, "other"]]) H.messages.setAgent(c, { handle, tags: ["landing"] });
    writeFileSync(join(home, "work", "w.log"), "");
    await H.tools.call(woken, "watch", { kind: "file", path: "w.log" });
    hold();
    H.chats.send(busy, { id: "b1", text: "hold on, the long one" });
    H.chats.send(idle, { id: "i0", text: "hold on, a short one" });
    await until(() => times("hold on, ") === 2);
    const asked = await adminCall(dir, "restart", { to: "0.1.4", when: "idle" }), st = await adminCall(dir, "status");
    ok(asked?.ok && asked.waiting === 2 && st.draining?.waiting === 2 && st.keeps === true, "an update, two turns running: it waits for them, and says how many, and that what's sent is kept", [asked, st]);
    // ---- the person's, to a chat whose turn ends meanwhile, and to one where none runs
    writeFileSync(process.env.STUB_HOLD, "hold on, the long");
    const send = async (conversation, id, text, more = {}) => { const r = await client.call("chat.send", { conversation, id, text, ...more }); return r.result?.state ?? r.error?.message; };
    const s1 = await send(idle, "i1", "first for idle"), s2 = await send(other, "o1", "first for other");
    ok(s1 === "queued" && s2 === "queued", "the person's messages while it waits are taken", [s1, s2]);
    await until(() => !H.chats.isRunning(idle), 10_000);
    ok(receipts(H.chats, other, "o1") === "queued/update", "…and said to wait for the update", receipts(H.chats, other, "o1"));
    // ---- another agent's
    const said = (await H.tools.call(other, "send_message", { to: "@idle", text: "second for idle, from an agent" })).text;
    ok(/^Delivered to @idle\. This host is about to update: it's read once that's done\. Don't send it again\.$/.test(said), "an agent's message is taken, and its sender told when it's read", said);
    ok((await send(idle, "i2", "third for idle")) === "queued" && (await send(idle, "i3", "taken back")) === "queued", "more of the person's behind it");
    ok((await client.call("chat.cancel", { conversation: idle, id: "i3" })).result?.state === "withdrawn", "one of them taken back while it waits");
    // ---- a wake
    appendFileSync(join(home, "work", "w.log"), "the build is green\n"); H.watches.tick(); await nap(80); H.watches.tick(); await nap(80);
    ok(H.watches.held().some((h) => h.chat === woken || h.conversation === woken) && turns(H.chats, woken) === 0, "a wake is kept", H.watches.held());
    // ---- guidance goes into the turn it's for
    ok((await send(busy, "b2", "this too", { steer: true })) === "delivered", "guidance for a turn that runs goes into it");
    ok(!H.chats.isRunning(idle) && turns(H.chats, idle) === 1 && turns(H.chats, other) === 0 && H.chats.isRunning(busy) && linkVersion(layout(dir).current) === "0.1.3", "a chat whose turn has ended begins no other; the one that runs goes on; nothing restarts yet", [turns(H.chats, idle), H.chats.isRunning(busy)]);
    ok((await adminCall(dir, "status")).draining?.waiting === 1, "…and it waits for one now");
    letGo();
    ok(await until(() => W.starts === 2, 10_000) && linkVersion(layout(dir).current) === "0.1.4", "the last turn over: it updates", W.starts); now();
    ok(await until(() => { H.watches.tick(); return ["first for idle", "second for idle", "third for idle", "first for other", "the build is green"].every((w) => times(w) === 1) && !H.chats.busy(); }, 15_000), "after it, each has begun", [["first for idle", "second for idle", "third for idle", "first for other", "the build is green"].map(times), H.watches.held()]);
    await nap(300);
    const mine = given().filter((t) => /for idle/.test(t)).join("\n");
    ok(/first for idle[^]*second for idle, from an agent[^]*third for idle/.test(mine) && ["first for idle", "second for idle", "third for idle", "first for other", "the build is green", "hold on, the long"].every((w) => times(w) === 1), "…once, in the order they came", ["first for idle", "second for idle", "third for idle", "first for other", "the build is green", "hold on, the long"].map(times));
    ok(times("taken back") === 0 && !given().some((t) => t.includes(GO_ON)), "…not the one taken back; and nothing goes on that wasn't cut off", given());
    client.ws?.close?.();
  } finally { letGo(); try { now().stop(); } catch {} }
});
// ================= under keepers: an update with Claude Code's turn running
if (globalThis.KEPT === "on") for (const when of ["idle", "now"]) await part(`a turn that goes on over an update (${when})`, async () => {
  const W = whole(`kept-${when}`), { dir } = W;
  try {
    const id = W.H.chats.create("claude", "long").id, words = `hold on, over the update, ${when}`; hold();
    W.H.chats.send(id, { id: "k1", text: words }); await until(() => times(words) === 1);
    const asked = await adminCall(dir, "restart", { to: "0.1.4", when }), n = given().length;
    ok(asked?.ok && asked.waiting === 0 && await until(() => W.starts === 2, 10_000) && linkVersion(layout(dir).current) === "0.1.4", "the update waits for none", [asked, W.starts]);
    const C = W.H.chats;
    ok(C.isRunning(id) && turns(C, id) === 1 && C.send(id, { id: "k2", text: "said to the new version", steer: true }) === "delivered", "…and there the turn runs, the same one, and takes a message", [C.isRunning(id), turns(C, id)]);
    letGo(); await until(() => !C.busy() && !C.isRunning(id), 15_000);
    ok(turns(C, id) === 1 && ends(C, id).length === 1 && ends(C, id)[0].outcome === "completed" && !ends(C, id)[0].ended && times(words) === 1 && times("said to the new version") === 1 && !given().slice(n).some((t) => t.includes(GO_ON) || t.includes("cut off")), "…to its own end, given nothing twice, and nothing is said of the update", [turns(C, id), ends(C, id), given().slice(n)]);
  } finally { letGo(); try { W.H.stop(); } catch {} }
});

// ================= the conversations alone: every moment the host can die at
const open = (dir, { keepers } = {}) => new Chats({
  dir, onEvent: () => {},
  claude: { ...(keepers === undefined ? {} : { keepers }), cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub" },
  codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [] },
  account: () => ({ id: "default", configDir: join(home, "accounts") }),
  contextNote: (_m, c) => `\n(shown: ${c.path})`,
});
let copies = 0;
/** What a host killed just now leaves. */
const killed = (dir) => { const to = `${dir}-k${++copies}`; cpSync(dir, to, { recursive: true }); return to; };
/** It starts on that folder, and everything there runs to its end. */
const started = async (dir) => { const C = open(dir); C.resume(); await nap(150); await until(() => !C.busy(), 15_000); await nap(150); return C; };

for (const agent of ["claude", "codex"]) await part(`the host dies on the way: ${agent}`, async () => {
  const dir = join(home, `die-${agent}`), C = open(dir), id = C.create(agent, "t").id;
  C.send(id, { id: "m0", text: `hello ${agent}` }); await until(() => !C.isRunning(id), 10_000);
  C.paused = PAUSED;
  const L = C.get(id), append = L.append;
  // (what's on disk as each line is about to be written, and just after)
  const at = {};
  L.append = function (method, p, ...r) { const k = `${method}${p.state ? `:${p.state}` : ""}`; at[`before ${k}`] ??= killed(dir); const v = append.call(this, method, p, ...r); at[`after ${k}`] ??= killed(dir); return v; };
  const state = C.send(id, { id: "m1", text: `${agent} waits` });
  L.append = append;
  ok(state === "queued" && ["before chat.message", "after chat.message", "before chat.receipt:queued", "after chat.receipt:queued"].every((k) => at[k]), "(a message while it waits, and the host's folder at each step)", [state, Object.keys(at)]);
  const again = async (k, sent) => {
    const n = times(`${agent} waits`), A = open(at[k]);
    A.resume();
    // (the page, having no answer, sends it again with its id)
    if (sent) A.send(id, { id: "m1", text: `${agent} waits` });
    await nap(200); await until(() => !A.busy(), 15_000); await nap(200);
    const now = times(`${agent} waits`) - n;
    A.stopAll();
    const B = await started(at[k]), later = times(`${agent} waits`) - n;
    B.stopAll();
    return [now, later];
  };
  ok((await again("before chat.message")).join() === "0,0", "killed before the message is on disk: the host has nothing of it (its page still does)");
  ok((await again("before chat.message", true)).join() === "1,1", "…sent again by the page: it runs, once");
  for (const k of ["after chat.message", "before chat.receipt:queued", "after chat.receipt:queued"]) { const r = await again(k, true); ok(r.join() === "1,1", `killed ${k}: it runs after the restart, once, also as the page sends it again and the host starts once more`, r); }
  // ---- it stands in its order with one more, then the host goes, and is killed as it starts them
  C.send(id, { id: "m2", text: `${agent} is next`, steer: true });
  ok(L.after(0, 1e9).filter((e) => e.method === "chat.receipt").map((e) => `${e.params.id}:${e.params.state}`).join() === "m1:queued,m2:queued", "a second one waits behind it, guidance or not, as no turn runs");
  C.stopAll();
  const D = open(dir); await nap(300);
  ok(!D.busy(), "started again, before it goes on: nothing has begun");
  const early = killed(dir);
  const first = given().length; D.resume(); const ran = killed(dir);
  await waitFor("both messages", () => !D.busy() && times(`${agent} is next`) > 0);
  const texts = given().slice(first).join("\n");
  ok(texts.indexOf(`${agent} waits`) >= 0 && texts.indexOf(`${agent} waits`) < texts.indexOf(`${agent} is next`), "both run, in their order", texts);
  D.stopAll();
  let n = times(`${agent} is next`);
  const E = await started(early); ok(times(`${agent} is next`) === n + 1, "killed after the restart, before they begin: they run at the next start, once", times(`${agent} is next`) - n); E.stopAll();
  n = times(`${agent} is next`);
  const F = await started(ran), more = times(`${agent} is next`) - n;
  ok(more <= 1 && evs(F, id).filter((e) => e.method === "chat.message" && e.params.id === "m2").length === 1, "killed just as they begin: never twice", more);
  F.stopAll();
  // ---- given up: what waited goes on now
  const G = open(dir);
  G.paused = PAUSED; G.send(id, { id: "m5", text: `${agent} after all` }); await nap(100);
  const before = times(`${agent} after all`); G.paused = null;
  ok(before === 0 && await until(() => times(`${agent} after all`) === 1 && !G.busy() && !G.isRunning(id), 10_000), "the update cancelled: what waited begins at once");
  // ---- an older version is put back: it may not run what waited, so nothing is taken
  G.refuses = true; G.paused = PAUSED;
  let why = ""; try { G.send(id, { id: "m6", text: "x" }); } catch (e) { why = e.message; }
  ok(why === PAUSED && !evs(G, id).some((e) => e.params.id === "m6"), "going back to an older version: a message is refused, and nothing of it kept", why);
  G.paused = null;
  ok(G.refuses === false && G.send(id, { id: "m6", text: `${agent} again` }) === "started", "…and taken again once that's given up");
  await until(() => !G.busy(), 10_000);
  // ---- a wait of days: still said to the agent
  G.paused = PAUSED; G.send(id, { id: "m7", text: `${agent} days later` }); G.stopAll();
  { const p = join(dir, id, "live.jsonl"); writeFileSync(p, readFileSync(p, "utf8").replace(/"t":(\d{13})/g, (_, t) => `"t":${Number(t) - 3 * 86_400_000}`)); }
  const Z = await started(dir);
  ok(times(`${agent} days later`) === 1, "an update that waited for days: what was sent at its start runs all the same", receipts(Z, id, "m7"));
  Z.stopAll();
});

for (const agent of ["claude", "codex"]) await part(`"now" cuts turns off, and they go on: ${agent}`, async () => {
  // (…the first host under keepers takes up what one without them cut off)
  const off = KEPT && agent === "claude" ? { keepers: false } : {}, dir = join(home, `now-${agent}`), C = open(dir, off), id = C.create(agent, "cut").id, stopped = C.create(agent, "stopped").id, behind = C.create(agent, "behind").id, late = C.create(agent, "late").id;
  const works = (c) => evs(C, c).some((e) => e.params.event?.type === "tool_call_started");
  for (const c of [id, stopped, behind, late]) C.send(c, { id: "w1", text: "hold until interrupted" });
  await until(() => [id, stopped, behind, late].every(works), 15_000);
  C.interrupt(stopped); await until(() => !C.isRunning(stopped), 10_000);
  C.send(behind, { id: "w2", text: `${agent} behind it` });
  C.paused = PAUSED; C.interruptAll();
  const noted = killed(dir);
  await until(() => !C.busy(), 10_000); await nap(200);
  ok(ends(C, id).at(-1).ended?.why === "upgrade" && ends(C, stopped).at(-1).ended?.by === "person" && turns(C, id) === 1, "the turns are cut off by the host; nothing begins", [ends(C, id).at(-1), ends(C, stopped).at(-1)]);
  C.interrupt(late, evs(C, late).findLast((e) => e.params.event?.type === "turn_finished").params.turn_id);
  C.stopAll();
  const went = () => given().filter((t) => t.includes(GO_ON)), n0 = went().length;
  const early = killed(dir), D = await started(dir);
  ok(went().length === n0 + 1 && /cut off because this host restarted for an upgrade\./.test(went().at(-1)) && /Check what the commands it cut off did, then go on\./.test(went().at(-1)), "after the update its agent goes on, told why it was cut off and to look at what its commands did", went().at(-1));
  ok(turns(D, id) === 2 && ends(D, id).at(-1).outcome === "completed" && evs(D, id).filter((e) => e.method === "chat.message" && e.params.author === "host").length === 1, "…in one turn, the host's words, not the person's", [turns(D, id), ends(D, id).at(-1)]);
  ok(turns(D, stopped) === 1 && turns(D, late) === 1, "one the person had stopped stays stopped, and so does one they stop once it's cut off", [turns(D, stopped), turns(D, late)]);
  ok(turns(D, behind) === 2 && times(`${agent} behind it`) === 1, "one with a message behind it: that begins its next turn, and nothing else does", [turns(D, behind), times(`${agent} behind it`)]);
  D.stopAll();
  const E = await started(dir); ok(turns(E, id) === 2 && turns(E, behind) === 2, "started once more: nothing goes on twice", [turns(E, id), turns(E, behind)]); E.stopAll();
  for (const [k, d] of [["as the turns were being ended", noted], ["after the update, before anything began", early]]) {
    const F = await started(d);
    ok(turns(F, id) === 2 && turns(F, stopped) === 1, `killed ${k}: it goes on at the next start, once`, [turns(F, id), turns(F, stopped)]);
    F.stopAll();
    const G = await started(d); ok(turns(G, id) === 2, "…and not at the one after", turns(G, id)); G.stopAll();
  }
  // ---- cut off before its agent did anything: the words it was for are given again with it
  const H = open(dir, off), fresh = H.create(agent, "early").id;
  beforeTake();
  H.send(fresh, { id: "f1", text: `${agent} barely begun` });
  await waitFor("the first turn", () => turns(H, fresh) === 1);
  H.paused = PAUSED; H.interruptAll(); await waitFor("the interruption", () => !H.busy());
  allowTake(); H.paused = null;
  ok(await until(() => turns(H, fresh) === 2 && !H.busy(), 15_000) && given().at(-1).includes(`${agent} barely begun`), "the update given up after it cut a turn off: that goes on at once; one that had done nothing yet is given its message again", given().at(-1));
  H.stopAll();
});

for (const agent of ["claude", "codex"]) await part(`another host's message, while an update waits: ${agent}`, async () => {
  const dir = join(home, `far-${agent}`), C = open(dir), id = C.create(agent, "t").id, from = "docs@studio";
  C.send(id, { id: "m0", text: "hello" }); await until(() => !C.isRunning(id), 10_000);
  const far = { id: "ap-1", text: `${agent} from afar`, from };
  // ---- the update given up: it goes on, and that host, asking what became of it, or sending it again, is told so
  C.paused = PAUSED;
  const s1 = C.send(id, far), b1 = C.became(id, "ap-1"); C.paused = null;
  await until(() => times(far.text) === 1 && !C.isRunning(id), 10_000);
  const b2 = C.became(id, "ap-1"), again = C.send(id, far); await until(() => !C.isRunning(id), 10_000); await nap(100);
  ok(s1 === "queued" && b1 === "queued" && b2 === "had" && again === "duplicate" && times(far.text) === 1, "the update given up: its agent is given it once, also as it's sent again", [s1, b1, b2, again, times(far.text)]);
  // ---- it keeps its place before what the person sent after it
  C.paused = PAUSED;
  const two = { id: "ap-2", text: `${agent} sent first`, from };
  C.send(id, two); C.send(id, { id: "m1", text: `${agent} sent second` });
  const early = killed(dir); C.stopAll();
  for (const [how, d] of [["stopped", dir], ["killed", early]]) {
    const n = given().length, D = open(d), r = D.send(id, two), was = D.became(id, "ap-2"); D.resume();
    await nap(150); await until(() => !D.isRunning(id), 15_000); await nap(150);
    const all = given().slice(n).join("\n"), at = [two.text, `${agent} sent second`].map((x) => all.indexOf(x));
    ok(r === "duplicate" && was === "queued" && at[0] >= 0 && at[0] < at[1] && all.split(two.text).length === 2 && !/dropped/.test(receipts(D, id, "ap-2")) && D.became(id, "ap-2") === "had", `the host ${how}, and it's sent again: it's there still, and both run, once, in the order they came`, [r, was, at, receipts(D, id, "ap-2")]);
    D.stopAll();
  }
});

// (not under keepers: nothing cuts Claude Code's turn off there but its own program's end)
for (const agent of ["claude", "codex"].filter((a) => a !== "claude" || !KEPT)) await part(`what goes on has what it had: ${agent}`, async () => {
  let dir = join(home, `has-${agent}`), C = open(dir);
  const cutNow = async (id, n) => {
    await waitFor("turn " + n, () => turns(C, id) === n);
    C.paused = PAUSED; C.interruptAll();
    await waitFor("the interruption", () => !C.busy());
  };
  const again = async (how) => { if (how !== "given up") { const to = how === "killed" ? killed(dir) : dir; C.stopAll(); C = await started(dir = to); } else { C.paused = null; await nap(150); await until(() => !C.busy(), 15_000); await nap(150); } return given().filter((t) => t.includes(GO_ON)).at(-1) ?? ""; };
  for (const how of ["stopped", "killed", "given up"]) {
    // ---- with the file that was open beside it
    const file = C.create(agent, "file").id;
    C.send(file, { id: "c1", text: `slower summarize this, ${how}`, context: { path: `${agent}-${how}.pdf` } });
    await cutNow(file, 1);
    let g = await again(how);
    ok(g.includes(`summarize this, ${how}`) && g.includes(`(shown: ${agent}-${how}.pdf)`) && turns(C, file) === 2, `cut off before it did anything, ${how}: given again with the file that was shown`, g);
    // ---- an answer to a question
    const asks = C.create(agent, "asks").id;
    C.ask(asks, [{ text: "Which one?" }]); C.answer(asks, "q1", { id: "a1", text: `slower page two, ${how}` });
    await cutNow(asks, 1); g = await again(how);
    ok(/answer to your question q1/.test(g) && g.includes(`page two, ${how}`) && C.openQuestions(asks).length === 0, `an answer, ${how}: given again, and its question isn't open any more`, [g, C.openQuestions(asks)]);
    // ---- the person had stopped the turn before it
    const stop = C.create(agent, "stop").id;
    C.send(stop, { id: "s1", text: "slower old work" }); await until(() => turns(C, stop) === 1, 10_000); C.interrupt(stop); await until(() => !C.busy(), 10_000);
    C.send(stop, { id: "s2", text: `slower new request, ${how}` }); await cutNow(stop, 2);
    const cuts = ends(C, stop).map((e) => e.ended?.why).join(); g = await again(how);
    ok(cuts === "stopped,upgrade" && turns(C, stop) === 3 && g.includes(`new request, ${how}`) && !g.includes("old work") && /the person stopped (your last|an earlier) turn/.test(g) && !/hasn't written since/.test(g), `the person's Stop of the turn before, ${how}: only the new request goes on, and it's told of that Stop`, [cuts, turns(C, stop), g]);
    C.send(stop, { id: "s3", text: "and then?" }); await until(() => turns(C, stop) === 4 && !C.busy(), 10_000);
    ok(!/the person stopped/.test(given().at(-1)), "…once: they have written since", given().at(-1));
  }
  // ---- an answer whose question the person closed meanwhile isn't given again
  const closed = C.create(agent, "closed").id;
  C.ask(closed, [{ text: "Which one?" }]); C.answer(closed, "q1", { id: "a2", text: "slower never mind" });
  await cutNow(closed, 1); C.dismiss(closed, "q1"); await again("stopped");
  ok(turns(C, closed) === 1 && C.openQuestions(closed).length === 0, "an answer to a question closed since: nothing goes on", [turns(C, closed), given().at(-1)]);
  // ---- the same words with another file, while its agent wasn't signed in and an update waited
  for (const [said, more] of [[false, false], [false, true], [true, true]]) {
  writeFileSync(process.env.STUB_OUT, "");
  const out = C.create(agent, "out").id, doc = (x) => ({ path: `${agent}-doc-${x}-${said}-${more}.pdf` });
  C.send(out, { id: "d1", text: "summarize this file", context: doc("a") }); await until(() => !C.busy(), 10_000);
  C.paused = PAUSED;
  C.send(out, { id: "d2", text: "summarize this file", context: doc("b") }); if (more) C.send(out, { id: "d3", text: "summarize this file", context: doc("a") });
  rmSync(process.env.STUB_OUT); if (said) C.signedIn(agent); const n = given().length; await again("stopped");
  const all = given().slice(n).join("\n"), shown = ["a", "b"].map((x) => all.split(`(shown: ${doc(x).path})`).length - 1);
  ok(shown.join() === "1,1" && /said_again/.test(receipts(C, out, "d1")) === more && !/dropped/.test(receipts(C, out, "d2")), `the same words with two files, signed in ${said ? "before" : "as"} the host starts: both are given, each once${more ? "; the same with the same file is said again" : ""}`, [shown, ["d1", "d2", "d3"].map((x) => receipts(C, out, x))]);
  }
  // turn_started precedes delivery. Keep these processes from ever taking the message, even if the test
  // pauses before the cut. Only the turn after the last cut may take it.
  const restart = () => { allowTake(); C = open(dir); C.resume(); };
  const finished = (id, n) => waitFor("turn " + n + " to finish", () => turns(C, id) === n && ends(C, id).at(-1)?.outcome === "completed" && !C.busy());
  // Codex starts the turn before waiting for its process. Interrupt there, before either handoff.
  if (agent === "codex") {
    beforeTake();
    const id = C.create(agent, "two updates").id, words = "read this after two updates", file = "two-updates.pdf";
    C.send(id, { id: "twice", text: words, context: { path: file } });
    await cutNow(id, 1);
    C.stopAll(); C = open(dir); C.resume();
    await cutNow(id, 2);
    const dropped = evs(C, id).some((e) => e.method === "chat.receipt" && e.params.state === "dropped" && e.params.reason === "restart");
    const unstopped = killed(dir), stop = C.interrupt(id);
    C.stopAll(); restart();
    ok(stop && turns(C, id) === 2 && !times(words), "Stop just after that second cut still stops the original turn", [stop, turns(C, id), times(words)]);
    const n = given().length;
    C.stopAll(); dir = unstopped; restart(); await finished(id, 3);
    const requests = given().slice(n).filter((t) => t.includes(words));
    ok(dropped && turns(C, id) === 3 && requests.length === 1 && requests[0].includes(`(shown: ${file})`), "a second update before the agent got the first turn's message: it goes on with the message and its file once", [turns(C, id), requests]);
  }
  // ---- the host dies as the turn that goes on begins, before its agent is given anything
  {
    beforeTake();
    const twice = C.create(agent, "twice").id, words = "read this twice";
    C.send(twice, { id: "t0", text: "before that" }); await waitFor("the first turn", () => turns(C, twice) === 1);
    C.interrupt(twice); await waitFor("Stop", () => !C.busy());
    C.send(twice, { id: "t1", text: words, context: { path: `twice-${agent}.pdf` } }); await cutNow(twice, 2);
    C.stopAll(); C = open(dir); let at = "";
    const L = C.get(twice), append = L.append;
    L.append = function (...a) { const r = append.apply(this, a); if (a[1].event?.type === "turn_started") at ||= killed(dir); return r; };
    C.resume(); await waitFor("the continuation", () => at); C.stopAll();
    const n = given().length; dir = at; restart(); await finished(twice, 4); const g = given().slice(n).join("\n---\n");
    ok(turns(C, twice) === 4 && g.split(words).length === 2 && g.includes(`(shown: twice-${agent}.pdf)`) && !/hasn't written since\. Don't/.test(g), "the host dies as the turn that goes on begins, its agent given nothing yet: it goes on at the next start, once, with all of it", [turns(C, twice), g]);
  }
  // ---- an answer given again by a turn that fails, as its agent isn't signed in: its question is open again, and what the person
  //  does about that counts
  for (const then of ["another answer", "the same answer", "closed", "signed in"]) {
    beforeTake();
    const q = C.create(agent, "again").id, A = `draft A, then ${then}`, B = `draft B, then ${then}`, doc = `draft-${agent}-${then.replaceAll(" ", "-")}.pdf`;
    C.ask(q, [{ text: "Which draft?" }]); C.answer(q, "q1", { id: "a1", text: A, context: { path: doc } }); await cutNow(q, 1);
    C.stopAll(); writeFileSync(process.env.STUB_OUT, ""); restart();
    await waitFor("the failed turn and its question", () => !C.busy() && ends(C, q).at(-1)?.outcome === "error" && C.openQuestions(q).length === 1 &&
      evs(C, q).some(({ params: { event } }) => event?.code === "host_not_signed_in" && event.waits));
    const open1 = C.openQuestions(q).length, n = given().length;
    C.stopAll(); restart(); rmSync(process.env.STUB_OUT);
    if (then === "another answer") C.answer(q, "q1", { id: "a2", text: B }); else if (then === "the same answer") C.answer(q, "q1", { id: "a1", text: A, context: { path: doc } }); else { if (then === "closed") C.dismiss(q, "q1"); C.signedIn(agent); }
    if (then !== "closed") await finished(q, 3);
    const all = given().slice(n).join("\n"), at = [A, B, `(shown: ${doc})`].map((x) => all.split(x).length - 1).join();
    ok(open1 === 1 && !C.busy() && turns(C, q) === (then === "closed" ? 2 : 3) && at === { "another answer": "0,1,0", "the same answer": "1,0,1", closed: "0,0,0", "signed in": "1,0,1" }[then] && C.openQuestions(q).length === 0, `an answer whose turn went on and failed, and the host started again; then ${then}: ${{ "another answer": "only that one goes", "the same answer": "it goes once", closed: "nothing goes", "signed in": "it goes, with the file that was shown" }[then]}`, [open1, at, C.openQuestions(q)]);
  }
  // ---- the same answer, sent again with its id while the update still waits
  for (const how of ["stopped", "killed", "given up"]) {
    beforeTake();
    const q = C.create(agent, "resent").id, A = `sent twice, ${how}`;
    C.ask(q, [{ text: "Which one now?" }]); C.answer(q, "q1", { id: "r1", text: A }); await cutNow(q, 1);
    const n = given().length, r = C.answer(q, "q1", { id: "r1", text: A });
    if (how === "given up") { allowTake(); C.paused = null; }
    else { if (how === "killed") dir = killed(dir); C.stopAll(); restart(); }
    await finished(q, 2);
    const got = given().slice(n).filter((t) => t.includes(A)).length;
    ok(r === "queued" && got === 1 && turns(C, q) === 2 && C.openQuestions(q).length === 0, `the same answer sent again with its id while the update waits, ${how}: it goes once after that`, [r, got, turns(C, q)]);
  }
  C.stopAll();
});
done();
