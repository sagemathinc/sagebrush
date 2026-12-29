// Builtin functions, the builtins module, stdout, and builtin modules.

import { writeSync, readSync } from "fs";
import {
  T, PyType, FloatBox, PyDict, DONE, NotImplemented, Ellipsis, typeOf, typeName, lookupType, isType, raise, builtin, sig, tuple, hooks,
  isinstance, getattr, getattrOpt, NO_ATTR, setattr, delattr, callObj, callKw, bindArgs, dunderOf, dictSet, dictGet, hasInstanceDict, PyBytes, builtinType, checkArity, unbox,
  raiseNameError, unexpectedKeyword,
} from "./object";
import * as O from "./ops";
import { raiseCtrlC } from "./ctrlc";
import { repr, reprValue, asciiValue, str, format, formatFixed, roundToDecimalMultiple } from "./format";
import * as Ty from "./types";
import { documentBuiltin } from "./builtin-docs";
import { cpCount, refuseMerge } from "./strpos";
import { ssizeArg } from "./argconv";
import { decodeBytes, encodeStr, joinBytes } from "./unicodecs";

const isInt = Number.isInteger;

// ------------------------------------------------------------------ stdout

// The clock the streams' 100 ms rule reads: a host that records the program's clock reads for replay
// (web/replay-env.ts) gives its real one, so that when output is flushed is never one of the program's reads.
let streamNow: () => number = () => Date.now();
export function setStreamClock(now: () => number): void {
  streamNow = now;
}

// A stream's own encoding, when PYTHONIOENCODING gives it one (src/runtime/stdio-encoding.ts)
export interface StreamCodec {
  encoding: string;
  errors: string;
  encode(s: string): Uint8Array;
  decode(b: Uint8Array, final: boolean): string;
}

