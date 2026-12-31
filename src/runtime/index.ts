// The runtime object handed to compiled modules, plus function creation and
// tracebacks.

import { INTR, readIntr, consumeCtrlC, takeFlush } from "./interrupt";
import { raiseCtrlC } from "./ctrlc";
import * as Obj from "./object";
import * as O from "./ops";
import * as F from "./format";
import * as Ty from "./types";
import * as B from "./builtins";
import * as M from "./modules";
import * as Arr from "./array";
import "./struct";
import "./zlib";
import "./json";
import "./memoryview";
import "./templatelib";
import "./re";
import "./numpy";
import "./numpy_random";
import "./numpy_linalg";
import "./numpy_fft";
import "./engine";
import "./progress-module";
import * as Prog from "./progress";
import "./raster";
import "./plot3d";
import "./mpcore";
import "./distances";
import "./algos-load";
import "./ld80";
import * as Cx from "./complex";
import * as FO from "./file-once";
import { cIntArg } from "./argconv";
import { admitHeap } from "./heap";
import { readSource } from "./source-coding";
O.complexHooks.pow = Cx.complexPow;

O.arrayHooks.cls = Arr.PyArray;
O.arrayHooks.get = Arr.arrayGetitem;
O.arrayHooks.set = Arr.arraySetitem;

const { T, raise, tuple, bindArgs, typeName } = Obj;

Error.stackTraceLimit = 200;

// ------------------------------------------------------------------ functions

// Create a Python function from a compiled implementation.  Simple
// signatures (positional parameters with optional defaults) call the
// implementation directly; others go through a binding wrapper.
export function defn(impl: any, name: string, qualname: string, module: string, defaults: any[] | null, kwdefaults: Obj.PyDict | null, sig: Obj.Signature, doc: any, g?: any): any {
  const simple = sig.vararg === null && sig.kwarg === null && sig.kwonly.length === 0;
  const isGen = impl.prototype !== undefined && Object.getPrototypeOf(impl) === GeneratorFunctionProto;
  let f = impl;
  if (simple && isGen) {
    // (a generator's or coroutine's arguments are checked at the call, as CPython's, not when it first runs: its
    // body, the prologue included, only runs then)
    const n = sig.args.length;
    f = function (...a: any[]) {
      if (a.length > n) Obj.tooManyArgs(f, a.length);
      if (a.length < n) {
        const d = f.__defaults__;
        if (a.length < n - (d === null ? 0 : d.length)) Obj.missingArg(f, sig.args[a.length]);
      }
      return impl(...a);
    };
    impl.$public = f;
  } else if (!simple) {
    f = function (...a: any[]) {
      return impl(...bindArgs(f.__name__, sig, a, [], [], f));
    };
    f.$kw = (pos: any[], names: string[], values: any[]) => impl(...bindArgs(f.__name__, sig, pos, names, values, f));
    f.$kwPos = true; // (bindArgs checks the count and makes *args one tuple: BIG_CALL)
    impl.$public = f;
    f.$impl = impl; // (the compiled code, whose frames are its calls': fakeOwnMiss)
  }
  // (code.co_flags: CO_GENERATOR, or CO_COROUTINE for async def, whose generators are coroutines)
  if (isGen) impl.prototype.$cls === T.coroutine ? (f.$isCoro = true) : (f.$isGen = true);
  // (and CPython 3.14's static flags, from where the def is: CO_NESTED inside a function, CO_METHOD directly in a
  // class body, CO_HAS_DOCSTRING with a docstring)
  const parts = qualname.split(".");
  f.$coFlags = (parts.includes("<locals>") ? 0x10 : 0) | (parts.length > 1 && parts[parts.length - 2] !== "<locals>" ? 0x8000000 : 0) | (doc !== null && doc !== undefined ? 0x4000000 : 0);
  f.$pyfn = true;
  f.$defn = true; // (a compiled function: its call errors are CPython's, bindArgs)
  f.$sig = sig;
  f.__name__ = name;
  f.__qualname__ = qualname;
  f.__module__ = module;
  f.__doc__ = doc;
  f.__defaults__ = defaults === null ? null : tuple(defaults);
  f.__kwdefaults__ = kwdefaults;
  f.$globals = g;
  // Generator and coroutine objects find their function's name through
  // their prototype (the generator function's `prototype`).
  if (impl.prototype !== undefined && Object.getPrototypeOf(impl) === GeneratorFunctionProto) impl.prototype.$fn = f;
  return f;
}
const GeneratorFunctionProto = Object.getPrototypeOf(function* () {});

// `async def`: generators of this function are coroutines.
export function markCoro(impl: any): any {
  impl.prototype.$cls = T.coroutine;
  return impl;
}

// `await x`: the iterator a JS yield* delegates to.
export function awaitIter(x: any): any {
  if (x !== null && typeof x === "object" && x[Symbol.toStringTag] === "Generator") {
    if (x.$cls === T.coroutine || x.$awaitable === true) {
      return O.delegateTo(x);
    }
    raise(T.TypeError, "'generator' object can't be awaited");
  }
  const f = Ty.lookupDunder(x, "__await__");
  if (f === undefined) raise(T.TypeError, `'${typeName(x)}' object can't be awaited`);
  const it = f(x);
  if (it instanceof Ty.CoroWrapper) return O.delegateTo(it.g);
  if (it !== null && typeof it === "object" && it[Symbol.toStringTag] === "Generator") {
    if (it.$cls === T.coroutine) raise(T.TypeError, "__await__() returned a coroutine");
    return O.delegateTo(it);
  }
  if (Ty.lookupDunder(it, "__next__") === undefined && !(it !== null && typeof it === "object" && typeof it.$next === "function")) raise(T.TypeError, `__await__() returned non-iterator of type '${typeName(it)}'`);
  return yieldFrom(it);
}


// Default for parameter `i` of `nargs` when the caller omitted it.
export function dflt(f: any, i: number, nargs: number, name: string): any {
  const d = (f.$public ?? f).__defaults__;
  const j = i - (nargs - (d === null ? 0 : d.length));
  if (d === null || j < 0) Obj.missingArg(f.$public ?? f, name);
  return d[j];
}
export function kwdflt(f: any, name: string): any {
  const d = (f.$public ?? f).__kwdefaults__;
  const v = d === null ? undefined : Obj.dictGet(d, name);
  if (v === undefined) Obj.missingArg(f.$public ?? f, name, true);
  return v;
}

// ------------------------------------------------------------------ calls with *args / **kwargs

// CPython's _PyObject_FunctionStr, which names the callee in keyword errors:
// "module.qualname()", or "qualname()" for a builtin's
function funcStr(f: any): string {
  let qual: any, mod: any;
  try {
    qual = Obj.getattr(f, "__qualname__", null);
    mod = Obj.getattr(f, "__module__", null);
  } catch {
    qual = null;
  }
  // (no __qualname__, as a callable instance: its str())
  if (qual === null) return F.str(f);
  return typeof mod === "string" && mod !== "builtins" ? `${mod}.${F.str(qual)}()` : `${F.str(qual)}()`;
}

// A call's keywords as CPython builds its keywords dict: `names`/`values` in the order written, with the keys so far
// as a dict's ($seen, by the keys' own __hash__ and __eq__, so 1 and 1.0 are the same key and an unhashable key
// raises as a dict key); a key that isn't a str is kept, and refused by kwDone, once every keyword is merged.
function kwSeen(names: any[]): Obj.PyDict {
  let d: Obj.PyDict | undefined = (names as any).$seen;
  if (d === undefined) {
    d = new Obj.PyDict();
    for (const k of names) Obj.dictSet(d, k, null);
    Object.defineProperty(names, "$seen", { value: d });
  }
  return d;
}

// (a key the dict has already: DICT_MERGE's KeyError, as format_kwargs_error reports it)
function kwTwice(f: any, key: any): void {
  raise(T.TypeError, `${f === undefined ? "" : funcStr(f) + " "}got multiple values for keyword argument '${F.str(key)}'`);
}

const NO_KEYS = {};
const KEYS_DONE = {};

// keys()'s result as list() would take it: an exact list or tuple by its items, anything else (a list subclass
// with its own __iter__ too) through its iterator
function kwKeys(out: any): any[] {
  const t = Obj.typeOf(out);
  if (t === T.list || t === T.tuple) return O.toArray(out);
  const it = O.iter(out);
  const keys: any[] = [];
  for (;;) {
    const k = O.next(it, KEYS_DONE);
    if (k === KEYS_DONE) return keys;
    keys.push(k);
  }
}

// Merge a ** mapping into a call's keywords, as CPython's DICT_MERGE (dict_merge, override 2): a dict whose type
// keeps dict's __iter__ by its items; any other mapping by its keys() (an attribute, so an instance's own keys
// too), every key taken before the first is looked at, then each key refused when given already, before its
// value is fetched. Any KeyError of one argument in the merge reads as a name given twice (format_kwargs_error).
export function kwMerge(names: any[], values: any[], mapping: any, f?: any): void {
  const seen = kwSeen(names);
  try {
    if (mapping instanceof Obj.PyDict && Obj.isOwnSlot(Obj.lookupType(Obj.typeOf(mapping), "__iter__"), Obj.lookupType(T.dict, "__iter__"))) {
      for (const [mk, v] of [...mapping.$m]) {
        const key = Obj.dictKeyOf(mapping, mk);
        // (the hash the dict holds for it, never computed again, as CPython's DICT_MERGE copies a dict's entries)
        const h = mk !== null && typeof mk === "object" && (typeof mk.h === "number" || typeof mk.h === "bigint") ? mk.h : undefined;
        if (Obj.dictGet(seen, key, h) !== undefined) kwTwice(f, key);
        Obj.dictSet(seen, key, null, h);
        names.push(key);
        values.push(v);
      }
      return;
    }
    const keysFn = Obj.getattr(mapping, "keys", NO_KEYS);
    if (keysFn === NO_KEYS) raise(T.TypeError, `${f === undefined ? "" : funcStr(f) + " "}argument after ** must be a mapping, not ${typeName(mapping)}`);
    const out = Obj.callObj(keysFn, []);
    if (Ty.lookupDunder(out, "__iter__") === undefined && Ty.lookupDunder(out, "__getitem__") === undefined) {
      raise(T.TypeError, `${typeName(mapping)}.keys() returned a non-iterable (type ${typeName(out)})`);
    }
    for (const key of kwKeys(out)) {
      if (Obj.dictGet(seen, key) !== undefined) kwTwice(f, key);
      const v = O.getitem(mapping, key);
      Obj.dictSet(seen, key, null);
      names.push(key);
      values.push(v);
    }
  } catch (e: any) {
    const x = Obj.toPyExc(e);
    if (!Obj.isinstance(x, T.KeyError)) throw e;
    const args = Obj.getattr(x, "args", null);
    if (!(Array.isArray(args) && args.length === 1)) throw e;
    kwTwice(f, args[0]);
  }
}

// A group of keywords written one after another (k=v, ...), their values evaluated before it is added, as CPython's
// BUILD_MAP before its DICT_MERGE: a name a mapping gave already refused.
export function kwAdds(names: any[], values: any[], keys: string[], vs: any[], f?: any): void {
  const seen = kwSeen(names);
  for (let i = 0; i < keys.length; i++) {
    if (Obj.dictGet(seen, keys[i]) !== undefined) kwTwice(f, keys[i]);
    Obj.dictSet(seen, keys[i], null);
    names.push(keys[i]);
    values.push(vs[i]);
  }
}

// (every keyword merged: the callee's check, so a callee that isn't callable is reported as such by the call: a key
// that isn't a str refused; a str subclass's key passed as its str)
export function kwDone(names: any[], f?: any): void {
  if (f !== undefined && typeof f !== "function" && Obj.lookupType(Obj.typeOf(f), "__call__") === undefined) return;
  for (let i = 0; i < names.length; i++) {
    const k = names[i];
    if (typeof k === "string") continue;
    // (a str subclass's key as its str only when its type keeps str's __hash__ and __eq__: then it is the same key as
    // that str; one with its own is a key of its own, which the call can't pass by name, so refused as before)
    const kt = k instanceof Obj.PrimBox && typeof k.$v === "string" && Obj.isinstance(k, T.str) ? Obj.typeOf(k) : null;
    if (kt === null) raise(T.TypeError, "keywords must be strings");
    // (a str subclass is a keyword, matched by its str, and kept as it was for a **kwargs dict ($keys), as CPython's
    // call passes the mapping's own key objects)
    ((names as any).$keys ??= [])[i] = k;
    names[i] = k.$v;
  }
}

// A lone *iterable argument, made the call's positional arguments when the call is made (after its keywords), as
// CPython's CALL_FUNCTION_EX
export function starArgs(x: any, f: any): any[] {
  if (Ty.lookupDunder(x, "__iter__") === undefined && Ty.lookupDunder(x, "__getitem__") === undefined && !Array.isArray(x) && typeof x !== "string") {
    raise(T.TypeError, `${funcStr(f)} argument after * must be an iterable, not ${typeName(x)}`);
  }
  return O.toArray(x);
}
// The call's check of the merged keywords' names (see kwMerge).
export function kwCheck(names: string[]): void {
  if ((names as any).$nonString === true) raise(T.TypeError, "keywords must be strings");
}

export function callEx(f: any, pos: any[], names: string[], values: any[], maps: any[]): any {
  for (const m of maps) kwMerge(names, values, m, f);
  kwDone(names, f);
  return Obj.callKw(f, pos, names, values);
}

export function dictOf(...kv: any[]): Obj.PyDict {
  const d = new Obj.PyDict();
  for (let i = 0; i < kv.length; i += 2) Obj.dictSet(d, kv[i], kv[i + 1]);
  return d;
}

// `yield from x`: a JS iterable delegating to x.  Generators delegate
// natively; anything else gets an adaptor that forwards send() and throw()
// and turns StopIteration(value) into the result of the `yield from`.
// (a list or tuple too through its own iterator, as CPython's: send() of a value is that iterator's missing send's
// AttributeError, throw() CLEANUP_THROW's; the result a StopIteration's stored value, whatever its args became)
export function yieldFrom(x: any): any {
  const it = O.iter(x);
  if (it instanceof O.GenIter) return O.delegateTo(it.g);
  const target = it instanceof O.ProtoIter ? it.o : it instanceof O.SlotIter ? it.it : it;
  const plain = it instanceof O.ListIter && Array.isArray(x) && ((x as any).$cls === undefined);
  if (plain) return new ListDelegate(it);
  // (the StopIteration's stored value, as CPython reads its value field: never a subclass's value property)
  const stop = (e: any) => ({ done: true, value: e.$value ?? null });
  const step = (f: () => any) => {
    try {
      return { done: false, value: f() };
    } catch (e: any) {
      adaptor.live = false;
      if (Obj.isinstance(e, T.StopIteration)) return stop(e);
      throw e;
    }
  };
  const adaptor: any = {
    live: true,
    [Symbol.iterator]() {
      return adaptor;
    },
    next(v: any) {
      if (v !== undefined && v !== null) return step(() => Obj.callObj(Obj.getattr(target, "send"), [v]));
      if (it instanceof O.ProtoIter) return step(() => it.nx(it.o));
      return step(() => {
        O.lastStop.e = null;
        const r = it.$next();
        if (r === Obj.DONE) throw O.lastStop.e ?? Obj.markRaised(T.StopIteration());
        return r;
      });
    },
    throw(e: any) {
      // generator.throw(typ, val): a delegate's own throw() gets the
      // arguments unchanged, as in CPython.
      // (a GeneratorExit closes the delegate, as CPython's: never its throw(), however it was thrown in)
      if (Obj.isinstance(e, T.GeneratorExit)) {
        const c = Obj.getattr(target, "close", null);
        if (c !== null) Obj.callObj(c, []);
        throw e;
      }
      const raw = e?.$rawThrow;
      if (raw !== undefined) {
        const t0 = Obj.getattr(target, "throw", null);
        if (t0 !== null) return step(() => Obj.callObj(t0, raw));
        if (raw.invalid) throw Obj.markRaised(Obj.T.TypeError(raw.invalid));
      }
      const t = Obj.getattr(target, "throw", null);
      // CPython's CLEANUP_THROW: a StopIteration thrown in at a `yield from`
      // ends it with that value.
      if (t === null) adaptor.live = false;
      if (t === null && Obj.isinstance(e, T.StopIteration)) return stop(e);
      if (t === null) throw e;
      return step(() => Obj.callObj(t, [e]));
    },
    return(v: any) {
      const c = Obj.getattr(target, "close", null);
      if (c !== null) Obj.callObj(c, []);
      return { done: true, value: v };
    },
  };
  return adaptor;
}

// The value of a `yield from` that delegated natively with yield*.  When the
// delegating generator is being closed and the inner one swallowed the
// GeneratorExit and returned, CPython still raises GeneratorExit here.
export function yfr(v: any): any {
  if (O.closing.e !== null) throw O.closing.e;
  return v ?? null;
}

// (a context manager's hooks as CPython 3.14's: __exit__ looked up and bound, then __enter__, then __enter__
// called; each bound as a special method is (a function, a staticmethod or classmethod, a callable object, a
// descriptor's __get__, run at the lookup). The emitted code asks for __exit__ first: withExit binds both, in that
// order, and leaves the bound __enter__ for withEnter)
function bindHook(m: any, name: string): (...args: any[]) => any {
  const raw = Obj.lookupType(Obj.typeOf(m), name);
  if (typeof raw === "function") {
    const f = Obj.dunderFn(raw);
    return (...args: any[]) => f(m, ...args);
  }
  const g = raw !== null && typeof raw === "object" ? Obj.lookupType(Obj.typeOf(raw), "__get__") : undefined;
  const bound = g !== undefined ? Obj.callDescrGet(g, raw, m, Obj.typeOf(m)) : raw;
  return (...args: any[]) => Obj.callObj(bound, args);
}
let pendingEnter: [any, (...args: any[]) => any] | null = null;
const protocolMissing = (m: any, hook: string) => raise(T.TypeError, `'${Obj.typeOf(m).$qualname ?? typeName(m)}' object does not support the context manager protocol (missed ${hook} method)`);
const enterMissing = (m: any) => protocolMissing(m, "__enter__");
export function withEnter(m: any): any {
  let f: (...args: any[]) => any;
  if (pendingEnter !== null && pendingEnter[0] === m) {
    f = pendingEnter[1];
    pendingEnter = null;
  } else {
    pendingEnter = null;
    if (Obj.lookupType(Obj.typeOf(m), "__enter__") === undefined) enterMissing(m);
    f = bindHook(m, "__enter__");
  }
  return f();
}
export function withExit(m: any): (t: any, v: any, tb: any) => any {
  pendingEnter = null;
  if (Obj.lookupType(Obj.typeOf(m), "__exit__") === undefined) protocolMissing(m, "__exit__");
  const f = bindHook(m, "__exit__");
  if (Obj.lookupType(Obj.typeOf(m), "__enter__") === undefined) enterMissing(m);
  const enter = bindHook(m, "__enter__");
  pendingEnter = [m, enter];
  // (the traceback, as CPython hands it over: the emitted code passes null)
  return (t, v, tb) => f(t, v, tb ?? (v === null || v === undefined ? null : Obj.hooks.traceback(v)));
}

// A bare `raise` outside any except clause of its own function: the
// exception being handled, as in CPython, if a caller is handling one.
// A bare `raise`. The exception's traceback, from the frame that caught it,
// goes on outward from the frame re-raising it, as CPython's: its frames now
// are the stack's at the raise, but for the frame re-raising it, which
// CPython doesn't add (in a helper the handler calls too), then those it had
// from where it was caught in. (A generator resumed elsewhere since the
// catch has new callers.) Where the frames it had can't be told, it keeps
// its stack, as before.
export function reraise(): any {
  const e = Obj.currentExc();
  if (e === null) return Obj.newException(T.RuntimeError, ["No active exception to reraise"]);
  if (e.$tb !== undefined && e.$caught !== undefined && e.$caught.tb === e.$tb) {
    let inner: Frame[] | null = null;
    try {
      inner = caughtFrames(e);
    } catch {}
    if (inner !== null) {
      const tb: any = {};
      Error.captureStackTrace(tb, reraise);
      setFrames(e, tb, inner, true, null, true);
    }
  }
  return e;
}

// An exception's frames from now on: the stack's (tb, captured) outside,
// without its innermost frame if `drop` (the one re-raising it), then
// `inner`; kept to the stack limit's frames, its innermost: past it, or
// with the stack itself cut, the record is cut, and format_exc refuses
// rather than show part of it (HARD-96A-1). A refusal's reason, `why`,
// when its frames can't be known at all.
// (outward: the frames inner are those it had, and the stack's are outside them, Raised's outer; it goes on from the
// frame dropped, or else from inFrame)
function setFrames(e: any, tb: any, inner: Frame[], drop: boolean, why: string | null, outward = false, inFrame?: string): void {
  const sites = sitesOf(tb);
  const now = pyFrames(sites);
  let frames = (drop ? now.slice(0, -1) : now).concat(inner);
  const max = Error.stackTraceLimit;
  // (frames that can't be known are no less cut)
  let cut = sitesCut(sites) || why !== null;
  if (frames.length > max) {
    frames = frames.slice(frames.length - max);
    cut = true;
  }
  Object.defineProperty(e, "$tb", { value: tb, writable: true, enumerable: false, configurable: true });
  const more = outward ? { outer: Math.max(0, frames.length - inner.length), inFrame: drop ? now[now.length - 1]?.fn : inFrame, none: inner.length === 0 } : {};
  Object.defineProperty(e, "$reraised", { value: { tb, frames, cut, why, ...more }, writable: true, enumerable: false, configurable: true });
}

