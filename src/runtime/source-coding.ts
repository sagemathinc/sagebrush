// A source file's coding declaration (PEP 263), as CPython's tokenizer reads it: a comment matching
// `coding[:=]\s*([-\w.]+)` on the first line, or on the second if the first is blank or a comment.  A
// declaration naming UTF-8 changes nothing (null: the caller's own UTF-8 reading stands); one naming another
// codec decodes the file with it, strictly.  An unknown codec, a non-UTF-8 declaration after a UTF-8 BOM, and
// bytes the codec can't decode are SyntaxErrors, as CPython's.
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
    while (j < bytes.length && bytes[j] !== 10 && bytes[j] !== 13 && j - i < 4096) j++;
    let s = "";
    for (let k = i; k < j; k++) s += String.fromCharCode(bytes[k]);
    lines.push(s);
    while (j < bytes.length && bytes[j] !== 10 && bytes[j] !== 13) j++;
    if (bytes[j] === 13 && bytes[j + 1] === 10) j++;
    i = j + 1;
  }
  return lines;
}

// The codec a file's declaration names, or null when it has none or names UTF-8
export function sourceCoding(bytes: Uint8Array): string | null {
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const lines = firstLines(bytes, bom ? 3 : 0);
  let m = lines.length ? COOKIE.exec(lines[0]) : null;
  if (m === null && lines.length > 1 && BLANK_OR_COMMENT.test(lines[0])) m = COOKIE.exec(lines[1]);
  if (m === null) return null;
  let codec: { name: string; kind: string } | null = null;
  try {
    codec = codecOf(m[1], "decode");
  } catch {}
  if (codec === null) raise(T.SyntaxError, `unknown encoding: ${m[1]}`);
  if (codec.kind === "utf8") return null;
  if (bom) raise(T.SyntaxError, `encoding problem: ${codec.name} with BOM`);
  return codec.name;
}

// The file's text in the codec its declaration names
export function decodeSource(bytes: Uint8Array, codec: string): string {
  try {
    return decodeBytes(bytes, codec, "strict");
  } catch (e: any) {
    return raise(T.SyntaxError, String(e?.args?.[0] ?? e?.message ?? `'${codec}' codec can't decode the source`));
  }
}
