// Lists of notes, threads and posts, some for every host and some this host's own (no import here: memory/read.ts and
// records.ts both use it).
/** A list by age, the oldest first, in which what's for every host stands in the one order every copy has it in: by place,
 *  the record's that puts it there (records.ts, placesOf), so no two have the same. What only this host has keeps its own by
 *  the clock, and its rows. */
export function everywhere<T>(l: T[], placeOf: (x: T) => string | undefined): T[] {
  const at = new Map(l.map((x) => [x, placeOf(x)])), g = l.filter((x) => at.get(x) !== undefined).sort((a, b) => (at.get(a)! < at.get(b)! ? -1 : 1));
  let i = 0;
  return l.map((x) => (at.get(x) === undefined ? x : g[i++]));
}
