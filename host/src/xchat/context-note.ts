// What the person has open beside a chat, sent with their message (chat.send's context, from the page) and given to
// the agent as a note after the message: data only, no instructions (a small model takes an instruction in a note for
// something the person said). Nothing open and no folder: no note at all.
//   context: { open?: [{ address, kind?, shown? }], folder? }   (at most 20 open; addresses one line, at most 512)
import { INVISIBLE_SRC } from "./xchat.ts";

export type Context = { open: { address: string; kind?: string; shown?: boolean }[]; folder?: string };
// (an address: no control, format (bidi, zero-width), tag or separator characters, no brackets, so none can hide text
//  or forge a [Sagebrush: …] note inside the note)
const ADDR = new RegExp(`^[^\\n\\t${INVISIBLE_SRC}\\[\\]]{1,512}$`, "u");
const SEP = /[\u2028\u2029]/;

/** A message's context as the page sends it, validated (or why not). */
export function validateContext(x: unknown): { ok: true; value: Context } | { ok: false; why: string } {
  if (!x || typeof x !== "object" || Array.isArray(x)) return { ok: false, why: "context is an object" };
  const c = x as any;
  for (const k of Object.keys(c)) if (k !== "open" && k !== "folder") return { ok: false, why: `context has no field ${k.slice(0, 40)}` };
  const open: Context["open"] = [];
  if (c.open !== undefined) {
    if (!Array.isArray(c.open) || c.open.length > 20) return { ok: false, why: "context.open: at most 20 files" };
    for (const f of c.open) {
      if (!f || typeof f.address !== "string" || !ADDR.test(f.address) || SEP.test(f.address)) return { ok: false, why: "context.open: each with an address (one line)" };
      if (f.kind !== undefined && (typeof f.kind !== "string" || !/^[A-Za-z0-9 ._-]{1,40}$/.test(f.kind))) return { ok: false, why: "context.open: a kind is a few plain words" };
      if (f.shown !== undefined && typeof f.shown !== "boolean") return { ok: false, why: "context.open: shown is true or false" };
      open.push({ address: f.address, ...(f.kind ? { kind: f.kind } : {}), ...(f.shown ? { shown: true } : {}) });
    }
  }
  if (c.folder !== undefined && (typeof c.folder !== "string" || !ADDR.test(c.folder) || SEP.test(c.folder))) return { ok: false, why: "context.folder: an address (one line)" };
  return { ok: true, value: { open, ...(c.folder ? { folder: c.folder } : {}) } };
}

/** The note the agent gets after the message: facts only. */
export function contextNote(c: Context | undefined): string {
  if (!c || (!c.open.length && !c.folder)) return "";
  const shown = c.open.find((f) => f.shown);
  const parts = [
    shown ? `shown beside this chat: ${JSON.stringify(shown.address)}${shown.kind ? ` (${shown.kind})` : ""}` : "",
    c.open.filter((f) => f !== shown).length ? `also open: ${c.open.filter((f) => f !== shown).map((f) => JSON.stringify(f.address)).join(", ")}` : "",
    c.folder ? `current folder: ${JSON.stringify(c.folder)}` : "",
  ].filter(Boolean);
  return `\n\n[Sagebrush: ${parts.join("; ")}.]`;
}
