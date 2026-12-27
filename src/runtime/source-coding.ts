// Python source from bytes, for every reader of it: the program file, a program on stdin, an imported module, `-m`,
// compile(), exec() and eval() of bytes, ast.parse, importlib.reload, autoreload and Sage's load().
//
// The text is in the codec a coding declaration (PEP 263) names, as CPython's tokenizer reads one: a comment matching
// `coding[:=]\s*([-\w.]+)` on the first line, or on the second if the first is blank or a comment, the name passed
// through the tokenizer's get_normal_name (utf-8 and latin-1 spellings, with suffixes like -unix); else UTF-8.  What
// can't be read is a SyntaxError, never replaced by U+FFFD: an unknown codec, one Sagebrush doesn't have, a declaration
// other than UTF-8 after a UTF-8 BOM, bytes the codec can't decode, a lone surrogate it decodes them to (not UTF-8
// source), and bytes that aren't UTF-8 with none declared.
//
// CPython has two readers whose messages differ (Parser/tokenizer/file_tokenizer.c and string_tokenizer.c), `how` here:
// "file", a program file or stdin, and "string", bytes given to compile(), which is also how a module is imported.
import { T, raise, tuple } from "./object";
import { str } from "./format";
import { cpCount } from "./strpos";
import { codecOf, decodeBytes, cpythonCodec } from "./unicodecs";

export type SourceReader = "file" | "string";

const COOKIE = /^[ \t\f]*#.*?coding[:=][ \t]*([-\w.]+)/;
const BLANK_OR_COMMENT = /^[ \t\f]*(?:#|$)/;
// (valid UTF-8 exactly as CPython's; a BOM kept, which the parser skips)
const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const LOSSY = new TextDecoder("utf-8", { ignoreBOM: true });

// (a line's end from i: at its \n or \r, or the end of the bytes)
function lineEnd(b: Uint8Array, i: number): number {
  while (i < b.length && b[i] !== 10 && b[i] !== 13) i++;
  return i;
}
// (the start of the line after the one ending at j)
const nextLine = (b: Uint8Array, j: number) => (b[j] === 13 && b[j + 1] === 10 ? j + 2 : j + 1);

type Declaration = { name: string; line: number; start: number; end: number };
// The declaration in the first two lines, its line's number and extent; and the line from which CPython's file reader
// checks one line at a time (before it, the two first lines are checked as one)
function declaration(b: Uint8Array, from: number): { decl: Declaration | null; settled: number } {
  let i = from;
  for (let line = 1; line <= 2 && i < b.length; line++) {
    const j = lineEnd(b, i);
    // (as Latin-1 text: the declaration is ASCII, so a line's other bytes can't match it)
    let s = "";
    for (let k = i; k < j; k += 8192) s += String.fromCharCode(...b.subarray(k, Math.min(j, k + 8192)));
    const m = COOKIE.exec(s);
    if (m !== null) return { decl: { name: normalName(m[1]), line, start: i, end: j }, settled: line };
    if (!BLANK_OR_COMMENT.test(s)) return { decl: null, settled: line };
    i = nextLine(b, j);
  }
  return { decl: null, settled: 2 };
}

// CPython's tokenizer get_normal_name: its first 12 characters, lower case with _ as -, name utf-8 or latin-1
// (iso-8859-1) when they spell one, a suffix after - allowed; else the name as written
export function normalName(s: string): string {
  const b = s.slice(0, 12).toLowerCase().replace(/_/g, "-");
  if (b === "utf-8" || b.startsWith("utf-8-")) return "utf-8";
  for (const l of ["latin-1", "iso-8859-1", "iso-latin-1"]) if (b === l || b.startsWith(l + "-")) return "iso-8859-1";
  return s;
}

// (compile()'s errors with a line have no filename in their args; the exception's filename is there all the same, as
// CPython sets it afterwards)
const syntaxError = (msg: string, filename: string, how: SourceReader, where: any[]): never => {
  const e = T.SyntaxError(msg, tuple([how === "file" ? filename : null, ...where]));
  e.filename = filename;
  throw e;
};
// (an error of the codec itself has no line: CPython reports line 0)
const codecError = (msg: string, filename: string) => syntaxError(msg, filename, "file", [0, -1, null]);

// (\r\n and \r as \n, as CPython translates the source before it counts lines and positions)
function translated(b: Uint8Array): Uint8Array {
  const out = new Uint8Array(b.length + 1);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    if (b[i] === 13) {
      out[n++] = 10;
      if (b[i + 1] === 10) i++;
    } else out[n++] = b[i];
  }
  if (n && out[n - 1] !== 10) out[n++] = 10;
  return out.subarray(0, n);
}
function decodeMessage(b: Uint8Array, codec: string): string | null {
  try {
    decodeBytes(b, codec);
    return null;
  } catch (e: any) {
    return str(e);
  }
}

