// Short pages of a chat and the event behind each row. Run with bun host/test/test-brief.mjs
// ci: checks.1 order=65 runner=bun
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isDeepStrictEqual as same } from "node:util";
import { ConversationLog } from "../src/chats/log.ts";
import { ListChanges } from "../src/chats/list-changes.ts";
import { ERR } from "../src/protocol.ts";
import { VerbTable } from "../src/verbs.ts";
import { registerChatVerbs } from "../src/verbs/chat.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("brief");
const conversation = "abcdefghijklmnop", dir = join(tempHome(), conversation);
const log = new ConversationLog(dir, { id: conversation, title: "", agent: "claude", created: 1, updated: 1, log: 1, session: randomUUID(), started: false });
const table = new VerbTable(), live = { old: [], short: [], full: [] };
const changes = new ListChanges(() => [], (make) => {
  for (const [id, events] of Object.entries(live)) { const m = make(id); if (m) events.push(m.params.event); }
});
registerChatVerbs(table, { get: (id) => id === conversation ? log : undefined, waitingBefore: () => [] }, undefined, undefined, undefined, () => changes);
const call = (name, p, kind = "browser", conn) => table.call(name, { conversation, ...p }, { peer: { kind }, conn });
const follow = (id, brief) => call("chat.follow", { conversations: [conversation], brief }, "browser", { id, onClose() {} });
await follow("short", true); await follow("full", false);
log.onEvent = (e) => changes.happened(conversation, e);
const add = (event, turn_id = "one") => log.append("turn.event", { turn_id, event });
const usage = (n) => ({ type: "turn_usage", usage: { input_tokens: n, output_tokens: 3 }, models: [{ name: "m".repeat(400) }] });
const input = "λ".repeat(200), body = "字".repeat(200), diff = { path: "a", before: "", after: "" };
diff.after = "a".repeat(1000 - JSON.stringify(diff).length);
const large = { ...diff, after: diff.after + "b" };
log.append("chat.message", { text: body.repeat(3) });
add({ type: "tool_call_started", call: "c", input: input + "a" });
add(usage(1));
add({ type: "tool_output", call: "c", text: body.repeat(2) });
add({ type: "tool_call_finished", call: "c", body: body + "x", body_cut: true, diff: large, summary: "OK" });
log.close();
add(usage(2));
add({ type: "tool_call_started", input });
add({ type: "tool_call_finished", body, diff });
add(usage(3));
log.close();
add(usage(4), "two");
add({ type: "tool_call_finished", call: "d", body: "", diff: large }, "two");
add({ type: "tool_call_finished", call: "e", body: body + "y", diff }, "two");
const full = structuredClone(log.after(0)), expected = structuredClone(full);
const ev = (seq) => expected[seq - 1].params.event;
Object.assign(ev(2), { input, input_left: 201 });
for (const n of [5, 11]) { delete ev(n).diff; ev(n).diff_left = 1001; }
for (const n of [5, 12]) { delete ev(n).body; ev(n).body_left = 201; }
const single = structuredClone(expected);
for (const n of [3, 6]) expected[n - 1].params.event = { type: "turn_usage", left: true };
const page = async (p = {}) => (await call("chat.events", { brief: true, ...p })).result;
const first = await page(), last = await page({ end: true });
ok(first.brief && last.brief && first.last === full.length && same(first.events, expected) && same(last.events, expected), "forward and backward across chunks and live events, every seq, only long fields and earlier usage of the same turn left out");
ok((await page({ after: full.length })).brief === true, "an empty page says it knows brief too");
ok(same(live.short, single) && same(live.full, full) && same(live.old, full), "only a connection following in brief gets short events, streamed output and live usage whole");
await follow("short", false); changes.happened(conversation, full[4]);
ok(same(live.short.at(-1), full[4]) && same(live.short[4], single[4]), "the same connection can go back to full events");
const originals = await Promise.all(full.map(async (e) => (await call("chat.body", { seq: e.seq })).result?.event));
ok(same(originals, full) && same((await page({ brief: false })), { events: full, last: full.length }) && same(new ConversationLog(dir).after(0), full), "each original event by number, older pages and the log on disk stay whole");
const bytes = (l) => Buffer.byteLength(JSON.stringify(l));
for (const end of [false, true]) {
  const range = { after: 1, end, ...(end ? { before: 8 } : { max: 6 }) };
  const want = expected.slice(1, 7); want[4] = full[5];
  const exact = await page({ ...range, bytes: bytes(want) }), under = await page({ ...range, bytes: bytes(want) - 1 });
  ok(same(exact.events, want) && same(under.events, end ? want.slice(1) : want.slice(0, -1)), `bytes count the returned JSON including the last usage on this page (${end ? "back" : "forward"})`);
  const tiny = await page({ after: 4, end, before: 6, bytes: 1 });
  ok(same(tiny.events, [expected[4]]), "even one larger than the page makes progress, in brief");
}
for (const kind of ["outside", "host"]) {
  const denied = await call("chat.body", { seq: 5 }, kind);
  ok(denied.error?.code === ERR.NOT_ALLOWED && denied.error.code === (await call("chat.events", {}, kind)).error?.code, `${kind} has no access to either`);
}
for (const p of [{ seq: 0 }, { seq: 1.5 }, {}, { seq: 13 }, { conversation: "aaaaaaaaaaaaaaaa", seq: 1 }])
  ok((await call("chat.body", p)).error?.code === ERR.BAD_PARAMS, "no such event or chat", p);
await done();
