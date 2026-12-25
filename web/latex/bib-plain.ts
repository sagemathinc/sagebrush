// BibTeX's plain style for the preview, from SPEC.md §3 and the clean-room corpus.
// bib.ts reads the database and selects entries. This module formats the .bbl.

export type Entry = { type: string; key: string; fields: Map<string, string> };
export type Name = { first: string; von: string; last: string; jr: string };

/** Predefined strings (SPEC.md §3.3, months and journals). */
export const PLAIN_MACROS: [string, string][] = [
  ["jan", "January"],
  ["feb", "February"],
  ["mar", "March"],
  ["apr", "April"],
  ["may", "May"],
  ["jun", "June"],
  ["jul", "July"],
  ["aug", "August"],
  ["sep", "September"],
  ["oct", "October"],
  ["nov", "November"],
  ["dec", "December"],
  ["acmcs", "ACM Computing Surveys"],
  ["acta", "Acta Informatica"],
  ["cacm", "Communications of the ACM"],
  ["ibmjrd", "IBM Journal of Research and Development"],
  ["ibmsj", "IBM Systems Journal"],
  ["ieeese", "IEEE Transactions on Software Engineering"],
  ["ieeetc", "IEEE Transactions on Computers"],
  ["ieeetcad", "IEEE Transactions on Computer-Aided Design of Integrated Circuits"],
  ["ipl", "Information Processing Letters"],
  ["jacm", "Journal of the ACM"],
  ["jcss", "Journal of Computer and System Sciences"],
  ["scp", "Science of Computer Programming"],
  ["sicomp", "SIAM Journal on Computing"],
  ["tcs", "Theoretical Computer Science"],
  ["tocs", "ACM Transactions on Computer Systems"],
  ["tods", "ACM Transactions on Database Systems"],
  ["tog", "ACM Transactions on Graphics"],
  ["toms", "ACM Transactions on Mathematical Software"],
  ["toois", "ACM Transactions on Office Information Systems"],
  ["toplas", "ACM Transactions on Programming Languages and Systems"],
];

const asciiLower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const utf8Width = (code: number) => code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
const withoutArticle = (s: string) => s.replace(/^(?:A|An|The) /, "");
const atTopLevel = (s: string, separator: RegExp) => {
  const parts: string[] = [];
  let depth = 0, start = 0;
  // Include braces as tokens so each character is visited once, even in nested groups.
  const tokens = new RegExp(`[{}]|(?:${separator.source})`, "gi");
  for (const match of s.matchAll(tokens)) {
    if (match[0] === "{") depth++;
    else if (match[0] === "}") depth = Math.max(0, depth - 1);
    else if (!depth) {
      parts.push(s.slice(start, match.index).trim());
      start = match.index + match[0].length;
    }
  }
  parts.push(s.slice(start).trim());
  return parts;
};

type NameWord = { text: string; after: string; lower: boolean; width: number };
type NameWords = { first: NameWord[]; von: NameWord[]; last: NameWord[]; jr: NameWord[] };

function nameWords(s: string): NameWord[] {
  const words: NameWord[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "{") depth++;
    else if (c === "}") depth = Math.max(0, depth - 1);
    else if (!depth && /[\s~-]/.test(c)) {
      const end = i;
      while (i + 1 < s.length && /[\s~-]/.test(s[i + 1])) i++;
      if (end > start) words.push(nameWord(s.slice(start, end), s.slice(end, i + 1)));
      start = i + 1;
    }
  }
  if (start < s.length) words.push(nameWord(s.slice(start), ""));
  return words;
}

const specialLetters = /^(?:i|j|oe|OE|ae|AE|aa|AA|o|O|l|L|ss)$/;

// For ties (SPEC.md §3.4, name-forms), an ordinary brace counts toward the length
// and a TeX accent group counts as one character. Only the latter can supply von case.
function nameWord(text: string, separator: string): NameWord {
  let depth = 0, width = 0, special = false;
  let firstLetter = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") {
      if (!depth && text[i + 1] === "\\") {
        special = true;
        width++;
        const command = /^[A-Za-z]+/.exec(text.slice(i + 2));
        if (!firstLetter && command && specialLetters.test(command[0])) firstLetter = command[0][0];
        i += command ? 1 + command[0].length : 2;
      } else if (!special) width++;
      depth++;
    } else if (c === "}") {
      if (!special) width++;
      depth = Math.max(0, depth - 1);
      if (!depth) special = false;
    } else {
      const code = text.codePointAt(i)!;
      if (!special) width += utf8Width(code);
      if (!firstLetter && (!depth || special) && /[A-Za-z]/.test(c)) firstLetter = c;
      if (code >= 0x10000) i++;
    }
  }
  const after = separator[0] === "-" || separator[0] === "~" ? separator[0] : " ";
  return { text, after, lower: /[a-z]/.test(firstLetter), width };
}

