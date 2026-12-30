// Which sign-in is in use, in a host's window (page/host-facts.ts), when the chat list comes as changes: this browser isn't
// told the events of chats that aren't open here, so a turn that ends shows by the list's changes alone. The host's answers
// are made here; what is waited for is that it's asked, never a time.
//   bun web/agents/test-host-facts-turns.mjs
// ci: web-runner order=615 runner=bun
import { mock } from "bun:test";
import { check } from "../../host/test/kit.mjs";

mock.module(new URL("./page/host-update.ts", import.meta.url).pathname, () => ({ updatesOf: () => ({ told: new Set() }) }));
mock.module(new URL("../workspace/hostlink/hosts.ts", import.meta.url).pathname, () => ({ hostRecords: () => [] }));
mock.module(new URL("../workspace/hostlink/sign-out.ts", import.meta.url).pathname, () => ({ HOST_FACTS: "unused" }));
globalThis.window = globalThis;
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { factsOf } = await import("./page/host-facts.ts");
const { ok, done } = check("host-facts-turns");
const until = async (f, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await Bun.sleep(5)) if (f()) return true; return f(); };

/** A host's window open, chat "c" known to do nothing; the connection goes, "c" begins a turn, the connection is back; then
 *  the turn ends, which `last` tells. */
async function run(last) {
  let reads = 0, busy = false;
  const client = () => ({ call: async () => { reads++; return { result: { agents: [{ agent: "codex", installed: true, accounts: [{ id: "one", removable: true, inUse: busy }] }] } }; } });
  const link = { client: client(), gen: 1, record: { id: "h" }, state: new Set(), notify: new Set(), letGo: new Set() }, tell = (what, ...a) => { for (const f of link[what]) f(...a); };
  const facts = factsOf(link), inUse = () => facts.programs[0]?.accounts[0]?.inUse;
  facts.told.add(() => {});
  await until(() => inUse() === false);
  const n = reads;
  tell("notify", "chat.changed", { n: 1, chats: [{ id: "c", running: false }], gone: [] });
  await until(() => reads > n);
  link.client = null; tell("state");
  busy = true; link.gen++; link.client = client(); tell("state");
  const began = await until(() => inUse() === true);
  busy = false; tell("notify", "chat.changed", { n: 9, ...last });
  return began && (await until(() => inUse() === false));
}
ok(await run({ chats: [{ id: "c", running: false }], gone: [] }), "a turn begun while this page was away ends: the sign-in is no longer in use");
ok(await run({ chats: [], gone: ["c"] }), "…and so when its chat is removed");
done();
