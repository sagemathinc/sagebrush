// The databaseSize fixture (plan-sync-slice2-r9 §5.7 errata, addendum 1 §6;
// plan-sync-dev-dbsize-probe r3): a document object's own SQLite size against
// its charge, step by step.  One source for both places it runs:
// web/cloud/sync/test-sync.mjs (Miniflare, SyncDoc through its test seams) and the
// DEV probe (web/cloud/sync/dev-probe.ts, SyncDocProbe on real Cloudflare).  Pure: no
// Cloudflare import, no clock but the caller's.
//
// After every measured step: databaseSize ≤ 0.95 × do_bytes (raw integers);
// the charge is the document's own recount from its rows, and counted; the
// schema is the one asked for.  After the first, every step's growth is
// recorded, and where its charge grew (dCharge > 0) dSize ≤ 0.95 × dCharge +
// 4 pages (part-filled last pages: the fixed charge and the 5% cover them in
// the overall bound).  Every operation must succeed, by count and by step: a
// fixture that stopped early can't pass as a small database.

/** What the fixture calls on the document (SyncDoc's methods, through a stub or `this`). */
export interface SizeDoc {
  init(a: { owner_account: string; owner_hash: string; doc: string; kind: string; fence_rows: number; expires: number }): Promise<unknown>;
  /** a v2 spec's rows, written into the v2 tables (SyncDoc's seedV2Rows) */
  seedV2?(a: { n: number }): Promise<unknown>;
  /** up to `pages` steps of the v3 migration (SyncDoc's migratePagesNow) */
  migratePages?(a: { pages: number }): Promise<{ done: boolean; phase: string | null }>;
  /** the head's seq set to `seq` (SyncDoc's setHeadSeqNow): for the high-seq cliff step */
  setHeadSeq?(a: { seq: number }): Promise<unknown>;
  /** a client claimed before its first batch (r9 §5.8, SyncDoc's claim) */
  claim(a: { account: string; writer: string; epoch: number; client: string; claims_unused: number; expires: number }): Promise<unknown>;
  /** the claim caps lifted for this object, so a fixture can claim its thousands of clients (SyncDoc's testClaimCaps; the probe's objects lift them themselves) */
  liftClaimCaps?(): Promise<unknown>;
  fence(a: { ids: { id: string; expires: number }[] }): Promise<unknown>;
  fenceSession(a: { session: string; expires: number; keepOpen?: boolean }): Promise<unknown>;
  batch(a: unknown): Promise<unknown>;
  clear(a: unknown): Promise<unknown>;
  /** the same on a probe's object, where the message is refused (dev-probe.ts) */
  endEpoch?(a: unknown): Promise<unknown>;
  /** a snapshot registered (SyncDoc's snapshot, 2b-7): the account pinned its blob first, which the fixture has none of */
  snapshot?(a: { account: string; epoch: number; at_seq: number; sha256: string; bytes: number; kept: number; pin_expires: number }): Promise<unknown>;
  /** the snapshot cadence lifted for this object (SyncDoc's testSnapshotCadence; a probe object's is lifted already) */
  liftSnapshotCadence?(): Promise<unknown>;
  /** the object's alarm held off, so the fixture drives the deletion itself (SyncDoc's testHoldAlarm; a probe object's alarm does nothing) */
  holdAlarm?(): Promise<unknown>;
  /** up to `steps` steps of a retired epoch's deletion (SyncDoc's retireStepsNow), and where it stands */
  retireSteps?(a: { steps: number }): Promise<{ more: boolean; retired: [number, string][]; releases: number } | null>;
  /** up to `n` releases dropped with their charge, as the account's acknowledgement does (SyncDoc's dropReleasesNow) */
  dropReleases?(a: { n: number }): Promise<number>;
}
/** The document's size beside its charge, read after a step. */
export interface Readout {
  databaseSize: number;
  do_bytes: number;
  /** the charge counted again from the rows (SyncDoc's recount: charge.ts's fixedCharge, batchRowCharge, rangeCharge) */
  recount: number;
  /** whether the document holds totals under the current charges */
  counted: boolean;
  legacy: boolean;
}
export interface Spec {
  /** fence rows of each kind the document reserves, and that the fixture fills */
  rows: number;
  legacy: boolean;
  /** [body size, batches]: a batch's body is split into patches of at most 256 KiB, over 4 clients */
  bodies: readonly (readonly [number, number])[];
  /** patches from new clients, 500 to a batch */
  clients: number;
  /** patches with a blob each, 500 to a batch, then a clear that releases them */
  releases: number;
  /** patches from new clients with 64-character ids, from a 64-character device: the longest clients rows (2b-2) */
  long: number;
  /**
   * a v2 document (made before 2b-2): this many batches, clients and ranges rows of the longest form, seeded into
   * its v2 tables, then migrated to v3 (2b r4 §2.3, §6); 0 for a document made at v3.  A v2 spec runs only its own
   * steps: no request may come before the seed, since the first migrates the document.
   */
  v2: number;
  /**
   * batches of 98 patches with 17-byte ids (a 5-byte client), at a seq of 2^52 or more: ranges rows at a pageShare
   * cliff, where an 8-byte seq takes a row from 2 to 1 a page (LIMIT-36-2); 0 for none.  Its step comes last.
   */
  cliff: number;
}

