// A notebook in the form the notebook keeps it, with no dependency, so the workspace and the page's focus takeover can
// both compare documents by value: canonical JSON, a cell's own form (cellForm), and a whole document's value
// (docValue).  web/workspace/notebook-edit.ts gives the same canonical and cellForm to agents' edits by cell.

/** JSON with every object's keys in order (undefined left out), so two pages compare a document alike. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => (v as any)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((v as any)[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}
/** A cell in the form the notebook keeps it (web/notebook/notebook.js snapshot): what a save of it writes, whatever
 * form it was stored in (a code cell's type implicit, its count as text, empty fields left out).  Hashed in this form,
 * so a save that only re-forms a cell (the pane's first save of a document written elsewhere) isn't a change. */
export function cellForm(c: any): Record<string, unknown> {
  const type = c?.type ?? "code";
  const out: Record<string, unknown> = { id: c?.id, ...(type === "code" ? {} : { type }), code: c?.code ?? "" };
  if (type === "code") {
    out.outputs = Array.isArray(c?.outputs) ? c.outputs : [];
    out.n = c?.n === null || c?.n === undefined ? null : String(c.n);
    if (c?.ms !== null && c?.ms !== undefined) out.ms = c.ms;
  }
  if (type === "markdown" && c?.attachments) out.attachments = c.attachments;
  if (c?.metadata) out.metadata = c.metadata;
  return out;
}
export function hasRawAttachments(doc: any): boolean {
  return doc.cells.some((c: any) => c?.type === "raw" && c.attachments && Object.keys(c.attachments).length > 0);
}
// (what an editor shows of a record isn't always the record, with nothing changed: a document with no cells is shown with
// one blank cell it doesn't have (web/notebook/notebook.js load; numbered, in a reactive one); a code or Markdown cell's text is held in a textarea,
// which has "\n" for every "\r\n" and "\r" (a raw cell's is kept as its file has it); and a count is shown as the number
// it is.  None is a change, #21857. And a reactive notebook shows each code cell its place among them as its number,
// whatever the record says (`numbered`): no change either)
const shownCount = (n: unknown) => { const m = /\[(\d+)\]/.exec(`[${n}]`); return m ? String(Number(m[1])) : null; };
const asShown = (rec: any, numbered = false) => ({ ...rec, cells: rec.cells.map((c: any) => (!c || typeof c !== "object" || c.type === "raw" ? c
  : { ...c, ...(typeof c.code === "string" ? { code: c.code.replace(/\r\n?/g, "\n") } : {}), ...((c.type ?? "code") === "code" ? { n: numbered ? null : shownCount(c.n) } : {}) })) });
const BLANK = canonical(cellForm({}));
/** Whether an editor's document `shown` is the stored record `rec`, nothing changed. `numbered`: the editor is a reactive
 * notebook, whose cells' numbers are their places. */
export function showsRecord(rec: any, shown: any, numbered = false): boolean {
  if (docValue(rec) === docValue(shown)) return true;
  if (!Array.isArray(rec?.cells) || !Array.isArray(shown?.cells)) return false;
  const blank = !rec.cells.length && shown.cells.length === 1 && canonical(cellForm({ ...shown.cells[0], id: undefined, n: null })) === BLANK;
  const now = blank ? { ...shown, cells: [] } : shown;
  return docValue(asShown(rec, numbered)) === docValue(numbered ? asShown(now, true) : now);
}
/** What a store keeps beside a notebook's content, for itself (its record's envelope; `historyAutosaveId`: a save's
 * outside sync's journal, stores.js), and its name (its path's). */
export const ENVELOPE = ["id", "rev", "updated", "baseRev", "name", "j", "hash", "unjournaled", "at", "from", "proof", "historyAutosaveId"];
/** A whole document's value: every field but the envelope (its language too unless `withMode` is false), each cell
 * whole in the notebook's form: equal for a document and the record a save of it leaves. */
export function docValue(d: any, withMode = true): string {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d ?? {})) if (!ENVELOPE.includes(k) && k !== "cells" && (withMode || k !== "mode")) out[k] = v;
  out.cells = (Array.isArray(d?.cells) ? d.cells : []).map((c: any) => {
    // A raw cell's attachments are its content, in a direct write and in the editor's snapshot alike: counted, so two
    // writes that differ only in them aren't coalesced, and the stored record is verified whole.
    const cell = cellForm(c);
    if (c?.type === "raw" && c.attachments) cell.attachments = c.attachments;
    return cell;
  });
  return canonical(out);
}
/** Whether the record `rec` holds the whole document `doc` written to it: its value, or, where a reactive notebook saved
 * it (every code cell's number its place among them), its value but for those numbers. */
export function holdsDoc(rec: any, doc: any, withMode = true): boolean {
  if (docValue(rec, withMode) === docValue(doc, withMode)) return true;
  const code = (d: any): any[] => (Array.isArray(d?.cells) ? d.cells : []).filter((c: any) => (c?.type ?? "code") === "code");
  if (!code(rec).every((c, i) => String(c?.n) === String(i + 1))) return false;
  const bare = (d: any) => ({ ...d, cells: d.cells.map((c: any) => ((c?.type ?? "code") === "code" ? { ...c, n: null } : c)) });
  return Array.isArray(doc?.cells) && docValue(bare(rec), withMode) === docValue(bare(doc), withMode);
}
