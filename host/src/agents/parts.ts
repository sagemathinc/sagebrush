// What others write reaches an agent as plain text. A message goes to Claude Code in two parts: its words, and last the host's
// own closing note (the person's local time, or that the message ends), whoever wrote it. Only a command of the person's goes
// as it is, and alone. How the pinned Claude Code (pins.json) takes that isn't documented: test-plain-words.mjs, with
// SB_REAL_CLAUDE, asks the program itself, and is to be run with each new version.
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
