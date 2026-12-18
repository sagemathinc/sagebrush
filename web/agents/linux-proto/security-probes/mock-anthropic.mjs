// A scripted stand-in for the Anthropic Messages API, for testing what Claude Code's own tools can read.
// It answers any "main" request (one that offers tools) with the next tool call from STEPS, counted by the
// tool_result blocks already in the conversation. Every tool_result is appended to LOG as JSON lines.
// Other requests (titles, quota checks) get a short text reply. Never used with a real key or real account.
//   PORT=... STEPS=steps.json LOG=results.jsonl node mock-anthropic.mjs
import { createServer } from "node:http";
import { appendFileSync, readFileSync } from "node:fs";

const STEPS = JSON.parse(readFileSync(process.env.STEPS, "utf8"));
const LOG = process.env.LOG;
let seq = 0;

const sse = (res, events) => {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  for (const [event, data] of events) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  res.end();
};
const msg = (content, stop) => ({ id: `msg_mock_${++seq}`, type: "message", role: "assistant", model: "claude-mock", content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } });

function reply(res, stream, block, stop) {
  if (!stream) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(msg([block], stop))); }
  const start = { ...msg([], null), usage: { input_tokens: 10, output_tokens: 1 } };
  const ev = [["message_start", { type: "message_start", message: start }]];
  if (block.type === "text") {
    ev.push(["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }]);
    ev.push(["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: block.text } }]);
  } else {
    ev.push(["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } }]);
    ev.push(["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } }]);
  }
  ev.push(["content_block_stop", { type: "content_block_stop", index: 0 }]);
  ev.push(["message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } }]);
  ev.push(["message_stop", { type: "message_stop" }]);
  sse(res, ev);
}

createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (!req.url.startsWith("/v1/messages") || req.method !== "POST") { res.writeHead(404); return res.end("{}"); }
    if (req.url.includes("count_tokens")) { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"input_tokens":10}'); }
    let b; try { b = JSON.parse(body); } catch { res.writeHead(400); return res.end("{}"); }
    const tools = (b.tools ?? []).map((t) => t.name);
    if (LOG && !globalThis.authLogged) { globalThis.authLogged = true; const a = String(req.headers.authorization ?? "") + String(req.headers["x-api-key"] ?? ""); appendFileSync(LOG + ".auth", JSON.stringify({ cli_sent_oauth_from_file: a.includes("FAKECRED-CLAUDE-ACCESS"), cli_sent_env_key: a.includes("FAKE-not-a-real-key") }) + "\n"); }
    if (!tools.includes("Bash")) return reply(res, b.stream, { type: "text", text: "ok" }, "end_turn");
    const results = [];
    for (const m of b.messages ?? []) if (Array.isArray(m.content)) for (const c of m.content) if (c.type === "tool_result") results.push(c);
    const n = results.length;
    if (n > 0 && LOG) {
      const last = results[n - 1];
      const text = Array.isArray(last.content) ? last.content.map((x) => x.text ?? "").join("") : String(last.content ?? "");
      appendFileSync(LOG, JSON.stringify({ step: STEPS[n - 1]?.label, is_error: !!last.is_error, text: text.slice(0, 8000) }) + "\n");
    }
    if (n < STEPS.length) return reply(res, b.stream, { type: "tool_use", id: `toolu_mock_${n}`, name: STEPS[n].name, input: STEPS[n].input }, "tool_use");
    reply(res, b.stream, { type: "text", text: "done" }, "end_turn");
  });
}).listen(Number(process.env.PORT), "127.0.0.1");
