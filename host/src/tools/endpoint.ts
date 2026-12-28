// Where the agents' MCP servers (server.ts) reach the host, and nobody else: an HTTP endpoint for them alone. The key a call
// comes with says which conversation it's from, and nothing else in it does.
//   POST /tools/list  {}                      -> {tools}
//   POST /tools/call  {name, arguments, id?}  -> {text, isError?, images?}
//   - A call with no key, a key this host didn't give, or one for a conversation that's gone: 403. A body is at most
//     MAX_BODY bytes.
// As a rule it ends with the host, and the agents with it:
//   - on loopback, at a port chosen when the host starts. The Host header must be this loopback address (a web page can't
//     reach it by a name that resolves here).
//   - tokenFor(chat) = HMAC-SHA256(a key made when the host starts, chat), base64url. The key is never written down,
//     so tokens end with the host process; the drivers give a conversation's token to its agent only (Claude Code: in
//     its private MCP config file; Codex: in its environment, never on its command line).
// With the host's option --keepers (`stays`) the agents run on while the host is away, and it's there again for them:
//   - at a Unix socket at one place for good, in a folder only this user can enter. Never a port: while the host is away
//     any user of the computer could take it, and be given the agents' keys;
//   - with a key for each agent, of which this host keeps the hash alone (keys.ts);
//   - a call has an id, and one that's asked again isn't done again (calls.ts). These words are fixed for good: an agent's
//     tool server is as old as the agent.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { chmodSync, lstatSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { SOCKET_MAX, makePrivateFolder, socketFolders } from "../release/ask.ts";
import { openCalls, tidyCalls } from "./calls.ts";
import { isKeysFile, openKeys } from "./keys.ts";
import type { ToolTable } from "./table.ts";

export const MAX_BODY = 1 << 20;
const TOKEN_RE = /^Bearer ([A-Za-z0-9_-]{43,52})$/;

export type ToolEndpointOptions = {
  tools: ToolTable;
  /** whether a conversation still exists */
  known: (chat: string) => boolean;
  port?: number;
  /** the host's folder, for agents that outlive this host's process; `folders`, `at`: tests' own */
  stays?: { dir: string; folders?: string[]; at?: (step: string) => void };
  log?: (s: string) => void;
};
type Caller = { chat: string; key: string };

/** What it answers, wherever it listens. */
async function answer(o: ToolEndpointOptions, req: Request, who: (token: string) => Caller | null, call: (c: Caller, b: { id?: unknown; name?: unknown; arguments?: unknown }) => Promise<object | number>): Promise<Response> {
  const m = TOKEN_RE.exec(req.headers.get("authorization") ?? ""), c = m && who(m[1]);
  if (!c || !o.known(c.chat)) return new Response("no", { status: 403 });
  const path = new URL(req.url).pathname;
  if (path === "/tools/list") return Response.json({ tools: o.tools.list() });
  if (path !== "/tools/call") return new Response("not found", { status: 404 });
  const b = await req.json().catch(() => null) as { name?: unknown; arguments?: unknown; id?: unknown } | null;
  if (!b || typeof b !== "object") return new Response("bad", { status: 400 });
  const r = await call(c, b);
  return typeof r === "number" ? new Response("no", { status: r }) : Response.json(r);
}

export type ToolEndpoint = {
  /** what its agents are told: http://127.0.0.1:<port>, or unix:<path> */
  url: string;
  /** the key of an agent of this conversation that's about to start */
  give(chat: string): string;
  /** the keys this host knows, by value (secrets.ts knows the others by their form) */
  secrets(chats: readonly string[]): string[];
  /** a conversation removed: its keys stop working at once */
  forget(chat: string): void;
  /** Agents of a conversation have ended: only its `n` newest keys still let somebody in. */
  over(chat: string, n?: number): void;
  /** This one key ends (`hash`: its SHA-256 in hex): its agent has ended, or never started. */
  takeBack(chat: string, hash: string): void;
  /** The conversations whose agents run now; every other's key ends (a host's start). */
  only(chats: ReadonlySet<string>): void;
  /** Every agent is ended ("Restart all agents"): no key made till now lets anybody in. */
  endAll(): void;
  stop(): void;
};

