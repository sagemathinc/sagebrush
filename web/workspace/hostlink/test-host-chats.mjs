// ci: web-runner order=611 runner=bun
// The page's model of a host's chats (web/workspace/hostlink/host-chats.ts) against the assembled host (host/src/main.ts)
// with the stand-in agents (host/test/stubs): the list, a conversation's events turned into the page's Thread (the
// person's messages, the turn's reply), a message queued behind a running turn and one steered into it, Stop, the model
// and thinking level, ask_person and its answer, catching up after missed notifications (nothing twice, nothing out of
// order), a message sent again with its own id, and removing a conversation.
//   bun web/workspace/hostlink/test-host-chats.mjs
import { join } from "node:path";
import { startHost } from "../../../host/src/main.ts";
import { newDevice, pairedClient } from "../../../host/test/client.mjs";
import { check, tempHome, until } from "../../../host/test/kit.mjs";
import { HostChats } from "./host-chats.ts";

const { ok, done } = check("host-chats");
const home = tempHome();
const STUBS = new URL("../../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const H = startHost({ dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });

// (the test client keeps the host's notifications in a list: they're fed to the model as a page's connection would,
//  unless `deaf`, to stand for notifications missed while offline)
let listed = 0, changed = 0, deaf = false, fed = 0;
const C = new HostChats(client, { list: () => listed++, change: () => changed++ });
const pump = setInterval(() => { for (; fed < client.notes.length; fed++) { const n = client.notes[fed]; if (!deaf) C.notify(n.method, n.params); } }, 10);
const text = (t) => t.entries.filter((e) => e.kind === "turn").flatMap((e) => e.parts.filter((p) => p.kind === "message").map((p) => p.text)).join("|");
const users = (t) => t.entries.filter((e) => e.kind === "user");
const turns = (t) => t.entries.filter((e) => e.kind === "turn");
try {
  ok((await C.refresh()) === null && C.chats.length === 0 && listed === 1, "the list: none yet");
  const made = await C.create("claude", "first");
  ok("id" in made && C.chats.some((c) => c.id === made.id && c.agent === "claude" && c.title === "first"), "create: a Claude Code conversation, in the list", made);
  const id = made.id;
  const t = await C.open(id);
  ok(t.id === id && t.entries.length === 0, "open: its thread, empty");

  // ---- a message, its turn and the reply, drawn as the page's own thread
  const s1 = await C.send(id, "hello host");
  ok(s1.state === "started", "send: it starts a turn", s1);
  ok(await until(() => text(t) === "stub reply to: hello host" && turns(t)[0]?.state === "completed", 15_000), "the turn's reply arrives in the thread, and the turn completes", text(t));
  ok(users(t).length === 1 && users(t)[0].text === "hello host" && users(t)[0].mode === "sent", "the person's message is in the thread, before the turn");
  ok(changed > 0, "each change is told to the page");

  // ---- the same message again (its own id): harmless
  const again = await C.send(id, "hello host", { id: s1.id });
  ok(again.state === "duplicate" && users(t).length === 1, "the same message sent again with its id: duplicate, nothing new", again);

  // ---- a slow turn: a message queued behind it, then one steered into it
  await C.send(id, "slow one");
  ok(await until(() => C.chats.find((c) => c.id === id)?.running === true || turns(t).at(-1)?.state === "running", 5000), "a slow turn runs");
  const q = await C.send(id, "after that");
  ok(q.state === "queued" && await until(() => users(t).find((u) => u.text === "after that")?.mode === "queued", 3000), "a message while it runs: queued for the next turn", q);
  const st = await C.send(id, "steer this", { steer: true });
  ok(["delivered", "queued"].includes(st.state) && await until(() => ["delivered", "queued"].includes(users(t).find((u) => u.text === "steer this")?.receipt ?? ""), 3000), "a steer: sent into the running turn, with the agent's receipt", st);
  ok(await until(() => text(t).includes("stub reply to: after that"), 15_000), "the queued message runs as the next turn");
  ok(users(t).find((u) => u.text === "after that")?.mode === "sent", "…and is no longer said to be waiting");

  // ---- Stop
  await C.send(id, "slow stop me");
  ok(await until(() => turns(t).at(-1)?.state === "running", 5000), "another slow turn runs");
  ok((await C.interrupt(id)) === null && await until(() => turns(t).at(-1)?.state === "interrupted", 5000), "Stop: the turn ends interrupted", turns(t).at(-1)?.state);

  // ---- model, thinking level
  ok((await C.set(id, { model: "opus", effort: "high" })) === null && C.chats.find((c) => c.id === id)?.model === "opus" && C.chats.find((c) => c.id === id)?.effort === "high", "the conversation's model and thinking level are set, and listed");
  ok(/letter or digit|option/i.test((await C.set(id, { model: "--add-dir" })) ?? ""), "a model that could be read as a flag: refused, with why");
  const m = await C.models();
  ok(m?.claude.models.some((x) => x.slug === "opus") && m.codex.models.some((x) => x.slug === "gpt-stub"), "the choices: Claude's aliases, Codex's catalog", m);

  // ---- ask_person, and its answer
  await H.tools.call(id, "ask_person", { question: "Which file?" });
  ok(await until(() => C.asking(id) === "Which file?", 3000), "the agent asks the person: the page knows, and shows it");
  await C.send(id, "the big one");
  ok(await until(() => C.asking(id) === undefined, 3000), "the person's next message answers it: no longer asking");

  // ---- missed notifications: caught up, nothing twice, nothing out of order
  ok(await until(() => turns(t).at(-1)?.state === "completed", 10_000), "(that turn completes)");
  const before = t.entries.length;
  deaf = true;
  await C.send(id, "while offline");
  ok(await until(async () => { const r = await client.call("chat.list", {}); return r.result.chats.find((c) => c.id === id)?.running === false; }, 10_000), "(a turn runs and ends while the page hears nothing)");
  deaf = false;
  await C.send(id, "back again");
  ok(await until(() => text(t).includes("stub reply to: back again"), 15_000), "back: a notified event that isn't the next one fetches what was missed first");
  ok(text(t).includes("stub reply to: while offline") && users(t).map((u) => u.text).filter((x) => x === "while offline").length === 1 && t.entries.length === before + 4, "…so the missed turn is there, once, in order", t.entries.length - before);
  const fresh = new HostChats(client);
  await fresh.refresh();
  const t2 = await fresh.open(id);
  ok(JSON.stringify(t2.entries.map((e) => e.kind === "user" ? `u:${e.text}` : `t:${e.state}`)) === JSON.stringify(t.entries.map((e) => e.kind === "user" ? `u:${e.text}` : `t:${e.state}`)), "a page opening it afresh builds the same thread from the host's log");
  // (the host keeps a catch-up page to a few MiB, so big events come in short pages: the page asks until it's caught up)
  const bigConv = await C.create("claude");
  const LB = H.chats.get(bigConv.id);
  for (let i = 0; i < 30; i++) LB.append("chat.message", { id: `big${i}`, author: "person", text: "文".repeat(64_000) });
  const fresh2 = new HostChats(client);
  await fresh2.refresh();
  const tb = await fresh2.open(bigConv.id);
  ok(users(tb).length === 30, "a conversation of big events (more than one page's bytes): a fresh page reads all of them, asking until it's caught up", users(tb).length);

  // ---- a Codex conversation, and removing
  const cx = await C.create("codex");
  const tc = await C.open(cx.id);
  await C.send(cx.id, "hi codex");
  ok(await until(() => text(tc).length > 0 && turns(tc)[0]?.state === "completed", 15_000), "a Codex conversation: its turn's reply in its thread", text(tc));
  ok((await C.remove(cx.id)) === null && !C.chats.some((c) => c.id === cx.id) && C.thread(cx.id) === undefined, "remove: gone from the list and from this page");
  ok(/no such conversation/.test((await C.send(cx.id, "x")).failed ?? ""), "…and the host no longer takes messages for it");
} finally {
  clearInterval(pump);
  client.close?.();
  H.stop();
}
done();