/** The fixture's synthetic owner: never a real account, never in SYNC_ACCOUNTS. */
export const OWNER = "fefefefe-0001-4fef-8fef-fefefefefe01";
export const DEVICE = "fixture-device-0001";
/** The longest device id the protocol allows (64 of [0-9A-Za-z_-]), for the longest clients rows. */
export const LONG_DEVICE = "fixture-device-long-".padEnd(64, "0");
const SWEEP = [[10, 20], [100, 20], [185, 20], [242, 20], [315, 20], [412, 20], [548, 20], [753, 20], [1000, 20], [1093, 20], [1500, 20], [1775, 20], [2000, 20], [3000, 20], [4000, 20], [8000, 8], [12000, 8], [65536, 4], [262144, 2], [1 << 20, 1]] as const;
/** The three fixtures (errata §6), unchanged from test-sync.mjs. */
export const SPECS = {
  f1: { rows: 32, legacy: false, bodies: SWEEP, clients: 2000, releases: 1000, long: 500, v2: 0, cliff: 40 },
  f2: { rows: 1024, legacy: false, bodies: [[10, 20], [2000, 20]], clients: 0, releases: 0, long: 0, v2: 0, cliff: 0 },
  f3: { rows: 8, legacy: true, bodies: [[10, 20], [1000, 20], [2000, 20], [12000, 8], [262144, 2]], clients: 500, releases: 500, long: 500, v2: 0, cliff: 40 },
  // (2b-2: a v2 document's migration, at its largest: old and shadow tables full, just before the cutover)
  f4: { rows: 32, legacy: false, bodies: [], clients: 0, releases: 0, long: 0, v2: 1000, cliff: 0 },
  // (2b-2, LIMIT-36-1: a small v2 document's migration, new and legacy, where the shadow schema's first pages can't
  // hide in the rows' headroom)
  f5: { rows: 8, legacy: false, bodies: [], clients: 0, releases: 0, long: 0, v2: 1, cliff: 0 },
  f6: { rows: 8, legacy: true, bodies: [], clients: 0, releases: 0, long: 0, v2: 1, cliff: 0 },
} as const satisfies Record<string, Spec>;
export type FixtureName = keyof typeof SPECS;
export const isFixture = (s: unknown): s is FixtureName => typeof s === "string" && Object.hasOwn(SPECS, s);

const PATCH = 256 << 10;
const AFTER_CLEAR = 20;
const sha64 = (k: number) => k.toString(16).padStart(64, "0");
const pid = (t: number, client: string) => t.toString(36).padStart(11, "0") + "_" + client;

