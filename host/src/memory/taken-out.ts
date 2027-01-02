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
const MARKS = [NOT_FOR_OTHERS, ...BEFORE], MARK = `(?:${MARKS.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, MARKED = new RegExp(MARK), ID = String.raw`\[[a-z0-9]{6,12}-[0-9a-f]{8}\]`;
const NOTE = new RegExp(String.raw`${ID} (?:(?!${ID} )[^\n])*?${MARK}`), BRIEF = new RegExp(String.raw`Brief \\*"[a-z0-9-]{1,40}\\*" \(${MARK}\)`), NAMED = new RegExp(String.raw`- (?:[a-z0-9-]{1,40} )?\(${MARK}\)`);
/** A note whose first line was cut before its mark's end: nobody can see any more whether it had one */
const CUT = new RegExp(String.raw`${ID}(?:(?!\): )[^\n]){0,400}(?:…|\.\.\.)[^\n\w]{0,10}$`), CUTS = new RegExp(CUT.source, "m");
/** What an item of a list begins with, a handoff's too; and a line that begins one with a note's name */
const ITEM = /[-*] (?:HANDOFF for you \([^)]*\): )?$/, NEXT = new RegExp(String.raw`^[^>]{0,80}?(?:[-*] )(?:HANDOFF for you \([^)]*\): )?${ID} `);
/** What read.ts says of one note below its line (render), and its text, which is quoted (Claude Code draws ▎ for the sign of a quote) */
const BELOW = /^(?:ARCHIVED\b|scope: |replaces: |source: conversation |triggers: |(?:NOT )?approved by the person\b|edited by the person |the person changed it in two browsers at once|checks \(results are |text \(quoted\):|  |\s*[>▎])/, READ = /^(?:ARCHIVED\b|scope: )/, TEXT = /^(?:  |\s*[>▎])/;
/** …behind signs or blanks that its first line hasn't: a list's number or dot, or what a program draws before an answer, stands once */
const QUOTED = /^[^\w\n]*?(?=[ \t][>▎])/;
/** …wherever on its line, where what stands before it isn't known */
const SOMEWHERE = /(?:^|[^\w])(?:ARCHIVED\b|scope: )/;
/** Colours, and what else tells a terminal how to show a text */
const COLOUR = /\x1b\[[\d;?]*[A-Za-z]/g;
/** What stands before each line of a text, as one line has it: the next has the same, with other numbers, spaces, or - for : (grep). */
function before(lead: string): RegExp {
  return new RegExp("^" + (lead.slice(0, 200).match(/\d+|[ \t]+|[AP]M\b|[^]/g) ?? []).map((x) => (/^\d/.test(x) ? String.raw`\d+` : /^[ \t]/.test(x) ? String.raw`[ \t]+` : /^[AP]M$/.test(x) ? "[AP]M" : /[:-]/.test(x) ? "[:-]" : x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join(""));
}
const FOLDED = "\u0001", bareOf = (s: string) => s.replace(/[\s│┃║]+/g, "");
const BARE_MARK = new RegExp(MARKS.map((m) => bareOf(m).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g"), BARE_HEAD = new RegExp(String.raw`${ID}(?:(?!${ID})[^)]){0,400}\((?:[^)]{0,400};)?$`);
/** A note whose first line was broken in two (a narrow screen, or a box drawn around it): made one again, with a sign after its mark. */
function joined(s: string): string {
  const bare = bareOf(s);
  if (bare.search(BARE_MARK) < 0) return s;
  // (where each of these letters stands in the text: only as far as it's asked)
  let at = 0, n = -1, out = "", from = 0;
  const place = (k: number) => { while (n < k) if (!/[\s│┃║]/.test(s[at++]!)) n++; return at - 1; };
  for (const m of bare.matchAll(BARE_MARK)) {
    const lead = bare.slice(Math.max(0, m.index - 900), m.index), h = BARE_HEAD.exec(lead);
    if (!h) continue;
    const a = place(m.index - lead.length + h.index), b = place(m.index + m[0].length - 1) + 1, one = s.slice(a, b);
    if (!/[\r\n]/.test(one) || /\n\s*\n/.test(one)) continue;
    // (the name and the mark as they're written, whatever a break did to their words)
    out += s.slice(from, a) + h[0].slice(0, h[0].indexOf("]") + 1) + " (" + MARKS.find((x) => bareOf(x) === m[0])! + FOLDED; from = b;
  }
  return out + s.slice(from);
}

/** Notes marked private taken out of a text, for somebody else to read: by the mark the host gives each, with all it says of the note
 *  below that line. Where the lines have something before them (a number, a sign, a time), the lines below have it too. Where a note's
 *  end isn't understood, all goes up to the next empty line: rather too much than too little. What an agent repeated in words of its own can't
 *  be found, nor a note's text without its first line, nor one that was marked only later. */
export function privateOut() {
  let n = 0;
  const some = (v: any): any => {
    if (typeof v === "string") return text(v);
    if (!Array.isArray(v)) return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, some(x)])) : v;
    // (a list of lines, as a notebook keeps what was printed: looked at together)
    if (v.length > 1 && v.every((x) => typeof x === "string" && !/\n[^]/.test(x))) {
      const ends = v.some((x) => x.endsWith("\n")), all = v.map((x) => x.replace(/\n$/, "")).join("\n"), left = text(all);
      return left === all ? v : left.split("\n").map((x) => (ends ? `${x}\n` : x));
    }
    return v.map(some);
  };
  /** One text, whole: an answer that was written down in pieces has to be put together first. */
  function text(s: string): string {
    const plain = (l: string) => l.replace(COLOUR, "").replace(/\r$/, "");
    if (/\n/.test(s)) s = joined(s);
    if (!IN_JSON(s) && !MARKED.test(s) && !CUTS.test(s) && !(s.includes("\x1b[") && MARKED.test(s.replace(COLOUR, "")))) return s;
    const to: string[] = [], all = s.split("\n");
    for (let i = 0; i < all.length; i++) {
      const l = all[i]!, whole = plain(l), r = l.endsWith("\r") ? "\r" : "", folded = whole.includes(FOLDED);
      const follows = (k: number) => (k < all.length ? plain(all[k]!) : null), cut = !MARKED.test(whole) && CUT.exec(whole);
      const inside = !MARKED.test(whole) && IN_JSON(whole);
      if (!inside && !MARKED.test(whole) && !(cut && SOMEWHERE.test(follows(i + 1) ?? ""))) { to.push(l); continue; }
      // (a tool's answer can be JSON, in which a line's end is written as \n)
      const at = whole.search(/[[{"]/);
      let v: unknown, json = false; if (at >= 0) try { v = JSON.parse(whole.slice(at)); json = !!v && typeof v === "object" || typeof v === "string"; } catch {}
      // (each from where it begins: what's before it on the line is somebody else's)
      const brief = BRIEF.exec(whole), named = NAMED.exec(whole), m = NOTE.exec(whole) ?? (cut || null), first = Math.min(...[brief, named, m].map((x) => x?.index ?? Infinity));
      // (words about the mark)
      if (first === Infinity) { to.push(json ? whole.slice(0, at) + JSON.stringify(some(v)) + r : l); continue; }
      const lead = whole.slice(0, first);
      if (json) to.push(whole.slice(0, at) + JSON.stringify(some(v)) + r);
      else { n++; to.push(lead + (named?.index === first ? "- " : "") + PRIVATE_OUT + r); }
      // (a brief has no end that could be seen. Named in a sentence, it has none of its text below)
      if (brief?.index === first) { if (json) continue; if (!/\w/.test(lead.replace(/^(?:[^\s:]+[:-])?\s*\d+/, "")) || SOME_APPROVED.test(follows(i + 1) ?? "")) return to.join("\n"); continue; }
      if (m?.index !== first) continue;

      // ---- the lines below it
      const empty = (k: number) => { const x = follows(k); return x === null || !x.trim() || x.trim() === lead.replace(ITEM, "").trim(); };
      // (every second line empty: then it's the line after the empty one that counts)
      const step = empty(i + 1) && !empty(i + 2) && follows(i + 2) !== null ? 2 : 1, under = follows(i + step);
      if (under === null || empty(i + step)) continue;
      const item = ITEM.exec(lead), outer = lead.replace(ITEM, ""), ways = [lead, outer, /^\s*/.exec(lead)![0], ""].map(before);
      const rest = (x: string, way: RegExp) => { const b = way.exec(x); return b ? x.slice(b[0].length) : null; };
      // (one that was read: what's before its next line says how the others begin)
      let way = ways.find((w) => READ.test(rest(under, w) ?? "")), is = BELOW, blind = false;
      if (!way) {
        // (its first line may go on for some lines; or nobody knows what's before each)
        let k = i + step; while (k < i + 12 && !empty(k) && !NEXT.test(follows(k)!) && !SOMEWHERE.test(follows(k)!)) k++;
        blind = folded || !empty(k) && SOMEWHERE.test(follows(k) ?? "") && !NEXT.test(follows(k)!);
        if (!blind) { is = TEXT; way = [...(item ? [] : [ways[0]!]), before(outer), QUOTED].find((w) => { const x = rest(under, w); return !!x?.trim() && TEXT.test(x); }); if (!way || json) continue; }
      }
      // (one in the middle of somebody's sentence that isn't read has nothing below)
      let k = i + step;
      for (; k < all.length; k += step) {
        const x = follows(k)!;
        if (blind ? empty(k) || NEXT.test(x) : !is.test(rest(x, way!) ?? "") || is === TEXT && !rest(x, way!)!.trim()) break;
        if (step === 2 && k + 1 < all.length && !empty(k + 1)) { k++; break; }
      }
      i = Math.min(k, all.length) - 1;
      if (step === 2 && i > 0 && empty(i)) i--;
    }
    return to.join("\n").replaceAll(FOLDED, "");
  }
  return { text, count: () => n };
}
/** A mark that's broken in two inside JSON, where a line's end is written as \n */
const IN_JSON = (s: string) => s.includes("\\n") && bareOf(s.replace(/\\+[nr]/g, "")).search(BARE_MARK) >= 0;
const SOME_APPROVED = /^\W*\(approved by the person /;
