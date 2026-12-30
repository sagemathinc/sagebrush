// The drive's feed (web/cloud/sync/feed.ts) on the portable server's objects and sockets: real SyncVolume objects under
// PortableRuntime, a real listener. The portable server doesn't serve the drive yet; when it does, its feed is this one.
//   bun web/cloud/portable/test/drive-feed.ts <empty dir>
// Told of a volume's move, the newest of many at once; a ping answered (by the object: this runtime answers none itself);
// anything else refused; a session signed out closed and kept out; the known end of a session closes its socket.
import { exitWithParent } from "./watchdog";
import { registerWorkersShim, upgradeOf } from "../workers-shim";
import type { PortableWebSocket } from "../actor";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

exitWithParent();
registerWorkersShim();
const { PortableRuntime } = await import("../runtime");
const { connect, socketHandlers } = await import("../sync-server");
const { DiskGate, setGate } = await import("../disk-gate");
const { SyncVolume } = await import("../../sync/volume.ts");

const dir = process.argv[2] ?? "";
if (!dir) throw new Error("usage: drive-feed.ts <empty dir>");
mkdirSync(join(dir, "state"), { recursive: true });
setGate(new DiskGate(join(dir, "state")));
let failures = 0, count = 0;
const ok = (c: unknown, what: string, detail?: unknown) => { count++; if (!c) failures++; console.log((c ? "ok   " : "FAIL ") + what + (c ? "" : "  " + JSON.stringify(detail))); };
const until = async (f: () => unknown, ms = 10_000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await Bun.sleep(20); return !!f(); };

const OWNER = "0".repeat(64), VID = "a".repeat(26);
let runtime!: InstanceType<typeof PortableRuntime>;
const env = () => ({ SHARE_DEV: "1", SYNC_ACCOUNTS: "me", SYNC_VOLUME: runtime.namespace("SyncVolume"), SYNC_ACCOUNT: { idFromName: (x: string) => x, get: () => ({ cloudDevice: async () => "session" }) } });
runtime = new PortableRuntime({ dataDir: dir, stateDir: join(dir, "state"), classes: { SyncVolume: { construct: (state) => new SyncVolume(state as never, env() as never) } } } as never);
runtime.start();
type Own = { fetch(r: Request): Promise<Response>; accountFeedMoved(a: unknown): Promise<void>; accountFeedEnd(a: unknown): Promise<void> };
const ns = runtime.namespace("SyncVolume") as unknown as { idFromName(n: string): unknown; get(id: unknown): Own };
const own = () => ns.get(ns.idFromName("own:" + OWNER));
const server = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  async fetch(req, srv) {
    const q = new URL(req.url).searchParams;
    const r = await own().fetch(new Request(req.url, { headers: { upgrade: "websocket", "x-feed-account": "me", "x-feed-owner": OWNER, "x-feed-session": q.get("s")!, "x-feed-expires": String(Date.now() + Number(q.get("ms") ?? 3600_000)) } }));
    const up = upgradeOf(r);
    return up && r.status === 101 ? connect(req, srv, up.server as PortableWebSocket) : r;
  },
  websocket: socketHandlers,
} as never);
const open = async (s: string, ms?: number) => {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/?s=${s}${ms ? "&ms=" + ms : ""}`), o = { ws, told: [] as { t: string; generation?: number }[], closed: 0 };
  ws.onmessage = (e) => o.told.push(JSON.parse(String(e.data)));
  ws.onclose = (e) => (o.closed = e.code || 1);
  await until(() => o.told.length || o.closed);
  return o;
};
try {
  const a = await open("one"), b = await open("two");
  ok(a.told[0]?.t === "hello" && b.told[0]?.t === "hello", "two browsers connect and are told hello", [a, b]);
  const began = Date.now();
  for (let g = 1; g <= 20; g++) await own().accountFeedMoved({ vid: VID, generation: g });
  // (a round at once and one more every second they took, on a slow disk several, and the last)
  const most = 3 + Math.floor((Date.now() - began) / 1000);
  await until(() => a.told.at(-1)?.generation === 20 && b.told.at(-1)?.generation === 20);
  await Bun.sleep(1200);
  ok(a.told.at(-1)?.generation === 20 && b.told.at(-1)?.generation === 20 && a.told.length - 1 <= most, "twenty moves at once: the newest, at most one message a second", [most, a.told]);
  a.ws.send('{"t":"ping"}');
  ok(await until(() => a.told.at(-1)?.t === "pong"), "a ping is answered", a.told);
  await own().accountFeedEnd({ sessions: [{ session: "two", expires: Date.now() + 3600_000 }] });
  ok((await until(() => b.closed)) && b.closed === 4401 && !a.closed, "signed out: that session's is closed, the other's isn't", [a.closed, b.closed]);
  ok((await open("two")).told.length === 0, "and it gets no other");
  a.ws.send("x");
  ok((await until(() => a.closed)) && a.closed === 4400, "anything but a ping ends it", a.closed);
  const c = await open("three", 1500);
  ok(c.told[0]?.t === "hello" && (await until(() => c.closed)) && c.closed === 4411, "at the session's known end it is closed", c);
} finally {
  server.stop(true);
  runtime.closeAll();
}
console.log(failures ? `FAIL: ${failures} of ${count}` : `ok: the drive's feed on the portable server's objects, ${count} checks`);
process.exit(failures ? 1 : 0);
