// The hold while the database may be older than the files: put back from an earlier time, it names neither the files that came
// later nor the accounts. The jobs by the clock (server.ts scheduled, reconcile; ../sync/server.ts syncScheduled) delete what no
// row names, and those files would go. A self-hosted server sees it by itself (INVENTORY, ../portable/store-age.ts). The hosted
// site is told: DATABASE_PUT_BACK, set before the database is moved, and taken away last. Unset, or "0": no hold. Any other
// value, an empty one too, is the hold: one that can't be read is never taken for "no".
//
// While the site's own hold is on, the jobs write down what they would delete, keys and numbers alone, in the files' own
// bucket under put-back/, for somebody to compare with the rows before the hold comes off.
export interface HoldEnv {
  INVENTORY?: { held(): number | null };
  DATABASE_PUT_BACK?: string;
}
/** Asked at each run and each request, never kept. `said`: by the setting, so what would go is written down. */
export function holdOf(env: HoldEnv): { held(): number | null; said: boolean } | null {
  const said = env.DATABASE_PUT_BACK !== undefined && env.DATABASE_PUT_BACK !== "0";
  // (since when: nobody says here, so no request counts as made since; each takes only the files from before it)
  return said ? { held: () => Infinity, said } : env.INVENTORY ? { held: () => env.INVENTORY!.held(), said } : null;
}
type Bucket = { put(key: string, body: string, opts?: Record<string, unknown>): Promise<unknown> };
/** `keys`: what `job` would have deleted now. An empty list is written too: it says that the job ran, and that the hold is on. A list that can't be written is an error: the job is then seen to have failed. */
export async function wouldGo(bucket: Bucket, job: "listed" | "uploads" | "reservations" | "files" | "synced", keys: string[]): Promise<void> {
  await bucket.put(`put-back/${new Date().toISOString()}-${job}.json`, JSON.stringify({ job, count: keys.length, keys }), { httpMetadata: { contentType: "application/json" } });
}
