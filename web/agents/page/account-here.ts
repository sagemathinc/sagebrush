// The account that's signed in on this page, for the modules that load before My files does (my-files.ts tells it here).
let account: string | null = null;
/** The account's id, as far as this page knows. */
export const accountHere = (): string | null => account;
/** Told when that's known or another, and when what this browser may open of the account's changed (approved, removed). */
export const onAccount = new Set<() => void>();
export function setAccountHere(id: string | null) { account = id; accountChanged(); }
export function accountChanged() { for (const f of [...onAccount]) try { f(); } catch (e) { console.warn("account:", e); } }