export class StdStream {
  // (null: UTF-8, as every host's streams are)
  codec: StreamCodec | null = null;
  buf: (string | Uint8Array)[] = [];
  size = 0;
  // (when it was last flushed: a write more than 100 ms later goes out at once, as the Jupyter kernel's output does,
  // so a long run shows what it prints as it goes)
  last = 0;
  constructor(public fd: number, public name: string) {}
  write(s: string) {
    const data = this.codec === null ? s : this.codec.encode(s);
    this.buf.push(data);
    this.size += data.length;
    if (this.size > 1 << 16 || this.fd === 2 || streamNow() - this.last > 100) this.flush();
  }
  // A value shown at the prompt: what the stream's encoding doesn't have is escaped, as CPython's sys.displayhook does
  // (print() raises)
  show(s: string) {
    try {
      this.write(s);
    } catch (e) {
      if (this.codec === null || !isinstance(e, T.UnicodeEncodeError)) throw e;
      const b = encodeStr(s, this.codec.encoding, "backslashreplace");
      this.write(decodeBytes(b.a.subarray(0, b.n), this.codec.encoding));
    }
  }
  flush() {
    this.last = streamNow();
    if (this.fd === 2) stdout.flush();
    if (this.buf.length) {
      const data = this.codec === null ? this.buf.join("") : joinBytes(this.buf as Uint8Array[]);
      this.buf = [];
      this.size = 0;
      writeAll(this.fd, data);
    }
  }
}
export const stdout = new StdStream(1, "<stdout>");
// the sys module (modules.ts), whose stdout print() writes to: Python code
// may replace sys.stdout (with an io.StringIO, say), as in CPython
export const sysRef: { m: any } = { m: null };
export const stderr = new StdStream(2, "<stderr>");
const streamType = builtinType("TextIOWrapper", [T.object], () => raise(T.TypeError, "cannot create 'TextIOWrapper' instances"), "_io");
Ty.bindClass(StdStream, streamType);
// (a str subclass's value, as CPython's TextIOWrapper.write takes any str: none of its own methods called)
Ty.method(streamType, "write", (s: StdStream, x: any) => {
  if (typeof x !== "string" && !isinstance(x, T.str)) raise(T.TypeError, `write() argument must be str, not ${typeName(x)}`);
  const t: string = typeof x === "string" ? x : unbox(x);
  s.write(t);
  // (the count of code points written, as len(): an astral character is one, not its two UTF-16 units;
  // cpCount, not cpLen, whose cache would keep a large payload alive after it is flushed)
  return cpCount(t);
});
Ty.method(streamType, "flush", (s: StdStream) => (s.flush(), null));
Ty.getset(streamType, "name", (s) => s.name);
Ty.method(streamType, "isatty", () => false);
Ty.method(streamType, "__repr__", (s: StdStream) => `<_io.TextIOWrapper name='${s.name}' mode='${s.fd === 0 ? "r" : "w"}' encoding='${s.codec?.encoding ?? "utf-8"}'>`);
Ty.method(streamType, "fileno", (s: StdStream) => s.fd);
Ty.getset(streamType, "encoding", (s: StdStream) => s.codec?.encoding ?? "utf-8");
Ty.getset(streamType, "errors", (s: StdStream) => s.codec?.errors ?? (s.fd === 2 ? "backslashreplace" : "strict"));
Ty.getset(streamType, "closed", () => false);
// All of data to fd, however much each write takes: a descriptor may be a
// non-blocking pipe (a parent's, or Node's own), whose write takes only what
// fits and refuses with EAGAIN when full; then a wait of 1 ms doubling to 50
// ms, not a spin.  (One writeSync dropped the rest of a large print.)  Only
// with Node's fs (Node, Deno and Bun all report process.versions.node): the
// web build's fs shim (marked webShim), whose writeSync takes the whole
// string and returns nothing, and a runtime without SharedArrayBuffer get one
// write of the string, as before.  A writeSync that returns no count, such as
// that shim in a page that has Node's process (an embedding), wrote it all.
let writePause: Int32Array | undefined;
export function writeAll(fd: number, s: string | Uint8Array): void {
  const g = globalThis as any;
  if (!(typeof g.process === "object" && g.process.versions?.node) || typeof SharedArrayBuffer !== "function" || (writeSync as any).webShim) {
    writeSync(fd, s as any);
    return;
  }
  const pause = (writePause ??= new Int32Array(new SharedArrayBuffer(4)));
  const data = typeof s === "string" ? Buffer.from(s, "utf8") : s;
  for (let off = 0, wait = 1; off < data.length; ) {
    let n: unknown = 0;
    try {
      n = writeSync(fd, data, off);
    } catch (e: any) {
      if (e?.code !== "EAGAIN") throw e;
    }
    if (typeof n !== "number") return;
    if (n > 0) {
      off += n;
      wait = 1;
    } else {
      Atomics.wait(pause, 0, 0, wait);
      wait = Math.min(2 * wait, 50);
    }
  }
}
// stdin: read synchronously from fd 0.
let stdinBuf = "", stdinEof = false;
// (with an encoding of its own: bytes per character of the last chunk decoded, as CPython's TextIOWrapper keeps to
// size the next chunk of a sized read, its b2cratio)
let stdinRatio = 0;
// (the text the last chunk gave)
let stdinLast = "";
// (decoded text after what is buffered: a lone high surrogate then a lone low one would be one character, refused as
// within one read)
function stdinAppend(t: string): void {
  const last = stdinBuf.length ? stdinBuf.charCodeAt(stdinBuf.length - 1) : 0, first = t.length ? t.charCodeAt(0) : 0;
  if (last >= 0xd800 && last < 0xdc00 && first >= 0xdc00 && first < 0xe000) refuseMerge();
  stdinBuf += t;
  stdinLast = t;
}
// (UTF-8 decoded as a stream: a character whose bytes two reads split is one character, not two U+FFFD; a leading
// byte order mark kept, U+FEFF, as CPython's stdin keeps it)
const stdinDecoder = new TextDecoder("utf-8", { ignoreBOM: true });
// (bytes that can't be decoded take the unfinished line before them too, as CPython's)
function stdinDecode(codec: StreamCodec, b: Uint8Array, final: boolean): string {
  try {
    return codec.decode(b, final);
  } catch (e) {
    stdinBuf = "";
    throw e;
  }
}
function stdinFill(chunk = 8192): boolean {
  stdinLast = "";
  if (stdinEof) {
    // (bytes that end mid-character raise again at each read, as CPython's)
    if (stdin.codec !== null) stdinAppend(stdinDecode(stdin.codec, new Uint8Array(0), true));
    return false;
  }
  // (with an encoding of its own, a chunk at a time, 8192 bytes or what a sized read asks, as CPython's TextIOWrapper
  // decodes them: an error's position is in the bytes decoded with it, and what a read returned before it stays)
  const b = Buffer.alloc(stdin.codec === null ? 65536 : chunk);
  let n = 0;
  try {
    n = readSync(0, b, 0, b.length, null);
  } catch (e: any) {
    if (e.code === "EAGAIN") return true;
    n = 0;
  }
  if (n === 0) stdinEof = true;
  if (stdin.codec !== null) {
    const t = stdinDecode(stdin.codec, new Uint8Array(b.buffer, b.byteOffset, n), n === 0), chars = cpCount(t);
    stdinRatio = chars > 0 ? n / chars : 0;
    stdinAppend(t);
  } else if (n === 0) {
    stdinBuf += stdinLast = stdinDecoder.decode();
  } else stdinBuf += stdinLast = stdinDecoder.decode(new Uint8Array(b.buffer, b.byteOffset, n), { stream: true });
  return n > 0;
}
// (read() of a stdin with an encoding of its own: all that is left decoded at once, as CPython's read(); with a size,
// a chunk at a time until there is that much, each chunk 8192 bytes or the bytes the characters still wanted take at
// the last chunk's ratio, whichever is more, as CPython's)
function stdinTake(codec: StreamCodec | null, size: number): string {
  if (size >= 0) {
    // (size counts characters: an astral one is two of the string's units. What is buffered is looked at only as far as
    // size, each chunk after it counted once)
    let k = 0, have = 0;
    for (; have < size && k < stdinBuf.length; have++) k += stdinBuf.codePointAt(k)! > 0xffff ? 2 : 1;
    while (have < size) {
      const more = stdinFill(Math.max(8192, Math.floor(Math.max(stdinRatio, 1) * (size - have))));
      const n = cpCount(stdinLast);
      if (have + n <= size) k = stdinBuf.length;
      else for (let i = have; i < size; i++) k += stdinBuf.codePointAt(k)! > 0xffff ? 2 : 1;
      have += n;
      if (!more) break;
    }
    const r = stdinBuf.slice(0, k);
    stdinBuf = stdinBuf.slice(k);
    return r;
  }
  if (codec === null) {
    while (stdinFill());
    const r = stdinBuf;
    stdinBuf = "";
    return r;
  }
  const all: Uint8Array[] = [], b = new Uint8Array(65536);
  for (;;) {
    let n = 0;
    try {
      n = readSync(0, b, 0, b.length, null);
    } catch (e: any) {
      if (e.code === "EAGAIN") continue;
    }
    if (n === 0) break;
    all.push(b.slice(0, n));
  }
  stdinEof = true;
  stdinAppend(codec.decode(joinBytes(all), true));
  const r = stdinBuf;
  stdinBuf = "";
  return r;
}
export function stdinReadline(): string {
  // (each chunk searched once)
  let i, from = 0;
  while ((i = stdinBuf.indexOf("\n", from)) < 0) {
    from = stdinBuf.length;
    if (!stdinFill()) break;
  }
  i = stdinBuf.indexOf("\n", from);
  const line = i < 0 ? stdinBuf : stdinBuf.slice(0, i + 1);
  stdinBuf = stdinBuf.slice(line.length);
  return line;
}
export const stdin = new StdStream(0, "<stdin>");
Ty.method(streamType, "readline", (s: StdStream, n: any = -1) => {
  if (s.fd !== 0) raise(T.OSError, "not readable");
  const size = Number(ssizeArg(n));
  if (size < 0) return stdinReadline();
  // (at most size characters of the line, an astral one counted as one)
  let k = 0;
  for (let i = 0; i < size; i++) {
    while (k >= stdinBuf.length) if (!stdinFill()) break;
    if (k >= stdinBuf.length) break;
    const c = stdinBuf.codePointAt(k)!;
    k += c > 0xffff ? 2 : 1;
    if (c === 10) break;
  }
  const line = stdinBuf.slice(0, k);
  stdinBuf = stdinBuf.slice(k);
  return line;
});
// (the size as CPython's _Py_convert_optional_to_ssize_t takes it: None, or an int by __index__; else a TypeError, before
// anything is read)
function readSize(n: any): number {
  if (n === null) return -1;
  const int = typeof n === "number" ? isInt(n) : typeof n === "bigint" || typeof n === "boolean" || O.lookupSpecial(n, "__index__") !== undefined;
  if (!int) {
    raise(T.TypeError, `argument should be integer or None, not '${typeName(n)}'`);
  }
  return Number(ssizeArg(n));
}
// (its lines, one by one: `for line in sys.stdin`; what the last one leaves is still to be read)
Ty.method(streamType, "__iter__", (s: StdStream) => s);
Ty.method(streamType, "__next__", (s: StdStream) => {
  if (s.fd !== 0) raise(T.OSError, "not readable");
  return stdinReadline() || raise(T.StopIteration);
});
Ty.method(streamType, "readlines", (s: StdStream, hint: any = -1) => {
  if (s.fd !== 0) raise(T.OSError, "not readable");
  if (hint !== null && lookupType(typeOf(hint), "__index__") === undefined) raise(T.TypeError, `argument should be integer or None, not '${typeName(hint)}'`);
  const h = hint === null ? 0 : O.index(hint);
  if (BigInt.asIntN(64, BigInt(h)) !== BigInt(h)) raise(T.OverflowError, "cannot fit 'int' into an index-sized integer");
  // (the lines whose characters together first pass the hint, not merely reach it)
  const most = h <= 0 ? Infinity : Number(h);
  const lines: string[] = [];
  for (let line, n = 0; n <= most && (line = stdinReadline()) !== ""; n += cpCount(line)) lines.push(line);
  return lines;
});
Ty.method(streamType, "read", (s: StdStream, n: any = -1) => {
  if (s.fd !== 0) raise(T.OSError, "not readable");
  const size = readSize(n);
  return stdinTake(stdin.codec, size);
});

