// The MCP server an agent starts (stdio, JSON-RPC 2.0, one message per line): it relays tools/list and tools/call to
// the host's tool endpoint (endpoint.ts) and nothing else. Where the host is and the conversation's token come from
// its environment, SB_HOST_URL and SB_HOST_TOKEN, never its command line (other users of the computer can read a
// process's arguments). The token decides the conversation; this program never names one.
//   bun host/src/tools/server.ts   (started by the agent, from its MCP config)
// Where the host may go away and come back while the agent runs on (its option --keepers: SB_HOST_URL is then
// unix:<a socket>), a call waits for it and is asked again with the same id, so it's done once (calls.ts). The agent sees a
// tool that took longer:
//   - for AWAY_MS, from when the agent asked. Codex waits 600 s for a tool, as this host starts it (agent-config.ts); Claude
//     Code 30 min for one that says nothing (its CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT). The answer has to be there before
//     either gives up, as the agent would then not know what became of it. A host that's updated is back in seconds, one
//     whose computer is slow in a minute or two;
//   - as long as the host is there and works on it, it's waited for like any tool;
//   - one call after the other, in the agent's order, so that a host needs to remember only the last. A ping is answered
//     meanwhile, and a call the agent gave up isn't asked again.
import { randomBytes } from "node:crypto";
import { lstatSync } from "node:fs";
import { request } from "node:http";
import { dirname } from "node:path";

export const SERVER_NAME = "sagebrush";
const URL_ = process.env.SB_HOST_URL ?? "", TOKEN = process.env.SB_HOST_TOKEN ?? "";
// (only the host's own loopback endpoint: a URL from anywhere else would get the token)
const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(URL_);
const SOCKET = URL_.startsWith("unix:/") ? URL_.slice(5) : null;
/** How long a call waits for a host that's away, and the list of tools (both agents wait 300 s for that). (SB_HOST_AWAY_MS:
 *  a test's own) */
export const AWAY_MS = 540_000, LIST_AWAY_MS = 240_000;
const awayMs = (most: number) => Math.min(most, Number(process.env.SB_HOST_AWAY_MS) || most);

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

// ---- a host that may be away
/** The socket is this user's, in a folder of this user's that nobody else can enter: else it isn't given the key. */
function ours(path: string): boolean {
  try { const uid = process.getuid?.() ?? 0, f = lstatSync(dirname(path)), s = lstatSync(path); return f.isDirectory() && f.uid === uid && (f.mode & 0o077) === 0 && s.isSocket() && s.uid === uid; } catch { return false; }
}
type Asked = { /** when the agent asked */ at: number; /** it doesn't want it any more */ over: boolean; stop?: () => void };
/** One request on the socket. `reached`: the host may have it. */
const once = (path: string, body: string, a: Asked) => new Promise<{ status: number; text: string } | { reached: boolean }>((resolve) => {
  if (!ours(SOCKET!)) return resolve({ reached: false });
  // (it may have been done, unless nobody was there to take the connection)
  let reached = true;
  const failed = () => { resolve({ reached }); };
  const q = request({ socketPath: SOCKET!, path, method: "POST", agent: false, headers: { host: "sagebrush-host", authorization: `Bearer ${TOKEN}`, "content-type": "application/json", "content-length": Buffer.byteLength(body) } }, (m) => {
    const parts: Buffer[] = [];
    m.on("data", (d: Buffer) => parts.push(d));
    m.on("end", () => { const text = Buffer.concat(parts).toString("utf8"); if (m.complete) resolve({ status: m.statusCode ?? 0, text }); else failed(); });
    m.on("error", failed); m.on("aborted", failed); m.on("close", failed);
  });
  q.on("error", (e: NodeJS.ErrnoException) => { if (e.code === "ENOENT" || e.code === "ECONNREFUSED" || e.code === "EACCES") reached = false; failed(); }); q.on("close", failed);
  a.stop = () => { q.destroy(); failed(); };
  q.end(body);
});
let ended = false;
const sleep = (ms: number, a: Asked) => new Promise<void>((ok) => { const t = setTimeout(() => ok(), ms); a.stop = () => { clearTimeout(t); ok(); }; });
async function ask(path: string, body: unknown, a: Asked, most: number): Promise<{ ok: true; json: any } | { ok: false; text: string }> {
  if (!TOKEN) return { ok: false, text: "This tool server isn't connected to a host (no SB_HOST_TOKEN)." };
  const text = JSON.stringify(body);
  let reached = false, tries = 0;
  for (;;) {
    const r = await once(path, text, a);
    if (a.over) return { ok: false, text: "" };
    if ("status" in r) {
      if (r.status < 200 || r.status >= 300) return { ok: false, text: r.status === 403 ? "The host refused (403): this agent's access to its tools has ended." : `The host refused (${r.status}).` };
      try { return { ok: true, json: JSON.parse(r.text) }; } catch { reached = true; }
    } else reached ||= r.reached;
    if (ended || performance.now() - a.at >= awayMs(most)) return { ok: false, text: `This host of the person's has been away for ${Math.max(1, Math.round((performance.now() - a.at) / 60_000))} min, and still is. ${reached ? "It may have done this before it went: look, before you do it again." : "Nothing was done."}` };
    await sleep(Math.min(1000, 50 * 1.5 ** tries++), a);
    if (a.over) return { ok: false, text: "" };
  }
}
/** This server's name in its calls' ids, new each time it starts; and how many it asked. */
const NAME = randomBytes(8).toString("hex");
let calls = 0;