// A generator resuming, with an exception it is handling (an except clause
// or a finally it paused in): its traceback's outer frames are its new
// callers', from here, as CPython's tb chain when it propagates on (by
// itself, after a finally or an unmatched except, or re-raised): the
// frames it had from the generator in, after the stack now; and the
// generator stays the frame that caught it (CORR-6AF-2). Where its frames
// can't be told, they are refused from now on, never left stale.
Obj.hooks.excResumed = (e: any) => {
  if (e === null || typeof e !== "object" || e.$tb === undefined) return;
  const c = e.$caught, state = stateOf(e);
  let inner: Frame[] | null = null;
  let why: string | null = null;
  try {
    inner = caughtFrames(e);
  } catch (x: any) {
    why = c === undefined ? "it was not caught since it was raised" : String(Obj.toPyExc(x).args?.[0] ?? "").replace(/^which frame caught this exception is unknown: /, "");
  }
  const tb: any = {};
  Error.captureStackTrace(tb);
  if (c?.from === true) {
    // (its __traceback__ was assigned since it was caught)
    setFrames(e, tb, inner ?? [], false, inner === null ? why : null, true, raisedFrames(state).inFrame);
    e.$caught = { ...c, tb };
    return;
  }
  setFrames(e, tb, inner ?? [], false, inner === null ? why : null);
  if (inner !== null && inner.length) Object.defineProperty(e, "$caught", { value: { tb, frame: inner[0] }, writable: true, enumerable: false, configurable: true });
  else if (c !== undefined) e.$caught = { ...c, tb }; // (a new record: a traceback object may hold the old one)
};
// A StopIteration the generator's frame let out (PEP 479 makes it the
// cause of a RuntimeError): the runtime caught it, as the generator's frame
// ended, so its traceback is the frames from the generator's in, the
// generator's being the one after the stack here (CORR-581-1). Where that
// can't be told, it stays refused, as any the runtime caught.
Obj.hooks.genRaised = (e: any) => {
  if (e === null || typeof e !== "object" || e.$tb === undefined) return;
  const { frames, cut } = raisedFrames(e);
  if (cut) return;
  const here: any = {};
  Error.captureStackTrace(here);
  const sites = sitesOf(here);
  if (sitesCut(sites)) return;
  const now = pyFrames(sites);
  const gen = frames[now.length];
  if (gen === undefined || (now.length && frames[now.length - 1].fn !== now[now.length - 1].fn)) return;
  Object.defineProperty(e, "$caught", { value: { tb: e.$tb, frame: gen }, writable: true, enumerable: false, configurable: true });
};
// An exception thrown into a generator (throw(), close()'s GeneratorExit)
// is raised at the generator's yield, whose line isn't known here: its
// frames are refused from now on, never the stale ones it had.
Obj.hooks.excThrown = (e: any) => {
  if (e === null || typeof e !== "object" || e.$cls === undefined) return;
  Obj.markRaised(e);
  const tb: any = {};
  Error.captureStackTrace(tb);
  setFrames(e, tb, [], false, "it was thrown into a generator, at a yield whose line is not kept");
};

// ------------------------------------------------------------------ globals, locals, exec, eval

// dir() at a module's top level: its names, and a lazy namespace's names that aren't loaded yet (Sage mode's session,
// lib/_sage_lazy.py _Session), which a use would load; exec's separate locals list only themselves
export function dirModule(g: any): any[] {
  const ks = sortedKeys(Obj.moduleLocals(g));
  const more = lazyUnloaded(g);
  return more.length ? [...new Set([...ks, ...more])].sort() : ks;
}
// (tab completion: src/interactive.ts)
export const lazyUnloaded = Ty.lazyUnloaded;
export function sortedKeys(d: any): any[] {
  if (Obj.typeOf(d) === T.dict) return O.toArray(d).sort();
  const a = mappingKeys(d);
  Ty.sortList(a, null, false);
  return a;
}
// dir() over exec's locals mapping: its keys(), as CPython's PyMapping_Keys,
// read one at a time against a budget of the list CPython would build (a
// repeated key counts each time): past it, a MemoryError, never the heap
// running out (HARD-5F6-1)
function mappingKeys(d: any): any[] {
  const ks = Obj.callObj(Obj.getattr(d, "keys"), []);
  if (Ty.lookupDunder(ks, "__iter__") === undefined && Ty.lookupDunder(ks, "__getitem__") === undefined) raise(T.TypeError, `${typeName(d)}.keys() returned a non-iterable (type ${typeName(ks)})`);
  // (bytes: a list slot and an object's header per key, a string's chars)
  const budget = M.heapLimit() / 8;
  let work = 0;
  const a: any[] = [];
  const it = O.iter(ks);
  for (let v = it.$next(); v !== Obj.DONE; v = it.$next()) {
    work += 64 + (typeof v === "string" ? 2 * v.length : 0);
    if (work > budget) raise(T.MemoryError, `${typeName(d)}.keys() is too long to list`);
    a.push(v);
  }
  return a;
}

export function localsDict(names: string[], values: any[]): Obj.PyDict {
  const d = new Obj.PyDict();
  names.forEach((n, i) => {
    if (values[i] !== undefined) Obj.dictSet(d, n, values[i]);
  });
  return d;
}

// The namespace exec/eval code runs in: explicit globals (and locals), or
// the caller's module plus, inside a function, a snapshot of its locals.
function execNamespace(globals: any, locals: any, g: any, callerLocals: any, bl?: any, closure?: { v: any; src: any }, fn = "exec"): any {
  // (as CPython's, each in its builtin's order and words: eval's locals, then its globals (a mapping that isn't a dict
  // told to use the locals); exec's globals, then its locals; then the globals' __builtins__, and exec's closure)
  const given = (x: any) => x !== undefined && x !== null;
  const mapping = (x: any) => x instanceof Obj.PyDict || Ty.lookupDunder(x, "__getitem__") !== undefined;
  if (fn === "eval") {
    if (given(locals) && !mapping(locals)) raise(T.TypeError, "locals must be a mapping");
    if (given(globals) && !(globals instanceof Obj.PyDict)) raise(T.TypeError, mapping(globals) ? "globals must be a real dict; try eval(expr, {}, mapping)" : "globals must be a dict");
  } else {
    if (given(globals) && !(globals instanceof Obj.PyDict)) raise(T.TypeError, `exec() globals must be a dict, not ${typeName(globals)}`);
    if (given(locals) && !mapping(locals)) raise(T.TypeError, `locals must be a mapping or None, not ${typeName(locals)}`);
  }
  // (as CPython's exec/eval: the builtins module's dict, not the module)
  // (the calling code's builtins, CPython's frame builtins, CORR-6C9-2)
  if (given(globals) && Obj.dictGet(globals, "__builtins__") === undefined) Obj.dictSet(globals, "__builtins__", M.builtinsObject(bl));
  // (a closure, only for a code object with free variables, which none here has: CPython's two refusals)
  if (closure !== undefined && closure.v !== undefined && closure.v !== null) raise(T.TypeError, closure.src instanceof CodeObject ? "cannot use a closure with this code object" : "closure can only be used when source is a code object");
  // (the caller's locals, made only when used: the compiler passes a function for them)
  if (typeof callerLocals === "function") callerLocals = globals !== undefined && globals !== null ? null : callerLocals();
  if (globals !== undefined && globals !== null) {
    const ns = Obj.namespaceOf(globals);
    if (locals !== undefined && locals !== null && locals !== globals) return layered(localsNamespace(locals), ns);
    // (a dict subclass as both: its own methods for the names, as locals,
    // and its storage behind them, as LOAD_NAME's globals, CORR-FBF-2)
    return Obj.typeOf(globals) === T.dict ? ns : layered(mappingNamespace(globals), ns);
  }
  if (g === null || g === undefined) g = callerNamespace(fn);
  if (g === null || g === undefined) g = Obj.dictGet(M.sysModules, "__main__") ?? Ty.newModule("__main__");
  // (explicit locals over the real globals: an exec inside exec's top level
  // reads its locals, then the globals, never the outer locals, CORR-C0F-3)
  if (locals !== undefined && locals !== null) return layered(localsNamespace(locals), Obj.realGlobals(g));
  // (a class body's prepared namespace through its own methods, CORR-6C9-3)
  if (callerLocals !== null && callerLocals !== undefined) return layered(localsNamespace(callerLocals), g);
  return g;
}
// exec/eval's locals: an exact dict's storage, else the mapping itself,
// which CPython's LOAD_NAME, STORE_NAME and DELETE_NAME use through
// __getitem__, __setitem__ and __delitem__ (a dict subclass's too)
function localsNamespace(m: any): any {
  return Obj.typeOf(m) === T.dict ? Obj.namespaceOf(m) : mappingNamespace(m);
}
const NS_MAPPING = Symbol("a namespace over a mapping");
function mappingNamespace(m: any): any {
  const get = (k: string): any => {
    try {
      return O.getitem(m, k);
    } catch (e) {
      // (a KeyError, or a subclass's, means unbound here: the globals next)
      if (Obj.isinstance(e, T.KeyError)) return undefined;
      throw e;
    }
  };
  return new Proxy(Object.create(null), {
    get: (_t, k) => (typeof k === "string" ? get(k) : k === NS_MAPPING ? true : k === Obj.NS_DICT ? m : undefined),
    set: (_t, k, v) => (typeof k === "string" && O.setitem(m, k, v), true),
    has: (_t, k) => typeof k === "string" && get(k) !== undefined,
    deleteProperty: (_t, k) => {
      if (typeof k !== "string") return true;
      // (any failure, as DELETE_NAME's, is the name's NameError)
      try {
        O.delitem(m, k);
      } catch {
        Obj.raiseNameError(k, `name '${k}' is not defined`);
      }
      return true;
    },
    ownKeys: () => [...new Set(mappingKeys(m).filter((k: any) => typeof k === "string"))],
    getOwnPropertyDescriptor: (_t, k) => {
      const v = typeof k === "string" ? get(k) : undefined;
      return v === undefined ? undefined : { value: v, writable: true, enumerable: true, configurable: true };
    },
  });
}
const NS_FRONT = Symbol("the locals of a layered namespace, as a namespace");
// `from __future__ import annotations` at a module's top level: its
// __annotations__ made only if its namespace (exec's locals, when separate)
// has none, as CPython's SETUP_ANNOTATIONS; an existing mapping kept
export function setupAnnotations(g: any): void {
  const ns = g[NS_FRONT] ?? g;
  const v = ns[NS_MAPPING] === true ? ns.__annotations__ : Object.prototype.hasOwnProperty.call(ns, "__annotations__") ? ns.__annotations__ : undefined;
  if (v === undefined) g.__annotations__ = Obj.newDict();
}
// Reads see `front` then `back`; writes go to `front`.
function layered(front: any, back: any): any {
  // (a mapping's binding: one __getitem__, not one for `in` and another)
  const own = front[NS_MAPPING] === true ? (k: any) => front[k] : (k: any) => (k in front ? front[k] : undefined);
  const read = (k: any) => {
    const v = own(k);
    return v !== undefined ? v : back[k];
  };
  return new Proxy(Object.create(null), {
    get: (_t, k) => (k === Obj.NS_GLOBALS ? back : k === Obj.NS_LOCALS ? Obj.globalsDict(front) : k === NS_FRONT ? front : k === Obj.NS_DICT ? undefined : read(k)),
    set: (_t, k, v) => { if (typeof k === "string" && k.charCodeAt(0) === 36) raise(T.TypeError, `name '${k}' is reserved`); front[k] = v; return true; },
    has: (_t, k) => k in front || k in back,
    // (del deletes from the locals only: unbound there, the NameError even
    // when the globals bind it, as DELETE_NAME)
    deleteProperty: (_t, k) => {
      if (typeof k === "string" && front[NS_MAPPING] !== true && own(k) === undefined) Obj.raiseNameError(k, `name '${k}' is not defined`);
      delete front[k];
      return true;
    },
    ownKeys: () => [...new Set([...Reflect.ownKeys(front), ...Reflect.ownKeys(back)])],
    getOwnPropertyDescriptor: (_t, k) => {
      const v = read(k);
      return v === undefined ? undefined : { value: v, writable: true, enumerable: true, configurable: true };
    },
  });
}
// `del name` of a name unbound there (a builtin's too)
export function unboundName(k: string): never {
  return Obj.raiseNameError(k, `name '${k}' is not defined`);
}
// A class body's __module__: its __name__, as LOAD_NAME there, the globals'
// (not exec's locals) and then the builtins'
export function classModule(g: any, b: any): any {
  return M.nameLoad(g, b, "__name__");
}
// The globals a function's code reads (LOAD_GLOBAL): a dict subclass's
// through its __getitem__, a KeyError meaning the builtins next, as
// CPython's when the globals aren't an exact dict; the storage otherwise,
// and for writes and deletes always
export function globalLoads(G: any): any {
  const d = G[Obj.NS_DICT];
  if (d === undefined || Obj.typeOf(d) === T.dict) return G;
  return new Proxy(Object.create(null), {
    get: (_t, k) => {
      if (typeof k !== "string") return G[k];
      try {
        return O.getitem(d, k);
      } catch (e) {
        if (Obj.isinstance(e, T.KeyError)) return undefined;
        throw e;
      }
    },
  });
}
// `del name` at a module's top level, or of a name declared global
export function delName(ns: any, k: string): void {
  // (a lazy namespace, Sage mode's session: the name is deleted for good, a later use a NameError rather than its
  // domain loaded again; one of its names not loaded yet deletes as a bound one does, lib/_sage_lazy.py _Session)
  const lazy = ns[Obj.NS_GLOBALS] === undefined ? ns[Obj.NS_LAZY] : undefined;
  if (lazy !== undefined) {
    const unloaded = Obj.callObj(Obj.getattr(lazy, "_delete"), [k]) === true;
    if (ns[k] === undefined && !unloaded) Obj.raiseNameError(k, `name '${k}' is not defined`);
    delete ns[k];
    return;
  }
  // (a layered namespace checks its locals itself; elsewhere a builtin's
  // name is unbound too, unlike a load's, CPython's DELETE_NAME/GLOBAL)
  if (ns[Obj.NS_GLOBALS] === undefined && ns[k] === undefined) Obj.raiseNameError(k, `name '${k}' is not defined`);
  delete ns[k];
}

// sage: Sage source, which exec and eval compile in Sage mode
// (mode "frame": a frame's f_code, sys._getframe's, which has no code to run)
export class CodeObject {
  // (the filename object compile() was given when it is not the plain string: a str subclass, kept as CPython keeps it)
  filenameObj: any = undefined;
  /** compile()'s optimize: 1 drops assert statements, 2 docstrings too (-1 and 0: neither) */
  optimize = -1;
  /** compiled under `from __future__ import annotations` by compile()'s flag, or its caller's code */
  /** the __future__ features it is compiled with, their CO_ flags (src/frontend.ts), and co_flags' other compile() flags */
  future = 0;
  constructor(public src: string, public filename: string, public mode: string, public sage = false, public name = "<module>") {}
}
const codeType = Ty.builtinTypeFor("code", CodeObject, "builtins", () => raise(T.TypeError, "cannot create 'code' objects"));
Ty.getset(codeType, "co_filename", (c) => c.filenameObj ?? c.filename);
Ty.getset(codeType, "co_name", (c) => c.name);
Ty.getset(codeType, "co_flags", (c) => (c.mode === "frame" ? raise(T.NotImplementedError, "co_flags of a frame's code object is not supported yet") : c.future));

function sourceOf(src: any, fn: string, filename = "<string>"): [string, string] {
  if (src instanceof CodeObject && src.mode === "frame") raise(T.NotImplementedError, `${fn}() of a frame's code object: sys._getframe's frames have no code to run`);
  if (src instanceof CodeObject) return [src.src, src.filename];
  // (bytes: in the codec a coding declaration names, PEP 263, else UTF-8)
  // (a buffer that is not contiguous, a memoryview with steps, is no source, as in CPython)
  const buf = src instanceof Obj.PyBytes ? src.a.subarray(0, src.n) : O.bufferViewOf(src);
  if (buf !== undefined) return [readSource(buf, filename, "string"), filename];
  if (src instanceof Obj.StrLayout) src = src.$v; // (a str subclass: its own characters)
  if (typeof src !== "string") raise(T.TypeError, `${fn}() arg 1 must be a string, bytes or ${fn === "compile" ? "AST" : "code"} object`);
  // (its UTF-8, as CPython's tokenizer reads it: a lone surrogate's UnicodeEncodeError, before a NUL's refusal)
  if (/\p{Surrogate}/u.test(src)) Ty.encode(src, "utf-8");
  if (src.includes("\0")) raise(T.SyntaxError, "source code string cannot contain null bytes");
  return [src, filename];
}
// (U+FEFF at the start: a byte order mark in bytes, one taken off; in a str, or after that one, a character no source
// may have, as in CPython, whose tokenizer looks for a mark in bytes and files only)
function withoutMark(text: string, src: any, filename: string): string {
  if (text.charCodeAt(0) !== 0xfeff || src instanceof CodeObject) return text;
  if (typeof src !== "string" && !(src instanceof Obj.StrLayout)) text = text.slice(1);
  if (text.charCodeAt(0) !== 0xfeff) return text;
  const line = /^[^\r\n]*/.exec(text)![0];
  throw Obj.raiseExc(T.SyntaxError("invalid non-printable character U+FEFF", Obj.tuple([filename, 1, 1, line, 1, 1])));
}

