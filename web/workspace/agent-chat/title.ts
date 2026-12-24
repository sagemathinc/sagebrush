// A chat's title, from what the person said in it (no model is asked, so it works offline and with any agent): the first
// of their messages with something in it to tell the chat by. A greeting, a "test" or a picture alone names the chat only
// until a message says more. A title the person gave (Thread.named) is never replaced; one given before there was that
// mark is known by its words: it isn't what the page would have made of the chat's messages.
import type { Thread, UserEntry } from "./events";

export const UNTITLED = "New chat";
/** about how long a title is, how many of the person's messages may give it, and how much of each is read */
const MAX = 48, MESSAGES = 5, READ = 4000;

const TAGS = "img|br|hr|p|div|span|a|b|i|u|s|em|strong|del|code|pre|kbd|sub|sup|ul|ol|li|details|summary|table|tr|td|th|h[1-6]|video|audio";
const TAG = new RegExp(`</?(?:${TAGS})(?:\\s+[\\w:-]+\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'>]+))*\\s*/?>`, "gi");
const LINK = /(!?)\[([^\[\]]*)\]\((?:<[^<>]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+"[^"]*")?\)/g;
/** what an attached file's line says (web/agents/attach.ts) */
const FILE = /^(Image|File): `([^`]+)`$/;

/** A line's words, its Markdown and HTML gone. */
const plain = (line: string) => line
  .replace(TAG, " ")
  .replace(LINK, (_m, picture: string, words: string) => (picture ? " " : words))
  .replace(/^\s*(?:(?:>|#{1,6}(?=\s)|[-*+](?=\s)|\d{1,3}[.)](?=\s)|\[[ xX]\](?=\s))\s*)+/, "")
  .replace(/<?\bhttps?:\/\/(?:www\.)?([^\s?#<>]+)[^\s<>]*>?/gi, "$1")
  // (only where Markdown has it so: never 2*3*4, snake_case_names or __init__)
  .replace(/(^|[^\w*])(\*{1,3})(?=[^\s*])([^*]*[^\s*])\2(?![\w*])/g, "$1$3")
  .replace(/(^|[^\w])(_{1,2})(?=[^\s_])([^_]*\s[^_]*[^\s_])\2(?!\w)/g, "$1$3")
  .replace(/~~(?=\S)([^~]+)~~/g, "$1")
  .replace(/`+([^`]*)`+/g, "$1")
  .replace(/\s+/g, " ").trim();

const HELLO = "(?:hi+|hello|hey+|hiya|howdy|yo|greetings|good (?:morning|afternoon|evening|day)|hola|bonjour|salut|hallo|ciao)(?: (?:there|again|claude|codex|agent|all|everyone))?";
const GREETING = new RegExp(`^${HELLO}(?:\\s*[,.!:;]+(?:\\s+|$)|\\s+[–—-]+\\s+)`, "i"), GREETED = new RegExp(`^${HELLO}(?: |$)`);
const FILLER = /^(?:(?:world|test|tests|testing|ping|ok|okay|thanks|thank|you|please|yes|no|sure|cool|great|again|\d{1,3}|(?:can|could) you (?:see|hear|read) (?:this|me|it)|do you (?:see|hear) (?:this|me|it)|are you (?:there|here|ok|working|awake)|(?:is|does) (?:this|it) work(?:ing)?|how are you(?: doing)?(?: today)?|what(?: i)?s (?:up|this)|look at this|see (?:attached|this))(?: |$))*$/;
/** Whether a line says what a chat is about: not a greeting, nor words said only to see if someone is there. */
function says(line: string): boolean {
  const words = line.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  return words.replace(/ /g, "").length > 1 && !/^\/[\w-]+$/.test(line) && !FILLER.test(words.replace(GREETED, ""));
}

/** Cut at a word, at most MAX characters. */
function cut(s: string): string {
  const all = [...s];
  if (all.length <= MAX) return s;
  const head = all.slice(0, MAX).join(""), at = head.lastIndexOf(" ");
  return `${(at > MAX / 2 ? head.slice(0, at) : all.slice(0, MAX - 1).join("")).replace(/[\s,;:.([{–—-]+$/, "")}…`;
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

/** The person's first messages. */
function first(t: Thread): UserEntry[] {
  const out: UserEntry[] = [];
  for (const e of t.entries ?? []) if (e.kind === "user" && !e.marker && typeof e.text === "string" && out.push(e) === MESSAGES) break;
  return out;
}
/** Whether the person named the chat: said so by its mark, or by a title that isn't of the page's making. */
export function isNamed(t: Thread): boolean {
  if (t.named) return true;
  if (t.title === UNTITLED) return false;
  const said = first(t);
  return !(said.length && before(said[0].text) === t.title) && !said.some((e) => titleFrom(e.text).title === t.title);
}
/** The title the chat's messages give it. */
export function titleOf(t: Thread): string {
  const all = first(t).map((e) => titleFrom(e.text));
  return (all.find((x) => x.says) ?? all[0])?.title ?? UNTITLED;
}
/** The chat titled by what's said in it by now, unless the person named it. */
export function retitle(t: Thread): void { if (!isNamed(t)) t.title = titleOf(t); }
