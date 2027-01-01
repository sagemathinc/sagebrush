// The hosted relay's tokens and who may use it (relay.ts, the object, and server.ts, its routes): no Durable Object
// here, so the share API (which purges an account's relay rows) can import server.ts without the object's runtime.
import type { D1 } from "../share/server.ts";
import { idOf, unb64u } from "../../../host/src/relay/wire.ts";

/** What ends: the pipes one browser session admitted (its token hash), or several did, those any session of an account admitted, all of an
 *  account's pipes and registrations, or everything */
export type Ending = { session: string } | { sessions: string[] } | { sessionsOf: string } | { account: string } | "all";
/** A self-hosted site's own relay (web/cloud/portable/sync-server.ts): an object of the server's process, which no Worker
 *  configuration can bind.  It decides who may use the relay, instead of HOST_RELAY_ACCOUNTS. */
export type HostRelaySelf = { readonly on: boolean; allows(account: string): boolean; end(which: Ending, reason: string): Promise<void>;
  /** when an account's live session (by its token hash) ends unless used, in ms; null: it isn't live */
  sessionEnd(session: string, account: string): number | null };
export type HostRelayEnv = { SHARE_DB?: D1; HOST_RELAY?: DurableObjectNamespace; HOST_RELAY_ACCOUNTS?: string; HOST_RELAY_ACCOUNTS_PRIVATE?: string; HOST_RELAY_ADMIT?: string; HOST_RELAY_SELF?: HostRelaySelf };
const enc = new TextEncoder();

