// Files over 64 MB in a host's saved folder, in words (host/src/drive/save.ts, large.ts): those that aren't in the copy as they
// are now, each with the reason, and the one that's on its way.
import { sizeText } from "../../workspace/size-text";

export type Big = { path: string; size: number; why?: string };
export type Half = { path: string; size: number; done: number };
export type OnItsWay = { path: string; size: number; done: number };
const WHY: Record<string, string> = {
  later: "still to be sent", changes: "it was being written; it's saved once it stays the same for a minute",
  room: "there's no room for all of it in Cloud", list: "too large to be saved",
};
/** …from a host that tries such a file again as it is at one moment (`moments`) */
const MOMENTS = `${WHY.changes}, and otherwise tried again now and then, which can't work for one that is written over all the time`;
/** `l.bigs` has the largest 50 only. A host that stores none of them gives no reason. */
export function bigWords(l: { big: number; bigBytes: number; bigs?: Big[]; moments?: boolean; names: { path: string; why: string }[] }, half: Half[] = []): { text: string; lines: string[] } {
  const list: Big[] = l.bigs ?? l.names.filter((n) => n.why === "big").map((n) => ({ path: n.path, size: 0 })), more = l.big - list.length, one = l.big === 1, files = `${l.big.toLocaleString("en")} file${one ? "" : "s"}`;
  const there = new Map(half.map((h) => [h.path, h])), all = `${sizeText(l.bigBytes)}${one ? "" : " in all"}`;
  const line = (n: Big) => {
    const h = there.get(n.path), why = h && h.size === n.size && n.why === "later" ? `${sizeText(h.done)} of it is there, the rest is still to be sent` : n.why === "changes" && l.moments ? MOMENTS : WHY[n.why ?? ""];
    return `${n.path}${n.size ? `, ${sizeText(n.size)}` : ""}${why ? `: ${why}` : ""}`;
  };
  return {
    text: list.some((n) => n.why) ? `${files} over 64 MB ${one ? "isn't" : "aren't"} in the copy as ${one ? "it is" : "they are"} now: ${all}.` : `${files} ${one ? "isn't" : "aren't"} in the copy: too large (over 64 MB${one ? "" : " each"}), ${all}.`,
    lines: [...list.map(line), ...(more > 0 ? [`and ${more.toLocaleString("en")} more`] : [])],
  };
}
/** The one that's on its way, for the host's line. */
export const largeLine = (f: OnItsWay): string => `saving ${f.path.split("/").at(-1)!} in Cloud… ${f.size > 0 ? Math.min(99, Math.max(0, Math.floor((100 * f.done) / f.size))) : 0}%`;
