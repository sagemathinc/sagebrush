// Writes down, for the second copy, a folder that is put away from its computer (../../records/writer.ts).  It has no address on the
// internet, and its fetch is a 404.  The site alone reaches it, by a service binding to `Folders`, and can only name a volume there.
//   FOLDERS       R2: the folders' store's bucket.  It's only read here (writer.ts, readOnly)
//   NIGHTS        R2: the records' bucket; a name is written once
//   SHARE_DB      D1: the folders' rows, read; and the count of the lists, which is written
//   SYNC_ACCOUNT  the accounts' objects: the sealed rows that open a folder (volumeKeyRows)
//   LIMIT         rate limit, by account
//   FOLDER_KEY    secret: the private key (PKCS #8, base64) that signs folders' lists and nothing else, set by hand
//   RECIPIENT, FINGERPRINT   the public key that the lists are encrypted for, and its SHA-256
//   SITE_ORIGIN; SITE_SHUT and DATABASE_PUT_BACK, as the site itself has them: while either is on, nothing is written
// Without all of these it says no.
import { WorkerEntrypoint } from "cloudflare:workers";
import * as age from "age-encryption";
import { folderHeld, folderSoon, recordsOf, type Writer } from "../../records/writer.ts";
import type { Bucket } from "../../records/files.ts";
import type { Db } from "../../records/signed.ts";
import { holdOf } from "../../share/put-back.ts";
import { accountHash } from "../../../sync-protocol/protocol.ts";

export interface WriterEnv {
  FOLDERS?: Bucket; NIGHTS?: Parameters<typeof recordsOf>[0]; SHARE_DB?: Db;
  SYNC_ACCOUNT?: { idFromName(n: string): unknown; get(id: any): unknown }; LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  FOLDER_KEY?: string; RECIPIENT?: string; FINGERPRINT?: string; SITE_ORIGIN?: string; SITE_SHUT?: string; DATABASE_PUT_BACK?: string;
}
function wired(e: WriterEnv): Writer | null {
  const { FOLDERS, NIGHTS, SHARE_DB, SYNC_ACCOUNT, LIMIT, FOLDER_KEY, RECIPIENT, FINGERPRINT, SITE_ORIGIN } = e;
  if (!FOLDERS || !NIGHTS || !SHARE_DB || !SYNC_ACCOUNT || !LIMIT || !FOLDER_KEY || !RECIPIENT || !FINGERPRINT || !SITE_ORIGIN) return null;
  return {
    db: SHARE_DB, folders: FOLDERS, store: recordsOf(NIGHTS), signingKey: FOLDER_KEY, site: SITE_ORIGIN.replace(/\/+$/, ""),
    lock: { recipient: RECIPIENT, fingerprint: FINGERPRINT, encrypt: async (to, b) => { const x = new age.Encrypter(); x.addRecipient(to); return x.encrypt(b); } },
    still: () => { const v = (e.SITE_SHUT ?? "").trim(); return (v !== "" && v !== "0") || !!holdOf(e)?.held(); },
    limit: async (account) => (await LIMIT.limit({ key: `records:${account}` })).success, hash: accountHash,
    wraps: (hash, vid) => (SYNC_ACCOUNT.get(SYNC_ACCOUNT.idFromName(`acct:${hash}`)) as { volumeKeyRows(a: { vid: string }): Promise<Record<string, unknown>[]> }).volumeKeyRows({ vid }),
  };
}

export class Folders extends WorkerEntrypoint<WriterEnv> {
  async folderSoon(volume: unknown): Promise<boolean> { const o = wired(this.env); return !!o && folderSoon(o, volume); }
  async folderHeld(volume: unknown): Promise<boolean> { const o = wired(this.env); return !!o && folderHeld(o, volume); }
}

export default { fetch: () => new Response(null, { status: 404, headers: { "cache-control": "no-store" } }) };
