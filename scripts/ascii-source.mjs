// A bundled script's text in ASCII: every other character of it becomes its \uXXXX escape.
//
// Why: V8 keeps a script with one character above U+00FF as a two-byte string, so a few thousand of them in the CLI's
// 34 MB bundle (the names' ʹ, catalog summaries, messages) made every start read, hash and hold 68 MB, for every mode:
// about 95 ms of each start.
//
// The script is parsed, as what an escape means depends on where it stands: in a string, a template and a regular
// expression a character above U+FFFF is its two surrogates' escapes, in a name \u{X}; outside of all of them a
// character is white space or in a comment. Where an escape would mean something else the build stops: in the raw text
// of a tagged template (String.raw, by whatever name), and after a backslash of its own ("\é").
import { compileFunction } from "node:vm";
import ts from "typescript-api";

const OTHER = /[^\x00-\x7f]/;
const unit = (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0");
const units = (s) => s.replace(/[^\x00-\x7f]/g, unit);
const point = (s) => s.replace(/[^\x00-\x7f]/gu, (c) => (c.length === 1 ? unit(c) : `\\u{${c.codePointAt(0).toString(16)}}`));
// (outside a token: a line terminator ends a line comment, other white space is a blank; the rest is in a comment)
const between = (s) => s.replace(/[\u2028\u2029]/g, "\n").replace(/[^\x00-\x7f]/g, (c) => (/\s/.test(c) ? " " : unit(c)));

export function asciiSource(text) {
  if (!OTHER.test(text)) return text;
  // (the embedded files' base64, 28 of the 34 MB, stands aside, in pieces, while the rest is parsed)
  const blobs = [];
  let mark = "@@0_";
  for (let i = 1; text.includes(mark); i++) mark = `@@${i}_`;
  const short = text.replace(/[A-Za-z0-9+/]{4096}/g, (b) => `${mark}${blobs.push(b) - 1}@@`);
  const bang = /^#!.*/.exec(short)?.[0].length ?? 0;
  const file = ts.createSourceFile("bundle.js", short, { languageVersion: ts.ScriptTarget.ESNext, jsDocParsingMode: ts.JSDocParsingMode.ParseNone }, false, ts.ScriptKind.JS);
  if (file.parseDiagnostics.length > 0) throw new Error(`ascii-source: the script doesn't parse: ${ts.flattenDiagnosticMessageText(file.parseDiagnostics[0].messageText, " ")}`);
  const K = ts.SyntaxKind, out = [];
  let done = 0;
  const stop = (why, at) => {
    throw new Error(`ascii-source: ${why}, near ${JSON.stringify(short.slice(Math.max(0, at - 40), at + 20))}`);
  };
  const upTo = (at) => {
    const s = short.slice(done, at);
    if (done < bang && OTHER.test(short.slice(0, bang))) stop("a character outside ASCII in the #! line", 0);
    out.push(between(s));
    done = at;
  };
  const token = (node, tagged) => {
    const start = ts.skipTrivia(short, node.pos), s = short.slice(start, node.end);
    if (!OTHER.test(s)) return;
    if (tagged) stop("a tagged template, whose raw text it reads, with a character outside ASCII", start);
    upTo(start);
    if (node.kind === K.Identifier || node.kind === K.PrivateIdentifier) out.push(point(s));
    else {
      const odd = /(?<!\\)(?:\\\\)*\\[^\x00-\x7f]/.exec(s);
      if (odd !== null) stop("a backslash before a character outside ASCII", start + odd.index);
      out.push(units(s));
    }
    done = node.end;
  };
  const walk = (node, tagged) => {
    switch (node.kind) {
      case K.Identifier: case K.PrivateIdentifier: case K.StringLiteral: case K.RegularExpressionLiteral:
        return token(node, false);
      case K.NoSubstitutionTemplateLiteral: case K.TemplateHead: case K.TemplateMiddle: case K.TemplateTail:
        return token(node, tagged);
      case K.TaggedTemplateExpression:
        walk(node.tag, false);
        return walk(node.template, true);
      case K.TemplateExpression:
        walk(node.head, tagged);
        for (const span of node.templateSpans) {
          walk(span.expression, false);
          walk(span.literal, tagged);
        }
        return;
    }
    ts.forEachChild(node, (n) => walk(n, false));
  };
  walk(file, false);
  upTo(short.length);
  const ascii = out.join("");
  // (and it is a script still)
  compileFunction(ascii.replace(/^#!.*/, ""));
  return ascii.replace(new RegExp(`${mark}(\\d+)@@`, "g"), (_, i) => blobs[i]);
}
