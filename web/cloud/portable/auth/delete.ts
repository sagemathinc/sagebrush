// One account deleted, for good, as the host's admin command asks (control.ts "delete"): what it holds first (plan), then
// the deletion itself, which is the site's own for a deleted account (web/cloud/share/server.ts, a purge of kind
// 'admin'): its sessions, shares, connected computers and relay tokens, and through sync's part of it every file and
// notebook an earlier release synced.  Its record is durable before anything goes, every step may run again, and the
// daily jobs go on with one that was cut short; so the same command again goes on too, and says what is still there.
//   1. the account is disabled, as `disable` does it: every session ended, its sync sockets first, and no new sign-in.
//      The last active admin is refused here, before anything is deleted.
//   2. the purge is recorded and run.
//   3. only once nothing of it is left in the store (nor a file there that a killed server had only taken out of the
//      index: these wait while files of the site are missing, see sweepFiles), nor in the databases' write-ahead logs, where what was deleted stays as it was until they are emptied: this site's own rows, the email with them, and the log they were in.
// Kept: the log of what admins did (selfhost_audit), with the email it was done to; and every backup made before.
import type { Database } from "bun:sqlite";
import { bindPurge, scheduled, type ShareEnv } from "../../share/server.ts";
import { heldHostDrives, hostDriveScheduled, orphanedHostDrives, type HostDriveEnv } from "../../hostdrive/server.ts";
import { change, OpRefused, type Actor, type Revoke } from "./machine.ts";
import { audit, byId } from "./store.ts";
import { deletionBegun, hashOf } from "./deletion-begun.ts";
import { emptyLog } from "../disk-gate.ts";
import { SWEEP_OWED } from "../store-check.ts";

export interface Holdings {
  /** files an earlier release synced, and their bytes; and everything it synced, notebooks and boards too, in bytes (null: not known) */
  synced_files: number; synced_bytes: number; synced_total: number | null;
  /** shares, and the files and bytes stored for them */
  shares: number; shared_files: number; shared_bytes: number;
  /** folders its hosts saved here (web/cloud/hostdrive), and their bytes (null: not known) */
  host_folders: number; host_bytes: number | null;
  remotes: number; relay_tokens: number; sessions: number;
}
/** The deletion as it stands: done, or the parts that are still there, in words */
export type DeleteAnswer = { done: true } | { done: false; left: string[] };
export interface Deleter { plan(account: string): Promise<Holdings>; run(account: string): Promise<DeleteAnswer>;
  /** every deletion that has begun and isn't finished, gone on with */
  resume(): Promise<void> }

