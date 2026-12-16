// The ONE path every sync socket message leaves by (INV-A7; cloud PR A census r3 §3, the review's 702cc8e4): the
// account socket's and every document socket's.  scripts/check-wire.mjs fails CI on any other `.send(` in web/cloud/sync.
//
// The invariant, asserted on every send in test mode: every CORRELATED message (one with a req), and every pushed
// error that isn't followed on the same socket by close(4426), carries only codes in OLD_CODES, the code set of the
// last front before stale_build (98a9f74f's protocol.ts CODES; its bytes pinned in fixtures/old-protocol-98a9f74f.ts.txt,
// sha256 1f4e75615227415d4ac341c1a7edd9ca87dbd6a8102d37a28dd3076da3c10f91, which test-floors.mjs checks and parses: this
// list is never retyped there).  An older front maps an unknown code to a final refusal, and a final refusal is never
// sent again, so a code it doesn't know must never reach it on an answer.  The codes inspected are the message's own and
// those nested in an ack's per-record rows (ops' `{dseq, code}`), a reviewer's binding.  `stale_build` leaves only by
// wireRefuseStale: pushed with no req, then 4426 on the same socket, in one call, with no whitelist anywhere else.
// Outside test mode nothing is inspected: a send is just a send.

/** 98a9f74f's CODES (protocol.ts:76-80 there), in its order */
export const OLD_CODES: ReadonlySet<string> = new Set([
  "invalid", "exists", "missing", "conflict", "order", "epoch", "unknown_doc", "forbidden",
  "limit", "storage_full", "rate", "readonly", "deleting", "busy",
  "unknown_client", "fenced", "stale_epoch", "unavailable",
]);

const testing = () => (globalThis as { __SAGEBRUSH_SYNC_TEST__?: boolean }).__SAGEBRUSH_SYNC_TEST__ === true;
/** test mode's count of the sends inspected, and every violation (this isolate's) */
export const wireStats = { checked: 0, violations: [] as string[] };

/** The codes a message carries where a client reads them as refusals: its own, and an ack's per-record rows' */
export function codesOf(v: unknown): string[] {
  const o = v as { t?: unknown; code?: unknown; ops?: unknown } | null;
  if (!o || typeof o !== "object") return [];
  const out: string[] = [];
  if (o.code !== undefined) out.push(String(o.code));
  if (o.t === "ack" && Array.isArray(o.ops)) for (const r of o.ops) if (r && typeof r === "object" && "code" in r) out.push(String((r as { code: unknown }).code));
  return out;
}
function inspect(v: unknown, what: string) {
  wireStats.checked++;
  const bad = codesOf(v).filter((c) => !OLD_CODES.has(c));
  if (bad.length) {
    const why = `INV-A7: ${what} carries ${bad.join(", ")}, which 98a9f74f's front doesn't know`;
    wireStats.violations.push(why);
    throw new Error(why);
  }
}

/** A message to a client socket.  Never throws on a closed socket (as before); in test mode, an INV-A7 violation throws. */
export function wire(ws: WebSocket, v: unknown): void {
  if (testing()) inspect(v, (v as { req?: unknown })?.req !== undefined ? "a correlated message" : "a push");
  try {
    ws.send(JSON.stringify(v));
  } catch {}
}
/** A message already serialized (index_changed's notices): THROWS when the socket's send does, as its caller relies on */
export function wireText(ws: WebSocket, text: string): void {
  if (testing()) inspect(JSON.parse(text), "a push");
  ws.send(text);
}
/** A stale build's refusal (D-1): pushed with no req, then the socket closed 4426, in one call: the only way a
 * `stale_build` leaves the server */
export function wireRefuseStale(ws: WebSocket, detail: Record<string, unknown>): void {
  if (testing()) {
    wireStats.checked++;
    if ("req" in detail) { const why = "INV-A7: a stale_build with a req"; wireStats.violations.push(why); throw new Error(why); }
  }
  try {
    ws.send(JSON.stringify({ t: "error", code: "stale_build", detail }));
  } catch {}
  try {
    ws.close(4426, "stale build");
  } catch {}
}
