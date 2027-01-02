// A model's server that sends nothing (agents/openmodel/pi.ts fetchFor): on the person's own computer or network it's waited
// for until they stop it; a company's ends after a while, before an answer or in the middle of one. Made-up servers.
//   bun host/test/test-openmodel-silent.mjs
// ci: checks.1 order=102 runner=bun
import "../../web/own-home.mjs";
import { isNear } from "../src/agents/openmodel/models.ts";
import { fetchFor, piOpenAI, runAgentPi } from "../src/agents/openmodel/pi.ts";
import { silentMs } from "../src/agents/openmodel/words.ts";
import { check, until } from "./kit.mjs";

const { ok, done } = check("openmodel-silent");
ok(silentMs() === 360_000, "a company's server may be silent for 6 minutes");
process.env.SB_OPENMODEL_SILENT_MS = "300"; process.env.SB_OPENMODEL_RETRY_MS = "20";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), enc = new TextEncoder();
const ev = (delta, finish_reason = null) => enc.encode(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
const gone = [];
// what comes, and the silence before it, in ms (-1: nothing more, ever)
const plans = {
  late: [[700, ev({ role: "assistant", content: "Late " })], [700, ev({ content: "WORD" })], [0, ev({}, "stop")], [0, enc.encode("data: [DONE]\n\n")]],
  steady: [...Array.from({ length: 8 }, (_, i) => [100, ev({ ...(i ? {} : { role: "assistant" }), content: `s${i} ` })]), [0, ev({}, "stop")], [0, enc.encode("data: [DONE]\n\n")]],
  half: [[0, ev({ role: "assistant", content: "Half " })], [-1]],
};
const S = Bun.serve({ port: 0, idleTimeout: 0, hostname: "127.0.0.1", async fetch(r) {
  const way = new URL(r.url).pathname.split("/")[1];
  r.signal.addEventListener("abort", () => gone.push(way));
  if (way === "never") return new Promise(() => {});
  if (way === "error") return new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode('{"error":')); } }), { status: 400 });
  // (the head comes late too)
  if (way === "late") await sleep(700);
  const plan = [...plans[way]];
  return new Response(new ReadableStream({ async pull(c) { const x = plan.shift(); if (!x) return c.close(); if (x[0] < 0) return new Promise(() => {}); await sleep(x[0]); c.enqueue(x[1]); } }), { headers: { "content-type": "text/event-stream" } });
} });
const run = async (way, { company = false, stop } = {}) => {
  const ac = new AbortController(), t0 = performance.now(); if (stop) setTimeout(() => ac.abort(), stop);
  const spec = piOpenAI({ base: `http://127.0.0.1:${S.port}/${way}`, key: () => "", model: "m", openrouter: company });
  const r = await Promise.race([runAgentPi(spec, { call: async () => ({ text: "" }) }, "hello", { specs: [], tools: [], system: "s", maxSteps: 2, maxTokens: 64, signal: ac.signal }), sleep(5000).then(() => ({ stop: "HANGS", errors: [] }))]);
  return { stop: r.stop, answer: r.answer, why: r.errors.at(-1), ms: Math.round(performance.now() - t0) };
};
try {
  ok(["http://localhost:11434/v1", "http://127.0.0.1:8080", "http://192.168.1.5/v1", "https://10.0.0.2/v1", "http://gpu.local:8000/v1", "http://[::1]:1/v1"].every(isNear) && !["https://openrouter.ai/api/v1", "https://api.x.ai/v1", "https://localhost.example.com/v1", "https://10.0.0.2.example.com", "x"].some(isNear), "which addresses are the person's own computers");
  const [late, steady, never, half, error, cLate, cSteady] = await Promise.all([run("late"), run("steady", { company: true }), run("never", { company: true }), run("half", { company: true }), run("error", { company: true }), run("late", { company: true }), run("steady")]);
  ok(late.stop === "final" && late.answer === "Late WORD" && late.ms > 2000, "the person's own, silent before its answer and in it for longer than a company's may be: waited for", late);
  ok(never.stop === "error" && /timed out/.test(never.why) && never.ms < 2000, "a company's that never answers: ended, and that's said", never);
  ok(half.stop === "error" && /timed out/.test(half.why) && half.ms < 2000, "…also in the middle of an answer", half);
  ok(error.stop === "error" && error.ms < 4000, "…and in the middle of an error's text", error);
  ok(cLate.stop === "error", "…and one that would have answered later", cLate);
  ok(steady.stop === "final" && steady.answer?.trim().endsWith("s7") && steady.ms > 700 && cSteady.answer === steady.answer, "one whose whole answer takes longer, but never stops for so long: not ended", steady);
  const n = gone.length, own = await run("never", { stop: 500 }), mid = await run("half", { stop: 500 });
  ok(own.stop === "aborted" && own.ms < 1500 && mid.stop === "aborted" && mid.ms < 1500 && await until(() => gone.length >= n + 2, 3000), "the person's Stop ends the wait at once, before an answer and in it, and the server is told", [own, mid, gone]);
  process.env.SB_OPENMODEL_SILENT_MS = "60000";
  const m = gone.length, cs = [await run("never", { company: true, stop: 100 }), await run("half", { company: true, stop: 100 })];
  ok(cs.every((x) => x.stop === "aborted" && x.ms < 1500) && await until(() => gone.length >= m + 2, 3000), "…a company's too, long before its time is up", [cs, gone]);
  process.env.SB_OPENMODEL_SILENT_MS = "300";
  const slow = (await fetchFor(`http://127.0.0.1:${S.port}/steady`, {}, 300)).body.getReader(); let text = "", parts = 0, broke = null;
  try { for (let r; !(r = await slow.read()).done;) { text += Buffer.from(r.value).toString(); if (++parts === 2) await sleep(700); } } catch (e) { broke = e.message; }
  ok(text.includes("[DONE]") && parts > 2 && !broke, "a reader that takes its time isn't a silent server", [parts, broke, text.slice(-60)]);
  // (limits of Bun's fetch and of the SDK are minutes long: that neither is set is seen from what they're given)
  const was = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout }, given = [], waits = [];
  globalThis.fetch = Object.assign((u, i) => { given.push(i?.timeout); return was.fetch(u, i); }, was.fetch); globalThis.setTimeout = Object.assign((f, ms, ...a) => { waits.push(ms); return was.setTimeout(f, ms, ...a); }, was.setTimeout);
  try { await run("steady"); await run("steady", { company: true }); } finally { Object.assign(globalThis, was); }
  ok(given.length === 2 && given.every((t) => t === false) && waits.includes(2_147_483_647) && !waits.some((ms) => ms > 5000 && ms < 2_147_483_647), "no other limit underneath: not the 6 minutes of Bun's fetch, nor the SDK's 10", [given, waits]);
} finally { S.stop(true); }
done();
