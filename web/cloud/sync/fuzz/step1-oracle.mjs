// Step 1's write/reset oracle (a reviewer ORACLE-P2-2 on phase 2 harness r1): what the smoke may claim is judged from
// the front's own record of the wire, never from a client's cached status (which can still say synced/0 after a
// write or a reset it hasn't noticed yet).  Each write is an OBLIGATION, its op in the ops frame that carried it, and
// is met only by a DELIVERED decision (one a front.delivered record names: r5) bound to that op's identity: an accepted ack on the carrier's own socket with
// the carrier's req and the op's dseq, or the server's echo of it (an index op with that context's device and dseq
// whose every field the op was sent with matches).  An inbound frame decides only once a front.delivered record
// names it (r5: delivery is affirmative, so a frame still pending, e.g. delayed, isn't evidence yet); one marked
// undelivered (dropped, or arriving after the page side closed) or named by a front.undelivered record never does.
// For the labelled reset (r4, after step 5 on aff82c9d): the frame went upstream before the cut, so the server may
// already have committed it.  The faulted context must open a replacement socket, and on it each op of the faulted
// frame must be decided: either (a) resent (same identity) and then acked or echoed, or (b) already echoed by the
// server on the replacement socket (its index after the hello), so the client rightly doesn't resend.
// a reviewer's binding conditions for (b), all on the replacement socket before the restart: (1) its hello binds the
// same account, context generation and device as the faulted socket's hello; (2) a delivered welcome says
// next_dseq > dseq; (3) a delivered index page holds an entry with that device and dseq whose client fields (all
// but the server-added seq and device) are canonically equal to the faulted outbound op.  Each op of a multi-op
// frame is proven on its own; req can't bind (b) (index entries carry no transport req) but stays required for (a)
// and for every ack.  An entry on a page that wasn't observed isn't evidence: FAIL.
// Equality: the transcript redacts long opaque strings (a sha256, an account id) to their length, so the front's
// in-memory log also carries keyed fingerprints of the raw ops and hellos (op-identity.mjs); with requireFp (the
// live smoke) every comparison needs equal fingerprints too, and a missing one fails.
// Everything must be seen BEFORE the explicit restart (restartSeq), so the restart can't be the recovery.
//
// Scope (a reviewer item 6): this shows that a write's op reached the server and was decided, and that the faulted socket
// recovered by reconnecting and resending.  It is NOT an edit-preservation or content oracle: that needs independent
// device or server reads of the content, which come with the document driver after 2c-3.
//
//   writeObligations(log, writes, { fault, restartSeq, requireFp }) -> { ok, problems, met: [...] }
//   log: front.log, records { seq, t, ctx, sock, dir, m } in order; writes: [{ ctx, path }]

import { canonical, clientFields } from "./op-identity.mjs";

const opsOf = (r) => (r.t === "frame" && r.m && typeof r.m === "object" && Array.isArray(r.m.ops) ? r.m.ops : []);

