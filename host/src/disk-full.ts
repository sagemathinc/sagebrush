// What a refusal says that comes of a full disk: one sentence, the same for a person's page and for an agent's tool, with what still works.
// (An agent at work can: its turn goes on, and its shell removes files. A terminal in the page needs no room either.)
export const DISK_FULL = "The disk is full. A terminal still works, and an agent that is at work can free room.";
// (Such a text may hold whatever another program printed. So a pattern here only finds fixed words; what stands around them is looked at once, sign by sign: a pattern
//  that begins or ends with "as many as there are" is tried anew from each of them, and a long run of spaces would keep the whole host waiting)
const CODE = "ENOSPC", SAYS = ": no space left on device", WORDS = /\bthe disk is full\b/gi, SHARE = "share of ";
const gap = (c: string) => c.trim() === "", letter = (c: string) => /^\w$/.test(c);
/** Where the last of the words for a full disk begin and end; null: none are there */
function last(text: string): { from: number; to: number } | null {
  let at: { from: number; to: number } | null = null;
  for (const m of text.matchAll(WORDS)) if (text.slice(Math.max(0, m.index - SHARE.length), m.index) !== SHARE) at = { from: m.index, to: m.index + m[0].length };
  const from = text.lastIndexOf(CODE); if (from < 0 || (at && at.from > from)) return at;
  let to = from + CODE.length; if (text.startsWith(SAYS, to)) to += SAYS.length;
  // (", write": what was being done)
  if (text.startsWith(", ", to) && letter(text[to + 2] ?? "")) { to += 2; while (to < text.length && letter(text[to])) to++; }
  return { from, to };
}
/** A refusal's words with that sentence, in place of the system's own or after what it refused; any other as it is. */
export function sayFull(text: string): string {
  const at = last(text); if (!at || text.includes(DISK_FULL)) return text;
  let end = at.to; while (end < text.length && (gap(text[end]) || ".)".includes(text[end]))) end++;
  let rest = text;
  if (end === text.length) { let n = at.from; while (n > 0 && (gap(text[n - 1]) || ":;,(".includes(text[n - 1]))) n--; rest = text.slice(0, n); }
  rest = rest.trim();
  return rest ? `${rest}${".!?".includes(rest.at(-1)!) ? "" : "."} ${DISK_FULL}` : DISK_FULL;
}
