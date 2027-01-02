// The name that this site's key chains are signed for (web/sync/e2e-chain.ts, e2eAud), held against the chains that are there.
// Every entry of a chain carries the name, and browsers and computers refuse a chain under another one: a server that went on
// with the wrong name would answer, and nobody could open their files. So it doesn't start.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { halfMade, onlyItsLog, openToRead } from "./disk-gate.ts";
import { ONLY_ITS_LOG } from "./store-check.ts";

/** The names of the chains kept in a data directory: each, and how many accounts have it. Nothing is written. */
export function chainSites(dataDir: string): Map<string, number> {
  const dir = join(dataDir, "objects", "SyncAccount"), names = new Map<string, number>();
  // (each that has a file, or only its log)
  for (const f of new Set((existsSync(dir) ? readdirSync(dir) : []).filter((x) => /\.sqlite(-wal)?$/.test(x)).map((x) => x.replace(/-wal$/, "")).sort())) {
    // (never opened: SQLite would delete the log, which may hold the chain)
    if (!existsSync(join(dir, f)) || onlyItsLog(join(dir, f))) throw new Error(`an account's key chain can't be read, so its name isn't known: ${existsSync(join(dir, f)) ? ONLY_ITS_LOG(f) : `${f} is gone, with its log still there. Restore the site from a backup`}`);
    let db;
    try {
      db = openToRead(join(dir, f));
      if (!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'e2e_chain'").get()) continue;
      const r = db.query("SELECT entry FROM e2e_chain ORDER BY seq LIMIT 1").get() as { entry: string } | null;
      if (!r) continue;
      const aud = (JSON.parse(r.entry) as { body?: { aud?: unknown } }).body?.aud;
      if (typeof aud !== "string") throw new Error("its first entry names no site");
      names.set(aud, (names.get(aud) ?? 0) + 1);
    } catch (e) {
      // (stopped in its very first write: nothing was in it)
      if (halfMade(join(dir, f), e)) continue;
      throw new Error(`an account's key chain can't be read, so its name isn't known (${f}): ${(e as Error).message}`);
    } finally { db?.close(); }
  }
  return names;
}

/** Throws where a chain is there under another name than `site`. */
export function chainsAre(dataDir: string, site: string): void {
  const other = [...chainSites(dataDir)].filter(([name]) => name !== site);
  if (!other.length) return;
  const n = other.reduce((a, [, k]) => a + k, 0), name = other.length === 1 ? other[0][0] : null;
  throw new Error(`${n} ${n === 1 ? "account's key chain is" : "accounts' key chains are"} signed for ${other.map(([x]) => x).join(" and ")}, and this site is set to ${site}: no browser could open My files. Nothing was changed.${name ? ` Set SYNC_CHAIN_SITE to ${name}.` : ""}`);
}
