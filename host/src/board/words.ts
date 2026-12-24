// What the message board shows of a text and of who wrote it, the same on a host (store.ts) and in the page (web/agents/
// global/board.ts): pure, no file, no Node.
export const POST_KINDS = ["note", "question", "proposal"] as const;
export type PostKind = (typeof POST_KINDS)[number];
/** The agent that calls: its conversation, and its handle if the person gave it one. */
export type Author = { conversation: string; handle?: string; /** elsewhere (a global thread's): the place it said it is */ place?: string; /** it says it's the person, and nobody here knows that */ claims?: true };
/** The person, as a thread's file names them: only a pointer, never the proof (person.ts has the post). */
export type ByPerson = { person: true };
export type By = Author | ByPerson;
export const isPerson = (b: By): b is ByPerson => "person" in b;

// (a control or direction character is written out, so none can hide or reorder what's read; the two joiners that
//  emoji and some scripts need are left)
const HIDDEN = /[\p{Cc}\p{Zl}\p{Zp}]|(?![\u200c\u200d])\p{Cf}/gu;
/** a character, written out */
export const spelled = (c: string) => `<U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`;
const spell = (s: string) => s.replace(HIDDEN, spelled);
/** Text on one line: line ends and tabs are spaces, any other hidden character is written out. */
export const line = (s: string) => spell(s.replace(/[\t\n\r\v\f\u0085\u2028\u2029]+/g, " ")).replace(/ +/g, " ").trim();
/** Text as it is, but for hidden characters, which are written out (tabs and line ends stay). */
export const plain = (s: string) => s.split(/\r\n|[\n\r\u0085\u2028\u2029\v\f]/).map((l) => l.split("\t").map(spell).join("\t")).join("\n");
/** Text as quoted lines: split at every line end there is, so none of it can start a line of its own. */
export const quoted = (s: string, pre = "  > ") => s.split(/\r\n|[\n\r\u0085\u2028\u2029\v\f]/).map((l) => pre + spell(l.replace(/\t/g, "    "))).join("\n");
export const cut = (s: string, n: number) => { const c = [...s]; return c.length <= n ? s : `${c.slice(0, n - 1).join("")}…`; };
export const nameOf = (a: By) => (isPerson(a) ? "the person" : a.claims ? "someone who says they're the person, which isn't known here" : `${a.handle ? `@${a.handle}` : `an agent with no handle (conversation ${a.conversation})`}${a.place ? ` on ${JSON.stringify(line(a.place))}` : ""}`);
export const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []));
