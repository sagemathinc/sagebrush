// The search index on a big host: one conversation of about 50,000 events and 200 others, made on disk, then the index
// made from them, searched, and measured (time, size, the longest the event loop was held). Not a suite: numbers.
//   bun host/test/bench-search.mjs [turns of the long one] [others]
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ConversationLog } from "../src/chats/log.ts";
import { ChatIndex } from "../src/chats/search-index.ts";
import { chatId, filler, synthChat } from "./synth-chats.mjs";
import { tempHome } from "./kit.mjs";

const turns = Number(process.argv[2] ?? 1300), others = Number(process.argv[3] ?? 200);
const home = tempHome("sb-bench-"), chats = join(home, "chats");
let events = 0;
// (an autonomous agent's turn: many commands, each with a couple of thousand characters of output)
const say = (i) => ({ calls: 15, agent: `Answer ${i}: ${filler(i, 90)}${i === 40 ? " the needleInHaystack is at src/deep/path_to.ts" : ""}`, output: filler(i, 330) });
events += synthChat(chats, { id: chatId(1), title: "long", turns, at: Date.now() - 40 * 86_400_000, step: 60_000, say }).events;
const long = events;
for (let k = 2; k < others + 2; k++) events += synthChat(chats, { id: chatId(k), title: `chat ${k}`, turns: 12, at: Date.now() - k * 3_600_000, say: (i) => ({ calls: 3, output: filler(i * k, 150) }) }).events;
const du = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? du(join(d, e.name)) : statSync(join(d, e.name)).size), 0), mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
console.log(`${events} events (${long} in the long one), ${others + 1} chats, logs ${mb(du(chats))}`);
const logs = new Map(readdirSync(chats).map((id) => [id, new ConversationLog(join(chats, id))]));
let held = 0, last = performance.now();
const beat = setInterval(() => { const now = performance.now(); held = Math.max(held, now - last - 1); last = now; }, 1);
const make = () => new ChatIndex({ dir: join(home, "search"), ids: () => [...logs.keys()], get: (id) => logs.get(id) ?? null, log: console.log });
const caught = async (I) => { const t = performance.now(); while (!I.ready) await new Promise((r) => setTimeout(r, 5)); return performance.now() - t; };
let I = make();
console.log(`made in ${(await caught(I) / 1000).toFixed(1)} s, the event loop held ${held.toFixed(0)} ms at most; index ${mb(du(join(home, "search")))}`);
I.stop();
console.log(`…closed: ${mb(du(join(home, "search")))}`);
I = make();
console.log(`opened again: caught up in ${(await caught(I)).toFixed(0)} ms`);
const time = async (what, a) => {
  held = 0; last = performance.now();
  const ts = [];
  let r;
  for (let k = 0; k < 5; k++) { const t = performance.now(); r = await I.search(a); ts.push(performance.now() - t); }
  console.log(`${what}: first ${ts[0].toFixed(0)} ms, then ${Math.min(...ts.slice(1)).toFixed(0)} ms; ${r.hits.length}${r.more ? "+" : ""} hits, ${JSON.stringify(r).length >> 10} KB; loop held ${held.toFixed(0)} ms`);
};
await time("one far back (needleInHaystack)", { query: "needleInHaystack" });
await time("a path (deep/path_to.ts)", { query: "deep/path_to.ts" });
await time("a common word (matrix)", { query: "matrix" });
await time("two common words, never together so (matrix zebra)", { query: "matrix zebra" });
await time("two letters (ma)", { query: "ma" });
await time("two letters, nowhere (qz)", { query: "qz" });
await time("in the long one (matrix)", { query: "matrix", conversation: chatId(1) });
await time("in a short one, long ago (matrix)", { query: "matrix", conversation: chatId(others + 1) });
await time("in a short one, long ago, nowhere (matrix zebra)", { query: "matrix zebra", conversation: chatId(others + 1) });
await time("in a short one, long ago (ma)", { query: "ma", conversation: chatId(others + 1) });
await time("in the long one (needleInHaystack)", { query: "needleInHaystack", conversation: chatId(1) });
I.stop();
process.exit(0);