// ------------------------------------------------------------------ builtin functions

function print(...args: any[]) {
  return printImpl(args, " ", "\n", null, false);
}
function printImpl(args: any[], sep: any, end: any, file: any, flush: any) {
  if (sep === null) sep = " ";
  if (end === null) end = "\n";
  if (typeof sep !== "string") raise(T.TypeError, `sep must be None or a string, not ${typeName(sep)}`);
  if (typeof end !== "string") raise(T.TypeError, `end must be None or a string, not ${typeName(end)}`);
  if (stdout.codec !== null) {
    // (streams with an encoding of their own: each piece written separately, as CPython does, so what comes before a
    // character the encoding doesn't have is written)
    const to = file ?? (sysRef.m === null ? stdout : sysRef.m.stdout);
    if (to instanceof StdStream) {
      args.forEach((a, i) => {
        if (i) to.write(sep);
        to.write(typeof a === "string" ? a : str(a));
      });
      to.write(end);
      if (O.truth(flush)) to.flush();
      return null;
    }
  }
  let s = "";
  for (let i = 0; i < args.length; i++) {
    if (i) s += sep;
    const a = args[i];
    s += typeof a === "string" ? a : str(a);
  }
  s += end;
  if (file === null) {
    // (sys.stdout as it is now; None: print writes nothing, as in CPython)
    const cur = sysRef.m === null ? stdout : sysRef.m.stdout;
    if (cur === null) return null;
    file = cur === undefined ? stdout : cur;
  }
  if (file === stdout) {
    stdout.write(s);
    if (O.truth(flush)) stdout.flush();
  } else if (file instanceof StdStream) {
    file.write(s);
  } else {
    // Other files get each piece written separately, as CPython does.
    const w = getattr(file, "write");
    for (let i = 0; i < args.length; i++) {
      if (i) callObj(w, [sep]);
      const a = args[i];
      callObj(w, [typeof a === "string" ? a : str(a)]);
    }
    callObj(w, [end]);
    if (O.truth(flush)) callObj(getattr(file, "flush"), []);
  }
  return null;
}
(print as any).$kw = (pos: any[], names: string[], values: any[]) => {
  const kw: any = { sep: " ", end: "\n", file: null, flush: false };
  names.forEach((n, i) => {
    if (!Object.hasOwn(kw, n)) unexpectedKeyword("print", n, Object.keys(kw));
    kw[n] = values[i];
  });
  return printImpl(pos, kw.sep, kw.end, kw.file, kw.flush);
};

function minmax(name: string, args: any[], key: any, dflt: any, wantMax: boolean): any {
  if (args.length === 0) raise(T.TypeError, `${name} expected at least 1 argument, got 0`);
  // (a default only with one iterable, as CPython's min_max: the correctness review A10)
  if (args.length > 1 && dflt !== undefined) raise(T.TypeError, `Cannot specify a default for ${name}() with multiple positional arguments`);
  // (one item at a time, its key made and compared before the next is
  // taken, as CPython's min_max: the correctness review A32)
  const NONE = {};
  let best: any = NONE, bestKey: any;
  O.forEach(args.length === 1 ? args[0] : args, (v) => {
    const k = key === null || key === undefined ? v : callObj(key, [v]);
    if (best === NONE || O.truth(wantMax ? O.gt(k, bestKey) : O.lt(k, bestKey))) {
      best = v;
      bestKey = k;
    }
  });
  if (best === NONE) {
    if (dflt !== undefined) return dflt;
    raise(T.ValueError, `${name}() iterable argument is empty`);
  }
  return best;
}
const minmaxKw = (name: string, wantMax: boolean) => (pos: any[], names: string[], values: any[]) => {
  let key: any = null, dflt: any = undefined;
  names.forEach((n, i) => {
    if (n === "key") key = values[i];
    else if (n === "default") dflt = values[i];
    else unexpectedKeyword(name, n, ["key", "default"]);
  });
  return minmax(name, pos, key, dflt, wantMax);
};

