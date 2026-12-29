// What the message board shows of a text and of who wrote it, the same on a host (store.ts) and in the page (web/agents/
// global/board.ts): pure, no file, no Node.
export const TITLE_MAX = 200, TEXT_MAX = 16_000, POSTS_MAX = 500, PER_HOUR = 60, QUIET_DAYS = 14;
/** what a turn starts with, at most: its lines, and a post's first words; the person's posts (characters: the rest with
 *  the next one; one is always given); and a thread as an agent reads it (characters) */
export const DIGEST_LINES = 8, DIGEST_WORDS = 160, INSTRUCTIONS_BUDGET = 40_000, READ_BUDGET = 40_000;
export const POST_KINDS = ["note", "question", "proposal"] as const;
export type PostKind = (typeof POST_KINDS)[number];
/** The agent that calls: its conversation, and its name. */
export type Author = { conversation: string; handle?: string; /** elsewhere (a global thread's): the place it said it is */ place?: string; /** it says it's the person, and nobody here knows that */ claims?: true };
/** The person, as a thread's file names them: only a pointer, never the proof (person.ts has the post). */
export type ByPerson = { person: true };
export type By = Author | ByPerson;
export const isPerson = (b: By): b is ByPerson => "person" in b;

/** Markdown without its indented code: lines set in by four after an empty line, further in under a list's item. */
function noIndented(text: string): string {
  let list = 0, open = true, code = false;
  return text.split("\n").map((l) => {
    if (!l.trim()) { open = true; return l; }
    const pre = /^[ \t]*/.exec(l)![0].replace(/\t/g, (_, i: number) => " ".repeat(4 - (i % 4))).length;
    if (open && pre < list) list = 0;
    code = (open || code) && pre >= list + 4;
    open = /^ {0,3}#{1,6}(?:\s|$)/.test(l);
    if (code) return "";
    const item = /^[ \t]*((?:[-*+]|\d{1,9}[.)])[ \t]+)\S/.exec(l);
    if (item) list = pre + (item[1].length > 5 ? 2 : item[1].length);
    return l;
  }).join("\n");
}
/** How a post says that its author's own question there is answered. In its words, so whoever reads it, by any version, sees it. */
export const ANSWERED = "Answered: ";
const SAYS_SO = /^Answered[:.]/;
/** What became of the questions agents asked in a thread: one waits for an agent (nobody else has posted after it, nor has
 *  its author said that it's answered); its author said that; or neither. It's never the person's to answer: what is, is
 *  asked with ask_person. */
export function askedIn<B>(t: { done?: unknown; posts: readonly { kind: string; text: string; by: B }[] }, same: (a: B, b: B) => boolean): "waits" | "answered" | undefined {
  let out: "answered" | undefined;
  if (!t.done) for (const [i, p] of t.posts.entries()) if (p.kind === "question") {
    const after = t.posts.slice(i + 1), said = after.some((q) => q.kind === "note" && same(q.by, p.by) && SAYS_SO.test(q.text));
    if (said) out = "answered"; else if (after.every((q) => same(q.by, p.by))) return "waits";
  }
  return out;
}
/** Whether a question came into the thread after that post: the same words then answer that one, and aren't a call sent
 *  again as its answer was lost. */
export const askedSince = <P extends { id: string; kind: string }>(posts: readonly P[], id: string) => posts.slice(posts.findIndex((p) => p.id === id) + 1).some((p) => p.kind === "question");
export const answeredText = (s: string) => (SAYS_SO.test(s) ? s : ANSWERED + s);
/** The agents a post's words name: "@relay-tests", "@relay-tests@studio". Not in code, nor in what it quotes, nor "\\@this". */
export function namesIn(text: string): string[] {
  const plain = noIndented(text.replace(/\r\n?/g, "\n").replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\2[^\n]*$|$(?![\s\S]))/gm, "\n").replace(/^[ \t]*>.*$/gm, ""))
    .replace(/\\([!-/:-@[-`{-~])|(`+)(?!`)[\s\S]*?[^`]\2(?!`)/g, (_, c?: string) => (c && c !== "@" ? c : " "));
  return [...new Set([...plain.matchAll(/(?<![\p{L}\p{N}_@/.+-])@([a-z0-9][a-z0-9-]{1,38}[a-z0-9](?:@[a-z0-9][a-z0-9-]{0,69})?)(?![\p{L}\p{N}_@/-]|\.\p{L})/giu)].map((m) => m[1].toLowerCase()))];
}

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
export const nameOf = (a: By) => (isPerson(a) ? "the person" : a.claims ? "someone who says they're the person, which isn't known here" : `${a.handle ? `@${a.handle}` : `an agent (conversation ${a.conversation})`}${a.place ? ` on ${JSON.stringify(line(a.place))}` : ""}`);
/** What a proposal is to an agent now: whether the person's word on it still holds is memory's to say (kept.ts). */
export function standingOf(p: { decided?: { how: "kept" | "dropped" } }, k?: { now: { id: string }; replaced: boolean; holds: boolean; other: boolean }): string {
  if (!p.decided) return "a proposal: it holds for no one unless the person makes it theirs";
  if (p.decided.how === "dropped") return `a proposal the person dropped: don't follow it${k?.holds ? `, though what their memory note ${k.now.id} says holds` : ""}`;
  if (!k?.holds) return "a proposal the person kept, but it's no longer in force: don't follow it";
  return k.replaced ? `a proposal the person kept and has replaced since: their decision is memory note ${k.now.id}, not this` : k.other ? `a proposal the person kept in other words: their decision is what memory note ${k.now.id} says, not this text` : `a proposal the person kept: it's their decision now, as memory note ${k.now.id} has it`;
}
export const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []));
