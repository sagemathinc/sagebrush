// Which of the versions of a saved copy that were seen is the newest (host-copy.ts, copy-access.ts).

/** The newest version known of: the latest by its own time, which lies inside it, where the site can't change it. A number comes
 *  a second time, with other contents, once the site was put back to an earlier state. */
export type Seen = {
  generation: number; at?: number;
  /** its name, where this browser had it itself, and the time it belongs to: a page that doesn't know of names raises `at` alone */
  snapshot?: { id: string; at: number };
  /** the greatest number that a host said it saved without saying the time (an older host), if it's above that one's */
  bare?: number;
};
/** the name of the newest, where it's known */
export const nameOf = (x: Seen): string | undefined => (x.snapshot && x.snapshot.at === x.at ? x.snapshot.id : undefined);
export function later(x: Seen, y: Seen | null | undefined): Seen {
  if (!y) return x;
  const bare = Math.max(...[x, y].map((v) => Math.max(v.bare ?? 0, v.at === undefined ? v.generation : 0)));
  const of = (v: Seen) => ({ generation: v.generation, ...(v.at === undefined ? {} : { at: v.at }), ...(nameOf(v) ? { snapshot: v.snapshot } : {}) });
  if (x.at === undefined && y.at === undefined) return { generation: bare };
  const at = (v: Seen) => v.at ?? -Infinity, last = at(x) !== at(y) ? (at(x) > at(y) ? x : y) : { ...x, generation: Math.max(x.generation, y.generation), snapshot: nameOf(x) ? x.snapshot : y.snapshot };
  return { ...of(last), ...(bare > last.generation ? { bare } : {}) };
}
export const same = (x: Seen, y: Seen) => x.generation === y.generation && x.at === y.at && nameOf(x) === nameOf(y) && x.bare === y.bare;
/** `a`, with what's known of the newest version */
export function withSeen<T extends Seen>(a: T, seen: Seen): T {
  const now = { ...a, ...seen };
  for (const k of ["at", "snapshot", "bare"] as const) if (seen[k] === undefined) delete now[k];
  return now;
}
