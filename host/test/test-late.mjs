// ci: web-runner order=612 runner=bun
// A call held up in a frozen connection (host/src/beat.ts, transport.ts, chats.ts withdraw): refused when it comes after
// the time its client gave it, and nothing of it done; the host's sleep and a clock set by hand only ever make a call
// late; a message taken back never runs, whether it waited, or comes after; a message sent twice runs once.
//   bun host/test/test-late.mjs
import "../../web/test-own-home.mjs";
import { join } from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { APART_MS, Beats, MARGIN_MS } from "../src/beat.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("late");

// ---- the host's time, by clocks of the test's own
{
  const c = { steady: 5000, wall: 1_700_000_000_000 };
  const go = (ms) => { c.steady += ms; c.wall += ms; };
  const fresh = () => new Beats({ steady: () => c.steady, wall: () => c.wall });
  const by = (b, ms) => ({ e: b.e, t: b.t + ms });
  let B = fresh(), b = B.now();
  go(9000);
  ok(!B.late(by(b, 10_000)), "a call within its time is taken");
  go(2000);
  ok(B.late(by(b, 10_000)), "…and after it, refused");
  for (const bad of [null, 0, "x", {}, { e: b.e }, { t: 1e15 }, { e: b.e, t: "9e9" }, { e: b.e, t: NaN }, { e: "", t: 1e15 }, []]) ok(B.late(bad), "a time that isn't one: refused", bad);
  // the computer sleeps: its steady clock stands still, the wall clock doesn't
  B = fresh(); b = B.now();
  c.wall += 60_000;
  ok(B.late(by(b, 10_000)), "the host slept a minute, its steady clock standing still: a call from before is refused");
  ok(!B.late(by(B.now(), 10_000)), "…and one by the time it gives after is taken");
  // …many short ones, each under the limit
  B = fresh(); b = B.now();
  for (let i = 0; i < 40; i++) { c.wall += 400; B.now(); }
  ok(B.late(by(b, 10_000)), "many short sleeps add up: refused");
  // …and a sleep that the steady clock counts
  B = fresh(); b = B.now(); go(60_000);
  ok(B.late(by(b, 10_000)), "a sleep that both clocks count: refused");
  // the clock set, both ways, before the call's time has passed and after
  for (const [d, says] of [[3_600_000, "forward"], [-3_600_000, "back"], [-60_000, "back a minute"]]) {
    B = fresh(); b = B.now(); go(60_000); c.wall += d;
    ok(B.late(by(b, 10_000)), `the clock set ${says}: a late call is still late`);
  }
  // the most that can go unseen: the clocks as far apart as a run allows, one way as the beat was given, the other since
  for (const [ms, late] of [[MARGIN_MS, false], [MARGIN_MS + 1, true]]) {
    B = fresh(); c.wall -= APART_MS; b = B.now();
    c.wall += ms;
    ok(B.late(by(b, 0)) === late, `asleep for ${ms} ms, unseen by the steady clock, at the worst: ${late ? "refused" : "taken (the margin a client leaves)"}`);
  }
}

