// The files origin's listener.  Bun.serve drops the Content-Length a handler states when the body is a stream of ours,
// as every bucket read is (r2-disk.ts guardedBody): the answer goes out chunked, and the workspace refuses a download
// that doesn't state its size, so a synced file never reached a second device.  node:http sends the length as stated.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/** Longer than a proxy keeps an idle connection (Caddy: 2 minutes), so it never sends a request into one just closed */
const KEEP_ALIVE_MS = 150_000;

/** How long a reader may take nothing of an answer before it's cut off: one that stopped reading would hold its file and
 * some memory for good.  A piece is at most 512 KiB, so a slow download that moves at all (5 KB/s) isn't */
const STALL_MS = 120_000;

export interface FilesListener { hostname: string; port: number; stop(force?: boolean): void }

/** `handle` gets each request without a body (the files origin takes none) and its peer's address; `stallMs`: STALL_MS but
 * in tests */
export async function listenFiles(hostname: string, port: number, handle: (req: Request, peer: string) => Promise<Response>, stallMs = STALL_MS): Promise<FilesListener> {
  const server = createServer({ keepAliveTimeout: KEEP_ALIVE_MS }, (q, s) => void answer(q, s, handle, stallMs));
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(port, hostname, () => {
      server.off("error", fail);
      done();
    });
  });
  return {
    hostname,
    port: (server.address() as AddressInfo).port,
    stop(force) {
      server.close();
      if (force) server.closeAllConnections();
    },
  };
}

/** Passes a body on, and fails it when its bytes turn out more or fewer than the length stated; `moved`: at each piece */
function exactly(stated: string | null, moved: () => void): (body: AsyncIterable<Uint8Array>) => AsyncIterable<Uint8Array> {
  return async function* (body) {
    let left = stated === null ? null : Number(stated);
    for await (const b of body) {
      moved();
      if (left !== null && (left -= b.byteLength) < 0) throw new Error("more bytes than the length stated");
      yield b;
    }
    if (left) throw new Error("fewer bytes than the length stated");
  };
}

async function answer(q: IncomingMessage, s: ServerResponse, handle: (req: Request, peer: string) => Promise<Response>, stallMs: number): Promise<void> {
  let r: Response;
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
    r = await handle(req, q.socket.remoteAddress ?? "unknown");
  } catch (e) {
    console.error(`sagebrush: a request for a file failed: ${(e as Error)?.message ?? e}`);
    if (!s.headersSent) s.writeHead(500);
    s.end();
    return;
  }
  // (a piece is asked for once the reader has taken what came before it)
  let stall: ReturnType<typeof setTimeout> | undefined;
  const moved = () => {
    clearTimeout(stall);
    stall = setTimeout(() => s.destroy(), stallMs);
  };
  try {
    s.writeHead(r.status, Object.fromEntries(r.headers));
    if (!r.body || q.method === "HEAD") {
      await r.body?.cancel();
      s.end();
    } else {
      moved();
      await pipeline(Readable.fromWeb(r.body as never), exactly(r.headers.get("content-length"), moved), s);
    }
  } catch {
    // (a read that failed, bytes that aren't the length stated, or a reader that left: the connection is cut off, so
    // what was sent never looks whole)
    s.destroy();
  } finally {
    clearTimeout(stall);
  }
}