function sum(it: any, start: any = 0): any {
  if (typeof start === "string") raise(T.TypeError, "sum() can't sum strings [use ''.join(seq) instead]");
  let s = start;
  if (it instanceof PyBytes) {
    if (typeof s === "number" && isInt(s) && Number.isSafeInteger(Math.abs(s) + 255 * it.n)) {
      const a = it.a;
      for (let i = 0; i < it.n; i++) s += a[i];
      return s;
    }
  }
  if (it instanceof Ty.PyRange && typeof s === "number" && isInt(s) && Math.abs(s) <= HALF_SAFE) {
    // A range of doubles, summed in chunks: chunk length times the largest
    // |term| stays below 2^52, so each chunk is an exact double sum (a tight
    // loop, ~2 ns a term), added to a BigInt once per chunk; Ctrl-C between
    // chunks.
    const { start, step } = it;
    let k = it.length;
    const last = start + (k - 1) * step;
    const m = Math.max(Math.abs(start), Math.abs(last), 1);
    const chunk = Math.max(1, Math.min(1 << 20, Math.floor(HALF_SAFE / m)));
    let acc = BigInt(s), x = start;
    while (k > 0) {
      const c = Math.min(k, chunk);
      let small = 0;
      if (m < HALF_SAFE) for (let j = 0; j < c; j++, x += step) small += x;
      else for (let j = 0; j < c; j++, x += step) acc += BigInt(x);
      acc += BigInt(small);
      k -= c;
      raiseCtrlC();
    }
    return O.normBig(acc);
  }
  const acc = new SumAcc(s);
  // (a list's items directly only for a list or a subclass that keeps
  // list's iteration: an overridden __iter__ is called, as CPython's sum)
  if (Array.isArray(it) && ((it as any).$cls === undefined || O.layoutPlain((it as any).$cls))) for (let i = 0; i < it.length; i++) acc.push(it[i]);
  else {
    const iter = O.iter(it);
    for (let v = iter.$next(); v !== DONE; v = iter.$next()) acc.push(v);
  }
  return acc.total();
}
// sum()'s total, item by item, as CPython's builtin_sum_impl keeps it: Python
// ints first, then while the total is an exact float (or complex) and the
// items are exact floats (or complex), or ints, Neumaier's
// compensated sum (3.12, 3.14), so sum([0.1] * 10) is 1.0; anything else is
// added as it is.  An item is added when it comes, so a generator's items and
// their __add__/__radd__ calls interleave as in CPython.  (The compiler's
// sum(genexpr) uses it too: R.sumAcc.)
export class SumAcc {
  // 0: ints (a double kept below 2^52 in absolute value and flushed into a
  // BigInt when it passes that: sum(range(10**9)) takes 1.4 s, not 35 s with
  // BigInt additions; exact, as each step stays below 2^53), 1: float, 2:
  // complex, 3: anything
  mode = 3;
  s: any;
  small = 0;
  big = 0n;
  // (CPython adds ints in a C long. Once an item or the total was past it, the items after are added as they are,
  // with no compensation; near: the total can leave a long at the next item)
  past = false;
  near = false;
  f: CompSum | null = null;
  im: CompSum | null = null;
  constructor(start: any) {
    if (typeof start === "number" && isInt(start) && Math.abs(start) <= HALF_SAFE) {
      this.mode = 0;
      this.small = start;
    } else if (typeof start === "bigint" || (typeof start === "number" && isInt(start))) {
      this.mode = 0;
      this.wide(BigInt(start));
    } else this.enter(start, 1);
  }
  // (an int past 2^52, or a small total grown past it, moves to big)
  wide(v: bigint) {
    this.big += v;
    if (this.past) return;
    if (v >= LONG || v < -LONG) this.past = true;
    this.near = !this.past && (this.big > LONG_NEAR || this.big < -LONG_NEAR);
  }
  flush() {
    const v = BigInt(this.small);
    this.small = 0;
    this.wide(v);
  }
  // the total is now s: the float, complex or general path, whichever is
  // the first of them from `from` on that applies
  enter(s: any, from: number) {
    if (from <= 1 && exactFloat(s)) {
      this.mode = 1;
      this.f = new CompSum(O.fv(s)!);
    } else if (from <= 2 && typeOf(s) === T.complex) {
      this.mode = 2;
      this.f = new CompSum(s.re);
      this.im = new CompSum(s.im);
    } else {
      this.mode = 3;
      this.s = s;
    }
  }
  push(v: any) {
    switch (this.mode) {
      case 0:
        if (typeof v === "number" && isInt(v)) {
          if (v > HALF_SAFE || v < -HALF_SAFE) this.wide(BigInt(v));
          else {
            this.small += v;
            if (this.small > HALF_SAFE || this.small < -HALF_SAFE) this.flush();
          }
        } else if (typeof v === "bigint") this.wide(v);
        else if (v === true) {
          if (++this.small > HALF_SAFE) this.flush();
        } else if (v === false) return;
        else {
          this.enter(O.add(this.total(), v), this.past ? 3 : 1);
          return;
        }
        if (this.near) {
          const t = this.big + BigInt(this.small);
          if (t >= LONG || t < -LONG) this.near = !(this.past = true);
        }
        return;
      case 1: {
        const x = exactFloat(v) ? O.fv(v)! : longValue(v);
        if (x !== undefined) this.f!.add(x);
        else this.enter(O.add(this.total(), widened(v)), 2);
        return;
      }
      case 2: {
        if (typeOf(v) === T.complex) {
          this.f!.add(v.re);
          this.im!.add(v.im);
          return;
        }
        const x = exactFloat(v) ? O.fv(v)! : longValue(v) ?? floatValue(v);
        if (x !== undefined) this.f!.add(x);
        else this.enter(O.add(this.total(), widened(v)), 3);
        return;
      }
      default:
        this.s = O.add(this.s, doubled(this.s) ? widened(v) : v);
    }
  }
  total(): any {
    switch (this.mode) {
      case 0:
        return this.big === 0n ? this.small : O.normBig(this.big + BigInt(this.small));
      case 1:
        return O.mkfloat(this.f!.total());
      case 2:
        return T.complex(O.mkfloat(this.f!.total()), O.mkfloat(this.im!.total()));
      default:
        return this.s;
    }
  }
}
// an exact float (a JS number that is not an integer, or a boxed integral one)
const exactFloat = (x: any) => (typeof x === "number" && !isInt(x)) || x instanceof FloatBox;
// an int (or bool, or int subclass) as a double, unless past the largest (CPython 3.14; 3.12 took only a C long's)
function longValue(x: any): number | undefined {
  if (typeof x === "boolean") return +x;
  if (typeof x === "number") return isInt(x) ? x : undefined;
  if (numpyOwn(x)) return undefined;
  const u = unbox(x);
  if (typeof u === "number" && isInt(u) && u !== x) return u;
  if (typeof u === "bigint" && Number.isFinite(Number(u))) return Number(u);
  return undefined;
}
// NumPy's scalars but np.float64, no ints or floats to CPython: added as they are
const numpyOwn = (x: any): boolean => {
  const f64 = O.f64Type();
  if (f64 === null || x === null || typeof x !== "object") return false;
  if (generic === null) generic = f64.$mro.find((c: any) => c.$name === "generic");
  return typeOf(x).$mro.includes(generic) && !(x instanceof f64.$ctor);
};
let generic: any = null;
// a np.float64, a complex or a np.complex128: what an integer is added to as a double
const doubled = (x: any): boolean => {
  if (x === null || typeof x !== "object") return false;
  return x.constructor === O.f64Class() || typeOf(x) === T.complex || (typeOf(x).$name === "complex128" && numpyOwn(x));
};
// (a NumPy integer past 2**53, which its own addition to a float refuses here, as the np.float64 NumPy makes of it)
function widened(x: any): any {
  if (!numpyOwn(x)) return x;
  const u = unbox(x);
  return typeof u === "bigint" || (typeof u === "number" && Math.abs(u) > 9007199254740992) ? callObj(O.f64Type(), [O.mkfloat(Number(u))]) : x;
}
// an instance of a float subclass (np.float64 is one) as a double: CPython's sum of complex numbers takes these too, its
// sum of floats only exact ones
function floatValue(x: any): number | undefined {
  if (x === null || typeof x !== "object" || !isinstance(x, T.float) || numpyOwn(x)) return undefined;
  const u = unbox(x);
  return typeof u === "number" ? u : u instanceof FloatBox ? O.fv(u)! : undefined;
}
// Neumaier's compensated sum, as CPython's sum keeps it
class CompSum {
  c = 0;
  constructor(public f: number) {}
  add(x: number) {
    const t = this.f + x;
    if (Math.abs(this.f) >= Math.abs(x)) this.c += this.f - t + x;
    else this.c += x - t + this.f;
    this.f = t;
  }
  // (the compensation only if finite: an infinite or overflowed sum stays one)
  total() {
    return this.c && Number.isFinite(this.c) ? this.f + this.c : this.f;
  }
}
const HALF_SAFE = 2 ** 52;
const LONG = 2n ** 63n, LONG_NEAR = LONG - 2n ** 53n;

