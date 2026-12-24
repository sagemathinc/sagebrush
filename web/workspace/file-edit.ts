// An agent's edit or write of a file by its address (write, edit), as
// the page's file tools (web/agents/om/file-tools.ts) do it, with the same revision form as the host's tools.
//
// A file's revision is its bytes' SHA-256, the first 16 hex digits: "sha256:0123456789abcdef" (a location whose version
// is something else, a host's etag, gets that hashed to the same form: revisionOf). read gives it; edit and
// write take it as expected_revision and refuse, with the file's revision now, if the file isn't that version any
// more, so an agent never writes over a change it hasn't read (the person's, or another agent's).

export class EditError extends Error {}

/** A revision from what a location says its file's version is (its read's `sha256`): a SHA-256 in hex (all 64 digits),
 *  its first 16 digits; anything else (a host's etag, a version number that happens to be digits: opaque, never read
 *  for meaning) hashed whole to 16 hex digits, so every location's revision has the one form an agent hands back, the
 *  same version always gives the same revision, and two versions that differ anywhere never share one by a cut. */
export const revisionOf = (version: string) => {
  const v = String(version ?? "");
  return `sha256:${/^[0-9a-f]{64}$/i.test(v) ? v.slice(0, 16).toLowerCase() : hash64(v)}`;
};
/** 64 bits of FNV-1a over the text's UTF-16 code units, as 16 hex digits (a version's name, not a secret). */
function hash64(s: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < s.length; i++) h = BigInt.asUintN(64, (h ^ BigInt(s.charCodeAt(i))) * 0x100000001b3n);
  return h.toString(16).padStart(16, "0");
}

/** The words the tools say about revisions (their descriptions). */
export const REVISION_HELP = "read gives each file's revision (sha256:…); give it as expected_revision and the change is made only if the file is still that version, else it's refused with the revision it has now (read it again, then redo the change).";

/** Refused unless the file is the version the agent read: `now` its revision (null: no such file). Without an
 *  expected revision, a write may only make a new file (`mayOverwrite` false), an edit goes on (it matches text). */
export function checkRevision(addr: string, now: string | null, expected: unknown, o: { mayOverwrite: boolean }) {
  if (expected !== undefined && expected !== null && expected !== "") {
    if (typeof expected !== "string" || !/^sha256:[0-9a-f]{16}$/.test(expected)) throw new EditError(`expected_revision must be a revision as read gives it (sha256: and 16 hex digits)`);
    if (now === null) throw new EditError(`${addr} isn't there (any more): expected_revision ${expected} was for a file that's gone`);
    // (the revision it has now isn't said: only read gives one, so a change is never made over a version unread)
    if (now !== expected) throw new EditError(`${addr} changed since you read it: it isn't at revision ${expected} now. Nothing was written: read it again, then make your change to what's there now.`);
    return;
  }
  if (now !== null && !o.mayOverwrite) throw new EditError(`${addr} is there already: to replace it, read it and give the revision read gives as expected_revision; for a change to part of it, use edit. Nothing was written.`);
}

/** old_string replaced by new_string in `text`: exactly, and only where it's unique (or everywhere, replace_all). */
export function applyEdit(addr: string, text: string, a: { old_string?: unknown; new_string?: unknown; replace_all?: unknown }): { next: string; n: number; line: number } {
  if (typeof a.old_string !== "string" || typeof a.new_string !== "string") throw new EditError("give old_string and new_string");
  if (!a.old_string) throw new EditError("old_string is empty: use write for a new file");
  if (a.old_string === a.new_string) throw new EditError("old_string and new_string are the same");
  const n = text.split(a.old_string).length - 1;
  if (!n) throw new EditError(`old_string isn't in ${addr} (it must match exactly, whitespace too)`);
  // (unique: one place it starts, overlapping matches counted too ("--" is twice in "---"), so the change is never made
  //  at the first of two places it could mean)
  let at = 0;
  for (let i = text.indexOf(a.old_string); i >= 0 && at < 2; i = text.indexOf(a.old_string, i + 1)) at++;
  if (at > 1 && a.replace_all !== true) throw new EditError(`old_string is in ${addr} ${n > 1 ? `${n} times` : "more than once (overlapping)"}: give more context to make it unique, or replace_all: true`);
  const next = a.replace_all === true ? text.split(a.old_string).join(a.new_string) : text.replace(a.old_string, () => a.new_string as string);
  const line = text.slice(0, text.indexOf(a.old_string)).split("\n").length;
  return { next, n: a.replace_all === true ? n : 1, line };
}

/** After a change, what checks it (William, Dec 19: "It's very important that agents can verify their work and are
 *  encouraged to do so"): the tool that checks a file of this kind, by its address. "" for a kind with no check here. */
export function verifyHint(addr: string): string {
  const ext = (/\.([A-Za-z0-9]+)$/.exec(addr.replace(/:\d+(-\d+)?$/, ""))?.[1] ?? "").toLowerCase();
  if (ext === "ipynb") return ` Now verify it: notebook_check("${addr}") checks its Markdown cells (math, lost escapes); report what it said.`;
  return "";
}
