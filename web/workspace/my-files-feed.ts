// The browser's end of the drive's feed (web/cloud/sync/feed.ts): one WebSocket, held by the one tab that syncs My files
// (my-files.ts), told that a volume is at a new generation, so changes made elsewhere are looked for as they happen and
// the timed look is only for a message that got lost.
//
// What an open browser asks of Cloud in an hour with nothing changing: 720 looks when it looked every 5 s, 120 at every
// 30 s; with the feed up, 12 looks (MY_FILES.pullUpMs), about 4 tokens, and 72 pings, which the server's runtime answers
// without waking anything. A change costs one look in each other open browser.
//
// - Up only once the server has said hello: a proxy that takes the connection and passes nothing on is no feed.
// - Lost, it connects again: soon at first, then less and less often, at random within each wait, so that a server's
//   restart doesn't bring every browser back at once; where it never once came up (WebSockets blocked), hardly at all.
// - The browser asleep, its network changed or the page shown again (check): a socket that may have died without a word is
//   asked, or, after a sleep, replaced at once. The hello says what each volume is at, so nothing missed is missed for long.
// - Signed out, or this device removed: over, until a sync works again (start).
import { CloudError } from "./cloud-client";

export const FEED = {
  /** a ping this often: a dead connection is found, and a live one not dropped for being idle on its way */
  pingMs: 50_000,
  /** its answer waited for this long; this long when the page was just shown or its network is just back */
  pongMs: 10_000,
  checkMs: 5000,
  /** the hello waited for this long */
  helloMs: 15_000,
  /** a ping this much late: the browser slept (a hidden page's timers are up to a minute late) */
  sleptMs: 75_000,
  /** the first wait before connecting again, doubled each time, up to maxMs, or blockedMs where it never came up */
  firstMs: 4000,
  maxMs: 5 * 60_000,
  blockedMs: 30 * 60_000,
  /** up this long, the waits start over */
  steadyMs: 60_000,
  /** the account has more browsers open than may have a feed: this one leaves its place for this long */
  fullMs: 15 * 60_000,
};
const PING = '{"t":"ping"}';
/** the close codes that end it (feed.ts): the session ended, the device removed; and the account's sockets too many */
const OVER = new Set([4401, 4403]), FULL = 4408;

export type FeedHost = {
  /** where to connect, and as whom; `fresh`: the last token may be why it failed */
  where(fresh: boolean): Promise<{ url: string; protocols: string[] }>;
  /** the generations the server knows of, by volume, as it connected (volumes it has none for: not in it) */
  hello(at: Map<string, number>): void;
  /** a volume moved */
  moved(vid: string, generation: number): void;
};

export class Feed {
  /** connected, and the server said hello */
  up = false;
  private on = false;
  private ws: WebSocket | null = null;
  /** the attempt going on: what an older one still answers is dropped */
  private turn = 0;
  private tries = 0;
  private everUp = false;
  private upAt = 0;
  private triedAt = 0;
  /** not before this, whatever happens (FULL) */
  private notBefore = 0;
  /** the highest generation told of each volume: the server's words may come out of turn, and an older one is no news */
  private seen = new Map<string, number>();
  private tickAt = 0;
  private pingedAt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private waiting: ReturnType<typeof setTimeout> | null = null;
  private pinging: ReturnType<typeof setInterval> | null = null;
  constructor(private h: FeedHost) {}

  /** Connects, if it isn't on: a sync just worked. */
  start() {
    if (this.on) return;
    this.on = true;
    if (this.tries === 0) void this.connect();
    else this.later();
  }
  stop() {
    this.on = false;
    this.tries = 0;
    this.notBefore = 0;
    this.drop();
  }

  /** The page was shown, or (online) its network is back: whether the feed still lives is found out now. */
  check(online = false) {
    if (!this.on) return;
    if (this.up) {
      if (this.slept()) this.again();
      else if (Date.now() - this.pingedAt > FEED.checkMs) this.ping(FEED.checkMs);
      return;
    }
    // (one on its way is left to it; one waiting for its turn goes now, but not at every look at the page)
    if (!this.ws && this.retry && (online || Date.now() - this.triedAt > 10_000)) this.again();
  }