// SPEC.md §3.4, names-and-fields and name-forms: lowercase words determine the von part.
// With commas the first part is explicit, and the remaining leading words belong to von or last.
function splitName(name: string): NameWords {
  const parts = atTopLevel(name, /,/);
  // A trailing comma is a BibTeX diagnostic. Its .bbl uses the remaining name parts.
  while (parts.length > 1 && /^[\s~-]*$/.test(parts.at(-1)!)) parts.pop();
  const [head, middle] = parts;
  const words = nameWords(head);
  let firstLower = -1, lastLower = -1;
  for (let i = 0; i < words.length - 1; i++) {
    if (!words[i].lower) continue;
    if (firstLower < 0) firstLower = i;
    lastLower = i;
  }
  // Without a von word, the final hyphenated group stays together as the surname.
  let lastStart = Math.max(0, words.length - 1);
  while (lastStart > 0 && words[lastStart - 1].after === "-") lastStart--;
  const vonStart = middle === undefined ? (firstLower < 0 ? lastStart : firstLower) : 0;
  const vonEnd = lastLower < 0 ? vonStart : lastLower + 1;
  const hasSuffix = parts.length > 2;
  return {
    first: middle === undefined ? words.slice(0, vonStart) : nameWords(hasSuffix ? parts.slice(2).join(" ") : middle),
    von: words.slice(vonStart, vonEnd),
    last: words.slice(vonEnd),
    jr: hasSuffix ? nameWords(middle) : [],
  };
}

const looseWords = (words: NameWord[]) => words.map((word, i) =>
  word.text + (i < words.length - 1 ? word.after : "")).join("");

/** A name's parts for "First von Last", "von Last, First" and "von Last, Jr, First". */
export function nameParts(name: string): Name {
  const { first, von, last, jr } = splitName(name);
  return { first: looseWords(first), von: looseWords(von), last: looseWords(last), jr: looseWords(jr) };
}

function tiedWords(words: NameWord[], suffix = false): string {
  let width = 0;
  return words.map((word, i) => {
    if (i === words.length - 1) return word.text;
    width += word.width;
    // The Jr part ties its final pair without the initial short-word tie (name-forms).
    const tie = word.after === " " && ((!suffix && width < 3) || i === words.length - 2);
    width++;
    return word.text + (tie ? "~" : word.after);
  }).join("");
}

function displayName({ first, von, last, jr }: NameWords): string {
  const join = (part: NameWord[], rest: string) => {
    if (!part.length) return rest;
    // Recompute the separator across name parts, even at an input hyphen or tie (name-forms).
    const width = part.reduce((n, word) => n + word.width + 1, -1);
    const separator = width < 3 ? "~" : " ";
    return tiedWords(part) + (rest ? separator + rest : "");
  };
  return join(first, join(von, tiedWords(last))) + (jr.length ? ", " + tiedWords(jr, true) : "");
}

// A tie beside "and" keeps it within one name, where it can form the von part (name-forms).
const names = (s: string) => s ? atTopLevel(s, /(?<=\s)and(?=\s)/) : [];

function displayNames(list: string[]): string {
  return list.map((name, i) => {
    const last = i === list.length - 1;
    if (i === 0) return displayName(splitName(name));
    if (last && name === "others") return (i > 1 ? ", " : " ") + "et~al.";
    const separator = last ? (i > 1 ? ", and " : " and ") : ", ";
    return separator + displayName(splitName(name));
  }).join("");
}

/** Sentence case for titles (SPEC.md §3.4, names-and-fields), preserving brace groups and preview math. */
export function titleCase(s: string): string {
  return changeCase(s, "preview");
}

// In the .bbl, TeX Live case-folds unbraced math and commands, and accent groups
// such as {\'E} when they occur where a lowercase letter is expected.
function changeCase(s: string, mode: "preview" | "sentence" | "lower"): string {
  let depth = 0, math = false, colon = false, keep = mode !== "lower", foldGroup = false;
  const result: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\" && (mode === "preview" || foldGroup)) {
      let end = i + 1;
      if (/[A-Za-z]/.test(s[end] ?? "")) {
        while (/[A-Za-z]/.test(s[end] ?? "")) end++;
        end--;
      }
      const command = s.slice(i, end + 1);
      if (!depth && (command === "\\(" || command === "\\[")) math = true;
      if (!depth && (command === "\\)" || command === "\\]")) math = false;
      result.push(foldGroup && specialLetters.test(command.slice(1)) ? asciiLower(command) : command);
      i = end;
    } else {
      result.push((depth && !foldGroup) || math || keep ? c : asciiLower(c));
      if (c === "{") {
        if (!depth) foldGroup = mode !== "preview" && !keep && s[i + 1] === "\\";
        depth++;
      } else if (c === "}") {
        depth = Math.max(0, depth - 1);
        if (!depth) foldGroup = false;
      } else if (c === "$" && !depth && mode === "preview") math = !math;
    }
    if (mode !== "lower" && !depth && !math && c === ":") colon = true;
    // (BibTeX's white space only: a no-break or thin space after ":" is text, and the next word is lowered)
    else if (!depth && !math && /[ \t\r\n]/.test(c) && colon) keep = true;
    else { colon = false; keep = false; }
  }
  return result.join("");
}

