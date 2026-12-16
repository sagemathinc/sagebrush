// The admission charge of a request, for justifying size refusals (plan-sync-fuzz r3 §5, CORR-44-REV-A-3). It is
// recomputed from r9 §5.7's tables and its errata as web/cloud/sync/test-sync.mjs does (its rowC, rangeC and clientsC,
// which that suite checks against the server's own charges), independently of web/cloud/sync/charge.ts.
//
// The bound is an UPPER bound on what the server adds: every patch counted as fresh, and every client as new to the
// document (a clients row each). The only slack is a clients row (at least 128 B, or its pages / 0.94) per client
// already known to the document. So a refusal is unjustified when do_bytes + this charge still fits under the cap.

// (a document's fixed charge: 14 pages / 0.94, and its fence reserve, 192 B a fence row: 8 rows in the harness's limits)
export const FLOOR14 = Math.ceil((14 * 4096) / 0.94);
export const fixedCharge = (fenceRows = 8) => FLOOR14 + fenceRows * 192;
const envsC = (es) => Buffer.byteLength(JSON.stringify(es)) + es.reduce((n, e) => n + Math.max(0, 64 - Buffer.byteLength(JSON.stringify(e))), 0);
// (a record's pages, by SQLite's file format: 4,088 B of cells a page, each its record + 12 B; a record over 4,061 B
// keeps 489 B, or 489 + (r - 489) mod 4,092 when that is <= 4,061, in its leaf, the rest in 4,092 B overflow pages)
function pagesOf(r) {
  let inLeaf = r, overflow = 0;
  if (r > 4061) {
    const k = 489 + ((r - 489) % 4092);
    inLeaf = k > 4061 ? 489 : k;
    overflow = (r - inLeaf) / 4092;
    if (!Number.isInteger(overflow)) overflow = Math.floor(overflow) + 1;
  }
  const perPage = Math.floor(4088 / (inLeaf + 12));
  return overflow * 4096 + 4096 / perPage;
}
const orPages = (r9, pages) => Math.max(r9, Math.ceil(pages / 0.94));
const recB = (texts, ints) => 1 + ints + texts.reduce((n, t) => n + (13 + 2 * t < 128 ? 1 : 13 + 2 * t < 16384 ? 2 : 3), 0) + 8 * ints + texts.reduce((n, t) => n + t, 0);
/** A batch row: 192 + its envelopes (each >= 64 B) + body + 32, or its record's pages / 0.94 if more. */
export const rowC = (es, bodyLen, device) => {
  const blobs = [...new Set(es.flatMap((e) => e.blobs ?? []))];
  const record = Buffer.byteLength(JSON.stringify(es)) + bodyLen + (blobs.length ? Buffer.byteLength(JSON.stringify(blobs)) : 0) + "person".length + 2 * device.length + "session:".length + 88;
  return orPages(192 + envsC(es) + bodyLen + 32, pagesOf(record));
};
/** A ranges row (schema v3) with its two index entries. */
export const rangeC = (ids) => {
  const r9 = 160 + ids.reduce((n, id) => n + Math.max(16, Buffer.byteLength(id)), 0);
  const client = ids[0].length - 12;
  return orPages(r9, pagesOf(recB([client, ids[0].length, ids.at(-1).length, JSON.stringify(ids).length], 4)) + pagesOf(recB([client], 3)) + pagesOf(recB([client, ids[0].length], 2)));
};
/** A clients row (schema v3): 128, or its record's pages / 0.94 if more. */
export const clientsC = (client, writer, lastId) => orPages(128, pagesOf(recB([Buffer.byteLength(client), Buffer.byteLength(writer), Buffer.byteLength(lastId)], 4)));
const clientOf = (id) => id.slice(id.indexOf("_") + 1);
const byClient = (es) => {
  const m = new Map();
  for (const e of es) m.set(clientOf(e.id), [...(m.get(clientOf(e.id)) ?? []), e.id]);
  return [...m.values()];
};

/** The upper-bound charge of a batch's patches `es` (their envelopes) with `bodyLen` bytes of body, from `device`. */
export function batchCharge(es, bodyLen, device) {
  if (!es.length) return 0;
  return rowC(es, bodyLen, device) + byClient(es).reduce((n, ids) => n + rangeC(ids) + clientsC(clientOf(ids[0]), "session:" + device, ids.at(-1)), 0);
}
/** The upper-bound charge of a claim: a clients row, plus the document's fixed charge if the claim makes it. */
export const claimCharge = (client, device, makesDoc, fenceRows = 8) => clientsC(client, "session:" + device, "x".repeat(64)) + (makesDoc ? fixedCharge(fenceRows) : 0);

/**
 * Whether a doc_bytes refusal is explained: `doBytes` (the document's do_bytes now, which is never below its value at
 * the refusal while its alarm is held) plus the request's upper-bound `charge` must be over `cap`.
 */
export const explains = (doBytes, charge, cap) => doBytes + charge > cap;
