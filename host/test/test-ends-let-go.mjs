// ci: checks.1 order=114 runner=bun
// A message between agents of which nothing is known for long, or one of too many: its sender is told that it won't hear what
// became of it (messages/ends.ts letGo). Nothing is let go of in silence. And how old another computer may say that a message is.
import "../../web/own-home.mjs";
import { openEnds } from "../src/messages/ends.ts";
import { registerPeerVerbs } from "../src/verbs/peer.ts";
import { check, tempHome } from "./kit.mjs";

const home = tempHome(), { ok, done } = check("ends-let-go");
let t = 1_800_000_000_000, takes = true;
const said = [], open = (dir) => openEnds({
  dir: `${home}/${dir}`, now: () => t, times: { tick: 1e9 }, most: 150, held: () => undefined, tagsOf: () => [],
  chats: { fateOf: () => ({ is: "queued" }), stateOf: () => null, ids: () => [], openTurns: () => [] },
  handleOf: (c) => c.replace("chat-", ""), log: () => {},
  wake: (chat, line, key) => { if (!takes) return false; if (!said.some((x) => x.key === key)) said.push({ chat, line, key }); return true; },
});
const DAY = 86_400_000, send = (E, id, from = "chat-asks", to = "chat-tests") => E.sent({ id, chat: from, to, name: to.slice(5), text: `words of ${id}` }, {});
{
  let E = open("old"); send(E, "a1"); send(E, "a2"); send(E, "b1", "chat-other");
  t += 29 * DAY; E.start(); ok(!said.length, "29 days: nothing is said, it's still known who wrote", said);
  t += 2 * DAY; takes = false; E.start(); E.stop(); takes = true; E = open("old"); E.start();
  ok(said.length === 2 && said.every((x) => /^\[turn ended\] What became of your message of .* to @tests isn't known, and you won't be told any more: it's over 30 days old\./.test(x.line)) && /and 1 more of yours/.test(said.find((x) => x.chat === "chat-asks").line), "31 days: each sender is told once, in one line, also if that couldn't be written the first time", said);
  E.start(); E.stop(); E = open("old"); E.start(); ok(said.length === 2, "…and never again", said.length); E.stop();
}
{
  said.length = 0; const E = open("many"); for (let i = 0; i < 150; i++) send(E, `m${i}`, i < 50 ? "chat-first" : "chat-asks", "chat-tests");
  ok(!said.length, "as many as it keeps are all known", said.length);
  send(E, "one more"); ok(said.length === 2 && said[0].chat === "chat-first" && said.every((x) => /more than 150 messages of agents here wait to be answered/.test(x.line)), "one more: the senders of the oldest are told", said.map((x) => x.line));
  for (let i = 0; i < 90; i++) send(E, `n${i}`); ok(said.length === 2, "…of many at once, not a line for each new one", said.length); E.stop();
}
{
  const verbs = new Map(); registerPeerVerbs({ register: (v) => verbs.set(v.name, v) }, { peers: {}, messages: {}, ends: {}, speeds: () => ({}) });
  const ago = (x) => { const p = verbs.get("peer.message").params({ id: "m1", from: "one", tags: [], to: "two", text: "words", ago: x }); return "ago" in p ? p.ago : "none"; };
  const got = [3_600_000, 0, -5, 1e300, "3600000", null, [7], Number.NaN, Infinity].map(ago);
  ok(got.join() === [3_600_000, 0, 0, 3650 * DAY, "none", "none", "none", "none", "none"].join(), "how long ago it was written: a number from 0 to ten years, and anything else is as if it weren't said", got);
}
await done();