// SPEC.md §3.4: alphabetical name (von, last, first, suffix), year, then title. Drop title
// articles, ignore punctuation, and read TeX accents as letters. Equal keys retain citation order.
function sortText(s: string, keepCase = false): string {
  // In a top-level TeX special-character group, retain letters and digits, expand
  // special letters, and drop other commands and spacing (sort-accents).
  let depth = 0, special = false;
  const parts: string[] = [];
  const tokens = /\\[A-Za-z]+|[{}]|[A-Za-z0-9\u0080-\u{10FFFF}]+|([\t\n\r\f\v ~-])/gu;
  for (const match of s.matchAll(tokens)) {
    const [token, separator] = match;
    if (token === "{") {
      if (!depth) special = s[match.index + 1] === "\\";
      depth++;
    } else if (token === "}") {
      if (depth) depth--;
      if (!depth) special = false;
    } else if (token.startsWith("\\")) {
      const command = token.slice(1);
      if (!special) parts.push(command);
      else if (specialLetters.test(command)) parts.push(command === "AA" || command === "aa" ? "a" : command);
    } else if (!special || !separator) {
      parts.push(token === "~" || token === "-" ? " " : token);
    }
  }
  const text = keepCase ? parts.join("") : asciiLower(parts.join(""));
  // BibTeX compares UTF-8 bytes, including when a key ends within a multibyte character.
  if (/^[\x00-\x7F]*$/.test(text)) return text;
  return Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join("");
}

// (an author-year style's: "others" after every name; and for plainnat's kind (`zz`) three authors or more
//  by the first, then the year, then the others, among the second authors as "zz")
function sortNames(s: string, year = "", style?: LabelStyle): string {
  const one = (name: string, i: number, list: string[]) => {
    // (a style's only name "others" sorts as a name; plain's as "et al")
    if ((i || !style) && i === list.length - 1 && name === "others") return style?.acm ? (style.first === "none" ? "et al" : " et al") : style?.last ? "zzzzz" : "et al";
    const { first, von, last, jr } = splitName(name);
    return sortText([style?.noVon ? looseWords(last) : space(looseWords(von), looseWords(last)), style?.first === "initials" ? initialsOf(first) : style?.first === "none" ? "" : looseWords(first), looseWords(jr)].join("  ").trim());
  };
  const list = names(s).map(one);
  if (style?.zz === "year" && list.length > 2) list[0] += "   zz" + sortText(year);
  if (style?.zz === "only" && (list.length > 2 || list[1] === "zzzzz")) list.splice(1, list.length, "zzzzz");
  return list.join("   ");
}

type Field = (name: string) => string;

const edited = (type: string, style?: LabelStyle) => type === "book" || type === "inbook" || (!!style?.acm && (type === "article" || type === "manual"));

function sortAuthor(type: string, f: Field, style?: LabelStyle): string {
  // Manuals and proceedings use the organization ahead of the key (sort-organization).
  const orgOrKey = () => {
    if (style?.acm) return f("organization") || f("key");
    // (the author-year styles sorted by title, or without it in their labels, don't use the organization)
    const org = style && (style.tie === "title" || style.org === "key") ? "" : f("organization");
    return org ? org.replace(/^The /, "") : f("key");
  };
  if (type === "proceedings") return f("editor") ? sortNames(f("editor"), f("year"), style) : sortText(orgOrKey());
  if (f("author")) return sortNames(f("author"), f("year"), style);
  if (edited(type, style) && f("editor")) return sortNames(f("editor"), f("year"), style);
  return sortText(type === "manual" ? orgOrKey() : f("key"));
}

const em = (s: string) => s ? `{\\em ${s}}` : "";
const comma = (...values: string[]) => values.filter(Boolean).join(", ");
const space = (...values: string[]) => values.filter(Boolean).join(" ");
const prefixed = (prefix: string, value: string) => value ? prefix + value : "";
const tieShort = (prefix: string, value: string) => prefix + (nameWord(value, "").width < 3 ? "~" : " ") + value;
const pageRange = (s: string) => s.replace(/(?<!-)-(?!-)/g, "--");
const pages = (s: string) => s ? tieShort(/[-,+]/.test(s) ? "pages" : "page", pageRange(s)) : "";
const punctuate = (s: string) => /[.!?]}*$/.test(s) ? s : s + ".";

// A pending separator is used only when the next nonempty field is emitted. Empty fields
// have no punctuation of their own (SPEC.md §3.4, all-types and names-and-fields).
class Item {
  private lines: string[] = [];
  private line = "";
  private separator = "";

  get startsSentence(): boolean { return !this.line || this.separator !== ", "; }

  startBlock(value: string) {
    this.block();
    this.add(value);
  }

  add(value: string) {
    if (!value) return;
    if (this.separator === "\\newblock ") {
      this.lines.push(punctuate(this.line));
      this.line = this.separator + value;
    } else if (this.separator === ". ") {
      this.line = punctuate(this.line) + " " + value;
    } else {
      this.line += this.separator + value;
    }
    this.separator = ", ";
  }

  block() { if (this.line) this.separator = "\\newblock "; }
  sentence() { if (this.separator === ", ") this.separator = ". "; }

  finish(): string {
    if (this.line) this.lines.push(punctuate(this.line));
    return this.lines.map(wrapLine).join("\n");
  }
}