// (what compile() was told of a code object's source; a source string's is only what its caller's code passes on)
const compiledAs = (src: any, future: number) => (src instanceof CodeObject ? { warned: true, optimize: src.optimize, future: src.future } : { warned: false, future: future || callerFuture() });
export function execIn(src: any, globals: any, locals: any, g: any, callerLocals: any, bl?: any, closure?: any, future = 0): any {
  const ns = execNamespace(globals, locals, g, callerLocals, bl, { v: closure, src });
  const [text, filename] = sourceOf(src, "exec");
  const sage = src instanceof CodeObject && src.sage;
  // (a code object's source was compiled, and warned of, by compile(): CPython warns there only)
  M.loader.exec(withoutMark(text, src, filename), ns, src instanceof CodeObject && (src.mode === "single" || src.mode === "cell") ? src.mode : "exec", filename, { sage, expression: src instanceof CodeObject && src.mode === "eval", ...compiledAs(src, future) });
  return null;
}
// (the namespace, its checks and __builtins__ first, then the source, as CPython's builtin_eval_impl; a code object
// compiled to exec or single runs as exec would, None its value)
export function evalIn(src: any, globals: any, locals: any, g: any, callerLocals: any, bl?: any, future = 0): any {
  const ns = execNamespace(globals, locals, g, callerLocals, bl, undefined, "eval");
  const [text, filename] = sourceOf(src, "eval");
  const sage = src instanceof CodeObject && src.sage;
  if (src instanceof CodeObject && src.mode !== "eval") {
    M.loader.exec(text, ns, src.mode, filename, { sage, ...compiledAs(src, future) });
    return null;
  }
  return M.loader.exec(withoutMark(text.replace(/^[ \t]+/, ""), src, filename), ns, "eval", filename, { sage, ...compiledAs(src, future) });
}
// (compile()'s filename as CPython's PyUnicode_FSDecoder takes it: a str or str subclass kept as the object itself
// (co_filename is it), bytes decoded as os.fsdecode does, or an os.PathLike's __fspath__ result; a NUL anywhere is
// ValueError; anything else is CPython's TypeError, its type names cut at 200 characters as CPython's %.200s does.
// A __fspath__ that is None, or whose lookup raises, is no path (PyOS_FSPath's TypeError); an error raised by the
// method itself propagates. String() of a str subclass or bytes object was "[object Object]")
function fsTypeName(o: any): string {
  return typeName(o).slice(0, 200);
}
function compileFilename(f: any): [string, any] {
  let o = f;
  if (typeof o !== "string" && !Obj.isinstance(o, T.str) && !Obj.isinstance(o, T.bytes)) {
    const noPath = () => raise(T.TypeError, `expected str, bytes or os.PathLike object, not ${fsTypeName(f)}`);
    const tf = Obj.typeOf(f);
    const raw = Obj.lookupType(tf, "__fspath__");
    if (raw === undefined || raw === null) noPath();
    if (typeof raw === "function" || (typeof raw === "object" && raw.asDunder !== undefined)) o = O.lookupSpecial(f, "__fspath__")(f);
    else {
      // (a descriptor bound first, as _PyObject_LookupSpecial binds it: an error there, or a None result, is no path;
      // only then called, so an error inside the method itself propagates)
      let bound: any;
      try {
        const get = Obj.lookupType(Obj.typeOf(raw), "__get__");
        bound = get !== undefined ? Obj.callObj(get, [raw, f, tf]) : raw;
      } catch {
        bound = null;
      }
      if (bound === null || bound === undefined) noPath();
      o = Obj.callObj(bound, []);
    }
    if (typeof o !== "string" && !Obj.isinstance(o, T.str) && !Obj.isinstance(o, T.bytes)) raise(T.TypeError, `expected ${fsTypeName(f)}.__fspath__() to return str or bytes, not ${fsTypeName(o)}`);
  }
  let text: string;
  let obj: any = o;
  if (typeof o === "string") text = o;
  else if (Obj.isinstance(o, T.str)) text = Obj.unbox(o);
  else {
    const raw = new Uint8Array(O.bufferOf(o)!);
    if (raw.includes(0)) raise(T.ValueError, "embedded null character");
    text = Ty.decode(new Obj.PyBytes(raw), "utf-8", "surrogateescape");
    obj = text;
  }
  if (text.includes("\0")) raise(T.ValueError, "embedded null character");
  return [text, obj];
}
function compileSource(src: any, rawFilename: any, mode: any, sage: boolean, optimize = -1, future = 0, how: { topAwait?: boolean; noImpliedDedent?: boolean } = {}): CodeObject {
  const [filename, filenameObj] = compileFilename(rawFilename);
  if (typeof mode !== "string" && !Obj.isinstance(mode, T.str)) raise(T.TypeError, `compile() argument 'mode' must be str, not ${mode === null ? "None" : typeName(mode)}`);
  if (typeof mode !== "string") mode = Obj.unbox(mode);
  // ("cell", Sage code only: a notebook cell's rule, its final expression shown through the display hook (compile.ts
  //  displayLast), for a LaTeX sageblock's last-line value; compile() itself keeps CPython's three modes)
  // (the mode checked before the source is read, as CPython's: a coding declaration's error comes after it)
  if (mode !== "exec" && mode !== "eval" && mode !== "single" && !(sage && mode === "cell")) raise(T.ValueError, "compile() mode must be 'exec', 'eval' or 'single'");
  const text = withoutMark(sourceOf(src, "compile", filename)[0], src, filename);
  const own = M.loader.exec(text, null, mode === "eval" ? "check-eval" : mode === "single" ? "check-single" : "check", filename, { sage, optimize, future, ...how });
  const code = new CodeObject(text, filename, mode, sage);
  // (code compiled again, or run: what compile()'s optimize dropped stays dropped)
  code.optimize = src instanceof CodeObject && optimize < 0 ? src.optimize : optimize;
  code.future = own | future | (src instanceof CodeObject ? src.future : 0);
  if (filenameObj !== filename) code.filenameObj = filenameObj;
  return code;
}
// (compile(source, filename, mode, flags=0, dont_inherit=False, optimize=-1, *, _feature_version=-1): the arguments
// laid out before any is converted, as CPython's argument clinic does, so a missing mode never runs a filename's
// __fspath__: the count of all, then of the positional ones, the first one missing, then one given twice or unknown)
const COMPILE_ARGS = ["source", "filename", "mode", "flags", "dont_inherit", "optimize", "_feature_version"];
function compileArgs(pos: any[], name: string, names: string[] = [], values: any[] = []): any[] {
  const given = pos.length + names.length;
  if (given > 7) raise(T.TypeError, `${name}() takes at most 7 ${pos.length ? "" : "keyword "}arguments (${given} given)`);
  if (pos.length > 6) raise(T.TypeError, `${name}() takes at most 6 positional arguments (${pos.length} given)`);
  const args = [...pos];
  for (let i = pos.length; i < 7; i++) {
    const at = names.indexOf(COMPILE_ARGS[i]);
    if (at >= 0) args[i] = values[at];
    else if (i < 3) raise(T.TypeError, `${name}() missing required argument '${COMPILE_ARGS[i]}' (pos ${i + 1})`);
  }
  for (let i = 0; i < pos.length; i++) if (names.includes(COMPILE_ARGS[i])) raise(T.TypeError, `argument for ${name}() given by name ('${COMPILE_ARGS[i]}') and position (${i + 1})`);
  for (const k of names) if (!COMPILE_ARGS.includes(k)) Obj.unexpectedKeyword(name, k, COMPILE_ARGS);
  return args;
}
// (Include/cpython/compile.h: PyCF_ONLY_AST, a tree rather than code; PyCF_TYPE_COMMENTS and PyCF_OPTIMIZED_AST's own bit,
// what the tree holds; every flag compile() takes, the __future__ features' included, CO_FUTURE_ANNOTATIONS the one
// that changes Python 3.14's code)
const PyCF_ONLY_AST = 0x400;
const PyCF_TYPE_COMMENTS = 0x1000;
const PyCF_OPTIMIZED = 0x8000;
const PyCF_DONT_IMPLY_DEDENT = 0x200;
const PyCF_ALLOW_TOP_LEVEL_AWAIT = 0x2000;
const CO_FUTURE_ANNOTATIONS = 0x1000000;
const CO_FUTURE_MASK = 0x1fe0000;
const COMPILE_FLAGS = 0x1fef610;
// (inherited: the calling code's __future__ features, where the compiler knew them; else the caller is found on the stack)
function compileWith(args: any[], inherited: number): any {
  const [src, , mode] = args;
  // (each argument converted in its order, as argument clinic's; then the flags', optimize's and mode's checks)
  const filename = compileFilename(args[1])[1];
  if (typeof mode !== "string" && !Obj.isinstance(mode, T.str)) raise(T.TypeError, `compile() argument 'mode' must be str, not ${mode === null ? "None" : typeName(mode)}`);
  if (String(Obj.unbox(mode)).includes("\0")) raise(T.ValueError, "embedded null character");
  const flags = args[3] === undefined ? 0 : cIntArg(args[3]);
  const alone = args[4] !== undefined && O.truth(args[4]);
  const optimize = args[5] === undefined ? -1 : cIntArg(args[5]);
  const version = args[6] === undefined ? -1 : cIntArg(args[6]);
  if ((flags & ~COMPILE_FLAGS) !== 0) raise(T.ValueError, "compile(): unrecognised flags");
  if (optimize < -1 || optimize > 2) raise(T.ValueError, "compile(): invalid optimize value");
  const future = (flags & CO_FUTURE_MASK) | (alone ? 0 : inherited || callerFuture());
  if ((flags & PyCF_ONLY_AST) === 0) {
    if (Obj.unbox(mode) === "func_type") raise(T.ValueError, "compile() mode 'func_type' requires flag PyCF_ONLY_AST");
    return compileSource(src, filename, mode, false, optimize, future, { topAwait: (flags & PyCF_ALLOW_TOP_LEVEL_AWAIT) !== 0, noImpliedDedent: (flags & PyCF_DONT_IMPLY_DEDENT) !== 0 });
  }
  // (ast.parse is this compile: lib/ast.py)
  return Obj.callObj(Obj.getattr(M.importModule("ast"), "_compile_tree"), [src, filename, mode, (flags & PyCF_TYPE_COMMENTS) !== 0, version, optimize, (flags & PyCF_OPTIMIZED) !== 0, future, (flags & PyCF_DONT_IMPLY_DEDENT) !== 0]);
}
function compileFunction(inherited: number): any {
  const f: any = Obj.builtin((...args: any[]) => compileWith(compileArgs(args, "compile"), inherited), "compile");
  f.$kw = (pos: any[], names: string[], values: any[]): any => compileWith(compileArgs(pos, "compile", names, values), inherited);
  return f;
}
const compileBuiltin = compileFunction(0);
// (a call of compile in code with `from __future__ import annotations`: src/frontend.ts)
const compileInheriting = compileFunction(CO_FUTURE_ANNOTATIONS);
const inheriting = new Map<any, any>([[compileBuiltin, compileInheriting]]);
B.intrinsics.future_compile = (f: any) => inheriting.get(f) ?? f;
B.builtins.compile = compileBuiltin;
// compile() for Sage source (lib/sage_all.py's timeit): 2^3 is a power and
// 1/2 exact when the code object runs
// Sage mode's session namespace (lib/_sage_lazy.py session): `session`, a _Session, supplies the names a global load
// misses there (builtinName) and hears of `del` (delName); only that namespace, never a library module's
// (with the dict alone: its session, or None, for a copy of it to have one too, _sage_lazy.session_copy)
B.builtins.__pyjs_lazy_namespace__ = Obj.builtin((g: any, session: any = undefined) => {
  if (!(g instanceof Obj.PyDict)) raise(T.TypeError, "__pyjs_lazy_namespace__() needs a namespace's dict");
  // (a module's namespace object behind its dict, globals()'s or the module's __dict__'s, and the dict itself, which
  // exec/eval over it reads, Obj.namespaceOf)
  const m = (g as any).$m;
  const behind = m instanceof Obj.ObjMap || m instanceof Obj.AttrMap ? m.o : null;
  if (session === undefined) return (g as any)[Obj.NS_LAZY] ?? behind?.[Obj.NS_LAZY] ?? null;
  (g as any)[Obj.NS_LAZY] = session;
  if (behind !== null) behind[Obj.NS_LAZY] = session;
  return null;
}, "__pyjs_lazy_namespace__");
B.builtins.__pyjs_compile_sage__ = Obj.builtin((src: any, filename: any, mode: any) => compileSource(src, filename, mode, true), "__pyjs_compile_sage__");
B.builtins.open = Obj.builtin((...a: any[]) => Obj.callObj(Obj.getattr(M.importModule("_pyjs_open"), "open"), a), "open");
B.builtins.open.$kw = (pos: any[], names: string[], values: any[]) => Obj.callKw(Obj.getattr(M.importModule("_pyjs_open"), "open"), pos, names, values);
// (open(F, M).write(S) with plain operands checks open by this identity: file-once.ts)
FO.setCanonicalOpen(B.builtins.open);
// (an open(F, M).write(S) site, told to _pyjs_open once that module is loaded: before, no writer exists)
FO.setStatement((f: string, append: boolean): void => {
  const m = Obj.dictGet(M.sysModules, "_pyjs_open");
  if (m !== undefined && m !== null) Obj.callObj(Obj.getattr(m, "_statement"), [f, append]);
});
// help(obj), and obj? / obj?? in interactive input: lib/_pyjs_help.py
B.builtins.help = Obj.builtin((...a: any[]) => Obj.callObj(Obj.getattr(M.importModule("_pyjs_help"), "help"), a), "help");
// Run interactive input (mode "single": expression values are displayed) in
// the module ns, capturing what it prints: (output, traceback or None).
// lib/_pyjs_doctest.py runs examples with it; sage chooses Sage syntax.
B.builtins.__pyjs_run__ = Obj.builtin((src: any, ns: any, sage: any) => {
  // ns is the globals the compiled code reads and writes as `$g[name]`: it
  // must be a module (null-prototype) or a dict (wrapped in a null-prototype
  // namespace), never an object through whose JavaScript prototype `$g[name]`
  // could reach a raw function (design/security.md rule 6).
  const g = Obj.typeOf(ns) === T.module ? ns : ns instanceof Obj.PyDict ? Obj.namespaceOf(ns) : raise(T.TypeError, "__pyjs_run__() globals must be a module or dict");
  B.stdout.flush();
  const out: string[] = [];
  const so = B.stdout as any, se = B.stderr as any;
  so.write = (s: string) => void out.push(s);
  se.write = (s: string) => void out.push(s);
  let err: string | null = null;
  // values display as their text repr, as in Sage's doctests (no rich host)
  const host = R.host;
  R.host = null;
  try {
    (M.loader.exec as any)(String(src), g, "single", "<doctest>", { sage: O.truth(sage) });
  } catch (e) {
    err = formatException(Obj.toPyExc(e));
  } finally {
    R.host = host;
    delete so.write;
    delete se.write;
  }
  return tuple([out.join(""), err]);
}, "__pyjs_run__");

// The lines of a file the runtime has executed (for obj??), or None.
B.builtins.__pyjs_source_lines__ = Obj.builtin((filename: any) => {
  let found: string[] | null = null;
  for (const info of scripts.values()) if (info.filename === filename) found = info.lines;
  return found === null ? null : tuple(found);
}, "__pyjs_source_lines__");
B.builtins.__pyjs_help__ = Obj.builtin((...a: any[]) => Obj.callObj(Obj.getattr(M.importModule("_pyjs_help"), "inspect_object"), a), "__pyjs_help__");
// IPython's magics (src/magic-syntax.ts writes %name args as these calls)
B.builtins.__pyjs_magic__ = Obj.builtin((...a: any[]) => Obj.callObj(Obj.getattr(M.importModule("_pyjs_magic"), "run_line_magic"), a), "__pyjs_magic__");
B.builtins.__pyjs_cell_magic__ = Obj.builtin((...a: any[]) => Obj.callObj(Obj.getattr(M.importModule("_pyjs_magic"), "run_cell_magic"), a), "__pyjs_cell_magic__");
// and the code %time and %timeit run, expanded in the cell, calls these: timer, time_value, keep, kept, timeit_run
B.builtins.__pyjs_magic_api__ = Obj.builtin((name: any) => Obj.getattr(Obj.getattr(M.importModule("_pyjs_magic"), "API"), String(name)), "__pyjs_magic_api__");
B.builtins.__pyjs_displayhook__ = Obj.builtin((v: any) => {
  if (v !== null) {
    // (a notebook's output history, IPython's, when its session installed one (src/magic-syntax.ts); else
    // CPython's REPL's builtins._)
    const record = B.builtins.__pyjs_record_output__;
    if (record !== undefined) Obj.callObj(record, [v]);
    else B.builtins._ = v;
    displayValue(v, "result");
  }
  return null;
}, "displayhook");
// Sage code's (src/compile.ts): until sage_all sets its own, the hook a
// host has set for all code, looked up at each call
B.builtins.__pyjs_sage_displayhook__ = Obj.builtin((v: any) => Obj.callObj(B.builtins.__pyjs_displayhook__, [v]), "displayhook");

// ------------------------------------------------------------------ rich display
// Jupyter's display protocol: _repr_mimebundle_, _repr_svg_, ... make a MIME
// bundle that the host shows (R.host.display, set by the browser worker),
// when there is one; otherwise the text repr is printed.  R.host is also
// reachable from Python as __pyjs_host__(op, *args) for things like
// interact's output routing.
// (in IPython's order, its DisplayFormatter's: a value's _repr_*_ methods may depend on one another's effects)
const RICH: [string, string][] = [
  ["_repr_html_", "text/html"], ["_repr_markdown_", "text/markdown"], ["_repr_svg_", "image/svg+xml"], ["_repr_png_", "image/png"],
  ["_repr_jpeg_", "image/jpeg"], ["_repr_latex_", "text/latex"], ["_repr_json_", "application/json"],
];
// (a formatter's answer when its call raised: the format left out)
const FAILED = Symbol("failed");
/** An exception a formatter raised, as IPython's catch_format_error takes it: reported (its traceback on stderr), but
 * NotImplementedError, which says it has no such format, quietly; anything not an Exception (KeyboardInterrupt,
 * SystemExit) goes on up. */
function formatError(e: any): void {
  if (!Obj.isinstance(e, T.Exception)) throw e;
  if (Obj.isinstance(e, T.NotImplementedError)) return;
  B.stdout.flush();
  B.stderr.write(formatException(e));
  B.stderr.flush();
}
/** A formatter's call (its exception: formatError, and FAILED); _repr_mimebundle_'s with include and exclude, as
 * IPython calls it. */
function formatterCall(f: any, bundle = false): any {
  try {
    return bundle ? Obj.callKw(f, [], ["include", "exclude"], [null, null]) : Obj.callObj(f, []);
  } catch (e) {
    formatError(e);
    return FAILED;
  }
}
/** A value's formatter method, looked up as IPython's get_real_method looks it up: none if the lookup raises (a
 * property's exception, quietly), if it isn't callable, or if the value answers for any name (its canary). */
function formatterOf(v: any, name: string): any {
  try {
    if (Obj.getattr(v, "_ipython_canary_method_should_not_exist_", null) !== null) return null;
    const m = Obj.getattr(v, name, null);
    return m !== null && Obj.callObj(B.builtins.callable, [m]) === true ? m : null;
  } catch (e) {
    if (!Obj.isinstance(e, T.Exception)) throw e;
    return null;
  }
}
// (the types a formatter may give, IPython's _return_type: anything else is left out with a FormatterWarning)
const TEXT_ONLY: [any, string] = [[T.str], "<class 'str'>"];
const RETURNS: Record<string, [any[], string]> = {
  "text/plain": TEXT_ONLY as any, "text/html": TEXT_ONLY as any, "text/markdown": TEXT_ONLY as any, "image/svg+xml": TEXT_ONLY as any, "text/latex": TEXT_ONLY as any,
  "image/png": [[T.bytes, T.str], "(<class 'bytes'>, <class 'str'>)"], "image/jpeg": [[T.bytes, T.str], "(<class 'bytes'>, <class 'str'>)"],
  // (and a JSON text, as this library's IPython.display.JSON gives)
  "application/json": [[T.list, T.dict, T.str], "(<class 'list'>, <class 'dict'>)"],
};
// (warned through Python's warnings, as IPython warns it: its filters apply (an "error" filter raises it). Its text,
//  made in IPython.core.formatters as IPython's is, names the object by IPython's _safe_repr, so a "default" filter
//  tells two objects' warnings apart)
function formatterWarning(mime: string, r: any, said: string, v: any): void {
  B.stdout.flush();
  Obj.callObj(Obj.getattr(M.importModule("IPython.core.formatters"), "_warn"), [mime, r, said, v]);
  B.stderr.flush();
}
function returnOk(mime: string, r: any, v: any): boolean {
  const [types, said] = RETURNS[mime] ?? [[], ""];
  if (r === null || types.some((t: any) => Obj.isinstance(r, t))) return true;
  formatterWarning(mime, r, said, v);
  return false;
}
function base64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
// (a JSON MIME type: application/json, or any +json one, as Jupyter's)
const isJsonMime = (mime: string) => mime === "application/json" || /\+json$/.test(mime);
// (json.dumps writes a NaN or an infinity as NaN, Infinity or -Infinity, which JSON hasn't: each as its repr, a string,
// as Jupyter's message packer cleans them, jupyter_client's json_clean; the rest of the text as it is)
const finiteJson = (t: string) => t.replace(/"(?:[^"\\]|\\.)*"|-?Infinity|NaN/g, (m) => (m[0] === '"' ? m : m === "NaN" ? '"nan"' : m[0] === "-" ? '"-inf"' : '"inf"'));
/** A MIME value as the text a bundle carries: a string as it is, bytes as base64; a JSON MIME type's value (a dict or a
 * list, say) as JSON, through Python's json, so None, True and quotes are JSON's (Jupyter keeps it as that object), a NaN
 * or an infinity its repr (finiteJson); any
 * other value, and a JSON one json can't write, its str(). */
function mimeValue(v: any, mime = ""): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v;
  if (v instanceof Obj.PyBytes) return base64(v.a.subarray(0, v.n));
  if (isJsonMime(mime)) {
    try {
      return finiteJson(F.str(Obj.callObj(Obj.getattr(M.importModule("json"), "dumps"), [v])));
    } catch {}
  }
  return F.str(v);
}
// (a display's metadata, as Jupyter's: a PNG's width and height to show it at, say; JSON, through Python's json)
function metadataOf(md: any): Record<string, unknown> | null {
  if (!(md instanceof Obj.PyDict) || !O.toArray(md).length) return null;
  try {
    return JSON.parse(F.str(Obj.callObj(Obj.getattr(M.importModule("json"), "dumps"), [md])));
  } catch {
    return null;
  }
}
/** The bundle's metadata, keyed by MIME type (Jupyter's display metadata), when it has any: a property of the bundle
 * that isn't one of its keys, so a host that shows only the data sees the bundle as before. */
export function bundleMetadata(b: Record<string, string>): Record<string, unknown> | undefined {
  return (b as any)[META];
}
const META = Symbol("metadata");
// (a bundle that _repr_mimebundle_ gave: shown as a display even if only its text/plain, as IPython shows it)
const BUNDLED = Symbol("bundled");
/** The line a figure left to be said under it (lib/_graphics.py InlineFigure: shown as a PNG, and why), written once
 * its display is: a host calls this after it shows a value's bundle. */
export function sayNote(): void {
  const n = B.builtins.__sagebrush_note__;
  if (n === undefined || n === null) return;
  delete B.builtins.__sagebrush_note__;
  B.stdout.write(F.str(n) + "\n");
  B.stdout.flush();
}
/** A value's MIME bundle, as IPython's DisplayFormatter makes it: _repr_mimebundle_'s, then each format it didn't give,
 * in IPython's order (with `plain`, its text/plain first, displayText), every formatter isolated (formatterCall,
 * formatterOf, returnOk). Without `plain`, null if no format was made; with it, {} if none was (its __repr__ raised,
 * said); null for None or a type. */