// (the list made as list(it) makes it, its length hint asked: CPython's PySequence_List)
function sorted(it: any, key: any = null, reverse: any = false) {
  const a = Ty.listOf(it);
  Ty.sortList(a, key, reverse);
  return a;
}
(sorted as any).$sig = sig(["iterable"], { posonly: 1, kwonly: ["key", "reverse"] });

// (int's and float's __round__: ndigits None, or an integer through
// __index__, never a float: the correctness review A03)
function roundImpl(x: any, nd: any = null): any {
  if (O.isPyInt(x)) {
    if (nd === null) return typeof x === "boolean" ? +x : x;
    const n = Number(O.index(nd));
    if (n >= 0) return typeof x === "boolean" ? +x : x;
    const p = 10n ** BigInt(-n);
    const v = BigInt(x);
    let q = v / p, r = v % p;
    if (r < 0n) {
      r += p;
      q -= 1n;
    }
    if (2n * r > p || (2n * r === p && q % 2n !== 0n)) q += 1n;
    return O.normBig(q * p);
  }
  if (typeof x === "number" || x instanceof FloatBox) {
    const v = O.fv(x)!;
    if (nd === null) {
      if (!Number.isFinite(v)) raise(v !== v ? T.ValueError : T.OverflowError, v !== v ? "cannot convert float NaN to integer" : "cannot convert float infinity to integer");
      let r = Math.round(v);
      if (Math.abs(v - Math.trunc(v)) === 0.5) r = 2 * Math.round(v / 2);
      return Number.isSafeInteger(r) ? r + 0 : O.normBig(BigInt(r));
    }
    const n = Number(O.index(nd));
    if (v !== v) return O.floatFromBits(O.floatBits(x, v));
    if (!Number.isFinite(v) || v === 0) return x;
    if (n >= 0) return O.mkfloat(n > 330 ? v : parseFloat(formatFixed(v, n)));
    // Half of 10**309 exceeds the largest finite double.
    if (n < -308) return O.mkfloat(0 * v);
    const r = roundToDecimalMultiple(v, -n);
    if (!Number.isFinite(r)) raise(T.OverflowError, "rounded value too large to represent");
    return O.mkfloat(r);
  }
  if (lookupType(typeOf(x), "__round__") === undefined) raise(T.TypeError, `type ${typeName(x)} doesn't define __round__ method`);
  const f = O.lookupSpecial(x, "__round__");
  return nd === null ? f(x) : f(x, nd);
}

// isinstance() and issubclass() as CPython's PyObject_IsInstance and PyObject_IsSubclass: an exact match first; a
// class whose type is exactly `type` by its real MRO (no __instancecheck__ asked); a union by its members; a tuple
// (only a tuple) item by item; else the classinfo's own __instancecheck__ / __subclasscheck__, looked up and bound
// as a special method (a staticmethod's too), its result's truth; without one, the real MRO, or for a class-like
// object its __bases__ (abstract_issubclass). __subclasshook__ is ABCMeta's business, never asked here.
const isTuple = (x: any) => Array.isArray(x) && (x as any).$t === true;
const absent = (f: () => any): any => {
  try {
    return f();
  } catch (e: any) {
    if (e?.$cls !== undefined && isinstance(e, T.AttributeError)) return undefined;
    throw e;
  }
};
// (a class-like object's __bases__, if a tuple: CPython's abstract_get_bases)
const basesOf = (c: any): any[] | undefined => {
  const b = absent(() => getattr(c, "__bases__"));
  return isTuple(b) ? b : undefined;
};
function abstractIssubclass(derived: any, cls: any): boolean {
  for (;;) {
    if (derived === cls) return true;
    const bases = basesOf(derived);
    if (bases === undefined || bases.length === 0) return false;
    if (bases.length === 1) {
      derived = bases[0];
      continue;
    }
    return bases.some((b) => abstractIssubclass(b, cls));
  }
}
const checkClass = (c: any, msg: string) => {
  if (basesOf(c) === undefined) raise(T.TypeError, msg);
};
// Whether x.__class__, for x of type t, can differ from t: some class of t's
// MRO other than object defines __class__ (a property, as mocks do), or
// overrides attribute lookup (__getattribute__; for a class, a metaclass's
// own).  An instance's dict never matters: object.__class__ is a data
// descriptor.  Kept per type version, as subclassHook's.
let classLookups = 0;
/** isinstance's x.__class__ lookups so far (the slow path's count: test/isinstance-fast.test.ts) */
export const isinstanceClassLookups = (): number => classLookups;
function advertisesClass(t: any): boolean {
  if (t.$advVer !== t.$ver) {
    t.$advVer = t.$ver;
    const own = lookupType(t, "__class__") !== T.object.$dict.get("__class__");
    if (t.$mro.includes(T.type)) {
      // (a class: getattr's type branch, a metaclass's own __getattribute__ before type's lookup)
      const ga = lookupType(t, "__getattribute__");
      t.$adv = own || (ga !== undefined && ga !== T.object.$dict.get("__getattribute__") && ga !== T.type.$dict.get("__getattribute__"));
    } else t.$adv = own || t.$customGet === true;
  }
  return t.$adv;
}
function objectIsinstance(x: any, spec: any): boolean {
  if (isType(spec)) {
    const t = typeOf(x);
    if (t === spec || t.$mro.includes(spec)) return true;
    // (x.__class__ only looked up when it can differ from type(x))
    if (!advertisesClass(t)) return false;
    classLookups++;
    const icls = absent(() => getattr(x, "__class__"));
    return icls !== undefined && icls !== t && isType(icls) && icls.$mro.includes(spec);
  }
  checkClass(spec, "isinstance() arg 2 must be a type, a tuple of types, or a union");
  const icls = absent(() => getattr(x, "__class__"));
  return icls !== undefined && abstractIssubclass(icls, spec);
}
function recursiveIssubclass(c: any, spec: any): boolean {
  if (isType(spec) && isType(c)) return c === spec || c.$mro.includes(spec);
  checkClass(c, "issubclass() arg 1 must be a class");
  if (!(spec instanceof Ty.PyUnion)) checkClass(spec, "issubclass() arg 2 must be a class, a tuple of classes, or a union");
  return abstractIssubclass(c, spec);
}
function isinstanceImpl(x: any, spec: any): boolean {
  const t = typeOf(x);
  if (t === spec) return true;
  if (isType(spec) && typeOf(spec) === T.type) return objectIsinstance(x, spec);
  if (spec instanceof Ty.PyUnion) spec = tuple(spec.args);
  if (isTuple(spec)) return spec.some((s: any) => isinstanceImpl(x, s));
  const checker = O.lookupSpecial(spec, "__instancecheck__");
  if (checker !== undefined) return O.truth(checker(spec, x));
  return objectIsinstance(x, spec);
}
function issubclassImpl(c: any, spec: any): boolean {
  if (isType(spec) && typeOf(spec) === T.type) return c === spec || recursiveIssubclass(c, spec);
  if (spec instanceof Ty.PyUnion) spec = tuple(spec.args);
  if (isTuple(spec)) return spec.some((s: any) => issubclassImpl(c, s));
  const checker = O.lookupSpecial(spec, "__subclasscheck__");
  if (checker !== undefined) return O.truth(checker(spec, c));
  return recursiveIssubclass(c, spec);
}