// Long lines break at spaces, with two spaces of indentation (SPEC.md §3.4).
// The break needs at least three bytes before it, counting indentation
// (wrap-first-word). If no such space fits, use the next space, if any.
export function wrapLine(line: string): string {
  const lines: string[] = [];
  let start = 0;
  // BibTeX measures its output in bytes.
  let length = 0, lastSpace = -1, lengthAtSpace = 0;
  for (let i = 0; i < line.length; i++) {
    const code = line.codePointAt(i)!;
    if (line[i] === " " && length >= 3) {
      if (length > 79 && lastSpace < 0) {
        lines.push((start ? "  " : "") + line.slice(start, i));
        while (line[i + 1] === " ") i++;
        start = i + 1;
        length = 2;
        continue;
      }
      lastSpace = i;
      lengthAtSpace = length;
    }
    length += utf8Width(code);
    if (code >= 0x10000) i++;
    if (length > 79 && lastSpace >= start) {
      lines.push((start ? "  " : "") + line.slice(start, lastSpace));
      start = lastSpace + 1;
      length = length - lengthAtSpace + 1;
      lastSpace = -1;
    }
  }
  lines.push((start ? "  " : "") + line.slice(start));
  return lines.join("\n");
}

function editorCredit(s: string): string {
  const list = names(s);
  return list.length ? displayNames(list) + (list.length > 1 ? ", editors" : ", editor") : "";
}

function volume(f: Field): string {
  return f("volume") ? tieShort("volume", f("volume")) + prefixed(" of ", em(f("series"))) : "";
}

function numberAndSeries(f: Field, start: boolean): string {
  if (f("volume")) return "";
  if (!f("number")) return f("series");
  return tieShort(start ? "Number" : "number", f("number")) + prefixed(" in ", f("series"));
}

function chapterAndPages(f: Field): string {
  const chapter = f("chapter") ? tieShort(changeCase(f("type"), "lower") || "chapter", f("chapter")) : "";
  return comma(chapter, pages(f("pages")));
}

function shortNames(s: string): string {
  const list = names(s);
  return list.slice(0, 2).map((name, i) => {
    if (i === 1 && (name === "others" || list.length > 2)) return " et~al.";
    const { von, last } = splitName(name);
    return (i === 1 ? " and " : "") + displayName({ first: [], von, last, jr: [] });
  }).join("");
}

// SPEC.md §3.2, crossref-*: when the parent is listed, the child links to it. Otherwise
// the child formats its inherited fields in full. The caller selects parents and spells keys.
// (bare: an author-year style's, whose \cite prints the parent's authors itself)
function crossrefText(type: string, f: Field, cite: string, bare: boolean): string {
  const italics = (value: string) => value ? `{\\em ${value}\\/}` : "";
  if (bare && !(type.endsWith("book") && f("volume"))) return "In " + cite;
  if (type === "article") {
    const label = f("key") || italics(f("journal"));
    return prefixed("In ", label) + " " + cite;
  }
  const book = type === "book" || type === "inbook";
  // An identical author/editor field falls back to the key or title (crossref-editor-author).
  const credited = f("editor") !== f("author") ? shortNames(f("editor")) : "";
  const label = bare ? "" : credited || f("key") || italics(f(book ? "series" : "booktitle"));
  if (book && f("volume")) return tieShort("Volume", f("volume")) + " of " + (bare ? "" : label + " ") + cite;
  // Book cross-references keep "In" even when there is no label (crossref-etal).
  return (book || label ? "In " : "") + label + " " + cite;
}

