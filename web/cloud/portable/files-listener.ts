// The files origin's listener.  Bun.serve drops the Content-Length a handler states when the body is a stream of ours,
// as every bucket read is (r2-disk.ts guardedBody): the answer goes out chunked, and the workspace refuses a download
// that doesn't state its size, so a synced file never reached a second device.  node:http sends the length as stated.
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/** Longer than a proxy keeps an idle connection (Caddy: 2 minutes), so it never sends a request into one just closed */
const KEEP_ALIVE_MS = 150_000;

/** How long a reader may take nothing of what waits for it before it's cut off: one that stopped reading would hold its
 * file and some memory for good.  It doesn't run while the file is read.  Behind a proxy the reader is the proxy, and that
 * takes nothing until about 1 MB of what it holds has gone to the visitor: hence the long time, enough at 0.6 KB/s */
const STALL_MS = 30 * 60_000;
/** Answers under way at once, from one address and in all.  Past the first the address is refused (503); past the second
 * one whose reader has left gives up its place, or else the address with the most loses its oldest, so strangers who hold
 * files open can't keep everyone else out.  One held open takes about 2 MB.  An answer is one file and lasts as long as
 * its download, so many people fit behind one address */
const PER_ADDRESS = 100, IN_ALL = 300;

/** `refusal`: headers for the 503 (the site's page must be able to read it, as it does every other answer here) */
export interface FilesLimits { stallMs?: number; perAddress?: number; inAll?: number; refusal?: Record<string, string> }
export interface FilesListener { hostname: string; port: number; stop(force?: boolean): void }

/** An answer under way: its connection as the kernel names it, for whom it is, what waited for its reader when that last
 * changed (null: nothing), and when that was */
interface Under { s: ServerResponse; conn: string; who: string; waits: string | null; since: number }

/** What the kernel still holds for the reader of each connection (/proc/net/tcp).  Only this shows a slow reader taking
 * some: the stream asks for more only once about 1 MB has gone, and under Bun socket.bytesWritten counts what is queued,
 * not what has left. */
function unsent(): Map<string, string> {
  const m = new Map<string, string>();
  for (const f of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let rows: string[] = [];
    try {
      rows = readFileSync(f, "latin1").split("\n");
    } catch {
      // (no IPv6 here)
    }
    for (const row of rows) {
      // (number, our address:port, the reader's address:port, state, unsent:unread, all in hexadecimal)
      const x = /^ *\d+: (\w+:\w+ \w+:\w+) \w+ (\w+):/.exec(row);
      if (x) m.set(x[1], x[2]);
    }
  }
  return m;
}

/** An IPv6 address's 8 groups, or null for anything else */
function groups(ip: string): number[] | null {
  if (!ip.includes(":")) return null;
  let h: string;
  try {
    // (one spelling for each address, "::" for its zeros)
    h = new URL(`http://[${ip.replace(/%.*$/, "")}]`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const [head, tail] = h.split("::").map((x) => (x ? x.split(":") : []));
  return (tail ? [...head, ...Array<string>(8 - head.length - tail.length).fill("0"), ...tail] : head).map((x) => parseInt(x, 16));
}

/** A connection as /proc/net/tcp writes it: each address as 32-bit words in the machine's own (little-endian) order */
function named(k: Socket): string {
  const end = (ip = "", port = 0) => {
    const b = groups(ip)?.flatMap((g) => [g >> 8, g & 255]) ?? ip.split(".").map(Number);
    const hex = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, "0");
    let out = "";
    for (let i = 0; i < b.length; i += 4) out += b.slice(i, i + 4).reverse().map((x) => hex(x, 2)).join("");
    return `${out}:${hex(port, 4)}`;
  };
  return `${end(k.localAddress, k.localPort)} ${end(k.remoteAddress, k.remotePort)}`;
}

type Handle = (req: Request, peer: string) => Promise<Response>;
type Who = (req: Request, peer: string) => string;
/** A place among the answers under way: called to give it back; null when that address has all of its own */
type Enter = (s: ServerResponse, conn: Socket, who: string) => (() => void) | null;

/** `handle` gets each request without a body (the files origin takes none) and its peer's address; `who`: the address a
 * request counts for (network()) */
export async function listenFiles(hostname: string, port: number, handle: Handle, who: Who = (_, peer) => peer, limits: FilesLimits = {}): Promise<FilesListener> {
  const { stallMs = STALL_MS, perAddress = PER_ADDRESS, inAll = Math.max(IN_ALL, 3 * perAddress), refusal = {} } = limits;
  // (oldest first)
  const under = new Set<Under>();
  // (how many each address has until its work here is over: one that lost its place still counts, or an address that
  // comes and goes would have more and more files looked up and read at once)
  const held = new Map<string, number>();
  const enter: Enter = (s, conn, who) => {
    const has = held.get(who) ?? 0;
    if (has >= perAddress) return null;
    if (under.size >= inAll) {
      const by = new Map<string, Under[]>();
      for (const u of under) {
        const of = by.get(u.who);
        if (of) of.push(u);
        else by.set(u.who, [u]);
      }
      // (one whose reader has left counts until its file is let go: its place goes first, so nobody loses a download)
      const last = [...under].find((u) => u.s.destroyed) ?? [...by.values()].reduce((a, b) => (b.length > a.length ? b : a))[0];
      under.delete(last);
      last.s.destroy();
    }
    const u: Under = { s, conn: named(conn), who, waits: null, since: 0 };
    under.add(u);
    held.set(who, has + 1);
    return () => {
      under.delete(u);
      const left = held.get(who)! - 1;
      if (left) held.set(who, left);
      else held.delete(who);
    };
  };
  const server = createServer({ keepAliveTimeout: KEEP_ALIVE_MS }, (q, s) => void answer(q, s, handle, who, enter, refusal));
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(port, hostname, () => {
      server.off("error", fail);
      done();
    });
  });
  // (the readers who take nothing: all that waits for them, in the stream and in the kernel, is as it was `stallMs` ago)
  const look = setInterval(() => {
    const waiting: Under[] = [];
    for (const u of under) {
      if (u.s.writableLength > 0) waiting.push(u);
      else u.waits = null;
    }
    if (!waiting.length) return;
    const kernel = unsent(), now = performance.now();
    for (const u of waiting) {
      const waits = `${u.s.writableLength} ${u.s.socket?.bytesWritten} ${kernel.get(u.conn)}`;
      if (waits !== u.waits) Object.assign(u, { waits, since: now });
      else if (now - u.since >= stallMs) u.s.destroy();
    }
  }, stallMs / 8);
  look.unref();
  return {
    hostname,
    port: (server.address() as AddressInfo).port,
    stop(force) {
      clearInterval(look);
      server.close();
      if (force) server.closeAllConnections();
    },
  };
}

