// The hosted relay's tokens and who may use it (relay.ts, the object, and server.ts, its routes): no Durable Object
// here, so the share API (which purges an account's relay rows) can import server.ts without the object's runtime.
import type { D1 } from "../share/server.ts";

export type HostRelayEnv = { SHARE_DB?: D1; HOST_RELAY_ACCOUNTS?: string };
const enc = new TextEncoder();

/** sha256(text) as hex, the form relay_tokens keeps */
export async function tokenHash(token: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(token)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** May this account use the relay? HOST_RELAY_ACCOUNTS: "*" every signed-in account, else a comma-separated list. */
export function accountAllowed(env: HostRelayEnv, account: string): boolean {
  const list = (env.HOST_RELAY_ACCOUNTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.includes("*") || list.includes(account);
}
/** A relay token's account by its id (a host's, kept in its attachment), or null: revoked, deleted, or an account no
 *  longer allowed. */
export async function tokenById(env: HostRelayEnv, id: unknown): Promise<{ account: string } | null> {
  if (typeof id !== "string" || !env.SHARE_DB) return null;
  const row = await env.SHARE_DB.prepare("SELECT account_id FROM relay_tokens WHERE id = ?1 AND revoked IS NULL").bind(id).first<{ account_id: string }>();
  return row && accountAllowed(env, row.account_id) ? { account: row.account_id } : null;
}
/** A relay token's account (and its id), or null: unknown, revoked, malformed, or an account no longer allowed. */
export async function tokenAccount(env: HostRelayEnv, token: unknown): Promise<{ account: string; id: string } | null> {
  if (typeof token !== "string" || token.length < 16 || token.length > 200 || !env.SHARE_DB) return null;
  const row = await env.SHARE_DB.prepare("SELECT id, account_id FROM relay_tokens WHERE hash = ?1 AND revoked IS NULL").bind(await tokenHash(token)).first<{ id: string; account_id: string }>();
  return row && accountAllowed(env, row.account_id) ? { account: row.account_id, id: row.id } : null;
}
