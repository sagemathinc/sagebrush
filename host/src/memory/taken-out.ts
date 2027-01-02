// The person's notes and shared pages, as they were added to agents' messages (read.ts, added.ts, and main.ts for Codex's
// standing notes), taken out again: what an agent still has in its context can go to someone else (agentfile/context.ts).
// Each part begins with one of these words in brackets, on a line of its own (Codex's standing notes also right after what
// its host says first), and ends where the next part does or with the
// message: every text that's quoted in it has its lines marked, so none of them looks like an end.
import { NOT_FOR_OTHERS } from "./read.ts";

const BEGINS = /\[The person's standing notes from memory\b|(?:^|\n)\[(?:The person's memory:|Memory that may be relevant to this message\b|Notes from memory aren't added to messages\b|This computer's shared pages:|From the shared page )/g;
const ENDS = "\n\n---\n";
/** (Codex leaves out the middle of a long message when it compacts, and the words a part begins with may have stood there) */
const SHORTENED = /…\d+ (?:tokens|chars) truncated…/;

/** The texts of one message, in order, without them. A part can begin in one text and end in a later one. */
export function withoutNotes(texts: readonly string[], shortened = false): string[] {
  const all = texts.join(""), cuts: [number, number][] = [];
  for (const m of all.matchAll(BEGINS)) {
    const at = m.index + (m[0][0] === "\n" ? 1 : 0), end = all.indexOf(ENDS, at), last = cuts.at(-1), to = end < 0 ? all.length : end + ENDS.length;
    if (last && last[1] >= at) last[1] = Math.max(last[1], to); else cuts.push([at, to]);
  }
  // (nothing after it: then the line that set it apart goes too)
  const z = cuts.at(-1);
  if (z && z[1] === all.length && all.slice(0, z[0]).endsWith(ENDS)) z[0] -= ENDS.length;
  const gap = shortened ? SHORTENED.exec(all) : null;
  if (gap) cuts.push([gap.index + gap[0].length, all.length]);
  // (a part can begin after the gap: in order, or what's between the two would stay)
  cuts.sort((p, q) => p[0] - q[0]);
  let from = 0;
  return texts.map((t) => {
    const a = from, b = (from += t.length);
    let out = "", at = a;
    for (const [x, y] of cuts) { if (y <= at || x >= b) continue; if (x > at) out += all.slice(at, x); at = Math.min(b, Math.max(at, y)); }
    return out + all.slice(at, b);
  });
}

/** What stands where a private note was. */
export const PRIVATE_OUT = "[note not for other people]";
/** The mark's words in chats from before those of now (read.ts), all that a host ever wrote: with a note, and in the list of them, up to
 *  0.1.37 ("this host") and from 0.1.38 on ("this computer"). Words that change are added here. */
const BEFORE = ["computer", "host"].flatMap((it) => [`PRIVATE: never quote it in a PR, commit, issue or anything that leaves this ${it}`, `PRIVATE: never quote it in anything that leaves this ${it}`]);
// (read.ts: line and index begin a note so. A brief, a line that names one, and a line about the person have the mark before their words)
const MARK = `(?:${[NOT_FOR_OTHERS, ...BEFORE].map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, MARKED = new RegExp(MARK), ID = String.raw`\[[a-z0-9]{6,12}-[0-9a-f]{8}\] `;
const NOTE = new RegExp(String.raw`${ID}(?:(?!${ID})[^\n])*?${MARK}`), BRIEF = new RegExp(String.raw`Brief \\*"[a-z0-9-]{1,40}\\*" \(${MARK}\)`), NAMED = new RegExp(String.raw`- (?:[a-z0-9-]{1,40} )?\(${MARK}\)`);
/** What an item of a list begins with, a handoff's too */
const ITEM = /^(\s*)[-*] (?:HANDOFF for you \([^)]*\): )?$/;
/** What a program that shows lines puts before each: its number, or the file and the number; or a sign that it's quoted, or new in a file */
const SHOWN = /^(?:(?:[^\s:]+[:-])?\s*\d+[\t→:|-]|\s{0,3}(?:> ?)+|\+)/;
/** What read.ts says of one note below its line (render) */
const BELOW = /^(?:ARCHIVED$|scope: |replaces: |source: conversation |triggers: |(?:NOT )?approved by the person$|edited by the person |the person changed it in two browsers at once|checks \(results are |text \(quoted\):$|  )/, READ = /^\s*(?:ARCHIVED$|scope: )/;
/** Notes marked private taken out of a text, for somebody else to read: by the mark the host gives each, with all it says of the note
 *  below that line. What an agent repeated in words of its own can't be found, nor a note whose marked line was cut, nor one that was
 *  marked only later. */
export function privateOut() {
  let n = 0;
  const some = (v: any): any => (typeof v === "string" ? text(v) : Array.isArray(v) ? v.map(some) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, some(x)])) : v);
  /** One text, whole: an answer that was written down in pieces has to be put together first. */
  function text(s: string): string {
    if (!MARKED.test(s)) return s;
    const to: string[] = [];
    const all = s.split("\n"), bare = (l: string) => l.replace(/\r$/, "");
    let under: { shown: boolean; is: RegExp } | null = null;
    for (const [i, l] of all.entries()) {
      const whole = bare(l), r = l.slice(whole.length);
      if (under) { const x = under.shown ? whole.replace(SHOWN, "") : whole; if (under.is.test(x)) continue; under = null; }
      if (!MARKED.test(whole)) { to.push(l); continue; }
      // (a tool's answer can be JSON, in which a line's end is written as \n)
      const at = whole.search(/[[{"]/);
      let v: unknown; if (at >= 0) try { v = JSON.parse(whole.slice(at)); } catch {}
      if (v && typeof v === "object" || typeof v === "string") { to.push(whole.slice(0, at) + JSON.stringify(some(v)) + r); continue; }
      const pre = SHOWN.exec(whole)?.[0] ?? "", own = whole.slice(pre.length), next = i + 1 < all.length ? bare(all[i + 1]).replace(pre ? SHOWN : "", "") : "";
      // (each from where it begins: what's before it on the line is somebody else's)
      const brief = BRIEF.exec(own), named = NAMED.exec(own), m = NOTE.exec(own), first = Math.min(...[brief, named, m].map((x) => x?.index ?? Infinity));
      // (words about the mark)
      if (first === Infinity) { to.push(l); continue; }
      n++;
      const lead = own.slice(0, first);
      to.push(pre + lead + (named?.index === first ? "- " : "") + PRIVATE_OUT + r);
      // (a brief has no end that could be seen. Named in a sentence, it has none of its text below)
      if (brief?.index === first) { if (!lead.trim() || /^\s*\(approved by the person /.test(next)) return to.join("\n"); continue; }
      if (m?.index !== first) continue;
      // (below it in the middle of somebody's sentence nothing is the note's, unless it's one that was read)
      const item = ITEM.exec(lead);
      if (READ.test(next)) under = { shown: !!pre, is: new RegExp(`^${/^\s*/.exec(lead)![0]}${BELOW.source.slice(1)}`) };
      else if (item) under = { shown: !!pre, is: new RegExp(`^${item[1]}  \\s*\\S`) };
      else if (!lead.trim()) under = { shown: !!pre, is: new RegExp(`^${lead}${BELOW.source.slice(1)}`) };
    }
    return to.join("\n");
  }
  return { text, count: () => n };
}