hooks.isinstance = isinstanceImpl;
hooks.realIsinstance = objectIsinstance;
hooks.realIssubclass = recursiveIssubclass;
hooks.issubclass = issubclassImpl;

function hasattrImpl(o: any, name: any): boolean {
  return getattrOpt(o, name) !== NO_ATTR;
}
function getattrImpl(o: any, name: any, dflt: any = undefined): any {
  if (dflt === undefined) return getattr(o, name);
  const v = getattrOpt(o, name);
  return v === NO_ATTR ? dflt : v;
}

function iterImpl(x: any, sentinel: any = undefined): any {
  if (sentinel !== undefined) {
    if (!callable(x)) raise(T.TypeError, "iter(v, w): v must be callable");
    return new CallableIter(x, sentinel);
  }
  if (x !== null && typeof x === "object" && x[Symbol.toStringTag] === "Generator") return x;
  // (an object's own iterator, the one its __iter__ returned, as
  // CPython's: iter(it) is it, type(iter(d)) its type, not a wrapper)
  const it = O.iter(x);
  if (it instanceof O.GenIter && it !== x) return it.g; // (a generator __iter__ returned)
  // (a builtin iterator's subclass instance itself, not the SlotIter that steps it: iter(z) is z)
  return it instanceof O.ProtoIter ? it.o : it instanceof O.SlotIter ? it.it : it;
}

class CallableIter {
  done = false;
  constructor(public f: any, public sentinel: any) {}
  $next(): any {
    if (this.done) return DONE;
    const v = callObj(this.f, []);
    if (O.eqBool(v, this.sentinel)) {
      this.done = true;
      return DONE;
    }
    return v;
  }
}
Ty.bindClass(CallableIter, builtinType("callable_iterator", [T.object], () => raise(T.TypeError, "cannot create 'callable_iterator' instances")));
Ty.method(T.callable_iterator, "__next__", (it: CallableIter) => {
  const v = it.$next();
  if (v === DONE) raise(T.StopIteration);
  return v;
});
Ty.method(T.callable_iterator, "__iter__", (it: CallableIter) => it);

const chr = (i: any) => {
  const n = Number(O.index(i));
  if (n < 0 || n > 0x10ffff) raise(T.ValueError, "chr() arg not in range(0x110000)");
  return String.fromCodePoint(n);
};
const ord = (c: any) => {
  const s = unbox(c);
  if (typeof s === "string") {
    const cs = [...s];
    if (cs.length !== 1) raise(T.TypeError, `ord() expected a character, but string of length ${cs.length} found`);
    return cs[0].codePointAt(0);
  }
  if (c instanceof PyBytes) {
    if (c.n === 1) return c.a[0];
    raise(T.TypeError, `ord() expected a character, but string of length ${c.n} found`);
  }
  // CPython's diagnostic keeps at most 200 UTF-8 bytes of the type name,
  // dropping a code point that would cross that boundary.
  let name = "", bytes = 0;
  for (const ch of typeName(c)) {
    const cp = ch.codePointAt(0)!;
    bytes += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    if (bytes > 200) break;
    name += ch;
  }
  raise(T.TypeError, `ord() expected string of length 1, but ${name} found`);
};
const radix = (prefix: string, base: number) => (x: any) => {
  const v = BigInt(O.index(x));
  return (v < 0n ? "-" : "") + prefix + (v < 0n ? -v : v).toString(base);
};

function anyImpl(x: any): boolean {
  const it = O.iter(x);
  for (let v = it.$next(); v !== DONE; v = it.$next()) if (O.truth(v)) return true;
  return false;
}
function allImpl(x: any): boolean {
  const it = O.iter(x);
  for (let v = it.$next(); v !== DONE; v = it.$next()) if (!O.truth(v)) return false;
  return true;
}
function varsImpl(o: any = undefined): PyDict {
  if (o === undefined) raise(T.NotImplementedError, "vars() without an argument is not supported");
  if (isType(o)) return getattr(o, "__dict__");
  // (as CPython's: o.__dict__, whatever defines it, a function's too; an
  // AttributeError is the TypeError, so a dict's, object's generic
  // __dict__ that it lacks, is not an AttributeError)
  try {
    return getattr(o, "__dict__");
  } catch (e) {
    if (isinstance(e, T.AttributeError)) raise(T.TypeError, "vars() argument must have __dict__ attribute");
    throw e;
  }
}
function hashImpl(x: any): any {
  return O.hashExact(x);
}
function absImpl(x: any): any {
  return O.abs(x);
}
function callable(x: any): boolean {
  return typeof x === "function" || lookupType(typeOf(x), "__call__") !== undefined;
}
function nextImpl(it: any, dflt: any = undefined): any {
  return O.next(it, dflt);
}
function powImpl(a: any, b: any, m: any = null): any {
  return O.pow(a, b, m);
}
function formatImpl(v: any, spec: any = "") {
  return format(v, spec);
}

// ------------------------------------------------------------------ the builtins module