  private slept() { return Math.abs(Date.now() - this.tickAt) > FEED.pingMs + FEED.sleptMs; }
  private again() {
    if (Date.now() < this.notBefore) return;
    this.drop();
    void this.connect();
  }
  /** The connection let go of, and every timer. */
  private drop() {
    this.turn++;
    this.up = false;
    for (const t of [this.retry, this.waiting]) if (t) clearTimeout(t);
    if (this.pinging) clearInterval(this.pinging);
    this.retry = this.waiting = this.pinging = null;
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch {}
  }

  private async connect() {
    const turn = ++this.turn;
    this.triedAt = Date.now();
    let to: { url: string; protocols: string[] };
    try { to = await this.h.where(this.tries > 0); }
    catch (e) {
      if (turn !== this.turn) return;
      // (refused, not unanswered: signed out, no drive here, or not this account's or device's)
      return this.lost(e instanceof CloudError && [401, 403, 404].includes(e.status) ? 4401 : 0);
    }
    if (turn !== this.turn) return;
    let ws: WebSocket;
    try { ws = new WebSocket(to.url, to.protocols); } catch { return this.lost(0); }
    this.ws = ws;
    this.expect(FEED.helloMs);
    ws.onmessage = (ev) => { if (this.ws === ws) this.heard(ev.data); };
    ws.onclose = (ev) => { if (this.ws === ws) this.lost(ev.code); };
  }
  /** Something said within `ms`, or this connection is dead. */
  private expect(ms: number) {
    if (this.waiting) clearTimeout(this.waiting);
    this.waiting = setTimeout(() => this.lost(0), ms);
  }
  private ping(ms: number) {
    this.pingedAt = Date.now();
    try { this.ws?.send(PING); } catch {}
    this.expect(ms);
  }

  private heard(data: unknown) {
    let m: { t?: unknown; vid?: unknown; generation?: unknown; volumes?: unknown };
    try { m = JSON.parse(String(data)); } catch { return; }
    if (!m || typeof m !== "object") return;
    if (!this.up && m.t !== "hello") return;
    if (this.waiting) clearTimeout(this.waiting);
    this.waiting = null;
    if (m.t === "hello" && !this.up) {
      this.up = this.everUp = true;
      this.upAt = this.tickAt = Date.now();
      this.pinging = setInterval(() => {
        if (this.slept()) return this.again();
        this.tickAt = Date.now();
        this.ping(FEED.pongMs);
      }, FEED.pingMs);
      const at = new Map<string, number>();
      if (Array.isArray(m.volumes)) for (const v of m.volumes) if (typeof v?.vid === "string" && Number.isSafeInteger(v.generation)) at.set(v.vid, this.highest(v.vid, v.generation));
      // (and it hears this end: a way that carries only one direction is no feed either)
      this.ping(FEED.pongMs);
      this.h.hello(at);
    }
    // (any other kind of news is passed over: a server newer than this page may tell of more)
    else if (m.t === "volume" && typeof m.vid === "string" && Number.isSafeInteger(m.generation)) {
      const g = m.generation as number;
      if (this.highest(m.vid, g) === g) this.h.moved(m.vid, g);
    }
  }
  private highest(vid: string, generation: number) {
    const g = Math.max(generation, this.seen.get(vid) ?? 0);
    this.seen.set(vid, g);
    return g;
  }

  private lost(code: number) {
    if (this.up && Date.now() - this.upAt > FEED.steadyMs) this.tries = 0;
    this.drop();
    if (OVER.has(code)) {
      // (tried again only after a sync that works, and then not at once)
      this.on = false;
      this.tries++;
    } else if (code === FULL) {
      this.notBefore = Date.now() + FEED.fullMs;
      this.later(FEED.fullMs * (1 + Math.random()));
    } else this.later();
  }
  private later(ms?: number) {
    const most = Math.min(this.everUp ? FEED.maxMs : FEED.blockedMs, FEED.firstMs * 2 ** Math.min(this.tries, 20));
    this.tries++;
    // (never sooner than an eighth of it)
    this.retry = setTimeout(() => { this.retry = null; void this.connect(); }, ms ?? most * (0.125 + 0.875 * Math.random()));
  }
}
