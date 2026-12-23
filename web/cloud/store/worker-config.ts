// The Worker entry's own configuration check (worker.ts), kept apart so it can be tested without the Workers runtime.

/** Why this Worker's configuration can't serve, or null. Cloudflare is the front: no forwarded header is trusted here. */
export function configProblem(w: Record<string, unknown>): string | null {
  if (w.TRUST_FORWARDED !== undefined && w.TRUST_FORWARDED !== "") return "TRUST_FORWARDED is never set on the Worker";
  // (the ledger's test-only grace: a deployed Worker keeps the real one)
  if (w.LEDGER_TEST_GRACE_MS !== undefined && w.LEDGER_TEST_GRACE_MS !== "") return "LEDGER_TEST_GRACE_MS is for tests only";
  return null;
}