export function writeObligations(log, writes, { fault = null, restartSeq = Infinity, requireFp = false } = {}) {
  const problems = [], met = [];
  const before = log.filter((r) => r.seq < restartSeq);
  const out = (r, t) => r.t === "frame" && r.dir === "out" && r.m?.t === t;
  // (each context's device id, from its first hello: the echo names the device)
  const deviceOf = new Map();
  for (const r of before) if (out(r, "hello") && typeof r.m.device === "string" && !deviceOf.has(r.ctx)) deviceOf.set(r.ctx, r.m.device);
  // (delivery is affirmative, a reviewer D4-DELIVERY-PENDING: an inbound frame counts only once a front.delivered
  // record names it before the restart; one marked undelivered, or named by a front.undelivered record, never does)
  const named = (t) => new Set(before.filter((r) => r.t === t).map((r) => r.frame_seq));
  const got = named("front.delivered"), lost = named("front.undelivered");
  const delivered = (r) => r.t === "frame" && r.dir === "in" && got.has(r.seq) && !r.undelivered && !lost.has(r.seq);
  /** fingerprints agree: both present and equal; without requireFp, also both absent (synthetic logs) */
  const fpEq = (x, y) => (typeof x === "string" && x === y) || (!requireFp && x === undefined && y === undefined);
  /** op i of sent frame a is op j of sent frame b: canonically equal, fingerprints too */
  const sameSent = (a, i, b, j) => canonical(opsOf(a)[i]) === canonical(opsOf(b)[j]) && fpEq(a.fps?.[i], b.fps?.[j]);
  /** entry j of index frame x echoes op i of sent frame a by ctx's device: same device and dseq, and client fields
   *  canonically equal to the op */
  const echoes = (ctx, a, i, x, j) => {
    const o = opsOf(a)[i], e = opsOf(x)[j];
    return e?.dseq === o?.dseq && typeof e?.device === "string" && e.device === deviceOf.get(ctx) && canonical(clientFields(e)) === canonical(o) && fpEq(a.fps?.[i], x.fps?.[j]);
  };
  /** is op i of frame `carrier` decided after `from`: a delivered accepted ack on the carrier's socket for its req
   *  and the op's dseq, or (unless ackOnly) a delivered echo, on `onSock` only when given; or refused? */
  const decided = (ctx, carrier, i, { from = carrier.seq, onSock = null, echoOnly = false } = {}) => {
    const dseq = opsOf(carrier)[i]?.dseq;
    for (const r of before) {
      if (r.seq <= from || r.ctx !== ctx || !delivered(r)) continue;
      if (!echoOnly && r.m?.t === "ack" && r.sock === carrier.sock && r.m.req === carrier.m.req)
        for (const d of opsOf(r)) if (d?.dseq === dseq) return "code" in d ? { refused: d.code, seq: r.seq } : { accepted: d.seq, seq: r.seq, by: "ack" };
      if (r.m?.t === "index" && (onSock === null || r.sock === onSock)) for (let j = 0; j < opsOf(r).length; j++) if (echoes(ctx, carrier, i, r, j)) return { accepted: opsOf(r)[j].seq, seq: r.seq, by: "echo" };
    }
    return null;
  };
  for (const w of writes) {
    // (the op: the first ops frame that carried the path; it's decided by any frame that carried that same op, so a
    // resend after a reset counts, its ack bound to the resend's own socket and req)
    const first = before.find((r) => r.ctx === w.ctx && out(r, "ops") && opsOf(r).some((o) => o?.path === w.path));
    if (!first) { problems.push(`${w.ctx} ${w.path}: no ops frame carried it before the restart`); continue; }
    const i0 = opsOf(first).findIndex((o) => o?.path === w.path), dseq = opsOf(first)[i0].dseq;
    if (!Number.isInteger(dseq)) { problems.push(`${w.ctx} ${w.path}: its op has no dseq`); continue; }
    const ds = [];
    for (const c of before) {
      if (c.ctx !== w.ctx || !out(c, "ops")) continue;
      for (let j = 0; j < opsOf(c).length; j++) if (sameSent(first, i0, c, j)) { const d = decided(w.ctx, c, j); if (d) ds.push(d); }
    }
    const d = ds.find((x) => !x.refused) ?? ds[0];
    if (!d) problems.push(`${w.ctx} ${w.path} (dseq ${dseq}): never acked or echoed (delivered) before the restart`);
    else if (d.refused) problems.push(`${w.ctx} ${w.path} (dseq ${dseq}): refused (${d.refused})`);
    else met.push({ ctx: w.ctx, path: w.path, dseq, by: d.by, seq: d.seq });
  }
  if (fault) {
    // (the faulted frame: the front records the fault BEFORE the frame it matched, then the frame, then the reset; the
    // fault carries that frame's req and dseqs.  So the hit is the first outbound frame on the faulted socket AFTER
    // the fault record, and it must be that very frame: same req, same dseqs; a reviewer ORACLE-P2-2a)
    const next = before.find((r) => r.seq > fault.seq && r.ctx === fault.ctx && r.sock === fault.sock && r.t === "frame" && r.dir === "out");
    const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, k) => x === b[k]);
    const hit = next && next.m?.t === "ops" && next.m.req === fault.req && same(opsOf(next).map((o) => o?.dseq), fault.dseqs) ? next : null;
    const L = `the labelled reset (${fault.label})`;
    if (!hit) problems.push(`${L}: the frame after it on its socket isn't the ops frame it was bound to (req ${fault.req}, dseqs ${JSON.stringify(fault.dseqs)})`);
    else {
      const replacement = before.find((r) => r.seq > fault.seq && r.t === "front.socket" && r.ctx === fault.ctx && r.sock !== fault.sock);
      // (1) the replacement's hello binds the faulted socket's account, generation and device
      const helloOn = (sock, from) => before.find((r) => r.seq > from && r.ctx === fault.ctx && r.sock === sock && out(r, "hello"));
      const h0 = before.find((r) => r.seq < fault.seq && r.ctx === fault.ctx && r.sock === fault.sock && out(r, "hello"));
      const h1 = replacement && helloOn(replacement.sock, replacement.seq);
      const idOf = (h) => canonical({ account: h.m.account, generation: h.m.generation, device: h.m.device });
      if (!replacement) problems.push(`${L}: ${fault.ctx} opened no replacement socket before the restart`);
      else if (!h0 || !h1) problems.push(`${L}: no hello on the ${h0 ? "replacement" : "faulted"} socket`);
      else if (idOf(h0) !== idOf(h1) || typeof h1.m.device !== "string" || !fpEq(h0.id_fp, h1.id_fp)) problems.push(`${L}: the replacement's hello doesn't bind the faulted socket's account, generation and device`);
      else for (let i = 0; i < opsOf(hit).length; i++) {
        const o = opsOf(hit)[i], R = replacement.sock;
        // (a) resent on the replacement with the same identity, then decided there (an ack binds the resend's req)
        let resent = null, j = -1;
        for (const r of before) {
          if (r.seq <= h1.seq || r.ctx !== fault.ctx || r.sock !== R || !out(r, "ops")) continue;
          j = opsOf(r).findIndex((_, k) => sameSent(hit, i, r, k));
          if (j >= 0) { resent = r; break; }
        }
        if (resent) {
          const d = decided(fault.ctx, resent, j, { onSock: R });
          if (d && !d.refused) met.push({ ctx: fault.ctx, dseq: o.dseq, on: R, how: "resent", by: d.by, seq: d.seq });
          else problems.push(`${L}: dseq ${o.dseq} was resent but ${d ? "refused (" + d.refused + ")" : "never decided"} on the replacement socket before the restart`);
          continue;
        }
        // (b) not resent: (2) a delivered welcome with next_dseq > dseq, and (3) a delivered index entry echoing it
        const welcome = before.find((r) => r.seq > h1.seq && r.ctx === fault.ctx && r.sock === R && delivered(r) && r.m?.t === "welcome");
        if (!welcome || !(Number.isInteger(welcome.m.next_dseq) && welcome.m.next_dseq > o.dseq)) { problems.push(`${L}: dseq ${o.dseq} was not resent, and the replacement's welcome ${welcome ? "has next_dseq " + welcome.m.next_dseq : "never came (delivered)"}`); continue; }
        const d = decided(fault.ctx, hit, i, { from: h1.seq, onSock: R, echoOnly: true });
        if (d && !d.refused) met.push({ ctx: fault.ctx, dseq: o.dseq, on: R, how: "echoed", by: d.by, seq: d.seq });
        else problems.push(`${L}: dseq ${o.dseq} was neither resent nor echoed (same device, dseq and op) on the replacement socket before the restart`);
      }
    }
  }
  return { ok: problems.length === 0 && writes.length > 0, problems, met };
}
