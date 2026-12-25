// Notebooks' contents on the account socket (sync 2c-3; design-2c3 r1, with sync-docs' server answers and the correctness review's A1-A5).
// DEV-only, behind the docsync switch: the early version, without 2c-4's rebase and conflict copies.
//
// Sending: a started notebook's local patches (its l rows, 2c-2) go up one notebook a batch, its client claimed first
// (`doc_claim`), each batch's rows marked sent with the request that carries them (so an answer is bound to exactly the
// rows it answers), `kind` and `owner` on every batch.  An ack releases them; `order` with `next_cseq` acks those
// below it and resends from it; `unknown_client` claims again; a transient refusal waits; anything final (and a
// parent-only `order`) stops the notebook here, its rows kept, nothing deleted.
// Receiving: `changed` (and every connect) pulls; each page is checked against the chain from the cursor and the
// binding's owner, then applied in one history transaction under a compare and swap of the cursor (journal-rows.js
// applyPage), and told to the notebook's history in every tab; the writer then makes the record the merged value
// (web/notebook/journal.js).  One flight per notebook: a pull and a send of one notebook never overlap here.
import { applyPage, acked, markSent, readCursor, readJournal, recordClaim, syncedKey, unsent } from "../notebook/journal-rows.js";
import { IdbPatchStore, openHistoryDb, tellHistory, tellAcked } from "../notebook/stores.js";
// @ts-expect-error patchflow 0.16.0 is an ES module whose index.d.ts re-exports "./client-id" without an extension, which nodenext resolution does not follow (the JS export is there)
import { makeClientId } from "patchflow";
import { chainStartAt, hex, fromHex, verifyChainPage, type ChainedBatch, type ChainState } from "../sync-protocol/doc-protocol";
import { toB64, fromB64, LIMITS } from "../sync-protocol/protocol";
import { KEYS_UNREAD, openSlice, sealSlice, whereOf, type DocKeys } from "./doc-seal.ts";