export function mimeBundle(v: any, plain = false): Record<string, string> | null {
  if (v === null || Obj.isType(v)) return null;
  // (a line left by a figure whose display didn't happen is dropped: only this bundle's own is said, sayNote)
  delete B.builtins.__sagebrush_note__;
  const out: Record<string, string> = {};
  const meta: Record<string, unknown> = {};
  // (a bundle's value whose str() raises: the error goes on up and nothing is shown, as Jupyter's kernel can't send
  //  such a bundle and stops (its JSON cleaning raising))
  const put = (mime: string, x: any) => {
    const s = mimeValue(x, mime);
    if (s !== null) out[mime] = s;
  };
  const mb = formatterOf(v, "_repr_mimebundle_");
  if (mb !== null) {
    let r = formatterCall(mb, true);
    // ((data, metadata), the metadata keyed by MIME type; anything but a dict or that pair, left out, said)
    if (r !== FAILED && r !== null && Obj.typeOf(r) === T.tuple && O.toArray(r).length === 2) {
      const [data, md] = O.toArray(r);
      Object.assign(meta, metadataOf(md) ?? {});
      r = data;
    }
    if (r instanceof Obj.PyDict) {
      for (const k of O.toArray(r)) put(String(k), O.getitem(r, k));
    } else if (r !== FAILED && r !== null) {
      formatterWarning("application/x-mimebundle", r, "(<class 'dict'>, <class 'tuple'>)", v);
    }
  }
  // (what _repr_mimebundle_ gave, even text/plain alone, is a display: BUNDLED)
  if (Object.keys(out).length) (out as any)[BUNDLED] = true;
  // (text/plain first, as IPython's formatters run: a __repr__ the others depend on, or that raises (said, left out))
  if (plain && !("text/plain" in out)) {
    try {
      out["text/plain"] = displayText(v);
    } catch (e) {
      formatError(e);
    }
  }
  for (const [method, mime] of RICH) {
    if (mime in out) continue;
    const f = formatterOf(v, method);
    if (f === null) continue;
    let r = formatterCall(f);
    if (r === FAILED) continue;
    // (IPython's (data, metadata) from a _repr_*_ method: the metadata is this MIME type's)
    let m: Record<string, unknown> | null = null;
    if (r !== null && Obj.typeOf(r) === T.tuple && O.toArray(r).length === 2) {
      const [data, md] = O.toArray(r);
      m = metadataOf(md);
      r = data;
    }
    if (!returnOk(mime, r, v)) continue;
    if (m) meta[mime] = m;
    put(mime, r);
  }
  if (!Object.keys(out).length) return plain ? out : null;
  for (const k of Object.keys(meta)) if (!(k in out)) delete meta[k];
  if (Object.keys(meta).length) (out as any)[META] = meta;
  return out;
}
// A Python function's parameters as the compiler bound them, (args,
// posonly count, vararg, kwonly, kwarg), for the notebook's IPython display
// of a function (lib/_pyjs_pretty.py); None for anything else
B.builtins.__pyjs_signature__ = Obj.builtin((f: any) => {
  const s = f?.$sig;
  if (Obj.typeOf(f) !== T.function || s === undefined || s === null) return null;
  return tuple([tuple([...s.args]), s.posonly, s.vararg, tuple([...s.kwonly]), s.kwarg]);
}, "__pyjs_signature__");

// A value's text as shown: IPython's (lib/_pyjs_pretty.py: int, not <class
// 'int'>; <function __main__.f(c=3)>) where the host is a notebook
// (host.ipython), else its repr, as CPython's prompt shows it
export function displayText(v: any): string {
  if (R.host?.ipython !== true) return F.repr(v);
  const t = Obj.callObj(Obj.getattr(M.importModule("_pyjs_pretty"), "text"), [v]);
  return typeof t === "string" ? t : F.str(t);
}

// (`result`: a run's value, from the displayhook: told to the host as that (its display's `result`, its text written
// through host.result), as Jupyter's execute_result)
// Explicit display() publishes even text alone. The displayhook and show() keep their text fallback.
function displayValue(v: any, kind: "result" | "display" | "show"): boolean {
  const result = kind === "result";
  const host = R.host;
  // IPython's _ipython_display_ (ipywidgets' widgets draw themselves as
  // controls), where the host can draw them
  // (one that raises: said, and the value then shown as any other, as IPython's formatter does)
  if (host?.interact && v !== null && !Obj.isType(v)) {
    const ipd = formatterOf(v, "_ipython_display_");
    if (ipd !== null && formatterCall(ipd) !== FAILED) return true;
  }
  if (host?.display) {
    // None and types skip the formatters but still have a text representation.
    const b = mimeBundle(v, true) ?? (kind === "display" ? { "text/plain": displayText(v) } : null);
    if (b !== null) {
      if ((b as any)[BUNDLED] || Object.keys(b).some((k) => kind === "display" || k !== "text/plain")) {
        B.stdout.flush();
        if (host.display(b, result)) {
          sayNote();
          return true;
        }
      }
      // (text only: printed, as before; none (its __repr__ raised, said): nothing)
      if ("text/plain" in b) {
        if (result && host.result) host.result(() => B.stdout.show(b["text/plain"] + "\n"));
        else B.stdout.show(b["text/plain"] + "\n");
      }
      return false;
    }
  }
  B.stdout.show(displayText(v) + "\n");
  return false;
}
B.builtins.__pyjs_display__ = Obj.builtin((v: any, plain = false) => displayValue(v, plain ? "display" : "show"), "display");
B.builtins.__pyjs_host__ = Obj.builtin((op: any, ...args: any[]) => {
  // (an own operation of the host, named by a string: never an inherited
  // JavaScript method like `constructor` or `toString`, design/security.md rule 6)
  if (typeof op !== "string" || R.host == null || !Object.hasOwn(R.host, op)) return null;
  const f = R.host[op];
  if (typeof f !== "function") return null;
  B.stdout.flush();
  return f(...args) ?? null;
}, "__pyjs_host__");
// input([prompt]): a line from the host, when it can ask for one (a notebook
// page: R.host.input(prompt) gives the line typed, without its newline; null
// at the end of input; {interrupted: true} if a Stop came while it waited);
// the prompt and the line are then written as output, as Jupyter shows them.
// With no such host, as CPython's with a redirected stdin: the prompt written to sys.stdout as it is now, then a line
// of sys.stdin as it is now, not echoed; the program's own stdin only when it is a pipe or a file (R.stdinInput), else,
// or at its end, EOFError.
B.builtins.input = Obj.builtin((...args: any[]) => {
  if (args.length > 1) raise(T.TypeError, `input expected at most 1 argument, got ${args.length}`);
  const ask = R.host != null && Object.hasOwn(R.host, "input") ? R.host.input : null;
  if (typeof ask !== "function") {
    const sys = B.sysRef.m;
    const [fin, fout, ferr] = sys === null ? [B.stdin, B.stdout, B.stderr] : ["stdin", "stdout", "stderr"].map((k) => sys[k] ?? raise(T.RuntimeError, `lost sys.${k}`));
    // (whatever a flush raises is dropped, as CPython's PyErr_Clear does)
    const flush = (f: any) => {
      try {
        Obj.callObj(Obj.getattr(f, "flush"), []);
      } catch (e) {
        if (!Obj.isinstance(e, T.BaseException)) throw e;
      }
    };
    if (ferr !== B.stderr) flush(ferr);
    if (args.length) {
      const write = fout === B.stdout ? (s: any) => B.stdout.write(String(s)) : Obj.getattr(fout, "write");
      // (a str subclass's instance from __str__ is written as it is)
      const text = Obj.callObj(T.str, [args[0]]);
      if (fout === B.stdout) write(Obj.unbox(text));
      else Obj.callObj(write, [text]);
    }
    if (fout === B.stdout) B.stdout.flush();
    else flush(fout);
    const line = fin === B.stdin ? (R.stdinInput === true ? B.stdinReadline() : "") : Obj.callObj(Obj.getattr(fin, "readline"), []);
    // (the last newline cut by the line's own characters, never by a subclass's methods)
    if (line instanceof Obj.PyBytes && !(line instanceof Obj.PyByteArray)) {
      if (line.n === 0) return raise(T.EOFError, "EOF when reading a line");
      return line.a[line.n - 1] === 10 ? new Obj.PyBytes(line.a.slice(0, line.n - 1)) : line;
    }
    const text = Obj.unbox(line);
    if (typeof text !== "string") return raise(T.TypeError, "object.readline() returned non-string");
    if (text === "") return raise(T.EOFError, "EOF when reading a line");
    return text.endsWith("\n") ? text.slice(0, -1) : line;
  }
  const prompt = args.length ? String(F.str(args[0])) : "";
  B.stdout.flush();
  const line = ask(prompt);
  if (line !== null && typeof line === "object" && line.interrupted === true) {
    consumeCtrlC();
    return raise(T.KeyboardInterrupt);
  }
  if (typeof line !== "string") return raise(T.EOFError, "EOF when reading a line");
  B.stdout.write(prompt + line + "\n");
  return line;
}, "input");
// (inherited: as compile()'s)
const execFunction = (inherited: number) => Obj.builtin((src: any, gl: any = undefined, lo: any = undefined, ...more: any[]) => {
  if (more.length) raise(T.TypeError, `exec() takes at most 3 positional arguments (${3 + more.length} given)`);
  return execIn(src, gl ?? null, lo, null, null, undefined, undefined, inherited);
}, "exec");
const evalFunction = (inherited: number) => Obj.builtin((src: any, gl: any = undefined, lo: any = undefined, ...more: any[]) => {
  if (more.length) raise(T.TypeError, `eval() takes at most 3 arguments (${3 + more.length} given)`);
  return evalIn(src, gl ?? null, lo, null, null, undefined, inherited);
}, "eval");
B.builtins.exec = execFunction(0);
B.builtins.eval = evalFunction(0);
inheriting.set(B.builtins.exec, execFunction(CO_FUTURE_ANNOTATIONS)).set(B.builtins.eval, evalFunction(CO_FUTURE_ANNOTATIONS));
// (globals and locals by name too, as CPython 3.13's; exec's closure, which only a code object with free variables
// takes: None here, a source string having none)
// (CPython's argument parsing, in its order: the count of all the arguments, unknown ones too ("keyword" ones when none
// is positional); then the source, positional; exec's positional ones; a name given twice; then a name it doesn't take)
function introArgs(name: string, pos: any[], names: string[], values: any[]): any[] {
  const params = ["source", "globals", "locals", ...(name === "exec" ? ["closure"] : [])];
  const max = name === "exec" ? 4 : 3;
  if (pos.length + names.length > max) raise(T.TypeError, `${name}() takes at most ${max} ${pos.length ? "" : "keyword "}arguments (${pos.length + names.length} given)`);
  if (!pos.length) raise(T.TypeError, `${name}() takes at least 1 positional argument (0 given)`);
  if (pos.length > 3) raise(T.TypeError, `${name}() takes at most 3 positional arguments (${pos.length} given)`);
  for (const k of names) {
    const at = params.indexOf(k);
    if (at >= 1 && at < pos.length) raise(T.TypeError, `argument for ${name}() given by name ('${k}') and position (${at + 1})`);
  }
  const args = [...pos];
  for (let i = 0; i < names.length; i++) {
    const at = params.indexOf(names[i]);
    if (at < 1) Obj.unexpectedKeyword(name, names[i], params.slice(1));
    args[at] = values[i];
  }
  return args;
}
for (const name of ["eval", "exec"]) for (const inherited of [0, CO_FUTURE_ANNOTATIONS]) {
  const f = inherited ? inheriting.get(B.builtins[name]) : B.builtins[name];
  f.$kw = (pos: any[], names: string[], values: any[]) => {
    const args = introArgs(name, pos, names, values);
    if (name === "exec") return execIn(args[0], args[1] ?? null, args[2], null, null, undefined, args[3], inherited);
    return f(...args);
  };
}
// (eval or exec called with * or ** arguments, the compiler's (src/emit.ts introspectionCall): the mappings' keywords
// merged as a call's, then the builtin's parsing, run with the caller's globals, locals and builtins)
export function introCall(name: string, pos: any[], names: string[], values: any[], maps: any[], g: any, callerLocals: any, bl: any, future = 0): any {
  for (const m of maps) kwMerge(names, values, m, B.builtins[name]);
  const args = introArgs(name, pos, names, values);
  if (name === "exec") return execIn(args[0], args[1], args[2], g, callerLocals, bl, args[3], future);
  return evalIn(args[0], args[1], args[2], g, callerLocals, bl, future);
}
B.builtins.globals = Obj.builtin(() => raise(T.RuntimeError, "globals() called indirectly is not supported"), "globals");
B.builtins.locals = Obj.builtin(() => raise(T.RuntimeError, "locals() called indirectly is not supported"), "locals");
// The builtins the compiler runs in place (introspection calls, consuming
// calls of a generator expression, `for` over range): their own functions,
// which a call's guard compares with, not the builtins' names, which code
// can rebind (CORR-FBF-3)
const originalBuiltins: any = Object.create(null);
for (const n of ["globals", "locals", "vars", "dir", "eval", "exec", "tuple", "list", "set", "frozenset", "sum", "any", "all", "sorted", "min", "max", "range"]) originalBuiltins[n] = B.builtins[n];
Object.freeze(originalBuiltins);
// (the builtin an introspection call runs in place, as its errors name it: eval's, exec's)
export const introFn = (name: string): any => originalBuiltins[name];

// ------------------------------------------------------------------ classes

// builtins.__build_class__ can be replaced; the class body has already run
// by the time it is called, so it receives a stand-in body function.
export const defaultBuildClass = Obj.builtin((..._a: any[]) => raise(T.NotImplementedError, "calling __build_class__ directly is not supported"), "__build_class__");
B.builtins.__build_class__ = defaultBuildClass;
// The __build_class__ of a class statement's builtins, CPython's
// LOAD_BUILD_CLASS
export function buildClassOf(b: any): any {
  const bc = b.__build_class__;
  if (bc === undefined) raise(T.NameError, "__build_class__ not found");
  return bc;
}
// The namespace a class body runs in, made before it (CPython's
// __build_class__: the metaclass resolved, its __prepare__ called); a
// replaced __build_class__, given a stand-in body afterwards, a Map
// (the bases first updated, as its update_bases: a base that isn't a class
// replaced by what its __mro_entries__ gives, PEP 560; the statement's own
// bases array then holds the new ones, and $orig the originals, its
// __orig_bases__)
export function classNamespace(name: string, bases: any[], kwNames: string[], kwValues: any[], bc: any): Map<string, any> | Ty.PreparedNs {
  if (bc !== defaultBuildClass) return new Map();
  const ub = Ty.updateBases(bases);
  if (ub !== bases) {
    // (__orig_bases__: the very tuple the __mro_entries__ calls were given)
    (bases as any).$orig = (ub as any).$orig;
    bases.splice(0, bases.length, ...ub);
  }
  return Ty.classNamespace(name, bases, kwNames, kwValues);
}
// A class body's __module__: its __name__, as LOAD_NAME there, the
// namespace's (a prepared one's), then the globals' and the builtins'
export function classModuleIn(ns: Map<string, any> | Ty.PreparedNs, g: any, b: any): any {
  const v = ns.get("__name__");
  return v !== undefined ? v : classModule(g, b);
}
// locals() in a class body: the namespace itself, as CPython's, a prepared one's mapping, else a dict over the body's
// own storage, so what exec or a write through it stores is the class's
export function classLocals(ns: Map<string, any> | Ty.PreparedNs): any {
  if (ns instanceof Ty.PreparedNs) return ns.m;
  // (the one dict over the namespace: its __classdict__'s, and the one a metaclass is given, as CPython's)
  return nsView(ns);
}
// A class body's __classdict__, CPython's implicit cell of its annotation
// scopes (a types.CellType, stored in the namespace as __classdictcell__):
// the body's namespace while it runs (a prepared one's mapping itself),
// then the class's own dict, from type.__new__ on (types.ts), the same
// object every time it is read
class ClassMap {
  // (a dict's store over a class namespace, str keys only. Once the class
  // is made a write through it is refused: CPython's raw writes to a
  // type's dict skip its attribute cache, which Sagebrush's own caches
  // would not, so neither answer would be CPython's, the correctness review CORR-2F0-2)
  constructor(public m: Map<string, any>, public cls: any) {}
  get size(): number {
    return this.m.size;
  }
  keys() {
    return this.m.keys();
  }
  values() {
    return this.m.values();
  }
  entries() {
    return this.m.entries();
  }
  [Symbol.iterator]() {
    return this.m.entries();
  }
  get(k: any): any {
    return typeof k === "string" ? this.m.get(k) : undefined;
  }
  has(k: any): boolean {
    return typeof k === "string" && this.m.has(k);
  }
  private writable() {
    if (this.cls) raise(T.NotImplementedError, `writing to the dict of class '${this.cls.$name}' through __classdict__ is not supported yet`);
  }
  set(k: any, v: any): this {
    this.writable();
    if (typeof k !== "string") raise(T.NotImplementedError, "a key other than a str in a class's __classdict__ is not supported yet");
    this.m.set(k, v);
    return this;
  }
  delete(k: any): boolean {
    this.writable();
    return typeof k === "string" && this.m.delete(k);
  }
  clear() {
    this.writable();
    this.m.clear();
  }
}
function dictOver(m: Map<string, any>, cls: any): any {
  const d = new Obj.PyDict();
  (d as any).$m = new ClassMap(m, cls);
  (d as any).$strOnly = true;
  return d;
}
// (one dict over a class body's namespace: its __classdict__'s, and the
// namespace a metaclass is given)
const nsViews = new WeakMap<Map<string, any>, any>();
const nsView = (ns: Map<string, any>) => {
  let d = nsViews.get(ns);
  if (d === undefined) nsViews.set(ns, (d = dictOver(ns, null)));
  return d;
};
Ty.classDictHooks.view = nsView;
// (the class made from the namespace: the dict over it that locals() gave goes on as a plain dict, a copy of it that
// takes any key, the class with the namespace itself)
Ty.classDictHooks.detach = (ns: Map<string, any>) => {
  const d = nsViews.get(ns);
  if (d !== undefined) {
    nsViews.delete(ns);
    (d as any).$m = new Map(ns);
    (d as any).$strOnly = false;
  }
};
export const classDictCell = (ns: Map<string, any> | Ty.PreparedNs) => Ty.newCell(ns instanceof Ty.PreparedNs ? ns.m : nsView(ns));
export const classDict = (c: Ty.PyCell): any => c.v;
// (the class made: its own dict, the same dict object when that is the
// body's namespace)
Ty.classDictHooks.bind = (c: Ty.PyCell, cls: any) => {
  const m = cls.$dict, v = c.v;
  if (v instanceof Obj.PyDict && (v as any).$m instanceof ClassMap && (v as any).$m.m === m) (v as any).$m.cls = cls;
  else c.v = dictOver(m, cls);
};
export function classDef(name: string, qualname: string, module: string, bases: any[], ns: Map<string, any> | Ty.PreparedNs, kwNames: string[], kwValues: any[], cell?: Ty.PyCell, bc: any = B.builtins.__build_class__): any {
  if (bc !== defaultBuildClass) return Obj.callKw(bc, [Obj.pyfn(() => null, name), name, ...bases], kwNames, kwValues);
  const orig = (bases as any).$orig;
  if (orig !== undefined) ns.set("__orig_bases__", orig);
  const cls = Ty.makeClass(name, bases, ns, module, qualname, kwNames, kwValues);
  // CPython's __build_class__: type.__new__ must have set the class cell
  // (a metaclass may drop __classcell__ on the way)
  if (cell !== undefined && Obj.isType(cls) && cell.v !== cls) {
    if (cell.v === undefined) raise(T.RuntimeError, `__class__ not set defining ${F.repr(name)} as ${F.repr(cls)}. Was __classcell__ propagated to type.__new__?`);
    raise(T.TypeError, `__class__ set to ${F.repr(cell.v)} defining ${F.repr(name)} as ${F.repr(cls)}`);
  }
  return cls;
}

// ------------------------------------------------------------------ tracebacks

export interface ScriptInfo {
  sage?: boolean;
  filename: string;
  lines: string[]; // Python source lines
  lineMap: number[]; // JS line (1-based) -> Python line
  // (its compiled code, kept where the engine gives its stacks as text, which doesn't tell where a frame's function
  // starts: enclosingFunction; and what that found)
  code?: string;
  functions?: { lines: number[]; spans: [number, number][] };
  // (the namespace this script's one run executes in, its compiled code's $g:
  // weakly, for sys._getframe's f_globals.  While a frame of the script runs,
  // its code and its functions' $globals hold it strongly; once none is left
  // it may be collected, as a dead exec's or cell's namespace should be)
  globals?: WeakRef<any>;
  // (a module's own code, execModule's: where its functions were defined, as against an exec run in its namespace)
  module?: boolean;
  /** Its functions know that they are from it ($src): it is not searched for one that does not. */
  stamped?: boolean;
  /** a library module's path in lib/ */
  readonly library?: string | null;
  /** what compile() was given: what optimize leaves out of the code (an assert) is no part of its functions */
  optimize?: number;
  /** its code's __future__ features (src/frontend.ts), which the code it compiles inherits: callerFuture */
  future?: number;
}
// (a script registered while a fake-globals run is running, exec/eval code with its globals: one of the run's,
// fakeScript)
export const scripts = new (class extends Map<string, ScriptInfo> {
  set(name: string, info: ScriptInfo): this {
    if (info.future) anyFuture = true;
    if (Ty.annotateState.fake !== null && info.globals !== undefined) fakeScript(name, info.globals.deref());
    return super.set(name, info);
  }
})();

interface Frame {
  file: string;
  line: number;
  name: string;
  text: string;
  fn: string; // which function: its compiled script and position there
  // (a compiler-made function's kind: "module", "listcomp", "setcomp",
  // "dictcomp" or "genexpr", from its reserved $-name, src/emit.ts; none for
  // a def or lambda)
  kind?: string;
  info: ScriptInfo;
  first?: number; // (the def's line: its function's header, where V8 gives the enclosing position)
  // (a call marked live while it runs, src/emit.ts namesStack: whether this frame's function is one, and, in a
  // capture that holds every marked call running, which call this frame is)
  marked?: boolean;
  call?: LiveCall;
}

