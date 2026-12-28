// A whiteboard's file as a history keeps it (log.ts): the records of the board page's own history (web/board/history.ts), so
// that a board has one history on whichever page it's opened; merged by the board's own rule (web/board/merge.ts).
import { readBoard } from "../agents/page/place-board";
import { fromRecords, keptRecord, SCHEMA } from "../board/history";
import { editRecords, serialize } from "../board/lossless";
import { boardMerge3, canon, type Rec } from "../board/merge";
import type { Doc, Form } from "./log";

/** A board's records; null: the text isn't a board as it is now, or has something its history couldn't give back. */
function recordsOf(text: string): Rec[] | null {
  let l: Rec[];
  try { l = editRecords(readBoard(text).doc); } catch { return null; }
  const out = l.map((r) => {
    // (the toolbar's tools are a setting; whether a page without notes says so is the file's way of writing)
    const { $has: _, ...rest } = r;
    if (r.type === "doc") delete rest.tools;
    return keptRecord(rest) as Rec;
  });
  return out.some((r, i) => Object.keys(l[i]).some((k) => Array.isArray(l[i][k]) && SCHEMA.stringCols.includes(k) && !(k in r))) ? null : out;
}
const all = (c: Doc): Rec[] => ["doc", "page", "item", "edge"].flatMap((type) => c.get({ type }));
const have = (c: Doc, l: Rec[]): Doc => {
  if (c.withRecords) return c.withRecords(l);
  throw new Error("history: this board's versions can't be kept here");
};
/** The records of a version (another browser's too) as the board's file. */
export function boardText(l: object[]): string {
  const at = (w: object) => (r: any) => Object.entries(w).every(([k, v]) => r[k] === v);
  return serialize(fromRecords({ get: (w: object) => l.filter(at(w)), getOne: (w: object) => l.find(at(w)) } as any));
}
export const BOARD: Form = {
  schema: SCHEMA,
  joins: true,
  put(c, text) { const l = recordsOf(text); return l && have(c, l); },
  merged(c, text, base) {
    const [b, l] = [recordsOf(base), recordsOf(text)], m = b && l && boardMerge3(b, all(c), l, { work: 2_000_000 });
    return m && !("refused" in m) ? have(c, m.records.map((r) => keptRecord(r))) : null;
  },
  textOf(c) { const l = all(c); return l.length ? boardText(l) : null; },
  same(a, b) { const [x, y] = [recordsOf(a), recordsOf(b)]; return !!x && !!y && canon(x) === canon(y); },
};