/** What the account connection gives document sync: a request and its answer (an `ack`, a `batches`, or an `error`). */
export interface DocLink {
  /** the binding's account hash: `owner` on every message, and checked on every answer */
  owner: string;
  /** the next request id (a batch's rows are marked with it before it is sent) */
  reserve(): number;
  /** send `m` as request `req`; resolves its answer (`ack`, `batches` or `error`) */
  ask(req: number, m: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** whether `id` is kept off sync (sync-kept.ts): nothing asked or sent for it; kicked again once it isn't */
  kept?(id: string): Promise<boolean>;
}
/** Why a notebook stopped syncing on this device (DEV: until 2c-4), and when. */
export type Stopped = { code: string; detail?: string; at: number };
/** A notebook synced in the clear before the account's key chain started: the server refuses its id for good. It stops
 * here with this code, whatever asked, everything of it kept in this browser, and nothing asked again; it needs a new
 * document id to sync. (`unknown_doc` without the reason is a document the server doesn't have, or a deleted one.) */
export const PLAIN_DOC = "plain_doc";
const plainDoc = (a: Record<string, unknown>) => a.code === "unknown_doc" && (a.detail as { reason?: unknown } | null | undefined)?.reason === PLAIN_DOC;
/** Transient refusals: nothing removed, sent again later (`readonly` at the next connection, not on a timer: the
 * account can't write until its plan or state changes, and the server says so unasked, without a req). */
const TRANSIENT = new Set(["rate", "busy", "storage_full", "readonly", "unavailable"]);
/** An end-to-end DocSync's frames: the only requests it sends (a claim, a sealed batch, a pull) and the only answers it
 * reads. Anything else, presence above all (a relayed cursor or selection in the clear, which the service sees), is
 * never sent, and an answer of any other kind is dropped, unread: an allowlist, so a frame added later stays out until
 * it is sealed and listed here. */
export const SEALED_SENDS: ReadonlySet<string> = new Set(["doc_claim", "batch", "pull"]);
export const SEALED_ANSWERS: ReadonlySet<string> = new Set(["ack", "batches", "error"]);
const enc = new TextEncoder(), dec = new TextDecoder();

/** How long a document request waits for its answer before it is taken as a transient `busy` (sent again later): a
 * request lost on a socket gone dead is retried this soon, while the account socket's liveness check replaces the
 * socket (sync-client.ts CLIENT.liveMs). */
export const DOC_ASK_MS = 10_000;
/** How often in a row a notebook is held for keys that can't be read now, and asked again, before it stops and says so. */
export const KEY_TRIES = 5;

export class DocSync {
  private link: DocLink | null = null;
  private hdb: IDBDatabase | null = null;
  private flights = new Map<string, Promise<void>>();
  private again = new Set<string>();
  // (each connect and disconnect raises it: a flight's requests belong to the connection it began on, and nothing it
  // learns after that connection is gone (a `busy` for the drop) holds or stops a notebook)
  private conn = 0;
  /** the notebooks held after a transient refusal, each by its hold's token: no request for them until their timer
   * (that same hold's: an older timer never lifts a newer hold) or, for `readonly`, the next connection */
  readonly held = new Map<string, number>();
  private holds = 0;
  /** how often in a row a notebook's keys couldn't be read (KEY_TRIES), counted apart for what comes ("in <id>") and what goes
   * ("out <id>"), until a whole page is opened, or a whole batch sealed */
  private unread = new Map<string, number>();
  /** the notebooks to be pulled though their synced history hasn't started here (`changed`), until that is done: one held,
   * or whose kept list wasn't read, is pulled when it is asked again, or at the account's next connection */
  private pulls = new Set<string>();
  private pullsOf = "";
  /** the notebooks stopped here, and why (the Sync panel's per-document state) */
  readonly stopped = new Map<string, Stopped>();
  /** …told as one is (the sync owner's, for every tab) */
  onStop?: () => void;
  /** what happened, for tests and the driver: acks, refusals, applied pages */
  readonly events: Record<string, unknown>[] = [];
  /** `onPage`: told after a pulled page that stored patches committed: the document, how many, and the newest batch's
   * receive time (ms), for the page's Files entry (its last-modified time).  Called synchronously and not awaited;
   * an exception it throws synchronously is caught. */
  /** `keys`: end-to-end encryption of every patch on the wire (doc-seal.ts), only when given: a page gives it once its
   * account has end-to-end keys (doc-keys.ts), and otherwise patches go as they always have.  A pulled page then opens in full before any of it is applied, and a slice that
   * doesn't open stops the notebook ("e2e"). */
  constructor(private opts: { now?: () => number; retryMs?: number; askMs?: number; onPage?: (p: { doc: string; applied: number; at: number }) => void; keys?: DocKeys } = {}) {}
  /** Whether every patch is sealed on the wire (it was made with keys): an end-to-end sync client connects no other. */
  get sealed(): boolean { return this.opts.keys !== undefined; }
  // (a request and its answer, or, if none comes in time (a lost answer on a live socket), a transient `busy`: the
  // flight never waits for good, and what it sent is sent again later (its rows stay until an ack))
  private ask(link: DocLink, req: number, m: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (this.sealed && !SEALED_SENDS.has(String(m.t))) return Promise.resolve({ t: "error", code: "invalid", detail: { message: "not a frame an end-to-end client sends" } });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Record<string, unknown>>((r) => { timer = setTimeout(() => r({ t: "error", code: "busy", detail: { message: "no answer in time" } }), this.opts.askMs ?? DOC_ASK_MS); });
    const answer = this.sealed ? link.ask(req, m).then((a) => (SEALED_ANSWERS.has(String(a?.t)) ? a : { t: "error", code: "invalid", detail: { message: "not an answer an end-to-end client reads" } })) : link.ask(req, m);
    return Promise.race([answer, late]).finally(() => clearTimeout(timer));
  }

  private async db(): Promise<IDBDatabase> {
    this.hdb ??= await openHistoryDb();
    return this.hdb;
  }
  // (one history write through a journal store of the notebook's synced key: the workspace's word and the fence checked
  // in its transaction, as every journal write is)
  private async tx<T>(id: string, n: number, fn: (st: IDBObjectStore) => Promise<T>): Promise<T> {
    const store = new IdbPatchStore(await this.db(), syncedKey(id, n), { journal: {} });
    let out: T | undefined, err: unknown;
    const r = await store.journalTx(async (st: IDBObjectStore) => { try { out = await fn(st); return { j: 0 }; } catch (e) { err = e; throw e; } });
    if (r?.j === undefined) throw err ?? Object.assign(new Error(r?.refused ?? "not written"), { refusal: r?.refused });
    return out as T;
  }