// SPEC.md §§3.1, 3.4, all-types: assemble the fields in the order and blocks for each type.
function formatEntry(type: string, f: Field, cite: string, bare: boolean): string {
  const item = new Item();
  const author = displayNames(names(f("author")));
  const editors = editorCredit(f("editor"));
  const date = space(f("month"), f("year"));
  const title = f("title");
  const sentenceTitle = () => changeCase(title, "sentence");
  const note = f("note");
  const org = f("organization");
  const address = f("address");
  const publisher = f("publisher");
  const vol = volume(f);
  const edition = () => {
    const value = changeCase(f("edition"), item.startsSentence ? "sentence" : "lower");
    return value ? value + " edition" : "";
  };

  if (type === "proceedings") item.add(editors || org);
  else if (type === "book" || type === "inbook") item.add(author || editors);
  else if (type === "manual" && !author) { item.add(org); if (org) item.add(address); }
  else item.add(author);
  switch (type) {
    case "article": {
      item.startBlock(sentenceTitle());
      item.block();
      if (cite) {
        item.add(crossrefText(type, f, cite, bare));
        item.add(pages(f("pages")));
      } else {
        item.add(em(f("journal")));
        const issue = f("volume") + (f("number") ? `(${f("number")})` : "");
        const range = f("pages");
        item.add(issue ? issue + prefixed(":", pageRange(range)) : pages(range));
        item.add(date);
      }
      break;
    }
    case "book":
    case "inbook":
      item.startBlock(em(title));
      if (!cite) item.add(vol);
      if (type === "inbook") item.add(chapterAndPages(f));
      item.block();
      if (cite) item.add(crossrefText(type, f, cite, bare));
      else {
        item.add(numberAndSeries(f, item.startsSentence));
        item.sentence();
        item.add(publisher);
        item.add(address);
      }
      item.add(edition());
      item.add(date);
      break;
    case "booklet":
      item.startBlock(sentenceTitle());
      if (f("howpublished") || address) item.block();
      item.add(f("howpublished"));
      item.add(address);
      item.add(date);
      break;
    case "incollection":
    case "conference":
    case "inproceedings":
      item.startBlock(sentenceTitle());
      item.block();
      if (cite) item.add(crossrefText(type, f, cite, bare));
      else {
        if (f("booktitle")) item.add("In " + comma(editors, em(f("booktitle"))));
        item.add(vol);
        item.add(numberAndSeries(f, item.startsSentence));
      }
      item.add(type === "incollection" ? chapterAndPages(f) : pages(f("pages")));
      if (!cite) {
        if (type === "incollection") {
          item.sentence();
          item.add(publisher);
          item.add(address);
          item.add(edition());
          item.add(date);
        } else {
          if (address) { item.add(address); item.add(date); }
          if (org || publisher) item.sentence();
          item.add(org);
          item.add(publisher);
          if (!address) item.add(date);
        }
      }
      break;
    case "manual":
      item.startBlock(em(title));
      if (author || !org) {
        if (org || address) item.block();
        item.add(org);
        item.add(address);
      }
      item.add(edition());
      item.add(date);
      break;
    case "mastersthesis":
    case "phdthesis": {
      item.startBlock(type === "phdthesis" ? em(title) : sentenceTitle());
      item.block();
      const label = f("type");
      item.add(label ? changeCase(label, "sentence") : type === "phdthesis" ? "PhD thesis" : "Master's thesis");
      item.add(f("school"));
      item.add(address);
      item.add(date);
      break;
    }
    case "proceedings":
      item.startBlock(em(title));
      item.add(vol);
      item.add(numberAndSeries(f, item.startsSentence));
      if (address) { item.add(address); item.add(date); }
      if ((editors && org) || publisher) item.sentence();
      if (editors) item.add(org);
      item.add(publisher);
      if (!address) item.add(date);
      break;
    case "techreport": {
      item.startBlock(sentenceTitle());
      item.block();
      const label = f("type") || "Technical Report";
      item.add(f("number") ? tieShort(label, f("number")) : changeCase(label, "sentence"));
      item.add(f("institution"));
      item.add(address);
      item.add(date);
      break;
    }
    case "unpublished":
      item.startBlock(sentenceTitle());
      item.block();
      item.add(note);
      item.add(date);
      return item.finish();
    default:
      if (title || f("howpublished")) item.startBlock(sentenceTitle());
      if (f("howpublished")) item.block();
      item.add(f("howpublished"));
      item.add(date);
      break;
  }
  item.block();
  item.add(note);
  return item.finish();
}

// (the styles that list the entries as they are cited, not by author: each of TeX Live's that gave four entries, none of
//  whose fields is in their order, back in the order cited (its .bst run by bibtex, never read). A path before the name, or .bst after it, is as good)
const CITED = /^(?:(?:a|(?:dk|is|iran|iranlatin)-|bab|ger|jur|pl|swe)?unsrt|unsrt(?:-f[ar]|url|din|nm|nat(?:-fr)?)|babunsrt-[fl][lf]|mbunsrtdin|j?IEEEtran(?:M?N|M)?|IEEJtran|ieeetr(?:-f[ar])?|ieeepes|elsarticle-num(?:-names)?|vancouver|naturemag(?:doi)?|apsrev(?:M|4-[12])?|aipnum4-[12]|aapmrev4-2|iopart-num|quantum|spiebib|pnas2009|achemso|angew|rsc|biochem|bjnano|biolett|revcompchem|ChemCommun|ChemEurJ|InorgChem|JAmChemSoc(?:_all)?|jcc|jpc|pccp|nar|cmpj|fbs|ijqc|prtec|aiaa|aichej|asmeconf|asmejour|aunsnot|chetref|cv|imac|listbib|lion-msc|tufte|SFEE|abntex2-num|cqunumerical|gbt7714(?:-2005)?-numerical|u?gost(?:2003|2008[ln]?)|hithesis|hitsz(?:beamer|thesis)|nxuthesis-(?:bachelor|numeric)|seuthesi(?:s|x)|stb-bib-eng-n|thubeamer|thuthesis-(?:bachelor|numeric)|uestcthesis|usmeg-n)$/;
export const listsAsCited = (style: string): boolean => CITED.test(style.replace(/^.*\/|\.bst$/g, ""));

