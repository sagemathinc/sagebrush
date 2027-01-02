// What others write reaches an agent as plain text. A message goes to Claude Code in two parts: its words, and last the host's
// own closing note (the person's local time, or that the message ends), whoever wrote it. Only a command of the person's goes
// as it is, and alone. How the pinned Claude Code (pins.json) takes that isn't documented: test-plain-words.mjs, with
// SB_REAL_CLAUDE, asks the program itself, and is to be run with each new version.
import { randomUUID } from "node:crypto";
type Part = { type: "text"; text: string };

const END = "\n\n[Sagebrush: the end of this message.]";
const NOTE = /^\[Sagebrush: [^\n@]*\]$/;

/** A message with the host's closing note: `note`, where there's one. (Added before what is given is noted, given.ts: nothing
 *  is put to it after that.) */
export const closed = (text: string, note: string) => text + (note || END);
/** …as Claude Code is given it. The parts have white space between them where they were one, so its record reads the same. */
export function inParts(text: string): Part[] {
  const at = text.lastIndexOf("\n\n"), note = text.slice(at + 2), parts = at > 0 && NOTE.test(note) ? [text.slice(0, at), note] : [text, END.trim()];
  return parts.map((t) => ({ type: "text", text: t }));
}

/** Where the person's own words stand in a text: from, to. */
export type Own = readonly (readonly [number, number])[];
/** A text that's put together of the person's words and others': theirs are marked as they go in, and where they stand is read off
 *  the whole (never looked for: another's text may hold the same words). The mark is new each time, so nobody's text has it. */
export class Marks {
  private id = `\0${randomUUID()}`;
  theirs(text: string) { return `${this.id}<${text}${this.id}>`; }
  /** The text as it is, without the marks. */
  read(marked: string): { text: string; own: Own } {
    const own: [number, number][] = []; let text = "";
    for (const [i, x] of marked.split(this.id).entries()) {
      if (!i) { text = x; continue; }
      if (x[0] === "<") own.push([text.length, text.length + x.length - 1]);
      text += x.slice(1);
    }
    return { text, own };
  }
}
const NAME = /[\p{L}\p{N}_:-]+/uy;
/** A message as Codex is given it. Where a turn begins, Codex looks in each piece of text for "$name" and hands its agent the instructions of the
 *  installed skill of that name, whoever wrote the words; and a link "[@name](plugin://…)" brings in an installed plugin. So what isn't the
 *  person's own (`own`: where theirs stands; a name that goes on past it isn't theirs) is cut behind each "$" and "[@": no sign is
 *  changed, and no piece has a name with its sign. How the pinned Codex takes that isn't documented: test-codex-skills.mjs, with
 *  SB_REAL_CODEX, asks the program itself, and is to be run with each new version. */
export function inPieces(text: string, own: Own = []): Part[] {
  const out: string[] = []; let from = 0;
  for (const m of text.matchAll(/\$|\[@/g)) {
    const at = m.index! + m[0].length;
    if (at === text.length) break;
    if (own.some(([a, b]) => m.index! >= a && at < b && (NAME.lastIndex = at, NAME.test(text), NAME.lastIndex) <= b)) continue;
    out.push(text.slice(from, at)); from = at;
  }
  return [...out, text.slice(from)].map((t) => ({ type: "text", text: t }));
}
/** …and one again, as it was: of what Codex has in several texts, those that were cut behind a sign have nothing between them. */
export const asOne = (pieces: readonly string[]): string => pieces.reduce((t, x, i) => (i ? t + (/(?:\$|\[@)$/.test(t) ? "" : "\n") + x : x), "");