  /** The account connection is up: every started notebook pulled, then its unsent patches sent. */
  async connected(link: DocLink) {
    if (this.pullsOf !== link.owner) this.pulls.clear();
    this.pullsOf = link.owner;
    this.link = link;
    this.conn++;
    this.held.clear();
    await this.kickStarted();
  }
  /** Every notebook whose synced history has started here kicked: a connect does it, and so does a page holding the
   * connection when another page says it turned the switch on (a notebook's synced history may have started there
   * since this connected, its start told to no one: doc-sync-switch.ts followDocSync, #266 r5's case 14). */
  async kickStarted() {
    for (const id of new Set([...this.pulls, ...(await this.started())])) this.kick(id);
  }
  disconnected() { this.link = null; this.conn++; }
  /** Another device changed `doc` (`changed {owner, doc, head}`): pulled (and started here if it wasn't). */
  changed(m: Record<string, unknown>) {
    if (!this.link || m.owner !== this.link.owner || typeof m.doc !== "string") return;
    this.kick(m.doc, true);
  }
  /** A notebook's local patches or the server's head moved: one flight for it, run again if asked meanwhile. */
  kick(id: string, startHere = false) {
    if (startHere) this.pulls.add(id);
    if (this.flights.has(id)) { this.again.add(id); return; }
    const run = (async () => {
      do {
        this.again.delete(id);
        const link = this.link, conn = this.conn;
        if (!link) return;
        try {
          // (not known, its list unread: held as after a refusal that passes, and asked again; never a stop)
          let kept: boolean | undefined;
          try { kept = await link.kept?.(id); } catch (e) {
            console.warn("sync: whether a notebook is kept off sync wasn't read, asked again shortly:", e);
            this.refused(id, { code: "busy" }, conn);
            return;
          }
          if (kept) continue;
          // (each request admitted by live(): a pull that held or stopped the notebook, or a dropped connection, ends
          // the flight before anything more is asked (the correctness review's CORR-2C3-1))
          // (a pull that may start it here is owed until one ends well: one asked for meanwhile is another)
          const start = this.pulls.delete(id);
          let pulled = false;
          try { pulled = await this.pull(id, start, link, conn); } finally { if (start && !pulled && link.owner === this.pullsOf) this.pulls.add(id); }
          if (pulled) await this.send(id, link, conn);
        } catch (e) {
          // (a failure of a flight whose connection is gone (a write that failed after a reconnect) is that flight's: the
          // newer connection's flight is not stopped by it (the correctness review's r2 CORR-2C3-1))
          this.stop(id, "invalid", (e as Error)?.message ?? String(e), conn);
        }
      } while (this.again.has(id));
    })().finally(() => this.flights.delete(id));
    this.flights.set(id, run);
  }
  // (a request of a flight may go: its connection still the live one, its notebook neither held nor stopped)
  private live(id: string, conn: number) {
    return this.link !== null && conn === this.conn && !this.stopped.has(id) && !this.held.has(id);
  }
  /** Settled: every flight done (tests). */
  async idle() { while (this.flights.size) await Promise.allSettled([...this.flights.values()]); }

  // (false: what a flight's pull returns for a stop.  `conn`: the flight's connection; a stop learned on one that is
  // gone is dropped, so nothing an older connection answers or fails at stops the notebook for the newer one)
  private stop(id: string, code: string, detail?: string, conn?: number): false {
    if (conn !== undefined && conn !== this.conn) return false;
    this.stopped.set(id, { code, detail: detail?.slice(0, 300), at: (this.opts.now ?? Date.now)() });
    this.events.push({ t: "stopped", doc: id, code, detail });
    this.onStop?.();
    return false;
  }
  // (a patch that can't be sealed or opened stops the notebook; but not for keys that couldn't be read just now, which a
  // moment without a network does: held, and asked again as after a refusal that passes, KEY_TRIES times in a row)
  private noKey(id: string, e: unknown, conn: number, way: "in" | "out"): false {
    const code = (e as { code?: string })?.code, k = `${way} ${id}`, n = (this.unread.get(k) ?? 0) + 1;
    if (code === KEYS_UNREAD && n <= KEY_TRIES) {
      if (conn === this.conn) this.unread.set(k, n);
      this.refused(id, { code: "busy" }, conn);
      return false;
    }
    return this.stop(id, code === "limit" ? "limit" : "e2e", (e as Error)?.message ?? String(e), conn);
  }
  // (the notebooks whose synced history has started here)
  private async started(): Promise<string[]> {
    const hdb = await this.db();
    const regs = await new Promise<{ time: string }[]>((ok, no) => {
      const r = hdb.transaction("history").objectStore("history").getAll(IDBKeyRange.bound(["\u0001s:", "d:local:"], ["\u0001s:", "d:local:￿"]));
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    });
    const out: string[] = [];
    for (const r of regs) {
      const id = r.time.slice("d:local:".length);
      if ((await readJournal(hdb, id)).start) out.push(id);
    }
    return out;
  }

