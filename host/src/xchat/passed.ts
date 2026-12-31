// The person's signed message, passed on to an agent on another of their hosts (person_said to a name there). The first host
// sends what was signed, and what was hashed beside it; the other checks it all for itself and writes the block (word.ts):
//   - that host's own list says whose browser signed it (`whose`), never the first one. A browser the person removed counts
//     no more, whatever its clock said; one that signed out does.
//   - It must be signed for that very host: none passes on what another had.
//   - What only the first host can know (the chat's title, when it came, what the person wrote there since) is its report,
//     and the block says so.
//   - Not passed on: one that isn't signed, or has a key or a character that can't be seen in it or in its question (left
//     out, it would be another text than the signed one). In the agent's words before it: they alone are left out.
import { agentHash, questionHash, stamped } from "./signed.ts";
import { type Stamp, stampOk, type Where } from "../../../web/workspace/hostlink/signed-words.ts";
import type { Raw, Word } from "./word.ts";
import { parts, WHOLE } from "./word.ts";

type Asked = { title?: string; text: string; options?: { label: string; description?: string }[]; multiple?: boolean };
export type Passed = {
  where: Where; text: string; stamp: Stamp; asked?: Asked;
  /** the agent's words that the page had; or why they aren't here */ before?: { text: string } | { no: "key" | "long" };
  /** the first host's report */ first: { title: string; at: number; now: number; since: number; unsent?: true; beside?: true; late?: number };
};
/** its JSON, at most */
export const PASSED_MAX = 200_000;
const HIDDEN = "a key, or characters that can't be seen, which the other computer could then not check";

/** One message as it goes to another host, or why it can't. */
export function passOn(w: Word, raw: Raw | undefined): Passed | { no: string } {
  if ("no" in w) return { no: w.no };
  if (!raw || !w.sign) return { no: "the person's browser didn't sign it, so another computer can't check it for itself" };
  if (w.sign === "earlier") return { no: "it was signed for this computer under an earlier key, which another one can't check now" };
  if (w.sign === "wrong") return { no: "the signature that came with it doesn't fit" };
  if ("masked" in w.said && w.said.masked) return { no: `it has ${HIDDEN}` };
  if (w.asked && ("long" in w.asked || w.asked.masked)) return { no: `the question it answers ${"long" in w.asked ? "is too long" : `has ${HIDDEN}`}` };
  const q = raw.ask, b = w.sign.had === "after" ? w.before : undefined;
  return {
    where: raw.where, text: raw.text, stamp: raw.stamp as Stamp,
    ...(q ? { asked: { ...(q.title ? { title: q.title } : {}), text: q.text, ...(q.options ? { options: q.options.map((o) => ({ label: o.label, ...(o.description ? { description: o.description } : {}) })) } : {}), ...(q.multiple ? { multiple: true } : {}) } } : {}),
    ...(b ? { before: "long" in b ? { no: "long" as const } : b.masked ? { no: "key" as const } : { text: raw.before! } } : {}),
    first: { title: w.title, at: w.at, now: w.now, since: w.since, ...(w.unsent ? { unsent: w.unsent } : {}), ...(w.beside ? { beside: w.beside } : {}), ...(w.sign.late ? { late: w.sign.late } : {}) },
  };
}

const obj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
const only = (o: Record<string, unknown>, ...keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
const str = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max, num = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) < 8.64e15;
const askedOk = (q: unknown): q is Asked => obj(q) && only(q, "title", "text", "options", "multiple") && str(q.text, WHOLE) && (q.title === undefined || str(q.title, 1000)) && (q.multiple === undefined || q.multiple === true)
  && (q.options === undefined || (Array.isArray(q.options) && q.options.length <= 50 && q.options.every((o) => obj(o) && only(o, "label", "description") && str(o.label, 2000) && (o.description === undefined || str(o.description, 5000)))));