// The calls of marked functions running (src/emit.ts namesStack: the functions that name a stack function), the
// outermost first: each entered (R.frameEnter) when its function's code starts, and left (R.frameLeave) when it
// ends, however it ends.  A call's object is its identity: a frame of a capture that held every marked call
// running is that call's (readFrames), and it is still running while its object is live.  (Nothing else is
// recorded per call: an unmarked function pays nothing.)
interface LiveCall {
  live: boolean;
}
// (the end of a marked function's JS name, src/emit.ts LIVE_MARK's: no Python name's JS name ends with it)
const LIVE_MARK = "$F$";
const liveCalls: LiveCall[] = [];
export function frameEnter(): LiveCall {
  const t = { live: true };
  liveCalls.push(t);
  return t;
}
export function frameLeave(t: LiveCall): void {
  t.live = false;
  const i = liveCalls.lastIndexOf(t);
  if (i < 0) return;
  // (calls inside it have ended with it)
  for (let k = i + 1; k < liveCalls.length; k++) liveCalls[k].live = false;
  liveCalls.length = i;
}

// The frames an exception was raised through, outermost first, and whether
// the JS stack limit may have cut outer ones off; after a bare re-raise, the
// frames reraise recorded
interface Raised {
  tb: any;
  frames: Frame[];
  cut: boolean;
  why: string | null;
  outer?: number; // (raised again, or its __traceback__ assigned: the frames outside those it had, which are the rest)
  inFrame?: string; // (the function it goes on from, whose own frame CPython doesn't add: Frame.fn)
  none?: boolean; // (it had none: its __traceback__ was assigned None)
  partial?: string; // (why the frames it had before aren't among these)
}
function raisedFrames(e: any): Raised {
  if (e.$tb === undefined) return { tb: undefined, frames: [], cut: false, why: null };
  const r = e.$reraised;
  if (r !== undefined && r.tb === e.$tb) return r.frames !== undefined ? r : r.assigned !== undefined ? assignedFrames(r) : raisedAgainFrames(r);
  const sites = sitesOf(e.$tb);
  return { tb: e.$tb, frames: pyFrames(sites), cut: sitesCut(sites), why: null };
}

// What an exception's traceback is read from, apart from the exception: what it is now stays so in a traceback object
// however the exception goes on. (object.ts: $tb, $caught, $raised; $reraised here)
interface TracebackState {
  $tb: any;
  $caught: any;
  $reraised: any;
  $raised: any;
}
const stateOf = (e: any): TracebackState => ({ $tb: e.$tb, $caught: e.$caught, $reraised: e.$reraised, $raised: e.$raised });
const setHidden = (e: any, name: string, value: any) => Object.defineProperty(e, name, { value, writable: true, enumerable: false, configurable: true });

// `raise e` of an exception raised before. CPython's traceback goes on: the frames from the stack here, then those it
// had from where it was caught in. They are worked out only when a traceback is read (raisedAgainFrames), so that a
// raise costs what it did; at most as many raises are kept as a traceback has frames here.
const raiseHere = (tb: any) => Error.captureStackTrace(tb, Obj.raiseExc);
Obj.hooks.raisedAgain = (e: any) => {
  const r = e.$reraised;
  const times = r !== undefined && r.tb === e.$tb && r.times !== undefined ? r.times + 1 : 1;
  const before = times > Error.stackTraceLimit ? null : stateOf(e);
  const tb: any = {};
  raiseHere(tb);
  e.$tb = tb;
  e.$reraised = { tb, before, times: before === null ? 0 : times, frames: undefined };
};
const whyUnknown = (x: any): string => String(Obj.toPyExc(x).$f_args?.[0] ?? "").replace(/^which frame caught this exception is unknown: /, "");
// (an assigned __traceback__: its frames, inside those the exception was raised through outside the one that caught
// it, which are its traceback's as it goes on outward without another `raise e`, as CPython's)
function assignedFrames(r: any): Raised {
  const { before, tb } = r.assigned;
  const was = raisedFrames(before);
  let outside: Frame[] = [], inner: Frame[] = [];
  r.why = null;
  if (before.$caught !== undefined || before.$raised === true) {
    try {
      const at = caughtAt(before, was);
      outside = was.frames.slice(0, at);
      r.inFrame = before.$caught?.from === true ? was.inFrame : was.frames[at]?.fn;
    } catch (x: any) {
      r.why = whyUnknown(x);
      outside = was.frames; // (an uncaught exception still shows where it was raised)
    }
  }
  if (tb !== null)
    try {
      inner = tb.frames.slice(tb.i);
    } catch (x: any) {
      r.why = whyUnknown(x);
    }
  r.assigned = undefined;
  r.cut = was.cut && outside.length > 0;
  r.outer = outside.length;
  r.frames = outside.concat(inner);
  return r;
}
function raisedAgainFrames(r: any): Raised {
  // (the first raise first: no recursion as deep as the raises are many)
  const todo: any[] = [];
  for (let x = r; x !== undefined && x.frames === undefined && x.assigned === undefined; x = x.before.$reraised) {
    todo.push(x);
    if (x.before === null || x.before.$reraised?.tb !== x.before.$tb) break;
  }
  for (const x of todo.reverse()) {
    const sites = sitesOf(x.tb), now = pyFrames(sites);
    let inner: Frame[] = [];
    if (x.before === null) x.partial = `it was raised more than ${Error.stackTraceLimit} times`;
    else {
      try {
        inner = allCaughtFrames(x.before);
      } catch (why: any) {
        x.partial = whyUnknown(why);
      }
    }
    if (now.length + inner.length > Error.stackTraceLimit) {
      inner = [];
      x.partial = `its traceback is longer than the ${Error.stackTraceLimit} frames kept`;
    }
    x.before = undefined;
    x.cut = sitesCut(sites);
    x.why = null;
    x.outer = now.length;
    x.frames = now.concat(inner);
  }
  return r;
}
function framesOf(e: any): Frame[] {
  return raisedFrames(e).frames;
}

/** The call sites of a stack that the engine gives as text, not as V8's objects: Bun's "at name (file:line:col)" lines,
 *  Firefox's "name@file:line:col".  (Safari's "name@" has no file and no line for evaluated code: nothing to read.) */