/** The measured steps, in order, of a spec. */
export function stepNames(spec: Spec): string[] {
  if (spec.v2) return ["made, empty", ...V2_STEPS(spec.v2)];
  return [
    "made, empty",
    `${spec.rows} fence pairs`,
    ...spec.bodies.map(([size, n]) => `${n} batches, ${size} B bodies`),
    `${spec.clients} new clients: ranges and clients rows`,
    `${spec.long} new clients with 64-character ids, from a 64-character device`,
    `${spec.releases} patches with a blob each`,
    "snapshots: 4 registered, the newest 3 kept (the table made when first used)",
    ...RETIRE_STEPS(spec.releases),
    `after the clear: ${AFTER_CLEAR} batches of 2,000 B`,
    `${spec.cliff} ranges rows at a page cliff (98 17-byte ids each), at a seq of 2^52 or more`,
  ];
}
/** The operations, in order, of a spec: init, the fences, every batch, the clear. */
export function operationCount(spec: Spec): number {
  // (a v2 spec: init, the seed, the migration (its pages, one operation), one batch after it)
  // (and a claim for each client before its first batch, 2b-3)
  if (spec.v2) return 4 + 1;  // (the seed, the migration's pages as one, and the batch after it, beside init; its client's claim)
  const batches = spec.bodies.reduce((n, [, k]) => n + k, 0);
  const claims = Math.min(4, Math.max(0, ...spec.bodies.map(([, k]) => k))) + spec.clients + spec.long + (spec.releases ? 1 : 0) + 1 + Math.min(4, AFTER_CLEAR) + (spec.cliff ? 1 : 0);
  // (and the clear's deletion, 2b-4: the batches stage, the releases handed back, the ranges stage, the rest; and the
  // 4 snapshots registered before the clear, 2b-7)
  return 1 + Math.ceil(spec.rows / 64) + spec.rows + batches +
    Math.ceil(spec.clients / 500) + Math.ceil(spec.long / 500) + Math.ceil(spec.releases / 500) + 4 + 1 + 4 + AFTER_CLEAR + (spec.cliff ? 1 + spec.cliff : 0) + claims;
}
/** The clear's steps (2b-4): the old epoch retired, then measured at each stage of its deletion that has rows. */
const RETIRE_STEPS = (releases: number) => [
  "clear: the old epoch retired, its rows kept",
  `deletion: the old epoch's batches deleted, ${releases} releases rows`,
  "deletion: the releases handed back, the old epoch's ranges deleted",
  "deletion: the old epoch gone",
];
/** The deletion's stages, as doc.ts's RETIRE_STAGES: where a retired epoch's deletion is, by index (gone past the last). */
const RETIRE_ORDER = ["compaction", "snapshots", "segments", "batches", "ranges", "clients"];
/** How many deletion steps a fixture may take before it gives up (1,000 rows a step). */
const RETIRE_STEP_LIMIT = 10_000;
/** A v2 spec's steps after "made, empty". */
const V2_STEPS = (n: number) => [
  `${n} v2 rows seeded: the longest batches, clients and ranges rows, as before 2b-2`,
  "v3 migration: the shadow schema made, no row copied yet",
  "v3 migration: old and shadow tables full, just before the cutover",
  "v3 migration: cut over, counted again, and one batch",
];
/** How many migration pages a fixture may take before it gives up (1,000 rows a page). */
const MIGRATE_PAGE_LIMIT = 10_000;

export interface Step {
  step: string;
  schema: "new" | "legacy";
  databaseSize: number;
  do_bytes: number;
  recount: number;
  counted: boolean;
  /** growth since the step before (absent on the first) */
  dSize?: number;
  dCharge?: number;
  ratio: number;
}
export interface FixtureRecord {
  steps: Step[];
  ops: { expected: number; done: number; failed: string[] };
}

const okResult = (r: unknown): r is { ok: { head?: { epoch: number; seq: number }; made?: boolean } } =>
  !!r && typeof r === "object" && "ok" in r && !!(r as { ok: unknown }).ok;

/**
 * Drive one fixture on `d`, measuring with `size` after each step.  `ids`
 * numbers the patches (shared across fixtures in test-sync.mjs, so its ids
 * are what they were).  Never throws for a refused operation: it is recorded
 * in ops.failed, and the record fails evaluation.
 */
