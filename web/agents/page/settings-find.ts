// Which settings a person means by their own words (page/settings-list.ts has them all; the box in Settings asks here).
// Pure: no page. Every word typed must begin a word of a setting's name, of its place, or of what else people call it, so
// "how often wake" and "limit lab box" both find a computer's wakes a day. The setting whose own name has the words comes
// first, of those the shortest.
export type Setting = {
  /** what it's called where it stands */
  name: string;
  /** where that is, in words: "lab box, Details" */
  where: string;
  /** what else people call it */
  also?: string;
  go: () => void;
};
/** Words that say nothing of which setting is meant. */
const SMALL = new Set("a an and are at by can change do for from how i in is it me my of on or set setting settings the to turn what where which with".split(" "));
const split = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Plain endings aside: "notifications" finds "notification", "dictating" finds "dictate". */
const stem = (w: string) => (w.length > 4 ? w.replace(/(ing|ies|es|ed|s|e|y)$/, "") : w);
const begins = (words: string[], q: string) => words.some((w) => w.startsWith(q) || (q.length > 4 && w.startsWith(stem(q))));

export function find<T extends Pick<Setting, "name" | "where" | "also">>(all: T[], typed: string): T[] {
  const every = split(typed), q = every.filter((w) => !SMALL.has(w)), ask = q.length ? q : every;
  if (!ask.length) return [];
  return all.map((s, i) => {
    const name = split(s.name), where = split(s.where), also = split(s.also ?? "");
    let points = 0;
    for (const w of ask) { if (begins(name, w)) points += 4; else if (begins(also, w)) points += 2; else if (begins(where, w)) points += 1; else return null; }
    return { s, i, points };
  }).filter((x) => x !== null).sort((a, b) => b.points - a.points || split(a.s.name).length - split(b.s.name).length || a.i - b.i).map((x) => x.s);
}
