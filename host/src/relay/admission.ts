// Admission for the relay (relay.ts's `admit` hook): which account a sign-in token belongs to, a host's registering or
// a client's connecting (the same accounts, here).
//   - tokensAdmission(file): a self-hosted relay's list, a versioned state file of {sha256 (hex), account} pairs, so the
//     file holds no token itself. Read again when it changes (its times, size or permissions), so an account is added or
//     revoked without a restart.
//   - openAdmission: every host and client admitted, as the account "open" (a self-hosted test relay, or one on one's
//     own network, said explicitly).
// The hosted relay's hook checks the token with the sign-in service instead; it's passed in the same way.
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { readState, type StateFormat } from "../state-file.ts";
import type { Admit, Admission } from "./relay.ts";

export type TokenList = { tokens: { sha256: string; account: string }[] };
export const TOKENS: StateFormat<TokenList> = {
  name: "relay tokens",
  version: 1,
  initial: () => ({ tokens: [] }),
  check(d) {
    const t = (d as TokenList)?.tokens;
    if (!Array.isArray(t)) throw new Error("tokens must be a list");
    for (const x of t) if (!/^[0-9a-f]{64}$/.test(x?.sha256) || typeof x.account !== "string" || !x.account || x.account.length > 200 || /[\u0000-\u001f]/.test(x.account)) throw new Error("each token is {sha256: 64 hex digits, account: 1 to 200 characters}");
    return d as TokenList;
  },
};
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export function tokensAdmission(path: string): Admission {
  let at = "", map = new Map<string, string>();
  const load = () => {
    const s = statSync(path), m = [s.mtimeMs, s.ctimeMs, s.size, s.ino].join();
    if (m === at) return;
    const now = new Map(readState(path, TOKENS).tokens.map((x) => [x.sha256, x.account]));
    // (one that's being written, or gone for a moment, says nothing: what's open would end by an empty list)
    if (statSync(path).ino !== s.ino) throw new Error("the token list is being changed");
    map = now;
    at = m;
  };
  load(); // (a bad file stops the relay at start, saying why)
  const admit: Admit = ({ token }) => {
    if (typeof token !== "string" || token.length < 16) return null;
    load(); // (one that can't be read now says nothing of any token: thrown, and whoever comes is told to come again)
    const account = map.get(tokenHash(token));
    return account ? { account } : null;
  };
  return Object.assign(admit, { key: (token: string | undefined) => tokenHash(token ?? ""), now: () => { load(); return (key: string) => map.get(key) ?? null; } });
}

export const openAdmission: Admit = () => ({ account: "open" });