  // ---- sending

  private async send(id: string, link: DocLink, conn: number) {
    for (let round = 0; round < 64; round++) {
      const js = await readJournal(await this.db(), id);
      if (!js.start || !js.slot) return;
      const slot = js.slot, epoch = js.cursor?.epoch ?? 1;
      const rows = (await unsent(await this.db(), id, { max: LIMITS.batchPatches, maxBytes: LIMITS.batchBytes })).filter((r: any) => r.gen === slot.gen && r.client === slot.client);
      if (!rows.length) return;
      // (claimed first, for this epoch and this client: the answer recorded only for the client it was asked for)
      if (slot.claimed?.epoch !== epoch || slot.claimed?.client !== slot.client) {
        if (!this.live(id, conn)) return;
        const req = link.reserve();
        const a = await this.ask(link, req, { t: "doc_claim", owner: link.owner, doc: id, epoch, client: slot.client });
        if (a.t === "error") { this.refused(id, a, conn); return; }
        const c = a.claim as { client?: string; fgen?: number; next_cseq?: number } | undefined;
        if (!c || c.client !== slot.client || !Number.isSafeInteger(c.fgen)) return this.stop(id, "invalid", "a claim's answer", conn);
        await this.tx(id, js.start.n, (st) => recordClaim(st, id, { gen: slot.gen, client: slot.client, epoch, fgen: c.fgen }));
        continue;
      }
      // (the batch: the patches' envelopes and their payloads, each the stored patch without its time and parents)
      const key = syncedKey(id, js.start.n), hdb = await this.db();
      const stored = await Promise.all(rows.map((r: any) => new Promise<any>((ok, no) => {
        const g = hdb.transaction("history").objectStore("history").get([key, r.time]);
        g.onsuccess = () => ok(g.result); g.onerror = () => no(g.error);
      })));
      const parts: Uint8Array[] = [], envs: Record<string, unknown>[] = [];
      let bytes = 0;
      for (let i = 0; i < rows.length; i++) {
        const env = stored[i]?.env;
        if (!env) return this.stop(id, "invalid", "an unsent patch isn't stored", conn);
        const { time: _t, parents, ...payload } = env;
        const plain = enc.encode(JSON.stringify(payload));
        // (sealed for its place when keys are given: a refusal (one too large to seal) stops the notebook, its rows kept)
        let b: Uint8Array = plain;
        if (this.opts.keys) {
          try {
            b = await sealSlice(this.opts.keys, { doc: id, epoch, client: slot.client, cseq: rows[i].cseq, id: rows[i].time, parents: parents ?? [] }, plain);
          } catch (e) {
            return this.noKey(id, e, conn, "out");
          }
        }
        if (bytes + b.length > LIMITS.batchBytes && envs.length) break;
        if (b.length > LIMITS.batchBytes) return this.stop(id, "limit", "a patch over 1 MiB (blobs are 2c-4's)", conn);
        bytes += b.length;
        parts.push(b);
        envs.push({ cseq: rows[i].cseq, id: rows[i].time, parents: parents ?? [], size: b.length });
      }
      this.unread.delete(`out ${id}`);
      const body = new Uint8Array(bytes);
      let at = 0;
      for (const p of parts) { body.set(p, at); at += p.length; }
      if (!this.live(id, conn)) return;
      const upTo = envs[envs.length - 1].cseq as number, req = link.reserve();
      await this.tx(id, js.start.n, (st) => markSent(st, id, { gen: slot.gen, client: slot.client, upTo, fgen: slot.fgen, epoch, req }));
      // (admitted again after the write: the connection may have gone, or the notebook been held or stopped, while it
      // committed; the marked rows are sent again by a later flight (the correctness review's r2 CORR-2C3-1))
      if (!this.live(id, conn)) return;
      const a = await this.ask(link, req, { t: "batch", owner: link.owner, doc: id, epoch, kind: "notebook", patches: envs, body: toB64(body), fgen: { [slot.client]: slot.fgen } });
      if (a.t === "ack") {
        const n = await this.tx(id, js.start.n, (st) => acked(st, id, { gen: slot.gen, client: slot.client, upTo, epoch, req }));
        // (debt released: the writer's history, paused for want of room, resumes (the correctness review's CORR-2C3-3))
        if (n) tellAcked(key);
        this.events.push({ t: "ack", doc: id, patch: envs[envs.length - 1].id, seq: (a.batch as any)?.seq, n });
        continue;
      }
      const code = String(a.code ?? "");
      const detail = (a.detail && typeof a.detail === "object" ? a.detail : {}) as { next_cseq?: number; client?: string };
      if (code === "order" && Number.isSafeInteger(detail.next_cseq)) {
        // (the rows of this request below next_cseq were accepted: acknowledged, and the rest resent from it)
        if (detail.next_cseq! > 1 && (await this.tx(id, js.start.n, (st) => acked(st, id, { gen: slot.gen, client: slot.client, upTo: detail.next_cseq! - 1, epoch, req })))) tellAcked(key);
        continue;
      }
      if (code === "unknown_client") {
        // (the claim forgotten (no epoch), so the next round claims again; idempotent on the server)
        await this.tx(id, js.start.n, (st) => recordClaim(st, id, { gen: slot.gen, client: slot.client, epoch: null, fgen: slot.fgen }));
        continue;
      }
      this.refused(id, a, conn, envs[envs.length - 1].id as string);
      return;
    }
  }
  // (a refusal: transient ones hold the notebook (each hold its own token); final ones (and a parent-only `order`)
  // stop it.  One that came after its connection was gone (the drop's `busy`) does neither: the next connection asks
  // again)
  private refused(id: string, a: Record<string, unknown>, conn: number, patch = "") {
    const code = String(a.code ?? "");
    this.events.push({ t: "refused", doc: id, patch, code });
    if (conn !== this.conn) return;
    if (TRANSIENT.has(code)) {
      const token = ++this.holds;
      this.held.set(id, token);
      if (code !== "readonly") setTimeout(() => { if (this.held.get(id) !== token) return; this.held.delete(id); this.kick(id); }, this.opts.retryMs ?? 30_000);
      return;
    }
    this.stop(id, plainDoc(a) ? PLAIN_DOC : code, JSON.stringify(a.detail ?? {}).slice(0, 200));
  }

