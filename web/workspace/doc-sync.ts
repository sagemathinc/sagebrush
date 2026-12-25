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
//
// A notebook that goes as another document.  Once an account is end-to-end encrypted, its server refuses every document it
// synced in the clear, for good (`unknown_doc`, reason `plain_doc`).  Such a notebook goes on as a new document there,
// whose id is made from its own (docOf), so every tab and device names the same one with nothing chosen or told.  On
// the device it stays what it was: its id, its history, its record, its place in Files and in the index.
// - All of its history goes again (journal/rows.js goesAs): a patch as it was made, with its own id and parents, inside a
//   carrying patch of a client this device has only for that.  So a device's part is the same patches wherever it is sent
//   from, and two devices that both send it again make one history, never two that would have to be merged: the
//   document is pulled first, what it has isn't sent, and a patch that comes twice all the same is stored once.
// - The server sees the carrying patches alone, which name no parent: a patch comes after its parents since each
//   device sends in the order its history has.
// - The same is done, under the notebook's own id, when the account's synced data was deleted and sync begins again
//   (another generation): what the server has now is not what this device had read.  One synced before places were noted
//   may be of any generation: it goes again too, before its cursor is used, which an empty answer could seem to confirm.
//   And so does one the server has less of than this device read or sent there (it went back to older data).
// - What only another device has (it synced in the clear after this one last read) can't be had here until that device
//   comes: said (`need`, rows.js goesAs, by what the server says it had taken of each client), never passed over.
import { applyPage, acked, carried, carrier, goesAs, markSent, notePlace, readCursor, readJournal, recordClaim, syncedKey, tookOf, unsent } from "../notebook/journal-rows.js";
import { IdbPatchStore, openHistoryDb, tellHistory, tellAcked } from "../notebook/stores.js";
// @ts-expect-error patchflow 0.16.0 is an ES module whose index.d.ts re-exports "./client-id" without an extension, which nodenext resolution does not follow (the JS export is there)
import { makeClientId } from "patchflow";
import { chainStartAt, hex, fromHex, verifyChainPage, type ChainedBatch, type ChainState } from "../sync-protocol/doc-protocol";
import { toB64, fromB64, isPatchId, LIMITS } from "../sync-protocol/protocol";
import { KEYS_UNREAD, openSlice, sealSlice, whereOf, type DocKeys } from "./doc-seal.ts";