export const builtins: any = Ty.newModule("builtins");
const define = (name: string, v: any, range?: [number, number]) => {
  if (typeof v === "function" && !isType(v)) {
    const kw = v.$kw, sg = v.$sig;
    v = checkArity(v, name, false, range);
    builtin(v, name);
    v.__module__ = "builtins";
    documentBuiltin(v, "builtins", name);
    if (kw !== undefined) v.$kw = kw;
    if (sg !== undefined) v.$sig = sg;
  }
  builtins[name] = v;
};
for (const name of ["object", "type", "int", "float", "bool", "str", "list", "tuple", "dict", "set", "frozenset", "range", "slice", "bytes", "bytearray", "property", "staticmethod", "classmethod", "super", "enumerate", "zip", "map", "filter", "reversed"]) define(name, T[name]);
for (const name of Object.keys(T)) if (T[name].$mro.includes(T.BaseException)) define(name, T[name]);
define("None", null);
define("True", true);
define("False", false);
define("NotImplemented", NotImplemented);
define("Ellipsis", Ellipsis);
define("__debug__", true);
define("print", print);
define("len", O.len, [1, 1]);
define("repr", reprValue, [1, 1]);
define("ascii", asciiValue);
define("abs", absImpl);
define("sum", sum, [1, 2]);
const sumSig = sig(["iterable", "start"], { posonly: 1 });
builtins.sum.$kw = (pos: any[], names: string[], values: any[]) => {
  if (pos.length === 0) raise(T.TypeError, "sum() takes at least 1 positional argument (0 given)");
  const total = pos.length + names.length;
  if (total > 2) raise(T.TypeError, `sum() takes at most 2 arguments (${total} given)`);
  const [it, start] = bindArgs("sum", sumSig, pos, names, values);
  return sum(it, start);
};
define("min", (...a: any[]) => minmax("min", a, null, undefined, false));
builtins.min.$kw = minmaxKw("min", false);
define("max", (...a: any[]) => minmax("max", a, null, undefined, true));
builtins.max.$kw = minmaxKw("max", true);
define("sorted", sorted, [1, 1]);
builtins.sorted.$kw = (pos: any[], names: string[], values: any[]) => {
  if (pos.length !== 1) raise(T.TypeError, `sorted expected 1 argument, got ${pos.length}`);
  // The iterable is consumed before list.sort binds its keyword arguments.
  const a = Ty.listOf(pos[0]);
  const [key, reverse] = bindArgs("sort", sig([], { kwonly: ["key", "reverse"] }), [], names, values);
  Ty.sortList(a, key === undefined ? null : key, reverse === undefined ? false : reverse);
  return a;
};
define("round", roundImpl, [1, 2]);
builtins.round.$kw = (pos: any[], names: string[], values: any[]) => roundImpl(...(bindArgs("round", sig(["number", "ndigits"]), pos, names, values) as [any, any]));
// int.__round__ and float.__round__: how a subclass of int or float (numpy's
// float64, say) rounds, to an exact int or float, as in CPython
for (const t of [T.int, T.float]) Ty.method(t, "__round__", (x: any, nd: any = null) => roundImpl(unbox(x), nd));
define("divmod", O.divmod, [2, 2]);
define("pow", powImpl, [2, 3]);
// (pow(2, 3, mod=5), as CPython's; a missing base or exp is its TypeError, CORR-71C-1)
builtins.pow.$kw = (pos: any[], names: string[], values: any[]) => {
  const [b, e, m] = bindArgs("pow", sig(["base", "exp", "mod"]), pos, names, values);
  if (b === undefined) raise(T.TypeError, "pow() missing required argument 'base' (pos 1)");
  if (e === undefined) raise(T.TypeError, "pow() missing required argument 'exp' (pos 2)");
  return powImpl(b, e, m === undefined ? null : m);
};
define("hash", hashImpl);
define("id", O.id, [1, 1]);
define("isinstance", isinstanceImpl);
define("issubclass", issubclassImpl);
define("hasattr", hasattrImpl);
define("getattr", getattrImpl, [2, 3]);
define("setattr", (o: any, n: any, v: any) => (setattr(o, n, v), null));
define("delattr", (o: any, n: any) => (delattr(o, n), null));
define("iter", iterImpl, [1, 2]);
// async for / async with (see frontend.ts), and the aiter/anext builtins.
const aiterImpl = (x: any) => {
  const f = Ty.lookupDunder(x, "__aiter__");
  if (f === undefined) raise(T.TypeError, `'async for' requires an object with __aiter__ method, got ${typeName(x)}`);
  return f(x);
};
const anextImpl = (x: any) => {
  const f = Ty.lookupDunder(x, "__anext__");
  if (f === undefined) raise(T.TypeError, `'async for' received an object from __aiter__ that does not implement __anext__: ${typeName(x)}`);
  return f(x);
};
define("aiter", aiterImpl, [1, 1]);
define("anext", anextImpl, [1, 2]);

// match statements (frontend.ts lowers them): CPython's MATCH_SEQUENCE,
// MATCH_MAPPING, MATCH_KEYS and MATCH_CLASS, each checking a subject, then
// extracting what a pattern's subpatterns need, as CPython's compiler
// stages them. Intrinsics (R.$i): no Python name reaches them.
// A subject is a sequence or a mapping by its real type (not __class__),
// as CPython's Py_TPFLAGS_SEQUENCE/MAPPING: the mark the subject's real type
// has, the builtins' own, taken at a class's making from its MRO, or given
// by ABCMeta (object.ts's finishType), kept however the registry is cleared
// later; str, bytes and bytearray never. Nothing is imported, as CPython's
// MATCH_SEQUENCE and MATCH_MAPPING read only tp_flags.
const isSequence = (s: any): boolean => (typeOf(s) as any).$collFlag === "seq";
const isMapping = (s: any): boolean => (typeOf(s) as any).$collFlag === "map";
// the values a fixed-length or starred sequence pattern takes, by iterating
// the subject (CPython's UNPACK_SEQUENCE and UNPACK_EX; an exact list or
// tuple by its items, copied): at most `limit` items, one more than a fixed
// pattern's, so that a longer subject stops there
const unpack = (s: any, limit: number): any[] => {
  const t = typeOf(s);
  if (t === T.list || t === T.tuple) return s.slice(0, limit);
  const out: any[] = [];
  const it = O.iter(s);
  while (out.length < limit) {
    const v = it.$next();
    if (v === DONE) break;
    out.push(v);
  }
  return out;
};
// (the types whose one positional subpattern is the subject itself,
// CPython's Py_TPFLAGS_MATCH_SELF, which their subclasses inherit)
const MATCH_SELF = ["bool", "bytearray", "bytes", "dict", "float", "frozenset", "int", "list", "set", "str", "tuple"];
const ONLY_WILDCARDS: any[] = Object.freeze([]) as any;
// (PEP 695's statements' type parameters and aliases, made by lib/_typing.py,
// as CPython's intrinsics make them with Objects/typevarobject.c)
const typingHelper = (name: string, args: any[]): any => callObj(getattr(hooks.importModule("_typing"), name), args);

