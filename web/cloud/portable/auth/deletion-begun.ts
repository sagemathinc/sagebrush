// Has this account's deletion (delete.ts) begun, or ended?  By the account's hash, which its record keeps.
import type { Database } from "bun:sqlite";
import { sha256Hex } from "./store.ts";

export const hashOf = (account: string) => sha256Hex("sagebrush-account\n" + account);
export const deletionBegun = (db: Database, account: string) => !!db.query("SELECT 1 FROM purges WHERE account_hash = ? AND kind = 'admin'").get(hashOf(account));
