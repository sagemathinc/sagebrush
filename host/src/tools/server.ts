// The MCP server an agent starts (stdio, JSON-RPC 2.0, one message per line): it relays tools/list and tools/call to
// the host's tool endpoint (endpoint.ts) and nothing else. Where the host is and the conversation's token come from
// its environment, SB_HOST_URL and SB_HOST_TOKEN, never its command line (other users of the computer can read a
// process's arguments). The token decides the conversation; this program never names one.
//   bun host/src/tools/server.ts   (started by the agent, from its MCP config)
export const SERVER_NAME = "sagebrush";
const URL_ = process.env.SB_HOST_URL ?? "", TOKEN = process.env.SB_HOST_TOKEN ?? "";
// (only the host's own loopback endpoint: a URL from anywhere else would get the token)
const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(URL_);

const out = (m: unknown) => process.stdout.write(JSON.stringify(m) + "\n");
async function host(path: string, body: unknown): Promise<{ ok: true; json: any } | { ok: false; text: string }> {
  if (!LOOPBACK || !TOKEN) return { ok: false, text: "This tool server isn't connected to a host (no SB_HOST_URL on loopback, or no SB_HOST_TOKEN)." };
  try {
    const r = await fetch(`${URL_}${path}`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.ok ? { ok: true, json: await r.json() } : { ok: false, text: `The host refused (${r.status}).` };
  } catch (e: any) { return { ok: false, text: `Couldn't reach the host: ${e?.message ?? e}` }; }
}

async function handle(m: any) {
  if (m?.id === undefined || m.id === null) return; // (notifications: nothing to answer)
  if (m.method === "initialize") return out({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: SERVER_NAME, version: "1" } } });
  if (m.method === "ping") return out({ jsonrpc: "2.0", id: m.id, result: {} });
  if (m.method === "tools/list") {
    const r = await host("/tools/list", {});
    return out({ jsonrpc: "2.0", id: m.id, result: { tools: r.ok && Array.isArray(r.json?.tools) ? r.json.tools : [] } });
  }
  if (m.method === "tools/call") {
    const r = await host("/tools/call", { name: m.params?.name, arguments: m.params?.arguments ?? {} });
    const text = r.ok ? String(r.json?.text ?? "") : r.text, isError = r.ok ? !!r.json?.isError : true;
    return out({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) } });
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
