// Admission for the relay (relay.ts's `admit` hook): which account a sign-in token belongs to, a host's registering or
// a client's connecting (the same accounts, here).
//   - tokensAdmission(file): a self-hosted relay's list, a versioned state file of {sha256 (hex), account} pairs, so the
//     file holds no token itself. Read again when it changes (its times, size or permissions), so an account is added or
//     revoked without a restart. `keys`, if there: agents outside let in by their key (docs/outside.md), each {id: the
//     key's relay id, account}.
//   - openAdmission: every host and client admitted, as the account "open" (a self-hosted test relay, or one on one's
//     own network, said explicitly).
// The hosted relay's hook checks the token with the sign-in service instead; it's passed in the same way.
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { readState, type StateFormat } from "../state-file.ts";
import type { Admit } from "./relay.ts";
import { ID_RE } from "./wire.ts";

export type TokenList = { tokens: { sha256: string; account: string }[]; keys?: { id: string; account: string }[] };
const isAccount = (a: unknown) => typeof a === "string" && !!a && a.length <= 200 && !/[\u0000-\u001f]/.test(a);
export const TOKENS: StateFormat<TokenList> = {
  name: "relay tokens",
  version: 1,
  initial: () => ({ tokens: [] }),
  check(d) {
    const t = (d as TokenList)?.tokens;
    if (!Array.isArray(t)) throw new Error("tokens must be a list");
    for (const x of t) if (!/^[0-9a-f]{64}$/.test(x?.sha256) || !isAccount(x.account)) throw new Error("each token is {sha256: 64 hex digits, account: 1 to 200 characters}");
    const k = (d as TokenList).keys;
    if (k !== undefined && (!Array.isArray(k) || !k.every((x) => ID_RE.test(x?.id) && isAccount(x.account)))) throw new Error("each key is {id: 26 letters, account}");
    return d as TokenList;
  },
};
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export function tokensAdmission(path: string): Admit {
  let at = "", map = new Map<string, string>(), keys = new Map<string, string>();
  const load = () => {
    const s = statSync(path), m = [s.mtimeMs, s.ctimeMs, s.size, s.ino].join();
    if (m === at) return;
    const l = readState(path, TOKENS);
    map = new Map(l.tokens.map((x) => [x.sha256, x.account]));
    keys = new Map((l.keys ?? []).map((x) => [x.id, x.account]));
    at = m;
  };
  load(); // (a bad file stops the relay at start, saying why)
  return ({ token, key }) => {
    if (!key && (typeof token !== "string" || token.length < 16)) return null;
    load(); // (one that can't be read now says nothing of any token: thrown, and whoever comes is told to come again)
    const account = key ? keys.get(key) : map.get(tokenHash(token!));
    return account ? { account } : null;
  };
}

export const openAdmission: Admit = () => ({ account: "open" });
