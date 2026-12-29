// Which version TimeTravel shows as others come to be there, or go: the one the person chose. (Notebooks', texts' and boards'.)

/** The version chosen: by its id, and by when it was made and what it says, for when it has gone. `end`: it was the newest, which
 *  is followed as newer ones come. */
export type Chosen = { time: string; ms: number; end: boolean; says?: string | null };
type One = { time: string; ms: number; same?: string[] };
/** This browser's versions with every other's (everywhere.ts), as the whiteboard's page takes them: said here, so that the board's
 *  package has its types without what keeps and reads them. */
export interface AllVersions<D> {
  readonly words: string;
  readonly earlier: number;
  versions(): (One & { index: number; where?: string; meta?: unknown })[];
  goTo(n: number): One | null;
  seeks(vs: One[], c: Chosen | null): boolean;
  arrived(): One | null | undefined;
  docAt(time: string): D | null | undefined;
  says(time: string): string | null;
  close(): void;
}

/** Whether the one chosen is from before `vs`, where others may be that aren't read: it, or one that says the same, is looked
 *  for there before another stands for it. */
export const isBefore = (vs: One[], c: Chosen | null): boolean => !!c && !c.end && !!vs.length && c.time < vs[0].time && !vs.some((v) => v.same?.includes(c.time));

/** Where among `vs` the one chosen is, or one that stands for it. If it has gone (they were cleared in another tab, say), one that
 *  says the same (`says`: what one does, where that's known), or else the one nearest to it in time. None chosen: the newest. */
export function placeOf<V extends One>(vs: V[], c: Chosen | null, says: (v: V) => string | null | undefined): number {
  if (!c || c.end || !vs.length) return vs.length - 1;
  const i = vs.findIndex((v) => v.time === c.time || v.same?.includes(c.time));
  if (i >= 0) return i;
  const same = c.says == null ? [] : vs.filter((v) => says(v) === c.says);
  return vs.indexOf((same.length ? same : vs).reduce((a, v) => (Math.abs(v.ms - c.ms) < Math.abs(a.ms - c.ms) ? v : a)));
}
