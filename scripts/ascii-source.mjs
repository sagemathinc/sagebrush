// A bundled script's text in ASCII: every other character of it becomes its \uXXXX escape.
//
// Why: V8 keeps a script with one character above U+00FF as a two-byte string, so a few thousand of them in the CLI's
// 34 MB bundle (the names' ʹ, catalog summaries, messages) made every start read, hash and hold 68 MB, for every mode:
// about 95 ms of each start.
//
// The script is parsed (by @babel/parser), as what an escape means depends on where it stands: in a string, a template
// and a regular expression a character above U+FFFF is its two surrogates' escapes, in a name \u{X}; outside of all of
// them a character is white space or in a comment. Where an escape would mean something else the build stops: in the
// raw text of a tagged template (String.raw, by whatever name), and after a backslash of its own ("\é").
import { compileFunction } from "node:vm";
import { parse } from "@babel/parser";

const OTHER = /[^\x00-\x7f]/;
const unit = (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0");
const units = (s) => s.replace(/[^\x00-\x7f]/g, unit);
const point = (s) => s.replace(/[^\x00-\x7f]/gu, (c) => (c.length === 1 ? unit(c) : `\\u{${c.codePointAt(0).toString(16)}}`));
// (outside a token: a line terminator ends a line comment, other white space is a blank; the rest is in a comment)
const between = (s) => s.replace(/[\u2028\u2029]/g, "\n").replace(/[^\x00-\x7f]/g, (c) => (/\s/.test(c) ? " " : unit(c)));
const TEXT = new Set(["Identifier", "StringLiteral", "DirectiveLiteral", "RegExpLiteral", "TemplateElement"]);

export function asciiSource(text) {
  if (!OTHER.test(text)) return text;
  // (the embedded files' base64, 28 of the 34 MB, stands aside, in pieces, while the rest is parsed)
  const blobs = [];
  let mark = "@@0_";
  for (let i = 1; text.includes(mark); i++) mark = `@@${i}_`;
  const short = text.replace(/[A-Za-z0-9+/]{4096}/g, (b) => `${mark}${blobs.push(b) - 1}@@`);
  if (OTHER.test(/^#!.*/.exec(short)?.[0] ?? "")) throw new Error("ascii-source: a character outside ASCII in the #! line");
  let file;
  try {
    file = parse(short, { sourceType: "commonjs", attachComment: false });
  } catch (e) {
    throw new Error(`ascii-source: the script doesn't parse: ${e.message}`);
  }
  const stop = (why, at) => {
    throw new Error(`ascii-source: ${why}, near ${JSON.stringify(short.slice(Math.max(0, at - 40), at + 20))}`);
  };
  // the names and literals with such a character
  const found = [];
  const walk = (node, tagged) => {
    if (TEXT.has(node.type)) {
      const s = short.slice(node.start, node.end);
      if (!OTHER.test(s)) return;
      if (tagged) stop("a tagged template, whose raw text it reads, with a character outside ASCII", node.start);
      found.push({ node, s });
      return;
    }
    // (a tagged template's own texts are raw; what stands in its ${} is not)
    if (node.type === "TemplateLiteral") for (const q of node.quasis) walk(q, tagged);
    for (const [key, v] of Object.entries(node)) {
      if (v === null || typeof v !== "object" || key === "loc" || key === "extra" || key === "quasis") continue;
      for (const n of Array.isArray(v) ? v : [v]) if (typeof n?.type === "string") walk(n, node.type === "TaggedTemplateExpression" && key === "quasi");
    }
  };
  walk(file.program, false);
  const out = [];
  let done = 0;
  for (const { node, s } of found.sort((a, b) => a.node.start - b.node.start)) {
    if (node.start < done) continue; // ({ é }: one name, both the key and the value)
    out.push(between(short.slice(done, node.start)));
    if (node.type === "Identifier") out.push(point(s));
    else {
      const odd = /(?<!\\)(?:\\\\)*\\[^\x00-\x7f]/.exec(s);
      if (odd !== null) stop("a backslash before a character outside ASCII", node.start + odd.index);
      out.push(units(s));
    }
    done = node.end;
  }
  out.push(between(short.slice(done)));
  const ascii = out.join("");
  // (and it is a script still)
  compileFunction(ascii.replace(/^#!.*/, ""));
  return ascii.replace(new RegExp(`${mark}(\\d+)@@`, "g"), (_, i) => blobs[i]);
}
