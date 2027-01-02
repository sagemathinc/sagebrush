// What a browser keeps of the times somebody asked the site for the keys that the recovery code opens (../../sync/e2e-chain.ts
// wrapper): which the person was told of here, and which this browser asked itself. Nothing of the code is in it.
//   own(account, at)        this browser asked, at the site's time `at`
//   untold(account, asks)   those to tell of
//   told(account, asks)     the person read them
// Where this browser's storage is full it's kept in the tab (over a reload; at the least as long as the page), and goes to the
// others once there is room.
//   forgetAsks()            nobody is signed in any more (../signed-in.ts): none of it stays, so after the next sign-in they are told again
export type Ask = { at: number; last: number; n: number };
const KEY = "sagebrush-myfiles-code-asked";
type Kept = { upTo: number; own: number[] };
type All = Record<string, Kept>;
let here: All = {};
const read = (from: () => Storage): All => { try { const v = JSON.parse(from().getItem(KEY) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const store = (to: () => Storage, v: All): boolean => { try { to().setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } };
const shared = () => localStorage, tab = () => sessionStorage;
const of = (account: string): Kept => {
  const each = [read(shared), read(tab), here].map((x) => x[account]);
  return { upTo: Math.max(0, ...each.map((k) => (Number.isSafeInteger(k?.upTo) ? k.upTo : 0))), own: [...new Set(each.flatMap((k) => (Array.isArray(k?.own) ? k.own.filter(Number.isSafeInteger) : [])))].sort((a, b) => a - b).slice(-50) };
};
const dropTab = () => { here = {}; try { sessionStorage.removeItem(KEY); } catch {} };
const keep = (account: string, k: Kept) => {
  if (store(shared, { ...read(shared), [account]: k })) { delete here[account]; const { [account]: _, ...rest } = read(tab); if (Object.keys(rest).length) store(tab, rest); else try { sessionStorage.removeItem(KEY); } catch {} }
  else if (!store(tab, { ...read(tab), [account]: k })) here[account] = k;
};

/** `tab`: another tab signed out, and what the tabs share is gone already. */
export const forgetAsks = (tab = false): void => { dropTab(); if (!tab) try { localStorage.removeItem(KEY); } catch {} };
export function own(account: string, at: unknown): void {
  if (!Number.isSafeInteger(at)) return;
  const k = of(account);
  keep(account, { ...k, own: [...k.own, at as number].slice(-50) });
}
/** The asks in a server's answer, the oldest first: what isn't one is left out. */
export const asksIn = (v: unknown): Ask[] => (Array.isArray(v) ? v.filter((x): x is Ask => [x?.at, x?.last, x?.n].every((n) => Number.isSafeInteger(n) && n > 0)).map(({ at, last, n }) => ({ at, last, n })).sort((a, b) => a.at - b.at) : []);
// (one that stands for several is left out only where each of them was this browser's)
export const untold = (account: string, asks: Ask[] = []): Ask[] => { const k = of(account); if (here[account] || read(tab)[account]) keep(account, k); return asks.filter((x) => x.last > k.upTo && k.own.filter((at) => at >= x.at && at <= x.last).length < x.n); };
export function told(account: string, asks: Ask[]): void {
  const k = of(account);
  keep(account, { ...k, upTo: Math.max(k.upTo, ...asks.map((x) => x.last)) });
}
