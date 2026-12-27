// What can wake each agent in chat.list, including changes sent to a page already open.
//   bun host/test/test-chat-wakes.mjs
// ci: checks.1 order=73 runner=bun
import "../../web/own-home.mjs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("chat-wakes"), home = tempHome();
const H = startHost({ dir: join(home, "host"), name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: null, codex: null }, log: () => {} });
try {
  const a = H.chats.create("claude", "Build").id, b = H.chats.create("codex", "Review").id;
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  const kinds = (id, list = H.chats.list()) => list.find((x) => x.id === id)?.wakes?.slice().sort().join();
  const last = () => client.notes.filter((m) => m.method === "chat.list").at(-1)?.params.chats;
  ok(kinds(a, (await client.call("chat.list", {})).result.chats) === "", "a new agent has no wake source");
  const r = H.watches.add(a, { kind: "time", in_minutes: 60, note: "Check again" });
  ok(await until(() => last() && kinds(a, last()) === "reminder", 1200), "arming a reminder updates an open page", last());
  const f = H.watches.add(a, { kind: "file", path: "/notes.md" });
  H.watches.add(a, { kind: "file", path: "/more.md" });
  ok(kinds(a) === "reminder,watch" && kinds(b) === "", "two file watches are listed once, on their own agent", kinds(a));
  H.watches.cancel(null, f.watch.id);
  H.watches.cancel(null, r.watch.id);
  ok(await until(() => last() && kinds(a, last()) === "watch", 1200), "ending the reminder updates the page", last());
  const s = H.sensors.propose(a, { kind: "prompt", title: "Check", prompt: "Look again", schedule: { kind: "interval", minutes: 60 } }).sensor;
  ok(kinds(a) === "watch", "a proposal alone cannot wake its agent");
  H.sensors.approve(s.id, s.proposal.sha);
  ok(kinds(a) === "schedule,watch", "an approved prompt can wake it", kinds(a));
  H.messages.setAgent(a, { handle: "build", tags: ["app"] });
  H.messages.setAgent(b, { tags: ["app"] });
  H.watches.setPaused(true);
  ok(kinds(b) === "messages", "an agent nobody named gets messages too: it has a name of its own", kinds(b));
  H.messages.setAgent(b, { handle: "review" });
  { // (each change sent the whole list to every window: with many chats, the host did nothing else)
    await new Promise((r) => setTimeout(r, 400));
    const n = () => client.notes.filter((m) => m.method === "chat.list").length, before = n();
    for (let i = 0; i < 60; i++) H.messages.setAgent(b, { handle: `review-${i}` });
    const right = await until(() => last()?.find((x) => x.id === b)?.handle === "review-59", 1200), sent = n() - before;
    H.messages.setAgent(b, { handle: "review" });
    ok(right && sent >= 1 && sent <= 4, "sixty changes at once: the list is sent a few times, and the last one is right", sent);
  }
  ok(kinds(a) === "messages" && kinds(b) === "messages", "pausing watches and schedules leaves messages on");
  H.messages.setPaused(true);
  ok(await until(() => last() && kinds(a, last()) === "" && kinds(b, last()) === "", 1200), "pausing messages too leaves nothing that can wake either agent", last());
  H.messages.setPaused(false);
  H.messages.setAgent(b, { tags: [] });
  H.watches.setPaused(false);
  ok(kinds(b) === "" && kinds(a)?.includes("schedule"), "a name without any project or tag receives nothing, resumed schedules count");
  { // (a browser that asks for the changes: only what changed, numbered; one that doesn't still gets the list)
    const link = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
    const other = (await pairedClient({ ...link, device: newDevice() }, { kind: "browser", code: H.transport.pairing().code })).client;
    await new Promise((r) => setTimeout(r, 400));
    other.notes.length = 0; // (whole lists, till it asks)
    const first = (await other.call("chat.list", { changes: true })).result, mine = new Map(first.chats.map((x) => [x.id, x])), told = () => other.notes.filter((m) => m.method === "chat.changed").map((m) => m.params);
    const lists = client.notes.filter((m) => m.method === "chat.list").length;
    H.messages.setAgent(b, { handle: "checker" });
    ok(await until(() => told().length === 1, 1200) && told()[0].n === first.n + 1 && told()[0].chats.map((x) => x.id).join() === b && told()[0].chats[0].handle === "checker" && told()[0].gone.length === 0, "a change: the one chat that changed is sent, with the next number", told());
    const c = H.chats.create("claude", "Third").id; H.chats.remove(a); H.messages.setAgent(b, { handle: "checker-2" });
    const same = () => { const m = new Map(mine); for (const x of told()) { for (const id of x.gone) m.delete(id); for (const s of x.chats) m.set(s.id, s); } return JSON.stringify([...m.values()].sort((p, q) => (p.id < q.id ? -1 : 1))) === JSON.stringify(H.chats.list().sort((p, q) => (p.id < q.id ? -1 : 1))); };
    ok(await until(same, 1500) && told().every((x, i) => x.n === first.n + 1 + i) && told().some((x) => x.gone.includes(a)) && H.chats.list().some((x) => x.id === c), "one made, one removed, one renamed: the changes in their order make the list", told());
    ok(await until(() => client.notes.filter((m) => m.method === "chat.list").length > lists, 1500) && !other.notes.some((m) => m.method === "chat.list") && client.notes.every((m) => m.method !== "chat.changed"), "…without the whole list; a browser that didn't ask for the changes gets that, as ever");
    // (an older page asks for the list between a change and its undoing, all within the moment that's told together: what it
    // has is that answer, till something comes after it)
    const meanwhile = async (first, change, undo) => {
      await new Promise((r) => setTimeout(r, 400));
      first(); change();
      const had = (await client.call("chat.list", {})).result.chats; client.notes.length = 0; undo();
      const right = () => JSON.stringify(last() ?? had) === JSON.stringify(H.chats.list());
      return [JSON.stringify(had) !== JSON.stringify(H.chats.list()), await until(right, 1500)];
    };
    const undone = await meanwhile(() => H.messages.setAgent(b, { tags: ["red"] }), () => H.messages.setAgent(b, { tags: ["blue"] }), () => H.messages.setAgent(b, { tags: ["red"] }));
    ok(undone.join() === "true,true", "an older page that asked for the list meanwhile is told when a change is undone", undone);
    let temp; const gone = await meanwhile(() => H.messages.setAgent(b, { tags: ["green"] }), () => { temp = H.chats.create("claude", "For a moment").id; }, () => H.chats.remove(temp));
    ok(gone.join() === "true,true", "…and when a new chat is gone again", gone);
    // (a hundred calls of one window that take a second in all: another window's answers don't wait for them)
    const set = H.messages.setAgent; H.messages.setAgent = (...x) => { for (const t = performance.now(); performance.now() - t < 10; ); return set(...x); };
    const many = Array.from({ length: 100 }, (_, i) => other.call("messages.set", { conversation: b, tags: [`t${i}`] })), waits = [];
    let over = false; const all = Promise.all(many).then((l) => { over = true; return l; });
    while (!over) { const t = performance.now(); await client.call("ping", {}); waits.push(Math.round(performance.now() - t)); await new Promise((r) => setTimeout(r, 5)); }
    const done1 = await all; H.messages.setAgent = set;
    ok(waits.length > 5 && Math.max(...waits) < 200, "a hundred slow calls of one window: another's are answered between them", waits);
    ok(done1.every((r) => r.result) && H.messages.directory && H.chats.list().find((x) => x.id === b).tags.join() === "t99", "…each is done, in the order they came");
    const last1 = Array.from({ length: 30 }, (_, i) => other.call("messages.set", { conversation: b, tags: [`u${i}`] })); void last1; setTimeout(() => other.close(), 0);
    await until(() => H.chats.list().find((x) => x.id === b).tags.join() === "u29", 2000);
    ok(H.chats.list().find((x) => x.id === b).tags.join() === "u29", "…also those sent just before its window went");
  }
  client.close();
} finally { await H.stop(); }
done();
