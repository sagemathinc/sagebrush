// The drive's feed: one WebSocket a browser holds to its account's own drive object ("own:<owner>", volume.ts), told
// "volume v is at generation n" when a commit moves a volume's HEAD, so an open page looks at once and hardly ever asks
// (web/workspace/my-files-feed.ts).  The route is GET /api/cloud/v1/feed (cloud-route.ts), which has made every check a
// request of the drive gets; what is known of a socket is in its attachment, so the object hibernates while nothing
// changes, and an idle feed costs nothing.
//
// It says ids and generations, which the server keeps already (a HEAD's), never a name, a size or whose change it was:
//   {"t":"hello","volumes":[{"vid","generation"}]}   once, on connecting: the last generation told of each volume, so a
//                                                    browser that was away knows whether it missed any
//   {"t":"volume","vid","generation"}                a commit: at most one message a volume every FEED.gapMs, the newest
// It takes nothing but {"t":"ping"}, answered {"t":"pong"} by the runtime without waking the object where it can.
//
// Close codes: 4400 a message it doesn't take; 4401 the session ended; 4403 the device was removed; 4408 more sockets
// than an account may have (the oldest goes); 4411 connect again, to be checked again (the session's known end has come,
// or what the session or device is couldn't be read, or the account's key chain has begun).
import { Bucket, RECHECK_MS } from "../../sync-protocol/protocol.ts";
import type { Namespace } from "../../sync/env.ts";
import { driveFor, type MyFilesEnv } from "./my-files-on.ts";
import { SESSION_CHECK_DUE, pastEnd, recheckMs, sessionEnd } from "./session-end.ts";
import { wire, wireText } from "./wire.ts";

/** the subprotocol the server answers with; the token and the account are offered beside it (FEED_TOKEN, FEED_ACCOUNT) */
export const ACCOUNT_FEED = "sagebrush-drive-feed";
export const FEED_TOKEN = "token.", FEED_ACCOUNT = "account.";
export const FEED = {
  /** sockets an account may have at once, one a browser */
  sockets: 20,
  /** connections an account may make: a burst, and this many a minute */
  connectBurst: 40,
  connectPerMinute: 40,
  /** the least time between two rounds of messages: at most 60 a minute to a socket, however often a volume moves */
  gapMs: 1000,
  /** volumes a hello names, the last moved first */
  helloMax: 100,
  /** messages a socket may send a minute, where the object answers the pings itself */
  pingsPerMinute: 30,
};
const PING = '{"t":"ping"}', PONG = '{"t":"pong"}';

/** What a socket carries across hibernation. */
interface Attachment {
  account: string;
  /** the account's hash */
  owner: string;
  session: string;
  /** the session's end as last read, ms */
  expires: number;
  /** when the session was last read, ms */
  checked: number;
  /** the device its cloud token named; null: the session's own token */
  device: string | null;
  opened: number;
}
/** Whether a socket is one of these: not a volume's own change feed's (volume.ts), which is of the same class of object. */
export const ofAccount = (ws: WebSocket) => "opened" in ((ws.deserializeAttachment() as object | null) ?? {});
type DeviceIs = "session" | "current" | "none";
type AccountObject = { cloudDevice(a: { device: string | null }): Promise<DeviceIs> };
declare const WebSocketRequestResponsePair: { new (request: string, response: string): unknown } | undefined;

