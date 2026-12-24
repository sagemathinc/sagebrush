// PYTHONIOENCODING for a program the CLI runs: "encoding", "encoding:errors" or ":errors" for sys.stdin, sys.stdout and
// sys.stderr, as CPython reads it (Python/initconfig.c, config_init_stdio_encoding): an encoding without a handler is
// strict, a handler without an encoding is UTF-8's, stderr's handler stays backslashreplace, and an unknown encoding
// ends the run before the program.  Unset or empty, the streams keep the runtime's own UTF-8 (src/runtime/builtins.ts),
// and none of this is used.
import { T, PyBytes } from "./object";
import { stdin, stdout, stderr, StdStream, type StreamCodec } from "./builtins";
import { codecOf, cpythonCodec, decodeBytes, encodeStr, incompleteTail, type Codec } from "./unicodecs";

/** Whether a descriptor is at its file's beginning, or null for one with no position (a pipe, a terminal): the host's to
 * say, src/cli.ts */
export type AtStart = (fd: number) => boolean | null;

class TextCodec implements StreamCodec {
  encoding: string;
  // (the next write is the stream's first, which carries the codec's BOM)
  private bom: boolean;
  // (not private: the ArrayBuffer check reads it from the class type, which hides private members)
  pending = new Uint8Array(0);
  // (the codec's name once a BOM is written or read: its own, in the byte order that BOM says)
  private plain: string;
  constructor(private codec: Codec, public errors: string, fd: number, atStart: AtStart) {
    // (codecs.lookup's name, which CPython's streams give)
    this.encoding = codec.kind === "latin1" ? "iso8859-1" : codec.name;
    this.plain = !codec.bom ? codec.name : codec.kind === "utf8" ? "utf-8" : `${codec.name}-le`;
    // (a stream with no position: CPython's TextIOWrapper then writes UTF-16 and UTF-32 with no BOM, and utf-8-sig's)
    this.bom = codec.bom && (fd === 0 || (atStart(fd) ?? codec.kind === "utf8"));
  }
  encode(s: string): Uint8Array {
    const name = this.bom ? this.codec.name : this.plain;
    this.bom = false;
    const b = encodeStr(s, name, this.errors);
    return b.a.subarray(0, b.n);
  }
  // As CPython's incremental decoders: a character's first bytes at the end of a read wait for the next one
  decode(bytes: Uint8Array, final: boolean): string {
    let b = bytes;
    if (this.pending.length) {
      b = new Uint8Array(this.pending.length + bytes.length);
      b.set(this.pending);
      b.set(bytes, this.pending.length);
    }
    let name = this.plain;
    if (this.bom) {
      const wide = this.codec.kind !== "utf8", need = this.codec.kind === "utf32" ? 4 : wide ? 2 : 3;
      // (utf-8-sig waits while what came could still be a BOM, and gives nothing for one cut short by the end)
      if (b.length < need && (wide ? !final : b.every((x, i) => x === [0xef, 0xbb, 0xbf][i]))) return (this.pending = b.slice()), "";
      if (wide && b.length >= need) {
        const at = need === 4 && b[0] === 0 ? 2 : 0;
        const le = b[at] === 0xff && b[at + 1] === 0xfe && at === 0 && (need === 2 || (b[2] === 0 && b[3] === 0));
        const be = b[at] === 0xfe && b[at + 1] === 0xff && (need === 2 || (at === 2 && b[1] === 0));
        if (!le && !be) {
          // (its own errors come first, as CPython decodes before it looks for the BOM)
          decodeBytes(b.subarray(0, b.length - (final ? 0 : incompleteTail(b, this.plain, this.errors))), this.plain, this.errors);
          throw T.UnicodeDecodeError(this.codec.name, new PyBytes(b.slice()), 0, need, "Stream does not start with BOM");
        }
        // (decoded with its BOM, which an error's position counts)
        this.plain = `${this.codec.name}-${le ? "le" : "be"}`;
        name = this.codec.name;
      } else if (!wide && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
    }
    const n = b.length - (final ? 0 : incompleteTail(b, this.plain, this.errors));
    const s = decodeBytes(b.subarray(0, n), name, this.errors);
    this.pending = b.slice(n);
    if (b.length) this.bom = false;
    return s;
  }
}

/** The streams given what `spec`, PYTHONIOENCODING's value, says; or why they can't be, for the run to end with. */
export function setStdioEncoding(spec: string | undefined, atStart: AtStart): string | null {
  if (!spec) return null;
  const colon = spec.indexOf(":");
  const name = colon < 0 ? spec : spec.slice(0, colon);
  const errors = (colon < 0 ? "" : spec.slice(colon + 1)) || (name ? "strict" : "");
  if (!errors) return null;
  let codec: Codec;
  try {
    codec = codecOf(name || "utf-8", "encode");
  } catch {
    return `${cpythonCodec(name) ? "encoding not supported yet" : "unknown encoding"}: ${name}`;
  }
  for (const s of [stdin, stdout, stderr] as StdStream[]) s.codec = new TextCodec(codec, s.fd === 2 ? "backslashreplace" : errors, s.fd, atStart);
  return null;
}
