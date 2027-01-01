// What an account typed for its computers and nothing else has, where the computers go out of this browser without that account's
// word (another one signs in, one is paired while nobody is, this browser is removed): text typed in their files and notebooks,
// posts and notes. Each waits under a key of its own that says whose it is and that nothing else reads, and is put back as that
// account is signed in here again (sign-out.ts). In the tab's storage where the shared one has no room.
export const ASIDE = "sb-host-aside-v1:";
type What = "file" | "post" | "note";
/** `at`: when it was typed, as far as that's known, else when it was set aside. */
type Kept = { at: number; v: any };

const stores = (): Storage[] => [localStorage, sessionStorage];
/** The text at `k` in `from` moved to `of`'s: false, and there as before, where there's no room for it. */
export function setAside(from: Storage, k: string, of: string, what: What, name: string, kept: Kept): boolean {
  const was = from.getItem(k), to = ASIDE + JSON.stringify([of, what, name]), s = JSON.stringify(kept);
  // (first its own room)
  from.removeItem(k);
  for (const x of stores()) try { x.setItem(to, s); return true; } catch {}
  if (was !== null) try { from.setItem(k, was); } catch {}
  return false;
}
/** One that is only copied from a record that has more. */
export function copyAside(of: string, what: What, kept: Kept): boolean {
  const to = ASIDE + JSON.stringify([of, what, Math.random().toString(36).slice(2)]);
  for (const x of stores()) try { x.setItem(to, JSON.stringify(kept)); return true; } catch {}
  return false;
}
export type Aside = Kept & { s: Storage; k: string; of: string; what: What; name: string };
/** All of it that can be read. */
export function asideHere(): Aside[] {
  const l: Aside[] = [];
  for (const s of stores()) for (const k of Object.keys(s)) if (k.startsWith(ASIDE)) try {
    const [of, what, name] = JSON.parse(k.slice(ASIDE.length)), { at, v } = JSON.parse(s.getItem(k)!);
    if (typeof of === "string" && typeof at === "number" && v && typeof v === "object") l.push({ s, k, of, what, name, at, v });
  } catch {}
  return l;
}
/** The computer it was typed for; null: that can't be told. */
export function asideHost(x: Aside): string | null {
  const k = Object.keys(x.v)[0] ?? "";
  if (x.what === "file") try { const p = JSON.parse(x.name.slice(x.name.indexOf("[")))[0]; return typeof p === "string" && p.startsWith("machine:") ? p.slice(8) : null; } catch { return null; }
  if (x.what === "note" && k.startsWith("new ")) return k.slice(4);
  const h = k.split("/")[0];
  return h !== "new" ? h || null : typeof x.v["new/host"] === "string" ? x.v["new/host"] : null;
}
const said = (v: unknown) => typeof v === "string" && !!v.trim();
/** The posts in a record of them (agents/board/view.ts), each with all that is kept of it: a title, a text, where it goes. */
export function postsIn(v: Record<string, unknown>): Record<string, unknown>[] {
  const of = (k: string) => k.slice(0, k.lastIndexOf("/")), begun = new Set(Object.keys(v).filter((k) => /(^|\/)(text|title)$/.test(k) && said(v[k])).map(of));
  return [...begun].map((p) => Object.fromEntries(Object.entries(v).filter(([k]) => of(k) === p)));
}
/** The notes in a record of them (agents/memory/view.ts). */
export const notesIn = (v: Record<string, unknown>): Record<string, unknown>[] =>
  Object.entries(v).filter(([, n]) => !!n && typeof n === "object" && ["description", "body"].some((f) => said((n as any)[f]))).map(([k, n]) => ({ [k]: n }));
/** Put back into the record `key` of this tab: not where something else is written in the same place; it waits then. */
export function putBack(x: Aside, key: string): void {
  try {
    const now = JSON.parse(sessionStorage.getItem(key) ?? "{}"), its = { ...x.v };
    // (the same words are there already)
    const there = Object.keys(its).filter((k) => JSON.stringify(now[k]) === JSON.stringify(its[k]));
    if (there.length < Object.keys(its).length && (x.what === "post" ? postsIn(now) : notesIn(now)).some((p) => Object.keys(p).some((k) => k in its))) return;
    sessionStorage.setItem(key, JSON.stringify({ ...now, ...its }));
    x.s.removeItem(x.k);
  } catch {}
}
