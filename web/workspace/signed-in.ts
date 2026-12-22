// Who is signed in here, as this browser's pages last read it: the account control (account.ts) writes it as each page
// reads the account (the account's hash, accountHash; "" signed out), and clears it before a sign-in or a sign-out leaves
// the page, so every tab of this browser reads the same answer (localStorage; another tab hears it change). My files
// (my-files.ts) gives a file made here to the account signed in when it was made, never to one a tab only remembers.
import { accountHash } from "../sync-protocol/protocol";

export const SIGNED_IN_KEY = "sagebrush-signed-in";

/** The account signed in here (its hash), "" none, null not known. */
export function signedInHere(): string | null {
  try { return typeof localStorage === "undefined" ? null : localStorage.getItem(SIGNED_IN_KEY); } catch { return null; }
}

/** Written as a page reads the account: its hash, or "" (signed out, or leaving to sign in or out). */
export async function setSignedInHere(account: string | null): Promise<void> {
  const v = account ? await accountHash(account) : "";
  try { localStorage.setItem(SIGNED_IN_KEY, v); } catch {}
}
