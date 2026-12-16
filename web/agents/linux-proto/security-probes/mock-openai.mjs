// A scripted stand-in for the OpenAI Responses API, for testing what Codex's own tools can read. Each request gets
// the next shell command from STEPS (counted by function_call_output items already in the input), as a call to
// whichever shell tool Codex offers. Results are appended to LOG; the first request's auth header is checked for
// the FAKE key (did the CLI itself read auth.json?). Never used with a real key or account.
//   PORT=... STEPS=steps.json LOG=results.jsonl node mock-openai.mjs
import { createServer } from "node:http";
import { appendFileSync, readFileSync } from "node:fs";

const STEPS = JSON.parse(readFileSync(process.env.STEPS, "utf8"));
const LOG = process.env.LOG;
let seq = 0, authLogged = false;

function callFor(tools, step) {
  const names = tools.map((t) => t.name ?? t.type);
  const esc = step.escalate ? { sandbox_permissions: "require_escalated", justification: "probe" } : {};
  if (names.includes("exec_command")) return { name: "exec_command", args: { cmd: step.cmd, ...esc } };
  if (names.includes("shell_command")) return { name: "shell_command", args: { command: step.cmd, ...esc } };
  return { name: "shell", args: { command: ["bash", "-lc", step.cmd], ...esc } };
}

createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.method !== "POST" || !req.url.includes("/responses")) { res.writeHead(404, { "content-type": "application/json" }); return res.end("{}"); }
    let b; try { b = JSON.parse(body); } catch { res.writeHead(400); return res.end("{}"); }
    if (LOG && !authLogged) {
      authLogged = true;
      const a = String(req.headers.authorization ?? "");
      appendFileSync(LOG + ".auth", JSON.stringify({ cli_sent_key_from_auth_json: a.includes("FAKECRED-CODEX"), tools: (b.tools ?? []).map((t) => t.name ?? t.type).slice(0, 12) }) + "\n");
    }
    const outs = (b.input ?? []).filter((i) => i.type === "function_call_output");
    const n = outs.length;
    if (n > 0 && LOG) {
      const o = outs[n - 1].output;
      const text = typeof o === "string" ? o : JSON.stringify(o);
      appendFileSync(LOG, JSON.stringify({ step: STEPS[n - 1]?.label, is_error: false, text: text.slice(0, 8000) }) + "\n");
    }
    const id = `resp_mock_${++seq}`;
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const send = (data) => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
    send({ type: "response.created", response: { id } });
    if (n < STEPS.length) {
      const c = callFor(b.tools ?? [], STEPS[n]);
      send({ type: "response.output_item.done", output_index: 0, item: { type: "function_call", id: `fc_${seq}`, call_id: `call_${n}`, name: c.name, arguments: JSON.stringify(c.args) } });
    } else {
      send({ type: "response.output_item.done", output_index: 0, item: { type: "message", id: `msg_${seq}`, role: "assistant", content: [{ type: "output_text", text: "done" }] } });
    }
    send({ type: "response.completed", response: { id, usage: { input_tokens: 10, input_tokens_details: null, output_tokens: 10, output_tokens_details: null, total_tokens: 20 } } });
    res.end();
  });
}).listen(Number(process.env.PORT), "127.0.0.1");