export function startToolEndpoint(o: ToolEndpointOptions) {
  const key = randomBytes(32);
  const issued = new Map<string, string>();
  const tokenFor = (chat: string) => {
    const t = createHmac("sha256", key).update(chat).digest("base64url");
    issued.set(t, chat);
    return t;
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: o.port ?? 0,
    maxRequestBodySize: MAX_BODY,
    async fetch(req) {
      if (req.method !== "POST") return new Response("method", { status: 405 });
      if (req.headers.get("host") !== `127.0.0.1:${server.port}`) return new Response("host", { status: 421 });
      return answer(o, req, (t) => { const chat = issued.get(t); return chat ? { chat, key: t } : null; }, (c, b) => o.tools.call(c.chat, b.name, b.arguments));
    },
  });
  const forget = (chat: string) => { for (const [t, c] of issued) if (c === chat) issued.delete(t); };
  return {
    url: `http://127.0.0.1:${server.port}`,
    port: server.port,
    tokenFor, give: tokenFor, secrets: (chats: readonly string[]) => chats.map(tokenFor),
    forget,
    // (a conversation's agents all have the one key, which ends with this process)
    over() {}, takeBack() {}, only() {}, endAll() {},
    stop() { server.stop(true); },
  } satisfies ToolEndpoint & Record<string, unknown>;
}

/** Where a host's running agents reach it: the first of these a socket can be made at. Its name is this folder's alone (its
 *  real path's, however it's written). */
export function toolSockets(dir: string, folders = socketFolders(dir)): string[] {
  let real = dir; try { real = realpathSync(dir); } catch {}
  const name = `tools-${createHash("sha256").update(real).digest("hex").slice(0, 8)}.sock`;
  return folders.map((f) => join(f, name));
}

/** The endpoint that is there again after this process (`stays`), for the one host that works on the folder. Throws where no
 *  socket can be made. */
export function stayingEndpoint(o: ToolEndpointOptions & { stays: NonNullable<ToolEndpointOptions["stays"]> }): ToolEndpoint {
  const { dir } = o.stays, log = o.log ?? (() => {});
  const keys = openKeys(join(dir, "state", "tool-keys.json"), log), calls = openCalls({ dir: join(dir, "calls"), tools: o.tools, log, at: o.stays.at });
  const serve = (unix: string) => Bun.serve({
    unix, maxRequestBodySize: MAX_BODY,
    // (a tool may take long, and says nothing till it's done)
    idleTimeout: 0,
    async fetch(req) {
      if (req.method !== "POST") return new Response("method", { status: 405 });
      return answer(o, req, (t) => { const k = keys.whose(t); return k && { chat: k.chat, key: k.hash }; }, (c, b) => (typeof b.id === "string" ? calls.call(c.chat, c.key, b.id, b.name, b.arguments) : Promise.resolve(400)));
    },
  });
  // (where the running agents were told it is, before any other place)
  const all = toolSockets(dir, o.stays.folders), told = keys.socket(), was = told && basename(told) === basename(all[0]) ? told : null, refused: string[] = [];
  // (a folder that was copied or moved here: its keys are of agents that were told of the other place, where another host may well be)
  if (told && !was) { log("[tools] this folder was somewhere else before: agents that ran from there have no tools of this host's"); keys.endAll(); }
  let server: ReturnType<typeof serve> | null = null, socket = "";
  for (const p of new Set([...(was ? [was] : []), ...all])) {
    if (Buffer.byteLength(p) > SOCKET_MAX) { refused.push(`${dirname(p)}: the path is too long for a socket`); continue; }
    if (!makePrivateFolder(dirname(p))) { refused.push(`${dirname(p)}: not a folder only this user can enter`); continue; }
    try {
      // (the last host's: no other works on this folder)
      if (lstatSync(p, { throwIfNoEntry: false })?.isSocket()) rmSync(p);
      server = serve(p); chmodSync(p, 0o600); socket = p; break;
    } catch (e) { refused.push(`${dirname(p)}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`); }
  }
  if (!server) throw new Error(`no place for the agents' socket (${refused.join("; ")})`);
  if (was && was !== socket) log(`[tools] the agents that run were told of ${was}, where no socket can be made now: they have no tools of this host's till they're started again`);
  try { keys.setSocket(socket); } catch (e) { server.stop(true); throw e; }
  const tidy = () => calls.only(keys.all());
  tidy();
  return {
    url: `unix:${socket}`,
    give(chat) { const { key, gone } = keys.give(chat); if (gone.length) tidy(); return key; },
    secrets: () => [],
    forget(chat) { keys.over(chat); calls.forget(chat); },
    over(chat, n = 0) { if (keys.over(chat, n).length) tidy(); },
    takeBack(chat, hash) { if (keys.takeBack(chat, hash)) tidy(); },
    only(chats) { keys.only(chats); tidy(); },
    endAll() { keys.endAll(); tidy(); },
    // (what's asked now is asked again of the next host)
    stop() { calls.stop(); server!.stop(true); try { rmSync(socket, { force: true }); } catch {} },
  };
}

/** Without the option: what a host with it left is of no use, and lets nobody in. */
export function noStaying(dir: string, log?: (s: string) => void) {
  const f = join(dir, "state", "tool-keys.json");
  if (isKeysFile(f)) rmSync(f, { force: true });
  tidyCalls(join(dir, "calls"), () => false, log);
}
