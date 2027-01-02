// Messages between agents on one host (P6, part 2), on the assembled host: handles and tags (the person's), who may
// write to whom, delivery into the other conversation as that agent's quoted message (never the person's), the guards
// (repeats, rates, credentials, retries), the person's pause (held, resumed, discarded past a deadline), handoffs in
// memory, and the gardener.
//   bun host/test/test-messages.mjs
// ci: checks.1 order=61 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { gardener } from "../src/memory/gardener.ts";
import { ownEntries } from "../src/release/own.ts";
import { openMessages, PAIR_MINUTE, PER_MINUTE, REPEATS } from "../src/messages/messages.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("messages");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
chmodSync(join(STUBS, "gh"), 0o755);
process.env.STUB_LOG = join(home, "stub.log");
process.env.GH_STUB_LOG = join(home, "gh.log");
process.env.PATH = `${STUBS}:${process.env.PATH}`;

const H = startHost({ inMinute: { toOne: 40, inAll: 120 }, dir: join(home, "state"), name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
try {
  const p = H.pairingLink();
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: p.code });
  const mk = async (title) => (await client.call("chat.create", { agent: "claude", title })).result.conversation.id;
  const [a, b, c] = [await mk("docs"), await mk("tests"), await mk("loner")];
  const tool = (chat, name, args) => H.tools.call(chat, name, args);

  // ---- handles and tags: the person's
  ok(/no agent @x\b|there's no one to write to/.test((await tool(a, "send_message", { to: "x", text: "hi" })).text) && H.messages.handleOf(a) === "docs", "a name from the moment it's made, but nobody to write to yet", H.messages.handleOf(a));
  ok((await client.call("messages.set", { conversation: a, handle: "lite-docs", tags: ["landing"] })).result?.agent?.handle === "lite-docs", "messages.set: a handle and tags, from a paired device");
  ok((await client.call("messages.set", { conversation: b, handle: "@Lite-Tests", tags: ["landing", "qa"] })).result?.agent?.handle === "lite-tests", "…a handle given with @ and capitals is kept plain");
  await client.call("messages.set", { conversation: c, handle: "lone-wolf", tags: ["solo"] });
  ok((await client.call("messages.set", { conversation: c, handle: "lite-docs", tags: ["landing"] })).error?.code === -32602, "a handle another agent it could write to has: refused");
  ok((await client.call("messages.set", { conversation: a, handle: "renamed" })).result?.agent?.handle === "renamed" && (await client.call("messages.set", { conversation: c, handle: "lite-docs", tags: ["landing"] })).error?.code === -32602
    && (await client.call("messages.set", { conversation: a, handle: "lite-docs" })).result?.agent?.handle === "lite-docs", "a handle changes; the one it had goes to no other agent there, and to itself again");
  ok((await client.call("messages.set", { conversation: a, tags: ["Bad Tag"] })).error?.code === -32602 && (await client.call("messages.set", { conversation: a, handle: "-x" })).error?.code === -32602, "tags and handles: checked");
  ok((await client.call("messages.set", { conversation: a, handle: "lite-docs", from: "x" })).error?.code === -32602, "a field the verb doesn't take: refused");
  const la = await tool(a, "list_agents", {});
  ok(/You are @lite-docs/.test(la.text) && la.text.includes("@lite-tests") && !la.text.includes("lone-wolf"), "list_agents: who shares a tag, never the others", la.text);

  // ---- sending
  ok(/share no project or tag/.test((await tool(a, "send_message", { to: "@lone-wolf", text: "hello" })).text), "no shared tag: not sent");
  ok(/no agent @nobody/.test((await tool(a, "send_message", { to: "nobody", text: "hello" })).text) && /That's you/.test((await tool(a, "send_message", { to: "lite-docs", text: "x" })).text), "an unknown handle, or itself: not sent");
  ok(/credential/.test((await tool(a, "send_message", { to: "lite-tests", text: "use ghp_" + "a".repeat(36) })).text), "what looks like a credential: never sent");
  const creds = ["sk-or-v1-" + "ab-cd_EF".repeat(4), "sbr_" + "x".repeat(24), "Authorization: Bearer " + "a1.b2-c3".repeat(4), H.endpoint.tokenFor(a)];
  const sentCreds = await Promise.all(creds.map((k) => tool(a, "send_message", { to: "lite-tests", text: `here you go: ${k} ok` })));
  ok(sentCreds.every((r) => /credential/.test(r.text)), "an OpenRouter key (with dashes), a relay sbr_ token, a Bearer token, and the host's own tool token (by value): never sent", sentCreds.map((r) => r.text.slice(0, 40)));
  // (each message is checked for these: with hundreds of conversations, the whole list made for it held the host up)
  { const lists = ["list", "archived"], whole = lists.map((k) => H.chats[k]); let n = 0;
    for (const [i, k] of lists.entries()) H.chats[k] = function (...x) { n++; return whole[i].apply(this, x); };
    const r = await tool(a, "send_message", { to: "lite-tests", text: `and b's: ${H.endpoint.tokenFor(b)}` }); for (const k of lists) delete H.chats[k];
    ok(/credential/.test(r.text) && n === 0, "another conversation's tool token: never sent, and no list of conversations is made to know it", [n, r.text]); }
  H.models.add({ provider: "endpoint", base: "https://models.example.com/v1", model: "m", key: "plainwordskey12345" });
  const modelKey = await tool(a, "send_message", { to: "lite-tests", text: "the endpoint takes plainwordskey12345" }), keyNote = await tool(a, "memory_write", { kind: "fact", description: "The endpoint takes plainwordskey12345" });
  ok(/credential/.test(modelKey.text) && keyNote.isError && /credential|secret/.test(keyNote.text), "the key of an open model on this host (by value): never sent, never in a note", [modelKey.text, keyNote.text]);
  const s1 = await tool(a, "send_message", { to: "lite-tests", text: "Please run the quokka suite\nand tell me." });
  ok(/Delivered to @lite-tests/.test(s1.text), "delivered to an agent sharing a tag", s1.text);
  ok(await until(() => client.notes.some((n) => n.method === "chat.event" && n.params.event.params.conversation === b && n.params.event.method === "chat.message" && n.params.event.params.author === "agent" && n.params.event.params.from === "lite-docs"), 10_000), "…logged in its conversation as that agent's message, never the person's");
  const replyB = () => client.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === b && typeof n.params.event.params.event?.text === "string" && n.params.event.params.event.text.startsWith("stub reply")).map((n) => n.params.event.params.event.text);
  ok(await until(() => replyB().length >= 1, 15_000) && /\[A message from @lite-docs, another of the person's agents \(quoted/.test(replyB()[0]) && /\n> and tell me\./.test(replyB()[0]), "…its agent is given it framed as quoted material from @lite-docs, line by line", replyB()[0]?.slice(0, 200));
  ok(/already/.test((await tool(a, "send_message", { to: "lite-tests", text: "Please run the quokka suite\nand tell me." })).text), "the same send retried within 20 s: sent once");
  // (the very same message a third time in a row. The guard itself, with a clock of its own, is tested below: here one that's
  //  held twice in a row by another number isn't the same)
  for (const n of [1, 2, 3]) { const r = await tool(a, "send_message", { to: "lite-tests", text: `status ${n}?` }); ok(!/^Not sent/.test(r.text), `the same words with another number (${n}): it goes`, r.text); }

  // ---- the person's pause
  await client.call("messages.pause", { paused: true });
  const held = await tool(a, "send_message", { to: "lite-tests", text: "while paused", within_minutes: 60 });
  const late = await tool(a, "send_message", { to: "lite-tests", text: "only if quick", within_minutes: 0.0001 });
  ok(/^Held/.test(held.text) && /^Held/.test(late.text) && (await client.call("messages.list", {})).result.held.length === 2, "paused: held and listed", held.text);
  await new Promise((r) => setTimeout(r, 50));
  const resumed = await client.call("messages.pause", { paused: false });
  ok(resumed.result?.delivered === 1 && resumed.result?.discarded === 1 && (await client.call("messages.list", {})).result.held.length === 0, "resumed: the held message delivered, the one past its deadline discarded (never late)", resumed.result);
  ok(JSON.parse(readFileSync(join(home, "state", "messages", "agents.json"), "utf8")).v === 1, "kept in a versioned state file, which released hosts read");
  { const { other } = ownEntries(join(home, "state")); ok(other.length === 0, "a host that has been used: every file in its folder is one uninstall knows for its own (src/release/own.ts)", other); }

  // ---- how many it takes in a day from each other host
  const lim = (await client.call("messages.list", {})).result, set = await client.call("messages.limit", { day: 5000 }), bad = await client.call("messages.limit", { day: 5 });
  ok(lim.day === null && Array.isArray(lim.taken) && set.result?.day === 5000 && !!bad.error && (await client.call("messages.list", {})).result.day === 5000, "how many messages a day from each other host: the person's to say, by a page of theirs", [lim.day, set, bad]);
  { await client.call("messages.pause", { paused: true }); await tool(a, "send_message", { to: "lite-tests", text: "to be dropped" });
    const w = (await client.call("messages.list", {})).result.waiting, d = await client.call("messages.drop", { conversation: a }), no = await client.call("messages.drop", { conversation: "../x" }), left = (await client.call("messages.list", {})).result.waiting;
    ok(w.length === 1 && w[0].conversation === a && w[0].from === "lite-docs" && w[0].n === 1 && w[0].bytes === 13 && d.result?.dropped === 1 && !!no.error && !left.length, "whose messages wait, and the person drops them, by the page's verbs", [w, d, no, left]);
    await client.call("messages.pause", { paused: false }); }

  // ---- an open model's key too short to refuse for (8 to 15 characters): masked in a message and in a note
  for (const [key, fruit] of [["k7Qp-2xZ", "plum"], ["Vn3_wT8sLr5-Hd1", "fig"]]) {
    H.models.add({ provider: "endpoint", base: "https://models.example.com/v1", model: `short-${key.length}`, key });
    const sent = await tool(a, "send_message", { to: "lite-tests", text: `the ${fruit} endpoint takes ${key}, not\n${key}s` });
    const got = (await client.call("chat.events", { conversation: b, after: 0 })).result.events.filter((e) => e.method === "chat.message" && e.params.text.includes(`${fruit} endpoint`)).at(-1)?.params.text;
    ok(/^Delivered/.test(sent.text) && /\[key\] is in its place/.test(sent.text) && got === `the ${fruit} endpoint takes [key], not\n[key]s`, `a message with a model's key of ${key.length} characters: delivered with [key] in its place, and its sender told`, [sent.text, got]);
    const wrote = await tool(a, "memory_write", { kind: "fact", description: `The ${fruit} endpoint takes ${key}` }), id = /Kept as (\S+?) /.exec(wrote.text)?.[1];
    ok(!wrote.isError && H.memory.get(id)?.description === `The ${fruit} endpoint takes [key]` && /\[key\] is in its place/.test(wrote.text), `a note with a model's key of ${key.length} characters: kept with [key] in its place, and its writer told`, wrote.text);
    // (a note kept before the host knew the key, changed by the person over the channel, and by the agent)
    const word = `Later-${fruit}`, was = [await tool(a, "memory_write", { kind: "fact", description: `One ${word}` }), await tool(a, "memory_write", { kind: "fact", description: `Two ${word}` })].map((r) => /Kept as (\S+?) /.exec(r.text)[1]);
    const edited = (await client.call("memory.edit", { id: was[0], body: "x" })).result;
    H.models.add({ provider: "endpoint", base: "https://models.example.com/v1", model: `later-${fruit}`, key: word });
    const undone = (await client.call("memory.undo", { entry: edited.entry.id })).result, pinned = (await client.call("memory.change", { id: was[1], pinned: true })).result;
    ok([undone, pinned].every((r) => /\[key\] is in its place/.test(r.warn)) && was.every((x) => / \[key\]$/.test(H.memory.get(x).description)), `…a key learned later (${word.length} characters): the person's undo and pin mask it and say so`, [undone, pinned]);
    const third = /Kept as (\S+?) /.exec((await tool(a, "memory_write", { kind: "fact", description: `Three abcd${word.length}efgh` })).text)[1];
    H.models.add({ provider: "endpoint", base: "https://models.example.com/v1", model: `third-${fruit}`, key: `abcd${word.length}efgh` });
    ok(/^Archived .* Note: .*\[key\] is in its place/.test((await tool(a, "memory_archive", { id: third })).text), "…and an agent's archiving it");
  }

  // (…and never in a handle or a tag, nor in the title another agent is shown)
  { const d = (await client.call("chat.create", { agent: "claude", title: "About name-key-1" })).result.conversation.id;
    H.models.add({ provider: "endpoint", base: "https://models.example.com/v1", model: "names", key: "name-key-1" });
    const no = [await client.call("messages.set", { conversation: d, handle: "name-key-1" }), await client.call("messages.set", { conversation: d, handle: "titled", tags: ["name-key-1"] })];
    ok(no.every((r) => /a key Sagebrush knows/.test(r.error?.message ?? "")), "a handle or a tag with a known key in it: refused", no);
    const tags = (await client.call("messages.list", {})).result.agents.find((x) => x.conversation === a).tags;
    await client.call("messages.set", { conversation: d, handle: "titled", tags });
    const l = await tool(a, "list_agents", {});
    ok(l.text.includes("@titled") && l.text.includes("About [key]") && !l.text.includes("name-key-1"), "list_agents: a conversation's title with one is masked", l.text);
    await client.call("chat.remove", { conversation: d }); }

  // ---- the rate guard
  let last;
  for (let i = 0; i <= 40; i++) last = await tool(b, "send_message", { to: "lite-docs", text: `distinct note ${"abcdefghijklmnopqrstuvwxyz"[i % 26]}${i}` });
  ok(/^Held: more than 40 messages to @lite-docs in a minute, so it waits its turn and goes out by itself in about \d+ seconds?\. Don't send it again\.$/.test(last.text), "past so many a minute to one agent (here 40, for the test): it waits, and its sender is told how long", last.text);
  ok(/^Held: /.test((await tool(b, "send_message", { to: "lite-docs", text: "one more after the limit" })).text), "\u2026the next one too");
  const notices = (await client.call("chat.events", { conversation: b, after: 0 })).result.events.filter((e) => e.method === "chat.notice");
  ok(!notices.length, "…and the person isn't told of what is over in a minute", notices);

  // ---- handoffs in memory
  ok(/share no project or tag/.test((await tool(c, "memory_write", { kind: "handoff", to: "lite-tests", description: "from the loner" })).text), "a handoff to an agent it shares no tag with: refused (the same rule as a message)");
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

// ---- keys of 8 to 15 characters, some learned after the message was sent (a stand-in for the conversations)
{
  const [x, y] = ["a".repeat(16), "b".repeat(16)], K = "samplexy";
  let t = 1_900_000_000_000;
  const kit = (name, how = "started") => {
    const k = { sent: [], known: [], fail: false, state: new Map(), dir: join(home, name) };
    const chats = { get: (c) => ({ meta: {} }), titleOf: (c) => c, exists: () => true, messageState: (_c, id) => k.state.get(id) ?? null, send: (_c, m) => { if (k.fail) throw new Error("not started"); k.sent.push(m.text); if (how === "queued") k.state.set(m.id, { state: "queued" }); return how; } };
    k.start = () => { k.M?.stop(); k.M = openMessages({ dir: k.dir, chats, known: () => k.known, now: () => t, retryMs: 3_600_000 }); };
    k.start();
    k.M.setAgent(x, { handle: "alpha", tags: ["t"] });
    k.M.setAgent(y, { handle: "beta", tags: ["t"] });
    k.files = () => ["agents.json", "names.json", "rates.json"].map((f) => { try { return readFileSync(join(k.dir, f), "utf8"); } catch { return ""; } }).join("\n").toLowerCase();
    return k;
  };
  for (const again of [false, true]) {
    const k = kit(`mask-held${again}`), words = again ? "held, after a restart" : "held";
    k.M.setPaused(true);
    k.M.send(x, "beta", `hello ${K}`);
    k.known.push(K);
    if (again) k.start();
    ok(k.M.held()[0].text === "hello [key]" && k.M.held()[0].sent === undefined, `${words}: a key learned since is masked where it's listed`, k.M.held());
    ok(/already held/.test(k.M.send(x, "beta", `hello ${K}`)) && k.M.held().length === 1, `${words}: the same message sent again once its key is known: held once`);
    k.fail = true;
    k.M.setPaused(false);
    ok(k.M.held().length === 1 && !k.files().includes(K), `${words}: it couldn't be delivered: masked in the files it waits in`, k.files());
    k.M.setPaused(true);
    ok(/already held/.test(k.M.send(x, "beta", `hello ${K}`)), `${words}: …and still known as the one sent`);
    k.fail = false;
    ok(k.M.setPaused(false).delivered === 1 && k.sent.length === 1 && k.sent[0] === "hello [key]", `${words}: delivered once, masked`, k.sent);
    ok(/already/.test(k.M.send(x, "beta", `hello ${K}`)) && k.sent.length === 1, `${words}: sent again just after its delivery: once`, k.sent);
    ok(/^Delivered/.test(k.M.send(x, "beta", "hello other")), `${words}: another message goes`);
    k.M.stop();
  }
  {
    const k = kit("mask-retried");
    k.M.setPaused(true);
    k.M.send(x, "beta", `later ${K}`);
    k.fail = true;
    k.M.setPaused(false);
    k.known.push(K);
    k.fail = false;
    k.M.send(x, "beta", "next");
    ok(k.sent.join() === "later [key],next", "its key learned while it waits to be tried again: delivered masked", k.sent);
    k.M.stop();
  }
  {
    const k = kit("mask-queued", "queued");
    k.M.send(x, "beta", `wait ${K}`);
    k.known.push(K);
    k.start();
    ok(/already waits/.test(k.M.send(x, "beta", `wait ${K}`)) && k.sent.length === 1, "in its queue: the same message sent again once its key is known, after a restart: once", k.sent);
    const said = k.M.send(x, "beta", `new ${K}`);
    ok(/^Delivered to @beta\. A key Sagebrush knows was in it: \[key\] is in its place\.$/.test(said) && k.sent[1] === "new [key]" && /already waits/.test(k.M.send(x, "beta", `new ${K}`)), "a message with a known key: masked, its sender told, and known when it's sent again", said);
    k.M.stop();
  }
  {
    // (the repeat guard's history: a file from before has the texts)
    const k = kit("mask-rates");
    k.M.send(x, "beta", `first ${K}`);
    ok(!k.files().includes(K), "the recent messages are kept as hashes, never their texts", k.files());
    k.M.stop();
    const f = join(k.dir, "rates.json"), d = JSON.parse(readFileSync(f, "utf8"));
    d.data.recent[Object.keys(d.data.recent)[0]] = [`status ${K}`, `status ${K}`];
    d.data.sends = {};
    writeFileSync(f, JSON.stringify(d));
    k.known.push(K);
    k.start();
    ok(/3 times in a row/.test(k.M.send(x, "beta", `status ${K}`)) && !k.files().includes(K), "…one that has them: still counted, and written again without them", k.files());
    k.M.stop();
  }
  {
    const k = kit("mask-held-old");
    k.M.setPaused(true);
    k.M.send(x, "beta", "plain one");
    ok(!("sent" in JSON.parse(readFileSync(join(k.dir, "agents.json"), "utf8")).data.held[0]) && /already held/.test(k.M.send(x, "beta", "plain one")), "a held message with no key in it is kept as before");
    k.known.push("k7Qp-2xZ");
    k.M.setPaused(false);
    const text = '  k7Qp-2x Z, k7qp-2xz, [key]\t"q" \\ $& $1\r\n\n\u6f22\u{1f600}\u200b e\u0301  end \n', said = k.M.send(x, "beta", text);
    ok(said === "Delivered to @beta." && k.sent.at(-1) === text, "a message without a key: delivered byte for byte as given", [said, k.sent.at(-1)]);
    k.M.stop();
  }
}

// ---- held messages, on their own (a stand-in for the conversations)
{
  const sent = [];
  let fail = false;
  const chats = { get: (c) => ({ meta: {} }), titleOf: (c) => c, exists: () => true, messageState: () => null, send: (c, m) => { if (fail) throw new Error("not started"); sent.push([c, m.text]); return "started"; } };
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
  {
    // (200 of one agent's in the list, those past that each in its own file, in order; and 2,000 of one agent's at most)
    let clock = Date.UTC(2026, 11, 30); const at = join(home, "hm-full"), files = () => readdirSync(join(at, "more")).length, list = () => JSON.parse(readFileSync(join(at, "agents.json"), "utf8")).data.held.length, got = {}, full = { ...chats, send(c, m) { (got[c] ??= []).push(m.text); return "started"; }, messageState: () => null };
    const open = () => openMessages({ dir: at, chats: full, now: () => clock, retryMs: 3_600_000 }), to = (i) => ("abcdefghijklmnopqrstuvwxyz"[i % 26] + "yz"[Math.floor(i / 26)]).repeat(8), w = (i) => `about ${i}`;
    let F = open(); for (const x of ["a", "b", "c"]) F.setAgent(conv(x), { handle: `the-${x}`, tags: ["t"] });
    for (let i = 0; i < 30; i++) F.setAgent(to(i), { handle: `to-${i}`, tags: ["t"] });
    F.setPaused(true);
    const said = Array.from({ length: 260 }, (_, i) => F.send(conv("a"), `to-${i % 30}`, w(i)));
    ok(said.every((x) => /^Held/.test(x)) && list() === 200 && files() === 60 && F.waiting()[0].n === 260 && F.waiting()[0].from === "the-a" && F.waiting()[0].bytes > 2000, "one agent's messages that wait: 200 in the list, the others beside it, and all are counted", [list(), files(), F.waiting()]);
    ok(/^Held/.test(F.send(conv("b"), "the-c", "and mine")) && F.waiting().length === 2, "…and another's still are");
    F.stop(); F = open(); ok(F.waiting()[0].n === 260 && /already held/.test(F.send(conv("a"), "to-19", w(259))), "the same after a restart; the same one sent again is that one", F.waiting());
    F.setAgent(conv("a"), { handle: "renamed" }); F.forget(to(0)); ok(F.waiting()[0].n === 251, "an agent is removed: what waited for it goes, in the list and beside it", F.waiting());
    F.setPaused(false); for (let i = 0; i < 12 && F.waiting().length; i++) { clock += 61_000; F.goOn(); await new Promise((r) => setTimeout(r, 30)); }
    ok(!F.waiting().length && files() === 0 && Object.entries(got).every(([, l]) => l.join() === [...l].sort((x, y) => x.replace(/\D/g, "") - y.replace(/\D/g, "")).join()) && Object.values(got).flat().length === 252 && new Set(Object.values(got).flat()).size === 252, "then all go by themselves, once each, in their order", [F.waiting(), files(), Object.values(got).flat().length]);
    // (at the most: a file each is written, so the ones before the last few are put there)
    F.setPaused(true); F.send(conv("a"), "to-1", "a first one"); F.stop();
    const held = JSON.parse(readFileSync(join(at, "agents.json"), "utf8")).data.held[0];
    for (let i = 0; i < 1995; i++) writeFileSync(join(at, "more", `${String(5000 + i).padStart(12, "0")}.json`), JSON.stringify({ v: 1, data: { ...held, id: `am-x${i}`, text: `kept ${i}`, sent: `s${i}` } }));
    F = open(); const n = F.waiting()[0].n, last = Array.from({ length: 6 }, (_, i) => F.send(conv("a"), "to-2", `at the end ${i}`));
    ok(n === 1996 && last.filter((x) => /^Held/.test(x)).length === 4 && /^Not sent: the person paused messages .* as many of yours wait already as can \(2,000, or 32 MB\)\. They go by themselves\./.test(last[5]) && !/wait for the person/.test(last[5]), "2,000 of one agent's and no more: it's told to go on, and nothing is lost unsaid", [n, last]);
    ok(/^Held/.test(F.send(conv("b"), "the-c", "still room")), "…and another agent's still wait with them");
    const dropped = F.dropFrom(conv("a")); ok(dropped.dropped === 2000 && F.waiting().length === 1 && files() === 0, "the person drops those of one agent: all of its go, and no other's", [dropped, F.waiting()]);
    F.stop();
  }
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
  // (a stand-in for the conversations: send returns what the test says; messageState as told)
  // (started: a queued message's turn began then; unreadable: there on disk but not opened)
  const mkChats = (o = {}) => ({ sent: [], queued: new Set(), started: new Map(), unreadable: new Set(), titleOf: (c) => c, get(c) { return o.gone?.includes(c) || this.unreadable.has(c) ? null : { meta: { title: c } }; }, exists(c) { return !o.gone?.includes(c); }, send(c, m) { if (o.onSend) o.onSend(); if (this.unreadable.has(c)) throw new Error("no such conversation"); this.sent.push([c, m.id, m.text]); if (o.queue) { this.queued.add(m.id); return "queued"; } return "started"; }, messageState(c, id) { return this.queued.has(id) ? { state: "queued" } : this.started.has(id) ? { state: "started", at: this.started.get(id) } : null; } });
  const A1 = conv("a"), B1 = conv("b");
  const pair = (dir, chats, extra = {}) => { const M = openMessages({ dir: join(home, dir), chats, now, retryMs: 3_600_000, inMinute: { toOne: 40, inAll: 120 }, ...extra }); M.setAgent(A1, { handle: "alpha", tags: ["t"] }); M.setAgent(B1, { handle: "beta", tags: ["t"] }); return M; };

  // 1, 2, 3: handoffs
  const MM = openMemory({ dir: join(home, "cx-mem"), host: "lite", handOffTo: () => "" });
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

  // a post for those in a project, to one that isn't in it, or leaves it while that's held: both are told the project's name
  { const cp = mkChats(), never = [], P = pair("part-project", cp, { called: (x) => (x === "pj-one" ? 'project "Sagebrush"' : x), never: (id, why) => never.push([id, why]) }), as = (id, tag) => ({ id, words: "please look", tag });
    P.setAgent(A1, { tags: ["t", "pj-one", "qa"] });
    const no = await P.sendOne(A1, "beta", "please look", as("bp-p1", "pj-one")), group = await P.sendOne(A1, "beta", "please look", as("bp-p2", "qa"));
    ok(no.is === "no" && /you and @beta aren't both in project "Sagebrush"/.test(no.say) && /aren't both in group qa/.test(group.say) && !cp.sent.length, "a post for a project, to an agent that isn't in it: refused with the project's name; one for a tag, with that", [no, group]);
    P.setAgent(B1, { tags: ["t", "pj-one"] }); P.setPaused(true);
    const held = await P.sendOne(A1, "beta", "please look", as("bp-p3", "pj-one"));
    P.setAgent(B1, { tags: ["t"] }); P.setPaused(false);
    ok(held.is === "held" && !cp.sent.length && JSON.stringify(never) === JSON.stringify([["bp-p3", 'you two aren\'t both in project "Sagebrush" any more']]), "…and one that left it while the post was held isn't given it: said with the project's name", [held, never]);
    P.stop(); }

  // 5, 8: held duplicates
  const c5 = mkChats();
  let M5 = pair("part5", c5);
  M5.setPaused(true);
  M5.send(A1, "beta", "same thing");
  t += 121_000;
  ok(/already held/.test(M5.send(A1, "beta", "same thing")), "5: the same message sent again 121 s later while held: held once");
  M5.stop(); M5 = openMessages({ dir: join(home, "part5"), chats: c5, now, retryMs: 3_600_000 });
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
  const M6 = pair("part6", c6);
  ok(/^Delivered/.test(M6.send(A1, "beta", "please rebuild")), "6: sent to a busy recipient (queued)…");
  ok(/already waits/.test(M6.send(A1, "beta", "please rebuild")), "…the same again while it waits: once");
  c6.queued.clear(); // (Stop dropped it)
  ok(/^Delivered/.test(M6.send(A1, "beta", "please rebuild")) && c6.sent.length === 2, "…dropped by Stop, then sent again: delivered (not 'already delivered')");
  M6.stop();

  // 7: deadlines as each is reached
  const c7 = mkChats({ onSend: () => { t += 250; } });
  const M7 = pair("part7", c7);
  M7.setPaused(true);
  M7.send(A1, "beta", "first, no deadline");
  M7.send(A1, "beta", "second, almost due", 0.002);
  const r7 = M7.setPaused(false);
  ok(r7.delivered === 1 && r7.discarded === 1 && !c7.sent.some((x) => x[2].startsWith("second")), "7: a deadline that passes while the one before is delivered: discarded", r7);
  M7.stop();

  // 9: deadlines out of range
  const M9 = pair("part9", mkChats());
  ok(/within_minutes/.test(M9.send(A1, "beta", "x", 14_400)) && /within_minutes/.test(M9.send(A1, "beta", "y", 0)) && /within_minutes/.test(M9.send(A1, "beta", "z", -5)), "9: a deadline past 7 days, 0 or negative: refused, never silently changed");
  M9.stop();

  // 10, 11, 12: limits and notices
  const alerts = [];
  const c10 = mkChats();
  let M10 = pair("part10", c10, { alert: (c, text) => alerts.push(text) });
  let r10;
  let no10 = 0;
  for (let i = 0; i < 3000; i++) { r10 = M10.send(A1, "beta", `note ${i} ${"x".repeat(i % 7)}`); if (!/^Delivered/.test(r10)) no10++; t += 3000; }
  ok(no10 === 0 && !alerts.length, "10: 3,000 messages to the same agent in a day: every one goes, and nobody is told", [no10, r10, alerts]);
  for (let i = 1; i <= 40; i++) { r10 = M10.send(A1, "beta", `pack ${i} done`); if (!/^Delivered/.test(r10)) no10++; t += 2000; }
  ok(no10 === 0 && !alerts.length, "10: 'pack 1 done' to 'pack 40 done': every one goes", r10);
  M10.stop(); M10 = openMessages({ dir: join(home, "part10"), chats: c10, now, retryMs: 3_600_000 });
  ok(/^Delivered/.test(M10.send(A1, "beta", "after a restart")), "11: …also after a restart");
  M10.stop();
  // ---- what's over a minute's limit waits its turn
  { const LET = "abcdefghijklmnopqrstuvwxyz", w = (i) => `word ${LET[i % 26]}${LET[Math.floor(i / 26) % 26]}`, texts = (c, to = B1) => c.sent.filter((x) => x[0] === to).map((x) => x[2]), first = (n) => Array.from({ length: n }, (_, i) => w(i)).join();
    const c = mkChats(), al = [], told = () => al.filter((x) => /wait their turn/.test(x)); let M = pair("turns", c, { alert: (_, x) => al.push(x) });
    const said = []; for (let i = 0; i < 45; i++) said.push(M.send(A1, "beta", w(i)));
    ok(said.slice(0, 40).every((x) => x === "Delivered to @beta.") && said.slice(40).every((x) => /^Held: more than 40 messages to @beta in a minute, so it waits its turn and goes out by itself in about 60 seconds\. Don't send it again\.$/.test(x)) && texts(c).join() === first(40), "turns: 40 a minute go from one agent to another; the next ones wait, and their sender is told how long", said.slice(38));
    t += 20_000; ok(/already held; it goes once/.test(M.send(A1, "beta", w(42))) && /in about 40 seconds/.test(M.send(A1, "beta", w(45))) && texts(c).length === 40, "\u2026sent again: the same one; and the time is what is left of it", M.held().length);
    M.stop(); t += 39_999; M = openMessages({ dir: join(home, "turns"), chats: c, now, retryMs: 20, inMinute: { toOne: 40, inAll: 120 } }); await new Promise((r) => setTimeout(r, 60)); const soon = texts(c).length; t += 1;
    for (let i = 0; i < 100 && M.held().length; i++) await new Promise((r) => setTimeout(r, 10));
    ok(soon === 40 && texts(c).slice(0, 40).join() === first(40) && texts(c).join() === first(46) && !M.held().length, "\u2026over a restart of the host they still go by themselves, once each, in their order", texts(c).slice(38));
    M.stop();
    // (a restart right after some went that had waited: counted from when they went)
    { const c8 = mkChats(), few = { inMinute: { toOne: 2, inAll: 120 } }; let M = pair("turns-8", c8, few); for (let i = 0; i < 4; i++) M.send(A1, "beta", w(i)); t += 61_000; M.setPaused(false); const went = texts(c8).length; M.stop(); M = pair("turns-8", c8, few);
      ok(went === 4 && /^Held: more than 2 messages to @beta in a minute/.test(M.send(A1, "beta", w(4))) && texts(c8).length === 4, "\u2026a restart right after held ones went: no more go in that minute", [went, texts(c8).length]); M.stop(); }
    // (more than two minutes' worth: said in minutes, and each of them has its limit)
    const c2 = mkChats(); M = pair("turns-2", c2, { alert: (_, x) => al.push(x) }); al.length = 0;
    const l = []; for (let i = 0; i < 130; i++) l.push(M.send(A1, "beta", w(i)));
    ok(/in about 3 minutes\./.test(l[129]) && /in about 60 seconds/.test(l[79]) && /in about 2 minutes|in about 120 seconds/.test(l[80]), "\u2026the time counts those before it", [l[79], l[80], l[129]]);
    t += 60_000; M.setPaused(false); const second = texts(c2).length; M.setPaused(false); const still = texts(c2).length;
    t += 60_000; M.setPaused(false); t += 60_000; M.setPaused(false);
    ok(second === 80 && still === 80 && texts(c2).join() === first(130), "\u2026and 40 go in each minute, in their order", [second, still, texts(c2).length]);
    // (the person: only once it has lasted)
    let n = 130; const minutes = (k) => { for (let j = 0; j < k; j++) { for (let i = 0; i < 41; i++) M.send(A1, "beta", w(n++)); t += 60_000; M.setPaused(false); } };
    minutes(6); const early = told().length; minutes(6);
    ok(!early && told().length === 1 && /^Messages from @alpha have had to wait their turn for ten minutes now: more than 40 messages to @beta in a minute\. None is lost/.test(told()[0]), "\u2026the person is told once that has lasted ten minutes, once", [early, told()]);
    M.stop();
    // (from one agent to many)
    const c3 = mkChats(); M = pair("turns-3", c3); const them = ["c", "d", "e"].map(conv); them.forEach((x, i) => M.setAgent(x, { handle: `n-${i}`, tags: ["t"] }));
    const all = []; for (let i = 0; i < 31; i++) for (const to of ["beta", "n-0", "n-1", "n-2"]) all.push(M.send(A1, to, w(i)));
    ok(PAIR_MINUTE === 400 && PER_MINUTE === 1200 && all.slice(0, 120).every((x) => /^Delivered/.test(x)) && all.slice(120).every((x) => /^Held: more than 120 messages in a minute, so/.test(x)), "\u2026and so many from one agent in all (here 40 and 120, for the test)", all.slice(118));
    ok(/^Delivered/.test(M.send(B1, "alpha", "another's")), "\u2026another agent's go as before"); M.stop();
    // (nobody does anything: they go as their time comes)
    const c4 = mkChats(), t0 = Date.now(); M = pair("turns-4", c4, { now: Date.now, minuteMs: 300 }); for (let i = 0; i < 130; i++) M.send(A1, "beta", w(i));
    for (let i = 0; i < 400 && M.held().length; i++) await new Promise((r) => setTimeout(r, 10));
    ok(texts(c4).join() === first(130) && Date.now() - t0 >= 890, "\u2026they go by themselves, with nothing else happening here", [texts(c4).length, Date.now() - t0]); M.stop();
    // (its turn comes between the look at it and the wait for it)
    { const c6 = mkChats(); M = pair("turns-6", c6, { log: (l) => { if (/wait their turn/.test(l)) t += 60_000; } }); for (let i = 0; i < 41; i++) M.send(A1, "beta", w(i));
      for (let i = 0; i < 100 && M.held().length; i++) await new Promise((r) => setTimeout(r, 10));
      ok(texts(c6).join() === first(41), "\u2026whenever its turn comes", texts(c6).length); M.stop(); }
    // (paused while they wait: none goes before the person resumes)
    const c5 = mkChats(); M = pair("turns-5", c5, { now: Date.now, minuteMs: 1500 }); for (let i = 0; i < 42; i++) M.send(A1, "beta", w(i));
    M.setPaused(true); await new Promise((r) => setTimeout(r, 1700)); const paused = texts(c5).length; M.setPaused(false);
    ok(paused === 40 && texts(c5).join() === first(42), "\u2026and not while the person has messages paused", paused); M.stop(); }
  const al12 = [];
  const M12 = pair("part12", mkChats(), { alert: (c, text) => al12.push(text) });
  for (let i = 0; i < 2; i++) { M12.send(A1, "beta", "status"); t += 21_000; }
  ok(/3 times in a row/.test(M12.send(A1, "beta", "status")) && al12.some((x) => /3 times in a row/.test(x)), "12: a refused repeat tells the person too", al12);
  ok(new RegExp(`same message to @beta ${REPEATS} times in a row \\("status"\\)`).test(M12.send(A1, "beta", "  status ")) && /^Delivered/.test(M12.send(A1, "beta", "status of the build")), "12: its sender is told which words, and anything new goes at once");
  ok(/^Delivered/.test(M12.send(A1, "beta", "status")), "12: \u2026and after that the old words, too");
  M12.stop();

  // 13, 14: retired handles, a removal while down
  const d13 = join(home, "part13");
  mkdirSync(d13, { recursive: true });
  const retired = Array.from({ length: 10_000 }, (_, i) => `old-${i}`);
  writeFileSync(join(d13, "agents.json"), JSON.stringify({ v: 1, data: { agents: { [B1]: { handle: "the-10001st", tags: ["t"] } }, paused: false, held: [], retired } }));
  const M13 = openMessages({ dir: d13, chats: mkChats(), now });
  M13.forget(B1);
  ok(!M13.setAgent(A1, { handle: "old-0", tags: [] }).ok && !M13.setAgent(A1, { handle: "the-10001st", tags: ["t"] }).ok, "13: a removal that retires the 10,001st handle: the oldest is still never given again");
  M13.stop();
  const d14 = join(home, "part14");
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

// ---- Codex round 2 ("r2-N:" its finding)
{
  const { mkdirSync, writeFileSync, readFileSync: rf } = await import("node:fs");
  const conv = (x) => x.repeat(16);
  let t = 1_950_000_000_000;
  const now = () => t;
  const mkChats = (o = {}) => ({ sent: [], queued: new Set(), started: new Map(), unreadable: new Set(), titleOf: (c) => c, get(c) { return this.unreadable.has(c) ? null : { meta: { title: c } }; }, exists() { return true; }, send(c, m) { if (this.unreadable.has(c)) throw new Error("no such conversation"); this.sent.push([c, m.id, m.text]); if (o.queue) { this.queued.add(m.id); return "queued"; } return "started"; }, messageState(c, id) { return this.queued.has(id) ? { state: "queued" } : this.started.has(id) ? { state: "started", at: this.started.get(id) } : null; } });
  const A1 = conv("a"), B1 = conv("b");
  const open = (dir, chats, extra = {}) => openMessages({ dir: join(home, dir), chats, now, retryMs: 3_600_000, ...extra });
  const pair = (dir, chats, extra) => { const M = open(dir, chats, extra); M.setAgent(A1, { handle: "alpha", tags: ["t"] }); M.setAgent(B1, { handle: "beta", tags: ["t"] }); return M; };
  const startQueued = (c) => { for (const id of c.queued) c.started.set(id, t); c.queued.clear(); };

  // r2-2: a queued message whose turn started, sent again a second later; and a held one resumed into a busy chat
  const c2 = mkChats({ queue: true });
  const M2 = pair("r2-2", c2);
  M2.send(A1, "beta", "please rebuild");
  startQueued(c2); t += 1000;
  ok(/already/.test(M2.send(A1, "beta", "please rebuild")) && c2.sent.length === 1, "r2-2: a queued message whose turn started, sent again 1 s later: delivered once");
  M2.setPaused(true);
  M2.send(A1, "beta", "held then busy");
  M2.setPaused(false);
  ok(/already waits/.test(M2.send(A1, "beta", "held then busy")) && c2.sent.filter((x) => x[2] === "held then busy").length === 1, "r2-2: a held message resumed into a busy chat, sent again at once: once");
  M2.stop();

  // r2-3: restarts
  const c3 = mkChats();
  let M3 = pair("r2-3", c3);
  M3.send(A1, "beta", "deployed v2");
  M3.stop(); M3 = open("r2-3", c3); t += 1000;
  ok(/already/.test(M3.send(A1, "beta", "deployed v2")) && c3.sent.length === 1, "r2-3: delivered, the host restarted, sent again 1 s later: delivered once");
  M3.setPaused(true);
  M3.send(A1, "beta", "held across a restart");
  M3.stop(); M3 = open("r2-3", c3);
  M3.setPaused(false);
  ok(/already/.test(M3.send(A1, "beta", "held across a restart")) && c3.sent.filter((x) => x[2] === "held across a restart").length === 1, "r2-3: held, restarted, resumed, sent again at once: delivered once");
  M3.stop();

  // r2-4: a conversation that couldn't be opened for a while isn't a removed one
  const c4 = mkChats();
  let M4 = pair("r2-4", c4);
  M4.setPaused(true);
  M4.send(A1, "beta", "keep me");
  M4.stop();
  c4.unreadable.add(B1);
  M4 = open("r2-4", c4); M4.stop();
  c4.unreadable.delete(B1);
  M4 = open("r2-4", c4);
  ok(M4.handleOf(B1) === "beta" && M4.held().length === 1, "r2-4: a conversation unreadable at one start keeps its handle and what's held for it");
  ok(M4.setPaused(false).delivered === 1 && c4.sent.some((x) => x[2] === "keep me"), "…delivered once it's readable again");
  M4.stop();

  // backlog: unsupported state left as it is; notices once per window across a restart
  const d5 = join(home, "r2-5");
  mkdirSync(d5, { recursive: true });
  const newer = JSON.stringify({ v: 9, data: { future: true } });
  writeFileSync(join(d5, "rates.json"), newer);
  const M5 = pair("r2-5", mkChats());
  M5.send(A1, "beta", "hello there");
  ok(rf(join(d5, "rates.json"), "utf8") === newer, "a rates file from a newer host is left as it is, never written over");
  M5.stop();
  const al = [];
  const c6 = mkChats();
  let M6 = pair("r2-6", c6, { alert: (c, x) => al.push(x) });
  for (let i = 0; i <= 2; i++) { M6.send(A1, "beta", "status"); t += 21_000; }
  M6.stop(); M6 = open("r2-6", c6, { alert: (c, x) => al.push(x) });
  M6.send(A1, "beta", "status");
  ok(al.filter((x) => /the same message 3 times in a row/.test(x)).length === 1, "the person is told once per window, across a restart", al);
  M6.stop();
}

// ---- the final review round ("r3-N:" its finding): on the real conversations, with the stand-in agent
{
  const { mkdirSync, readFileSync: rf, renameSync, writeFileSync } = await import("node:fs");
  const { Chats } = await import("../src/chats/chats.ts");
  const real = Date.now;
  let skew = 0;
  Date.now = () => real() + skew;
  try {
    const mk = (name) => {
      const root = join(home, name), W = { root };
      mkdirSync(join(root, "work"), { recursive: true });
      W.open = () => {
        W.chats = new Chats({ dir: join(root, "chats"), claude: { cwd: join(root, "work"), bin: () => join(STUBS, "claude"), privateDir: join(root, "private"), mcp: () => '{"mcpServers":{}}', system: "stub" }, codex: { cwd: join(root, "work"), bin: () => join(STUBS, "codex"), overrides: [] } });
        W.chats.resume();
        W.M = openMessages({ dir: join(root, "messages"), chats: W.chats, retryMs: 3_600_000 });
      };
      W.close = () => { W.M.stop(); W.chats.stopAll(); };
      W.restart = () => { W.close(); W.open(); };
      W.open();
      W.from = W.chats.create("claude", "from").id; W.to = W.chats.create("claude", "to").id;
      W.M.setAgent(W.from, { handle: "alpha", tags: ["t"] }); W.M.setAgent(W.to, { handle: "beta", tags: ["t"] });
      W.log = () => W.chats.get(W.to).after(0, 1e9);
      /** how many times beta's conversation was given a text, and how many times its agent was (the whole reply, which
       *  echoes the prompt; revision 1 is the same text as it streamed) */
      W.given = (text) => W.log().filter((e) => e.method === "chat.message" && e.params.from === "alpha" && e.params.text === text).length;
      W.replies = (text) => W.log().filter((e) => e.params.event?.type === "text_delta" && e.params.event.revision !== 1).map((e) => e.params.event.text).join("").split(`> ${text}`).length - 1;
      W.idle = () => until(() => !W.chats.isRunning(W.to), 15_000);
      W.send = (text) => W.M.send(W.from, "beta", text);
      return W;
    };
    const X = "Please run the build";

    // r3-1: queued, its turn completed, the host restarted, sent again a second later
    const W1 = mk("r3-1");
    W1.chats.send(W1.to, { id: "p1", text: "slow work" });
    W1.send(X);
    ok(W1.chats.messageState(W1.to, W1.log().find((e) => e.params.from === "alpha").params.id)?.state === "queued" && await W1.idle() && W1.given(X) === 1, "r3-1: a message waits behind a busy agent's turn, then its own turn completes");
    W1.restart(); skew += 1000;
    const again = W1.send(X);
    await W1.idle();
    ok(/already/.test(again) && W1.given(X) === 1 && W1.replies(X) === 1, "r3-1: the host restarted, sent again 1 s later: delivered once", again);
    skew += 21_000;
    ok(/^Delivered to @beta\.$/.test(W1.send(X)) && W1.given(X) === 2, "…and 20 s after its turn started, the same text is a new message");
    await W1.idle();
    W1.chats.send(W1.to, { id: "p2", text: "slow work" });
    W1.send("waiting at the restart");
    W1.restart();
    ok(/already/.test(W1.send("waiting at the restart")), "a message still queued when the host stopped runs at its next start: sent again, it's there already");
    await W1.idle();
    ok(W1.replies("waiting at the restart") === 1, "…once");
    W1.close();

    // r3-2: queued for longer than two minutes
    const W2 = mk("r3-2");
    W2.chats.send(W2.to, { id: "p1", text: "slow work" });
    W2.send(X); skew += 121_000;
    const waiting = W2.send(X);
    ok(/already waits/.test(waiting) && W2.given(X) === 1, "r3-2: still queued after 121 s, sent again: it waits once", waiting);
    await until(() => W2.log().some((e) => e.method === "chat.receipt" && e.params.state === "started"), 15_000);
    const started = W2.send(X);
    await W2.idle();
    ok(/already/.test(started) && W2.given(X) === 1 && W2.replies(X) === 1, "r3-2: its turn started after 121 s, sent again at once: delivered once", started);
    W2.close();

    // r3-3: held for longer than two minutes, another message sent meanwhile
    const W3 = mk("r3-3");
    W3.M.setPaused(true);
    W3.send(X); skew += 121_000;
    W3.send("Also check the docs");
    W3.M.setPaused(false);
    const resumed = W3.send(X);
    await W3.idle();
    ok(/already/.test(resumed) && W3.given(X) === 1 && W3.given("Also check the docs") === 1 && W3.replies(X) === 1, "r3-3: held 121 s with another sent meanwhile, resumed, sent again at once: each delivered once", resumed);
    // (the counts file of an earlier version, which kept no recent sends)
    W3.M.setPaused(true);
    W3.send("held before the upgrade");
    W3.close();
    const rates = join(W3.root, "messages", "rates.json"), d = JSON.parse(rf(rates, "utf8")).data;
    writeFileSync(rates, JSON.stringify({ v: 1, data: { recent: d.recent, sentAt: d.sentAt } }));
    W3.open();
    W3.M.setPaused(false);
    ok(/already/.test(W3.send("held before the upgrade")) && W3.given("held before the upgrade") === 1, "held under version 1 counts, the host upgraded, resumed, sent again at once: delivered once");
    await W3.idle();
    W3.close();

    // (a queue that can't be asked never says a message waits in it)
    const W4 = mk("r3-4");
    W4.chats.send(W4.to, { id: "p1", text: "slow work" });
    W4.send(X);
    W4.close();
    const meta = join(W4.root, "chats", W4.to, "meta.json");
    renameSync(meta, meta + ".away"); W4.open();
    ok(/^Not delivered/.test(W4.send(X)), "queued, the host restarted, its conversation can't be opened: sent again, it says it wasn't delivered");
    W4.close(); renameSync(meta + ".away", meta); W4.open();
    ok(/already|^Delivered/.test(W4.send(X)), "…and once it can be opened, it's delivered");
    await W4.idle();
    ok(W4.replies(X) === 1, "…once");
    W4.close();

    // (one that started a turn of its own, the host gone before that turn logged anything: it runs at the next start)
    const W6 = mk("r3-6");
    W6.send(X);
    W6.close();
    const live = join(W6.root, "chats", W6.to, "live.jsonl"), lines = rf(live, "utf8").split("\n");
    writeFileSync(live, lines.slice(0, lines.findIndex((x) => x.includes('"from":"alpha"')) + 1).join("\n") + "\n");
    W6.open();
    const dropped = W6.log().some((e) => e.method === "chat.receipt" && e.params.state === "dropped"), resent = W6.send(X);
    await W6.idle();
    ok(!dropped && /already/.test(resent) && W6.replies(X) === 1, "given to its agent as the host died: it runs at the next start, once, also when it's sent again at once", resent);
    W6.close();

    // (a resumed message that joined a queue, but the held list couldn't be written: the next try finds it queued)
    const W5 = mk("r3-5");
    W5.M.setPaused(true); W5.send(X); W5.send("another");
    W5.chats.send(W5.to, { id: "p1", text: "slow work" });
    const dir = join(W5.root, "messages"), send = W5.chats.send.bind(W5.chats);
    W5.chats.send = (...a) => { chmodSync(dir, 0o500); return send(...a); };
    W5.M.setPaused(false);
    W5.chats.send = send; chmodSync(dir, 0o700);
    const kept = W5.M.held().length;
    W5.send("a third"); skew += 121_000;
    ok(kept === 2 && W5.M.held().length === 0 && /already waits/.test(W5.send(X)) && W5.given(X) === 1, "resumed into a queue while the held list couldn't be written, tried again, sent again 121 s later: it waits once", kept);
    await W5.idle();
    W5.close();
  } finally { Date.now = real; }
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

// ---- r2-1: a turn whose agent fails to start (asynchronously) doesn't use up a handoff; and memory scopes follow
//  a conversation's tags on the assembled host
{
  const { writeFileSync, rmSync, existsSync, chmodSync: ch } = await import("node:fs");
  const flag = join(home, "agent-broken"), wrap = join(home, "claude-wrap");
  writeFileSync(wrap, `#!/bin/sh\nif [ "$1" != "--version" ] && [ -f "${flag}" ]; then echo "the agent's program is broken" >&2; exit 1; fi\nexec "${join(STUBS, "claude")}" "$@"\n`);
  ch(wrap, 0o755);
  const H2 = startHost({ dir: join(home, "state2"), name: "second", work: join(home, "work2"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: wrap, codex: join(STUBS, "codex") }, log: () => {} });
  try {
    const p2 = H2.pairingLink();
    const { client: cl } = await pairedClient({ url: `ws://127.0.0.1:${H2.transport.loopbackPort}/sagebrush`, hostId: H2.transport.keys.id, hostKey: H2.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p2.code });
    const mk = async (title) => (await cl.call("chat.create", { agent: "claude", title })).result.conversation.id;
    const [w, r] = [await mk("writer"), await mk("recipient")];
    await cl.call("messages.set", { conversation: w, handle: "writer-one", tags: ["crew", "lab"] });
    await cl.call("messages.set", { conversation: r, handle: "recipient-one", tags: ["crew"] });
    const hw = await H2.tools.call(w, "memory_write", { kind: "handoff", to: "recipient-one", description: "Pick up the zebra migration", body: "half done" });
    ok(!hw.isError, "r2-1: a handoff for the recipient", hw.text);
    const turns = () => cl.notes.filter((x) => x.method === "chat.event" && x.params.event.params.conversation === r && x.params.event.params.event?.type === "turn_finished").length;
    writeFileSync(flag, "");
    await cl.call("chat.send", { conversation: r, id: "r1", text: "hello" });
    await until(() => turns() >= 1, 15_000);
    rmSync(flag);
    await cl.call("chat.send", { conversation: r, id: "r2", text: "hello again" });
    await until(() => turns() >= 2, 15_000);
    const replies = cl.notes.map((x) => x.method === "chat.event" && x.params.event.params.conversation === r ? x.params.event.params.event?.text : undefined).filter((x) => typeof x === "string" && x.startsWith("stub reply"));
    ok(replies.some((x) => /HANDOFF for you/.test(x) && /zebra migration/.test(x)), "r2-1: its first turn failed to start (the program broke); the next turn that reaches the agent gets the handoff", replies.map((x) => x.slice(0, 120)));
    // (scopes from tags: a group note the recipient's tags put it in, and the writer's don't)
    const qa = (await cl.call("memory.write", { kind: "fact", description: "Only for the crew group", scope: "group:crew" })).result.note.id;
    ok(!(await H2.tools.call(r, "memory_read", { id: qa })).isError, "a conversation tagged crew reads a group:crew note (memory scopes follow its tags)");
    ok(/isn't in group lab/.test((await H2.tools.call(w, "memory_write", { kind: "handoff", to: "recipient-one", scope: "group:lab", description: "lab-only handoff" })).text), "a handoff in a group its recipient isn't in: refused, saying why");
    const pw = await H2.tools.call(w, "memory_write", { kind: "handoff", to: "recipient-one", description: "A private one", private: true });
    ok(/It's marked "Not for other people": an agent on an open model isn't given it/.test(pw.text) && !/open model/.test(hw.text), "a private handoff: its writer is told who won't get it", pw);
  } finally { H2.stop(); }
}

// ---- every agent has a name for messages, from when it's made (nobody has to give it one)
{
  const N = tempHome(), dir = join(N, "state"), start = () => startHost({ dir, name: "lite", work: join(N, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
  let h = start();
  try {
    const { client: cl } = await pairedClient({ url: `ws://127.0.0.1:${h.transport.loopbackPort}/sagebrush`, hostId: h.transport.keys.id, hostKey: h.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: h.pairingLink().code });
    const mk = async (title, more = {}) => (await cl.call("chat.create", { agent: "claude", title, ...more })).result.conversation.id, name = (c) => h.messages.handleOf(c), says = async (c, text) => { await cl.call("chat.send", { conversation: c, id: "m1", text }); };
    const a = await mk("Fix the Gr\u00f6bner tests!"), b = await mk("Fix the Gr\u00f6bner tests!"), c = await mk(""), d = await mk(""), e = await mk("All");
    ok(name(a) === "fix-the-grobner-tests" && name(b) === "fix-the-grobner-tests-2", "a name from its title, and never one that another agent of this host has", [name(a), name(b)]);
    ok(name(c) === "agent-1" && name(d) === "agent-2" && /^agent-\d+$/.test(name(e)), "one with no title yet, or a title that means everyone: agent-1, agent-2", [name(c), name(d), name(e)]);
    ok(h.chats.list().find((x) => x.id === a) && (await cl.call("messages.list", {})).result.agents.filter((x) => x.handle).length === 5, "the person's page is told all of them, with tags or not");
    await says(c, "Count the primes below 100");
    ok(name(c) === "count-the-primes-below" || /^count-the-primes/.test(name(c)), "its first message gives it a title: a stand-in gives way to a name from that", name(c));
    const was = name(c); await cl.call("chat.set", { conversation: c, title: "Something else" });
    ok(h.chats.get(c).meta.title === "Something else" && name(c) === was && name(a) === "fix-the-grobner-tests", "a title changed later: the name stays, as others write to it", [h.chats.get(c).meta.title, name(c)]);
    await cl.call("messages.set", { conversation: d, handle: "agent-2" }); await says(d, "Now with a title");
    ok(name(d) === "agent-2", "one the person chose stays, whatever it is");
    await cl.call("messages.set", { conversation: d, tags: ["crew"] }); await cl.call("messages.set", { conversation: e, tags: ["crew"] });
    const told = (await h.tools.call(d, "list_agents", {})).text;
    ok(told.includes(`@${name(e)}`) && /Delivered/.test((await h.tools.call(d, "send_message", { to: name(e), text: "hi" })).text), "two agents the person never named can write to each other once they share a tag", told);
    // (those of a host from before)
    const f = join(dir, "messages", "agents.json"); await h.stop();
    const old = JSON.parse(readFileSync(f, "utf8")), ags = (old.data ?? old).agents; for (const k of [a, b, e]) { delete ags[k].handle; delete ags[k].auto; } delete ags[b]; writeFileSync(f, JSON.stringify(old));
    h = start();
    ok(name(a) === "fix-the-grobner-tests" && name(b) === "fix-the-grobner-tests-2" && !!name(e) && name(d) === "agent-2" && h.messages.tagsOf(e).join() === "crew", "a host that starts with this version names those without one, and leaves the others", [a, b, c, d, e].map(name));
    const all = h.messages.directory().map((x) => x.handle); ok(all.length === 5 && new Set(all).size === 5, "no two the same", all);
    // (two of one name with a tag in common: only a file changed by hand has that)
    await h.stop();
    const two = JSON.parse(readFileSync(f, "utf8")), its = (two.data ?? two).agents; for (const k of [a, b]) its[k] = { handle: "twin", tags: ["crew"] }; writeFileSync(f, JSON.stringify(two));
    h = start();
    const l = (await h.tools.call(d, "list_agents", {})).text;
    ok((l.match(/@twin \(tags: crew\)[^\n]*you can't write to it now, two agents are called @twin/g) ?? []).length === 2 && new RegExp(`@${name(e)} \\(tags: crew\\) "All"(;|\n|$)`).test(l), "one that can't be written to is listed all the same, with the reason", l);
  } finally { await h.stop(); }
}

done();
