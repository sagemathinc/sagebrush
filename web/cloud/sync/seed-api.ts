// The seed's two seams, exactly as the shared text of sync A5 r5 §3 and
// LTI seed r5 §5.5 defines them (CORR-SEED-4, CORR-SEED-5, LIMIT-SEED-R3-1).
// the auth owner implements SeedAccount in SyncAccount; Course implements
// SeedSource.  The SyncDoc's side (web/cloud/sync/seed.ts) calls them, and answers
// SeedOutcomeAnswer to the account's expiry question.
//
// Nothing here is one transaction across the two stores.  The SyncDoc's
// durable `meta.seed_attempt` is the one authority on an attempt's outcome,
// and the account never infers an outcome from time.

/** An attempt's per-document sequence number: it only rises (a u64 on the wire; < 2^53 here). */
export type AttemptSeq = number;
/** An attempt's id: 16 random bytes, as 32 lowercase hex digits. */
export type AttemptId = string;

/** The account's one seed-hold row per live document, as its answers report it. */
export interface SeedHoldRow {
  attempt_seq: AttemptSeq;
  attempt_id: AttemptId;
  state: "held" | "released" | "converted";
}

/** `holdServerBatch`'s answers. */
export type HoldAnswer =
  /** charged: a new hold, or the same hold answered again */
  | { ok: true }
  /** nothing charged */
  | { ok: false; reason: "fenced" | "released" | "purged" }
  /** nothing charged: the ordinary batch-hold refusals (r9 §5.7, sync-server §6.1) */
  | { ok: false; reason: "storage_full" | "readonly" | "busy"; retry_after?: number };

/** `settleServerBatch`'s answer: the document's row after the call, or `purged` (nothing written). */
export type SettleAnswer = { purged: true } | { purged?: false; row: SeedHoldRow | null };

export interface SeedAccount {
  /**
   * Both calls are each one SyncAccount transaction that first checks the
   * document has a live `docs` row in the account: if not (purged or
   * absent), nothing is written (no row, no charge) and the answer is
   * `purged`.  A same-seq call must match the row's stored `attempt_id`, and
   * a row's `bytes` never change once written (CORR-SEED-5, a reviewer's r5 notes).
   * The account keeps ONE such row per live document, deleted by its purge.
   *
   * One SyncAccount transaction.  Not live in the account: `purged`, nothing written.
   * No row: charge `bytes`, insert `held`, expires = now + 40 s.  A higher seq: `fenced`.
   * This seq: `held` answers ok again; `released` or `converted` answers `released`.
   * A lower seq: supersede it (refunding it if `held`), then charge and write this one.
   */
  holdServerBatch(a: { doc: string; attempt_seq: AttemptSeq; attempt_id: AttemptId; bytes: number; rows: 1 }): Promise<HoldAnswer>;
  /**
   * One SyncAccount transaction, idempotent, sent after the SyncDoc's own commit.
   * Not live in the account: `purged`, nothing written (the same check as the hold's).
   * `appended` (with the document's total after the append), row `held` at this seq: the hold is dropped,
   * `total` replaces it, and the row becomes `converted`.
   * `retired`: a `held` row at this seq is refunded and becomes `released`; with no row, or a lower seq
   * (refunded if `held`), this seq is written `released`.
   * Otherwise nothing is written.  Every call answers the row as it stands after it.
   */
  settleServerBatch(a: { doc: string; attempt_seq: AttemptSeq; attempt_id: AttemptId; outcome: "appended"; total: number }): Promise<SettleAnswer>;
  settleServerBatch(a: { doc: string; attempt_seq: AttemptSeq; attempt_id: AttemptId; outcome: "retired" }): Promise<SettleAnswer>;
}

/**
 * The SyncDoc's answer to the account's expiry question, `seedOutcome(attempt_seq, attempt_id)`
 * (asked for a `held` row past `expires`, bounded at 2 s, ≤ 1 a minute per row).
 * `appended` converts; `retired` refunds; `pending` (only while that attempt's in-memory owner
 * still runs) keeps the row held, as does no answer.
 */
export type SeedOutcomeAnswer =
  | { outcome: "appended"; total: number }
  | { outcome: "retired" }
  | { outcome: "pending" };

/** `Course.seed(actor, doc)`: the announced `{sha256, size}`, then the bytes (A5 r5 §3 step 2). */
export type SeedFetch =
  | { ok: true; sha256: string; size: number; body: AsyncIterable<Uint8Array> }
  | { ok: false; reason: "busy" | "seeding" | "not_found" };

export interface SeedSource {
  /** Course aborts the stream at 15 s, a purge or an epoch change; the SyncDoc aborts it through `signal`. */
  seed(a: { actor: string; doc: string }, signal: AbortSignal): Promise<SeedFetch>;
}
