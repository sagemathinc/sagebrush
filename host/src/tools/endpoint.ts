// Where the agents' MCP servers (server.ts) reach the host: an HTTP endpoint on loopback only, at a port chosen when
// the host starts. Each conversation has its own token, and the token alone says which conversation a call is from:
//   - tokenFor(chat) = HMAC-SHA256(a key made when the host starts, chat), base64url. The key is never written down,
//     so tokens end with the host process; the drivers give a conversation's token to its agent only (Claude Code: in
//     its private MCP config file; Codex: in its environment, never on its command line).
//   - A call with no token, a token this host didn't give, or one for a conversation that's gone: 403.
//   - The Host header must be this loopback address (a web page can't reach it by a name that resolves here), and a
//     body is at most MAX_BODY bytes.
//   POST /tools/list  {}                      -> {tools}
//   POST /tools/call  {name, arguments}       -> {text, isError?}
import { createHmac, randomBytes } from "node:crypto";
import type { ToolTable } from "./table.ts";

export const MAX_BODY = 1 << 20;
const TOKEN_RE = /^Bearer ([A-Za-z0-9_-]{43})$/;

export type ToolEndpointOptions = {
  tools: ToolTable;
  /** whether a conversation still exists */
  known: (chat: string) => boolean;
  port?: number;
  log?: (s: string) => void;
};

export function startToolEndpoint(o: ToolEndpointOptions) {
  const key = randomBytes(32);
  const issued = new Map<string, string>();
  const made = new Map<string, string>();
  const tokenFor = (chat: string) => {
    let t = made.get(chat);
    if (!t) { t = createHmac("sha256", key).update(chat).digest("base64url"); made.set(chat, t); issued.set(t, chat); }
    return t;
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: o.port ?? 0,
    maxRequestBodySize: MAX_BODY,
    async fetch(req) {
      if (req.method !== "POST") return new Response("method", { status: 405 });
      if (req.headers.get("host") !== `127.0.0.1:${server.port}`) return new Response("host", { status: 421 });
      const m = TOKEN_RE.exec(req.headers.get("authorization") ?? "");
      const chat = m ? issued.get(m[1]) : undefined;
      if (!chat || !o.known(chat)) return new Response("no", { status: 403 });
      const path = new URL(req.url).pathname;
      if (path === "/tools/list") return Response.json({ tools: o.tools.list() });
      if (path !== "/tools/call") return new Response("not found", { status: 404 });
      const b = await req.json().catch(() => null) as { name?: unknown; arguments?: unknown } | null;
      if (!b || typeof b !== "object") return new Response("bad", { status: 400 });
      return Response.json(await o.tools.call(chat, b.name, b.arguments));
    },
  });
  return {
    url: `http://127.0.0.1:${server.port}`,
    port: server.port,
    tokenFor,
    /** a conversation removed: its token stops working at once */
    forget(chat: string) { issued.delete(made.get(chat) ?? ""); made.delete(chat); },
    stop() { server.stop(true); },
  };
}
export type ToolEndpoint = ReturnType<typeof startToolEndpoint>;
