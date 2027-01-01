// What a browser keeps of the times somebody asked the site for the keys that the recovery code opens (../../sync/e2e-chain.ts
// wrapper): which the person was told of here, and which this browser asked itself. Nothing of the code is in it.
//   own(account, at)        this browser asked, at the site's time `at`
//   untold(account, asks)   those to tell of
//   told(account, asks)     the person read them
//   forgetAsks()            nobody is signed in any more (../signed-in.ts): none of it stays, so after the next sign-in they are told again
export type Ask = { at: number; last: number; n: number };
const KEY = "sagebrush-myfiles-code-asked";
type Kept = { upTo: number; own: number[] };
const all = (): Record<string, Kept> => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const of = (account: string): Kept => { const k = all()[account]; return { upTo: Number.isSafeInteger(k?.upTo) ? k.upTo : 0, own: Array.isArray(k?.own) ? k.own : [] }; };
const keep = (account: string, k: Kept) => { try { localStorage.setItem(KEY, JSON.stringify({ ...all(), [account]: k })); } catch {} };

export const forgetAsks = (): void => { try { localStorage.removeItem(KEY); } catch {} };
export function own(account: string, at: unknown): void {
  if (!Number.isSafeInteger(at)) return;
  const k = of(account);
  keep(account, { ...k, own: [...k.own, at as number].slice(-50) });
}
/** The asks in a server's answer, the oldest first: what isn't one is left out. */
export const asksIn = (v: unknown): Ask[] => (Array.isArray(v) ? v.filter((x): x is Ask => [x?.at, x?.last, x?.n].every((n) => Number.isSafeInteger(n) && n > 0)).map(({ at, last, n }) => ({ at, last, n })).sort((a, b) => a.at - b.at) : []);
// (one that stands for several is left out only where each of them was this browser's)
export const untold = (account: string, asks: Ask[] = []): Ask[] => { const k = of(account); return asks.filter((x) => x.last > k.upTo && k.own.filter((at) => at >= x.at && at <= x.last).length < x.n); };
export function told(account: string, asks: Ask[]): void {
  const k = of(account);
  keep(account, { ...k, upTo: Math.max(k.upTo, ...asks.map((x) => x.last)) });
}
