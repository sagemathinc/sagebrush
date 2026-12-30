// Who has My files here (the account's own cloud volume, cloud-route.ts), and who may begin the key chain its files are
// locked with (account.ts). Two ways, each site using one:
//
// - DEV: whoever may sync (web/sync/env.ts allowed), with SYNC_E2E "1" for the key chain;
// - a site that lists them: CLOUD_VOLUMES "1" and the account in CLOUD_ACCOUNTS (production's way, and the only one off
//   DEV). The key chain comes with it, and the notebook page's own sync, which SYNC_E2E is for, is closed for them
//   (account.ts closedHere). One that already has something in that sync can't begin yet: it goes on there as before.
//   Nothing changes for anybody else.
//
// An account keeps a key chain it has begun, on the list or not: without it, files locked with it could never be opened.
import { allowed, e2eOn, type SyncEnv } from "../../sync/env.ts";

export interface MyFilesEnv extends SyncEnv {
  /** "1": cloud volumes are on, for the accounts below */
  CLOUD_VOLUMES?: string;
  /** whose they are: account ids, comma-separated. Unset, empty, or with an entry that isn't an account's id: nobody's */
  CLOUD_ACCOUNTS?: string;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Whether `account` is in the list. One entry that isn't an id, and the list is nobody: it isn't what was meant. */
export function listed(env: MyFilesEnv, account: string): boolean {
  if (typeof env.CLOUD_ACCOUNTS !== "string" || typeof account !== "string" || !ID.test(account)) return false;
  const ids = env.CLOUD_ACCOUNTS.split(",").map((s) => s.trim()).filter(Boolean);
  return ids.every((id) => ID.test(id)) && ids.includes(account);
}
const byList = (env: MyFilesEnv, account: string) => env.CLOUD_VOLUMES === "1" && listed(env, account);

/** Whether `account` may have cloud volumes here. The routes ask it on every request, and ask apart whether they are on. */
export function driveFor(env: MyFilesEnv, account: string): boolean {
  return byList(env, account) || (env.SHARE_DEV === "1" && allowed(env, account));
}
/** Whether `account` may begin a key chain here. */
export function chainFor(env: MyFilesEnv, account: string): boolean {
  return byList(env, account) || (e2eOn(env) && allowed(env, account));
}
/** Whether this site has key chains at all: one begun before is read and changed as ever, whoever is on the list now. */
export function chainsOn(env: MyFilesEnv): boolean {
  return e2eOn(env) || (env.CLOUD_VOLUMES === "1" && !!env.CLOUD_ACCOUNTS);
}