const passedOk = (p: unknown): p is Passed => obj(p) && only(p, "where", "text", "stamp", "asked", "before", "first") && obj(p.where) && only(p.where, "host", "hostKey", "chat", "id") && [p.where.host, p.where.hostKey].every((x) => str(x, 64))
  && typeof p.where.chat === "string" && /^[a-z2-7]{16}$/.test(p.where.chat) && typeof p.where.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(p.where.id) && str(p.text, WHOLE) && !!p.text.trim() && stampOk(p.stamp) && (p.asked === undefined || askedOk(p.asked))
  && (p.before === undefined || (obj(p.before) && ((only(p.before, "text") && str(p.before.text, WHOLE)) || (only(p.before, "no") && (p.before.no === "key" || p.before.no === "long")))))
  && obj(p.first) && only(p.first, "title", "at", "now", "since", "unsent", "beside", "late") && str(p.first.title, 1000) && [p.first.at, p.first.now, p.first.since].every(num) && [p.first.unsent, p.first.beside].every((x) => x === undefined || x === true) && (p.first.late === undefined || num(p.first.late));

/** What another host brought, checked here: the words, or why they can't be shown as the person's. `from`: that host, as this
 *  one knows it. `clean`: a text with its keys and what can't be seen left out (word.ts). */
export function takeIn(p: unknown, from: { id: string; key: string; name: string }, whose: { keys: ReadonlySet<string>; ever: ReadonlySet<string> }, clean: (s: string) => string): Word {
  const link = obj(p) && obj(p.where) && /^[a-z2-7]{16}$/.test(p.where.chat) && /^[A-Za-z0-9_-]{1,64}$/.test(p.where.id) ? `message:${p.where.chat}/${p.where.id}` : "a message", no = (why: string): Word => ({ link, no: why });
  if (!passedOk(p)) return no("what that computer sent isn't in a form this one reads");
  const { where, text, stamp, asked, before, first } = p, a = stamp.answered, same = (s: string) => clean(s) === s.replace(/\r\n?/g, "\n");
  if (where.host !== from.id || where.hostKey !== from.key) return no("it was signed for another computer than the one that sends it");
  if (!whose.keys.has(stamp.key)) return no(whose.ever.has(stamp.key) ? "the browser that signed it was removed" : "this computer doesn't know the browser that signed it as the person's");
  if (!stamped(where, text, stamp)) return no("its signature doesn't fit");
  const q = asked && { id: a.is === "question" ? a.question : "", at: 0, ...asked };
  if ((a.is === "question") !== !!q || (a.is === "question" && a.hash !== questionHash(q!))) return no("the question isn't the one that was signed");
  if ((a.is === "after") !== !!before || (a.is === "after" && "text" in before! && a.hash !== agentHash(before.text))) return no("what it answers isn't what was signed");
  const card = q && [q.title, q.text, ...(q.options ?? []).map((o) => `- ${o.label}${o.description ? `: ${o.description}` : ""}`)].filter(Boolean).join("\n");
  if (!same(text) || (card !== undefined && !same(card))) return no("it has a key, or characters that can't be seen, in it");
  const its = q && parts(text, (q.options ?? []).map((o) => o.label), q.multiple === true), b = before && "text" in before ? (clean(before.text) === before.text.replace(/\r\n?/g, "\n") ? { text: before.text } : { hidden: "key" as const }) : before && { hidden: before.no };
  return {
    link, host: from.name, title: clean(first.title), at: first.at, said: { text: clean(text) },
    sign: { pressed: stamp.pressed, signed: stamp.signed, ...(stamp.many ? { many: { n: stamp.many.n, of: stamp.many.of } } : {}), had: a.is, ...("writing" in a && a.writing ? { writing: true as const } : {}), ...(first.late ? { late: first.late } : {}) },
    ...(first.unsent ? { unsent: true as const } : {}), ...(first.beside ? { beside: true as const } : {}), ...(card !== undefined ? { asked: { text: clean(card) }, ...(its!.chose.length ? { chose: its!.chose.map(clean), own: clean(its!.own) } : {}) } : {}),
    ...(b ? ("text" in b ? { before: { text: clean(b.text), link: "" } } : { hidden: b.hidden }) : {}), now: first.now, since: first.since, later: [],
  };
}