export async function runFixture(
  d: SizeDoc,
  size: () => Promise<Readout>,
  o: { owner_hash: string; doc: string; spec: Spec; ids?: { t: number }; now?: () => number },
): Promise<FixtureRecord> {
  const { spec, doc } = o;
  const now = o.now ?? (() => Date.now());
  const ids = o.ids ?? { t: 1 };
  const w = { account: OWNER, writer: `session:${DEVICE}`, author: "person", device: DEVICE };
  const steps: Step[] = [];
  const ops = { expected: operationCount(spec), done: 0, failed: [] as string[] };
  const op = (what: string, ok: boolean) => (ops.done++, ok || ops.failed.push(what));
  let head = { epoch: 1, seq: 0 };
  const cseq = new Map<string, number>();
  const measure = async (step: string) => {
    const z = await size();
    const last = steps.at(-1);
    const s: Step = { step, schema: z.legacy ? "legacy" : "new", databaseSize: z.databaseSize, do_bytes: z.do_bytes, recount: z.recount, counted: z.counted, ratio: +(z.databaseSize / z.do_bytes).toFixed(3) };
    if (last) Object.assign(s, { dSize: z.databaseSize - last.databaseSize, dCharge: z.do_bytes - last.do_bytes });
    steps.push(s);
  };
  const claimed = new Set<string>();
  const claim = async (client: string, writer: string) => {
    const k = `${head.epoch}:${client}`;
    if (claimed.has(k)) return;
    claimed.add(k);
    let r: unknown;
    // (busy is retried as a batch's is: after the migration's cutover, while its recount runs in pages)
    for (let i = 0; i < 20; i++) {
      r = await d.claim({ account: OWNER, writer, epoch: head.epoch, client, claims_unused: 64, expires: now() + 300_000 });
      if (!(!!r && typeof r === "object" && (r as { error?: { code?: string } }).error?.code === "busy")) break;
    }
    op(`claim ${client}`, okResult(r));
  };
  const send = async (what: string, patches: [string, number, string[]?][], device = DEVICE, retryBusy = 0) => {
    for (const [client] of patches) await claim(client, `session:${device}`);
    const es = patches.map(([client, sz, blobs]) => {
      const k = (cseq.get(client) ?? 0) + 1;
      cseq.set(client, k);
      return { cseq: k, id: pid(ids.t++, client), parents: [], size: sz, ...(blobs ? { blobs } : {}) };
    });
    const body = new Uint8Array(es.reduce((n, e) => n + e.size, 0)).fill(120);
    const ww = device === DEVICE ? w : { ...w, writer: `session:${device}`, device };
    let r: unknown;
    // (busy is retried only where a step asks: after the migration's cutover, while its recount runs in pages)
    for (let i = 0; ; i++) {
      r = await d.batch({ ...ww, batch: { doc, epoch: head.epoch, patches: es, body }, fgen: Object.fromEntries(es.map((e) => [e.id.slice(12), 0])), pin_expires: now() + 300_000 });
      const busy = !!r && typeof r === "object" && (r as { error?: { code?: string } }).error?.code === "busy";
      if (!busy || i >= retryBusy) break;
    }
    if (okResult(r) && r.ok.head) head = r.ok.head;
    op(what, okResult(r));
  };
  const made = await d.init({ owner_account: OWNER, owner_hash: o.owner_hash, doc, kind: "notebook", fence_rows: spec.rows, expires: now() + 300_000 });
  op("init", okResult(made) && made.ok.made === true);
  await d.liftClaimCaps?.();
  await d.liftSnapshotCadence?.();
  await measure("made, empty");
  if (spec.v2) {
    // (a v2 document: seeded, then migrated a page at a time, measured at the largest point and after)
    const names = V2_STEPS(spec.v2);
    let ok = !!d.seedV2 && !!d.migratePages;
    try {
      if (ok) await d.seedV2!({ n: spec.v2 });
    } catch {
      ok = false;
    }
    op("seed v2", ok);
    await measure(names[0]);
    let m = { done: false, phase: null as string | null }, pages = 0;
    // (the first page makes the shadow schema and copies nothing: measured at once, LIMIT-36-1)
    try {
      if (ok) (m = await d.migratePages!({ pages: 1 })), pages++;
    } catch {
      ok = false;
    }
    await measure(names[1]);
    try {
      while (ok && !m.done && m.phase !== "cutover" && pages++ < MIGRATE_PAGE_LIMIT) m = await d.migratePages!({ pages: 1 });
    } catch {
      ok = false;
    }
    await measure(names[2]);
    try {
      if (ok && !m.done) m = await d.migratePages!({ pages: 1 });
    } catch {
      ok = false;
    }
    op("migrate", ok && m.done);
    await send("a batch after the migration", [["fixm", 2000]], DEVICE, 20);
    await measure(names[3]);
    return { steps, ops };
  }
  // its fence rows, up to the reserve: no charge moves, the pages are in the fixed charge
  const until = now() + 3_600_000;
  for (let i = 0; i < spec.rows; i += 64) {
    const r = await d.fence({ ids: Array.from({ length: Math.min(64, spec.rows - i) }, (_, j) => ({ id: `fixture-admission-${i + j}`, expires: until })) });
    op(`fence ${i}`, !!r && typeof r === "object");
  }
  for (let i = 0; i < spec.rows; i++) {
    let ok = true;
    try {
      await d.fenceSession({ session: sha64(1_000_000 + i), expires: until, keepOpen: true });
    } catch {
      ok = false;
    }
    op(`fenceSession ${i}`, ok);
  }
  await measure(`${spec.rows} fence pairs`);
  // the batch sweep: n batches a body size, over 4 clients; a patch is at most 256 KiB inline
  for (const [sz, n] of spec.bodies) {
    for (let i = 0; i < n; i++) {
      const parts = Array.from({ length: Math.ceil(sz / PATCH) }, (_, j) => Math.min(PATCH, sz - j * PATCH));
      await send(`batch ${sz} B #${i}`, parts.map((p) => [`fixc${i % 4}`, p]));
    }
    await measure(`${n} batches, ${sz} B bodies`);
  }
  // ranges and clients: batches of 500 patches, each from a new client
  for (let i = 0; i < spec.clients; i += 500) await send(`new clients ${i}`, Array.from({ length: Math.min(500, spec.clients - i) }, (_, j): [string, number] => [`fixn${i + j}`, 1]));
  await measure(`${spec.clients} new clients: ranges and clients rows`);
  // the longest clients rows: 64-character client ids (76-character patch ids) from a 64-character device
  for (let i = 0; i < spec.long; i += 500) await send(`long clients ${i}`, Array.from({ length: Math.min(500, spec.long - i) }, (_, j): [string, number] => [`fixl${i + j}_`.padEnd(64, "y"), 1]), LONG_DEVICE);
  await measure(`${spec.long} new clients with 64-character ids, from a 64-character device`);
  // releases: a batch of patches with a blob each, then a clear (the old epoch's blobs go to releases)
  for (let i = 0; i < spec.releases; i += 500) await send(`blobs ${i}`, Array.from({ length: Math.min(500, spec.releases - i) }, (_, j): [string, number, string[]] => ["fixb", 1, [sha64(i + j + 1)]]));
  await measure(`${spec.releases} patches with a blob each`);
  // (snapshots, 2b-7: 4 at the last 4 batches, the newest 3 kept: the first one's identity goes to releases)
  for (let k = 3; k >= 0; k--) {
    let ok = !!d.snapshot;
    try {
      if (ok) ok = okResult(await d.snapshot!({ account: OWNER, epoch: head.epoch, at_seq: head.seq - k, sha256: sha64(900_000 + k), bytes: 4096, kept: 3, pin_expires: now() + 300_000 }));
    } catch {
      ok = false;
    }
    op(`snapshot at ${head.seq - k}`, ok);
  }
  await measure("snapshots: 4 registered, the newest 3 kept (the table made when first used)");
  // (its root's client claimed in the epoch it clears, its next patch the root: the bootstrap, 2b r4 §2.4)
  await claim("fixroot", w.writer);
  // (the deletion is driven here, a step at a time (2b r4 §2.4, §6: a retired epoch at each stage): the object's alarm
  // is held off, and the releases are handed back as the account's acknowledgement would)
  await d.holdAlarm?.();
  const old = head.epoch;
  const cl = await (d.endEpoch ? d.endEpoch.bind(d) : d.clear.bind(d))({ ...w, expect_head: head, root: { doc, epoch: head.epoch + 1, patches: [{ cseq: 1, id: pid(ids.t++, "fixroot"), parents: [], size: 4 }], body: new TextEncoder().encode("root") }, fgen: { fixroot: 0 }, pin_expires: now() + 300_000 });
  if (okResult(cl) && cl.ok.head) head = cl.ok.head;
  op("clear", okResult(cl));
  cseq.clear();
  const names = RETIRE_STEPS(spec.releases);
  await measure(names[0]);
  // (the old epoch's stage, by RETIRE_ORDER's index; past the last once it is gone)
  const at = (r: { retired: [number, string][] }) => {
    const e = r.retired.find(([epoch]) => epoch === old);
    return e ? RETIRE_ORDER.indexOf(e[1]) : RETIRE_ORDER.length;
  };
  const retire = async (what: string, past: string | null) => {
    const want = past === null ? RETIRE_ORDER.length : RETIRE_ORDER.indexOf(past) + 1;
    let ok = !!d.retireSteps, r: Awaited<ReturnType<NonNullable<SizeDoc["retireSteps"]>>> = null;
    try {
      for (let i = 0; ok && i < RETIRE_STEP_LIMIT; i++) {
        r = await d.retireSteps!({ steps: 1 });
        if (!r || at(r) >= want) break;
      }
    } catch {
      ok = false;
    }
    op(what, ok && !!r && at(r) >= want);
  };
  await retire("delete the old epoch's batches", "batches");
  await measure(names[1]);
  let dropped = !!d.dropReleases;
  try {
    if (dropped) await d.dropReleases!({ n: 2 * spec.releases + 1 });
  } catch {
    dropped = false;
  }
  op("hand the releases back", dropped);
  await retire("delete the old epoch's ranges", "ranges");
  await measure(names[2]);
  await retire("delete the rest of the old epoch", null);
  await measure(names[3]);
  for (let i = 0; i < AFTER_CLEAR; i++) await send(`after the clear #${i}`, [[`fixr${i % 4}`, 2000]]);
  await measure(`after the clear: ${AFTER_CLEAR} batches of 2,000 B`);
  // the page cliff: ranges rows of 98 17-byte ids, at a seq of 2^52 or more (8 bytes in SQLite), LIMIT-36-2
  if (spec.cliff) {
    let ok = !!d.setHeadSeq;
    try {
      if (ok) await d.setHeadSeq!({ seq: 2 ** 52 + head.seq });
      head = { ...head, seq: 2 ** 52 + head.seq };
    } catch {
      ok = false;
    }
    op("set the head's seq", ok);
    for (let i = 0; i < spec.cliff; i++) await send(`cliff #${i}`, Array.from({ length: 98 }, (): [string, number] => ["fixq0", 1]));
  }
  await measure(`${spec.cliff} ranges rows at a page cliff (98 17-byte ids each), at a seq of 2^52 or more`);
  return { steps, ops };
}