/** What the account connection gives document sync: a request and its answer (an `ack`, a `batches`, or an `error`). */
export interface DocLink {
  /** the binding's account hash: `owner` on every message, and checked on every answer */
  owner: string;
  /** where its documents are: the account and its generation (another one after its synced data was deleted) */
  place?: string;
  /** the next request id (a batch's rows are marked with it before it is sent) */
  reserve(): number;
  /** send `m` as request `req`; resolves its answer (`ack`, `batches` or `error`) */
  ask(req: number, m: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** whether `id` is kept off sync, or deleted for good (sync-kept.ts offAccount): nothing asked or sent for it; one kept is
   * kicked again once it isn't */
  kept?(id: string): Promise<boolean>;
}
/** Why a notebook stopped syncing on this device (DEV: until 2c-4), and when. */
export type Stopped = { code: string; detail?: string; at: number };
/** A notebook synced in the clear before the account's key chain started: the server refuses its id for good. It goes on
 * as another document (above); one that can't stops here with this code, whatever asked, everything of it kept in this
 * browser, and nothing asked again. (`unknown_doc` without the reason is a document the server doesn't have, or a deleted one.) */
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

/** The document notebook `id` goes as where its own id is refused for good: the same UUID with the top bit of its version
 * digit set, which no made id has (a random UUID's is 4, and goes as c).  Null for an id that has no such other form. */
export function docOf(id: string): string | null {
  const m = /^([0-9a-f]{8}-[0-9a-f]{4}-)([0-7])([0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(id);
  return m && m[1] + (parseInt(m[2], 16) | 8).toString(16) + m[3];
}
/** The notebook a document of the server's is: docOf's, back. */
export function notebookOf(doc: string): string {
  const m = /^([0-9a-f]{8}-[0-9a-f]{4}-)([89a-f])([0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(doc);
  return m ? m[1] + (parseInt(m[2], 16) & 7).toString(16) + m[3] : doc;
}
const placeOf = (link: DocLink) => link.place ?? link.owner;
/** The times a client's place in the document is asked again without one of its patches going through. */
const CARRY_TRIES = 5;
type Wire = { place: string; doc: string; client: string; last: string | null; need?: [string, number][]; more?: 1; ask?: 1 };
/** What the server had taken of the document `a` refuses, by client, from one that says it (it does to a pull). */
function takenOf(a: Record<string, unknown>): { clients: [string, number][]; more: boolean } | undefined {
  const d = a.detail as { clients?: unknown; more?: unknown } | null | undefined, c = d?.clients;
  if (!Array.isArray(c) || !c.every((x) => Array.isArray(x) && typeof x[0] === "string" && x[0].length <= 64 && Number.isSafeInteger(x[1]) && x[1] > 0)) return undefined;
  return { clients: c.map(([k, n]) => [k, n]), more: d!.more === true };
}
/** A patch is carried as the bytes of its JSON; one longer than PIECE, which sealed could be over the server's limit for a
 * patch, in as many pieces as it takes: each in a carrying patch of its own, all in one batch, in order, after a head of
 * three bytes, 0 (no JSON begins so), its place and how many there are.  A batch is stored and pulled whole. */
export const PIECE = 250_000;
function piecesOf(b: Uint8Array): Uint8Array[] {
  const n = Math.ceil(b.length / PIECE), out: Uint8Array[] = [];
  if (n <= 1) return [b];
  for (let i = 0; i < n; i++) {
    const p = b.subarray(i * PIECE, (i + 1) * PIECE), x = new Uint8Array(3 + p.length);
    x.set([0, i, n]);
    x.set(p, 3);
    out.push(x);
  }
  return out;
}
/** The notebooks worked on at once: the server answers `busy` to more than 8 requests unanswered on a socket (LIMITS.inflight),
 * which the list of files shares, and a notebook refused so waits for half a minute. */
export const AT_ONCE = 4;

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
  // (of them, how many are under way, and those that wait their turn, in order)
  private going = 0;
  private queue: { id: string; go: () => void }[] = [];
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
  // (those whose refused document was asked on this connection what the server had taken of it, and it didn't say)
  private asked = new Set<string>();
  /** the notebooks the server had no room for when last asked: nothing of them is lost, and they go once there is room */
  readonly full = new Set<string>();
  /** the notebooks stopped here, and why (the Sync panel's per-document state) */
  readonly stopped = new Map<string, Stopped>();
  /** …told as one is, or no longer is (the sync owner's, for every tab) */
  onStop?: () => void;
  /** the notebooks asked for that aren't here, and that no device has sent since the account was encrypted: what the
   * server has of them is refused for good, so they wait for a device that has them (one that arrives leaves this) */
  readonly absent = new Set<string>();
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
    this.full.clear();
    this.asked.clear();
    await this.kickStarted();
  }
  /** Every notebook whose synced history has started here kicked: a connect does it, and so does a page holding the
   * connection when another page says it turned the switch on (a notebook's synced history may have started there
   * since this connected, its start told to no one: doc-sync-switch.ts followDocSync, #266 r5's case 14). */
  async kickStarted() {
    for (const id of new Set([...this.pulls, ...(await this.started())])) this.kick(id, false, true);
  }
  /** The account's list was read further: a notebook stopped here that it says is deleted for good isn't one that can't
   * sync any more. */
  async listRead() {
    const link = this.link;
    let less = false;
    for (const id of [...this.stopped.keys()]) if (await link?.kept?.(id).catch(() => false)) less = this.stopped.delete(id) || less;
    if (less) this.onStop?.();
  }
  disconnected() { this.link = null; this.conn++; }
  /** Another device changed `doc` (`changed {owner, doc, head}`): pulled (and started here if it wasn't). */
  changed(m: Record<string, unknown>) {
    if (!this.link || m.owner !== this.link.owner || typeof m.doc !== "string") return;
    this.kick(this.sealed ? notebookOf(m.doc) : m.doc, true);
  }
  /** A notebook's local patches or the server's head moved: one flight for it, run again if asked meanwhile, and AT_ONCE
   * of them at a time: the last one asked for next, before those that go only because the connection is new (`later`). */
  kick(id: string, startHere = false, later = false) {
    if (startHere) this.pulls.add(id);
    if (this.flights.has(id)) {
      this.again.add(id);
      const i = later ? -1 : this.queue.findIndex((q) => q.id === id);
      if (i > 0) this.queue.unshift(...this.queue.splice(i, 1));
      return;
    }
    const run = (async () => {
      if (this.going < AT_ONCE) this.going++;
      else await new Promise<void>((go) => { this.queue[later ? "push" : "unshift"]({ id, go }); });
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
          if (!this.held.has(id)) this.full.delete(id);
        } catch (e) {
          // (deleted for good meanwhile, its rows here with it: nothing of it to stop)
          if (await link.kept?.(id).catch(() => false)) continue;
          // (a failure of a flight whose connection is gone (a write that failed after a reconnect) is that flight's: the
          // newer connection's flight is not stopped by it (the correctness review's r2 CORR-2C3-1))
          this.stop(id, "invalid", (e as Error)?.message ?? String(e), conn);
        }
      } while (this.again.has(id));
    })().finally(() => {
      this.flights.delete(id);
      const next = this.queue.shift();
      if (next) next.go();
      else this.going--;
    });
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
    let stuck = 0;
    for (let round = 0; round < 64; round++) {
      const js = await readJournal(await this.db(), id);
      if (!js.start || !js.slot) return;
      if (js.wire) return this.sealed ? this.carry(id, link, conn) : undefined;
      const slot = js.slot, epoch = js.cursor?.epoch ?? 1;
      const rows = (await unsent(await this.db(), id, { max: LIMITS.batchPatches, maxBytes: LIMITS.batchBytes })).filter((r: any) => r.gen === slot.gen && r.client === slot.client);
      if (!rows.length) return;
      // (claimed first, for this epoch and this client: the answer recorded only for the client it was asked for)
      if (slot.claimed?.epoch !== epoch || slot.claimed?.client !== slot.client) {
        if (!this.live(id, conn)) return;
        const req = link.reserve();
        const a = await this.ask(link, req, { t: "doc_claim", owner: link.owner, doc: id, epoch, client: slot.client });
        if (a.t === "error") {
          if (await this.asAnother(id, id, a, link, conn)) this.again.add(id);
          else this.refused(id, a, conn);
          return;
        }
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
        stuck = 0;
        continue;
      }
      const code = String(a.code ?? "");
      const detail = (a.detail && typeof a.detail === "object" ? a.detail : {}) as { next_cseq?: number; client?: string };
      if (code === "order" && Number.isSafeInteger(detail.next_cseq)) {
        // (the rows of this request below next_cseq were accepted: acknowledged, and the rest resent from it)
        if (detail.next_cseq! > 1 && (await this.tx(id, js.start.n, (st) => acked(st, id, { gen: slot.gen, client: slot.client, upTo: detail.next_cseq! - 1, epoch, req })))) {
          tellAcked(key);
          stuck = 0;
          continue;
        }
        // (none was, and it wants patches from before these, which it had taken once, or the same ones again and again: it
        // never settles by sending these.  All of the notebook goes again, or it stops, said)
        if (detail.next_cseq! >= (envs[0].cseq as number) && ++stuck < CARRY_TRIES) continue;
        if (this.sealed && this.live(id, conn)) { await this.goAs(id, placeOf(link), id); this.again.add(id); }
        else if (!this.sealed) this.refused(id, a, conn, envs[0].id as string);
        return;
      }
      if (code === "unknown_client" && ++stuck < CARRY_TRIES) {
        // (the claim forgotten (no epoch), so the next round claims again; idempotent on the server)
        await this.tx(id, js.start.n, (st) => recordClaim(st, id, { gen: slot.gen, client: slot.client, epoch: null, fgen: slot.fgen }));
        continue;
      }
      if (await this.asAnother(id, id, a, link, conn)) this.again.add(id);
      else this.refused(id, a, conn, envs[envs.length - 1].id as string);
      return;
    }
  }
  /** `a` refuses the notebook's document, `asked`, as one synced in the clear before the account was encrypted: from now on it goes
   * as another one, all of it again (true), or it can't, and stops here (true too: said).  False: another refusal. */
  private async asAnother(id: string, asked: string, a: Record<string, unknown>, link: DocLink, conn: number): Promise<boolean> {
    if (!this.sealed || !plainDoc(a)) return false;
    if (conn !== this.conn) return true;
    const doc = docOf(id), place = placeOf(link), was = (await this.read(id)).wire;
    // (another tab of this browser made it go so while this one asked)
    if (was?.place === place && was.doc !== asked) return true;
    if (!doc || doc === asked) this.stop(id, PLAIN_DOC, "this notebook can't be sent again as a new document", conn);
    else await this.goAs(id, place, doc, { refused: true, taken: takenOf(a) });
    return true;
  }
  private async goAs(id: string, place: string, doc: string, o: { whole?: boolean; refused?: boolean; taken?: { clients: [string, number][]; more: boolean }; past?: unknown } = {}) {
    const { start } = await this.read(id);
    const n = await this.tx(id, start?.n ?? 1, (st) => goesAs(st, id, { place, doc, client: makeClientId(), ...o }));
    this.events.push({ t: "goes as", doc: id, as: doc, place, n });
  }
  /** Sends what waits of a notebook that goes as another document (above): each patch whole inside a carrying one. */
  private async carry(id: string, link: DocLink, conn: number) {
    let at: { doc: string; client: string; epoch: number; fgen: number; next: number } | null = null;
    for (let tries = 0; ;) {
      const { cursor, start, wire } = await this.read(id), hdb = await this.db();
      if (!start || !wire || wire.place !== placeOf(link)) return;
      const rows = await unsent(hdb, id, { max: LIMITS.batchPatches, maxBytes: LIMITS.batchBytes }) as { j: number; time: string }[];
      if (!rows.length || !this.live(id, conn)) return;
      const epoch = cursor?.epoch ?? 1, { place, doc, client } = wire;
      // (what the server has of the carrying client, asked at each flight's start and after every answer that isn't an
      // ack, and kept nowhere)
      if (at?.epoch !== epoch || at.doc !== doc || at.client !== client) {
        const a = await this.ask(link, link.reserve(), { t: "doc_claim", owner: link.owner, doc, epoch, client });
        if (a.t === "error") {
          // (another device's, as after this browser became a new one: another client, which carries as well)
          if (a.code === "forbidden" && tries++ < CARRY_TRIES && conn === this.conn && (await this.tx(id, start.n, (st) => carrier(st, id, { place, client, next: makeClientId() })))) continue;
          if (await this.asAnother(id, doc, a, link, conn)) this.again.add(id);
          else this.refused(id, a, conn);
          return;
        }
        const c = a.claim as { client?: string; fgen?: number; next_cseq?: number } | undefined;
        if (!c || c.client !== client || !Number.isSafeInteger(c.fgen) || !Number.isSafeInteger(c.next_cseq)) return void this.stop(id, "invalid", "a claim's answer", conn);
        at = { doc, client, epoch, fgen: c.fgen!, next: c.next_cseq! };
      }
      const key = syncedKey(id, start.n), stored = await new Promise<any[]>((ok, no) => {
        const st = hdb.transaction("history").objectStore("history"), out: any[] = [];
        rows.forEach((r, i) => { const g = st.get([key, r.time]); g.onsuccess = () => { out[i] = g.result; }; g.onerror = () => no(g.error); });
        st.transaction.oncomplete = () => ok(out);
      });
      const parts: Uint8Array[] = [], envs: Record<string, unknown>[] = [], sent: typeof rows = [];
      // (its ids: after every one it had, and no earlier than now)
      const ms = Math.max(Date.now(), wire.last ? parseInt(wire.last.slice(0, 11), 36) + 1 : 0);
      let bytes = 0;
      for (const [i, r] of rows.entries()) {
        const env = stored[i]?.env;
        if (!env) return void this.stop(id, "invalid", "an unsent patch isn't stored", conn);
        const pieces = piecesOf(enc.encode(JSON.stringify({ ...env, time: r.time, parents: env.parents ?? [] }))), ws: Record<string, unknown>[] = [], bs: Uint8Array[] = [];
        // (as many as a batch takes: a patch in pieces never over two, and never cut)
        if (envs.length && envs.length + pieces.length > LIMITS.batchPatches) break;
        const least = pieces.reduce((n, p) => n + p.length, 0);
        if (envs.length && bytes + least > LIMITS.batchBytes) break;
        if (least > LIMITS.batchBytes) return void this.stop(id, "limit", "a patch over 1 MiB (blobs are 2c-4's)", conn);
        for (const p of pieces) {
          const k = envs.length + ws.length, w = { cseq: at.next + k, id: `${(ms + k).toString(36).padStart(11, "0")}_${client}`, parents: [] as string[] };
          try {
            const b = await sealSlice(this.opts.keys!, { doc, epoch, client, ...w }, p);
            ws.push({ ...w, size: b.length });
            bs.push(b);
          } catch (e) {
            return void this.noKey(id, e, conn, "out");
          }
        }
        const size = bs.reduce((n, b) => n + b.length, 0);
        if (envs.length && bytes + size > LIMITS.batchBytes) break;
        if (size > LIMITS.batchBytes) return void this.stop(id, "limit", "a patch over 1 MiB (blobs are 2c-4's)", conn);
        bytes += size;
        parts.push(...bs);
        envs.push(...ws);
        sent.push(r);
      }
      this.unread.delete(`out ${id}`);
      const body = new Uint8Array(bytes);
      for (let i = 0, to = 0; i < parts.length; to += parts[i++].length) body.set(parts[i], to);
      if (!this.live(id, conn)) return;
      const last = envs[envs.length - 1].id as string;
      // (the last id kept before it is sent; not this client's any more: another tab changed it)
      if (!(await this.tx(id, start.n, (st) => carrier(st, id, { place, client, last })))) { this.again.add(id); return; }
      if (!this.live(id, conn)) return;
      const a = await this.ask(link, link.reserve(), { t: "batch", owner: link.owner, doc, epoch, kind: "notebook", patches: envs, body: toB64(body), fgen: { [client]: at.fgen } });
      if (a.t === "ack") {
        if (await this.tx(id, start.n, (st) => carried(st, id, sent, { place, doc, client }))) tellAcked(key);
        this.events.push({ t: "ack", doc: id, as: doc, patch: sent[sent.length - 1].time, seq: (a.batch as any)?.seq, n: sent.length });
        at.next += envs.length;
        tries = 0;
        continue;
      }
      // (the client's place there isn't what it was taken for, as after an answer that never came: asked again, once what
      // the document has is pulled, so nothing of it goes twice)
      if (["order", "conflict", "fenced", "unknown_client"].includes(String(a.code)) && tries++ < CARRY_TRIES) {
        at = null;
        if (!(await this.pull(id, false, link, conn))) return;
        continue;
      }
      if (await this.asAnother(id, doc, a, link, conn)) this.again.add(id);
      else this.refused(id, a, conn, last);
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
      const token = ++this.holds, after = (a.detail as { retry_after?: unknown } | undefined)?.retry_after, most = this.opts.retryMs ?? 30_000;
      this.held.set(id, token);
      if (code === "storage_full") this.full.add(id);
      // (too many batches a second: as long as the server says, which is short)
      const wait = code === "rate" && typeof after === "number" && after > 0 ? Math.min(most, Math.max(1000, after)) : most;
      if (code !== "readonly") setTimeout(() => { if (this.held.get(id) !== token) return; this.held.delete(id); this.kick(id, false, true); }, wait);
      return;
    }
    this.stop(id, plainDoc(a) ? PLAIN_DOC : code, JSON.stringify(a.detail ?? {}).slice(0, 200));
  }

  // ---- receiving

  // (true: the flight goes on to send; false: the notebook was held or stopped, or the connection is gone)
  private async pull(id: string, startHere: boolean, link: DocLink, conn: number): Promise<boolean> {
    for (let page = 0; page < 1000; page++) {
      const { cursor, start, claimed, wire } = await this.read(id), place = placeOf(link);
      if (!start && !startHere) return true;
      if (!this.live(id, conn) || (wire && !this.sealed)) return false;
      // (what it had read and sent was of another generation of the account's synced data, or another account's)
      // (or, synced before places were noted, may have been: never confirmed by what the server answers to its cursor)
      const known = wire?.place ?? start?.place;
      if (this.sealed && (known !== undefined ? known !== place : start && (cursor || claimed))) { await this.goAs(id, place, id); continue; }
      const doc = wire?.doc ?? id;
      // (what the server had taken of the document refused isn't known, or not all of it: asked, once a connection where it
      // doesn't say)
      if (wire?.ask && doc !== id && !this.asked.has(id)) {
        const old = await this.ask(link, link.reserve(), { t: "pull", owner: link.owner, doc: id, epoch: 1, after: 0, limit: 1 }), taken = plainDoc(old) ? takenOf(old) : undefined;
        if (!this.live(id, conn)) return false;
        // (no answer now: this notebook waits, as after any refusal that passes, so nothing is taken for complete)
        if (old.t === "error" && TRANSIENT.has(String(old.code))) { this.refused(id, old, conn); return false; }
        if (taken) await this.tx(id, start?.n ?? 1, (st) => tookOf(st, id, { place, taken }));
        else this.asked.add(id);
      }
      let epoch = cursor?.epoch ?? 1;
      const after = cursor?.after ?? 0;
      let a = await this.ask(link, link.reserve(), { t: "pull", owner: link.owner, doc, epoch, after, limit: 100 });
      // (a device with no cursor yet, on a document whose history was cleared: the server names the epoch it is in,
      // and that epoch is read from its start, asked once. With a cursor, a clear stops the notebook as before)
      const now = (a.detail as { epoch?: unknown } | undefined)?.epoch;
      if (!cursor && a.t === "error" && a.code === "epoch" && Number.isSafeInteger(now) && (now as number) > epoch) {
        if (!this.live(id, conn)) return false;
        epoch = now as number;
        a = await this.ask(link, link.reserve(), { t: "pull", owner: link.owner, doc, epoch, after, limit: 100 });
      }
      if (a.t === "error") {
        // (synced in the clear before the account was encrypted: it goes as another document, pulled next)
        if (await this.asAnother(id, doc, a, link, conn)) { if (!this.live(id, conn)) return false; continue; }
        // (not on the server yet (its first claim makes it): nothing to pull)
        if (a.code === "unknown_doc" && !plainDoc(a)) {
          // (nor any more, though it had been: all of it goes again, or, deleted for good, its claim is refused, and it stops)
          if (this.sealed && start && (cursor || (claimed && !wire)) && this.live(id, conn)) { await this.goAs(id, place, doc, cursor ? { past: cursor } : {}); continue; }
          return this.answered(id, start, place, conn, !!wire);
        }
        this.refused(id, a, conn);
        return false;
      }
      if (a.t !== "batches" || a.owner !== link.owner || a.doc !== doc || !Array.isArray(a.items)) return this.stop(id, "invalid", "a pull's answer", conn);
      // (a snapshot: keeping the local root, debt and mark across one needs 2c-4: stopped here on DEV (the correctness review's A5))
      if (a.snapshot) return this.stop(id, "snapshot", "a snapshot start is 2c-4's", conn);
      const items = a.items as Record<string, unknown>[];
      // (the document ends before what this device read of it: the server went back to older data.  What it has now is read
      // from its start, and what it hasn't goes again)
      const head = (a.head as { seq?: unknown } | undefined)?.seq;
      if (cursor && Number.isSafeInteger(head) && (head as number) < cursor.after) {
        if (!this.sealed) return this.stop(id, "chain", "the server has less of this notebook than this browser read from it", conn);
        if (!this.live(id, conn)) return false;
        await this.goAs(id, place, doc, { past: cursor });
        continue;
      }
      if (!items.length) return this.answered(id, start, place, conn, !!wire);
      // (with no cursor, the chain from the epoch's seed at the seq its first batch has: a cleared document's epoch
      // begins at its root's seq, not at 1. The chain is consistency, not authentication: it is unkeyed, over values the
      // server gives. With an honest server, only the epoch's first batch chains from the seed (its seq inside that
      // hash), so a page that doesn't start there fails; a server that withholds batches on purpose isn't caught here,
      // as it wasn't from seq 0 either)
      const first = items[0].seq;
      if (!cursor && !(Number.isSafeInteger(first) && (first as number) >= 1)) return this.stop(id, "chain", "a pull's first batch has no seq", conn);
      const from: ChainState = cursor ? { seq: cursor.after, recv: cursor.recv, chain: fromHex(cursor.chain) } : chainStartAt(link.owner, doc, epoch, first as number);
      const page: ChainedBatch[] = items.map((b) => ({ seq: b.seq as number, recv: b.recv as number, epoch, author: String(b.author), writer: String(b.writer), envs: JSON.stringify(b.patches), body: fromB64(b.body, LIMITS.batchBytes), chain: String(b.chain) }));
      const v = verifyChainPage({ epoch }, from, page);
      if (v.ok === false) return this.stop(id, "chain", `${v.why} at seq ${v.at}`, conn);
      // (each patch: its envelope and its payload slice, the stored patch again; one that carries its own time or
      // parents is refused, as sync-server §5.2 says)
      const rows: { time: string; env: Record<string, unknown> }[] = [];
      let whole = false;
      for (let i = 0; i < items.length; i++) {
        let at = 0, got: Uint8Array[] = [];
        for (const e of items[i].patches as { id: string; cseq: number; parents: string[]; size: number }[]) {
          let bytes = page[i].body.subarray(at, at + e.size);
          at += e.size;
          // (every slice of the page opened before anything of it is applied: one that doesn't stops the notebook)
          if (this.opts.keys) {
            if (!Number.isSafeInteger(e.cseq)) return this.stop(id, "e2e", "a sealed patch's envelope has no cseq", conn);
            try {
              bytes = await openSlice(this.opts.keys, whereOf(doc, epoch, e), bytes);
            } catch (err) {
              return this.noKey(id, err, conn, "in");
            }
          }
          // (a piece of a carried patch: all of them in this batch, one after another)
          const cut = this.sealed && bytes[0] === 0 && bytes.length > 3;
          if (cut ? bytes[1] !== got.length || bytes[2] <= bytes[1] : got.length) return this.stop(id, "invalid", "the pieces of a patch aren't all there, in order", conn);
          if (cut) {
            got.push(bytes.subarray(3));
            if (got.length < bytes[2]) continue;
            bytes = new Uint8Array(got.reduce((n, p) => n + p.length, 0));
            for (let k = 0, to = 0; k < got.length; to += got[k++].length) bytes.set(got[k], to);
            got = [];
          }
          const payload = JSON.parse(dec.decode(bytes));
          // (sealed: a patch carried by this one, as its device made it)
          if (this.sealed && payload && isPatchId(payload.time) && Array.isArray(payload.parents) && payload.parents.every(isPatchId)) {
            whole = true;
            rows.push({ time: payload.time, env: payload });
            continue;
          }
          if (payload && ("time" in payload || "parents" in payload)) return this.stop(id, "invalid", "a payload with its own time or parents", conn);
          rows.push({ time: e.id, env: { ...payload, time: e.id, parents: e.parents } });
        }
        if (got.length) return this.stop(id, "invalid", "the pieces of a patch aren't all there, in order", conn);
      }
      this.unread.delete(`in ${id}`);
      const next = { epoch, after: v.state.seq, recv: v.state.recv, chain: hex(v.state.chain) };
      // (its patches are carried here, whoever began it: this device's are too from now on, as the server knows none of
      // them by its own id)
      if (whole && !wire) { await this.goAs(id, place, doc, { whole: false }); continue; }
      let out: any;
      try { out = await this.tx(id, start?.n ?? 1, (st) => applyPage(st, id, { expect: cursor, next, rows, start: start ? undefined : { client: makeClientId() }, place: this.sealed ? place : undefined, wire: this.sealed ? wire?.doc ?? null : undefined })); } catch (e) {
        // (another tab of this browser, whose connection this one takes over or gives up, applied it: read again from there)
        if ((e as { moved?: boolean })?.moved && this.live(id, conn)) continue;
        throw e;
      }
      for (const r of wire ? out.fresh : rows) tellHistory(syncedKey(id, start?.n ?? 1), r.env);
      if (out.own) tellAcked(syncedKey(id, start?.n ?? 1));
      this.absent.delete(id);
      this.events.push({ t: "page", doc: id, through: next.after, applied: out.applied });
      if (out.applied > 0 && this.opts.onPage) {
        try {
          this.opts.onPage({ doc: id, applied: out.applied, at: wire ? Math.max(...out.fresh.map((r: { time: string }) => parseInt(r.time.slice(0, 11), 36))) : Math.max(...page.map((b) => b.recv)) });
        } catch {}
      }
      if (!a.more && !out.ask) return true;
    }
    return true;
  }
  // (nothing (more) of it there: the server's word on it is had, noted once, by a sealed one alone (what is said synced in
  // the clear isn't, once the account is encrypted); not written, noted at a later pull)
  private async answered(id: string, start: { n: number; place?: string } | null, place: string, conn: number, wire?: boolean): Promise<true> {
    if (!start && wire && conn === this.conn) this.absent.add(id);
    if (this.sealed && start && start.place !== place && conn === this.conn) await this.tx(id, start.n, (st) => notePlace(st, id, place)).catch(() => {});
    return true;
  }
  private async read(id: string): Promise<{ cursor: { epoch: number; after: number; recv: number; chain: string } | null; start: { n: number; place?: string } | null; claimed: boolean; wire: Wire | null }> {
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
