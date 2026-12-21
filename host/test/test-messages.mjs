// Messages between agents on one host (P6, part 2), on the assembled host: handles and tags (the person's), who may
// write to whom, delivery into the other conversation as that agent's quoted message (never the person's), the guards
// (repeats, rates, credentials, retries), the person's pause (held, resumed, discarded past a deadline), handoffs in
// memory, and the gardener.
//   bun host/test/test-messages.mjs
// ci: checks.1 order=61 runner=bun
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { gardener } from "../src/memory/gardener.ts";
import { openMessages, PER_MINUTE, REPEATS } from "../src/messages/messages.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("messages");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
chmodSync(join(STUBS, "gh"), 0o755);
process.env.STUB_LOG = join(home, "stub.log");
process.env.GH_STUB_LOG = join(home, "gh.log");
process.env.PATH = `${STUBS}:${process.env.PATH}`;

const H = startHost({ dir: join(home, "state"), name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
try {
  const p = H.pairingLink();
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: p.code });
  const mk = async (title) => (await client.call("chat.create", { agent: "claude", title })).result.conversation.id;
  const [a, b, c] = [await mk("docs"), await mk("tests"), await mk("loner")];
  const tool = (chat, name, args) => H.tools.call(chat, name, args);

  // ---- handles and tags: the person's
  ok(/no handle/.test((await tool(a, "send_message", { to: "x", text: "hi" })).text), "no handle: it can't send");
  ok((await client.call("messages.set", { conversation: a, handle: "lite-docs", tags: ["landing"] })).result?.agent?.handle === "lite-docs", "messages.set: a handle and tags, from a paired device");
  ok((await client.call("messages.set", { conversation: b, handle: "@Lite-Tests", tags: ["landing", "qa"] })).result?.agent?.handle === "lite-tests", "…a handle given with @ and capitals is kept plain");
  await client.call("messages.set", { conversation: c, handle: "lone-wolf", tags: ["solo"] });
  ok((await client.call("messages.set", { conversation: c, handle: "lite-docs" })).error?.code === -32602, "a handle taken on this host: refused");
  ok((await client.call("messages.set", { conversation: a, handle: "renamed" })).error?.code === -32602, "a handle never changes once set");
  ok((await client.call("messages.set", { conversation: a, tags: ["Bad Tag"] })).error?.code === -32602 && (await client.call("messages.set", { conversation: a, handle: "-x" })).error?.code === -32602, "tags and handles: checked");
  ok((await client.call("messages.set", { conversation: a, handle: "lite-docs", from: "x" })).error?.code === -32602, "a field the verb doesn't take: refused");
  const la = await tool(a, "list_agents", {});
  ok(/You are @lite-docs/.test(la.text) && la.text.includes("@lite-tests") && !la.text.includes("lone-wolf"), "list_agents: who shares a tag, never the others", la.text);

  // ---- sending
  ok(/share no tag/.test((await tool(a, "send_message", { to: "@lone-wolf", text: "hello" })).text), "no shared tag: not sent");
  ok(/no agent @nobody/.test((await tool(a, "send_message", { to: "nobody", text: "hello" })).text) && /That's you/.test((await tool(a, "send_message", { to: "lite-docs", text: "x" })).text), "an unknown handle, or itself: not sent");
  ok(/credential/.test((await tool(a, "send_message", { to: "lite-tests", text: "use ghp_" + "a".repeat(36) })).text), "what looks like a credential: never sent");
  const creds = ["sk-or-v1-" + "ab-cd_EF".repeat(4), "sbr_" + "x".repeat(24), "Authorization: Bearer " + "a1.b2-c3".repeat(4), H.endpoint.tokenFor(a)];
  const sentCreds = await Promise.all(creds.map((k) => tool(a, "send_message", { to: "lite-tests", text: `here you go: ${k} ok` })));
  ok(sentCreds.every((r) => /credential/.test(r.text)), "an OpenRouter key (with dashes), a relay sbr_ token, a Bearer token, and the host's own tool token (by value): never sent", sentCreds.map((r) => r.text.slice(0, 40)));
  const s1 = await tool(a, "send_message", { to: "lite-tests", text: "Please run the quokka suite\nand tell me." });
  ok(/Delivered to @lite-tests/.test(s1.text), "delivered to an agent sharing a tag", s1.text);
  ok(await until(() => client.notes.some((n) => n.method === "chat.event" && n.params.event.params.conversation === b && n.params.event.method === "chat.message" && n.params.event.params.author === "agent" && n.params.event.params.from === "lite-docs"), 10_000), "…logged in its conversation as that agent's message, never the person's");
  const replyB = () => client.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === b && typeof n.params.event.params.event?.text === "string" && n.params.event.params.event.text.startsWith("stub reply")).map((n) => n.params.event.params.event.text);
  ok(await until(() => replyB().length >= 1, 15_000) && /\[A message from @lite-docs, another of the person's agents \(quoted/.test(replyB()[0]) && /\n> and tell me\./.test(replyB()[0]), "…its agent is given it framed as quoted material from @lite-docs, line by line", replyB()[0]?.slice(0, 200));
  ok(/already/.test((await tool(a, "send_message", { to: "lite-tests", text: "Please run the quokka suite\nand tell me." })).text), "the same send retried within 20 s: sent once");
  // (the third near-identical message in a row)
  await tool(a, "send_message", { to: "lite-tests", text: "status 1?" });
  await new Promise((r) => setTimeout(r, 21_000));
  await tool(a, "send_message", { to: "lite-tests", text: "status 2?" });
  const third = await tool(a, "send_message", { to: "lite-tests", text: "status 3?" });
  ok(new RegExp(`same message to @lite-tests ${REPEATS} times in a row`).test(third.text), "the same message (numbers aside) a third time in a row: refused", third.text);

  // ---- the person's pause
  await client.call("messages.pause", { paused: true });
  const held = await tool(a, "send_message", { to: "lite-tests", text: "while paused", within_minutes: 60 });
  const late = await tool(a, "send_message", { to: "lite-tests", text: "only if quick", within_minutes: 0.0001 });
  ok(/^Held/.test(held.text) && /^Held/.test(late.text) && (await client.call("messages.list", {})).result.held.length === 2, "paused: held and listed", held.text);
  await new Promise((r) => setTimeout(r, 50));
  const resumed = await client.call("messages.pause", { paused: false });
  ok(resumed.result?.delivered === 1 && resumed.result?.discarded === 1 && (await client.call("messages.list", {})).result.held.length === 0, "resumed: the held message delivered, the one past its deadline discarded (never late)", resumed.result);
  ok(JSON.parse(readFileSync(join(home, "state", "messages", "agents.json"), "utf8")).v === 1, "kept in a versioned state file");

  // ---- the rate guard
  let last;
  for (let i = 0; i <= PER_MINUTE; i++) last = await tool(b, "send_message", { to: "lite-docs", text: `distinct note ${"abcdefghijklmnopqrstuvwxyz"[i % 26]}${i}` });
  ok(/more than 30 messages in a minute/.test(last.text) && /person has been told/.test(last.text), `past ${PER_MINUTE} a minute: stopped, and the person told`, last.text);
  await tool(b, "send_message", { to: "lite-docs", text: "one more after the stop" });
  const notices = (await client.call("chat.events", { conversation: b, after: 0 })).result.events.filter((e) => e.method === "chat.notice");
  ok(notices.length === 1 && /were stopped: more than 30 messages in a minute/.test(notices[0].params.text), "…the person is told in the sender's conversation (a notice, never given to the agent), once per window", notices);

  // ---- handoffs in memory
  ok(/share no tag|no handle/.test((await tool(c, "memory_write", { kind: "handoff", to: "lite-tests", description: "from the loner" })).text), "a handoff to an agent it shares no tag with: refused (the same rule as a message)");
  const hw = await tool(a, "memory_write", { kind: "handoff", to: "@lite-tests", description: "Finish the quokka rerun", body: "it's half done" });
  const hid = /Kept as (\S+?) /.exec(hw.text)?.[1];
  ok(hid && H.memory.get(hid)?.to === "lite-tests", "a handoff for an agent by its handle", hw.text);
  ok((await tool(a, "memory_write", { kind: "handoff", to: "nobody-here", description: "x" })).isError, "a handoff for a handle that doesn't exist: refused");
  const turnFor = H.memory.forTurn(b, "anything at all", H.memory.scopesFor(), { handle: "lite-tests" });
  ok(turnFor.includes("HANDOFF for you") && turnFor.includes(hid) && turnFor.includes("from @lite-docs"), "the handoff reaches its agent with its next message, first, saying who it's from", turnFor);
  ok(!(await tool(c, "memory_search", { query: "quokka rerun" })).text.includes(hid) && (await tool(c, "memory_read", { id: hid })).isError, "an agent it isn't for (or from) doesn't find or read it");
  ok(!H.memory.forTurn(c, "finish the quokka rerun", H.memory.scopesFor(), { handle: "lone-wolf" }).includes("HANDOFF for you"), "another agent isn't told it's for them");
  ok((await tool(c, "memory_archive", { id: hid })).isError && !(await tool(b, "memory_archive", { id: hid })).isError, "the agent it's for archives it when done; others can't");

  // ---- removing a conversation retires its handle
  await client.call("chat.remove", { conversation: c });
  ok(!(await client.call("messages.list", {})).result.agents.some((x) => x.handle === "lone-wolf"), "a removed conversation's handle is gone from the list");
  const d = await mk("newcomer");
  ok((await client.call("messages.set", { conversation: d, handle: "lone-wolf", tags: ["solo"] })).error?.code === -32602, "…and never given again (nothing meant for the old agent reaches a new one)");
} finally {
  H.stop();
}

// ---- held messages, on their own (a stand-in for the conversations)
{
  const sent = [];
  let fail = false;
  const chats = { get: (c) => ({ meta: { title: c } }), send: (c, m) => { if (fail) throw new Error("not started"); sent.push([c, m.text]); return "started"; } };
  const conv = (x) => x.repeat(16);
  const M = openMessages({ dir: join(home, "hm"), chats, retryMs: 50 });
  M.setAgent(conv("a"), { handle: "alpha", tags: ["t"] });
  M.setAgent(conv("b"), { handle: "beta", tags: ["t"] });
  M.setPaused(true);
  M.send(conv("a"), "beta", "secret plan");
  M.setAgent(conv("b"), { tags: ["other"] });
  const r = M.setPaused(false);
  ok(r.delivered === 0 && r.discarded === 1 && sent.length === 0, "held, then the tags changed so they no longer share one: discarded on resume, not delivered", r);
  M.setAgent(conv("b"), { tags: ["t"] });
  M.setPaused(true);
  M.send(conv("a"), "beta", "ping now", 0.0001);
  await new Promise((x) => setTimeout(x, 20));
  M.setPaused(false);
  ok(/^Delivered/.test(M.send(conv("a"), "beta", "ping now")), "a message discarded at its deadline can be sent again (not 'already held')");
  fail = true;
  for (let i = 0; i < 2; i++) M.send(conv("a"), "beta", "run tests");
  fail = false;
  ok(/^Delivered/.test(M.send(conv("a"), "beta", "run tests")), "sends that failed don't count toward the repeat guard");
  M.setPaused(true);
  M.send(conv("a"), "beta", "later please");
  fail = true;
  M.setPaused(false);
  ok(M.held().length === 1, "a held message whose delivery fails on resume is kept");
  fail = false;
  await new Promise((x) => setTimeout(x, 200));
  ok(M.held().length === 0 && sent.some(([, t]) => /later please/.test(t)), "…and delivered on the next try, without the person pausing again");
  M.setPaused(true);
  M.send(conv("a"), "beta", "for the old beta only");
  M.forget(conv("b"));
  ok(M.held().length === 0, "a removed conversation: what's held to it is discarded");
  M.stop();
}

// ---- Codex round 1 (each row its finding's witness)
{
  const { openMemory } = await import("../src/memory/store.ts");
  const { Checker } = await import("../src/checks/checks.ts");
  const { mkdirSync, writeFileSync, rmSync, readFileSync: rf } = await import("node:fs");
  const conv = (x) => x.repeat(16);
  let t = 1_900_000_000_000;
  const now = () => t;
  // (a stand-in for the conversations: send returns what the test says; isQueued as told)
  const mkChats = (o = {}) => ({ sent: [], queued: new Set(), get: (c) => (o.gone?.includes(c) ? null : { meta: { title: c } }), send(c, m) { if (o.onSend) o.onSend(); this.sent.push([c, m.id, m.text]); if (o.queue) { this.queued.add(m.id); return "queued"; } return "started"; }, isQueued(c, id) { return this.queued.has(id); } });
  const A1 = conv("a"), B1 = conv("b");
  const pair = (dir, chats, extra = {}) => { const M = openMessages({ dir: join(home, dir), chats, now, retryMs: 3_600_000, ...extra }); M.setAgent(A1, { handle: "alpha", tags: ["t"] }); M.setAgent(B1, { handle: "beta", tags: ["t"] }); return M; };

  // 1, 2, 3: handoffs
  const MM = openMemory({ dir: join(home, "cx-mem"), host: "lite", handleExists: () => true, mayHandOff: () => true });
  const h1 = MM.write({ kind: "handoff", to: "beta", description: "Pinned handoff body here", pinned: true }, { by: "person" }).note;
  ok(!MM.standing(new Set(["global", "host"])).includes(h1.id), "1: a pinned handoff never goes into every agent's standing instructions");
  const h2 = MM.write({ kind: "handoff", to: "beta", description: "From alpha" }, { by: "agent", conversation: A1, handle: "alpha" }).note;
  ok(!MM.change(h2.id, { archived: true }, { by: "agent", conversation: A1, handle: "alpha" }).ok && MM.change(h2.id, { archived: true }, { by: "agent", conversation: B1, handle: "beta" }).ok, "2: its writer can't archive a handoff (it can't vanish before delivery); its recipient can");
  const h3 = MM.write({ kind: "handoff", to: "beta", scope: "group:lab", description: "Lab handoff" }, { by: "agent", conversation: A1, handle: "alpha" }).note;
  const lab = MM.scopesFor(["lab"]);
  ok(MM.search("lab handoff", lab, { viewer: { conversation: B1, handle: "beta" } }).some((x) => x.n.id === h3.id) && MM.forTurn(B1, "x", lab, { handle: "beta" }).includes(h3.id), "3: a handoff in a group both share: its recipient finds it and gets it (scopes from the conversation's tags)");
  // 4: a turn that didn't start
  const h4 = MM.write({ kind: "handoff", to: "gamma", description: "Gamma's job" }, { by: "person" }).note;
  const g = conv("c");
  ok(MM.forTurn(g, "x", lab, { handle: "gamma" }).includes(h4.id), "4: the handoff is given to a turn…");
  MM.startedTurn(g, false);
  ok(MM.forTurn(g, "x", lab, { handle: "gamma" }).includes(h4.id), "…that turn didn't start: given again to the next one");
  MM.startedTurn(g, true);
  ok(!MM.forTurn(g, "x", lab, { handle: "gamma" }).includes(h4.id), "…once a turn started with it: not again");

  // 5, 8: held duplicates
  const c5 = mkChats();
  let M5 = pair("cx5", c5);
  M5.setPaused(true);
  M5.send(A1, "beta", "same thing");
  t += 121_000;
  ok(/already held/.test(M5.send(A1, "beta", "same thing")), "5: the same message sent again 121 s later while held: held once");
  M5.stop(); M5 = openMessages({ dir: join(home, "cx5"), chats: c5, now, retryMs: 3_600_000 });
  ok(/already held/.test(M5.send(A1, "beta", "same thing")), "…and after a restart");
  ok(M5.setPaused(false).delivered === 1 && c5.sent.length === 1, "…delivered once on resume");
  M5.setPaused(true);
  M5.send(A1, "beta", "short-lived", 1);
  t += 61_000;
  ok(/^Held/.test(M5.send(A1, "beta", "short-lived", 60)), "8: a held message past its deadline, sent again with a new one: held again (it replaces it)");
  const r8 = M5.setPaused(false);
  ok(r8.delivered === 1 && c5.sent.filter((x) => x[2] === "short-lived").length === 1, "…delivered once", r8);
  M5.stop();

  // 6: dropped from the queue
  const c6 = mkChats({ queue: true });
  const M6 = pair("cx6", c6);
  ok(/^Delivered/.test(M6.send(A1, "beta", "please rebuild")), "6: sent to a busy recipient (queued)…");
  ok(/already waits/.test(M6.send(A1, "beta", "please rebuild")), "…the same again while it waits: once");
  c6.queued.clear(); // (Stop dropped it)
  ok(/^Delivered/.test(M6.send(A1, "beta", "please rebuild")) && c6.sent.length === 2, "…dropped by Stop, then sent again: delivered (not 'already delivered')");
  M6.stop();

  // 7: deadlines as each is reached
  const c7 = mkChats({ onSend: () => { t += 250; } });
  const M7 = pair("cx7", c7);
  M7.setPaused(true);
  M7.send(A1, "beta", "first, no deadline");
  M7.send(A1, "beta", "second, almost due", 0.002);
  const r7 = M7.setPaused(false);
  ok(r7.delivered === 1 && r7.discarded === 1 && !c7.sent.some((x) => x[2].startsWith("second")), "7: a deadline that passes while the one before is delivered: discarded", r7);
  M7.stop();

  // 9: deadlines out of range
  const M9 = pair("cx9", mkChats());
  ok(/within_minutes/.test(M9.send(A1, "beta", "x", 14_400)) && /within_minutes/.test(M9.send(A1, "beta", "y", 0)) && /within_minutes/.test(M9.send(A1, "beta", "z", -5)), "9: a deadline past 7 days, 0 or negative: refused, never silently changed");
  M9.stop();

  // 10, 11, 12: limits and notices
  const alerts = [];
  const c10 = mkChats();
  let M10 = pair("cx10", c10, { alert: (c, text) => alerts.push(text) });
  let r10;
  for (let i = 0; i < 251; i++) { r10 = M10.send(A1, "beta", `note ${i} ${"x".repeat(i % 7)}`); t += 3000; }
  ok(/more than 250 messages to @beta in a day/.test(r10) && alerts.some((x) => /250 messages/.test(x)), "10: the 251st message to the same agent in a day: refused, and the person told", r10);
  M10.stop(); M10 = openMessages({ dir: join(home, "cx10"), chats: c10, now, retryMs: 3_600_000 });
  ok(/more than 250 messages/.test(M10.send(A1, "beta", "after a restart")), "11: the limits outlive a restart");
  M10.stop();
  const al12 = [];
  const M12 = pair("cx12", mkChats(), { alert: (c, text) => al12.push(text) });
  M12.send(A1, "beta", "status 1"); M12.send(A1, "beta", "status 2");
  ok(/3 times in a row/.test(M12.send(A1, "beta", "status 3")) && al12.some((x) => /3 times in a row/.test(x)), "12: a refused repeat tells the person too", al12);
  M12.stop();

  // 13, 14: retired handles, a removal while down
  const d13 = join(home, "cx13");
  mkdirSync(d13, { recursive: true });
  const retired = Array.from({ length: 10_001 }, (_, i) => `old-${i}`);
  writeFileSync(join(d13, "agents.json"), JSON.stringify({ v: 1, data: { agents: {}, paused: false, held: [], retired } }));
  const M13 = openMessages({ dir: d13, chats: mkChats(), now });
  ok(!M13.setAgent(A1, { handle: "old-0", tags: [] }).ok, "13: the oldest of 10,001 retired handles is still never given again");
  M13.stop();
  const d14 = join(home, "cx14");
  mkdirSync(d14, { recursive: true });
  writeFileSync(join(d14, "agents.json"), JSON.stringify({ v: 1, data: { agents: { [A1]: { handle: "alpha", tags: ["t"] }, [B1]: { handle: "beta", tags: ["t"] } }, paused: true, held: [{ id: "am-1", from: "alpha", to: "beta", text: "from a removed sender", at: t, fromConversation: A1, toConversation: B1 }], retired: [] } }));
  const c14 = mkChats({ gone: [A1] });
  const M14 = openMessages({ dir: d14, chats: c14, now });
  ok(M14.setPaused(false).delivered === 0 && c14.sent.length === 0 && M14.directory().every((x) => x.handle !== "alpha"), "14: a sender removed while the host was down: its held message discarded, its handle retired");
  M14.stop();

  // 15, 16, 17: the gardener
  const { gardener: gd } = await import("../src/memory/gardener.ts");
  const MG = openMemory({ dir: join(home, "cx-g"), host: "lite", now });
  const A = { by: "agent", conversation: A1 };
  const t1 = MG.write({ kind: "task", description: "Same text", pr: { repo: "a/b", number: 5 } }, A).note;
  const t2 = MG.write({ kind: "task", description: "Same text, other PR", pr: { repo: "a/b", number: 6 } }, { by: "agent", conversation: B1 }).note;
  MG.edit(t2.id, { description: "Same text" });
  const l1 = MG.write({ kind: "lesson", description: "Same lesson", triggers: ["one"] }, A).note;
  const l2 = MG.write({ kind: "lesson", description: "Same lesson, other trigger", triggers: ["two"] }, { by: "agent", conversation: B1 }).note;
  MG.edit(l2.id, { description: "Same lesson" });
  const C = new Checker({ resolvePath: () => null, inside: () => false, gh: () => join(STUBS, "gh") });
  await gd({ mem: MG, checker: C, now }).run();
  ok(!MG.get(t1.id).archived && !MG.get(t2.id).archived && !MG.get(l1.id).archived && !MG.get(l2.id).archived, "15: notes with the same words but another PR or other triggers aren't duplicates");
  const done1 = MG.write({ kind: "task", description: "Done task", pr: { repo: "a/b", number: 93 } }, A).note;
  await gd({ mem: MG, checker: C, now, graceMs: 1000 }).run();
  const e16 = MG.changes().find((e) => e.action === "garden" && e.changes[0].id === done1.id);
  MG.undo(e16.id);
  rmSync(join(home, "cx-g", "changes.json"));
  const MG2 = openMemory({ dir: join(home, "cx-g"), host: "lite", now });
  await gd({ mem: MG2, checker: C, now, graceMs: 1000 }).run();
  ok(!MG2.get(done1.id).archived, "16: what the person undid stays undone after the change log is rotated or lost");
  let release;
  const slow = { runAll: (cs) => new Promise((r) => { release = () => C.runAll(cs).then(r); }) };
  const MS = openMemory({ dir: join(home, "cx-s"), host: "lite", now });
  const ts = MS.write({ kind: "task", description: "Slow check", body: "old", pr: { repo: "a/b", number: 93 } }, A).note;
  const G17 = gd({ mem: MS, checker: slow, now, graceMs: 1000 });
  const pass = G17.run();
  G17.stop();
  const MS2 = openMemory({ dir: join(home, "cx-s"), host: "lite", now });
  MS2.edit(ts.id, { body: "the person's new text" });
  release(); await pass;
  const after = openMemory({ dir: join(home, "cx-s"), host: "lite", now }).get(ts.id);
  ok(after.body === "the person's new text" && !after.archived, "17: a gardener stopped while its checks ran: nothing more from that pass (the edit kept)", after);
}

// ---- the gardener (on its own: a task whose PR is done, exact duplicates, the person's undo)
{
  const { openMemory } = await import("../src/memory/store.ts");
  const { Checker } = await import("../src/checks/checks.ts");
  const M = openMemory({ dir: join(home, "g"), host: "lite" });
  const C = new Checker({ resolvePath: () => null, inside: () => false, gh: () => join(STUBS, "gh") });
  const A = { by: "agent", conversation: "aaaaaaaaaaaaaaaa" };
  const merged = M.write({ kind: "task", description: "Land the thing", pr: { repo: "a/b", number: 93 } }, A).note;
  const closedRecent = M.write({ kind: "task", description: "Another thing", pr: { repo: "a/b", number: 92 } }, A).note;
  const open = M.write({ kind: "task", description: "Still open", pr: { repo: "a/b", number: 5 } }, A).note;
  const reopened = M.write({ kind: "task", description: "Reopened later", pr: { repo: "a/b", number: 91 } }, A).note;
  const d1 = M.write({ kind: "fact", description: "The cache lives in /data", body: "x" }, A).note;
  const d2 = M.write({ kind: "fact", description: "The cache lives in /data", body: "x", scope: "global" }, A).note;
  const pin = M.write({ kind: "decision", description: "Ship on Tuesdays" }, { by: "person" }).note;
  const personTask = M.write({ kind: "task", description: "The person's own task", pr: { repo: "a/b", number: 93 } }, { by: "person" }).note;
  const G = gardener({ mem: M, checker: C, graceMs: 86_400_000 });
  const r = await G.run();
  ok(M.get(merged.id).archived && !M.get(closedRecent.id).archived && !M.get(open.id).archived, "a task whose PR was merged more than a day ago: archived; closed an hour ago, or open: kept", r);
  ok(!M.get(reopened.id).archived, "a task whose PR is open again (reopened after it was closed two days ago): kept");
  ok(!M.get(d1.id).archived && !M.get(d2.id).archived && !M.get(pin.id).archived && !M.get(personTask.id).archived, "notes in different scopes aren't duplicates; the person's notes (a decision, a task) are never touched");
  const entry = M.changes().find((e) => e.action === "garden");
  ok(entry?.by === "gardener" && /its PR a\/b#93 is merged/.test(entry.summary), "its rewrite is in the change log, saying why");
  ok(M.undo(entry.id).ok && !M.get(merged.id).archived, "the person undoes it exactly");
  await G.run();
  ok(!M.get(merged.id).archived, "what the person undid, the gardener doesn't do again");
  // (an edit made while the gardener waits for its checks wins: the gardener leaves the note alone)
  const t2 = M.write({ kind: "task", description: "Edited meanwhile", body: "old", pr: { repo: "a/b", number: 93 } }, A).note;
  const slowChecker = { runAll: async (cs) => { const r = await C.runAll(cs); M.edit(t2.id, { body: "the person's new text" }); return r; } };
  await gardener({ mem: M, checker: slowChecker, graceMs: 86_400_000 }).run();
  ok(M.get(t2.id).body === "the person's new text" && !M.get(t2.id).archived, "a note the person edited while the gardener waited: left alone, the edit kept");
}

done();