export const intrinsics: any = {
  // (a type parameter T, its lazy bound or constraints a function or null; *Ts; **P)
  typevar(name: string, evaluateBound: any, evaluateConstraints: any): any {
    return typingHelper("_make_typevar", [name, evaluateBound, evaluateConstraints]);
  },
  paramspec(name: string): any {
    return typingHelper("_make_paramspec", [name]);
  },
  typevartuple(name: string): any {
    return typingHelper("_make_typevartuple", [name]);
  },
  // (its lazy default set; the parameter)
  typeparam_default(tp: any, evaluateDefault: any): any {
    return typingHelper("_set_typeparam_default", [tp, evaluateDefault]);
  },
  // (`type NAME[...] = value`: its parameters' tuple or null, its value's lazy function)
  typealias(name: string, typeParams: any, computeValue: any): any {
    return typingHelper("_make_typealias", [name, typeParams, computeValue]);
  },
  // (a generic class's implicit base, Generic[*its parameters])
  subscript_generic(typeParams: any): any {
    return typingHelper("_subscript_generic", [typeParams]);
  },
  // (a generic def's function: its __type_params__, as CPython's INTRINSIC_SET_FUNCTION_TYPE_PARAMS)
  set_type_params(f: any, typeParams: any): void {
    f.$typeParams = typeParams;
  },
  // size: the sequence pattern's subpatterns, its star among them (or -1);
  // mode 0: the values unpacked; 1 (a wildcard star) and 2 (only
  // wildcards): nothing taken here (match_item takes mode 1's, each as its
  // subpattern is reached)
  match_seq(s: any, size: number, star: number, mode: number): any {
    if (!isSequence(s)) return null;
    if (star < 0) {
      if (O.len(s) !== size) return null;
    } else if (size - 1 > 0 && O.len(s) < size - 1) return null;
    if (mode !== 0) return ONLY_WILDCARDS;
    if (star < 0) {
      const items = unpack(s, size + 1);
      if (items.length !== size) raise(T.ValueError, items.length > size ? `too many values to unpack (expected ${size})` : `not enough values to unpack (expected ${size}, got ${items.length})`);
      return items;
    }
    const items = unpack(s, Infinity);
    const fixed = size - 1, after = size - 1 - star;
    if (items.length < fixed) raise(T.ValueError, `not enough values to unpack (expected at least ${fixed}, got ${items.length})`);
    return [...items.slice(0, star), items.slice(star, items.length - after), ...items.slice(items.length - after)];
  },
  // item i of a sequence matched by a pattern with a wildcard star: by its
  // nonnegative index, from the subject's length after the star (CPython's:
  // a subject needn't take negative indexes)
  match_item(s: any, i: number, size: number, star: number): any {
    return O.getitem(s, i < star ? i : O.sub(O.len(s), size - i));
  },
  // a mapping, with at least n items (none asked when n is 0)
  match_map(s: any, n: number): boolean {
    return isMapping(s) && (n === 0 || O.len(s) >= n);
  },
  // the keys' values, by the mapping's get() looked up once, or None
  match_keys(s: any, keys: any[]): any {
    const seen = new PyDict();
    const dummy = {};
    const get = getattr(s, "get");
    const out: any[] = [];
    for (const k of keys) {
      if (dictGet(seen, k) !== undefined) raise(T.ValueError, `mapping pattern checks duplicate key (${repr(k)})`);
      dictSet(seen, k, true);
      const v = callObj(get, [k, dummy]);
      if (v === dummy) return null;
      out.push(v);
    }
    return out;
  },
  // **rest: a new dict of the subject's items but the keys, made only once
  // the other subpatterns have matched
  match_rest(s: any, keys: any[]): any {
    const d = new PyDict();
    callObj(getattr(d, "update"), [s]);
    for (const k of keys) callObj(getattr(d, "__delitem__"), [k]);
    return d;
  },
  match_class(s: any, cls: any, npos: number, kw: string[]): any {
    if (!isType(cls)) raise(T.TypeError, "called match pattern must be a class");
    if (!isinstanceImpl(s, cls)) return null;
    const name = (cls as any).$name;
    const seen = new Set<string>();
    const out: any[] = [];
    let missing = false;
    // (each attribute in order: its name checked, then looked up; a missing
    // one fails the match at once, as CPython's match_class_attr)
    const attr = (a: string): void => {
      if (seen.has(a)) raise(T.TypeError, `${name}() got multiple sub-patterns for attribute ${repr(a)}`);
      seen.add(a);
      const v = getattrOpt(s, a);
      if (v === NO_ATTR) missing = true;
      else out.push(v);
    };
    if (npos > 0) {
      let ma: any = getattrOpt(cls, "__match_args__");
      if (ma === NO_ATTR) ma = undefined;
      if (ma === undefined) {
        const self = (cls as any).$mro.some((c: any) => MATCH_SELF.includes(c.$name) && c === (T as any)[c.$name]);
        const allowed = self ? 1 : 0;
        if (npos > allowed) raise(T.TypeError, `${name}() accepts ${allowed} positional sub-pattern${allowed === 1 ? "" : "s"} (${npos} given)`);
        out.push(s);
      } else {
        if (typeOf(ma) !== T.tuple) raise(T.TypeError, `${name}.__match_args__ must be a tuple (got ${typeName(ma)})`);
        if (npos > ma.length) raise(T.TypeError, `${name}() accepts ${ma.length} positional sub-pattern${ma.length === 1 ? "" : "s"} (${npos} given)`);
        for (let i = 0; i < npos && !missing; i++) {
          const a = ma[i];
          // (exact strs, as CPython's PyUnicode_CheckExact)
          if (typeof a !== "string") raise(T.TypeError, `__match_args__ elements must be strings (got ${typeName(a)})`);
          attr(a);
        }
      }
    }
    for (const a of kw) {
      if (missing) break;
      attr(a);
    }
    return missing ? null : out;
  },
  match_true: (..._a: any[]) => true,
  // async for / async with (frontend.ts)
  aiter: (x: any) => aiterImpl(x),
  anext: (x: any) => anextImpl(x),
  aenter: (m: any) => aenterImpl(m),
  aexit: (m: any) => aexitImpl(m),
  type: (x: any) => typeOf(x),
  get BaseException() {
    return T.BaseException;
  },
  get StopAsyncIteration() {
    return T.StopAsyncIteration;
  },
};
const aenterImpl = (m: any) => {
  const f = Ty.lookupDunder(m, "__aenter__");
  if (f === undefined) raise(T.TypeError, `'${typeName(m)}' object does not support the asynchronous context manager protocol`);
  return f(m);
};
const aexitImpl = (m: any) => {
  const f = Ty.lookupDunder(m, "__aexit__");
  if (f === undefined) raise(T.TypeError, `'${typeName(m)}' object does not support the asynchronous context manager protocol (missed __aexit__ method)`);
  return builtin((t: any, v: any, tb: any) => f(m, t, v, tb), "__aexit__");
};
define("next", nextImpl, [1, 2]);
define("any", anyImpl);
define("all", allImpl);
define("callable", callable);
define("chr", chr);
define("ord", ord);
define("hex", radix("0x", 16));
define("oct", radix("0o", 8));
define("bin", radix("0b", 2));
define("format", formatImpl, [1, 2]);
define("vars", varsImpl, [0, 1]);
define("dir", Ty.dir, [0, 1]);
define("input", () => raise(T.EOFError, "EOF when reading a line"));

// Global-name lookup miss: builtins, else NameError.
export function gname(name: string): any {
  const v = builtins[name];
  if (v !== undefined && Object.prototype.hasOwnProperty.call(builtins, name)) return v;
  raiseNameError(name, `name '${name}' is not defined`);
}
/** Reading a local that is not bound; `lookups`: the methods that were to be looked up first, an object and a name each. */
export function unboundLocal(name: string, ...lookups: any[]): never {
  for (let i = 0; i < lookups.length; i += 2) getattr(lookups[i], lookups[i + 1]);
  raise(T.UnboundLocalError, `cannot access local variable '${name}' where it is not associated with a value`);
}
export function unboundFree(name: string): never {
  raiseNameError(name, `cannot access free variable '${name}' where it is not associated with a value in enclosing scope`);
}
