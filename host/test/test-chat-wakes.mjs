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
  ok(kinds(a) === "messages" && kinds(b) === "messages", "pausing watches and schedules leaves messages on");
  H.messages.setPaused(true);
  ok(await until(() => last() && kinds(a, last()) === "" && kinds(b, last()) === "", 1200), "pausing messages too leaves nothing that can wake either agent", last());
  H.messages.setPaused(false);
  H.messages.setAgent(b, { tags: [] });
  H.watches.setPaused(false);
  ok(kinds(b) === "" && kinds(a)?.includes("schedule"), "a name without any project or tag receives nothing, resumed schedules count");
  client.close();
} finally { await H.stop(); }
done();