/** What an address counts as: itself, or an IPv6 one's first 64 bits, which one home or one machine usually has all of */
export function network(ip: string): string {
  const g = groups(ip);
  if (!g) return ip;
  // (an IPv4 address written as IPv6)
  if (g.slice(0, 6).join() === "0,0,0,0,0,65535") return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join(".");
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
}

/** Passes a body on, and fails it when its bytes turn out more or fewer than the length stated */
function exactly(stated: string | null): (body: AsyncIterable<Uint8Array>) => AsyncIterable<Uint8Array> {
  return async function* (body) {
    let left = stated === null ? null : Number(stated);
    for await (const b of body) {
      if (left !== null && (left -= b.byteLength) < 0) throw new Error("more bytes than the length stated");
      yield b;
    }
    if (left) throw new Error("fewer bytes than the length stated");
  };
}

async function answer(q: IncomingMessage, s: ServerResponse, handle: Handle, who: Who, enter: Enter, refusal: Record<string, string>): Promise<void> {
  let r: Response, leave: ReturnType<Enter> = null;
  try {
    const headers = new Headers();
    for (let i = 0; i < q.rawHeaders.length; i += 2) headers.append(q.rawHeaders[i], q.rawHeaders[i + 1]);
    // (the path as it was sent, on a name of no meaning: the handler rebuilds it on the files origin)
    let req: Request;
    try {
      req = new Request(new URL(`http://files.invalid${q.url?.startsWith("/") ? q.url : "/"}`), { method: q.method, headers });
    } catch {
      s.writeHead(400).end();
      return;
    }
    const peer = q.socket.remoteAddress ?? "unknown";
    leave = enter(s, q.socket, network(who(req, peer)));
    if (!leave) {
      s.writeHead(503, { ...refusal, "retry-after": "5", "content-type": "text/plain; charset=utf-8" }).end("This site is sending many files to your network right now. Please try again in a few seconds.\n");
      return;
    }
    r = await handle(req, peer);
  } catch (e) {
    leave?.();
    console.error(`sagebrush: a request for a file failed: ${(e as Error)?.message ?? e}`);
    if (!s.headersSent) s.writeHead(500);
    s.end();
    return;
  }
  try {
    if (s.destroyed) {
      // (it lost its place, or its reader left, while the file was looked up)
      await r.body?.cancel();
      return;
    }
    s.writeHead(r.status, Object.fromEntries(r.headers));
    if (!r.body || q.method === "HEAD") {
      await r.body?.cancel();
      s.end();
    } else await pipeline(Readable.fromWeb(r.body as never), exactly(r.headers.get("content-length")), s);
  } catch {
    // (a read that failed, bytes that aren't the length stated, or a reader that left: the connection is cut off, so
    // what was sent never looks whole)
    s.destroy();
  } finally {
    leave();
  }
}