/** The MCP versions this server speaks, newest first: a client asking for another is answered with the newest (MCP's
 *  negotiation: the client then decides whether it can go on). */
export const MCP_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const validId = (id: unknown) => typeof id === "string" || (typeof id === "number" && Number.isFinite(id));

async function handle(m: any, a: Asked = { at: 0, over: false }) {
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
    const r = await (SOCKET ? ask("/tools/list", {}, a, LIST_AWAY_MS) : host("/tools/list", {}));
    if (a.over) return;
    return out({ jsonrpc: "2.0", id: m.id, result: { tools: r.ok && Array.isArray(r.json?.tools) ? r.json.tools : [] } });
  }
  if (m.method === "tools/call") {
    const asked = { name: m.params?.name, arguments: m.params?.arguments ?? {} };
    const r = await (SOCKET ? ask("/tools/call", { ...asked, id: `${NAME}.${++calls}` }, a, AWAY_MS) : host("/tools/call", asked));
    if (a.over) return;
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
  // (with a host that may be away: what needs it, in the agent's order; anything else is answered at once)
  const waits = new Map<unknown, Asked>(); let line1: Promise<void> = Promise.resolve();
  const take = async (m: any): Promise<unknown> => {
    if (!SOCKET) return handle(m);
    if (m?.method === "notifications/cancelled" && m.jsonrpc === "2.0") { const a = waits.get(m.params?.requestId); if (a) { a.over = true; a.stop?.(); } return; }
    if (m?.method !== "tools/list" && m?.method !== "tools/call") return handle(m);
    const a: Asked = { at: performance.now(), over: false };
    if (validId(m.id)) waits.set(m.id, a);
    line1 = line1.then(async () => { if (!a.over) await handle(m, a); }).catch(() => {}).finally(() => { if (waits.get(m.id) === a) waits.delete(m.id); });
  };
  for await (const chunk of Bun.stdin.stream()) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let m: unknown; try { m = JSON.parse(line); } catch { out({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); continue; }
      await take(m);
    }
    if (buf.length > 4 << 20) buf = ""; // (a line that never ends: dropped)
  }
  // (the agent is gone: a host that's away isn't waited for)
  if (SOCKET) { ended = true; await line1; }
}

if (import.meta.main) await runToolServer();