/**
 * Whether step `i` of `spec` is counted (doc.ts init and ensureTotals): a legacy document is made as slice 2a-i
 * made one, counted under no charges' version, and is counted at its first batch, so false on its first two steps;
 * a v2 spec is made counted (uncounted if legacy), seeded under the charges before v3 and so uncounted until the cutover's recount (its
 * last step); a new one is counted throughout.
 */
export const expectCounted = (spec: Spec, i: number): boolean => (spec.v2 ? (i === 0 ? !spec.legacy : i === 4) : !(spec.legacy && i < 2));

/** One predicate's verdict on a record. */
export interface Finding {
  what: string;
  ok: boolean;
  detail?: unknown;
}
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
/**
 * Every predicate of the plan (r3 §0.1–0.5) on one fixture's record, each
 * reported: the operations, the step set, the ratio after every step, the
 * growth where dCharge > 0, the charge pin, the schema, finite fields.
 */
export function evaluate(spec: Spec, rec: unknown): Finding[] {
  const out: Finding[] = [];
  const names = stepNames(spec);
  const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
  // (the record's shape first: a missing or malformed part is a named failure, never an exception)
  const r = isObj(rec) ? rec : null;
  const ops = r && isObj(r.ops) ? r.ops : null;
  const opsOk = !!ops && fin(ops.expected) && fin(ops.done) && Array.isArray(ops.failed);
  out.push({ what: "the record has ops {expected, done, failed[]}", ok: opsOk, detail: r ? r.ops : rec });
  out.push({
    what: "every operation succeeded",
    ok: opsOk && ops!.done === ops!.expected && ops!.expected === operationCount(spec) && (ops!.failed as unknown[]).length === 0,
    detail: opsOk ? { ...ops, failed: (ops!.failed as unknown[]).slice(0, 20) } : null,
  });
  const stepsOk = !!r && Array.isArray(r.steps) && (r.steps as unknown[]).every(isObj);
  out.push({ what: "the record has steps, each an object", ok: stepsOk, detail: r ? r.steps : null });
  if (!stepsOk) return out;
  const steps = r!.steps as Record<string, unknown>[];
  out.push({ what: "the measured steps are exactly the spec's", ok: steps.length === names.length && steps.every((st, i) => st.step === names[i]), detail: steps.map((st) => st.step) });
  const schema = spec.legacy ? "legacy" : "new";
  for (const [i, st] of steps.entries()) {
    const s = st as unknown as Step;
    const name = typeof s.step === "string" ? s.step : `step ${i}`;
    const finite = fin(s.databaseSize) && fin(s.do_bytes) && fin(s.recount) && s.do_bytes > 0 && (i === 0 || (fin(s.dSize) && fin(s.dCharge)));
    out.push({ what: `${name}: finite fields`, ok: finite, detail: s });
    out.push({ what: `${name}: databaseSize ≤ 0.95 × do_bytes`, ok: finite && s.databaseSize <= 0.95 * s.do_bytes, detail: s });
    // (mid-migration the shadow rows are charged and not yet in the recount, which reads the old tables: at least it)
    const migrating = !!spec.v2 && (i === 2 || i === 3);
    out.push(migrating
      ? { what: `${name}: do_bytes covers the recount and the shadow copies (≥ the recount)`, ok: finite && s.do_bytes >= s.recount, detail: s }
      : { what: `${name}: do_bytes is the document's recount`, ok: finite && s.do_bytes === s.recount, detail: s });
    // (exactly expectCounted's, and always a boolean)
    const want = expectCounted(spec, i);
    out.push({ what: `${name}: counted is exactly ${want}`, ok: typeof s.counted === "boolean" && s.counted === want, detail: { counted: s.counted } });
    out.push({ what: `${name}: the ${schema} schema`, ok: s.schema === schema, detail: s.schema });
    // (the secondary bound, exactly where Miniflare's fixture applied it: a step whose charge grew)
    if (i > 0 && fin(s.dCharge) && s.dCharge > 0) out.push({ what: `${name}: its growth ≤ 0.95 × its charge + 4 pages`, ok: fin(s.dSize) && s.dSize <= 0.95 * s.dCharge + 4 * 4096, detail: s });
  }
  return out;
}

