// A proposal the person kept (verbs/board.ts, board.decide): the exact text that's kept, and what has become of its note
// in memory since. The person may change that note there, archive it or replace it with a newer one, so what the board says
// of the proposal is asked of memory each time, never remembered.
// (pure, as the page asks the same of its own copy: web/agents/global/board.ts)
import { DESC_MAX, type Note, oneLine } from "../memory/read.ts";
import { line, plain, spelled } from "./words.ts";

type Memory = { all(): Note[]; get(id: string): Note | undefined };
type Post = { id: string; text: string; decided?: { note?: string } };

// (some of these hide text and some only join it: a joiner stays inside an emoji or between two letters of a script that
//  needs it, and U+FE0F after an emoji; any other is written out, and so is a braille cell with no dots, which looks like
//  a space)
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\u2800]/u, PICTURE = /\p{Extended_Pictographic}/u;
const JOINS = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
const needed = (c: string, prev = "", next = "") =>
  c === "\ufe0f" ? PICTURE.test(prev) || (/^[0-9#*]$/.test(prev) && next === "\u20e3")
    : c === "\u200c" || c === "\u200d" ? (JOINS.test(prev) && JOINS.test(next)) || (c === "\u200d" && /[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f]/u.test(prev) && PICTURE.test(next))
    : false;
/** Whether the one at `i` hides, or hides text, where it's needed for nothing. */
export const hides = (cs: string[], i: number): boolean => UNSEEN.test(cs[i]) && !needed(cs[i], cs[i - 1], cs[i + 1]);
/** A proposal's text as it would be kept, which is what the person is shown over the button: every hidden character
 *  written out, and no run of blanks or of blank lines long enough to put a sentence out of sight. */
export function keepable(s: string): string {
  const cs = [...plain(s)];
  return cs.map((c, i) => (hides(cs, i) ? spelled(c) : c)).join("")
    .split("\n").map((l) => l.trimEnd().replace(/[\p{Zs}\t]{41,}/gu, " ")).join("\n").replace(/\n{4,}/g, "\n\n\n").trim();
}
/** A longer one is kept only in the person's own, shorter words: their decisions share one budget in every agent's
 *  standing instructions (memory/store.ts), and a long one would push their others out. */
export const KEEP_MAX = 2000;

/** The last line of a kept note, by which it's found if the thread couldn't be saved after it. */
export const FROM = (post: string, thread: string) => `(Kept from the message board: post ${post}, thread ${thread},`;
const theirs = (n: Note | undefined): n is Note => !!n && !n.untrusted && n.author.by === "person" && n.provenance === "confirmed";
/** What a proposal was kept as. now: the note that has the person's word on it today (the same, or the one that replaced
 *  it); holds: whether agents are given that one; replaced: whether it's another than the one kept here. */
export type KeptNote = { note: Note; now: Note; replaced: boolean; holds: boolean; /** what that one says, hidden characters written out */ words: string; /** other words than the proposal's */ other: boolean };
export function keptNote(memory: Memory, post: Post, thread?: string): KeptNote | undefined {
  // (by the id in the thread, which is under its MAC; else by the note's last line, which is the host's, never by a
  //  proposal's own words above it. Only ever the person's own, confirmed: never one an agent wrote that says so)
  const named = post.decided?.note === undefined ? undefined : memory.get(post.decided.note);
  const note = theirs(named) ? named : thread === undefined ? undefined : memory.all().find((n) => theirs(n) && n.body.split("\n").at(-1)!.startsWith(FROM(post.id, thread)));
  if (!note) return undefined;
  let now = note, lost = false;
  for (const been = new Set([note.id]); now.superseded_by; been.add(now.id)) {
    const next = memory.get(now.superseded_by);
    if (!next || been.has(next.id)) { lost = true; break; }
    now = next;
  }
  const words = keepable(wordsOf(now));
  return { note, now, words, other: words !== keepable(post.text), replaced: now !== note, holds: !lost && !now.archived && !now.untrusted && (now.provenance === "confirmed" || !!now.pinned) };
}
/** The one line a decision's note goes by: its first words, as memory keeps a line. The text itself is the note's body
 *  wherever this isn't it to the letter. */
export function headOf(text: string): string {
  const l = oneLine(line(text));
  if (l.length <= DESC_MAX) return l;
  let s = "";
  for (const c of l) { if (s.length + c.length > DESC_MAX - 1) break; s += c; }
  return `${s.trimEnd()}…`;
}
/** What a decision says, without the line that says where it's from: its text; its one line where it has no other; both
 *  where the line isn't the text's own (the person changed one of the two), as agents are given both. */
export const wordsOf = (n: Note) => {
  const said = n.body.replace(/(^|\n)\(Kept from the message board: post [^\n]*\)$/, "").trim();
  return !said ? n.description : headOf(said) === n.description ? said : `${n.description}\n\n${said}`;
};
