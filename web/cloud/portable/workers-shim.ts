// "cloudflare:workers" for the portable runtime: the base classes the server
// classes extend, and the module-level `env` the site's Workers import.
// Registered as a Bun module before any server class loads.

/**
 * The module-level `env` of "cloudflare:workers": the server fills it with every binding before the site's Worker
 * modules are imported (sync-server.ts), then freezes it.  Empty without the site.
 */
export const portableEnv: Record<string, unknown> = {};

import { plugin } from "bun";

export class DurableObject<Env = unknown> {
  protected ctx: unknown;
  protected env: Env;
  constructor(ctx: unknown, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
}

export class WorkerEntrypoint<Env = unknown> {
  protected ctx: unknown;
  protected env: Env;
  constructor(ctx: unknown, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
}

/**
 * WebSocketPair: [client, server].  The server end is a PortableWebSocket that an object accepts
 * (ctx.acceptWebSocket); the client end only travels back in the 101 Response, to the transport, which
 * upgrades the real connection and attaches it to the server end.
 */
export class PortableClientEnd {
  constructor(readonly server: unknown) {}
}

const upgrades = new WeakMap<Response, PortableClientEnd>();
/** The client end a 101 Response carries (Bun's Response keeps no `webSocket` of its own). */
export function upgradeOf(r: Response): PortableClientEnd | undefined {
  return upgrades.get(r);
}

/** A rate-limit binding: a fixed window per key, in this process (one node needs no coordination). */
export class PortableRateLimit {
  private windows = new Map<string, { start: number; n: number }>();
  constructor(
    private readonly limit_: number,
    private readonly periodSeconds: number,
  ) {}
  async limit({ key }: { key: string }): Promise<{ success: boolean }> {
    const now = Date.now(), period = this.periodSeconds * 1000;
    let w = this.windows.get(key);
    if (!w || now - w.start >= period) {
      w = { start: now, n: 0 };
      this.windows.set(key, w);
      // (bounded memory: windows past their period are dropped as new keys come)
      if (this.windows.size > 100_000) for (const [k, v] of this.windows) if (now - v.start >= period) this.windows.delete(k);
    }
    w.n++;
    return { success: w.n <= this.limit_ };
  }
}

/**
 * FixedLengthStream (a Workers global): an identity transform that must carry exactly `expectedLength` bytes; more,
 * or fewer by its end, errors the stream, so a put reading it fails rather than storing a different length.  The sync
 * Worker's blob PUT pipes the request body through one into the bucket.
 */
export class PortableFixedLengthStream extends TransformStream<Uint8Array, Uint8Array> {
  constructor(expectedLength: number | bigint) {
    const n = Number(expectedLength);
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError("FixedLengthStream needs a length, a whole number of bytes");
    let seen = 0;
    super({
      transform(chunk, c) {
        const b = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk as ArrayBuffer);
        seen += b.byteLength;
        if (seen > n) throw new TypeError(`FixedLengthStream: more than its ${n} bytes`);
        c.enqueue(b);
      },
      flush() {
        if (seen !== n) throw new TypeError(`FixedLengthStream: ${seen} bytes, not ${n}`);
      },
    });
  }
}

let registered = false;
export function registerWorkersShim(): void {
  if (registered) return;
  registered = true;
  const Native = globalThis.Response;
  class WorkersResponse extends Native {
    constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
      super(body, init);
      if (init?.webSocket instanceof PortableClientEnd) upgrades.set(this, init.webSocket);
    }
  }
  (globalThis as { Response: typeof Response }).Response = WorkersResponse as typeof Response;
  // (the Cache API's default cache, which the site uses only for atlas pages: one that keeps nothing (web/cloud/design r2: the
  // baseline; a bounded cache only if measurement asks for one))
  // (`put` is given a clone of a response being served: its body is cancelled at once, so the unread branch of the tee
  // never buffers the file)
  if (!(globalThis as { caches?: unknown }).caches) (globalThis as Record<string, unknown>).caches = { default: { match: async () => undefined, put: async (_k: unknown, r: Response) => void (await r.body?.cancel().catch(() => {})), delete: async () => false } };
  if (!(globalThis as { FixedLengthStream?: unknown }).FixedLengthStream) (globalThis as Record<string, unknown>).FixedLengthStream = PortableFixedLengthStream;
  (globalThis as Record<string, unknown>).WebSocketPair = class {
    0: PortableClientEnd;
    1: unknown;
    constructor() {
      // (lazy import: actor.ts imports nothing from here)
      const { PortableWebSocket } = require("./actor") as typeof import("./actor");
      const server = new PortableWebSocket(null, null);
      this[1] = server;
      this[0] = new PortableClientEnd(server);
    }
  };
  plugin({
    name: "portable cloudflare:workers",
    setup(build) {
      build.module("cloudflare:workers", () => ({ exports: { DurableObject, WorkerEntrypoint, env: portableEnv }, loader: "object" }));
    },
  });
}
