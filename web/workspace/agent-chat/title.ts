// A chat's title, from what the person said in it (no model is asked, so it works offline and with any agent): the first
// of their messages with something in it to tell the chat by. A greeting, a "test" or a picture alone names the chat only
// until a message says more. A title the person gave (Thread.named) is never replaced. The one the page gave is marked
// (Thread.made), so any other is the person's too, but the start of the first message, which is what an older page gave.
import type { Thread, UserEntry } from "./events";

export const UNTITLED = "New chat";
/** about how long a title is, and how much of a message is read */
const MAX = 48, READ = 4000;

const TAGS = "img|br|hr|p|div|span|a|b|i|u|s|em|strong|del|code|pre|kbd|sub|sup|ul|ol|li|details|summary|table|tr|td|th|h[1-6]|video|audio";
const TAG = new RegExp(`</?(?:${TAGS})(?:\\s+[\\w:-]+\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'>]+))*\\s*/?>`, "gi");
const LINK = /(!?)\[([^\[\]]*)\]\((?:<[^<>]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\)/g;
/** what an attached file's line says (web/agents/attach.ts) */
const FILE = /^(Image|File): `([^`]+)`$/;

/** A line's words, its Markdown and HTML gone; its code spans as they are. */
function plain(line: string): string {
  const { text, code } = withoutCode(line);
  return words(text).replace(/\uE000(\d+)\uE001/g, (_m, i) => code[+i].replace(/\s+/g, " ").trim()).trim();
}
/** A line with each code span put aside (`code`), so nothing in one is read as markup. */
function withoutCode(line: string): { text: string; code: string[] } {
  const s = line.replace(/[\uE000\uE001]/g, ""), runs = [...s.matchAll(/`+/g)], code: string[] = [];
  let text = "", at = 0;
  for (let i = 0; i < runs.length; i++) {
    const n = runs[i][0].length, j = runs.findIndex((r, k) => k > i && r[0].length === n);
    if (j < 0) continue;
    text += `${s.slice(at, runs[i].index)}\uE000${code.push(s.slice(runs[i].index + n, runs[j].index)) - 1}\uE001`;
    at = runs[j].index + n;
    i = j;
  }
  return { text: text + s.slice(at), code };
}
const words = (line: string) => line
  .replace(TAG, " ")
  .replace(LINK, (_m, picture: string, words: string) => (picture ? " " : words))
  .replace(/^\s*(?:(?:>|#{1,6}(?=\s)|[-*+](?=\s)|\d{1,3}[.)](?=\s)|\[[ xX]\](?=\s))\s*)+/, "")
  .replace(/<?\bhttps?:\/\/(?:www\.)?([^\s?#<>]+)[^\s<>]*>?/gi, "$1")
  // (only where Markdown has it so: never 2*3*4, snake_case_names or __init__)
  .replace(/(^|[^\w*])(\*{1,3})(?=[^\s*])([^*]*[^\s*])\2(?![\w*])/g, "$1$3")
  .replace(/(^|[^\w])(_{1,2})(?=[^\s_])([^_]*\s[^_]*[^\s_])\2(?!\w)/g, "$1$3")
  .replace(/(^|[^\w])_([^\s_]+)_(?!\w)/g, "$1$2")
  .replace(/~~(?=\S)([^~]+)~~/g, "$1")
  .replace(/\s+/g, " ").trim();

const HELLO = "(?:hi+|hello|hey+|hiya|howdy|yo|greetings|good (?:morning|afternoon|evening|day)|hola|bonjour|salut|hallo|ciao)(?: (?:there|again|claude|codex|agent|all|everyone))?";
const GREETING = new RegExp(`^${HELLO}(?:\\s*[,.!:;]+(?:\\s+|$)|\\s+[–—-]+\\s+)`, "i"), GREETED = new RegExp(`^${HELLO}(?: |$)`);
const FILLER = /^(?:(?:(?:world|test|tests|testing|ping|ok|okay|thanks|thank|you|please|yes|no|sure|cool|great|again)(?: \d{1,3})?|(?:can|could) you (?:see|hear|read) (?:this|me|it)|do you (?:see|hear) (?:this|me|it)|are you (?:there|here|ok|working|awake)|(?:is|does) (?:this|it) work(?:ing)?|how are you(?: doing)?(?: today)?|what(?: i)?s (?:up|this)|look at this|see (?:attached|this))(?: |$))*$/;
/** Whether a line says what a chat is about: not a greeting, nor words said only to see if someone is there. */
function says(line: string): boolean {
  const words = line.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  // (digits alone say something: "2+2" does, and "test 2" doesn't)
  return words.replace(/ /g, "").length > 1 && !/^\/[\w-]+$/.test(line) && !FILLER.test(words.replace(GREETED, ""));
}

/** Cut at a word, at most MAX characters. */
function cut(s: string): string {
  const all = [...s];
  if (all.length <= MAX) return s;
  const head = all.slice(0, MAX).join(""), at = head.lastIndexOf(" ");
  return `${(at > MAX / 3 ? head.slice(0, at) : all.slice(0, MAX - 1).join("")).replace(/[\s,;:.([{–—-]+$/, "")}…`;
}

/** What a message would name its chat (never empty), and whether it says what the chat is about (`says`). */
export function titleFrom(text: string): { title: string; says: boolean } {
  const lines: string[] = [], code: string[] = [], files: string[] = [];
  let fence = "";
  for (const line of text.slice(0, READ).split("\n")) {
    const f = /^\s{0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1], file = FILE.exec(line.trim());
    if (fence) { if (f && f[0] === fence[0] && f.length >= fence.length) fence = ""; else code.push(line.trim()); }
    else if (f) fence = f;
    else if (file) { if (file[1] === "File") files.push(file[2].split("/").pop()!); }
    else { const p = plain(line); if (p) lines.push(p); }
  }
  // (what follows a greeting on its line is what's said)
  const said = lines.map((l) => { const rest = l.replace(GREETING, ""); return says(rest) && says(l) ? rest : l; }).find(says) ?? code.find(says);
  return said ? { title: cut(said), says: true } : { title: cut(lines[0] ?? files[0] ?? code.find(Boolean) ?? "Picture"), says: false };
}
/** What a message named its chat before there was this file. */
const before = (text: string) => text.split("\n")[0].slice(0, MAX);

/** The person's messages, by when they were written: the order they stand in changes as one that waits is sent before
 *  another, and two tabs may have them differently for a while. */
const said = (t: Thread): UserEntry[] => (t.entries ?? []).filter((e): e is UserEntry => e.kind === "user" && !e.marker && typeof e.text === "string").sort((a, b) => (a.time ?? 0) - (b.time ?? 0) || (a.id < b.id ? -1 : 1));
/** Whether a title is one the page gave the chat: its mark says so, or it's what an older page made of the first message. */
function ours(t: Thread): boolean {
  if (t.title === UNTITLED || t.title === t.made) return true;
  const first = said(t)[0];
  return !!first && t.title === before(first.text);
}
/** Whether the person named the chat. */
export const isNamed = (t: Thread): boolean => !!t.named || !ours(t);
/** The title the chat's messages give it: the first that says what it's about, or the first message's. */
export function titleOf(t: Thread): string {
  let first: string | undefined;
  for (const e of said(t)) { const x = titleFrom(e.text); if (x.says) return x.title; first ??= x.title; }
  return first ?? UNTITLED;
}
/** Give the chat a title of the page's making. */
export function titled(t: Thread, title: string): void {
  t.title = title;
  if (title === UNTITLED) delete t.made; else t.made = title;
}
/** The chat titled by what's said in it by now, unless the person named it. */
export function retitle(t: Thread): void { if (!isNamed(t)) titled(t, titleOf(t)); }
/** The titles a message gives its chat: by what it says, and as an older page made one. */
export const titlesFrom = (text: string): string[] => [titleFrom(text).title, before(text)];
/** Every title the page may have given a chat from what's said in it: what tells a name the person gave where the title has
 *  no mark (a host's chat). */
export function madeTitles(t: Thread): string[] {
  const first = said(t)[0];
  return [UNTITLED, titleOf(t), ...(first ? titlesFrom(first.text) : [])];
}
/** A chat kept elsewhere (a host's), which has a title and no mark: the title its messages give it by now, if the one it
 *  has is only what its first message gave; else null. */
export function betterTitle(t: Thread, title: string): string | null {
  const first = said(t)[0];
  if (!first || (title !== titleFrom(first.text).title && title !== before(first.text))) return null;
  const now = titleOf(t);
  return now === title ? null : now;
}
