// An agent's attribution on a notebook version (#21555): who made a change, an agent's label, where it ran and the
// person it works for, kept in the version's patch meta (`meta.author`, `meta.step`). The same check as the
// workspace's own author code, without dependencies. The wording is its too, but for a change with no person named: a
// project's history is read by several people, so it says none (the workspace's, the reader's own, says "for you"). Always given by the page or the host that runs the agent, never by what a model says; a
// version without a valid one reads as before.

const LABEL_MAX = 80, PERSON_MAX = 120, HOST_MAX = 64;
// (printable text only: no control or format characters (a bidi override, a zero-width joiner), so a label can't
// change how the text around it reads)
const plain = (s, max) => typeof s === "string" && s.length > 0 && s.length <= max && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s);

/** Why `a` isn't an author (null if it is): every field bounded and plain, exactly these keys. */
export function authorProblem(a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return "an author is an object";
  const o = a;
  if (Object.keys(o).sort().join(",") !== "actor,kind,label,person,place") return "an author has kind, actor, label, place and person";
  if (o.kind !== "agent") return "an author is an agent";
  if (typeof o.actor !== "string" || !/^agent:[\w.-]{1,64}$/.test(o.actor)) return "an author's actor is agent:<name>";
  if (!plain(o.label, LABEL_MAX)) return `an author's label is plain text of at most ${LABEL_MAX} characters`;
  if (o.person !== null && !plain(o.person, PERSON_MAX)) return `an author's person is plain text of at most ${PERSON_MAX} characters, or null`;
  const p = o.place;
  if (p !== "this browser" && p !== "paired") {
    if (!p || typeof p !== "object" || Array.isArray(p) || Object.keys(p).sort().join(",") !== "fingerprint,host") return 'an author\'s place is "this browser" or {host, fingerprint}';
    const h = p;
    if (!plain(h.host, HOST_MAX) || typeof h.fingerprint !== "string" || !/^[0-9a-f]{8,64}$/.test(h.fingerprint)) return "an author's host is a short name and a hex fingerprint";
  }
  return null;
}

/** `a` as an author, a copy of its fields alone; null if it isn't one. */
export function authorOf(a) {
  if (authorProblem(a)) return null;
  const o = a;
  return { kind: "agent", actor: o.actor, label: o.label, place: typeof o.place === "string" ? o.place : { host: o.place.host, fingerprint: o.place.fingerprint }, person: o.person };
}

/** How the views say it: "<label>, an agent in this browser, for <person>", or "<label>, an agent on host <host>
 * (<fingerprint>), for <person>", or "<label>, connected by a pairing code, for <person>"; no "for" when the person isn't named. The label is the page's or host's name for the agent: never said to be verified. */
export function authorText(a) {
  const where = a.place === "this browser" ? "an agent in this browser" : a.place === "paired" ? "connected by a pairing code" : `an agent on host ${a.place.host} (${a.place.fingerprint.slice(0, 12)})`;
  // (the label in quotes, any quotation mark of its own made a plain apostrophe: what follows the closing quote is
  // always the place and the person, never text a label wrote to look like them)
  return `“${a.label.replace(/["“”„‟«»‹›❝❞〝〞〟＂]/g, "'")}”, ${where}${a.person === null ? "" : `, for ${a.person}`}`;
}

/** A version's line in a history list: the author's, said as the state before its change or its result; null for a
 * version with no valid author (shown as before). */
export function stepText(author, step) {
  const a = authorOf(author);
  if (!a) return null;
  return step === "before" ? `before the change by ${authorText(a)}` : `changed by ${authorText(a)}`;
}
