// Who made a change, as history shows it (S6): an agent's label, where it ran (this browser, or a host with its key's
// fingerprint) and the person it works for, on a data file's kept versions (api.ts Version) and on a notebook's
// TimeTravel versions (its patches' meta). Always given by the page or the host that runs the agent (the chat's model
// as the person configured it, the signed-in account), never taken from what a model says. Optional everywhere: a
// version without one reads as before, and a page that knows nothing of it ignores it.

export type Author = {
  kind: "agent";
  /** "agent:<name>", as the operation log's and versions' `by` are */
  actor: string;
  /** the agent as the page or host names it (the chat's model, as the person configured it) */
  label: string;
  /** where it ran: this browser, or a paired host (its name and its key's fingerprint) */
  place: "this browser" | { host: string; fingerprint: string };
  /** the person it works for (the signed-in account's name); null: shown as "you" */
  person: string | null;
};
/** Where in an agent's change a version is: the state just before it, or its result. */
export type Step = "before" | "after";

const LABEL_MAX = 80, PERSON_MAX = 120, HOST_MAX = 64;
// (printable text only: no control or format characters (a bidi override, a zero-width joiner), so a label can't
// change how the text around it reads)
const plain = (s: unknown, max: number) => typeof s === "string" && s.length > 0 && s.length <= max && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s);

/** Why `a` isn't an author (null if it is): every field bounded and plain, exactly these keys. */
export function authorProblem(a: unknown): string | null {
  if (!a || typeof a !== "object" || Array.isArray(a)) return "an author is an object";
  const o = a as Record<string, unknown>;
  if (Object.keys(o).sort().join(",") !== "actor,kind,label,person,place") return "an author has kind, actor, label, place and person";
  if (o.kind !== "agent") return "an author is an agent";
  if (typeof o.actor !== "string" || !/^agent:[\w.-]{1,64}$/.test(o.actor)) return "an author's actor is agent:<name>";
  if (!plain(o.label, LABEL_MAX)) return `an author's label is plain text of at most ${LABEL_MAX} characters`;
  if (o.person !== null && !plain(o.person, PERSON_MAX)) return `an author's person is plain text of at most ${PERSON_MAX} characters, or null`;
  const p = o.place;
  if (p !== "this browser") {
    if (!p || typeof p !== "object" || Array.isArray(p) || Object.keys(p).sort().join(",") !== "fingerprint,host") return 'an author\'s place is "this browser" or {host, fingerprint}';
    const h = p as Record<string, unknown>;
    if (!plain(h.host, HOST_MAX) || typeof h.fingerprint !== "string" || !/^[0-9a-f]{8,64}$/.test(h.fingerprint)) return "an author's host is a short name and a hex fingerprint";
  }
  return null;
}

/** `a` as an author, a copy of its fields alone; null if it isn't one. */
export function authorOf(a: unknown): Author | null {
  if (authorProblem(a)) return null;
  const o = a as Author;
  return { kind: "agent", actor: o.actor, label: o.label, place: o.place === "this browser" ? "this browser" : { host: o.place.host, fingerprint: o.place.fingerprint }, person: o.person };
}

/** How the views say it (the signing note's form): "<label>, an agent in this browser, for <person>", or "<label>, an
 * agent on host <host> (<fingerprint>), for <person>". The label is the page's or host's name for the agent: never
 * said to be verified. */
export function authorText(a: Author): string {
  const where = a.place === "this browser" ? "an agent in this browser" : `an agent on host ${a.place.host} (${a.place.fingerprint.slice(0, 12)})`;
  // (the label in quotes, any quotation mark of its own made a plain apostrophe: what follows the closing quote is
  // always the place and the person, never text a label wrote to look like them)
  return `“${a.label.replace(/["“”„‟«»‹›❝❞〝〞〟＂]/g, "'")}”, ${where}, for ${a.person ?? "you"}`;
}

/** A version's line in a history list: the author's, said as the state before its change or its result; null for a
 * version with no valid author (shown as before). */
export function stepText(author: unknown, step: unknown): string | null {
  const a = authorOf(author);
  if (!a) return null;
  return step === "before" ? `before the change by ${authorText(a)}` : `changed by ${authorText(a)}`;
}

/** A version's line in a history list (S6), from the list's metas, oldest first (each {author, step}, or nothing):
 * stepText's, except a "before" with no result of the same change after it (no "after" by the same author before
 * that author's next "before": the change didn't complete, or its result's version was missed), which says so. Null
 * for a version with no valid author. Only the versions themselves are read: no field beyond author and step. */
export function versionLine(metas: ReadonlyArray<unknown>, i: number): string | null {
  const m = metas[i] as { author?: unknown; step?: unknown } | null | undefined;
  const a = authorOf(m?.author);
  if (!a) return null;
  if (m!.step !== "before") return stepText(a, m!.step);
  const who = authorText(a);
  for (let j = i + 1; j < metas.length; j++) {
    const n = metas[j] as { author?: unknown; step?: unknown } | null | undefined;
    const b = authorOf(n?.author);
    if (!b || authorText(b) !== who) continue;
    if (n!.step === "after") return stepText(a, "before");
    if (n!.step === "before") break;
  }
  return `before a change by ${who}; TimeTravel has no version of its result (it didn't complete, or its version wasn't kept)`;
}