/** An author-year style. The list: as cited (`sort` false), or by authors, year and then `tie` (the citation key, the title,
 * or as cited). Its labels: "&" for "and" (`amp`), the short form with initials (`initials`). How authors sort: `first`
 * names in full, by initials or not at all; "van der" before the surname or not at all (`noVon`); "others" after
 * every name (`last`); three authors or more by the first, then the year ("year") or as "others" ("only") (`zz`). A manual's or proceedings'
 * organization, for want of names, in the label: its first three letters, whole, or the citation key's instead (`org`), a @misc's too (`misc`).
 * A key for want of names takes the year's place in the label, unless `keyYear`; `noLong`: no long author list, for \citet*;
 * `comma`: apalike's labels, "Gray, 1990", which natbib can't read without a year or a letter: then it cites every other entry by number.
 * `bareLetter`: the year's letter as it is, not in \natexlab, so natbib shows it when it cites by number too.
 * `year4`: REVTeX 4.1's and 4.2's, apalike's, chicago's and mnras's label the year by its last four letters or digits, "submitted 2004" as 2004; `noYear`: what
 * stands for no year; `rev`: "One, Two et al." for "One, Two, et al."; `three`: three authors named in full in the short form too.
 * `et`: "One, Two et al." too, and `bare`: "One, Two and Three", the long form with no comma there. `most`: with more names than that (an "others" is one)
 * the long form is the first ten and "et al." (`rev`), the first and "et al.," (`amp`), or none.
 * `cited`: the years' letters run in the order cited, whatever the list's, for the same year as written ("1999" and "c. 1999" are two, though both labels say 1999).
 * `acm`: ACM's: an article's and a manual's editors too for want of authors, "others" after a year and before every name, an organization whole.
 * `fonts`: it sets the label's names ("all"), or only "et al.", in a font, so no entry's key equals them (labelParts). */
export type LabelStyle = { sort: boolean; tie: "key" | "title" | "cite"; amp: boolean; initials: boolean; zz: false | "year" | "only"; last: boolean; first: "full" | "initials" | "none"; org: "short" | "full" | "key"; noVon?: true; misc?: true; keyYear?: true; noLong?: true; comma?: true; bareLetter?: true; year4?: true; noYear?: string; rev?: true; three?: true; et?: true; bare?: true; most?: number; cited?: true; acm?: true; fonts?: "all" | "etal" };

// The styles whose labels natbib reads as authors and a year, each in the order TeX Live's bibtex gives with it (random
// entries, compared style by style; chicago's and mnras's nearly). "&" where the style writes one.
const cites: LabelStyle = { sort: false, tie: "cite", amp: false, initials: false, zz: false, last: true, first: "full", org: "short" };
const titles: LabelStyle = { ...cites, org: "key", sort: true, tie: "title", first: "initials" };
const keys: LabelStyle = { ...cites, sort: true, tie: "key", zz: "year" };
// (the journals' own, sorted by title: "et al." with no comma before it, and with `bare` none before "and")
const journal: LabelStyle = { ...titles, et: true };
const apalike: LabelStyle = { ...titles, last: false, keyYear: true, noLong: true, comma: true, bareLetter: true, year4: true };
const STYLES: [RegExp, LabelStyle][] = [
  [/^(?:unsrtnat|unsrtnm)$/, cites],
  [/^IEEEtranM?N$/, { ...cites, misc: true }],
  [/^apsrevM?$/, { ...cites, org: "key", fonts: "all", rev: true, most: 10 }],
  [/^apsrev4-[12]$/, { ...cites, org: "key", fonts: "all", rev: true, year4: true }],
  [/^(?:aipnum4-[12]|aapmrev4-2|sornum4-2)$/, { ...cites, org: "key", fonts: "all", rev: true, year4: true, three: true, keyYear: true }],
  [/^(?:(?:upm)?plainnat|plainnm|gammas)$/, keys],
  [/^abbrvnat$/, { ...keys, first: "initials" }],
  [/^agu(?:04)?$/, { ...keys, first: "initials", org: "key", fonts: "all", et: true, most: 9 }],
  [/^agufull(?:04)?$/, { ...keys, first: "initials", org: "key", fonts: "all", et: true }],
  [/^apalike(?:-letters)?$/, apalike],
  [/^chicagoa?$/, { ...titles, last: false, org: "full", keyYear: true, bareLetter: true, year4: true }],
  [/^(?:apalike2|apalike-ejor)$/, { ...apalike, amp: true }],
  [/^authordate[1-4]$/, { ...titles, zz: "only", first: "full", amp: true, keyYear: true, noLong: true, bareLetter: true, noYear: "n.d." }],
  [/^oega$/, { ...journal, first: "full", bare: true }],
  [/^(?:agecon|cjs-rcs-en|itaxpf)$/, journal],
  [/^(?:ier|jae)$/, { ...journal, bare: true }],
  [/^(?:jss2|tandfx)$/, { ...journal, fonts: "etal" }],
  [/^(?:apecon|ecca)$/, { ...journal, bare: true, fonts: "etal" }],
  [/^regstud$/, { ...journal, bare: true, fonts: "all" }],
  [/^perception$/, { ...journal, amp: true, noYear: "????" }],
  [/^worlddev$/, { ...journal, amp: true, fonts: "etal" }],
  [/^apsrmpM?$/, { ...titles, noVon: true, fonts: "all", rev: true }],
  [/^apsrmp4-[12]$/, { ...titles, noVon: true, fonts: "all", rev: true, year4: true, noYear: "????" }],
  [/^aipauth4-[12]$/, { ...titles, noVon: true, fonts: "all", rev: true, year4: true, three: true, keyYear: true }],
  [/^ACM-Reference-Format$/, { ...titles, org: "full", keyYear: true, noLong: true, bareLetter: true, year4: true, noYear: "{[n.\\,d.]}", acm: true }],
  [/^erae$/, { ...journal, bare: true, noVon: true }],
  [/^newcastle$/, { ...journal, bare: true, noVon: true, fonts: "etal" }],
  [/^(?:cas-model2-names|elsarticle-harv)$/, { ...journal, bare: true, noVon: true, bareLetter: true }],
  [/^mnras$/, { ...journal, bare: true, most: 8, cited: true, zz: "only", first: "none", amp: true, keyYear: true, bareLetter: true, year4: true }],
  // (the journals' own, aa and apj not in TeX Live: as their journals print citations, "Castor & Klein 1975")
  [/^(?:aasjournal|aa|apj)$/, { ...titles, tie: "cite", amp: true, keyYear: true }],
  [/^aasjournalv7$/, { ...titles, tie: "cite", amp: true, keyYear: true, initials: true, noYear: "????" }],
];
export const labelStyle = (name: string): LabelStyle | undefined => STYLES.find(([re]) => re.test(name))?.[1];

