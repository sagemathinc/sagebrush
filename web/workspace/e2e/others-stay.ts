// After a recovery, the person says which of the account's other browsers stay (whoever has a lost one could still open what
// is sent before it is removed). Until then nothing of the account's is opened or sent from this browser: a mark in its
// storage, by the E2E account's id (e2e-here.ts e2eAccountOf), set before the recovery's request goes out, so that a
// reload, another tab, or an answer that got lost doesn't pass it by. A module of its own, for whatever has to wait on it:
// each bundle of a page may hold a copy, so what they share is kept on the page and in the browser, not in here.
const KEY = "sagebrush-e2e-others:", TOLD = "sagebrush-e2e-others";
/** (where this browser stores nothing: for as long as the page is there) */
const here = ((globalThis as { __sbOthersUnsaid?: Set<string> }).__sbOthersUnsaid ??= new Set<string>());

/** Whether which of `account`'s other browsers stay is still to be said in this browser. */
export function othersUnsaid(account: string): boolean {
  try { if (localStorage.getItem(KEY + account) !== null) return true; } catch {}
  return here.has(account);
}
/** It is to be said from now on (`true`: before a recovery's request is sent), or was said, or the keys are forgotten. */
export function setOthersUnsaid(account: string, unsaid: boolean): void {
  here.delete(account);
  try { if (unsaid) localStorage.setItem(KEY + account, "1"); else localStorage.removeItem(KEY + account); } catch { if (unsaid) here.add(account); }
  if (typeof dispatchEvent === "function") dispatchEvent(new CustomEvent(TOLD, { detail: account }));
}
/** `f` whenever that may have changed for `account`, in this tab or another of this browser; returns how to stop. */
export function onOthersUnsaid(account: string, f: (unsaid: boolean) => void): () => void {
  const tab = (e: Event) => { if ((e as CustomEvent).detail === account) f(othersUnsaid(account)); };
  // (key null: everything was cleared)
  const others = (e: StorageEvent) => { if (e.key === KEY + account || e.key === null) f(othersUnsaid(account)); };
  addEventListener(TOLD, tab);
  addEventListener("storage", others);
  return () => { removeEventListener(TOLD, tab); removeEventListener("storage", others); };
}
