// The Worker entry's own configuration check (worker.ts), kept apart so it can be tested without the Workers runtime.

import { DEFAULT_BUCKET } from "./auth.ts";
import { readTable } from "./jurisdiction.ts";

/** Why this Worker's configuration can't serve, or null. Cloudflare is the front: no forwarded header is trusted here. */
export function configProblem(w: Record<string, unknown>): string | null {
  if (w.TRUST_FORWARDED !== undefined && w.TRUST_FORWARDED !== "") return "TRUST_FORWARDED is never set on the Worker";
  // (the ledger's test-only grace: a deployed Worker keeps the real one)
  if (w.LEDGER_TEST_GRACE_MS !== undefined && w.LEDGER_TEST_GRACE_MS !== "") return "LEDGER_TEST_GRACE_MS is for tests only";
  // (each bucket's jurisdiction is stated: jurisdiction.ts)
  const t = readTable(w.BUCKET_JURISDICTIONS);
  if (typeof t === "string") return t;
  if (!t.has(DEFAULT_BUCKET)) return "BUCKET_JURISDICTIONS doesn't list the store's default bucket";
  // (the records of the volumes made here, all in the default bucket, are in one place, which must be in that bucket's
  //  jurisdiction, a stricter one no more than a looser; everything else about a volume is in its own bucket and its own ledger)
  const meta = t.get((w.META_BUCKET as string | undefined) ?? DEFAULT_BUCKET), own = t.get(DEFAULT_BUCKET);
  if (meta === undefined) return "BUCKET_JURISDICTIONS doesn't list the bucket of the store's records";
  if (own !== meta) return "the store's own records aren't in the default bucket's jurisdiction";
  return null;
}