/** sha256(text) as hex, the form relay_tokens keeps */
export async function tokenHash(token: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(token)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** May this account use the relay? One in HOST_RELAY_ACCOUNTS (ids, comma-separated, in the reviewed config) or in
 *  HOST_RELAY_ACCOUNTS_PRIVATE (the same, a secret: production's), or every one with HOST_RELAY_ADMIT "all": a binding of
 *  its own, in the reviewed config, so no value of either list lets everyone in. */
export function accountAllowed(env: HostRelayEnv, account: string): boolean {
  if (env.HOST_RELAY_SELF) return relaySelf(env, account);
  return env.HOST_RELAY_ADMIT === "all" || listed(env).includes(account);
}
const listed = (env: HostRelayEnv) => `${env.HOST_RELAY_ACCOUNTS ?? ""},${env.HOST_RELAY_ACCOUNTS_PRIVATE ?? ""}`.split(",").map((s) => s.trim()).filter(Boolean);
/** Whether the accounts it lets in are those somebody listed: not where nobody is (it's off), nor on a self-hosted site,
 *  whose own server decides. */
export const byInvitation = (env: HostRelayEnv): boolean => !env.HOST_RELAY_SELF && env.HOST_RELAY_ADMIT !== "all" && listed(env).length > 0;
/** Does this site serve a relay of its own, that this account may use?  Only on a self-hosted site with its relay on: what
 *  GET /api/share/me tells the page (`relay: "self"`). */
export function relaySelf(env: HostRelayEnv, account: string): boolean {
  const self = env.HOST_RELAY_SELF;
  return typeof self === "object" && self.on === true && self.allows(account);
}
/** Active tokens an account may have at once */
export const MAX_TOKENS = 50;
/** An agent outside (host/docs/outside.md) is let in by its key, which its person's page put under their account: a row of
 *  this table with no secret in it.  Its id is "rk" and the key's relay id; its `hash` is no SHA-256, so no token there is
 *  can match it: only a signature by the key does (relay.ts). Everything else, its end too, is as a token's. */
export const MAX_KEYS = 16;
export const KEY_ID = /^rk[a-z2-7]{26}$/;
export const keyId = (id: string) => `rk${id}`;
export const keyHash = (id: string) => `key:${id}`;
/** An account's revoked tokens kept in its list; as a token is made, the oldest past them go (PRUNE_TOKENS: the account,
 *  MAX_REVOKED), and their hosts' rows with them (PRUNE_HOSTS: the account), in one transaction */
export const MAX_REVOKED = 50;
export const PRUNE_TOKENS = "DELETE FROM relay_tokens WHERE account_id = ?1 AND revoked IS NOT NULL AND id NOT IN (SELECT id FROM relay_tokens WHERE account_id = ?1 AND revoked IS NOT NULL ORDER BY revoked DESC LIMIT ?2)";
export const PRUNE_HOSTS = "DELETE FROM relay_token_hosts WHERE account_id = ?1 AND token_id NOT IN (SELECT id FROM relay_tokens WHERE account_id = ?1)";
/** Hosts one token from before migration 0031 may have registered at once (relay_token_hosts; rows of hosts long gone make room, relay.ts) */
export const MAX_TOKEN_HOSTS = 16;
/** A new relay token and its id; only its hash (tokenHash) is stored */
export function newToken(): { id: string; token: string } {
  const b64u = (n: number) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { id: "rt" + b64u(12), token: "sbr_" + b64u(32) };
}
/** Is this exact session (its token's hash) still there, for its account?  What a hosted relay asks about a browser's pipe
 *  as it opens and every few minutes after (relay.ts recheck): signed out here, everywhere, or past its end, or its account
 *  disabled or being deleted: no.  A WorkOS session past its hour (or past its grace, while WorkOS can't be asked: `expires`
 *  has either) is "due": only a request to the site has WorkOS say whether it goes on. */
export async function sessionLive(env: HostRelayEnv, session: string, account: string): Promise<boolean | "due"> {
  const row = await env.SHARE_DB!.prepare(`SELECT s.expires <= ?3 AS due FROM sessions s JOIN accounts a ON a.account_id = s.account_id
    WHERE s.token_hash = ?1 AND s.account_id = ?2 AND a.deleting IS NULL AND a.disabled IS NULL
      AND (s.kind = 'workos' OR s.expires > ?3) AND (s.abs_expires IS NULL OR s.abs_expires > ?3)`).bind(session, account, Math.floor(Date.now() / 1000)).first<{ due: number }>();
  return row ? (row.due ? "due" : true) : false;
}
/** The browser and system that a request says it's from, in words, for the person's own list of tokens: a hint, as anybody can
 *  send anything */
export function browserOf(ua: string | null): string {
  const u = ua ?? "", of = (l: [RegExp, string][]) => l.find(([re]) => re.test(u))?.[1];
  const name = of([[/\bEdg(e|A|iOS)?\//, "Edge"], [/\bOPR\//, "Opera"], [/\b(Firefox|FxiOS)\//, "Firefox"], [/\b(Chrome|CriOS)\//, "Chrome"], [/\bSafari\//, "Safari"]]);
  const on = of([[/\biPhone\b/, "an iPhone"], [/\biPad\b/, "an iPad"], [/\bAndroid\b/, "Android"], [/\bCrOS\b/, "ChromeOS"], [/\bWindows\b/, "Windows"], [/\bMac OS X\b/, "a Mac"], [/\bLinux\b/, "Linux"]]);
  return `${name ?? "a browser"}${on ? ` on ${on}` : ""}`;
}
/** (a token's account isn't disabled) */
const ENABLED = "NOT EXISTS (SELECT 1 FROM accounts WHERE account_id = relay_tokens.account_id AND disabled IS NOT NULL)";
/** A token that admits: its account and id. one: it's for one host alone (every token made since migration 0031); host: that
 *  host's relay id, once it has registered; signs: that host has said that it signs as a client too */
export type Token = { account: string; id: string; one: boolean; host: string | null; signs: boolean };
type Row = { id: string; account_id: string; one_host: number | null; bound_host: string | null; signs: number | null };
const COLS = "id, account_id, one_host, bound_host, signs";
const its = (env: HostRelayEnv, r: Row | null): Token | null =>
  r && accountAllowed(env, r.account_id) ? { account: r.account_id, id: r.id, one: r.one_host === 1, host: r.bound_host, signs: r.signs !== null } : null;
/** A relay token by its id (a host's, kept in its attachment), or null: revoked, deleted, or an account disabled or no
 *  longer allowed. */
export async function tokenById(env: HostRelayEnv, id: unknown): Promise<Token | null> {
  if (typeof id !== "string" || !env.SHARE_DB) return null;
  return its(env, await env.SHARE_DB.prepare(`SELECT ${COLS} FROM relay_tokens WHERE id = ?1 AND revoked IS NULL AND ${ENABLED}`).bind(id).first<Row>());
}
/** A host that has just proved its key (`id`) registers with this token: is it that token's host?  The first one that does
 *  becomes it, in one statement that changes the row only while it has no other, so of two at the same moment one does.
 *  `signs`: it says that it signs as a client too; that's kept, whatever a later registration says or leaves out.
 *  (One revoked meanwhile isn't told here: what follows in register() finds that) */
export async function bindHost(env: HostRelayEnv, t: Token, id: string, signs: boolean): Promise<boolean> {
  if (!t.one || (t.host === id && (t.signs || !signs))) return true;
  if (t.host !== null && t.host !== id) return false;
  const row = await env.SHARE_DB!.prepare(`UPDATE relay_tokens SET bound_host = ?2, signs = COALESCE(signs, ?3)
    WHERE id = ?1 AND one_host = 1 AND revoked IS NULL AND (bound_host IS NULL OR bound_host = ?2) RETURNING id`).bind(t.id, id, signs ? Math.floor(Date.now() / 1000) : null).first<{ id: string }>();
  return !!row || !(await tokenById(env, t.id));
}
/** Why a client with this token isn't let in, or null.  `key`: the key it named beside it and has signed with, if it did.
 *  A token that has its host counts only from that host: a signature shows which it is, and once that host has said that it
 *  signs, one is needed */
export const notItsHost = (t: Token, key: string | undefined): string | null => {
  if (!t.one || t.host === null) return null;
  const pub = key === undefined ? null : unb64u(key, 32);
  return pub ? (idOf(pub) === t.host ? null : "not admitted: this token belongs to another computer") : t.signs ? "not admitted: this token is for its own computer alone. Sagebrush there needs an update to reach your other computers" : null;
};
/** A relay token's account (and its id), or null: unknown, revoked, malformed, or an account disabled or no longer allowed. */
export async function tokenAccount(env: HostRelayEnv, token: unknown): Promise<Token | null> {
  if (typeof token !== "string" || token.length < 16 || token.length > 200) return null;
  return admitted(env, await tokenHash(token));
}
/** The same for a key, by its relay id: asked only once a signature showed that who comes has it. */
export const keyAccount = (env: HostRelayEnv, id: string) => admitted(env, keyHash(id));
async function admitted(env: HostRelayEnv, hash: string): Promise<Token | null> {
  if (!env.SHARE_DB) return null;
  return its(env, await env.SHARE_DB.prepare(`SELECT ${COLS} FROM relay_tokens WHERE hash = ?1 AND revoked IS NULL AND ${ENABLED}`).bind(hash).first<Row>());
}