export function deleter(db: Database, env: ShareEnv, revoke: Revoke, o: { usedBytes: (hash: string, account: string) => Promise<number | null>;
  /** the logs of the databases an earlier release synced into, and of the stored files' index, emptied: how many aren't
   *  (runtime.ts, r2-disk.ts) */
  emptyLogs: () => number;
  /** stored files that the index no longer names, removed: a server killed while it deleted leaves them (r2-disk.ts).
   *  False: not now, as files of the site are missing and may be among them (store-check.ts sweepHeld).  It is then owed
   *  (selfhost_meta), and tried again at every start and daily (resume) */
  sweepFiles: () => boolean; waitMs?: number }): Deleter {
  const num = (sql: string, v: string) => Number((db.query(sql).get(v) as { n: number }).n);
  const stored = async (prefix: string) => {
    let files = 0, bytes = 0, cursor: string | undefined;
    do {
      const l = await env.SHARE_BUCKET!.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
      for (const x of l.objects) files++, (bytes += x.size);
      cursor = l.truncated ? l.cursor : undefined;
    } while (cursor);
    return { files, bytes };
  };
  const empty = async (prefix: string) => {
    for (;;) {
      const l = await env.SHARE_BUCKET!.list({ prefix, limit: 1000 });
      if (!l.objects.length) return;
      await env.SHARE_BUCKET!.delete(l.objects.map((x) => x.key));
    }
  };
  const syncedState = (h: string) => (db.query("SELECT state FROM sync_accounts WHERE account_hash = ?").get(h) as { state: string } | null)?.state ?? "none";
  async function plan(account: string): Promise<Holdings> {
    const h = hashOf(account), s = await stored(`s/${h.slice(0, 32)}/`), a = await stored(`a/${h.slice(0, 32)}/`);
    const on = !["none", "purged"].includes(syncedState(h)), saved = await heldHostDrives(env as HostDriveEnv, account);
    return {
      host_folders: saved.copies, host_bytes: saved.bytes,
      synced_files: s.files, synced_bytes: s.bytes, synced_total: on ? await o.usedBytes(h, account).catch(() => null) : s.bytes,
      shares: num("SELECT COUNT(*) AS n FROM collections WHERE owner = ?", account), shared_files: a.files, shared_bytes: a.bytes,
      remotes: num("SELECT COUNT(*) AS n FROM remotes WHERE account = ?", account),
      relay_tokens: num("SELECT COUNT(*) AS n FROM relay_tokens WHERE account_id = ?", account),
      sessions: num("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?", account),
    };
  }
  /** What is still there; empty only when all of it is gone */
  async function left(account: string): Promise<string[]> {
    const h = hashOf(account), p = await plan(account), out: string[] = [];
    const files = (n: number, b: number) => `${n} file${n === 1 ? "" : "s"}, ${b} bytes`;
    if (p.synced_files || !["none", "purged"].includes(syncedState(h))) out.push(`what an earlier release synced (${files(p.synced_files, p.synced_bytes)})`);
    if (p.shares || p.shared_files) out.push(`what it shared (${p.shares} share${p.shares === 1 ? "" : "s"}, ${files(p.shared_files, p.shared_bytes)})`);
    const uploads = num("SELECT COUNT(*) AS n FROM reservations WHERE account_id = ?", account);
    if (uploads) out.push(`an upload that hasn't ended (${uploads})`);
    // (once cut off from the account they carry no name, so another deleted account's count too)
    const folders = p.host_folders + (await orphanedHostDrives(env as HostDriveEnv));
    if (folders) out.push(`folders that hosts saved here, still being removed (${folders})`);
    if (p.remotes) out.push(`its connected computers (${p.remotes})`);
    if (p.relay_tokens) out.push(`its relay tokens (${p.relay_tokens})`);
    if (p.sessions) out.push(`its sessions (${p.sessions})`);
    if (!out.length && db.query("SELECT 1 FROM purges WHERE account_hash = ? AND kind = 'admin' AND status <> 'done'").get(h)) out.push("the record of its deletion, which isn't closed yet");
    return out;
  }
  async function once(account: string): Promise<DeleteAnswer> {
    const host: Actor = { kind: "host" }, h = hashOf(account);
    if (!deletionBegun(db, account)) {
      const x = byId(db, account);
      if (!x) throw new OpRefused("no such account");
      // (a disable cut short is finished by the same change; another unfinished change is refused by name)
      if (x.status !== "disabled" || x.pending_op !== null) await change(db, account, "disable", host, revoke);
      audit(db, "host", "delete:begin", x.email_canon);
      if ((await bindPurge(env, account, crypto.randomUUID(), "admin")) !== "accepted") throw new Error("the deletion wasn't recorded");
    }
    // (sync deletes its part in steps of its own, from its object's alarm; each round here runs what is due)
    const until = Date.now() + (o.waitMs ?? 5000);
    for (;;) {
      await scheduled(env);
      const ms = o.waitMs ?? 5000;
      await hostDriveScheduled(env as HostDriveEnv, { all: 2 * ms, owed: ms, going: ms });
      // (its sign-in identities, once the purge has used them: the account's own row can't go while one names it)
      if (db.query("SELECT 1 FROM purges WHERE account_hash = ? AND kind = 'admin' AND status IN ('files', 'done')").get(h)) db.query("DELETE FROM identities WHERE account_id = ?").run(account);
      // (files synced for it that no list of the account's names: its own database is gone, or older than they are.  The
      // purge has got to its files, so sync's part of it has been asked for)
      if (["none", "purged"].includes(syncedState(h)) && db.query("SELECT 1 FROM purges WHERE account_hash = ? AND kind = 'admin' AND status IN ('files', 'done')").get(h)) await empty(`s/${h.slice(0, 32)}/`);
      const l = await left(account);
      // (the last, while the account's row still says that there is something to go on with)
      if (!l.length && (o.emptyLogs() || !emptyLog(db))) l.push("deleted text in a database's log, which something (a backup?) is reading");
      if (!l.length) {
        sweep();
        break;
      }
      if (Date.now() >= until) return { done: false, left: l };
      await new Promise((r) => setTimeout(r, 200));
    }
    db.transaction(() => {
      const x = byId(db, account);
      if (!x) return;
      db.query("DELETE FROM account_limits WHERE account_id = ?").run(account);
      db.query("DELETE FROM selfhost_pending WHERE account_id = ?").run(account);
      db.query("DELETE FROM selfhost_failures WHERE k = ?").run("e:" + x.email_canon);
      db.query("DELETE FROM selfhost_accounts WHERE account_id = ?").run(account);
      audit(db, "host", "delete", x.email_canon);
    })();
    own();
    return { done: true };
  }
  /** The log that held the last of the account's rows (its email), emptied: at once, or as soon as nothing reads it; and
   *  at every start and daily (resume), for a server that ended before it was */
  const own = () => { if (!emptyLog(db)) setTimeout(() => { try { own(); } catch {} }, 1000).unref(); };
  function sweep() {
    if (o.sweepFiles()) db.query("DELETE FROM selfhost_meta WHERE k = ?").run(SWEEP_OWED);
    else db.query("INSERT OR IGNORE INTO selfhost_meta (k, v) VALUES (?, ?)").run(SWEEP_OWED, String(Math.floor(Date.now() / 1000)));
  }
  // (one at a time for an account: the same command twice waits for the first)
  const going = new Map<string, Promise<DeleteAnswer>>();
  const run = (account: string) => {
    let p = going.get(account);
    if (!p) going.set(account, (p = once(account).finally(() => going.delete(account))));
    return p;
  };
  return {
    plan,
    run,
    async resume() {
      own();
      if (!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'selfhost_accounts'").get()) return;
      try {
        if (db.query("SELECT 1 FROM selfhost_meta WHERE k = ?").get(SWEEP_OWED)) sweep();
      } catch (e) {
        console.error(`stored files that nothing names weren't removed: ${(e as Error).message}`);
      }
      for (const r of db.query("SELECT account_id FROM selfhost_accounts WHERE status = 'disabled'").all() as { account_id: string }[])
        if (deletionBegun(db, r.account_id)) await run(r.account_id).catch((e) => console.error(`a deletion of an account didn't go on: ${(e as Error).message}`));
    },
  };
}