// "Jean-Paul" as "J.-P.", an accent group whole.
const initialsOf = (first: NameWord[]) => first.map((w, i) => {
  const m = /^(\{\\(?:[^{}]|\{[^{}]*\})*\}|[\s\S])/u.exec(w.text.replace(/^\{(?!\\)/, ""));
  return (m ? m[1] + "." : "") + (i < first.length - 1 ? (w.after === "-" ? "-" : "~") : "");
}).join("");

// BibTeX's prefix of n characters: braces not counted, an accent group one character, a brace left open closed.
function prefix(s: string, n: number): string {
  let out = "", depth = 0;
  for (let i = 0; i < s.length && n > 0; i++) {
    const c = String.fromCodePoint(s.codePointAt(i)!);
    if (c === "{" && !depth && s[i + 1] === "\\") {
      let d = 0, j = i;
      do { if (s[j] === "{") d++; else if (s[j] === "}") d--; j++; } while (d && j < s.length);
      out += s.slice(i, j) + "}".repeat(d); i = j - 1; n--;
      continue;
    }
    out += c;
    if (c === "{") depth++;
    else if (c === "}") depth = Math.max(0, depth - 1);
    else n -= utf8Width(c.codePointAt(0)!);
    i += c.length - 1;
  }
  return out + "}".repeat(depth);
}

// A label's authors, the short form and the long (empty where it says no more), and its year: the authors, a book's or
// proceedings' editors for want of them; else the entry's key, which in most styles takes the year out of the label; else the first
// three letters of a manual's or proceedings' organization, or of the citation key. As plainnat writes them.
function labelParts(type: string, f: Field, key: string, style: LabelStyle): { short: string; long: string; year: string } {
  const author = names(f("author")), editor = names(f("editor"));
  const y = style.year4 ? new TextDecoder().decode(Uint8Array.from(sortText(f("year"), true).slice(-4), (c) => c.charCodeAt(0))).trim() : f("year"), none = f("year") && !style.acm ? "" : style.noYear ?? "", dated = y || none;
  const people = type === "proceedings" ? editor : author.length || !edited(type, style) ? author : editor;
  if (!people.length) {
    const orged = style.org !== "key" && (type === "manual" || type === "proceedings" || (style.misc && type === "misc"));
    if (f("key") && !(orged && style.org === "full" && f("organization"))) return { short: f("key"), long: "", year: style.keyYear ? dated : style.noYear ?? "" };
    const org = orged ? f("organization") : "";
    return { short: org && style.org === "full" ? org : prefix(org.replace(/^The /, "") || key, 3), long: "", year: dated };
  }
  const and = style.amp ? "\\&" : "and";
  const name = (s: string, full = false) => {
    const { first, von, last } = splitName(s);
    return (full && first.length ? initialsOf(first) + "~" : "") + displayName({ first: [], von, last, jr: [] });
  };
  const others = people.at(-1) === "others" && people.length > 1, n = people.length;
  const most = style.most && n > style.most;
  // (n names, "others" one of them; past `most` the ten first and "et al.")
  const full = (people: string[], n: number, others: boolean) => people.map((x, i) => (i === 0 ? "" : i < n - 1 ? ", " : others ? (style.rev || style.et || n < 3 ? " " : ", ") : `${style.bare || n < 3 ? "" : ","} ${and} `) + (i === n - 1 && others ? "et~al." : name(x))).join("");
  const short = style.three && n === 3 ? full(people, n, others) : name(people[0], style.initials) + (n === 1 ? "" : n > 2 || others ? " et~al." : ` ${and} ${name(people[1], style.initials)}`);
  const long = style.noLong ? "" : most ? (style.rev ? full([...people.slice(0, 10), "others"], 11, true) : style.amp ? `${name(people[0])} et~al.,` : "") : n > 2 || style.initials ? full(people, n, others) : "";
  // (such a style leaves the year out when the entry's key is the label as it stands, "Young" or "Fox and Lee", too)
  const same = f("key") === short && !style.keyYear && style.fonts !== "all" && !(style.fonts && (others || n > 2));
  return { short, long, year: same ? style.noYear ?? "" : dated };
}

/**
 * The plain-style bibliography (SPEC.md §§3.1–3.4).
 * @param chosen entries in BibTeX's reading order, including parents selected by bib.ts
 * @param all database entries by lower-case key in database order, for field inheritance
 * @param keyOf spelling of a lower-case key in the document
 * @param asCited the list in `chosen`'s order, not by author (listsAsCited), when no `style` says
 * @param style an author-year style's labels, for natbib: \\bibitem[Jones et~al.(1990)Jones, Baker, and Fox]{key}, its
 *   list's order, and a letter for each entry of the same authors and year; the entries' text stays plain's
 * @param numbers natbib cites by number: the label's authors are for \\citet, its letters dropped
 */
export function plainBbl(chosen: Entry[], all: Map<string, Entry>, keyOf: (lowerKey: string) => string, asCited = false, style?: LabelStyle, numbers = false): string {
  const listed = new Set(chosen.map(({ key }) => key.toLowerCase()));
  const position = new Map([...all.keys()].map((key, i) => [key, i]));
  const entries = chosen.map(({ key, type, fields }, at) => {
    const lowerKey = key.toLowerCase();
    const ref = fields.get("crossref")?.toLowerCase() ?? "";
    const hasParent = ref !== lowerKey && (listed.has(ref) || (position.get(ref) ?? -1) > (position.get(lowerKey) ?? -1));
    const parent = hasParent ? all.get(ref) : undefined;
    const f: Field = (name) => fields.get(name) ?? parent?.fields.get(name) ?? "";
    const cite = parent && listed.has(ref) ? `\\cite{${keyOf(ref)}}` : "";
    // A black-box BibTeX probe with 500-character keys leaves longer ties in reading order.
    const tie = !style || style.tie === "title" ? sortText(withoutArticle(f("title"))) : style.tie === "key" ? keyOf(lowerKey) : "";
    const sort = [sortAuthor(type, f, style), sortText(f("year")), tie].join("    ").slice(0, 500);
    return { key: keyOf(lowerKey), type, f, cite, sort, tie, at };
  });
  if (style ? style.sort : !asCited) entries.sort((a, b) => a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0);
  // With equal-width labels, the first one supplies the bibliography's label width.
  const widest = entries.length ? "1" + "0".repeat(String(entries.length).length - 1) : "";
  const bbl = [`\\begin{thebibliography}{${widest}}\n${style ? "\\providecommand{\\natexlab}[1]{#1}\n" : ""}\n`];
  // (the same label and year in a row, the list taken by its labels: a letter each, "2005a" and "2005b", in the label and
  //  in the entry's own year, unless natbib cites by number, which drops them (bareLetter's stay). chicago's: the same authors in full, too)
  const labels = style ? entries.map(({ type, f, key }) => labelParts(type, f, key, style)) : [];
  const id = (l: { short: string; long: string; year: string }) => l.short + "\n" + l.year + (style?.org === "full" ? "\n" + l.long : "");
  const letters = new Map<number, number>(), runs = new Map<string, number[]>();
  // (the letters of a sorted list go by the authors, ACM's by the last names alone, then the year as the label has it, cut
  //  or "n.d.", where the list goes by the whole year, then the title or key; `cited`: in the order cited)
  const by = style?.sort ? entries.map(({ type, f, tie }, i) => {
    const year = style.acm && labels[i].year === style.noYear ? "n d" : sortText(labels[i].year || f("year")), who = sortAuthor(type, f, style);
    return [...(style.acm ? [sortAuthor(type, f, { ...style, first: "none" }), year, who] : [who, year]), tie].join("    ");
  }) : [], order = labels.map((_, i) => i);
  if (style?.sort) order.sort((i, j) => (style.cited || by[i] === by[j] ? entries[i].at - entries[j].at : by[i] < by[j] ? -1 : 1));
  order.forEach((i) => {
    // (`cited`: the names as they print, in either case, and the year as written)
    const l = labels[i], group = style?.cited ? sortText(l.short, true) + "\n" + entries[i].f("year") : sortText(l.short) + "\n" + sortText(l.year), run = runs.get(group);
    if (!run || (!style?.cited && id(labels[run[0]]) !== id(l))) { runs.set(group, [i]); return; }
    if (run.length === 1) letters.set(run[0], 0);
    letters.set(i, run.push(i) - 1);
  });
  entries.forEach(({ key, type, f, cite }, i) => {
    const l = labels[i];
    let of = f, label = "";
    if (l) {
      const n = letters.get(i);
      // (by number natbib's \natexlab prints nothing: a style's bare letter is written bare there)
      const l1 = n === undefined ? "" : n < 26 ? String.fromCharCode(97 + n) : "z" + (n - 24), letter = !l1 ? "" : !numbers ? `{\\natexlab{${l1}}}` : style!.bareLetter ? l1 : "";
      if (letter) of = (name) => name === "year" ? f("year") + letter : f(name);
      label = `[${/[\[\]]/.test(l.short + l.long + l.year) ? `{${l.short}(${l.year}${letter})${l.long}}` : style?.comma && !l.year && !letter && !numbers ? l.short : `${l.short}(${l.year}${letter})${l.long}`}]`;
    }
    bbl.push(`\\bibitem${label}{${key}}\n${formatEntry(type, of, cite, !!style && !numbers)}\n\n`);
  });
  bbl.push("\\end{thebibliography}\n");
  return bbl.join("");
}
