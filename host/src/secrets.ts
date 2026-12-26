// The one list of what looks like a credential, for everything the host checks or scrubs: memory's notes (never kept),
// messages between agents (never sent), and what other parts scrub before text leaves an agent (open models, later).
// Patterns by their issuers' formats, plus the host's own known secrets by value (its relay token, its agents' tool
// tokens): a text carrying one of those, however it's wrapped, counts too.
import { scrub } from "./agents/openmodel/words.ts";

export const CREDENTIAL = /sk-or-v1-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{32,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[abposr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|sbr_[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[A-Za-z0-9._~+/=-]{20,}/;
const CREDENTIAL_G = new RegExp(CREDENTIAL.source, "g");
/** hasCredential: a text isn't refused for a known secret shorter than this (a placeholder key like "not-needed" is an
 *  ordinary word too): in a note, a message or a post that one is masked instead (scrubCredentials), but never in a name (inName) */
const MIN_KNOWN = 16;
/** What whoever wrote a text is told when one was masked in it. */
export const MASKED = "a key this host knows was in it: [key] is in its place";

/** Whether text carries a credential: one of the patterns, or one of the host's known secrets. */
export function hasCredential(text: string, known: readonly string[] = []): boolean {
  if (CREDENTIAL.test(text)) return true;
  return known.some((k) => k.length >= MIN_KNOWN && text.includes(k));
}

/** Whether a name (or any of the texts in what's given) has a known secret in it, a short one too: a name with [key] in it
 *  would be another name, so it's kept as it is or not at all. */
export function inName(x: unknown, known: readonly string[]): boolean {
  if (typeof x === "string") return known.some((k) => k.length >= 8 && x.includes(k));
  return !!x && typeof x === "object" && Object.values(x).some((y) => inName(y, known));
}

/** Text with every credential (pattern or known value) replaced by [key]: a known value by the model scrubber, by its
 *  length rule (words.ts: 8 characters, the shortest key an open model takes). */
export function scrubCredentials(text: string, known: readonly string[] = []): string {
  return scrub(text.replace(CREDENTIAL_G, "[key]"), known);
}
/** The same for a text that stands in pieces, one after the other: a credential that runs over a cut is replaced in each
 *  piece it is in, so no piece keeps a part of it. */
export function scrubPieces(pieces: readonly string[]): string[] {
  if (pieces.length < 2) return pieces.map((s) => scrubCredentials(s));
  const found = [...pieces.join("").matchAll(CREDENTIAL_G)].map((m) => [m.index, m.index + m[0].length]);
  let at = 0;
  return pieces.map((s) => {
    const a = at, b = (at += s.length);
    let out = "", from = a;
    for (const [x, y] of found) if (y > a && x < b) { out += s.slice(from - a, Math.max(x, a) - a) + "[key]"; from = Math.min(y, b); }
    return scrubCredentials(out + s.slice(from - a));
  });
}