export class VolumeFeed {
  private sql: SqlStorage;
  private connects = new Bucket(FEED.connectBurst, FEED.connectPerMinute / 60);
  private pings = new WeakMap<WebSocket, Bucket>();
  /** volumes moved and not told yet */
  private due = new Set<string>();
  private toldAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** `arm`: the object's alarm set for nextEnd, if nothing it has to do comes sooner (volume.ts) */
  constructor(private ctx: DurableObjectState, private env: MyFilesEnv, private arm: () => Promise<void>) {
    this.sql = ctx.storage.sql;
  }
  private tables() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS feed (vid TEXT PRIMARY KEY, generation INTEGER NOT NULL, at INTEGER NOT NULL)");
    // (sessions signed out: one ended while its connection was on its way here is refused too)
    this.sql.exec("CREATE TABLE IF NOT EXISTS feed_ended (session TEXT PRIMARY KEY, expires INTEGER NOT NULL)");
  }
  private ended(session: string): boolean {
    return this.sql.exec("SELECT 1 AS x FROM feed_ended WHERE session = ?", session).toArray().length > 0;
  }
  private open(tag?: string): WebSocket[] {
    return this.ctx.getWebSockets(tag).filter((ws) => ws.readyState === 1);
  }

  /** The upgrade, from the route alone, which authenticated the request: the x-feed-* headers are its own. */
  async connect(req: Request): Promise<Response> {
    const h = (k: string) => req.headers.get("x-feed-" + k) ?? "";
    const account = h("account"), owner = h("owner"), session = h("session"), expires = Number(h("expires"));
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("upgrade required", { status: 426 });
    if (!account || !owner || !session) return new Response("not from the route", { status: 403 });
    this.tables();
    if (this.connects.take(1)) return new Response("too many connections", { status: 429 });
    if (this.ended(session) || pastEnd(expires)) return new Response("this session was ended", { status: 403 });
    const had = this.open().sort((a, b) => ((a.deserializeAttachment() as Attachment | null)?.opened ?? 0) - ((b.deserializeAttachment() as Attachment | null)?.opened ?? 0));
    for (const ws of had.slice(0, Math.max(0, had.length - FEED.sockets + 1))) this.close(ws, 4408, "too many feeds for this account");
    const pair = new WebSocketPair(), ws = pair[1], now = Date.now();
    this.ctx.acceptWebSocket(ws, [`s:${session}`]);
    ws.serializeAttachment({ account, owner, session, expires, checked: now, device: h("device") || null, opened: now } satisfies Attachment);
    // (a runtime without it wakes the object for a ping: message(), below)
    const state = this.ctx as { setWebSocketAutoResponse?(p: unknown): void };
    if (state.setWebSocketAutoResponse && typeof WebSocketRequestResponsePair === "function") state.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    const volumes = this.sql.exec("SELECT vid, generation FROM feed ORDER BY at DESC, vid LIMIT ?", FEED.helloMax).toArray().map((r) => ({ vid: String(r.vid), generation: Number(r.generation) }));
    wire(ws, { t: "hello", volumes });
    await this.arm();
    return new Response(null, { status: 101, webSocket: pair[0], headers: { "sec-websocket-protocol": ACCOUNT_FEED } } as ResponseInit);
  }

  private close(ws: WebSocket, code: number, why: string) {
    try { ws.close(code, why); } catch {}
  }

  /** A volume's HEAD is at `generation` now (the volume's own object says so, after each commit). */
  async moved(a: { vid: string; generation: number }): Promise<void> {
    this.tables();
    this.sql.exec("INSERT INTO feed (vid, generation, at) VALUES (?, ?, ?) ON CONFLICT(vid) DO UPDATE SET generation = max(generation, excluded.generation), at = excluded.at", a.vid, a.generation, Date.now());
    this.due.add(a.vid);
    if (this.timer) return;
    const wait = this.toldAt + FEED.gapMs - Date.now();
    // (a clock set back never holds a message longer than the gap)
    if (wait <= 0 || wait > FEED.gapMs) return this.tell();
    this.timer = setTimeout(() => { this.timer = null; void this.tell().catch(() => {}); }, wait);
  }

  private async tell(): Promise<void> {
    const vids = [...this.due];
    this.due.clear();
    this.toldAt = Date.now();
    const texts = vids.map((vid) => JSON.stringify({ t: "volume", vid, generation: Number(this.sql.exec("SELECT generation FROM feed WHERE vid = ?", vid).toArray()[0]?.generation) }));
    const devices = new Map<string | null, Promise<DeviceIs | null>>();
    await Promise.all(this.open().map(async (ws) => {
      if (!(await this.still(ws, devices))) return;
      for (const t of texts) try { wireText(ws, t); } catch {}
    }));
  }

  /** Whether a socket may be told: its session live and its device the account's, as every request of the drive is
   *  checked; closed if not.  The session is read again only every RECHECK_MS (a sign-out says so here at once, end()). */
  private async still(ws: WebSocket, devices: Map<string | null, Promise<DeviceIs | null>>): Promise<boolean> {
    const att = ws.deserializeAttachment() as Attachment | null;
    const out = (code: number, why: string) => (this.close(ws, code, why), false);
    if (!att || !driveFor(this.env, att.account)) return out(4401, "the drive isn't open to this account");
    if (pastEnd(att.expires)) return out(SESSION_CHECK_DUE, "connect again");
    const now = Date.now();
    if (now - att.checked >= recheckMs(this.env, RECHECK_MS)) {
      const end = await sessionEnd(this.env, att.session, att.account, false);
      if (end === "gone") return out(4401, "session ended");
      if (end === "unknown" || pastEnd(end)) return out(SESSION_CHECK_DUE, "connect again");
      att.expires = end;
      att.checked = now;
      ws.serializeAttachment(att);
    }
    if (!devices.has(att.device)) devices.set(att.device, this.device(att.owner, att.device));
    const is = await devices.get(att.device)!;
    if (is === "none" && att.device !== null) return out(4403, "this device was removed");
    if (is !== (att.device === null ? "session" : "current")) return out(SESSION_CHECK_DUE, "connect again");
    // (said meanwhile, during the reads above)
    if (this.ended(att.session)) return out(4401, "session ended");
    return !pastEnd(att.expires) && ws.readyState === 1;
  }
  private async device(owner: string, device: string | null): Promise<DeviceIs | null> {
    const ns = this.env.SYNC_ACCOUNT as unknown as Namespace<AccountObject> | undefined;
    return ns ? ns.get(ns.idFromName("acct:" + owner)).cloudDevice({ device }).catch(() => null) : null;
  }

  /** Sessions signed out: their sockets closed, and none opened for them after. */
  end(a: { sessions: { session: string; expires: number }[] }): void {
    this.tables();
    this.sql.exec("DELETE FROM feed_ended WHERE expires < ?", Date.now());
    for (const s of a.sessions) {
      this.sql.exec("INSERT INTO feed_ended (session, expires) VALUES (?, ?) ON CONFLICT(session) DO UPDATE SET expires = max(expires, excluded.expires)", s.session, s.expires);
      for (const ws of this.open(`s:${s.session}`)) this.close(ws, 4401, "session ended");
    }
  }

  message(ws: WebSocket, raw: string | ArrayBuffer): void {
    let b = this.pings.get(ws);
    if (!b) this.pings.set(ws, (b = new Bucket(FEED.pingsPerMinute, FEED.pingsPerMinute / 60)));
    if (raw !== PING || b.take(1)) return this.close(ws, 4400, "the feed takes no messages");
    wire(ws, { t: "pong" });
  }

  /** The sockets whose session's known end has come, closed: a session extended since connects again. */
  closeEnded(): void {
    for (const ws of this.open()) if (pastEnd((ws.deserializeAttachment() as Attachment | null)?.expires)) this.close(ws, SESSION_CHECK_DUE, "connect again");
  }
  /** When the next of them comes to that; Infinity: none is open. */
  nextEnd(): number {
    return Math.min(...this.open().map((ws) => (ws.deserializeAttachment() as Attachment | null)?.expires).filter((end): end is number => !pastEnd(end)));
  }
  /** A volume that is gone is told of no more. */
  forget(vid: string): void {
    this.tables();
    this.due.delete(vid);
    this.sql.exec("DELETE FROM feed WHERE vid = ?", vid);
  }
}