export function textSites(stack: string): any[] {
  const sites: any[] & { lines?: number } = [];
  sites.lines = 0;
  for (const l of stack.split("\n")) {
    const m = /^\s*at (?:(\S+) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(l) ?? /^(?:async\*)?([^@]*)@(.+?):(\d+):(\d+)$/.exec(l);
    if (!m) continue;
    sites.lines++;
    const name = /[/<]/.test(m[1] ?? "") ? "" : m[1] ?? ""; // (Firefox names a nameless function by its place: "f/g<")
    sites.push({ getFileName: () => m[2], getLineNumber: () => Number(m[3]), getColumnNumber: () => Number(m[4]), getFunctionName: () => name });
  }
  return sites;
}

// Whether this engine gives a stack as text; and how many JavaScript frames it keeps: Firefox the innermost 128, whatever
// Error.stackTraceLimit says (Firefox 162).
let textStacks: boolean | undefined, firefoxStacks = false;
export function stacksAreText(): boolean {
  if (textStacks === undefined) {
    const prev = (Error as any).prepareStackTrace;
    (Error as any).prepareStackTrace = (_: any, cs: any[]) => cs;
    let s: any;
    try {
      s = new Error().stack;
    } finally {
      (Error as any).prepareStackTrace = prev;
    }
    textStacks = !Array.isArray(s);
    firefoxStacks = textStacks && /^[^@\n]*@.+:\d+:\d+$/m.test(String(s));
  }
  return textStacks;
}
const FIREFOX_FRAMES = 128;
const framesKept = (): number => (stacksAreText() && firefoxStacks ? Math.min(FIREFOX_FRAMES, Error.stackTraceLimit) : Error.stackTraceLimit);
// (whether a stack's outer frames may be missing)
const sitesCut = (sites: any[] & { lines?: number }): boolean => (sites.lines ?? sites.length) >= framesKept();

/** Where the innermost function around a place of compiled code starts, as an offset into the code: which function a
 *  frame is, two of one name told apart, where the engine names a frame's function but not its place. -1 for none.
 *  (Line and column from 1. The compiled code has strings, comments and braces, no regular expressions: src/emit.ts.) */
export function enclosingFunction(info: { code?: string; functions?: ScriptInfo["functions"] }, line: number, column: number): number {
  if (info.code === undefined) return -1;
  if (info.functions === undefined) {
    const lines = [0], spans: [number, number][] = [], open: ([number, number] | null)[] = [];
    let next: [number, number] | null = null;
    for (const m of info.code.matchAll(/"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|`(?:[^`\\]|\\[^])*`|\/\/.*|\/\*[^]*?\*\/|(?<![\w$.])function(?![\w$])|[{}\n]/g)) {
      const t = m[0], at = m.index!;
      if (t === "\n") lines.push(at + 1);
      else if (t === "function") spans.push((next = [at, info.code.length]));
      else if (t === "{") {
        open.push(next);
        next = null;
      } else if (t === "}") {
        const f = open.pop();
        if (f) f[1] = at + 1;
      } else for (let i = t.indexOf("\n"); i >= 0; i = t.indexOf("\n", i + 1)) lines.push(at + i + 1);
    }
    info.functions = { lines, spans };
  }
  const { lines, spans } = info.functions, p = (lines[line - 1] ?? NaN) + column - 1;
  // (in the order they start: the last one around the place is the innermost)
  for (let i = spans.length - 1; i >= 0; i--) if (spans[i][0] <= p && p < spans[i][1]) return spans[i][0];
  return -1;
}

// a captured stack's call sites, innermost first
function sitesOf(holder: any): any[] {
  const prev = (Error as any).prepareStackTrace;
  (Error as any).prepareStackTrace = (_: any, cs: any[]) => cs;
  let sites: any;
  try {
    sites = holder.stack;
  } finally {
    (Error as any).prepareStackTrace = prev;
  }
  return Array.isArray(sites) ? sites : textSites(String(sites ?? holder.stack ?? ""));
}

// the Python frames among call sites, outermost first
function pyFrames(sites: any[]): Frame[] {
  const frames: Frame[] = [];
  for (const cs of sites) {
    // Evaluated code (the browser build) has no file name, only a sourceURL.
    const info = scripts.get(cs.getFileName?.() ?? "") ?? scripts.get(cs.getScriptNameOrSourceURL?.() ?? "");
    if (info === undefined) continue;
    const pyLine = info.lineMap[cs.getLineNumber()] ?? 0;
    // (a leading $ is the compiler's own function: a module's top level or a
    // comprehension, never a def, whose name comes from a Python identifier)
    let raw = String(cs.getFunctionName() ?? "");
    const marked = raw.endsWith(LIVE_MARK);
    if (marked) raw = raw.slice(0, -LIVE_MARK.length);
    // (a global name's miss, the module's $N or $M helper (src/emit.ts): part of the line that used the name, not a frame)
    if (raw === "$N" || raw === "$M") continue;
    const kind = raw.startsWith("$") && raw.endsWith("$$") ? raw.slice(1, -2) : undefined;
    let name = kind !== undefined ? kind : raw.endsWith("$$") ? raw.slice(0, -2) : raw;
    if (kind === "module" || raw === "") name = "<module>";
    const at = cs.getEnclosingLineNumber?.();
    const fn = at === undefined ? `${info.filename}:${name}:${info.code === undefined ? "" : enclosingFunction(info, cs.getLineNumber(), cs.getColumnNumber?.() ?? 1)}` : `${info.filename}:${at}:${cs.getEnclosingColumnNumber?.()}`;
    // (its line's text only when a traceback shows it: a library module's source is read then, src/compile.ts sourceOnUse)
    frames.push({ file: info.filename, line: pyLine, name, get text() { return Ty.stripChars(info.lines[pyLine - 1] ?? "", null, true, true); }, fn, kind, info, first: at === undefined ? undefined : info.lineMap[at], marked });
  }
  return frames.reverse();
}

// ------------------------------------------------------------------ frames

// sys._getframe and sys._getframemodulename: the Python frames on the stack,
// from a capture made when one is asked for (nothing is recorded per call).
// Every Python execution (a module's run, exec, eval, a notebook cell) runs
// inside the runtime's entry marker, ENTRY_NAME in the script ENTRY_FILE
// (src/compile.ts), which counts the executions running: a capture is
// complete when it holds every marker, as a cut removes the outermost frames
// first.  Only V8's call sites are trusted: JavaScriptCore (Bun, Safari) has
// proper tail calls, under which a frame can vanish from the middle of the
// stack, which no count can tell.
export const ENTRY_FILE = "py:$entry"; // (scriptName encodes $: no module's script)
export const ENTRY_NAME = "$pyEntry$$";
export const frameState = {
  entryDepth: 0, // (the executions running: their markers on the stack)
  v8: undefined as boolean | undefined, // (the engine's probe, once)
  // (private test hooks: the capture's stack limit, a replacement for its
  // call sites, and globals taken as collected)
  captureLimit: Infinity,
  testSites: undefined as ((sites: any) => any) | undefined,
  testLostGlobals: false,
};

// A capture's Python frames, innermost first, and their globals: whether
// every frame of the stack is among them
interface Capture {
  frames: Frame[];
  globals: (Obj.PyDict | undefined)[];
  complete: boolean;
  made: PyFrame[];
  raised?: boolean; // (a traceback's frames: each at the line the exception went through, not at its line now)
}

// The call sites of the stack here, read by `read` while the capture's own
// stack limit and site format are in force (both restored after, however
// `read` ends)
function withSites<X>(read: (sites: any) => X, hooked: boolean): X {
  const limit = Error.stackTraceLimit;
  const prev = (Error as any).prepareStackTrace;
  Error.stackTraceLimit = frameState.captureLimit;
  (Error as any).prepareStackTrace = (_: any, cs: any[]) => cs;
  try {
    const sites = new Error().stack as any;
    return read(hooked && frameState.testSites !== undefined ? frameState.testSites(sites) : sites);
  } finally {
    Error.stackTraceLimit = limit;
    (Error as any).prepareStackTrace = prev;
  }
}
const SITE_METHODS = ["getFunctionName", "getFileName", "getScriptNameOrSourceURL", "getLineNumber", "isEval", "isAsync"];
function isCallSites(sites: any): sites is any[] {
  return Array.isArray(sites) && sites.every((cs) => cs !== null && typeof cs === "object" && SITE_METHODS.every((k) => typeof cs[k] === "function"));
}

// Is the stack V8's, every frame in it?  Call sites alone don't say (Bun
// gives them too): a frame that returns a call must stay on the stack, as it
// does without proper tail calls
function engineVerified(): boolean {
  if (frameState.v8 === undefined) {
    try {
      // (strict code, built from text: no bundler or minifier renames it)
      const probe = new Function("capture", '"use strict"; function $probeInner$$() { const s = capture(); return s; } function $probeOuter$$() { return $probeInner$$(); } return $probeOuter$$();');
      const names: string[] | null = probe(() => withSites((s) => (isCallSites(s) ? s.map((cs) => String(cs.getFunctionName() ?? "")) : null), false));
      const inner = names === null ? -1 : names.indexOf("$probeInner$$");
      frameState.v8 = inner >= 0 && names![inner + 1] === "$probeOuter$$";
    } catch {
      frameState.v8 = false;
    }
  }
  return frameState.v8;
}

// (a site with no script that is still placed: code made by eval or new
// Function, the runtime's call wrappers (checkArity), which V8 gives the
// place it was made at; a V8 builtin's, Array.prototype.map's or sort's
// calling a function back, with no position)
const isPlacedSite = (cs: any) =>
  cs.isEval() ? String(cs.getEvalOrigin?.() ?? "") !== "" : cs.getLineNumber() == null && String(cs.getFunctionName() ?? "") !== "";

// The Python frames of the stack, innermost first, as CPython's frames: a
// list, set or dict comprehension has none (PEP 709).  A site that can't be
// placed (no script, not made by eval, not a builtin's) ends the known frames, as an await's
// (an async frame is a continuation, not a caller) between markers does:
// incomplete.  (Read while the capture is in force: withSites)
function readFrames(sites: any): Capture {
  const frames: Frame[] = [];
  const globals: (Obj.PyDict | undefined)[] = [];
  let markers = 0;
  let known = true;
  for (const cs of sites as any[]) {
    const file = String(cs.getFileName() ?? "") || String(cs.getScriptNameOrSourceURL() ?? "");
    const inside = markers < frameState.entryDepth;
    if (cs.isAsync()) {
      if (inside) known = false;
      break;
    }
    if (file === ENTRY_FILE && cs.getFunctionName() === ENTRY_NAME) {
      markers++;
      continue;
    }
    if (file === "" && !isPlacedSite(cs)) {
      known = false;
      break;
    }
    const [f] = pyFrames([cs]);
    if (f === undefined || f.kind === "listcomp" || f.kind === "setcomp" || f.kind === "dictcomp") continue;
    // (an anonymous function of compiled code is the runtime's helper within
    // the frame that made it, not a frame of its own)
    if (f.kind === undefined && String(cs.getFunctionName() ?? "") === "") continue;
    frames.push(f);
    const ns = frameState.testLostGlobals ? undefined : f.info.globals?.deref();
    globals.push(ns === undefined ? undefined : Ty.globalsOf(ns));
  }
  // (each marked frame's call, when the marked frames are as many as the marked calls running: the stack holds
  // every one, in the same order; else none is told)
  const marked = frames.filter((f) => f.marked);
  if (marked.length === liveCalls.length) marked.forEach((f, k) => (f.call = liveCalls[liveCalls.length - 1 - k]));
  return { frames, globals, complete: known && frameState.entryDepth >= 1 && markers === frameState.entryDepth, made: [] };
}

function incomplete(fn: string, n: number): never {
  return raise(T.RuntimeError, `sys.${fn}: the call stack is incomplete (the JavaScript engine cut it, it holds a frame that can't be verified, or this code runs outside a Python execution); frames past ${n} are unknown`);
}

// The frame `depth` calls out from the caller (sys._getframe's argument, a C
// int: a negative one is 0), or null past a complete stack's last
function frameAt(fn: string, depth: any): PyFrame | null {
  if (!engineVerified()) raise(T.AttributeError, `sys.${fn} is not available on this JavaScript engine (frames can't be verified)`);
  const d = Math.max(0, depth === undefined ? 0 : cIntArg(depth));
  return frameIn(fn, capture(fn), d);
}
// (the frames here, where they can be verified)
function capture(fn: string): Capture {
  if (!engineVerified()) raise(T.AttributeError, `sys.${fn} is not available on this JavaScript engine (frames can't be verified)`);
  return withSites((s) => (isCallSites(s) ? readFrames(s) : null), true) ?? raise(T.AttributeError, `sys.${fn} is not available on this JavaScript engine (frames can't be verified)`);
}
// The code that calls compile, exec or eval here, CPython's current frame: the innermost Python frame, whatever calls
// them for it (map, a sort's key, functools.partial, C code in CPython). Null on an engine whose frames can't be
// verified (Safari, Bun: a frame that returned a call is gone).
function callerFrame(comps?: Frame[]): Frame | null {
  if (!engineVerified()) return null;
  const saved = frameState.captureLimit;
  try {
    // (the caller is nearly always near: a deep stack is read whole only when it isn't)
    for (const limit of [40, Infinity]) {
      frameState.captureLimit = limit;
      const found = withSites((sites) => {
        if (!isCallSites(sites)) return undefined;
        if (comps !== undefined) comps.length = 0;
        for (const cs of sites) {
          const [f] = pyFrames([cs]);
          if (f === undefined || (f.kind === undefined && String(cs.getFunctionName() ?? "") === "") || inC(f)) continue;
          if (f.kind !== "listcomp" && f.kind !== "setcomp" && f.kind !== "dictcomp") return f;
          comps?.push(f); // (part of the frame it is written in)
        }
        return sites.length < limit ? undefined : null;
      }, false);
      if (found !== null) return found ?? null;
    }
    return null;
  } finally {
    frameState.captureLimit = saved;
  }
}
// Whether a frame is of the library's Python for what is C code in CPython, which has no frame there: all of
// itertools, operator, bisect, _csv, io and _datetime, and some functions of four modules more.
const C_FILES = new Map<string, Set<string> | null>([
  ["itertools.py", null], ["operator.py", null], ["_operator.py", null], ["bisect.py", null],
  ["_csv.py", null], ["io.py", null], ["_io.py", null], ["_io_text.py", null], ["_datetime.py", null],
  ["functools.py", new Set(["partial", "_partial_new", "reduce", "_warn_python_reduce_kwargs", "cmp_to_key", "_lru_cache_wrapper", "_make_key"])],
  ["heapq.py", new Set(["heappush", "heappop", "heapify", "heapreplace", "heappushpop", "_siftdown", "_siftup"])],
  ["collections/__init__.py", new Set(["deque", "defaultdict", "OrderedDict", "_count_elements"])],
  ["numpy/__init__.py", new Set(["fromiter", "_fromiter_call"])],
]);
function inC(f: Frame): boolean {
  const part = C_FILES.get(f.info.library ?? "");
  if (!part) return part === null;
  // (the def or class at the top level that the line is in)
  for (let i = f.line - 1; i >= 0; i--) {
    const m = /^(?:def|class)\s+(\w+)/.exec(f.info.lines[i] ?? "");
    if (m !== null) return part.has(m[1]);
  }
  return false;
}
// The namespace of the code that calls exec or eval by another name, or by map: a module's own; in a function or a
// comprehension, as CPython's snapshot of its locals, a new one over its globals. The locals themselves can't be found on
// the stack, so their names are refused, never read from the globals; so are a class body's, where exec, which would
// write to its namespace, is refused.
function callerNamespace(fn: string): any {
  const comps: Frame[] = [];
  const f = callerFrame(comps), ns = f?.info.globals?.deref();
  if (!f || ns === undefined) return undefined;
  const at = f.first ?? f.line;
  const module = f.kind === "module";
  if (module && !comps.length) return ns;
  const inClass = !module && f.kind === undefined && new RegExp(`(?:^|[;:])\\s*class\\s+${f.name.replace(/\W/g, "")}\\b`).test(f.info.lines[at - 1] ?? "");
  if (inClass && fn !== "eval") raise(T.NotImplementedError, `${fn} called by another name in a class body is not supported yet: pass globals() and locals()`);
  const hidden = new Set<string>(inClass ? ["__module__", "__qualname__", "__firstlineno__", "__doc__", "__annotate__", "__conditional_annotations__"] : []);
  for (const [line, klass] of [...(module ? [] : [[at, inClass]]), ...comps.map((c) => [c.first ?? c.line, false])] as [number, boolean][]) {
    const names = M.loader.localNames(f.info, line, klass);
    if (names === null) raise(T.NotImplementedError, `${fn} called by another name can't tell the caller's local variables here yet: pass globals() and locals()`);
    for (const k of names!) hidden.add(k);
  }
  const own = layered(Obj.namespaceOf(new Obj.PyDict()), Obj.realGlobals(ns));
  if (!hidden.size) return own;
  const check = (k: any) => {
    if (hidden.has(k)) raise(T.NotImplementedError, `${fn} called by another name can't read the caller's local variable '${k}' yet: pass globals() and locals()`);
    if (k === Obj.NS_LOCALS) raise(T.NotImplementedError, `locals() in code that ${fn} runs, called by another name, can't show the caller's local variables yet: pass globals() and locals()`);
  };
  return new Proxy(own, {
    get: (t, k) => (check(k), Reflect.get(t, k)),
    has: (t, k) => (check(k), Reflect.has(t, k)),
    set: (t, k, v) => (hidden.delete(k as string), Reflect.set(t, k, v)),
  });
}
// The caller's __future__ features (their CO_ flags), which what is compiled here inherits, CPython's
// PyEval_MergeCompilerFlags. Looked for only once code with such an import, or compiled with such a flag, has run;
// where frames can't be verified, only a call written by name inherits (src/frontend.ts inheriting).
let anyFuture = false;
const callerFuture = (): number => (anyFuture ? callerFrame()?.info.future ?? 0 : 0);
/** A lambda of code compiled with __future__ features: its co_flags (src/emit.ts lambda). */
export const withCoFlags = (f: any, flags: number): any => ((f.$coFlags |= flags), f);
// Is a global name's miss here in code annotationlib's fake-globals run gives the fake globals (CPython runs the
// function's code with them, and every function and exec/eval code made where they are the globals; a function it
// calls has its own)? Each run calls its function inside a marker (Ty.fakeRunCall): the Python frame just inside one
// is that run's function. The innermost Python frame here is the run's when it is exec/eval code of these globals
// (which may be the ones the function's globals() gave), a run's function itself, a function whose text is inside a
// running function's text (a nested def, lambda, comprehension or generator expression, of this run or of a run it
// is nested in), or a function of exec/eval code run with these globals during the run (Ty.FakeRun scripts). A helper,
// a sibling lambda of any script or line, or the function called again is not. Null where the stack can't be read (an
// engine whose frames can't be verified, no marker, an async frame first). (Not told apart: a nested function made by
// an ordinary call of the running function, before or during the run, which CPython gives the real globals)
function fakeOwnMiss(fake: Ty.FakeRun): boolean | null {
  if (!engineVerified()) return null;
  return withSites((sites) => {
    if (!isCallSites(sites)) return null;
    let first: any, last: any, run: Ty.FakeRun | null = fake;
    const fns: { cs: any; f: any }[] = [];
    for (const cs of sites) {
      if (cs.getFunctionName() === Ty.FAKE_RUN_NAME) {
        if (last === undefined || run === null) return null;
        fns.push({ cs: last, f: run.fn.$impl ?? run.fn });
        run = run.outer;
        last = undefined;
        continue;
      }
      if (cs.isAsync()) {
        if (fns.length === 0) return null;
        break;
      }
      const [fr] = pyFrames([cs]);
      if (fr === undefined) continue;
      if (first === undefined) first = { cs, fr };
      last = cs;
    }
    // (the innermost run's function must be the frame its marker holds: not a call wrapper's callee)
    if (first === undefined || fns.length === 0 || String(fns[0].cs.getFunctionName() ?? "") !== fns[0].f.name) return null;
    if (first.fr.kind === "module") return true;
    const own = fns.filter(({ cs, f }) => String(cs.getFunctionName() ?? "") === f.name);
    if (own.some(({ cs }) => cs === first.cs)) return true;
    const file = siteFile(first.cs);
    for (let r: Ty.FakeRun | null = fake; r !== null; r = r.outer) if (r.scripts !== null && r.scripts.has(file)) return true;
    return own.some(({ cs, f }) => within(cs, f, first.cs));
  }, false);
}
// (whether the function at the call site `inner` has its text strictly inside the text of `f`, at the site `own`: V8's
// positions are 1-based, in UTF-16 units, and its lines end as ECMAScript's do)
function within(own: any, f: any, inner: any): boolean {
  const line = own.getEnclosingLineNumber?.(), col = own.getEnclosingColumnNumber?.();
  const l = inner.getEnclosingLineNumber?.(), c = inner.getEnclosingColumnNumber?.();
  if (typeof line !== "number" || typeof col !== "number" || typeof l !== "number" || typeof c !== "number" || siteFile(inner) !== siteFile(own)) return false;
  const text = Function.prototype.toString.call(f).split(/\r\n|[\n\r\u2028\u2029]/);
  const endLine = line + text.length - 1, endCol = (text.length === 1 ? col : 1) + text[text.length - 1].length - 1;
  return (l > line || (l === line && c > col)) && (l < endLine || (l === endLine && c <= endCol));
}
// (exec/eval code about to run as `jsName` in the namespace `ns`: a script of each fake-globals run of those globals)
function fakeScript(jsName: string, ns: any): void {
  if (ns === undefined) return;
  for (let r: Ty.FakeRun | null = Ty.annotateState.fake; r !== null; r = r.outer) if (r.G !== null && !r.compiled && Ty.globalsOf(ns) === r.G) (r.scripts ??= new Set()).add(jsName);
}
const siteFile = (cs: any) => String(cs.getFileName() ?? "") || String(cs.getScriptNameOrSourceURL() ?? "");
Ty.annotateState.own = fakeOwnMiss;
function frameIn(fn: string, c: Capture, d: number): PyFrame | null {
  if (d < c.frames.length) return frameOf(c, d);
  if (c.complete) return null;
  return incomplete(fn, c.frames.length);
}

// A frame: a snapshot of where its code was when sys._getframe was called,
// with no locals (f_locals is an AttributeError); its globals the live dict
// (held, as a CPython frame holds them)
class PyFrame {
  code: CodeObject | undefined;
  constructor(
    public c: Capture,
    public i: number,
  ) {}
}
function frameOf(c: Capture, i: number): PyFrame {
  return (c.made[i] ??= new PyFrame(c, i));
}
const frameType = Ty.builtinTypeFor("frame", PyFrame, "builtins", () => raise(T.TypeError, "cannot create 'frame' instances"));
// (co_name, as CPython's: <module>, <lambda> and <genexpr> for those)
function coName(f: Frame): string {
  if (f.kind === "genexpr") return "<genexpr>";
  return f.kind === undefined && f.name === "lambda" ? "<lambda>" : f.name;
}
Ty.getset(frameType, "f_code", (fr: PyFrame) => (fr.code ??= new CodeObject("", fr.c.frames[fr.i].file, "frame", false, coName(fr.c.frames[fr.i]))));
(T as any).frame = frameType;
const lineNow = (fr: PyFrame): number =>
  fr.c.raised ? raise(T.NotImplementedError, "f_lineno of a traceback's frame is not supported here (the line a frame is at now isn't tracked): its tb_lineno is the line of the exception") : fr.c.frames[fr.i].line;
Ty.getset(frameType, "f_lineno", lineNow, () => raise(T.ValueError, "f_lineno can only be set in a trace function"));
Ty.getset(frameType, "f_globals", (fr: PyFrame) => fr.c.globals[fr.i] ?? raise(T.RuntimeError, `sys._getframe: the globals of this frame (${coName(fr.c.frames[fr.i])}, in ${fr.c.frames[fr.i].file}) are unknown`));
Ty.getset(frameType, "f_back", (fr: PyFrame) => {
  if (fr.i + 1 < fr.c.frames.length) return frameOf(fr.c, fr.i + 1);
  if (fr.c.raised && !fr.c.complete) return raise(T.NotImplementedError, "the frames outside this traceback are unknown here: its exception was raised more than once, or its stack was cut");
  return fr.c.complete ? null : incomplete("_getframe", fr.c.frames.length);
});
Ty.method(frameType, "__repr__", (fr: PyFrame) => `<frame file ${F.repr(fr.c.frames[fr.i].file)}, ${fr.c.raised ? "" : `line ${fr.c.frames[fr.i].line}, `}code ${coName(fr.c.frames[fr.i])}>`);

const getframe = Obj.builtin((depth: any = undefined) => frameAt("_getframe", depth) ?? raise(T.ValueError, "call stack is not deep enough"), "_getframe");
getframe.$kw = (pos: any[], names: string[]) => (names.length ? raise(T.TypeError, "sys._getframe() takes no keyword arguments") : getframe(...pos));
getframe.__doc__ = `Return a frame object from the call stack.

If optional integer depth is given, return the frame object that many calls
below the top of the stack; 0 (the default) is the caller's frame.  Past the
outermost frame, ValueError.

Sagebrush: a frame is a snapshot of where its code was at this call, with
f_code (co_name, co_filename), f_lineno, f_back and f_globals (the live
dict); it has no f_locals.  List, set and dict comprehensions have no frame,
as in CPython 3.12+.  Only on V8 (Node, Chrome, Edge) can the frames be
verified: on other JavaScript engines this is an AttributeError, as for a
Python without it.  Where the stack can't be shown complete (the engine cut
it, or the code runs outside a Python execution, called back from
JavaScript), a depth past the known frames, or the last one's f_back, is a
RuntimeError rather than a guess.`;
const getframemodulename = Obj.builtin((...a: any[]) => {
  if (a.length > 1) raise(T.TypeError, `_getframemodulename() takes at most 1 argument (${a.length} given)`);
  const fr = frameAt("_getframemodulename", a[0]);
  if (fr === null) return null;
  const g = fr.c.globals[fr.i];
  if (g === undefined) Obj.getattr(fr, "f_globals");
  const name = Obj.dictGet(g!, "__name__");
  return name === undefined ? null : name;
}, "_getframemodulename");
// (its own count check, in CPython's words: checkModuleArity passes it by)
getframemodulename.$argRange = [0, 1];
getframemodulename.$kw = (pos: any[], names: string[], values: any[]) => {
  const bad = names.find((k) => k !== "depth");
  if (bad !== undefined) Obj.unexpectedKeyword("_getframemodulename", bad, ["depth"]);
  if (pos.length + names.length > 1) raise(T.TypeError, `_getframemodulename() takes at most 1 argument (${pos.length + names.length} given)`);
  return getframemodulename(...pos, ...values);
};
getframemodulename.__doc__ = `Return the name of the module for a calling frame.

The default depth returns the module containing the call to this API.
A more typical use in a library will pass a depth of 1 to get the user's
module rather than the library module.

If no frame, module, or name can be found, returns None.

Sagebrush: the name is the frame's globals' __name__ now.  CPython's is the
running function's __module__: the two differ only where a function's
__module__ was reassigned after the def, or its globals' __name__ has
changed since.  Only on V8 (Node, Chrome, Edge) can the frames be verified:
on other JavaScript engines this is an AttributeError, as for a Python
without it.  Where the stack can't be shown complete, a depth past the known
frames is a RuntimeError rather than None (see sys._getframe).`;
for (const f of [getframe, getframemodulename]) f.__module__ = "sys";
M.sysExtras._getframe = getframe;
M.sysExtras._getframemodulename = getframemodulename;
// The frame a warning starts from: its caller's, with the frames of Python functions standing for C ones
// (M.cFunctions: warnings.warn's own, lib/_operator.py's, functools.partial's __call__, lib/numpy's types' methods
// and the functions of NumPy's C extension) dropped from the chain,
// f_back too, as CPython's stacklevel counts Python frames and a C function has none. A frame is one by its
// function's identity: its module's own code (never an exec's or another module's, whatever its filename), in
// that module's namespace, at the def line. Keep the warning path independent of the replaceable sys._getframe
// attribute.
// In a module whose C functions are written over its own helpers (M.cHelperModules: lib/numpy's scalar methods call
// its helpers, as NumPy's C code calls its own C), from a frame standing for C inward, frames of that module's own
// code are dropped as well, up to the first frame of other code (a user's __index__, called back, has its frame).
// A wrapper's frame (M.wrapperFunctions) is dropped alone.
const ownModule = (f: Frame): any => {
  const ns = f.info.module ? f.info.globals?.deref() : undefined;
  return ns === undefined ? undefined : M.ownNamespace(ns);
};
M.sysExtras._sagebrush_warning_frame = Obj.builtin(() => {
  const c = capture("_getframe");
  const keep: boolean[] = new Array(c.frames.length);
  // (the modules of the C function being run, outermost frame first: c.frames is innermost first)
  let inside = new Set<any>();
  for (let i = c.frames.length - 1; i >= 0; i--) {
    const f = c.frames[i], ns = ownModule(f);
    if (ns !== undefined && f.first !== undefined && M.cFunctions.get(ns)?.has(f.first) === true) {
      if (M.cHelperModules.has(ns)) inside.add(ns);
      keep[i] = false;
    } else if (ns !== undefined && (inside.has(ns) || (f.first !== undefined && M.wrapperFunctions.get(ns)?.has(f.first) === true))) {
      keep[i] = false;
    } else {
      keep[i] = true;
      inside = new Set();
    }
  }
  const python: Capture = { frames: c.frames.filter((_, i) => keep[i]), globals: c.globals.filter((_, i) => keep[i]), complete: c.complete, made: [] };
  // (the helper's own caller, warnings.warn, is the first frame: dropped as standing for C, or else skipped here)
  return frameIn("_getframe", python, keep[0] ? 1 : 0);
}, "_sagebrush_warning_frame");

// The frames of a handled exception's traceback, as CPython's: from the
// frame that caught it (excEnter records which function that was) to where
// it was raised, however the stack has changed since. Refused, not guessed,
// where that frame can't be told: the function isn't among the raise's
// frames, or is there more than once (recursion through the handler), or
// the JS stack limit may have cut the raise's outer frames off. (Every
// exception format_exc shows, the chain's too, was caught or passed through
// a finally; one never raised has no frames.)
function caughtFrames(e: any): Frame[] {
  if (e.$tb === undefined) return [];
  const r = raisedFrames(e);
  return r.frames.slice(caughtAt(e, r));
}
// (the index of the catching frame among raisedFrames'; past the last for an exception that has no traceback)
function caughtAt(e: any, r: Raised): number {
  const { frames, cut, why, outer, inFrame } = r;
  const c = e.$caught;
  const unknown = (why: string) => raise(T.NotImplementedError, `which frame caught this exception is unknown: ${why}`);
  // (not caught by Python code: never raised, as a cause made by
  // ValueError("x"), so no traceback, as CPython's __traceback__ None; or
  // raised, then consumed by the runtime (hasattr, next's default...),
  // whose catches record nothing: refused, CORR-581-1)
  if (c === undefined) {
    if (e.$raised === true) unknown("it was caught by the runtime (as hasattr, or a default of getattr or next, does), which keeps no record of where");
    return frames.length;
  }
  if (c.tb !== e.$tb) unknown("it was raised again and not caught since");
  if (why !== null) unknown(why);
  if (c.from === true) return outer!; // (its __traceback__ was assigned since)
  // (the catching frame: from the one JS frame excEnter kept, or, for a
  // generator's exception as it resumed, the generator's own)
  let catcher: Frame | undefined = c.frame;
  if (catcher === undefined) {
    const near = pyFrames(sitesOf(c.at));
    catcher = near[near.length - 1];
  }
  if (catcher === undefined) unknown("it was not caught in Python code");
  if (cut) unknown(`its traceback is deeper than the ${framesKept()} JavaScript frames kept`);
  const at: number[] = [];
  const fr = catcher!;
  frames.forEach((f, i) => (outer === undefined || i < outer) && f.fn === fr.fn && at.push(i));
  if (outer !== undefined && inFrame === fr.fn) at.push(outer); // (the frame it goes on from caught it again)
  if (at.length === 0) unknown(`${fr.name} caught it, but is not among the frames it was raised through`);
  if (at.length > 1) unknown(`${fr.name}, which caught it, is ${at.length} of the frames it was raised through (recursion through the handler)`);
  return at[0];
}
// (the same, and refused where frames it had before it was raised again aren't among them: a traceback object is
// never a part of one that looks whole)
// (a list, set or dict comprehension is part of the frame it is written in, as in CPython 3.12+)
function shownFrames(frames: Frame[]): Frame[] {
  if (!frames.some((f) => f.kind === "listcomp" || f.kind === "setcomp" || f.kind === "dictcomp")) return frames;
  const out: Frame[] = [];
  for (const f of frames) {
    if (out.length && (f.kind === "listcomp" || f.kind === "setcomp" || f.kind === "dictcomp")) out.push({ ...out.pop()!, line: f.line, text: f.text });
    else out.push(f);
  }
  return out;
}
function allCaughtFrames(e: any): Frame[] {
  const frames = caughtFrames(e), { partial } = raisedFrames(e);
  return partial === undefined ? frames : raise(T.NotImplementedError, `which frame caught this exception is unknown: ${partial}`);
}

// A traceback object: an exception's frames from the one that caught it, from the i-th on. Which they are is worked out
// when one of its attributes is read, and refused in words where it can't be told, so that reading __traceback__ (every
// `with` an exception passes through does) costs next to nothing.
class PyTraceback {
  next: PyTraceback | null | undefined;
  frame: PyFrame | undefined;
  constructor(
    public state: TracebackState,
    public i: number,
    public known: { frames?: Frame[]; capture?: Capture } = {},
    public owner: any = null, // (the exception whose __traceback__ it was read from)
  ) {}
  get frames(): Frame[] {
    return (this.known.frames ??= shownFrames(allCaughtFrames(this.state)));
  }
}
const tracebackType = Ty.builtinTypeFor("traceback", PyTraceback, "builtins", () => raise(T.NotImplementedError, "types.TracebackType(...) is not supported here: a traceback is made only by raising an exception"));
(T as any).traceback = tracebackType;
Ty.getset(tracebackType, "tb_lineno", (tb: PyTraceback) => tb.frames[tb.i].line);
Ty.getset(tracebackType, "tb_next", (tb: PyTraceback) => (tb.next ??= tb.i + 1 < tb.frames.length ? new PyTraceback(tb.state, tb.i + 1, tb.known) : null), (_tb: PyTraceback, _v: any) =>
  raise(T.NotImplementedError, "assigning a traceback's tb_next is not supported here"));
Ty.getset(tracebackType, "tb_lasti", () => raise(T.NotImplementedError, "tb_lasti is not supported here: there is no bytecode (tb_lineno is the line)"));
// (its frame: where its code was when the exception was raised; its line now isn't known, src PyFrame's getters)
Ty.getset(tracebackType, "tb_frame", (tb: PyTraceback) => {
  if (tb.frame === undefined) {
    const c = (tb.known.capture ??= tracebackCapture(tb));
    tb.frame = frameOf(c, tb.frames.length - 1 - tb.i);
  }
  return tb.frame;
});
Ty.method(tracebackType, "__dir__", () => ["tb_frame", "tb_lasti", "tb_lineno", "tb_next"]);
// (the frames of a traceback, innermost first, and those outside it where the stack of its raise is whole)
function tracebackCapture(tb: PyTraceback): Capture {
  const r = raisedFrames(tb.state), own = tb.frames, caught = allCaughtFrames(tb.state).length;
  const outside = r.outer === undefined && tb.state.$reraised?.tb !== tb.state.$tb && r.frames.length >= caught ? shownFrames(r.frames.slice(0, r.frames.length - caught)) : null;
  const frames = (outside ?? []).concat(own).reverse();
  return {
    frames,
    globals: frames.map((f) => {
      const ns = f.info.globals?.deref();
      return ns === undefined ? undefined : Ty.globalsOf(ns);
    }),
    complete: outside !== null && !r.cut,
    made: [],
    raised: true,
  };
}
Obj.hooks.traceback = (e: any) => {
  if (e === null || typeof e !== "object" || e.$tb === undefined || (e.$caught === undefined && e.$raised !== true)) return null;
  const k = e.$traceback;
  if (k !== undefined && k.tb === e.$tb && k.caught === e.$caught) return k.object;
  const object = new PyTraceback(stateOf(e), 0, {}, e);
  // (assigned None and not gone on to another frame: still none)
  if (e.$reraised?.tb === e.$tb && e.$reraised.none === true) {
    try {
      if (object.frames.length === 0) return null;
    } catch {}
  }
  e.$traceback = { tb: e.$tb, caught: e.$caught, object };
  return object;
};
Obj.hooks.setTraceback = (e: any, v: any) => {
  if (v !== null && !(v instanceof PyTraceback)) raise(T.TypeError, "__traceback__ must be a traceback or None");
  if (v === Obj.hooks.traceback(e)) return;
  if (v !== null && v.i === 0 && v.owner === e) {
    // (one it had itself: it goes on from where it was caught then)
    const s: TracebackState = v.state;
    for (const k of ["$tb", "$caught", "$reraised"] as const) setHidden(e, k, s[k]);
    e.$raised = true;
    setHidden(e, "$traceback", { tb: s.$tb, caught: s.$caught, object: v });
    return;
  }
  raisedFrames(e); // (worked out now: assignments and raises, however many, leave no chain)
  const before = stateOf(e), tb = {}, caught = { tb, from: true };
  setHidden(e, "$tb", tb);
  setHidden(e, "$caught", caught);
  setHidden(e, "$reraised", { tb, frames: undefined, assigned: { before, tb: v }, none: v === null });
  e.$raised = true;
  setHidden(e, "$traceback", { tb, caught, object: v });
};

// (limit, as traceback's: the first `limit` frames, or with a negative one
// the last -limit; null: all). The items CPython's format_exception lists:
// the header, one per frame, the exception's line)
function formatOne(e: any, caught = false, limit: number | null = null): string[] {
  const out: string[] = [];
  let frames = shownFrames(caught ? caughtFrames(e) : framesOf(e));
  if (limit !== null) frames = limit >= 0 ? frames.slice(0, limit) : frames.slice(Math.max(0, frames.length + limit));
  if (frames.length) {
    out.push("Traceback (most recent call last):\n");
    // (never a traceback that seems to start in the middle of the program)
    if (limit === null && firefoxStacks && raisedFrames(e).cut) out.push(`  [the outermost calls are missing: Firefox keeps only the last ${framesKept()} JavaScript calls]\n`);
    out.push(...foldedLines(frames));
  }
  out.push(...exceptionOnly(e));
  return out;
}
// (a traceback's entries, each `  File "name", line N, in func` and its line)
const entryLines = (frames: Frame[]) => frames.map((f) => `  File "${f.file}", line ${f.line}, in ${coName(f)}\n` + (f.text ? `    ${f.text}\n` : ""));

// (the same, an entry repeated more than 3 times in a row said once, with how often, as CPython's StackSummary.format)
function foldedLines(frames: Frame[]): string[] {
  const out: string[] = [];
  const CUTOFF = 3;
  let last: Frame | null = null,
    count = 0;
  const repeated = () => {
    const n = count - CUTOFF;
    if (n > 0) out.push(`  [Previous line repeated ${n} more time${n > 1 ? "s" : ""}]\n`);
  };
  for (const f of frames) {
    if (last === null || last.file !== f.file || last.line !== f.line || last.name !== f.name) {
      repeated();
      last = f;
      count = 0;
    }
    if (++count <= CUTOFF) out.push(...entryLines([f]));
  }
  repeated();
  return out;
}

// The entries of a handled exception's traceback alone, as format_exception lists them between its header and the
// exception's lines, with no str() of the exception (atexit's report, lib/_atexit.py, writes the frames as
// PyTraceBack_Print does, then str()s the exception once, as CPython's write_unraisable_exc_file)
M.sysExtras._sagebrush_tb_entries = Obj.builtin((e: any) => entryLines(Obj.isinstance(e, T.BaseException) ? shownFrames(caughtFrames(e)) : []), "_sagebrush_tb_entries");

// The exception's own lines, as traceback.format_exception_only: its type and
// message; a SyntaxError's with where it was found above (syntaxErrorLines).
function exceptionOnly(e: any): string[] {
  const t = Obj.typeOf(e);
  // (the module as CPython's reads it: the class's __module__, assigned in its body or later, else where it was made)
  const dm = t.$dict?.get("__module__");
  const m = typeof dm === "string" ? dm : t.$module;
  const mod = m === "builtins" || m === "__main__" ? "" : m + ".";
  const stype = `${mod}${t.$qualname}`;
  if (Obj.isinstance(e, T.SyntaxError)) return syntaxErrorLines(e, stype);
  let msg: string;
  try {
    msg = F.str(e);
  } catch {
    msg = "<exception str() failed>";
  }
  return [`${stype}${msg ? ": " + msg : ""}\n`];
}

// (Python's str.isspace, for the caret line's alignment)
const PY_SPACE_CODES = new Set([0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000]);
const isPySpace = (c: string) => PY_SPACE_CODES.has(c.codePointAt(0)!);

// A SyntaxError's lines, as CPython 3.14's TracebackException.
// _format_syntax_error: `  File "name", line N`, the line's text stripped
// of its indentation, carets under offset..end_offset (1-based, in code
// points), then "Type: msg" (the file name after it when there is no line).
// Not CPython's keyword-typo hint ("Did you mean 'for'?"), which needs the
// compiler's metadata.
function syntaxErrorLines(e: any, stype: string): string[] {
  const out: string[] = [];
  // (an offset is any int, as CPython's isinstance(offset, int): a bool, an
  // int subclass's value too; the correctness review's CORR-PR54-1)
  const num = (v: any): number | null => (typeof v === "boolean" ? Number(v) : v !== null && v !== undefined && Obj.isinstance(v, T.int) ? Number(O.index(v)) : null);
  const strOf = (v: any): string | null => (typeof v === "string" ? v : v !== null && v !== undefined && Obj.isinstance(v, T.str) ? F.str(v) : null);
  let suffix = "";
  if (e.lineno !== null && e.lineno !== undefined) {
    const file = e.filename === null || e.filename === undefined || !O.truth(e.filename) ? "<string>" : F.str(e.filename);
    out.push(`  File "${file}", line ${F.str(e.lineno)}\n`);
  } else if (e.filename !== null && e.filename !== undefined) {
    suffix = ` (${F.str(e.filename)})`;
  }
  const text = strOf(e.text);
  if (text !== null) {
    const rtext = Array.from(text.replace(/\n+$/, ""));
    let i = 0;
    while (i < rtext.length && (rtext[i] === " " || rtext[i] === "\n" || rtext[i] === "\f")) i++;
    const ltext = rtext.slice(i);
    const spaces = rtext.length - ltext.length;
    const len = Array.from(text).length;
    let offset = num(e.offset);
    if (e.offset === null || e.offset === undefined) {
      out.push(`    ${ltext.join("")}\n`);
    } else if (offset !== null) {
      const endOffsetAttr = num(e.end_offset);
      let endOffset: number;
      if (O.truth(O.eq(e.lineno, e.end_lineno))) endOffset = endOffsetAttr !== null && endOffsetAttr !== 0 ? endOffsetAttr : offset;
      else endOffset = rtext.length + 1;
      if (len && offset > len) offset = rtext.length + 1;
      if (len && endOffset > len) endOffset = rtext.length + 1;
      if (offset >= endOffset || endOffset < 0) endOffset = offset + 1;
      const colno = offset - 1 - spaces;
      const endColno = endOffset - 1 - spaces;
      out.push(`    ${ltext.join("")}\n`);
      if (colno >= 0) {
        const caretspace = ltext.slice(0, colno).map((c) => (isPySpace(c) ? c : " ")).join("");
        out.push(`    ${caretspace}${"^".repeat(Math.max(0, endColno - colno))}\n`);
      }
    }
  }
  let msg: string;
  try {
    msg = O.truth(e.msg ?? null) ? F.str(e.msg) : "<no detail available>";
  } catch {
    msg = "<exception str() failed>";
  }
  out.push(`${stype}: ${msg}${suffix}\n`);
  return out;
}

export function formatException(e: any, caught = false, limit: number | null = null, chain = true): string {
  return formatExceptionItems(e, caught, limit, chain).join("");
}

export function formatExceptionItems(e: any, caught = false, limit: number | null = null, chain = true): string[] {
  const parts: string[][] = [];
  const seen = new Set<any>();
  let cur = e;
  while (cur !== null && cur !== undefined && !seen.has(cur)) {
    seen.add(cur);
    parts.unshift(formatOne(cur, caught, limit));
    if (!chain) break;
    if (cur.__cause__ !== null && cur.__cause__ !== undefined) {
      parts.unshift(["\nThe above exception was the direct cause of the following exception:\n\n"]);
      cur = cur.__cause__;
    } else if (cur.__context__ !== null && cur.__context__ !== undefined && cur.__suppress_context__ !== true) {
      parts.unshift(["\nDuring handling of the above exception, another exception occurred:\n\n"]);
      cur = cur.__context__;
    } else break;
  }
  return parts.flat();
}

// Sage mode: an int literal of Sage source beside NumPy's numbers (side: 1 the left operand, 2 the right one, 3 both;
// frontend.ts) is Sage's Integer, an int64 of its own that no smaller type takes in (np.uint8 250 + 10 is 260, not 4),
// and a NumPy integer on its right comes into ZZ (ops.ts's SAGE_NP).
type Binary = (a: any, b: any) => any;
const besideNumPy = (f: Binary, a: any, b: any, side: number, inplace = false): any => {
  const p = O.SAGE_NP.read === null ? null : O.SAGE_NP.read(a, b, side, inplace);
  return p === null ? f(a, b) : f(p[0], p[1]);
};
const besideNumPyT = (f: Binary, fT: (a: any, b: any, w: number) => any, a: any, b: any, w: number, side: number): any => {
  const p = O.SAGE_NP.read === null ? null : O.SAGE_NP.read(a, b, side, false);
  return p === null ? fT(a, b, w) : f(p[0], p[1]);
};
// (a function of its own for each operator, small numbers first: a loop over them costs what the plain operator's does)
const objects = (a: any, b: any) => typeof a === "object" || typeof b === "object";
const other = (f: Binary, a: any, b: any, side: number, inplace = false) => (objects(a, b) ? besideNumPy(f, a, b, side, inplace) : f(a, b));
const fits = Number.isSafeInteger;
// (an Integer by a number below 0 is the other shift, as in Sage: 3 >> -2 is 12)
const shift = (f: Binary, back: Binary): Binary => (a, b) => (O.isPyInt(a) && O.isPyInt(b) && b < 0 ? back(a, O.neg(b)) : f(a, b));
const shl = shift(O.lshift, O.rshift), shr = shift(O.rshift, O.lshift), ishl = shift(O.ilshift, O.rshift), ishr = shift(O.irshift, O.lshift);
const SAGE_OPS = {
  sadd(a: any, b: any, side: number): any {
    if (typeof a === "number" && typeof b === "number" && fits(a) && fits(b)) {
      const r = a + b;
      if (fits(r)) return r;
    }
    return other(O.add, a, b, side);
  },
  ssub(a: any, b: any, side: number): any {
    if (typeof a === "number" && typeof b === "number" && fits(a) && fits(b)) {
      const r = a - b;
      if (fits(r)) return r;
    }
    return other(O.sub, a, b, side);
  },
  smul(a: any, b: any, side: number): any {
    if (typeof a === "number" && typeof b === "number" && fits(a) && fits(b)) {
      const r = a * b + 0;
      if (fits(r)) return r;
    }
    return other(O.mul, a, b, side);
  },
  saddT(a: any, b: any, w: number, side: number): any {
    if (typeof a === "number" && typeof b === "number" && fits(a) && fits(b)) {
      const r = a + b;
      if (fits(r)) return r;
    }
    return objects(a, b) ? besideNumPyT(O.add, O.addT, a, b, w, side) : O.add(a, b);
  },
  ssubT(a: any, b: any, w: number, side: number): any {
    if (typeof a === "number" && typeof b === "number" && fits(a) && fits(b)) {
      const r = a - b;
      if (fits(r)) return r;
    }
    return objects(a, b) ? besideNumPyT(O.sub, O.subT, a, b, w, side) : O.sub(a, b);
  },
  smulT(a: any, b: any, w: number, side: number): any {
    if (typeof a === "number" && typeof b === "number" && fits(a) && fits(b)) {
      const r = a * b + 0;
      if (fits(r)) return r;
    }
    return objects(a, b) ? besideNumPyT(O.mul, O.mulT, a, b, w, side) : O.mul(a, b);
  },
  siadd(a: any, b: any, side: number): any {
    if (typeof a === "number" && typeof b === "number" && fits(a) && fits(b)) {
      const r = a + b;
      if (fits(r)) return r;
    }
    return other(O.iadd, a, b, side, true);
  },
  sisub(a: any, b: any, side: number): any {
    if (typeof a === "number" && typeof b === "number" && fits(a) && fits(b)) {
      const r = a - b;
      if (fits(r)) return r;
    }
    return other(O.isub, a, b, side, true);
  },
  simul(a: any, b: any, side: number): any {
    if (typeof a === "number" && typeof b === "number" && fits(a) && fits(b)) {
      const r = a * b + 0;
      if (fits(r)) return r;
    }
    return other(O.imul, a, b, side, true);
  },
  sfloordiv: (a: any, b: any, side: number): any => (typeof a === "number" && typeof b === "number" ? O.floordiv(a, b) : other(O.floordiv, a, b, side)),
  sifloordiv: (a: any, b: any, side: number): any => (typeof a === "number" && typeof b === "number" ? O.floordiv(a, b) : other(O.ifloordiv, a, b, side, true)),
  smod: (a: any, b: any, side: number): any => (typeof a === "number" && typeof b === "number" ? O.mod(a, b) : other(O.mod, a, b, side)),
  simod: (a: any, b: any, side: number): any => (typeof a === "number" && typeof b === "number" ? O.mod(a, b) : other(O.imod, a, b, side, true)),
  slshift: (a: any, b: any, side: number): any => (!objects(a, b) ? (side & 1 ? shl : O.lshift)(a, b) : other(shl, a, b, side)),
  silshift: (a: any, b: any, side: number): any => (!objects(a, b) ? (side & 1 ? shl : O.lshift)(a, b) : other(ishl, a, b, side, true)),
  srshift: (a: any, b: any, side: number): any => (!objects(a, b) ? (side & 1 ? shr : O.rshift)(a, b) : other(shr, a, b, side)),
  sirshift: (a: any, b: any, side: number): any => (!objects(a, b) ? (side & 1 ? shr : O.rshift)(a, b) : other(ishr, a, b, side, true)),
  sand: (a: any, b: any, side: number): any => (typeof a === "number" && typeof b === "number" ? O.and(a, b) : other(O.and, a, b, side)),
  siand: (a: any, b: any, side: number): any => (typeof a === "number" && typeof b === "number" ? O.and(a, b) : other(O.iand, a, b, side, true)),
  sor: (a: any, b: any, side: number): any => (typeof a === "number" && typeof b === "number" ? O.or(a, b) : other(O.or, a, b, side)),
  sior: (a: any, b: any, side: number): any => (typeof a === "number" && typeof b === "number" ? O.or(a, b) : other(O.ior, a, b, side, true)),
  sxor: (a: any, b: any, side: number): any => (typeof a === "number" && typeof b === "number" ? O.xor(a, b) : other(O.xor, a, b, side)),
  sixor: (a: any, b: any, side: number): any => (typeof a === "number" && typeof b === "number" ? O.xor(a, b) : other(O.ixor, a, b, side, true)),
};

// Sage mode: `/` on two ints is an exact rational (sage_all.Rational); on two bools, no Integers, Python's float.
let sageIntDiv: any;
function intdiv(a: any, b: any): any {
  if (O.isPyInt(a) && O.isPyInt(b) && !(typeof a === "boolean" && typeof b === "boolean")) {
    sageIntDiv ??= Obj.getattr(M.importModule("sage_all"), "_intdiv");
    return Obj.callObj(sageIntDiv, [a, b]);
  }
  return O.truediv(a, b);
}
const sagediv = (a: any, b: any, side = 0) => (side && objects(a, b) ? besideNumPy(intdiv, a, b, side) : intdiv(a, b));
const iintdiv = (a: any, b: any) => (O.isPyInt(a) && O.isPyInt(b) ? intdiv(a, b) : O.itruediv(a, b));
const isagediv = (a: any, b: any, side = 0) => (side && objects(a, b) ? besideNumPy(iintdiv, a, b, side, true) : iintdiv(a, b));
// ...and an int to a negative int power is a Rational too: 2^-1 == 1/2.
const negIntPow = (a: any, b: any) => O.isPyInt(a) && O.isPyInt(b) && b < 0;
const intpow = (a: any, b: any) => (negIntPow(a, b) ? intdiv(1, O.pow(a, O.neg(b))) : O.pow(a, b));
const sagepow = (a: any, b: any, side = 0) => (side && objects(a, b) ? besideNumPy(intpow, a, b, side) : intpow(a, b));
const iintpow = (a: any, b: any) => (negIntPow(a, b) ? intpow(a, b) : O.ipow(a, b));
const isagepow = (a: any, b: any, side = 0) => (side && objects(a, b) ? besideNumPy(iintpow, a, b, side, true) : iintpow(a, b));
// ...and ~ of an int is its inverse, 1/n, as Sage's Integer.__invert__ (a bool
// keeps Python's bitwise ~, as in Sage)
const sageinvert = (a: any) => (O.isPyInt(a) && typeof a !== "boolean" ? intdiv(1, a) : O.invert(a));

// ------------------------------------------------------------------ the runtime object

// Ctrl-C and the page's flush request in compiled loops (`if (INTR[0] & 17)
// interrupted();`, emit.ts): a flush request sends what was printed so far
// (bit 4 consumed); a Ctrl-C is a KeyboardInterrupt (bit 0 consumed); the
// word's other bits left.
function interrupted(): void {
  if (takeFlush()) {
    B.stdout.flush();
    B.stderr.flush();
  }
  raiseCtrlC();
}

export const R: any = {
  $i: B.intrinsics,
  // a compiled __annotate__'s format: 1 for VALUE and VALUE_WITH_FAKE_GLOBALS, as CPython's (`format > 2`, a TypeError
  // for a format that isn't a number; any other NotImplementedError); ours, 3 for annotationlib's fake-globals run of it
  // (sys._sagebrush_fake_annotate, given VALUE_WITH_FAKE_GLOBALS: src/emit.ts annotateFn)
  annotateFormat: (f: any, self: any): number => {
    if (O.truth(O.gt(f, 2))) return raise(T.NotImplementedError);
    const fake = Ty.annotateState.fake;
    return fake !== null && fake.fn === self && O.truth(O.eq(f, 2)) ? ((fake.compiled = true), 3) : 1;
  },
  // (the fake-globals run's: whether it evaluates no name, CPython's second run, every name a stringifier)
  fwdAll: (): boolean => Ty.annotateState.fake !== null && !Ty.annotateState.fake.evaluate,
  // (the fake-globals run's, in a compiled __annotate__'s own code: a global name its globals and builtins don't have,
  // its dict's __missing__'s stringifier)
  fwdMiss: (load: () => any, name: string): any => {
    try {
      return load();
    } catch (e: any) {
      if (Ty.annotateState.fake === null || !Obj.isinstance(Obj.toPyExc(e), T.NameError)) throw e;
      return Obj.callObj(Obj.getattr(Ty.annotateState.fake.dict, "__missing__"), [name]);
    }
  },
  // (the fake-globals run's stringifier for a name: a global's from its dict's __missing__, a closure's with its cell)
  fwdName: (name: string, cell: any): any => {
    const d = Ty.annotateState.fake!.dict;
    return cell == null ? Obj.callObj(Obj.getattr(d, "__missing__"), [name]) : Obj.callObj(Obj.getattr(d, "_sagebrush_cell_name"), [name, cell]);
  },
  // (the fake-globals run's dict of the function's closure cells, _build_closure's cell_dict: none, None)
  fwdCells: (cells: () => any): void => {
    const c = cells();
    if (Ty.annotateState.fake !== null) {
      if (c === null) return void (Ty.annotateState.fake.cells = null);
      const d = Obj.newDict();
      for (const k of Object.keys(c)) Obj.dictSet(d, k, c[k]);
      Ty.annotateState.fake.cells = d;
    }
  },
  annotateSig: Obj.sig(["format"], { posonly: 1 }),
  // whether a module's annotated statement i has run
  annotIn: (s: any, i: number) => O.truth(O.contains(s, i)),
  /** Set by an embedding (the browser worker): display(bundle) -> shown?, and other hooks. */
  host: null,
  /** Set by an embedding whose program's stdin is a pipe or a file (the CLI's): input() reads its lines. */
  stdinInput: false,
  INTR,
  POLL: readIntr,
  interrupted,
  // live progress (design-estimates-progress r4 §6): R.progress.snapshot()
  // is every call in progress, as progress/1 records; .buffer the shared slots
  progress: { snapshot: () => Prog.snapshot(), buffer: Prog.PROGRESS },
  mimeBundle,
  displayText,
  ...O,
  ...F,
  sagediv,
  isagediv,
  sagepow,
  isagepow,
  sageinvert,
  ...SAGE_OPS,
  T,
  FloatBox: Obj.FloatBox,
  PyDict: Obj.PyDict,
  DONE: Obj.DONE,
  NotImplemented: Obj.NotImplemented,
  Ellipsis: Obj.Ellipsis,
  tuple,
  sumAcc: (start: any) => new B.SumAcc(start),
  genStopped: O.genStopped,
  raise,
  raiseExc: Obj.raiseExc,
  toPyExc: Obj.toPyExc,
  excMatch: Obj.excMatch,
  getattr: Obj.getattr,
  setattr: Obj.setattr,
  delattr: Obj.delattr,
  siteGet: Obj.siteGet,
  siteSet: Obj.siteSet,
  siteCall: Obj.siteCall,
  frameEnter,
  frameLeave,
  withCoFlags,
  callObj: Obj.callObj,
  callKw: Obj.callKw,
  tooManyArgs: Obj.tooManyArgs,
  missingArg: Obj.missingArg,
  dictSet: Obj.dictSet,
  newDict: Obj.newDict,
  typeOf: Obj.typeOf,
  superOf: Ty.superOf,
  superNoArgs: Ty.superNoArgs,
  superAttr: Ty.superAttr,
  newCell: Ty.newCell,
  varCell: Ty.varCell,
  withClassCell: Ty.withClassCell,
  classCellGet: Ty.classCellGet,
  makeRange: Ty.makeRange,
  PyRange: Ty.PyRange,
  defn,
  globalsDict: Obj.globalsDict,
  moduleLocals: Obj.moduleLocals,
  realGlobals: Obj.realGlobals,
  localsDict,
  sortedKeys,
  dirModule,
  lazyUnloaded,
  delName,
  originalBuiltins,
  builtinsOf: M.builtinsOf,
  builtinName: M.builtinName,
  sageForm: Obj.sageForm,
  sageOwner: Obj.sageOwner,
  nameLoad: M.nameLoad,
  fileOnceOpen: FO.fileOnceOpen,
  fileOnceBegin: FO.fileOnceBegin,
  fileOnceEnd: FO.fileOnceEnd,
  fileOnceAbort: FO.fileOnceAbort,
  fileOnceS: FO.fileOnceS,
  fileOnceTake: FO.fileOnceTake,
  globalLoads,
  buildClassOf,
  classNamespace,
  classModuleIn,
  classLocals,
  setupAnnotations,
  classDictCell,
  classDict,
  classModule,
  unboundName,
  execIn,
  evalIn,
  introCall,
  callEx,
  kwAdds,
  starArgs,
  kwDone,
  introFn,
  dictOf,
  yieldFrom,
  yfr,
  markCoro,
  awaitIter,
  withEnter,
  withExit,
  reraise,
  excEnter: Obj.excEnter,
  excLeave: Obj.excLeave,
  PyBytes: Obj.PyBytes,
  dflt,
  kwdflt,
  kwMerge,
  classDef,
  builtins: B.builtins,
  gname: B.gname,
  unboundLocal: B.unboundLocal,
  unboundFree: B.unboundFree,
  stdout: B.stdout,
  stderr: B.stderr,
  importModule: M.importModule,
  builtinModuleNames: M.builtinModuleNames,
  resolvedModuleNames: M.resolvedModuleNames,
  PyComplex: Cx.PyComplex,
  importAs: M.importAs,
  importFromStmt: M.importFromStmt,
  importTop: M.importTop,
  importFrom: M.importFrom,
  importStar: M.importStar,
  resolveRelative: M.resolveRelative,
  sysModules: M.sysModules,
  IMPORT_NAME: M.IMPORT_NAME,
  importEpoch: M.importEpoch,
  loader: M.loader,
  newModule: Ty.newModule,
  formatException,
  scripts,
};

/** The library's Sage layer's runtime object in a process that isn't in Sage mode (object.ts sageLayer). */
export const plainRuntime: any = { ...R };
Object.assign(plainRuntime, { siteGet: Obj.siteGetPlain, siteCall: Obj.siteCallPlain, getitem: O.getitemPlain, iter: O.iterPlain, mul: O.mulPlain, invert: O.invertPlain });
R.plainRuntime = plainRuntime;

// A small traceback module over the runtime's own traceback formatting.
M.newBuiltinModule("traceback", (m) => {
  const exc = (a: any, b: any) => (b !== undefined && b !== null ? b : a);
  const fn = (name: string, f: any) => (m[name] = Obj.builtin(f, name));
  // format_exception(exc, /, value=, tb=, limit=None, chain=True, **kwargs),
  // print_exception(exc, /, value=, tb=, limit=None, file=None, chain=True,
  // **kwargs), format_exc(limit=None, chain=True) and print_exc(limit=None,
  // file=None, chain=True), as CPython 3.14's: their arguments by position
  // or keyword (exc only by position), limit's frames, chain, the file
  // (kwargs: the two that take **kwargs accept any other name, as CPython's,
  // which reads colorize: a true one isn't implemented, refused)
  const parse = (name: string, params: string[], posOnly: number, pos: any[], names: string[] = [], values: any[] = [], kwargs = false) => {
    const got: Record<string, any> = {};
    if (pos.length > params.length) raise(T.TypeError, `${name}() takes from ${posOnly} to ${params.length} positional arguments but ${pos.length} were given`);
    pos.forEach((v, i) => (got[params[i]] = v));
    const extra: Record<string, any> = {};
    names.forEach((k, i) => {
      if (!params.includes(k) || params.indexOf(k) < posOnly) {
        if (!kwargs) Obj.unexpectedKeyword(name, k, params.slice(posOnly));
        extra[k] = values[i];
        return;
      }
      if (Object.hasOwn(got, k)) raise(T.TypeError, `${name}() got multiple values for argument '${k}'`);
      got[k] = values[i];
    });
    for (let i = 0; i < posOnly; i++) if (!Object.hasOwn(got, params[i])) raise(T.TypeError, `${name}() missing 1 required positional argument: '${params[i]}'`);
    if (Object.hasOwn(extra, "colorize") && O.truth(extra.colorize)) raise(T.NotImplementedError, `traceback.${name}(colorize=True) is not supported here`);
    return got;
  };
  // (limit as CPython's StackSummary takes it: None, then sys.tracebacklimit,
  // a negative one 0; then limit >= 0 decides, by Python's own comparison,
  // between islice's stop (an integer 0 <= x <= sys.maxsize) and deque's
  // maxlen -limit (an int or int subclass, within ssize_t, non-negative),
  // with their errors; the
  // exact integer checked before it becomes a JS number, the correctness review's CORR-484-3)
  const MAXSIZE = 9223372036854775807n;
  // (an int or int subclass, by its payload, not its __index__ or __int__,
  // as PyLong_AsSsize_t reads it; null for anything else)
  const asInt = (x: any): bigint | null =>
    O.isPyInt(x)
      ? BigInt(O.index(x))
      : x instanceof Obj.PrimBox && Obj.typeOf(x).$mro.includes(T.int) && O.shimName(x, "int") === null
        ? BigInt(x.$v)
        : null;
  const limitOf = (v: any): number | null => {
    let lim = v;
    if (lim === undefined || lim === null) {
      lim = Obj.getattr(M.importModule("sys"), "tracebacklimit", null);
      if (lim === null) return null;
      if (O.truth(O.lt(lim, 0))) lim = 0;
    }
    if (O.truth(O.ge(lim, 0))) {
      const bad = () => raise(T.ValueError, "Stop argument for islice() must be None or an integer: 0 <= x <= sys.maxsize.");
      let n: bigint;
      try {
        n = BigInt(O.index(lim));
      } catch {
        return bad();
      }
      if (n < 0n || n > MAXSIZE) return bad();
      return Number(n);
    }
    // (deque's maxlen: an int, within ssize_t either way, then non-negative)
    const n = asInt(O.neg(lim));
    if (n === null) raise(T.TypeError, "an integer is required");
    if (n! > MAXSIZE || n! < -MAXSIZE - 1n) raise(T.OverflowError, "Python int too large to convert to C ssize_t");
    if (n! < 0n) raise(T.ValueError, "maxlen must be non-negative");
    return -Number(n);
  };
  const chainOf = (g: Record<string, any>) => (Object.hasOwn(g, "chain") ? O.truth(g.chain) : true);
  // (the exception: value if given, else exc; both or neither of value and
  // tb. A tb of None is taken as the exception's own traceback, whose frames
  // are then formatted, where CPython prints only the exception's lines (the
  // coordinator's ruling A, narrowing the correctness review's CORR-484-2).
  // Another traceback than the exception's own is formatted as the
  // exception's for this call.)
  const withTarget = (g: Record<string, any>, f: (e: any) => any) => {
    const hasV = Object.hasOwn(g, "value"), hasT = Object.hasOwn(g, "tb");
    if (hasV !== hasT) raise(T.ValueError, "Both or neither of value and tb must be given");
    const e = hasV ? g.value : g.exc;
    if (!hasT || g.tb === null) return f(e);
    if (!(g.tb instanceof PyTraceback)) raise(T.NotImplementedError, `tb must be a traceback or None, not ${Obj.typeName(g.tb)}`);
    if (e === null || !Obj.isinstance(e, T.BaseException) || g.tb === Obj.hooks.traceback(e)) return f(e);
    const was = stateOf(e);
    Obj.hooks.setTraceback(e, g.tb);
    try {
      return f(e);
    } finally {
      for (const k of ["$tb", "$caught", "$reraised"] as const) setHidden(e, k, was[k]);
      e.$raised = was.$raised;
    }
  };
  const text = (e: any, limit: number | null, chain: boolean) => (e === null || e === undefined ? ["NoneType: None\n"] : formatExceptionItems(e, true, limit, chain));
  // (to file, else the current sys.stderr; None: nothing; per item, a write
  // of it and of "", as CPython's print(item, file=file, end=""))
  const emit = (items: string[], file: any) => {
    if (file === undefined || file === null) {
      file = Obj.getattr(M.importModule("sys"), "stderr", null);
      if (file === null) return null;
    }
    const w = Obj.getattr(file, "write");
    for (const l of items) {
      Obj.callObj(w, [l]);
      Obj.callObj(w, [""]);
    }
    return null;
  };
  const withKw = (name: string, params: string[], posOnly: number, impl: (g: Record<string, any>) => any, kwargs = false) => {
    fn(name, (...pos: any[]) => impl(parse(name, params, posOnly, pos, [], [], kwargs)));
    m[name].$kw = (pos: any[], names: string[], values: any[]) => impl(parse(name, params, posOnly, pos, names, values, kwargs));
    m[name].$kwPos = true;
  };
  withKw("format_exception", ["exc", "value", "tb", "limit", "chain"], 1, (g) => {
    return withTarget(g, (e) => text(e, limitOf(g.limit), chainOf(g)));
  }, true);
  fn("format_exception_only", (a: any, b: any = undefined) => {
    const e = exc(a, b);
    // (a SyntaxError's location lines too, as CPython's; a str() that raises is "<exception str() failed>", as
    // CPython's _safe_string writes it)
    if (Obj.isinstance(e, T.SyntaxError)) return exceptionOnly(e);
    let s: string;
    try {
      s = F.str(e);
    } catch {
      s = "<exception str() failed>";
    }
    return [`${typeName(e)}${s ? ": " + s : ""}\n`];
  });
  withKw("print_exception", ["exc", "value", "tb", "limit", "file", "chain"], 1, (g) => {
    return emit(withTarget(g, (e) => text(e, limitOf(g.limit), chainOf(g))), g.file);
  }, true);
  // (the exception being handled, as sys.exc_info() has it; None's line
  // outside any; limit as format_exception's, checked even then, as CPython)
  const formatExc = (limit: any = null, chain: any = true) => {
    const lim = limitOf(limit);
    return text(Obj.currentExc(), lim, O.truth(chain));
  };
  const excSig = Obj.sig(["limit", "chain"]);
  const tooMany = (n: number) => raise(T.TypeError, `format_exc() takes from 0 to 2 positional arguments but ${n} were given`);
  fn("format_exc", (...a: any[]) => (a.length > 2 ? tooMany(a.length) : formatExc(a[0], a[1]).join("")));
  m.format_exc.$kw = (pos: any[], names: string[], values: any[]) => (pos.length > 2 ? tooMany(pos.length) : formatExc(...bindArgs("format_exc", excSig, pos, names, values)).join(""));
  m.format_exc.$kwPos = true;
  // (print_exc prints what format_exc returns, a write per item)
  withKw("print_exc", ["limit", "file", "chain"], 0, (g) => emit(formatExc(g.limit ?? null, Object.hasOwn(g, "chain") ? g.chain : true), g.file));
  // (CPython's classes and the functions over them, Python: lib/_tracebacks.py, read on first use)
  for (const name of ["FrameSummary", "StackSummary", "walk_tb", "walk_stack", "format_list", "print_list"])
    Object.defineProperty(m, name, {
      enumerable: true,
      configurable: true,
      get: () => {
        const value = Obj.getattr(M.importModule("_tracebacks"), name);
        Object.defineProperty(m, name, { value, writable: true, enumerable: true, configurable: true });
        return value;
      },
      set: (value: any) => Object.defineProperty(m, name, { value, writable: true, enumerable: true, configurable: true }),
    });
  const summary = (frames: Frame[]) => Obj.callObj(Obj.getattr(M.importModule("_tracebacks"), "_summary"), [frames.map((f) => tuple([f.file, f.line, coName(f), f.text]))]);
  // extract_tb(tb, limit=None), format_tb and print_tb(tb, limit=None, file=None): a traceback's frames, the
  // outermost first; another object with tb_frame, tb_lineno and tb_next is walked as CPython walks it
  const extractTb = (name: string, g: Record<string, any>): any => {
    if (!Object.hasOwn(g, "tb")) raise(T.TypeError, `${name}() missing 1 required positional argument: 'tb'`);
    if (g.tb !== null && !(g.tb instanceof PyTraceback)) return Obj.callObj(Obj.getattr(M.importModule("_tracebacks"), "_extract"), [g.tb, g.limit ?? null]);
    const lim = limitOf(g.limit);
    if (g.tb === null || lim === 0) return summary([]);
    const frames = g.tb.frames.slice(g.tb.i);
    return summary(lim === null ? frames : lim >= 0 ? frames.slice(0, lim) : frames.slice(Math.max(0, frames.length + lim)));
  };
  const lines = (s: any): string[] => O.toArray(Obj.callObj(Obj.getattr(s, "format"), []));
  withKw("extract_tb", ["tb", "limit"], 0, (g) => extractTb("extract_tb", g));
  withKw("format_tb", ["tb", "limit"], 0, (g) => Obj.callObj(Obj.getattr(extractTb("format_tb", g), "format"), []));
  withKw("print_tb", ["tb", "limit", "file"], 0, (g) => emit(lines(extractTb("print_tb", g)), g.file));
  // format_stack(f=None, limit=None) and print_stack(f=None, limit=None, file=None), as CPython 3.14's: the frames
  // from the outermost to f (by default the caller's), each `  File "name", line N, in func` and its line, a frame
  // repeated more than 3 times in a row as "[Previous line repeated N more times]"; limit as extract_stack's (the
  // innermost `limit`, or with a negative one the outermost -limit), sys.tracebacklimit when None (logging's
  // stack_info and its handleError's call stack print with these)
  const stackFrames = (fn: string, f: any, limit: any): Frame[] => {
    // (a limit of 0 walks no frame at all, as CPython's islice(walk_stack(f), 0): nothing is read, on any engine)
    const lim = limitOf(limit);
    if (lim === 0) return [];
    let fr: PyFrame;
    if (f === undefined || f === null) {
      const c = capture("print_stack");
      if (c.frames.length === 0) return [];
      fr = frameOf(c, 0);
    } else if (f instanceof PyFrame) {
      fr = f;
      if (fr.c.raised) raise(T.NotImplementedError, `traceback.${fn}(f): a traceback's frame (tb_frame) is not supported here (its current line is not tracked)`);
    }
    else {
      // (CPython's walk_stack reads f.f_lineno, then f.f_back: anything else is refused, not walked)
      Obj.getattr(f, "f_lineno");
      return raise(T.NotImplementedError, `traceback's stack functions take a frame object (sys._getframe's), not ${Obj.typeName(f)}`);
    }
    // (innermost first, as walk_stack goes; past a stack that can't be shown complete, the error f_back gives)
    let frames = fr.c.frames.slice(fr.i);
    if (!fr.c.complete) incomplete("_getframe", fr.c.frames.length);
    // (each frame's line as its f_lineno reads when the stack is formatted, as CPython's.  A frame given is formatted
    // only when it is provably still running, by identity with a call on the stack here: the nearest marked call
    // at or inside it in its capture (src/emit.ts namesStack; it calls the frame's function, or is it) still
    // running, as every frame outside a running call is, the same calls at the same depths outward; its frames
    // are then read from the stack here, each at its current line.  Otherwise its current line is unknown (frames
    // are snapshots, with no line kept up to date: one that has returned, or another call of the same function
    // from the same line, can't be told by its function or lines), and it is refused, not given a wrong line)
    if (f !== undefined && f !== null) frames = runningFrames(fn, fr);
    if (lim !== null) frames = lim >= 0 ? frames.slice(0, lim) : frames.slice(Math.max(0, frames.length + lim));
    return frames.reverse();
  };
  const stackItems = (fn: string, f: any, limit: any): string[] => foldedLines(stackFrames(fn, f, limit));
  withKw("extract_stack", ["f", "limit"], 0, (g) => summary(stackFrames("extract_stack", g.f, g.limit ?? null)));
  withKw("format_stack", ["f", "limit"], 0, (g) => stackItems("format_stack", g.f, g.limit ?? null));
  withKw("print_stack", ["f", "limit", "file"], 0, (g) => emit(stackItems("print_stack", g.f, g.limit ?? null), g.file));
});

// The frames of a given frame, innermost first, read from the stack here at their current lines, when the frame
// is proved still running (stackItems); else a NotImplementedError
function runningFrames(fn: string, fr: PyFrame): Frame[] {
  const refuse = (): never =>
    raise(T.NotImplementedError, `traceback.${fn}(f): a frame that is no longer running is not supported in Sagebrush (its current line is not tracked; this frame of ${coName(fr.c.frames[fr.i])} isn't proved to be running here)`);
  let k = fr.i;
  while (k >= 0 && !fr.c.frames[k].marked) k--;
  const call = k >= 0 ? fr.c.frames[k].call : undefined;
  if (call === undefined || !call.live) return refuse();
  const now = capture("_getframe");
  const at = now.frames.findIndex((s) => s.call === call);
  if (!now.complete || at < 0) return refuse();
  const j = at + (fr.i - k);
  if (now.frames.length - j !== fr.c.frames.length - fr.i) return refuse();
  return now.frames.slice(j);
}

// The frame that caught a handled exception, as CPython's e.__traceback__.tb_frame (whose own frame
// is as it was at the raise): a live frame of the stack, whose f_back is its caller (logging's Handler.handleError walks from it to
// print the call stack).  An exception never raised has none, an AttributeError as None's tb_frame; one whose
// catching frame can't be told is refused (caughtFrames)
M.sysExtras._sagebrush_frame_line = Obj.builtin((f: any, line: any) => (f instanceof PyFrame && O.isPyInt(line) ? Ty.stripChars(f.c.frames[f.i].info.lines[Number(line) - 1] ?? "", null, true, true) : null), "_sagebrush_frame_line");
M.sysExtras._sagebrush_caught_frame = Obj.builtin((e: any) => {
  if (!Obj.isinstance(e, T.BaseException)) raise(T.TypeError, "_sagebrush_caught_frame() takes an exception");
  const tb = e.$tb === undefined ? [] : caughtFrames(e);
  if (tb.length === 0) raise(T.AttributeError, "'NoneType' object has no attribute 'tb_frame'");
  const c = capture("_getframe");
  // (the catching function's innermost frame now: the one in whose handler this runs)
  const i = c.frames.findIndex((f) => f.fn === tb[0].fn);
  if (i < 0) raise(T.NotImplementedError, `the frame that caught this exception (${tb[0].name}) has returned: its frame object is gone here`);
  return frameOf(c, i);
}, "_sagebrush_caught_frame");

// The module whose Python code is calling (for type(name, bases, ns), which
// CPython names after the caller's globals): the nearest compiled frame.
Obj.hooks.callerModule = () => {
  const stack = new Error().stack ?? "";
  const m = /\((py:[^:)]+(?:\.py)?):\d+:\d+\)|at (py:[^:\s]+):\d+:\d+/.exec(stack.split("\n").slice(2).join("\n"));
  const js = m ? m[1] ?? m[2] : undefined;
  const info = js === undefined ? undefined : scripts.get(js);
  if (info === undefined) return "__main__";
  for (const mod of M.sysModules.$m.values()) if (mod !== null && typeof mod === "object" && mod.__file__ === info.filename) return mod.__name__;
  return "__main__";
};

// `yield from` a plain list or tuple: its own iterator, which never raises, stepped directly by a small adaptor of
// one shape. A value sent in is that iterator's missing send (AttributeError); an exception thrown in is raised at
// the yield from, a StopIteration ending the delegation with its stored value (CLEANUP_THROW); a close just ends it
class ListDelegate {
  constructor(public it: any) {}
  [Symbol.iterator]() {
    return this;
  }
  next(v: any) {
    if (v !== undefined && v !== null) Obj.raise(T.AttributeError, `'${Obj.typeName(this.it)}' object has no attribute 'send'`);
    const r = this.it.$next();
    return r === Obj.DONE ? { done: true, value: null } : { done: false, value: r };
  }
  throw(e: any) {
    // (generator.throw's invalid arguments the TypeError they raise, the list iterator having no throw)
    if (e?.$rawThrow?.invalid) throw Obj.markRaised(T.TypeError(e.$rawThrow.invalid));
    if (e !== null && typeof e === "object" && Obj.isinstance(e, T.StopIteration)) return { done: true, value: e.$value ?? null };
    throw e;
  }
  return(v: any) {
    return { done: true, value: v };
  }
}
