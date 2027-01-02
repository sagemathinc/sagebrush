// Whose the hosts' list in this browser is (signed-in.ts, which gives these on): apart, as the LaTeX editor's page needs no
// more of the accounts than this.
const get = (k: string): string | null => { try { return typeof localStorage === "undefined" ? null : localStorage.getItem(k); } catch { return null; } };

/** The localStorage key with the id of the account these hosts are of: the last one seen signed in here. */
export const OWNER_KEY = "sb-hosts-owner";
/** The id of the account this browser's hosts are of, as last known. */
export const ownerNow = (): string | null => get(OWNER_KEY);
/** Asked later: whether what is open since now is still that account's (what was nobody's is the one's that signs in then).
 *  Another tab may have let another one in, or signed this one out, before this one hears it. `whose`: that account. */
export function sameAccount(): (() => boolean) & { whose(): string | null } {
  let whose = ownerNow();
  return Object.assign(() => { const now = ownerNow(); whose ??= now; return now === whose; }, { whose: () => (whose ??= ownerNow()) });
}
