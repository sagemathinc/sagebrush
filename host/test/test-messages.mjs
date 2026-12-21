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
import { PER_MINUTE, REPEATS } from "../src/messages/messages.ts";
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

  // ---- handoffs in memory
  const hw = await tool(a, "memory_write", { kind: "handoff", to: "@lite-tests", description: "Finish the quokka rerun", body: "it's half done" });
  const hid = /Kept as (\S+?) /.exec(hw.text)?.[1];
  ok(hid && H.memory.get(hid)?.to === "lite-tests", "a handoff for an agent by its handle", hw.text);
  ok((await tool(a, "memory_write", { kind: "handoff", to: "nobody-here", description: "x" })).isError, "a handoff for a handle that doesn't exist: refused");
  const turnFor = H.memory.forTurn(b, "anything at all", H.memory.scopesFor(), { handle: "lite-tests" });
  ok(turnFor.includes("HANDOFF for you") && turnFor.includes(hid), "the handoff reaches its agent with its next message, first", turnFor);
  ok(!H.memory.forTurn(c, "finish the quokka rerun", H.memory.scopesFor(), { handle: "lone-wolf" }).includes("HANDOFF for you"), "another agent isn't told it's for them");
  ok((await tool(c, "memory_archive", { id: hid })).isError && !(await tool(b, "memory_archive", { id: hid })).isError, "the agent it's for archives it when done; others can't");

  // ---- removing a conversation frees its handle
  await client.call("chat.remove", { conversation: c });
  ok(!(await client.call("messages.list", {})).result.agents.some((x) => x.handle === "lone-wolf"), "a removed conversation's handle is freed");
} finally {
  H.stop();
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
  const d1 = M.write({ kind: "fact", description: "The cache lives in /data", body: "x" }, A).note;
  const d2 = M.write({ kind: "fact", description: "The cache lives in /data", body: "x", scope: "global" }, A).note;
  const pin = M.write({ kind: "decision", description: "Ship on Tuesdays" }, { by: "person" }).note;
  const G = gardener({ mem: M, checker: C, graceMs: 86_400_000 });
  const r = await G.run();
  ok(M.get(merged.id).archived && !M.get(closedRecent.id).archived && !M.get(open.id).archived, "a task whose PR was merged more than a day ago: archived; closed an hour ago, or open: kept", r);
  ok(!M.get(d1.id).archived && !M.get(d2.id).archived && !M.get(pin.id).archived, "notes in different scopes aren't duplicates; the person's decision is never touched");
  const entry = M.changes().find((e) => e.action === "garden");
  ok(entry?.by === "gardener" && /its PR a\/b#93 is merged/.test(entry.summary), "its rewrite is in the change log, saying why");
  ok(M.undo(entry.id).ok && !M.get(merged.id).archived, "the person undoes it exactly");
  await G.run();
  ok(!M.get(merged.id).archived, "what the person undid, the gardener doesn't do again");
}

done();
