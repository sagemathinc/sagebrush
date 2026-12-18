// The fake Anthropic API for the long-context timing probe: each main request gets the next tool call, a Bash `cat` of
// a 40 KB chunk (so the conversation grows by ~10k tokens a step); the time from sending a response to receiving the
// next request (the CLI's own work: the tool, then building and sending the whole context again) is logged per step,
// with the request's size. FAKE key only. PORT=... STEPS_N=12 DIR=/path/of/chunks LOG=timing.jsonl node mock-timing.mjs
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";

const N = Number(process.env.STEPS_N ?? 12), DIR = process.env.DIR, LOG = process.env.LOG;
let sentAt = 0, seq = 0;
const sse = (res, events) => { res.writeHead(200, { "content-type": "text/event-stream" }); for (const [e, d] of events) res.write(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`); res.end(); };
const msg = (stop) => ({ id: `msg_${++seq}`, type: "message", role: "assistant", model: "claude-mock", content: [], stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } });
function reply(res, block, stop) {
  const ev = [["message_start", { type: "message_start", message: msg(null) }]];
  if (block.type === "text") {
    ev.push(["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }], ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: block.text } }]);
  } else {
    ev.push(["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } }], ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } }]);
  }
  ev.push(["content_block_stop", { type: "content_block_stop", index: 0 }], ["message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } }], ["message_stop", { type: "message_stop" }]);
  sse(res, ev);
  sentAt = performance.now();
}
createServer((req, res) => {
  const t0 = performance.now();
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (!req.url.startsWith("/v1/messages") || req.url.includes("count_tokens")) { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"input_tokens":10}'); }
    let b; try { b = JSON.parse(body); } catch { res.writeHead(400); return res.end("{}"); }
    if (!(b.tools ?? []).some((t) => t.name === "Bash")) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ ...msg("end_turn"), content: [{ type: "text", text: "ok" }] })); }
    const n = (b.messages ?? []).flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((c) => c.type === "tool_result").length;
    if (n > 0 && LOG) appendFileSync(LOG, JSON.stringify({ step: n, gap_ms: Math.round(t0 - sentAt), request_kb: Math.round(body.length / 1024) }) + "\n");
    if (n < N) return reply(res, { type: "tool_use", id: `toolu_${n}`, name: "Bash", input: { command: `cat ${DIR}/chunk${n}`, description: "read" } }, "tool_use");
    reply(res, { type: "text", text: "done" }, "end_turn");
  });
}).listen(Number(process.env.PORT), "127.0.0.1");