// ---- a host with the stand-in agents, and a page's connection
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const start = () => startHost({ dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
let H = start();
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
try {
  const device = newDevice();
  const { client, reply: hello } = await pairedClient({ ...at, device }, { kind: "browser", code: H.pairingLink().code });
  const b0 = (await client.call("ping")).result.beat;
  ok(typeof b0?.e === "string" && Number.isInteger(b0?.t), "the host gives its time", b0);
  ok(hello.result?.beat?.e === b0.e, "…with hello too", hello);
  const said = () => (existsSync(process.env.STUB_LOG) ? readFileSync(process.env.STUB_LOG, "utf8") : "");
  const chat = (await client.call("chat.create", { agent: "claude", title: "" })).result.conversation.id;
  const events = async () => (await client.call("chat.events", { conversation: chat, after: 0, max: 500 })).result.events;
  const messages = async () => (await events()).filter((e) => e.method === "chat.message").map((e) => e.params.text);
  const idle = () => until(async () => { const c = (await client.call("chat.list", {})).result.chats.find((x) => x.id === chat); return !c.running && !c.queued; }, 20_000);

  // a call after its time: refused, with the host's time now, and nothing of it done
  const late = await client.raw({ method: "chat.send", params: { conversation: chat, id: "m-late", text: "too late" }, by: { e: b0.e, t: b0.t - 1 } });
  ok(late.error?.code === -32005 && late.error.data?.reason === "late" && late.error.data.beat?.e === b0.e, "a call after its time: refused, and told so", late);
  const other = await client.raw({ method: "chat.send", params: { conversation: chat, id: "m-other", text: "another run" }, by: { e: "another", t: 1e15 } });
  ok(other.error?.code === -32005, "…and one with the time of another run of the host");
  ok((await messages()).length === 0, "…nothing of either is in the chat");
  const intime = await client.raw({ method: "chat.send", params: { conversation: chat, id: "m-1", text: "in time" }, by: { e: b0.e, t: b0.t + 60_000 } });
  ok(intime.result?.state === "started", "one within its time runs", intime);
  await idle();
  const old = await client.raw({ method: "chat.send", params: { conversation: chat, id: "m-1", text: "in time" } });
  ok(old.result?.state === "duplicate", "…and again, from a client that gives no time: taken as before, and run once", old);

  // taken back before it came: it never runs
  const c1 = await client.call("chat.cancel", { conversation: chat, id: "m-frozen" });
  ok(c1.result?.state === "withdrawn", "a message that hasn't come is taken back", c1);
  const f = await client.call("chat.send", { conversation: chat, id: "m-frozen", text: "from a frozen connection" });
  ok(f.result?.state === "withdrawn" && !(await messages()).includes("from a frozen connection"), "…and when it comes after all, it doesn't run", f);
  // …the waiting one, and only that one
  await client.call("chat.send", { conversation: chat, id: "m-2", text: "slow one" });
  await client.call("chat.send", { conversation: chat, id: "m-3", text: "waits, taken back" });
  await client.call("chat.send", { conversation: chat, id: "m-4", text: "waits, stays" });
  const c2 = await client.call("chat.cancel", { conversation: chat, id: "m-3" });
  const c3 = await client.call("chat.cancel", { conversation: chat, id: "m-2" });
  ok(c2.result?.state === "withdrawn" && c3.result?.state === "started", "a waiting one is taken back; one that runs is said to have started", [c2, c3]);
  await idle();
  const ev = await events();
  ok(ev.some((e) => e.method === "chat.receipt" && e.params.id === "m-3" && e.params.state === "dropped" && e.params.reason === "withdrawn"), "…its receipt says so");
  const replies = JSON.stringify(ev.filter((e) => e.method === "turn.event"));
  ok(replies.includes("waits, stays") && !replies.includes("waits, taken back"), "…it never ran, and the one after it did", said().slice(-400));
  const again = await client.call("chat.send", { conversation: chat, id: "m-3", text: "waits, taken back" });
  ok(again.result?.state === "withdrawn", "…nor when it's sent again with its id", again);
  ok(!!(await client.call("chat.cancel", { conversation: chat, id: "../x" })).error && !!(await client.call("chat.cancel", { conversation: "a".repeat(16), id: "m-1" })).error, "no such id, no such chat: errors");

  // …one that never came has its receipt too, once, so the host still knows after it was started again
  const withdrawn = async () => (await events()).filter((e) => e.method === "chat.receipt" && e.params.reason === "withdrawn").map((e) => e.params.id);
  await client.call("chat.cancel", { conversation: chat, id: "m-never" });
  await client.call("chat.cancel", { conversation: chat, id: "m-never" });
  ok((await withdrawn()).join() === "m-frozen,m-3,m-never", "each one taken back has one receipt in the log, its message there or not", await withdrawn());
  H.stop();
  H = start();
  const { client: c9 } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device }, { kind: "browser" });
  for (const id of ["m-never", "m-3"]) {
    const r = await c9.call("chat.send", { conversation: chat, id, text: "from another tab" });
    ok(r.result?.state === "withdrawn", `the host started again: ${id} is still taken back`, r);
  }
  const fine = await c9.call("chat.send", { conversation: chat, id: "m-9", text: "a new one" });
  ok(fine.result?.state === "started", "…and any other runs", fine);
  // …and after thousands of others, in this run of the host and the next
  await until(() => H.chats.list().find((x) => x.id === chat)?.running === false, 20_000);
  await c9.call("chat.cancel", { conversation: chat, id: "m-first" });
  const l = H.chats.get(chat), append = l.append.bind(l);
  // (as they are, but for the wait for the disk with each)
  l.append = (method, params) => append(method, params);
  for (let i = 0; i < 6000; i++) H.chats.withdraw(chat, `m-many-${i}`);
  l.append = append;
  const first = await c9.call("chat.send", { conversation: chat, id: "m-first", text: "long ago" });
  H.stop();
  H = start();
  const { client: c10 } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device }, { kind: "browser" });
  const second = await c10.call("chat.send", { conversation: chat, id: "m-first", text: "long ago" });
  ok(first.result?.state === "withdrawn" && second.result?.state === "withdrawn", "one taken back before thousands of others is still taken back, in the host's next run too", [first, second]);
} finally { H.stop(); }
done();
