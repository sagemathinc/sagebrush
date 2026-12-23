// A source file's coding declaration (PEP 263), as CPython's tokenizer reads it: a comment matching
// `coding[:=]\s*([-\w.]+)` on the first line, or on the second if the first is blank or a comment, the name passed
// through the tokenizer's get_normal_name (utf-8 and latin-1 spellings, with suffixes like -unix).  A declaration
// naming UTF-8 changes nothing (null: the caller's own UTF-8 reading stands); one naming another codec decodes the
// file with it, strictly.  An unknown codec, a non-UTF-8 declaration after a UTF-8 BOM, and bytes the codec can't
// decode are SyntaxErrors, as CPython's.  Source with a NUL byte is left to the compiler, which reports the NUL.
import { str } from "./format";
import { T, raise } from "./object";
import { codecOf, decodeBytes } from "./unicodecs";

const COOKIE = /^[ \t\f]*#.*?coding[:=][ \t]*([-\w.]+)/;
const BLANK_OR_COMMENT = /^[ \t\f]*(?:#|$)/;

// (the first two lines, as Latin-1 text: the declaration is ASCII, so a line's other bytes can't match it)
function firstLines(bytes: Uint8Array, start: number): string[] {
  const lines: string[] = [];
  let i = start;
  for (let n = 0; n < 2 && i < bytes.length; n++) {
    let j = i;
    while (j < bytes.length && bytes[j] !== 10 && bytes[j] !== 13) j++;
    let s = "";
    for (let k = i; k < j; k += 8192) s += String.fromCharCode(...bytes.subarray(k, Math.min(j, k + 8192)));
    lines.push(s);
    if (bytes[j] === 13 && bytes[j + 1] === 10) j++;
    i = j + 1;
  }
  return lines;
}

// CPython's tokenizer get_normal_name: its first 12 characters, lower case with _ as -, name utf-8 or latin-1
// (iso-8859-1) when they spell one, a suffix after - allowed; else the name as written
export function normalName(s: string): string {
  const b = s.slice(0, 12).toLowerCase().replace(/_/g, "-");
  if (b === "utf-8" || b.startsWith("utf-8-")) return "utf-8";
  for (const l of ["latin-1", "iso-8859-1", "iso-latin-1"]) if (b === l || b.startsWith(l + "-")) return "iso-8859-1";
  return s;
}

// The codec a file's declaration names, or null when it has none or names UTF-8
export function sourceCoding(bytes: Uint8Array): string | null {
  if (bytes.indexOf(0) >= 0) return null;
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const lines = firstLines(bytes, bom ? 3 : 0);
  let m = lines.length ? COOKIE.exec(lines[0]) : null;
  if (m === null && lines.length > 1 && BLANK_OR_COMMENT.test(lines[0])) m = COOKIE.exec(lines[1]);
  if (m === null) return null;
  const name = normalName(m[1]);
  if (bom && name !== "utf-8") raise(T.SyntaxError, `encoding problem: ${name} with BOM`);
  if (name === "utf-8") return null;
  let codec: { name: string; kind: string } | null = null;
  try {
    codec = codecOf(name, "decode");
  } catch {}
  if (codec === null) raise(T.SyntaxError, `unknown encoding: ${name}`);
  return codec.kind === "utf8" ? null : codec.name;
}

// The file's text in the codec its declaration names
export function decodeSource(bytes: Uint8Array, codec: string): string {
  try {
    return decodeBytes(bytes, codec, "strict");
  } catch (e: any) {
    return raise(T.SyntaxError, String((e?.args?.length > 1 ? str(e) : e?.args?.[0]) ?? e?.message ?? `'${codec}' codec can't decode the source`));
  }
}

// (a source file's bytes as UTF-8 when no other codec is declared: a BOM kept, as Node's "utf8" reading of a
// file keeps it; on any host, the browser's fs giving a plain Uint8Array)
const UTF8 = new TextDecoder("utf-8", { ignoreBOM: true });
// A source file's text: in the codec its declaration names, else UTF-8 (errors replaced, as the loader's reading was)
export function sourceText(bytes: Uint8Array): string {
  const codec = sourceCoding(bytes);
  return codec === null ? UTF8.decode(bytes) : decodeSource(bytes, codec);
}
