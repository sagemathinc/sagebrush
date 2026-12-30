// The names of the tests this browser failed (floor.ts), for the sentence that says it can't keep keys: told by the person,
// they say what is wrong with it. Apart from floor.ts, whose tests are fetched only where keys are made.
/** " (test: ed25519)", or "" where a refusal names none. */
export function failedTests(e: unknown): string {
  const l = (e as { tests?: unknown } | null)?.tests, its = Array.isArray(l) ? l.filter((x): x is string => typeof x === "string" && /^\w{1,30}$/.test(x)) : [];
  return its.length ? ` (${its.length > 1 ? "tests" : "test"}: ${its.join(", ")})` : "";
}
