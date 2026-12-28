// The MCP server an agent starts (stdio, JSON-RPC 2.0, one message per line): it relays tools/list and tools/call to
// the host's tool endpoint (endpoint.ts) and nothing else. Where the host is and the conversation's token come from
// its environment, SB_HOST_URL and SB_HOST_TOKEN, never its command line (other users of the computer can read a
// process's arguments). The token decides the conversation; this program never names one.
//   bun host/src/tools/server.ts   (started by the agent, from its MCP config)
import { request } from "node:http";

/** The host's own name for it, which no server of the person's has: sagebrush-mcp, the mathematics server that people add
 *  to their agents, is "sagebrush". Under one name Codex mixes the two entries (or refuses both), Claude Code drops
 *  theirs, and what the person allows theirs to do unasked is allowed to the host's tools too. */
export const SERVER_NAME = "sagebrush_host";
const URL_ = process.env.SB_HOST_URL ?? "", TOKEN = process.env.SB_HOST_TOKEN ?? "";
// (only the host's own loopback endpoint: a URL from anywhere else would get the token)
const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(URL_);

const out = (m: unknown) => process.stdout.write(JSON.stringify(m) + "\n");
/** A POST straight to the host on this computer. By node:http, never fetch: Bun's fetch goes by HTTP_PROXY, also for
 *  127.0.0.1, and a proxy can't reach this computer's own loopback. No redirect is followed. */
const post = (url: string, body: string) => new Promise<{ status: number; text: string }>((resolve, reject) => {
  const q = request(url, { method: "POST", agent: false, headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json", "content-length": Buffer.byteLength(body) } }, (m) => {
    const parts: Buffer[] = [];
    m.on("data", (d: Buffer) => parts.push(d));
    m.on("end", () => resolve({ status: m.statusCode ?? 0, text: Buffer.concat(parts).toString("utf8") }));
    m.on("error", reject);
    m.on("aborted", () => reject(new Error("its answer was cut short")));
  });
  q.on("error", reject);
  q.end(body);
});
async function host(path: string, body: unknown): Promise<{ ok: true; json: any } | { ok: false; text: string }> {
  if (!LOOPBACK || !TOKEN) return { ok: false, text: "This tool server isn't connected to a host (no SB_HOST_URL on loopback, or no SB_HOST_TOKEN)." };
  try {
    const r = await post(`${URL_}${path}`, JSON.stringify(body));
    return r.status >= 200 && r.status < 300 ? { ok: true, json: JSON.parse(r.text) } : { ok: false, text: `The host refused (${r.status}).` };
  } catch (e: any) { return { ok: false, text: `Couldn't reach the host: ${e?.message ?? e}` }; }
}

/** The MCP versions this server speaks, newest first: a client asking for another is answered with the newest (MCP's
 *  negotiation: the client then decides whether it can go on). */
export const MCP_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const validId = (id: unknown) => typeof id === "string" || (typeof id === "number" && Number.isFinite(id));

async function handle(m: any) {
  // (JSON-RPC 2.0 only: a message that isn't one is refused, -32600, never answered as if it were)
  if (!m || typeof m !== "object" || Array.isArray(m) || m.jsonrpc !== "2.0" || typeof m.method !== "string" || (m.id !== undefined && m.id !== null && !validId(m.id))
      || (m.params !== undefined && (m.params === null || typeof m.params !== "object"))) {
    const id = m && typeof m === "object" && validId(m.id) ? m.id : null;
    return out({ jsonrpc: "2.0", id, error: { code: -32600, message: "invalid request" } });
  }
  if (m.id === undefined || m.id === null) return; // (notifications: nothing to answer)
  if (m.method === "initialize") {
    const asked = m.params?.protocolVersion;
    return out({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: MCP_VERSIONS.includes(asked) ? asked : MCP_VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: SERVER_NAME, version: "1" } } });
  }
  if (m.method === "ping") return out({ jsonrpc: "2.0", id: m.id, result: {} });
  if (m.method === "tools/list") {
    const r = await host("/tools/list", {});
    return out({ jsonrpc: "2.0", id: m.id, result: { tools: r.ok && Array.isArray(r.json?.tools) ? r.json.tools : [] } });
  }
  if (m.method === "tools/call") {
    const r = await host("/tools/call", { name: m.params?.name, arguments: m.params?.arguments ?? {} });
    const text = r.ok ? String(r.json?.text ?? "") : r.text, isError = r.ok ? !!r.json?.isError : true;
    const pictures = (r.ok && Array.isArray(r.json?.images) ? r.json.images : []).map((x: any) => ({ type: "image", data: String(x?.data ?? ""), mimeType: String(x?.mimeType ?? "") }));
    return out({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text }, ...pictures], ...(isError ? { isError: true } : {}) } });
  }
  out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `no method ${String(m.method).slice(0, 64)}` } });
}

/** The server's loop on stdin (`bun host/src/tools/server.ts`, or the packaged `sagebrush-host tools-server`). */
export async function runToolServer() {
  let buf = "";
  const dec = new TextDecoder();
  for await (const chunk of Bun.stdin.stream()) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let m: unknown; try { m = JSON.parse(line); } catch { out({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); continue; }
      await handle(m);
    }
    if (buf.length > 4 << 20) buf = ""; // (a line that never ends: dropped)
  }
}

if (import.meta.main) await runToolServer();