// The SyntaxError for bytes that aren't UTF-8 where UTF-8 is read, `declared` by a BOM or a declaration; null where
// CPython's file reader never looks: a file whose only line is a comment or blank
function notUtf8(b: Uint8Array, from: number, filename: string, how: SourceReader, declared: boolean, settled: number): null {
  const src = translated(b.subarray(from));
  let bad = 0;
  try {
    decodeBytes(src, "utf-8");
  } catch (e: any) {
    bad = Number(e.args[2]);
  }
  let line = 1, start = 0;
  for (let i = 0; i < bad; i++) if (src[i] === 10) line++, (start = i + 1);
  const end = lineEnd(src, start);
  if (how === "file" && settled === 2 && src.indexOf(10) === src.length - 1) return null;
  const text = LOSSY.decode(src.subarray(start, end));
  if (how === "file" && declared) {
    const at = line <= 2 && settled === 2 ? 0 : start;
    const message = `(unicode error) ${decodeMessage(src.subarray(at, end + 1), "utf-8")}`;
    // (a byte of the first line, when the second was read with it: CPython's file reader names the second line, its
    // text)
    const second = src.indexOf(10) + 1;
    if (line === 1 && settled === 2 && second > 0 && second < src.length) {
      return syntaxError(message, filename, how, [2, 0, LOSSY.decode(src.subarray(second, lineEnd(src, second))), 2, 0]);
    }
    return syntaxError(message, filename, how, [line, 0, text, line, 0]);
  }
  // (CPython's file reader names a second line after a line of code line 1, the second line's text all the same)
  if (how === "file" && settled === 1 && line === 2) line = 1;
  // (the column in characters)
  const col = cpCount(LOSSY.decode(src.subarray(start, bad))) + 1, where = how === "file" ? ` in file ${filename}` : "";
  return syntaxError(
    `Non-UTF-8 code starting with '\\x${src[bad].toString(16).padStart(2, "0")}'${where} on line ${line}, but no encoding declared; see https://peps.python.org/pep-0263/ for details`,
    filename, how, [line, col, text, line, col],
  );
}

// The source `bytes` hold, named `filename` in the SyntaxErrors
export function readSource(bytes: Uint8Array, filename: string, how: SourceReader): string {
  const nul = bytes.indexOf(0);
  if (nul >= 0 && how === "string") raise(T.SyntaxError, "source code string cannot contain null bytes");
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const from = bom ? 3 : 0;
  const { decl, settled } = declaration(bytes, from);
  if (decl !== null && bom && decl.name !== "utf-8") {
    const text = LOSSY.decode(bytes.subarray(decl.start, decl.end));
    // (the string reader's second line is measured with the \n before it)
    const n = decl.end - decl.start + (decl.line - 1);
    syntaxError(`encoding problem: ${decl.name} with BOM`, filename, how, [decl.line, 0, text, decl.line, n]);
  }
  if (decl === null || decl.name === "utf-8") {
    try {
      return UTF8.decode(bytes);
    } catch {
      // (a file is read up to a NUL, which the compiler then reports)
      const seen = nul < 0 ? bytes : bytes.subarray(0, nul);
      if (nul < 0 || decodeMessage(seen, "utf-8") !== null) notUtf8(seen, from, filename, how, bom || decl !== null, settled);
      return LOSSY.decode(bytes);
    }
  }
  const name = decl.name;
  let codec: string;
  try {
    codec = codecOf(name, "decode").name;
  } catch {
    return codecError(cpythonCodec(name) ? `encoding not supported yet: ${name}` : `unknown encoding: ${name}`, filename);
  }
  if (how === "file") {
    // (a file: the declared codec reads on from the \n that ends the declaration's line, its positions counted from
    // there; then the lines up to it are checked)
    const at = decl.end < bytes.length ? nextLine(bytes, decl.end) : bytes.length;
    const rest = at > decl.end ? decodeMessage(bytes.subarray(at - 1), codec) : null;
    if (rest !== null) codecError(rest, filename);
    const first = decodeMessage(bytes.subarray(0, at), codec);
    if (first !== null) syntaxError(`(unicode error) ${first}`, filename, how, [decl.line, 0, LOSSY.decode(bytes.subarray(decl.start, decl.end)), decl.line, 0]);
  }
  let text: string;
  try {
    text = decodeBytes(bytes, codec);
  } catch (e: any) {
    return codecError(decodeMessage(translated(bytes), codec) ?? str(e), filename);
  }
  const lone = loneSurrogate(text);
  if (lone >= 0) surrogateError(text, lone, filename, how);
  return text;
}

// The first lone surrogate's index in s, or -1
function loneSurrogate(s: string): number {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0xd800 || c >= 0xe000) continue;
    if (c < 0xdc00 && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) i++;
    else return i;
  }
  return -1;
}
// A lone surrogate the declared codec gave: CPython encodes the decoded source to UTF-8, which refuses it, the run of
// them, its position the string reader's in the whole text, the file reader's in its line, which names the line before
function surrogateError(s: string, at: number, filename: string, how: SourceReader): never {
  // (the run: each next surrogate that isn't a pair's first half)
  let end = at + 1;
  const sur = (i: number) => i < s.length && s.charCodeAt(i) >= 0xd800 && s.charCodeAt(i) < 0xe000;
  while (sur(end) && !(s.charCodeAt(end) < 0xdc00 && sur(end + 1) && s.charCodeAt(end + 1) >= 0xdc00)) end++;
  const lineStart = how === "file" ? s.lastIndexOf("\n", at - 1) + 1 : 0;
  const p = cpCount(s.slice(lineStart, at)), n = end - at;
  const what = n === 1 ? `character '\\u${s.charCodeAt(at).toString(16)}' in position ${p}` : `characters in position ${p}-${p + n - 1}`;
  const message = `'utf-8' codec can't encode ${what}: surrogates not allowed`;
  if (how !== "file") return codecError(message, filename);
  const line = s.slice(0, lineStart).split("\n").length;
  const shown = Math.max(1, line - 1);
  const before = s.split("\n")[shown - 1].replace(/\r$/, "");
  return syntaxError(`(unicode error) ${message}`, filename, how, [shown, 0, before, shown, 0]);
}