/**
 * Real Durable Objects' databaseSize beside Miniflare's, for the same step: measured, not derived.  Of the 66 steps
 * in both 781b074b's DEV probe and its CI (dev-size-deltas.json), DEV took 1 page more in 61 and 2 pages more in 5,
 * and all 5 at a Miniflare size of 160 KiB or more.  So this model: 1 page, or 2 from 128 KiB.  test-sync.mjs checks
 * that it covers every measured pair, and applies it (devModel) to Miniflare's fixtures: a regression guard for
 * what was measured, not a proof for steps nobody measured.  The DEV probe stays the authority.
 */
export const DEV_EXTRA = { pages: 1, largePages: 2, largeFrom: 128 * 1024 } as const;
export const devExtraPages = (miniflareSize: number): number => (miniflareSize >= DEV_EXTRA.largeFrom ? DEV_EXTRA.largePages : DEV_EXTRA.pages);
/** Every step's databaseSize plus DEV_EXTRA's pages ≤ 0.95 × do_bytes: the 0.95 rule as DEV would measure it (Miniflare only). */
export function devModel(rec: { steps: Step[] }): Finding[] {
  return rec.steps.map((s) => {
    const dev = s.databaseSize + devExtraPages(s.databaseSize) * 4096;
    return { what: `${s.step}: databaseSize + DEV's ${devExtraPages(s.databaseSize)} page(s) ≤ 0.95 × do_bytes`, ok: fin(s.databaseSize) && fin(s.do_bytes) && dev <= 0.95 * s.do_bytes, detail: { ...s, dev } };
  });
}