  // ---- receiving

  // (true: the flight goes on to send; false: the notebook was held or stopped, or the connection is gone)
  private async pull(id: string, startHere: boolean, link: DocLink, conn: number): Promise<boolean> {
    for (let page = 0; page < 1000; page++) {
      const { cursor, start } = await this.read(id);
      if (!start && !startHere) return true;
      if (!this.live(id, conn)) return false;
      let epoch = cursor?.epoch ?? 1;
      const after = cursor?.after ?? 0;
      let a = await this.ask(link, link.reserve(), { t: "pull", owner: link.owner, doc: id, epoch, after, limit: 100 });
      // (a device with no cursor yet, on a document whose history was cleared: the server names the epoch it is in,
      // and that epoch is read from its start, asked once. With a cursor, a clear stops the notebook as before)
      const now = (a.detail as { epoch?: unknown } | undefined)?.epoch;
      if (!cursor && a.t === "error" && a.code === "epoch" && Number.isSafeInteger(now) && (now as number) > epoch) {
        if (!this.live(id, conn)) return false;
        epoch = now as number;
        a = await this.ask(link, link.reserve(), { t: "pull", owner: link.owner, doc: id, epoch, after, limit: 100 });
      }
      if (a.t === "error") {
        // (not on the server yet (its first claim makes it): nothing to pull)
        if (a.code === "unknown_doc" && !plainDoc(a)) return true;
        this.refused(id, a, conn);
        return false;
      }
      if (a.t !== "batches" || a.owner !== link.owner || a.doc !== id || !Array.isArray(a.items)) return this.stop(id, "invalid", "a pull's answer", conn);
      // (a snapshot: keeping the local root, debt and mark across one needs 2c-4: stopped here on DEV (the correctness review's A5))
      if (a.snapshot) return this.stop(id, "snapshot", "a snapshot start is 2c-4's", conn);
      const items = a.items as Record<string, unknown>[];
      if (!items.length) return true;
      // (with no cursor, the chain from the epoch's seed at the seq its first batch has: a cleared document's epoch
      // begins at its root's seq, not at 1. The chain is consistency, not authentication: it is unkeyed, over values the
      // server gives. With an honest server, only the epoch's first batch chains from the seed (its seq inside that
      // hash), so a page that doesn't start there fails; a server that withholds batches on purpose isn't caught here,
      // as it wasn't from seq 0 either)
      const first = items[0].seq;
      if (!cursor && !(Number.isSafeInteger(first) && (first as number) >= 1)) return this.stop(id, "chain", "a pull's first batch has no seq", conn);
      const from: ChainState = cursor ? { seq: cursor.after, recv: cursor.recv, chain: fromHex(cursor.chain) } : chainStartAt(link.owner, id, epoch, first as number);
      const page: ChainedBatch[] = items.map((b) => ({ seq: b.seq as number, recv: b.recv as number, epoch, author: String(b.author), writer: String(b.writer), envs: JSON.stringify(b.patches), body: fromB64(b.body, LIMITS.batchBytes), chain: String(b.chain) }));
      const v = verifyChainPage({ epoch }, from, page);
      if (v.ok === false) return this.stop(id, "chain", `${v.why} at seq ${v.at}`, conn);
      // (each patch: its envelope and its payload slice, the stored patch again; one that carries its own time or
      // parents is refused, as sync-server §5.2 says)
      const rows: { time: string; env: Record<string, unknown> }[] = [];
      for (let i = 0; i < items.length; i++) {
        let at = 0;
        for (const e of items[i].patches as { id: string; cseq: number; parents: string[]; size: number }[]) {
          let bytes = page[i].body.subarray(at, at + e.size);
          at += e.size;
          // (every slice of the page opened before anything of it is applied: one that doesn't stops the notebook)
          if (this.opts.keys) {
            if (!Number.isSafeInteger(e.cseq)) return this.stop(id, "e2e", "a sealed patch's envelope has no cseq", conn);
            try {
              bytes = await openSlice(this.opts.keys, whereOf(id, epoch, e), bytes);
            } catch (err) {
              return this.noKey(id, err, conn, "in");
            }
          }
          const payload = JSON.parse(dec.decode(bytes));
          if (payload && ("time" in payload || "parents" in payload)) return this.stop(id, "invalid", "a payload with its own time or parents", conn);
          rows.push({ time: e.id, env: { ...payload, time: e.id, parents: e.parents } });
        }
      }
      this.unread.delete(`in ${id}`);
      const next = { epoch, after: v.state.seq, recv: v.state.recv, chain: hex(v.state.chain) };
      const out = await this.tx(id, start?.n ?? 1, (st) => applyPage(st, id, { expect: cursor, next, rows, start: start ? undefined : { client: makeClientId() } }));
      for (const r of rows) tellHistory(syncedKey(id, start?.n ?? 1), r.env);
      this.events.push({ t: "page", doc: id, through: next.after, applied: out.applied });
      if (out.applied > 0 && this.opts.onPage) {
        try {
          this.opts.onPage({ doc: id, applied: out.applied, at: Math.max(...page.map((b) => b.recv)) });
        } catch {}
      }
      if (!a.more) return true;
    }
    return true;
  }
  private async read(id: string): Promise<{ cursor: { epoch: number; after: number; recv: number; chain: string } | null; start: { n: number } | null }> {
    const hdb = await this.db();
    return new Promise((ok, no) => {
      const tx = hdb.transaction("history", "readonly");
      let out: any;
      readCursor(tx.objectStore("history"), id).then((r: any) => { out = r; }, no);
      tx.oncomplete = () => ok(out);
      tx.onerror = () => no(tx.error);
    });
  }
}
