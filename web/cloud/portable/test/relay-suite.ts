// The hosted relay's own suite (web/cloud/hostrelay/test-hostrelay.mjs, which CI runs against Miniflare), run unchanged
// against the portable server's object runtime: its test Worker and HostRelay objects (test-entry.ts) over real
// WebSocket connections, handled as the server handles them (../sync-server.ts connect, socketHandlers).  Only its two
// ways into Miniflare are replaced here: the "miniflare" package and web/miniflare-dispatch.mjs.
//   bun web/cloud/portable/test/relay-suite.ts <run dir> [keys]      (keys: the suite of agents outside, test-hostrelay-keys.mjs)
import { plugin } from "bun";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { connect, socketHandlers } from "../sync-server";
import { PortableRuntime } from "../runtime";
import { PortableD1, gatedD1 } from "../d1";
import { PortableDiskBucket } from "../r2-disk";
import { DiskGate, setGate } from "../disk-gate";
import { registerWorkersShim, upgradeOf } from "../workers-shim";
import type { PortableWebSocket } from "../actor";

const dir = process.argv[2];
if (!dir) throw new Error("usage: relay-suite.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
for (const d of ["data", "state"]) mkdirSync(join(dir, d), { recursive: true });
setGate(new DiskGate(join(dir, "state")));
registerWorkersShim();

type Bindings = Record<string, unknown>;
const ctx = { waitUntil: (p: Promise<unknown>) => void p.catch((e) => console.error("background", e)) };

/** What the suite uses of a Miniflare: its database, a request to its Worker, its end */
class PortableMiniflare {
  private d1 = new PortableD1(join(dir, "data", "share.sqlite"));
  private runtime!: PortableRuntime;
  private server;
  /** a refused upgrade's status, which a WebSocket client isn't told: by the request's own number */
  private statuses = new Map<string, number>();
  private n = 0;
  constructor(o: { workers: { bindings: Bindings }[] }) {
    const bucket = new PortableDiskBucket(join(dir, "bucket"));
    const env = { ...o.workers[0].bindings, SHARE_BUCKET: bucket };
    const entry = import("../../hostrelay/test-entry.ts");
    const { TestHostRelay } = require("../../hostrelay/test-entry.ts") as typeof import("../../hostrelay/test-entry.ts");
    this.runtime = new PortableRuntime({
      dataDir: join(dir, "data"), stateDir: join(dir, "state"),
      classes: { HostRelay: { memory: process.env.RELAY_ON_DISK !== "1", construct: (state) => new TestHostRelay(state as never, { ...env, SHARE_DB: gatedD1(this.d1, (w) => state.beforeOutbound(w)), HOST_RELAY: this.runtime.namespace("HostRelay", state) } as never) } },
    });
    this.runtime.start();
    this.server = Bun.serve({
      hostname: "127.0.0.1", port: 0, websocket: socketHandlers,
      fetch: async (req, srv) => {
        const u = new URL(req.url), headers = new Headers(req.headers);
        const n = headers.get("x-suite-n");
        const r = await (await entry).default.fetch(new Request("https://sagebrush.test" + u.pathname + u.search, { method: req.method, headers, body: req.body, redirect: "manual", duplex: "half" } as RequestInit), { ...env, SHARE_DB: this.d1, HOST_RELAY: this.runtime.namespace("HostRelay") } as never, ctx);
        if (n) this.statuses.set(n, r.status);
        const up = upgradeOf(r);
        return up && r.status === 101 ? connect(req, srv, up.server as PortableWebSocket) : r;
      },
    });
  }
  async getD1Database() { return this.d1; }
  async dispose() { this.server.stop(true); this.runtime.closeAll(); }
  async answer(url: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
    const u = new URL(url), at = `127.0.0.1:${this.server.port}${u.pathname}${u.search}`;
    if (init.headers?.upgrade !== "websocket") return fetch(`http://${at}`, init);
    const { upgrade: _, ...headers } = init.headers;
    const n = String(++this.n);
    const ws = new WebSocket(`ws://${at}`, { headers: { ...headers, "x-suite-n": n } } as never);
    ws.binaryType = "arraybuffer";
    // (as a Worker's: nothing is delivered before accept())
    const early: Event[] = [];
    let accepted: ((e: Event) => void) | null = null;
    for (const t of ["message", "close"]) ws.addEventListener(t, (e) => (accepted ? accepted(e) : early.push(e)));
    const open = await new Promise((r) => { ws.addEventListener("open", () => r(true)); ws.addEventListener("error", () => r(false)); ws.addEventListener("close", () => r(false)); });
    if (!open) return { status: this.statuses.get(n), headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(0) };
    const listeners: Record<string, (e: Event) => void> = {};
    return {
      status: 101, headers: new Headers(),
      webSocket: {
        accept: () => { accepted = (e) => listeners[e.type]?.(e); queueMicrotask(() => { for (const e of early.splice(0)) accepted!(e); }); },
        addEventListener: (t: string, f: (e: Event) => void) => { listeners[t] = f; },
        send: (m: string | Uint8Array) => ws.send(m), close: (c: number, r: string) => ws.close(c, r),
      },
    };
  }
}

plugin({
  name: "the suite's Miniflare, here",
  setup(build) {
    build.module("miniflare", () => ({ exports: { Miniflare: PortableMiniflare, convertV4MiniflareOptions: (o: unknown) => o }, loader: "object" }));
    build.onLoad({ filter: /web\/miniflare-dispatch\.mjs$/ }, () => ({ contents: "export const dispatch = (m, url, init) => m.answer(url, init);", loader: "js" }));
  },
});
await import(`../../hostrelay/test-hostrelay${process.argv[3] === "keys" ? "-keys" : ""}.mjs` as string);
