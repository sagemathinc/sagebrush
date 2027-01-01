// How the second copy stands, as far as the site itself knows: when the copier's last word on a night came, and what it said was
// missing.  In a file of its own, as the admin page needs only this.  No names in any of it.

import type { Db, Key } from "./signed.ts";

export function copyKeys(v: string | undefined): Key[] {
  const l = (v ?? "").split(" ").filter((x) => x);
  return l.length <= 2 && l.every((x) => /^[A-Za-z0-9+/]{43}=$/.test(x)) ? l.map((publicKey) => ({ publicKey, from: "1970-01-01T00:00:00.000Z", ended: null })) : [];
}
/** In the share database's `meta`: when a night's word came last (ms) and how many faults it named; and when a person was told last */
export const HEARD = "copy_word", FAULTS = "copy_faults", SAID = "copy_said", SILENT_MS = 26 * 3600_000, AGAIN_MS = 23 * 3600_000;
export const put = (k: string, v: number) => `INSERT INTO meta (k, v) VALUES ('${k}', '${v}') ON CONFLICT(k) DO UPDATE SET v = excluded.v RETURNING k`;
/** How the second copy stands, for the admin page and the site's own look: no names.  null: this site has none */
export interface CopyStands { heard: number | null; hours: number; faults: number; bad: string | null }
export async function copyStands(env: { COPY_KEY?: string; SHARE_DB?: unknown }, now = Date.now()): Promise<CopyStands | null> {
  if (!copyKeys(env.COPY_KEY).length || !env.SHARE_DB) return null;
  const r = (await (env.SHARE_DB as Db).prepare(`SELECT (SELECT v FROM meta WHERE k = '${HEARD}') AS heard, (SELECT v FROM meta WHERE k = '${FAULTS}') AS faults`).first()) as { heard: string | null; faults: string | null } | null;
  // (a time that can't be one, or is still to come, counts as none)
  const at = /^\d{1,15}$/.test(r?.heard ?? "") && Number(r!.heard) <= now ? Number(r!.heard) : null, faults = /^\d{1,15}$/.test(r?.faults ?? "") ? Number(r!.faults) : 0, hours = at === null ? 0 : Math.floor((now - at) / 3600_000);
  return { heard: at, hours, faults, bad: at !== null && now - at > SILENT_MS ? `the second copy has said nothing for ${hours} hours` : faults ? `the second copy is missing ${faults} volume${faults === 1 ? "" : "s"} or files of the last night` : null };
}
