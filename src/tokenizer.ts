// _tokenize, CPython's C module under Lib/tokenize.py (Python/Python-tokenize.c, 3.14.10, ported; PSF License, see
// cdn/LICENSE-CPython.txt): TokenizerIter reads a source line by line through a readline callable and gives each token
// as (type, string, (row, col), (end row, end col), line), from the lexer the compiler itself reads Python with
// (pyparse/src/lexer.ts), with tokenize's extra tokens.
import { TokState, decodeBytes, type RawToken, E_DEDENT, E_EOF, E_LINECONT, E_TABSPACE, E_TOKEN, E_TOODEEP } from "../pyparse/src/lexer";
import * as K from "../pyparse/src/tokens.gen";
import { DONE, PyBytes, T, builtin, callObj, getattr, isinstance, raise, tuple, typeName, unbox } from "./runtime/object";
import { truth } from "./runtime/ops";
import { newBuiltinModule } from "./runtime/modules";
import { iteratorType } from "./runtime/types";

const FILENAME = "<string>";

class TokenizerIter {
  private readonly tok: TokState;
  private done = false;
  // (the line last given, kept while the tokens stay on it, and how many bytes the last token's column is ahead of its
  // characters: a long line's columns are counted once, not from its start for each token)
  private line = "";
  private lineno = 0;
  private byteDiff = 0;
  private readonly raw: RawToken = { type: 0, start: -1, end: -1, level: 0, lineno: 0, col_offset: -1, end_lineno: 0, end_col_offset: -1, metadata: null };

  constructor(readline: any, encoding: string | null, private readonly extra: boolean) {
    this.tok = new TokState("", { extra, readLine: () => nextLine(readline, encoding) });
  }

  // (the characters in the buffer's bytes from..to)
  private chars(from: number, to: number): number {
    const b = this.tok.buf;
    let n = 0;
    for (let i = from; i < to; i++) if ((b[i] & 0xc0) !== 0x80) n++;
    return n;
  }

  private fail(): never {
    const tok = this.tok, e = tok.error;
    if (e !== null) {
      tok.error = null;
      throw T.SyntaxError(e.msg, tuple([FILENAME, e.lineno, e.offset, e.text, e.end_lineno, e.end_offset]));
    }
    const size = tok.inp - tok.bufStart;
    if (tok.done === E_EOF) throw T.SyntaxError("unexpected EOF in multi-line statement", tuple([FILENAME, tok.lineno, size, "", tok.lineno, -1]));
    let type = T.SyntaxError, msg = "unknown tokenization error";
    if (tok.done === E_TOKEN) msg = "invalid token";
    else if (tok.done === E_DEDENT) (type = T.IndentationError), (msg = "unindent does not match any outer indentation level");
    else if (tok.done === E_TABSPACE) (type = T.TabError), (msg = "inconsistent use of tabs and spaces in indentation");
    else if (tok.done === E_TOODEEP) (type = T.IndentationError), (msg = "too many levels of indentation");
    else if (tok.done === E_LINECONT) msg = "unexpected character after line continuation character";
    const text = decodeBytes(tok.buf, tok.bufStart, Math.max(tok.bufStart, tok.inp - 1));
    throw type(msg, tuple([FILENAME, tok.lineno, this.chars(tok.bufStart, tok.inp - 1) + 1, text, null, null]));
  }

  $next(): any {
    const { tok, raw } = this;
    let type = tok.get(raw);
    if (type === K.ERRORTOKEN) this.fail();
    if (this.done) return DONE;
    if (type === K.ENDMARKER) this.done = true;
    let str = raw.start < 0 || raw.end < 0 ? "" : decodeBytes(tok.buf, raw.start, raw.end);
    const literal = type === K.STRING || type === K.FSTRING_MIDDLE || type === K.TSTRING_MIDDLE;
    const trailing = type === K.ENDMARKER || (type === K.DEDENT && tok.done === E_EOF);
    const lineStart = literal ? tok.multi_line_start : tok.lineStart;
    let line = "", fresh = true;
    if (!(this.extra && trailing)) {
      if (tok.lineno !== this.lineno) {
        const size = tok.inp - lineStart;
        this.line = decodeBytes(tok.buf, lineStart, tok.inp - (size >= 1 && tok.implicitNewline ? 1 : 0));
        this.byteDiff = 0;
      } else fresh = false;
      line = this.line;
    }
    let lineno = literal ? tok.first_lineno : tok.lineno, endLineno = tok.lineno, col = -1, endCol = -1, at = -1;
    if (raw.start >= 0 && raw.start >= lineStart) {
      at = raw.start - lineStart;
      if (fresh) {
        col = this.chars(lineStart, raw.start);
        this.byteDiff = at - col;
      } else col = at - this.byteDiff;
    }
    if (raw.end >= 0 && raw.end >= tok.lineStart) {
      if (lineno === endLineno) {
        const n = this.chars(raw.start < 0 ? raw.end : raw.start, raw.end);
        endCol = col + n;
        this.byteDiff += raw.end - raw.start - n;
      } else {
        endCol = this.chars(tok.lineStart, raw.end);
        this.byteDiff += raw.end - tok.lineStart - endCol;
      }
    }
    this.lineno = lineno;
    if (this.extra) {
      if (trailing) {
        lineno = endLineno = lineno + 1;
        col = endCol = 0;
      }
      // (as the tokenize module written in Python gave them)
      if (type > K.DEDENT && type < K.OP) type = K.OP;
      else if (type === K.NEWLINE) {
        if (!tok.implicitNewline) str = tok.buf[tok.start] === 13 ? "\r\n" : "\n";
        endCol++;
      } else if (type === K.NL && tok.implicitNewline) str = "";
    }
    return tuple([type, str, tuple([lineno, col]), tuple([endLineno, endCol]), line]);
  }
}

// (readline()'s next line, null when it stops)
function nextLine(readline: any, encoding: string | null): string | null {
  let line: any;
  try {
    line = callObj(readline, []);
  } catch (e) {
    if (isinstance(e, T.StopIteration)) return null;
    throw e;
  }
  if (encoding !== null) {
    if (!isinstance(line, T.bytes)) raise(T.TypeError, "readline() returned a non-bytes object");
    return line instanceof PyBytes && line.n === 0 ? "" : unbox(callObj(getattr(line, "decode"), [encoding, "replace"]));
  }
  if (!isinstance(line, T.str)) raise(T.TypeError, "readline() returned a non-string object");
  const s: string = unbox(line);
  // (a lone surrogate has no UTF-8: str.encode's UnicodeEncodeError)
  if (!(s as any).isWellFormed()) callObj(getattr(s, "encode"), []);
  return s;
}

newBuiltinModule("_tokenize", (m) => {
  const make = builtin((readline: any, extra: any, encoding: any = null) => {
    if (encoding !== null && !isinstance(encoding, T.str)) raise(T.TypeError, `tokenizeriter() argument 'encoding' must be str, not ${typeName(encoding)}`);
    return new TokenizerIter(readline, encoding === null ? null : unbox(encoding), truth(extra));
  }, "TokenizerIter");
  make.$sig = { args: ["readline"], posonly: 1, vararg: null, kwonly: ["extra_tokens", "encoding"], kwarg: null, defaults: [], kwdefaults: { encoding: null } };
  m.TokenizerIter = iteratorType("TokenizerIter", TokenizerIter, make);
  m.TokenizerIter.$dict.set("__module__", "_tokenize");
});
