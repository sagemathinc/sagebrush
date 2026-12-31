// Builtin types and their methods.

import * as SP from "./strpos";
import { CASEFOLD } from "./casefold-data";
import * as SU from "./str-unicode";
import { DECIMAL_SUPPLEMENT } from "./str-unicode-data";
import {
  type Hash, checkArity, ListLayout, TupleLayout, T, PyType, FloatBox, PyDict, dictMeta, PyBytes, PyByteArray, checkResizable, DONE, NotImplemented, Ellipsis,
  builtinType, markRaised, objectType, typeOf, typeName, lookupType, isOwnSlot, isType, raise, pyfn, builtin, sig, tuple,
  classSet, classDelete, firstAddedName,
  isinstance, attrName, getattr, getattrOpt, NO_ATTR, genericGetattr, setattr, genericSetattr, delattr, objectInit, objectNew, objectSetattr, selfChecked, unboundFunction,
  bindMethod, bindArgs, genericDelattr, setDictClearedOf, callKw, callObj, captureTraceback, dictGet, dictKeyHash, dictSet, storeSlot, dictDelete, dictKeyOf, isNumericKey, dictClear, hasOwn, hasInstanceDict, Signature,
  hooks, unbox, toPyExc, instanceDict, instanceDictMade, detachInstanceDict, attrNames, PrimBox, NS_DICT, NS_GLOBALS, NS_LAZY, globalsDict, IntLayout, FloatLayout, StrLayout, TypeLayout, constructPlain, constructPlainKw, positionalArray, bumpVersion, typeGetattr, typeSetattr, typeDelattr, notForType, slotArgs, noKeywords, adoptInstanceDict, dictDeleteEntry, strBucket,
  dunderFn, dunderOf, setSlotMemberProto, setDescrMissProbe,
  callDescrHook, callDescrGet,
  rebase,
  mroHooks,
  mroImplementation,
  raiseNameError,
  unexpectedKeyword,
  notBaseType,
  jsLayoutWith,
  putAttr,
} from "./object";
import * as O from "./ops";
import { timsort } from "./listsort";
import * as UC from "./unicodecs";
import { admitHeap } from "./heap";
import * as AC from "./argconv";
import { repr, str, defaultRepr, dictRepr, setRepr, format, formatConvert, formatNative, formatSpecText, floatRepr, seqRepr, percentFormat, intDigits, admitDigits, parseDigits, strReprPrefix, bytesReprPrefix, bytesRepr } from "./format";

// Store a builtin method (a JS function taking self first) in a type's dict.
// (range: its positional counts, self included, when f's own parameter list doesn't say them)
// (shown: the name a wrong count's message gives, "Random.random" where CPython's is the qualified one)
export function method(cls: PyType, name: string, f: any, s: Signature | null = null, range?: [number, number], shown = name) {
  if (s !== null) f.$sig = s;
  f = checkArity(f, shown, true, range);
  pyfn(f, name, s);
  f.$builtinMethod = true;
  f.$owner = cls; // the type whose instances this method is for (a receiver check applies everywhere it is called)
  f.__qualname__ = `${cls.$name}.${name}`;
  cls.$dict.set(name, f);
  return f;
}

// Store a builtin type's __new__ (its first argument the class to make): it
// makes only instances of that type's subtypes, checked on every way of
// calling it (positionally, and by keyword through `kw`, the adapter for
// keyword arguments, given the class first), as CPython's do.  The type is
// kept as `$allocator` (test/security.test.ts checks every type's __new__).
export function allocator(owner: PyType, f: (cls: any, ...args: any[]) => any, kw?: (pos: any[], names: string[], values: any[]) => any) {
  const check = (cls: any) => {
    if (cls === owner) return;
    if (!isType(cls)) raise(T.TypeError, `${tpName(owner)}.__new__(X): X is not a type object (${typeName(cls)})`);
    if (!cls.$mro.includes(owner)) raise(T.TypeError, `${tpName(owner)}.__new__(${tpName(cls)}): ${tpName(cls)} is not a subtype of ${tpName(owner)}`);
  };
  // (a builtin_function_or_method whose __self__ is the type, as CPython's tp_new_wrapper)
  const nw: any = builtin(function __new__(cls: any, ...args: any[]) {
    if (cls === undefined) raise(T.TypeError, `${tpName(owner)}.__new__(): not enough arguments`);
    check(cls);
    return f(cls, ...args);
  }, "__new__");
  if (kw !== undefined) {
    nw.$kw = (pos: any[], names: string[], values: any[]) => {
      if (pos.length === 0) raise(T.TypeError, `${tpName(owner)}.__new__(): not enough arguments`);
      check(pos[0]);
      return kw(pos, names, values);
    };
  }
  nw.$allocator = owner;
  nw.$static = true; // (never bound to an instance: (1).__new__ is int.__new__)
  owner.$dict.set("__new__", nw);
  return nw;
}

// A data descriptor computed by JS: type `getset_descriptor`.
export class GetSet {
  doc: any = null;
  constructor(public owner: PyType, public name: string, public get: (o: any) => any, public set: ((o: any, v: any) => void) | null = null, public del: ((o: any) => void) | null = null) {}
}
export function getset(cls: PyType, name: string, get: (o: any) => any, set: ((o: any, v: any) => void) | null = null, del: ((o: any) => void) | null = null) {
  cls.$dict.set(name, new GetSet(cls, name, get, set, del));
}
// A get/set descriptor applies only to an instance of the type it is for; a
// wrong receiver reaches a JavaScript property of an opaque object otherwise
// (design/security.md rule 6).
function descrReceiver(d: { owner: PyType; name: string }, o: any): void {
  if (!isinstance(o, d.owner)) raise(T.TypeError, `descriptor '${d.name}' for '${tpName(d.owner)}' objects doesn't apply to a '${(typeOf(o) as any).$cType === true ? tpName(typeOf(o)) : typeName(o)}' object`);
}
// (a type as descriptors' messages and reprs name it, owner or receiver: CPython's tp_name, "typing.TypeVar" for a
// C type that lib/ writes in Python (cTypeMember), else the type's name; a receiver otherwise as typeName names it,
// a runtime type's own tp_name included: "datetime.date")
const tpName = (c: PyType): string => (c === undefined ? "" : (c as any).$cType === true ? `${String(unbox(typeModule(c)))}.${c.$qualname ?? c.$name}` : (c as any).$tpName ?? c.$name);

// ------------------------------------------------------------------ object, type

const object = objectType("object", [], new Map(), "builtins");
T.object = object;
objectNew.$newOf = object; // (its __self__; no $allocator, whose check it hasn't)
object.$dict.set("__init__", objectInit);
object.$dict.set("__new__", objectNew);
object.$dict.set("__setattr__", objectSetattr);
(objectSetattr as any).__qualname__ = "object.__setattr__";
object.$dict.set("__eq__", O.objectEq);
object.$dict.set("__ne__", O.objectNe);
object.$dict.set("__hash__", O.objectHash);
for (const n of ["__lt__", "__le__", "__gt__", "__ge__"]) object.$dict.set(n, pyfn((_a: any, _b: any) => NotImplemented, n));
method(object, "__repr__", (self: any) => defaultRepr(self));
method(object, "__str__", (self: any) => {
  // The slot returns the repr hook's result unchanged; str() validates it.
  // Some built-in representations live in the runtime dispatcher rather than
  // a type slot. Keep those when the only slot is object.__repr__.
  if (lookupType(typeOf(self), "__repr__") === object.$dict.get("__repr__")) return repr(self);
  const f = O.lookupSpecial(self, "__repr__");
  return f === undefined ? repr(self) : f(self);
});
method(object, "__format__", (self: any, spec: string) => {
  if (formatSpecText(spec, "__format__") !== "") raise(T.TypeError, `unsupported format string passed to ${typeName(self)}.__format__`);
  return S(self);
});
// Explicit type.__getattribute__ still requires an exact str.
function exactAttrName(name: any): string {
  if (typeof name === "string") return name;
  if (typeof unbox(name) === "string") raise(T.NotImplementedError, `attribute names of str subclasses ('${typeName(name)}') are not supported yet`);
  return raise(T.TypeError, `attribute name must be string, not '${typeName(name)}'`);
}
method(object, "__getattribute__", (self: any, name: any) => genericGetattr(self, attrName(name), typeOf(self), undefined, false, name));
// (its arguments as a slot wrapper's: slotArgs)
{
  const od: any = noKeywords(pyfn(function __delattr__(self: any, name: string) {
    slotArgs("__delattr__", "object", arguments, 1);
    notForType(self, "__delattr__");
    genericDelattr(self, attrName(name), typeOf(self), name);
    return null;
  }, "__delattr__"));
  od.$builtinMethod = true;
  od.$owner = object;
  od.__qualname__ = "object.__delattr__";
  od.$selfChecked = od;
  od.$genericDelattr = true;
  object.$dict.set("__delattr__", od);
}

const objectDir = method(object, "__dir__", (self: any) => defaultDir(self));

function typeCall(...args: any[]): any {
  if (args.length === 1) return typeOf(args[0]);
  if (args.length === 3) return typeMake(args[0], args[1], args[2], [], []);
  raise(T.TypeError, "type() takes 1 or 3 arguments");
}
const type = builtinType("type", [object], typeCall);
// type(name, bases, ns, **kw), as CPython's type_call and type_new: the
// most derived metaclass of the bases makes the class, its own __new__ (if
// it has one) called directly, not through its metaclass's __call__, with
// the caller's dict and the keywords; then the new class's type's __init__
// gets them too.  type's own __new__ passes them to __init_subclass__, and
// metaclass= is one of them here, not the class statement's.
function typeMake(name: any, bases: any, ns: any, names: string[], values: any[]): any {
  if (typeof name !== "string") raise(T.TypeError, `type.__new__() argument 1 must be str, not ${typeName(name)}`);
  if (!isinstance(bases, T.tuple)) raise(T.TypeError, `type.__new__() argument 2 must be tuple, not ${typeName(bases)}`);
  if (!(ns instanceof PyDict)) raise(T.TypeError, `type.__new__() argument 3 must be dict, not ${typeName(ns)}`);
  // (the bases tuple by its items, a subclass's __iter__ unused, as CPython's type_new)
  const winner = classMetaclass(Array.isArray(bases) ? bases.slice() : O.toArray(bases), [], []).meta;
  const obj = winner !== type && lookupType(winner, "__new__") !== typeNew
    ? callKw(getattr(winner, "__new__"), [winner, name, bases, ns], names, values)
    : typeNewImpl(type, name, bases, ns, new Map(names.map((n, i) => [n, values[i]])));
  if (isinstance(obj, type)) {
    const init = dunderOf(lookupType(typeOf(obj), "__init__"));
    const r = init === typeInit ? null : callKw(init, [obj, name, bases, ns], names, values);
    if (r !== null) raise(T.TypeError, `__init__() should return None, not '${typeName(r)}'`);
  }
  return obj;
}
type.$kw = (pos: any[], names: string[], values: any[]) => {
  if (names.length === 0) return typeCall(...pos);
  if (pos.length !== 3) raise(T.TypeError, pos.length === 1 ? "type() takes no keyword arguments" : "type() takes 1 or 3 arguments");
  return typeMake(pos[0], pos[1], pos[2], names, values);
};
type.$customGet = true;
// type.__getattribute__: type's own lookup (CPython's type_getattro: the
// metaclass's data descriptors, the class's MRO through __get__(None, cls),
// then the metaclass's other attributes), what a metaclass's
// super().__getattribute__ reaches; never __getattr__ (the slot calls that)
method(type, "__getattribute__", (c: any, name: any) => typeGetattr(c, exactAttrName(name)));
// (type's own __setattr__ and __delattr__, the metaclass hooks' default)
for (const f of [typeSetattr, typeDelattr] as any[]) {
  f.$builtinMethod = true;
  f.$owner = type;
  f.__qualname__ = `type.${f.__name__}`;
  f.$selfChecked = f; // (it checks its receiver itself, CPython's wording)
  type.$dict.set(f.__name__, f);
}
getset(type, "__name__", (c) => c.$name, (c, v) => void (c.$name = v));
getset(type, "__qualname__", (c) => c.$qualname, (c, v) => void (c.$qualname = v));
// (a class's __module__: its dict's, but not its instances' __module__
// descriptor there, as `type`'s or a function type's own: then its builtin
// module, as CPython's for a static type)
export function typeModule(c: PyType): any {
  const m = c.$dict.get("__module__");
  return m === undefined || typeOf(m) === T.getset_descriptor ? c.$module : m;
}
getset(type, "__module__", typeModule, (c, v) => classSet(c, "__module__", v));
getset(type, "__mro__", (c) => tuple(c.$mro.slice()));
// (a class's own __abstractmethods__, never inherited, type's itself none: CPython's type_abstractmethods; setting it
// sets the class abstract by its truth, as type_set_abstractmethods sets Py_TPFLAGS_IS_ABSTRACT)
getset(type, "__abstractmethods__", (c) => {
  const v = c === type ? undefined : c.$dict.get("__abstractmethods__");
  if (v === undefined) raise(T.AttributeError, "__abstractmethods__");
  return v;
}, (c, v) => {
  const abstract = O.truth(v);
  classSet(c, "__abstractmethods__", v);
  (c as any).$abstract = abstract;
  bumpVersion(c);
}, (c) => {
  if (!c.$dict.has("__abstractmethods__")) raise(T.AttributeError, "__abstractmethods__");
  classDelete(c, "__abstractmethods__");
  (c as any).$abstract = false;
  bumpVersion(c);
});
// (assignable on a class a class statement made, as CPython's type_set_bases: a tuple of classes, none of them below
// it, whose best base has the old one's instance layout)
// (assignable on a class a class statement made, as CPython's type_set_bases: a tuple of classes (its own, kept as
// it is), none of them below it, whose best base is compatible_for_assignment with the class's: the same deallocator,
// and the same instance layout by what each adds to its parent)
getset(
  type,
  "__bases__",
  (c) => ((c as any).$basesTuple ??= tuple(c.$bases.slice())),
  (c, v) => {
    if (c.$heap !== true) raise(T.TypeError, `cannot set '__bases__' attribute of immutable type '${c.$name}'`);
    if (!isinstance(v, T.tuple)) raise(T.TypeError, `can only assign tuple to ${c.$name}.__bases__, not ${typeName(v)}`);
    const bases = [...v];
    if (!bases.length) raise(T.TypeError, `can only assign non-empty tuple to ${c.$name}.__bases__, not ()`);
    for (const b of bases) {
      if (!isType(b)) raise(T.TypeError, `${c.$name}.__bases__ must be tuple of classes, not '${typeName(b)}'`);
      // (below it by its MRO, or by the chain of best bases, which a metaclass's mro() may leave out of the MRO)
      let below = b.$mro.includes(c);
      for (let t: any = b; !below && t; t = tpBase(t)) below = t === c;
      if (below) raise(T.TypeError, "a __bases__ item causes an inheritance cycle");
    }
    for (let i = 0; i < bases.length; i++) if (bases.indexOf(bases[i]) !== i) raise(T.TypeError, `duplicate base class ${bases[i].$name}`);
    // (CPython's best_base, by the layouts compatible_for_assignment compares: the base whose solid base is the most
    // derived, so (ValueError, OSError)'s is OSError; two bases whose layouts can't be one, its TypeError)
    let newto = bases[0], winner = layoutSolid(bases[0]);
    for (let i = 1; i < bases.length; i++) {
      const s = layoutSolid(bases[i]);
      if (winner.$mro.includes(s)) continue;
      if (!s.$mro.includes(winner)) raise(T.TypeError, "multiple bases have instance lay-out conflict");
      winner = s;
      newto = bases[i];
    }
    compatibleForAssignment(tpBase(c), newto, "__bases__");
    rebase(c, bases, v, newto);
  },
  (c) => raise(T.TypeError, `cannot delete '__bases__' attribute of immutable type '${c.$name}'`),
);
// CPython's type layout, what compatible_for_assignment compares (__bases__ and __class__ assignment): a type's
// tp_basicsize, tp_itemsize, tp_dictoffset and tp_weaklistoffset, whether it is collected (its tp_free the GC's), its
// managed dict and weakref (Py_TPFLAGS_PREHEADER) and inline values, and a class statement's ht_slots (its __slots__
// names but __dict__ and __weakref__, mangled and sorted, as made: never what __slots__ is later). A builtin's are
// CPython 3.14.10's on x86-64 (BUILTIN_LAYOUTS); a class statement's are made as type_new makes them (heapLayout).
export type Layout = { size: number; item: number; dict: number; weak: number; gc: boolean; inline: boolean; mdict: boolean; mweak: boolean; heap: boolean; slots: string[] | null };
// (name: [tp_basicsize, tp_itemsize, tp_dictoffset, tp_weaklistoffset, flags: G collected, I inline values, D managed
// dict, W managed weakref])
const BUILTIN_LAYOUTS: Record<string, [number, number, number, number, string]> = {
  module: [56, 0, 16, 40, "G"],
  ArithmeticError: [72, 0, 16, 0, "G"], AssertionError: [72, 0, 16, 0, "G"], AttributeError: [88, 0, 16, 0, "G"],
  BaseException: [72, 0, 16, 0, "G"], BaseExceptionGroup: [96, 0, 16, 0, "G"], BlockingIOError: [112, 0, 16, 0, "G"],
  BrokenPipeError: [112, 0, 16, 0, "G"], BufferError: [72, 0, 16, 0, "G"], BytesWarning: [72, 0, 16, 0, "G"],
  ChildProcessError: [112, 0, 16, 0, "G"], ConnectionAbortedError: [112, 0, 16, 0, "G"],
  ConnectionError: [112, 0, 16, 0, "G"], ConnectionRefusedError: [112, 0, 16, 0, "G"],
  ConnectionResetError: [112, 0, 16, 0, "G"], DeprecationWarning: [72, 0, 16, 0, "G"], EOFError: [72, 0, 16, 0, "G"],
  EncodingWarning: [72, 0, 16, 0, "G"], Exception: [72, 0, 16, 0, "G"], ExceptionGroup: [96, 0, 16, -32, "GW"],
  FileExistsError: [112, 0, 16, 0, "G"], FileNotFoundError: [112, 0, 16, 0, "G"],
  FloatingPointError: [72, 0, 16, 0, "G"], FutureWarning: [72, 0, 16, 0, "G"], GeneratorExit: [72, 0, 16, 0, "G"],
  ImportError: [104, 0, 16, 0, "G"], ImportWarning: [72, 0, 16, 0, "G"], IndentationError: [144, 0, 16, 0, "G"],
  IndexError: [72, 0, 16, 0, "G"], InterruptedError: [112, 0, 16, 0, "G"], IsADirectoryError: [112, 0, 16, 0, "G"],
  KeyError: [72, 0, 16, 0, "G"], KeyboardInterrupt: [72, 0, 16, 0, "G"], LookupError: [72, 0, 16, 0, "G"],
  MemoryError: [72, 0, 16, 0, "G"], ModuleNotFoundError: [104, 0, 16, 0, "G"], NameError: [80, 0, 16, 0, "G"],
  NotADirectoryError: [112, 0, 16, 0, "G"], NotImplementedError: [72, 0, 16, 0, "G"], OSError: [112, 0, 16, 0, "G"],
  OverflowError: [72, 0, 16, 0, "G"], PendingDeprecationWarning: [72, 0, 16, 0, "G"],
  PermissionError: [112, 0, 16, 0, "G"], ProcessLookupError: [112, 0, 16, 0, "G"],
  PythonFinalizationError: [72, 0, 16, 0, "G"], RecursionError: [72, 0, 16, 0, "G"],
  ReferenceError: [72, 0, 16, 0, "G"], ResourceWarning: [72, 0, 16, 0, "G"], RuntimeError: [72, 0, 16, 0, "G"],
  RuntimeWarning: [72, 0, 16, 0, "G"], StopAsyncIteration: [72, 0, 16, 0, "G"], StopIteration: [80, 0, 16, 0, "G"],
  SyntaxError: [144, 0, 16, 0, "G"], SyntaxWarning: [72, 0, 16, 0, "G"], SystemError: [72, 0, 16, 0, "G"],
  SystemExit: [80, 0, 16, 0, "G"], TabError: [144, 0, 16, 0, "G"], TimeoutError: [112, 0, 16, 0, "G"],
  TypeError: [72, 0, 16, 0, "G"], UnboundLocalError: [80, 0, 16, 0, "G"], UnicodeDecodeError: [112, 0, 16, 0, "G"],
  UnicodeEncodeError: [112, 0, 16, 0, "G"], UnicodeError: [72, 0, 16, 0, "G"],
  UnicodeTranslateError: [112, 0, 16, 0, "G"], UnicodeWarning: [72, 0, 16, 0, "G"], UserWarning: [72, 0, 16, 0, "G"],
  ValueError: [72, 0, 16, 0, "G"], Warning: [72, 0, 16, 0, "G"], ZeroDivisionError: [72, 0, 16, 0, "G"],
  _IncompleteInputError: [144, 0, 16, 0, "G"], bool: [24, 4, 0, 0, ""], bytearray: [56, 0, 0, 0, ""],
  bytes: [33, 1, 0, 0, ""], classmethod: [32, 0, 24, 0, "G"], complex: [32, 0, 0, 0, ""], dict: [48, 0, 0, 0, "G"],
  enumerate: [56, 0, 0, 0, "G"], filter: [32, 0, 0, 0, "G"], float: [24, 0, 0, 0, ""],
  frozenset: [200, 0, 0, 192, "G"], int: [24, 4, 0, 0, ""], list: [40, 0, 0, 0, "G"], map: [40, 0, 0, 0, "G"],
  memoryview: [144, 8, 0, 136, "G"], object: [16, 0, 0, 0, ""], property: [64, 0, 0, 0, "G"],
  range: [48, 0, 0, 0, ""], reversed: [32, 0, 0, 0, "G"], set: [200, 0, 0, 192, "G"], slice: [40, 0, 0, 0, "G"],
  staticmethod: [32, 0, 24, 0, "G"], str: [64, 0, 0, 0, ""], super: [40, 0, 0, 0, "G"], tuple: [32, 8, 0, 0, "G"],
  type: [936, 40, 264, 368, "G"], zip: [48, 0, 0, 0, "G"]
};
const flagged = (size: number, item: number, dict: number, weak: number, f: string, heap: boolean, slots: string[] | null): Layout => ({
  size, item, dict, weak, gc: f.includes("G"), inline: f.includes("I"), mdict: f.includes("D"), mweak: f.includes("W"), heap, slots,
});
// (a type's base along its layout, CPython's tp_base: a class statement's best base, a builtin's first)
export function tpBase(t: any): any {
  return t.$heap === true ? (t.$bestBase ?? t.$bases[0] ?? object) : t === object ? null : (t.$bases[0] ?? object);
}
export function layoutOf(t: any): Layout {
  if (t.$layout !== undefined) return t.$layout;
  if (t.$heap === true) return (t.$layout = heapLayout(tpBase(t), t.$bases, null, false, false));
  const row = t.$module === "builtins" || t.$module === undefined ? BUILTIN_LAYOUTS[t.$name] : undefined;
  if (row !== undefined && Object.prototype.hasOwnProperty.call(BUILTIN_LAYOUTS, t.$name)) return (t.$layout = flagged(...row, false, null));
  // (a builtin type CPython doesn't have: a layout of its own, its base's and one field more)
  const b = layoutOf(tpBase(t) ?? object);
  return (t.$layout = { ...b, size: b.size + 8, heap: false, slots: null });
}
// (type_new's: the best base's layout, a field for each slot, and a managed dict and weakref where the base has none
// and the class asks for them (no __slots__, or __dict__ and __weakref__ in them, or another base that has them))
export function heapLayout(base: any, bases: any[], slots: string[] | null, dictSlot: boolean, weakSlot: boolean): Layout {
  const b = layoutOf(base);
  const mayDict = b.dict === 0, mayWeak = b.weak === 0 && b.item === 0;
  let addDict = slots === null ? mayDict : dictSlot, addWeak = slots === null ? mayWeak : weakSlot;
  if (slots !== null && bases.length > 1)
    for (const o of bases) {
      if (o === base) continue;
      const l = layoutOf(o);
      if (mayDict && !addDict && l.dict !== 0) addDict = true;
      if (mayWeak && !addWeak && l.weak !== 0) addWeak = true;
    }
  const mdict = addDict || b.mdict;
  return {
    size: b.size + 8 * (slots?.length ?? 0), item: b.item, dict: addDict ? -1 : b.dict, weak: addWeak ? -32 : b.weak,
    gc: true, inline: mdict && b.item === 0, mdict, mweak: addWeak || b.mweak, heap: true, slots,
  };
}
// (CPython's: the builtin exceptions share one deallocator; any other builtin has its own)
const sameDealloc = (a: any, b: any): boolean => a === b || (a.$mro.includes(T.BaseException) && b.$mro.includes(T.BaseException));
function compatibleWithTpBase(child: any): boolean {
  const parent = tpBase(child);
  if (parent === null) return false;
  const a = layoutOf(child), b = layoutOf(parent);
  return a.size === b.size && a.item === b.item && a.dict === b.dict && a.weak === b.weak && a.gc === b.gc && (a.heap || sameDealloc(child, parent));
}
function sameSlotsAdded(a: any, b: any): boolean {
  const la = layoutOf(a), lb = layoutOf(b);
  let size = layoutOf(tpBase(a)).size;
  if (la.dict === size && lb.dict === size) size += 8;
  if (la.weak === size && lb.weak === size) size += 8;
  if (!la.heap || !lb.heap) return false;
  if (la.slots !== null && lb.slots !== null) {
    if (la.slots.length !== lb.slots.length || la.slots.some((n, i) => n !== lb.slots![i])) return false;
    size += 8 * la.slots.length;
  }
  return size === la.size && size === lb.size;
}
// CPython's compatible_for_assignment: the same deallocator, and the same layout, found by climbing each type to the
// highest base it adds nothing to; else its TypeError
export function compatibleForAssignment(oldto: any, newto: any, attr: string): void {
  if (layoutOf(newto).gc !== layoutOf(oldto).gc) raise(T.TypeError, `${attr} assignment: '${tpName(newto)}' deallocator differs from '${tpName(oldto)}'`);
  let nb = newto, ob = oldto;
  while (compatibleWithTpBase(nb)) nb = tpBase(nb);
  while (compatibleWithTpBase(ob)) ob = tpBase(ob);
  const lo = layoutOf(oldto), ln = layoutOf(newto);
  if ((nb === ob || (tpBase(nb) === tpBase(ob) && sameSlotsAdded(nb, ob))) && lo.inline === ln.inline && lo.mdict === ln.mdict && lo.mweak === ln.mweak) return;
  raise(T.TypeError, `${attr} assignment: '${tpName(newto)}' object layout differs from '${tpName(oldto)}'`);
}
// (CPython's solid_base, by these layouts: the nearest type along tp_base whose shape (size and item size) differs
// from its base's solid base)
// (two str by their code points, as Python's < on str)
function cmpCodePoints(x: string, y: string): number {
  const a = [...x], b = [...y];
  for (let i = 0; i < a.length && i < b.length; i++) {
    const d = a[i].codePointAt(0)! - b[i].codePointAt(0)!;
    if (d !== 0) return d;
  }
  return a.length - b.length;
}
// (CPython's mro_check of what a metaclass's mro() returned)
mroHooks.check = (c: any, mro: any[]) => {
  const solid = layoutSolid(c);
  for (const x of mro) {
    if (!isType(x)) raise(T.TypeError, `mro() returned a non-class ('${typeName(x)}')`);
    if (!solid.$mro.includes(layoutSolid(x))) raise(T.TypeError, `mro() returned base with unsuitable layout ('${(x as any).$name}')`);
  }
};
export function layoutSolid(t: any): any {
  const p = tpBase(t);
  const base = p === null ? object : layoutSolid(p);
  const a = layoutOf(t), b = layoutOf(base);
  return a.size !== b.size || a.item !== b.item ? t : base;
}
getset(type, "__base__", (c) => (c.$heap === true ? tpBase(c) : (c.$bases[0] ?? null)));
// types.MappingProxyType: a read-only view of a mapping, as CPython's (what
// a class's __dict__ is)
export class MappingProxy {
  constructor(public m: any) {}
}
const isMappingLike = (m: any) =>
  m instanceof PyDict || (!isinstance(m, T.list) && !isinstance(m, T.tuple) && lookupType(typeOf(m), "__getitem__") !== undefined && lookupType(typeOf(m), "keys") !== undefined);
export const mappingproxy = builtinType("mappingproxy", [object], (m: any) => {
  if (!isMappingLike(m)) raise(T.TypeError, `mappingproxy() argument must be a mapping, not ${typeName(m)}`);
  return new MappingProxy(m);
});
bindClass(MappingProxy, mappingproxy);
(mappingproxy as any).$collFlag = "map"; // (Py_TPFLAGS_MAPPING, finishType)
const viaMapping = (name: string) => (p: MappingProxy, ...a: any[]) => callObj(getattr(p.m, name), a);
method(mappingproxy, "__getitem__", (p: MappingProxy, k: any) => O.getitem(p.m, k));
method(mappingproxy, "__contains__", (p: MappingProxy, k: any) => O.contains(p.m, k));
method(mappingproxy, "__iter__", (p: MappingProxy) => O.iter(p.m));
method(mappingproxy, "__len__", (p: MappingProxy) => O.len(p.m));
method(mappingproxy, "__reversed__", (p: MappingProxy) => callObj(getattr(p.m, "__reversed__"), []));
for (const n of ["keys", "values", "items", "copy"]) method(mappingproxy, n, viaMapping(n));
method(mappingproxy, "get", (p: MappingProxy, k: any, dflt: any = null) => callObj(getattr(p.m, "get"), [k, dflt]));
method(mappingproxy, "__repr__", (p: MappingProxy) => `mappingproxy(${repr(p.m)})`);
method(mappingproxy, "__str__", (p: MappingProxy) => str(p.m));
// (comparisons and | are the mapping's, with a proxy operand unwrapped)
method(mappingproxy, "__eq__", (p: MappingProxy, o: any) => O.eq(p.m, o));
method(mappingproxy, "__ne__", (p: MappingProxy, o: any) => O.ne(p.m, o));
method(mappingproxy, "__lt__", (p: MappingProxy, o: any) => O.lt(p.m, o));
method(mappingproxy, "__le__", (p: MappingProxy, o: any) => O.le(p.m, o));
method(mappingproxy, "__gt__", (p: MappingProxy, o: any) => O.gt(p.m, o));
method(mappingproxy, "__ge__", (p: MappingProxy, o: any) => O.ge(p.m, o));
const unproxy = (o: any) => (o instanceof MappingProxy ? o.m : o);
method(mappingproxy, "__or__", (p: MappingProxy, o: any) => O.or(p.m, unproxy(o)));
method(mappingproxy, "__ror__", (p: MappingProxy, o: any) => O.or(unproxy(o), p.m));
method(mappingproxy, "__ior__", (p: MappingProxy, o: any) => raise(T.TypeError, "'|=' is not supported by mappingproxy; use '|' instead"));
method(mappingproxy, "__hash__", (p: MappingProxy) => O.hashExact(p.m)); // (as CPython's: the mapping's hash)

// (a class's own __dict__ descriptor's get, set and delete: object's __dict__ getset's, below, but for a cleared class's)
let classDict: { get: (o: any) => any; set: (o: any, v: any) => void; del: (o: any) => void };
// The Map behind a class's __dict__: the class's own names as they are now, read-only, so the one dict over it is the
// type's own dict, as CPython's is, and its views and iterators follow the class (#5995)
class ClassMap {
  constructor(public cls: any) {}
  // The class that first gives its instances a __dict__ shows the slot: a descriptor of its own, as CPython's
  // (`<attribute '__dict__' of 'C' objects>`, __objclass__ C), made once, the object's __dict__ get and set.
  // (inspect.getattr_static reads its owner: object's in its place hid every instance's values)
  // (not once sys._clear_type_descriptors took it out, as CPython's)
  private slot(): GetSet | undefined {
    const c = this.cls;
    if (c.$dictDescrCleared || !ownsDict(c) || c.$dict.has("__dict__")) return undefined;
    return (c.$dictDescr ??= new GetSet(c, "__dict__", classDict.get, classDict.set, classDict.del));
  }
  get(k: any): any {
    const v = this.cls.$dict.get(k);
    if (v === undefined) return k === "__dict__" ? this.slot() : undefined;
    // (a builtin method leaves the type's dict as its receiver-checking form, so
    // vars(cls)[name](receiver, ...) cannot run it on a wrong receiver)
    return typeof v === "function" && (v as any).$owner !== undefined ? selfChecked(v) : v;
  }
  has(k: any): boolean {
    return this.cls.$dict.has(k) || (k === "__dict__" && this.slot() !== undefined);
  }
  get size(): number {
    return this.cls.$dict.size + (this.slot() === undefined ? 0 : 1);
  }
  // (written only by a program the proxy handed the dict itself, as CPython's does to an operand's own __eq__: the
  // class's attributes then, as there; not a builtin type's)
  private writable(k: any): PyType {
    if (this.cls.$heap !== true || typeof k !== "string") raise(T.TypeError, "a class's __dict__ is read-only: set the class's attributes with setattr()");
    bumpVersion(this.cls);
    return this.cls;
  }
  set(k: any, v: any): this {
    classSet(this.writable(k), k, v);
    return this;
  }
  delete(k: any): boolean {
    return this.cls.$dict.has(k) && classDelete(this.writable(k), k);
  }
  clear(): never {
    return this.writable(null) as never;
  }
  // (the __dict__ slot after the names the class was made with, before those added since)
  *keys(): Generator<string, void, undefined> {
    let slot = this.slot() !== undefined;
    for (const k of this.cls.$dict.keys()) {
      if (slot && k === firstAddedName(this.cls)) {
        slot = false;
        yield "__dict__";
      }
      yield k;
    }
    if (slot) yield "__dict__";
  }
  *values(): Generator<any, void, undefined> {
    for (const k of this.keys()) yield this.get(k);
  }
  *entries(): Generator<[string, any], void, undefined> {
    for (const k of this.keys()) yield [k, this.get(k)];
  }
  [Symbol.iterator](): Generator<[string, any], void, undefined> {
    return this.entries();
  }
  forEach(f: (v: any, k: string) => void): void {
    for (const [k, v] of this.entries()) f(v, k);
  }
}
const classDicts = new WeakMap<object, PyDict>();
// (read-only, as CPython's: a class's attributes are set with setattr)
getset(type, "__dict__", (c) => {
  let d = classDicts.get(c);
  if (d === undefined) {
    d = new PyDict();
    (d as any).$m = new ClassMap(c);
    classDicts.set(c, d);
  }
  return new MappingProxy(d);
});
getset(type, "__doc__", (c) => c.$dict.get("__doc__") ?? null, (c, v) => void classSet(c, "__doc__", v));
// A class's annotations (PEP 649/749): its own __annotations__ if its body
// set one, else those kept in __annotations_cache__, else what its
// __annotate_func__ gives (the body's __annotate__), kept; a class made by
// a class statement only (the builtins have none)
const noAnnot = (c: any, name: string): never => raise(T.AttributeError, `type object '${c.$name}' has no attribute '${name}'`);
const immutableAnnot = (c: any, name: string): never => raise(T.TypeError, `cannot set '${name}' attribute of immutable type '${c.$name}'`);
// (PEP 695) a class's type parameters: its namespace's __type_params__, the
// tuple a generic class statement put there, else () (type's own too), as
// CPython's type_get_type_params; set on a class made by a class statement only
getset(type, "__type_params__", (c) => (c === type || !c.$dict.has("__type_params__") ? tuple([]) : c.$dict.get("__type_params__")), (c, v) => {
  if (!c.$heap) immutableAnnot(c, "__type_params__");
  classSet(c, "__type_params__", v);
  bumpVersion(c);
}, (c) => raise(T.TypeError, `cannot delete '__type_params__' attribute of immutable type '${c.$name}'`));
// (none yet: None, kept as __annotate_func__, as CPython's type_get_annotate)
getset(type, "__annotate__", (c) => {
  if (!c.$heap) noAnnot(c, "__annotate__");
  if (c.$dict.has("__annotate__")) return c.$dict.get("__annotate__");
  if (!c.$dict.has("__annotate_func__")) {
    classSet(c, "__annotate_func__", null);
    bumpVersion(c);
  }
  return c.$dict.get("__annotate_func__");
}, (c, v) => {
  if (!c.$heap) immutableAnnot(c, "__annotate__");
  checkAnnotate(v);
  classSet(c, "__annotate_func__", v);
  if (v !== null) classDelete(c, "__annotations_cache__");
  bumpVersion(c);
}, () => raise(T.TypeError, "cannot delete __annotate__ attribute"));
getset(type, "__annotations__", (c) => {
  if (!c.$heap) noAnnot(c, "__annotations__");
  if (c.$dict.has("__annotations__")) return c.$dict.get("__annotations__");
  if (c.$dict.has("__annotations_cache__")) return c.$dict.get("__annotations_cache__");
  const a = c.$dict.has("__annotate__") ? c.$dict.get("__annotate__") : (c.$dict.get("__annotate_func__") ?? null);
  const d = a !== null && a !== undefined ? callAnnotate(a) : new PyDict();
  classSet(c, "__annotations_cache__", d);
  bumpVersion(c);
  return d;
}, (c, v) => {
  if (!c.$heap) immutableAnnot(c, "__annotations__");
  classDelete(c, "__annotations__");
  classSet(c, "__annotations_cache__", v);
  dropAnnotate(c);
}, (c) => {
  // (what is kept deleted, and the provider with it: the next read {}, as
  // CPython's type_set_annotations; nothing kept, AttributeError)
  if (!c.$heap) immutableAnnot(c, "__annotations__");
  if (c.$dict.has("__annotations__")) classDelete(c, "__annotations__");
  else if (c.$dict.has("__annotations_cache__")) classDelete(c, "__annotations_cache__");
  else raise(T.AttributeError, "__annotations__");
  dropAnnotate(c);
});
function dropAnnotate(c: any): void {
  classDelete(c, "__annotate_func__");
  classDelete(c, "__annotate__");
  bumpVersion(c);
}
method(type, "__repr__", (c: any) => repr(c));
method(type, "mro", (c: any) => c.$mro.slice());
method(type, "__subclasses__", (c: any) => c.$subclasses.slice());
// (type's own: the real checks, CPython's _PyObject_RealIsInstance and _PyObject_RealIsSubclass, never a hook again)
method(type, "__instancecheck__", (c: any, x: any) => hooks.realIsinstance(x, c));
method(type, "__subclasscheck__", (c: any, x: any) => hooks.realIssubclass(x, c));
T.type = type;
type.$jsBase = TypeLayout;
// type.__call__ creates an instance without consulting the metaclass again,
// so a metaclass __call__ can delegate to it through super().
const typeCallM = method(type, "__call__", (c: any, ...args: any[]) => constructPlain(c, args));
typeCallM.$kw = (pos: any[], names: string[], values: any[]) => constructPlainKw(pos[0], pos.slice(1), names, values);
hooks.typeCall = typeCallM;
// type.__new__(mcls, name, bases, ns, **kw)
const typeNew = builtin(function __new__(mcls: any, ...args: any[]) {
  if (args.length === 1 && mcls === type) return typeOf(args[0]);
  if (args.length !== 3) raise(T.TypeError, "type() takes 1 or 3 arguments");
  return typeNewImpl(mcls, args[0], args[1], args[2], new Map());
}, "__new__");
typeNew.$kw = (pos: any[], names: string[], values: any[]) => {
  if (pos.length !== 4) raise(T.TypeError, "type.__new__() takes exactly 3 arguments");
  return typeNewImpl(pos[0], pos[1], pos[2], pos[3], new Map(names.map((n, i) => [n, values[i]])));
};
typeNew.$newOf = type;
type.$dict.set("__new__", typeNew);
function typeNewImpl(mcls: any, name: any, bases: any, ns: any, kw: Map<string, any>): PyType {
  if (!isType(mcls) || !mcls.$mro.includes(type)) raise(T.TypeError, `type.__new__(X): X is not a type object (${typeName(mcls)})`);
  if (typeof name !== "string") raise(T.TypeError, `type.__new__() argument 1 must be str, not ${typeName(name)}`);
  if (!(ns instanceof PyDict)) raise(T.TypeError, `type.__new__() argument 3 must be dict, not ${typeName(ns)}`);
  const m = new Map<string, any>();
  for (const [k, v] of (ns as PyDict).$m) m.set(dictKeyOf(ns, k), v);
  // (the bases tuple by its items, a subclass's __iter__ unused, as CPython's type_new)
  const b: any[] = Array.isArray(bases) ? bases.slice() : O.toArray(bases);
  let winner: PyType = mcls;
  for (const x of b) {
    const mb = typeOf(x);
    if (winner.$mro.includes(mb)) continue;
    if (mb.$mro.includes(winner)) winner = mb;
    else raise(T.TypeError, "metaclass conflict: the metaclass of a derived class must be a (non-strict) subclass of the metaclasses of all its bases");
  }
  // (its __bases__ the tuple it was given, a subclass too, as CPython's type_new keeps it; () gives (object,))
  return buildClass(name, b, m, m.get("__module__") ?? hooks.callerModule(), m.get("__qualname__") ?? name, kw, winner, b.length && isinstance(bases, T.tuple) ? bases : undefined);
}
const typeInit = method(type, "__init__", (_c: any, ..._args: any[]) => null);
typeInit.$kw = () => null;
const typePrepare = pyfn(function __prepare__(..._a: any[]) {
  return new PyDict();
}, "__prepare__");
typePrepare.$kw = () => new PyDict();
type.$dict.set("__prepare__", typePrepare);

// Mark runtime classes with their Python type.
export function bindClass(jsClass: any, cls: PyType) {
  jsClass.prototype.$cls = cls;
}

const getsetType = builtinType("getset_descriptor", [object], () => raise(T.TypeError, "cannot create 'getset_descriptor' instances"));
bindClass(GetSet, getsetType);
// (the owner optional, as CPython's wrap_descr_get; __get__(None, None) refused)
method(getsetType, "__get__", (d: GetSet, o: any = undefined, t: any = null) => {
  if (o === undefined) raise(T.TypeError, "__get__ expected at least 1 argument, got 0");
  if (o === null) return t === null ? raise(T.TypeError, "__get__(None, None) is invalid") : ((d as any).$orig ?? d);
  descrReceiver(d, o);
  return d.get(o);
});
method(getsetType, "__set__", (d: GetSet, o: any, v: any) => {
  // (the receiver first, as CPython: nothing about the descriptor is used on a wrong one)
  descrReceiver(d, o);
  if (d.set === null) raise(T.AttributeError, `attribute '${d.name}' of '${tpName(d.owner)}' objects is not writable`);
  d.set(o, v);
  return null;
});
// A __slots__ entry: type `member_descriptor`, the value kept in the
// instance's own runtime slot (a `$` key, never an attribute), as
// CPython's member descriptors; each its own slot, so that a subclass's
// slot of the same name as a base's is another (CORR-D77-1). The slot is its
// offset in the layout (the slots of the bases below it, then its index), as
// CPython's member offset: two classes' slots at one offset are one store, so
// a __bases__ assignment between same-slotted bases keeps an instance's values
export class PyMember {
  key: string;
  // (a Py_READONLY member, as cTypeMember makes: "readonly attribute" to set or delete)
  readOnly = false;
  // (a CPython T_OBJECT member's reads, not T_OBJECT_EX's: unset, it reads None and deletes quietly, as
  // defaultdict's default_factory; set by sys._sagebrush_member_none)
  noneUnset = false;
  // (a CPython exception's own field, SystemExit's code: never an entry of the instance's __dict__)
  field = false;
  constructor(public owner: PyType, public name: string, offset: number) {
    this.key = `$slot@${offset}`;
  }
}
const memberType = builtinType("member_descriptor", [object], () => raise(T.TypeError, "cannot create 'member_descriptor' instances"));
bindClass(PyMember, memberType);
(T as any).member_descriptor = memberType;
// (the attribute-read sites cache a slot member's reads: told what one is by its JS class, which no Python object has)
setSlotMemberProto(PyMember.prototype);
const memberOf = (d: PyMember, o: any) => {
  descrReceiver(d, o);
  const v = o[d.key];
  // (unset, an instance __dict__ entry of its name, as a pickle made before defaultdict's default_factory was a slot
  // leaves it when a subclass's own __setstate__ restores its state; else None)
  if (v === undefined && d.noneUnset) return !d.field && hasInstanceDict(o) ? (dictGet(instanceDict(o), d.name) ?? null) : null;
  return v === undefined ? raise(T.AttributeError, `'${typeName(o)}' object has no attribute '${d.name}'`) : v;
};
const memberGet = method(memberType, "__get__", (d: PyMember, o: any = undefined, t: any = null) => {
  if (o === undefined) raise(T.TypeError, "__get__ expected at least 1 argument, got 0");
  if (o === null) return t === null ? raise(T.TypeError, "__get__(None, None) is invalid") : d;
  return memberOf(d, o);
});
// (getattr with a default: an unset slot of a right receiver is absent, no AttributeError built)
setDescrMissProbe(memberGet, (d: PyMember, o: any) => !d.noneUnset && isinstance(o, d.owner) && o[d.key] === undefined);
method(memberType, "__set__", (d: PyMember, o: any, v: any) => {
  descrReceiver(d, o);
  if (d.readOnly) raise(T.AttributeError, "readonly attribute");
  storeSlot(o, d.key, v);
  return null;
});
method(memberType, "__delete__", (d: PyMember, o: any) => {
  descrReceiver(d, o);
  if (d.readOnly) raise(T.AttributeError, "readonly attribute");
  memberOf(d, o);
  delete o[d.key];
  return null;
});
method(memberType, "__repr__", (d: PyMember) => `<member '${d.name}' of '${tpName(d.owner)}' objects>`);
// (pickled and copied by reference, as CPython's: getattr(its class, its name))
method(memberType, "__reduce__", (d: PyMember) => tuple([builtinGetattr(), tuple([d.owner, d.name])]));
getset(memberType, "__name__", (d: PyMember) => d.name);
getset(memberType, "__qualname__", (d: PyMember) => `${d.owner.$qualname ?? d.owner.$name}.${d.name}`);
getset(memberType, "__objclass__", (d: PyMember) => d.owner);
memberType.$dict.set("__doc__", null);

// (a get/set descriptor without a deleter cannot be deleted, as CPython's
// read-only ones: del (1).real)
method(getsetType, "__delete__", (d: GetSet, o: any) => {
  descrReceiver(d, o);
  if (d.del === null) raise(T.AttributeError, `attribute '${d.name}' of '${tpName(d.owner)}' objects is not writable`);
  d.del(o);
  return null;
});
// (its name, qualified name and class, as a member_descriptor's: inspect.getattr_static reads them)
getset(getsetType, "__name__", (d: GetSet) => d.name);
getset(getsetType, "__qualname__", (d: GetSet) => `${d.owner.$qualname ?? d.owner.$name}.${d.name}`);
getset(getsetType, "__objclass__", (d: GetSet) => d.owner);
getset(getsetType, "__doc__", (d: GetSet) => d.doc);
method(getsetType, "__repr__", (d: GetSet) => `<attribute '${d.name}' of '${tpName(d.owner)}' objects>`);

// A type of CPython's C that lib/ writes in Python (lib/_typing.py's TypeVar): its attribute `name` made the C type's
// descriptor, as CPython's are: cTypeMember's a read-only member_descriptor over the instance's slot `slot` (a
// Py_READONLY member), cTypeGetset's a setter-less getset_descriptor computed by `get` (with `doc`). Its descriptors
// then name it by module.qualname, its tp_name. Only for a heap type (a class statement's or type()'s: either takes
// any descriptor set on it, as CPython's do; a builtin type stays immutable), and a slot of its layout
const cTypeClass = (cls: any): PyType => (isType(cls) && (cls as any).$heap === true ? (cls as PyType) : raise(T.TypeError, "a heap type expected"));
const cTypeSet = (c: PyType, name: string, d: PyMember | GetSet): null => {
  (c as any).$cType = true;
  classSet(c, name, d);
  bumpVersion(c);
  return null;
};
export function cTypeMember(cls: any, name: any, slot: any): null {
  const c = cTypeClass(cls);
  const s = typeof slot === "string" ? lookupType(c, slot) : undefined;
  if (!(s instanceof PyMember) || !c.$mro.includes(s.owner)) raise(T.TypeError, `no slot '${String(slot)}' of '${c.$name}'`);
  const m = new PyMember(c, String(name), 0);
  m.key = s.key;
  m.readOnly = true;
  return cTypeSet(c, String(name), m);
}
export function cTypeGetset(cls: any, name: any, get: any, doc: any = null): null {
  const c = cTypeClass(cls);
  const g = new GetSet(c, String(name), (o) => callObj(get, [o]));
  g.doc = doc;
  return cTypeSet(c, String(name), g);
}

// ------------------------------------------------------------------ descriptors

export class PyProperty {
  // (name: __set_name__'s, as CPython's prop_name; kept by getter, setter
  // and deleter)
  name: any = null;
  // (whether the docstring came from the getter, as CPython's getter_doc: a copy with another getter reads its own)
  getterDoc = false;
  constructor(public fget: any, public fset: any, public fdel: any, public doc: any) {}
}
// property.__init__: the docstring given, else the getter's as it is now. An instance of a subclass has it as its own
// attribute (its class has a __doc__, None too, which would hide the field), so one without a __dict__ has none.
function initProperty(p: PyProperty, fget: any, fset: any, fdel: any, doc: any): PyProperty {
  p.fget = fget;
  p.fset = fset;
  p.fdel = fdel;
  p.doc = null;
  p.getterDoc = false;
  if (doc === null && fget !== null) {
    doc = getattr(fget, "__doc__", null);
    p.getterDoc = doc !== null;
  }
  if (typeOf(p) === property) p.doc = doc;
  else
    try {
      setattr(p, "__doc__", doc);
    } catch (e) {
      // (one given is dropped where the instance can't hold it, the getter's own an error, as CPython has it)
      if (p.getterDoc || !isinstance(toPyExc(e), T.AttributeError)) throw e;
    }
  return p;
}
const property: PyType = builtinType("property", [object], (fget: any = null, fset: any = null, fdel: any = null, doc: any = null) => initProperty(new PyProperty(null, null, null, null), fget, fset, fdel, doc));
property.$kw = (pos, names, values) => {
  const a = O.toArray(pos);
  const s = sig(["fget", "fset", "fdel", "doc"]);
  const b = bindArgs("property", s, a, names, values);
  return initProperty(new PyProperty(null, null, null, null), b[0] ?? null, b[1] ?? null, b[2] ?? null, b[3] ?? null);
};
bindClass(PyProperty, property);
// (a property's missing accessor as CPython's: "property 'key' of 'X' object
// has no setter", its name __set_name__'s or its getter's __name__, the
// type's qualified name; unnamed, "property of 'X' object ...")
const propName = (p: PyProperty): any => p.name ?? (p.fget !== null ? getattr(p.fget, "__name__", null) : null);
const noAccessor = (p: PyProperty, o: any, what: string): never => {
  const n = propName(p), t = `'${typeOf(o).$qualname ?? typeName(o)}'`;
  return raise(T.AttributeError, n !== null && n !== undefined ? `property ${repr(n)} of ${t} object has no ${what}` : `property of ${t} object has no ${what}`);
};
const propertyGet = method(property, "__get__", (p: PyProperty, o: any, _t: any = null) => {
  if (o === null) return p;
  if (p.fget === null) noAccessor(p, o, "getter");
  return callObj(p.fget, [o]);
});
// (getattr with a default: a property without a getter is absent, no AttributeError built, when building it runs
// no user code: its name None or an exact str, not a str subclass whose __repr__ CPython's message calls)
setDescrMissProbe(propertyGet, (p: PyProperty, o: any) => o !== null && p.fget === null && (p.name === null || p.name === undefined || typeof p.name === "string"));
method(property, "__set__", (p: PyProperty, o: any, v: any) => {
  if (p.fset === null) noAccessor(p, o, "setter");
  callObj(p.fset, [o, v]);
  return null;
});
method(property, "__delete__", (p: PyProperty, o: any) => {
  if (p.fdel === null) noAccessor(p, o, "deleter");
  callObj(p.fdel, [o]);
  return null;
});
method(property, "__set_name__", (p: PyProperty, _owner: any, name: any) => {
  p.name = name;
  return null;
});
getset(property, "__name__", (p: PyProperty) => propName(p) ?? raise(T.AttributeError, "'property' object has no attribute '__name__'"), (p: PyProperty, v: any) => void (p.name = v));
// getter/setter/deleter(None) keep the existing function, as CPython does. The copy is made by calling the property's own
// class, so a subclass's __get__, __init__ and attributes stay with `@x.setter`.
const propCopy = (p: PyProperty, fget: any, fset: any, fdel: any) => {
  const q = callObj(typeOf(p), [fget, fset, fdel, p.getterDoc && fget !== null ? null : p.doc]);
  if (q instanceof PyProperty) q.name = p.name;
  return q;
};
method(property, "getter", (p: PyProperty, f: any) => propCopy(p, f ?? p.fget, p.fset, p.fdel));
method(property, "setter", (p: PyProperty, f: any) => propCopy(p, p.fget, f ?? p.fset, p.fdel));
method(property, "deleter", (p: PyProperty, f: any) => propCopy(p, p.fget, p.fset, f ?? p.fdel));
getset(property, "fget", (p) => p.fget);
// (abstract if any accessor is, as CPython's property_get___isabstractmethod__)
getset(property, "__isabstractmethod__", (p: PyProperty) => [p.fget, p.fset, p.fdel].some((f) => f !== null && O.truth(getattr(f, "__isabstractmethod__", false))));
getset(property, "fset", (p) => p.fset);
getset(property, "fdel", (p) => p.fdel);
// (a subclass without a __doc__ of its own comes here too: its instances keep theirs in their __dict__, as CPython's,
// where the class's None is found without one)
const holdsDoc = (p: PyProperty): boolean => {
  if (typeOf(p) === property) return false;
  if (!hasInstanceDict(p)) raise(T.AttributeError, `'${typeName(p)}' object attribute '__doc__' is read-only`);
  return true;
};
getset(property, "__doc__", (p) => (typeOf(p) === property ? p.doc : hasInstanceDict(p) && hasOwn.call(p, "__doc__") ? p.__doc__ : null) ?? null, (p, v) => (holdsDoc(p) ? putAttr(p, "__doc__", v) : void (p.doc = v)), (p) => {
  if (!holdsDoc(p)) p.doc = null;
  else if (!hasOwn.call(p, "__doc__")) raise(T.AttributeError, `'${typeName(p)}' object has no attribute '__doc__'`);
  else delete p.__doc__;
});

// asDunder(): the function implicit special-method calls use, which take
// the instance first (CPython binds the descriptor instead).
export class PyStaticMethod {
  constructor(public f: any) {}
  $d: any;
  asDunder(): any {
    return (this.$d ??= pyfn((_self: any, ...a: any[]) => callObj(this.f, a), "staticmethod"));
  }
}
export class PyClassMethod {
  constructor(public f: any) {}
  $d: any;
  asDunder(): any {
    return (this.$d ??= pyfn((self: any, ...a: any[]) => callObj(this.f, [isType(self) ? self : typeOf(self), ...a]), "classmethod"));
  }
}
// staticmethod(f) and classmethod(f) have an attribute dict, and in it f's __module__, __name__, __qualname__ and __doc__
// (those f has), as CPython's functools_wraps copies them; f itself is __wrapped__ and __func__. The runtime's own, made
// with `new`, have none of these.
function wrapsFunction<W extends PyStaticMethod | PyClassMethod>(w: W, f: any): W {
  w.f = f;
  const own = typeOf(w).$ctor === null; // (nobody's __setattr__)
  const plain = typeof f === "function" && typeOf(f) === fnType; // (as fnType's own getsets read them)
  for (const name of ["__module__", "__name__", "__qualname__", "__doc__"]) {
    let v = plain ? f[name] ?? null : getattr(f, name, NO_ATTR);
    if (v === NO_ATTR) {
      if (name !== "__doc__") continue;
      v = null; // (every object has one in CPython)
    }
    if (own) (w as any)[name] = v;
    else setattr(w, name, v);
  }
  return w;
}
// (f's annotations, read when asked for and then kept, as CPython's)
function wrappedAnnotations(type: PyType): void {
  for (const name of ["__annotations__", "__annotate__"])
    getset(type, name, (w) => {
      if (!hasOwn.call(w, name)) putAttr(w, name, getattr(w.f, name));
      return w[name];
    }, (w, v) => putAttr(w, name, v), (w) => {
      if (!hasOwn.call(w, name)) raise(T.AttributeError, `'${typeName(w)}' object has no attribute '${name}'`);
      delete w[name];
    });
  getset(type, "__wrapped__", (w) => w.f);
}
const staticmethod: PyType = builtinType("staticmethod", [object], (f: any) => wrapsFunction(new PyStaticMethod(f), f));
bindClass(PyStaticMethod, staticmethod);
wrappedAnnotations(staticmethod);
const boundTo = (o: any, t: any): void => {
  if (o === null && t === null) raise(T.TypeError, "__get__(None, None) is invalid");
};
method(staticmethod, "__get__", (s: PyStaticMethod, o: any, t: any = null) => (boundTo(o, t), s.f));
// (callable since CPython 3.10: a staticmethod used directly, as a __get__)
const staticCall = method(staticmethod, "__call__", (s: PyStaticMethod, ...a: any[]) => callObj(s.f, a));
staticCall.$kw = (pos: any[], names: string[], values: any[]) => callKw(pos[0].f, pos.slice(1), names, values);
getset(staticmethod, "__func__", (s) => s.f);
// (whether the wrapped function is abstract, as CPython's sm_get___isabstractmethod__: abc counts the wrapper)
const isAbstractAttr = (f: any): boolean => f !== null && f !== undefined && O.truth(getattr(f, "__isabstractmethod__", false));
getset(staticmethod, "__isabstractmethod__", (s: PyStaticMethod) => isAbstractAttr(s.f));
const classmethod: PyType = builtinType("classmethod", [object], (f: any) => wrapsFunction(new PyClassMethod(f), f));
bindClass(PyClassMethod, classmethod);
wrappedAnnotations(classmethod);
{
  const h = pyfn((_c: any, ..._a: any[]) => NotImplemented, "__subclasshook__");
  h.$default = true;
  object.$dict.set("__subclasshook__", new PyClassMethod(h));
  // object.__init_subclass__ is a class method taking nothing, so a class's
  // own __init_subclass__ can end with super().__init_subclass__(**kw)
  const named = (c: any) => `${c?.$qualname ?? c?.$name ?? "object"}.__init_subclass__()`;
  const isub = pyfn((cls: any, ...a: any[]) => {
    if (a.length) raise(T.TypeError, `${named(cls)} takes no arguments (${a.length} given)`);
    return null;
  }, "__init_subclass__");
  isub.$kw = (pos: any[], names: string[], _values: any[]) => {
    if (names.length) raise(T.TypeError, `${named(pos[0])} takes no keyword arguments`);
    return isub(...pos);
  };
  object.$dict.set("__init_subclass__", new PyClassMethod(isub));
}
method(classmethod, "__get__", (s: PyClassMethod, o: any, t: any = null) => (boundTo(o, t), bindCallable(s.f, t === null ? typeOf(o) : t)));
getset(classmethod, "__func__", (s) => s.f);
getset(classmethod, "__isabstractmethod__", (s: PyClassMethod) => isAbstractAttr(s.f));

export class PySuper {
  constructor(public cls: PyType, public obj: any) {}
}
// CPython's supercheck: obj must be an instance or a subtype of cls.
function superChecked(cls: any, obj: any): PySuper {
  if (obj === null) obj = undefined;
  if (obj !== undefined && !(isType(obj) && obj.$mro.includes(cls)) && !isinstance(obj, cls)) {
    raise(T.TypeError, `super(type, obj): obj (${isType(obj) ? "type" : "instance of"} ${isType(obj) ? obj.$name : typeName(obj)}) is not an instance or subtype of type (${cls.$name}).`);
  }
  return new PySuper(cls, obj);
}
const superType = builtinType("super", [object], (...a: any[]) => {
  if (a.length > 2) raise(T.TypeError, `super() expected at most 2 arguments, got ${a.length}`);
  const [cls, obj] = a;
  // A direct super() call compiles to superOf; this is super called some
  // other way (s = super; s()), whose method CPython finds from its frame.
  if (cls === undefined) raise(T.NotImplementedError, "super() without arguments works in Sagebrush only when called directly as super()");
  if (!isType(cls)) raise(T.TypeError, `super() argument 1 must be a type, not ${typeName(cls)}`);
  return superChecked(cls, obj);
});
bindClass(PySuper, superType);
// (CPython shows the type the lookup starts from: obj, or obj's type)
method(superType, "__repr__", (s: PySuper) => `<super: <class '${s.cls.$name}'>, ${s.obj === undefined ? "NULL" : `<${isType(s.obj) && s.obj.$mro.includes(s.cls) ? s.obj.$name : typeName(s.obj)} object>`}>`);
method(superType, "__getattribute__", (s: PySuper, name: string) => {
  const start = s.obj === undefined ? null : isType(s.obj) && s.obj.$mro.includes(s.cls) ? s.obj : typeOf(s.obj);
  // (never __class__ from the MRO: the super object's own, as CPython's super_getattro skips it)
  const mro = start === null || name === "__class__" ? [] : start.$mro;
  for (let i = mro.indexOf(s.cls) + 1; i < mro.length; i++) {
    const d = mro[i].$dict.get(name);
    if (d === undefined) continue;
    if (typeof d === "function") return d.$pyfn === true && !(isType(s.obj) && start === s.obj) ? bindMethod(d, s.obj) : unboundFunction(d);
    const g = d !== null && typeof d === "object" ? lookupType(typeOf(d), "__get__") : undefined;
    if (g !== undefined) return g(d, isType(s.obj) && start === s.obj ? null : s.obj, start);
    return d;
  }
  if (name === "__class__") return typeOf(s);
  if (name === "__thisclass__") return s.cls;
  if (name === "__self__") return s.obj ?? null;
  if (name === "__self_class__") return start;
  raise(T.AttributeError, `'super' object has no attribute '${name}'`);
});
superType.$customGet = true;

// A cell, as CPython's: the class cell of a class whose methods use
// __class__ or super() (the class body passes it to type.__new__ as
// __classcell__), and types.CellType.
// (src/runtime/index.ts: a __classdictcell__'s dict made the class's own)
export const classDictHooks: { bind: ((c: PyCell, cls: PyType) => void) | null; view: ((ns: Map<string, any>) => PyDict) | null; detach: ((ns: Map<string, any>) => void) | null } = { bind: null, view: null, detach: null };
export class PyCell {
  constructor(public v: any = undefined) {}
}
const cellType = builtinType("cell", [object], (...a: any[]) => {
  if (a.length > 1) raise(T.TypeError, `cell expected at most 1 argument, got ${a.length}`);
  return new PyCell(a[0]);
});
bindClass(PyCell, cellType);
getset(cellType, "cell_contents", (c: PyCell) => (c.v === undefined ? raise(T.ValueError, "Cell is empty") : c.v), (c: PyCell, v: any) => void (c.v = v), (c: PyCell) => void (c.v = undefined));
export const newCell = (v?: any) => new PyCell(v);
// (annotationlib's fake-globals run of an __annotate__, sys._sagebrush_fake_annotate: the function, its globals, the
// _StringifierDict whose __missing__ makes a stringifier of a name not found, whether names found are evaluated, and,
// a compiled one's (src/emit.ts annotateFn), the dict of its closure cells; the run this one is nested in, and the
// scripts of exec/eval code run with its globals during it, src/runtime/index.ts scripts)
export type FakeRun = { fn: any; G: any; dict: any; evaluate: boolean; compiled: boolean; cells: any; outer: FakeRun | null; scripts: Set<string> | null };
// (own: whether a global name's miss here is in the run's function's own code, as against a function it calls that
// shares its globals; null where the stack can't tell: src/runtime/index.ts fakeOwnMiss)
export const annotateState: { fake: FakeRun | null; own: (fake: FakeRun) => boolean | null } = { fake: null, own: () => null };
// (the run calls its function inside this marker, a method, whose name is its key and so survives bundling and
// minification: the frames between a miss and it are the run's)
export const FAKE_RUN_NAME = "$fakeAnnotate$$";
const fakeRunMarker = {
  $fakeAnnotate$$(f: any, a: any[]): any {
    return callObj(f, a);
  },
};
export const fakeRunCall = (f: any, a: any[]): any => fakeRunMarker[FAKE_RUN_NAME](f, a);
// (a cell over a compiled function's variable, a __class__ an enclosing function binds: its contents that variable,
// read and written through the cell; what sys._sagebrush_class_cell gives a function closing over it)
export function varCell(get: () => any, set: (v: any) => void): PyCell {
  const c = new PyCell();
  Object.defineProperty(c, "v", { get, set, enumerable: true, configurable: true });
  return c;
}
// (a lambda's class cell, recorded as a def's is: the lambda)
export function withClassCell(f: any, cell: PyCell): any {
  f.$classCell = cell;
  return f;
}
// A function's free __class__, from its class's cell
export function classCellGet(c: PyCell): any {
  if (c.v === undefined) raiseNameError("__class__", "cannot access free variable '__class__' where it is not associated with a value in enclosing scope");
  return c.v;
}
// Zero-argument super() compiles to superOf(cell, firstArg): the cell
// holding the function's __class__ (null when it has none) and its first
// argument (undefined when deleted), as CPython's super_init_without_args.
// A function without a positional argument compiles to superNoArgs()
// instead, and super().x to superAttr(__class__, firstArg) (both loaded).
export function superOf(cell: PyCell | null, obj: any): PySuper {
  if (obj === undefined) raise(T.RuntimeError, "super(): arg[0] deleted");
  if (cell === null) raise(T.RuntimeError, "super(): __class__ cell not found");
  if (cell.v === undefined) raise(T.RuntimeError, "super(): empty __class__ cell");
  if (!isType(cell.v)) raise(T.RuntimeError, `super(): __class__ is not a type (${typeName(cell.v)})`);
  return superChecked(cell.v, obj);
}
export function superAttr(cls: any, obj: any): PySuper {
  if (!isType(cls)) raise(T.RuntimeError, `super(): __class__ is not a type (${typeName(cls)})`);
  return superChecked(cls, obj);
}
export function superNoArgs(): never {
  raise(T.RuntimeError, "super(): no arguments");
}

// ------------------------------------------------------------------ simple types

const noneType = builtinType("NoneType", [object], () => null);
// (None's own methods, as CPython's: reached through None.__repr__() and
// type(None).__repr__(None) as well as repr(None))
method(noneType, "__repr__", (_n: any) => "None");
method(noneType, "__bool__", (_n: any) => false);
method(noneType, "__hash__", (n: any) => O.hashAny(n));
noneType.$dict.set("__doc__", "The type of the None singleton.");
allocator(noneType, (_cls: any, ...args: any[]) => {
  if (args.length) raise(T.TypeError, "NoneType takes no arguments");
  return null;
});
builtinType("NotImplementedType", [object], () => NotImplemented);
builtinType("ellipsis", [object], () => Ellipsis);

const fnType = builtinType("function", [object], () => raise(T.TypeError, "cannot create 'function' instances"));
for (const a of ["__name__", "__qualname__", "__module__", "__doc__"]) getset(fnType, a, (f) => f[a] ?? null, (f, v) => void (f[a] = v));
getset(fnType, "__globals__", (f) => {
  if (f.$globals === undefined) raise(T.AttributeError, "'function' object has no attribute '__globals__'");
  return globalsOf(f.$globals);
});
// The globals dict of code run in namespace `ns` (a function's $globals, a
// script's $g): a frame's f_globals too, the same object (index.ts)
export function globalsOf(ns: any): PyDict {
  const g = ns[NS_GLOBALS] ?? ns;
  return g[NS_DICT] ?? globalsDict(g);
}
// (the builtins' namespace, as CPython 3.10's functions have it: page-order
// scoping's initialization line reads it, src/rename.ts initLine)
getset(fnType, "__builtins__", () => getattr(hooks.importModule("builtins"), "__dict__"));
// A code object describing a compiled function's signature (no bytecode).
export class FnCode {
  constructor(public f: any) {}
}
const fnCodeType = builtinTypeFor("code", FnCode, "builtins", () => raise(T.TypeError, "cannot create 'code' objects"));
{
  const sigOf = (c: FnCode) => c.f.$sig ?? { args: [], posonly: 0, vararg: null, kwonly: [], kwarg: null };
  getset(fnCodeType, "co_name", (c) => c.f.__name__);
  getset(fnCodeType, "co_qualname", (c) => c.f.__qualname__);
  // (the globals', never exec's locals mapping's)
  getset(fnCodeType, "co_filename", (c) => (c.f.$globals === undefined ? undefined : c.f.$globals[NS_GLOBALS] ?? c.f.$globals)?.__file__ ?? "<string>");
  getset(fnCodeType, "co_argcount", (c) => sigOf(c).args.length);
  getset(fnCodeType, "co_posonlyargcount", (c) => sigOf(c).posonly);
  getset(fnCodeType, "co_kwonlyargcount", (c) => sigOf(c).kwonly.length);
  // (the parameters in CPython's order: positional, keyword-only, then *args and **kwargs; a compiled function's
  // other locals are not recorded, so they are not listed)
  getset(fnCodeType, "co_varnames", (c) => {
    const s = sigOf(c);
    return tuple([...s.args, ...s.kwonly, ...(s.vararg ? [s.vararg] : []), ...(s.kwarg ? [s.kwarg] : [])]);
  });
  getset(fnCodeType, "co_flags", (c) => {
    const s = sigOf(c);
    return (s.vararg ? 4 : 0) | (s.kwarg ? 8 : 0) | (c.f.$isGen ? 0x20 : 0) | (c.f.$isCoro ? 0x80 : 0) | (c.f.$coFlags ?? 0) | 3;
  });
  getset(fnCodeType, "co_firstlineno", (c) => c.f.$line ?? 1);
}
getset(fnType, "__code__", (f) => (f.$code ??= new FnCode(f)));
getset(fnType, "__defaults__", (f) => f.__defaults__ ?? null, (f, v) => void (f.__defaults__ = v));
getset(fnType, "__kwdefaults__", (f) => f.__kwdefaults__ ?? null, (f, v) => {
  if (v !== null && !(v instanceof PyDict)) raise(T.TypeError, "__kwdefaults__ must be set to a dict object");
  f.__kwdefaults__ = v;
});
getset(fnType, "__dict__", (f) => {
  // (a live view of the function's attributes, as CPython's: what is set in
  // it is an attribute, functools.update_wrapper's update too, CORR-D1C-2)
  if (f.$dictView === undefined) {
    const d = new PyDict();
    d.$m = f.$attrs ??= new Map();
    // (its Map is the function's attributes too: set and deleted without
    // the dict, so its reversed() looks each key and value up)
    dictMeta(d).shared = true;
    Object.defineProperty(f, "$dictView", { value: d, enumerable: false });
  }
  return f.$dictView;
});
// Annotations as CPython 3.14's (PEP 649/749): a function's __annotate__,
// called with VALUE (1) the first time __annotations__ is read, its dict
// kept; setting __annotations__ drops __annotate__, setting a callable
// __annotate__ drops the kept dict
// (callable(), the runtime's own test: no rebinding of the builtin reaches it)
const isCallable = (v: any): boolean => typeof v === "function" || lookupType(typeOf(v), "__call__") !== undefined;
function checkAnnotate(v: any): void {
  if (v === undefined) raise(T.TypeError, "__annotate__ cannot be deleted");
  if (v !== null && !isCallable(v)) raise(T.TypeError, "__annotate__ must be callable or None");
}
function callAnnotate(a: any): PyDict {
  const d = callObj(a, [1]);
  if (!(d instanceof PyDict)) raise(T.TypeError, `__annotate__ returned non-dict of type '${typeName(d)}'`);
  return d;
}
getset(fnType, "__annotate__", (f) => f.$annotate ?? null, (f, v) => {
  checkAnnotate(v);
  f.$annotate = v;
  if (v !== null) f.$annotations = undefined;
}, () => raise(T.TypeError, "__annotate__ cannot be deleted"));
getset(fnType, "__annotations__", (f) => {
  if (f.$annotations !== undefined && f.$annotations !== null) return f.$annotations;
  const a = f.$annotate ?? null;
  return (f.$annotations = a !== null ? callAnnotate(a) : new PyDict());
}, (f, v) => {
  if (v !== null && !(v instanceof PyDict)) raise(T.TypeError, "__annotations__ must be set to a dict object");
  f.$annotations = v;
  f.$annotate = null;
}, (f) => {
  f.$annotations = undefined;
  f.$annotate = null;
});
// (PEP 695) a function's type parameters: the generic def's tuple, else ()
getset(fnType, "__type_params__", (f) => f.$typeParams ?? tuple([]), (f, v) => {
  if (!isinstance(v, T.tuple)) raise(T.TypeError, "__type_params__ must be set to a tuple");
  f.$typeParams = v;
}, () => raise(T.TypeError, "__type_params__ must be set to a tuple"));
getset(fnType, "__wrapped__", (f) => (f.$attrs?.get("__wrapped__") ?? raise(T.AttributeError, "'function' object has no attribute '__wrapped__'")), (f, v) => (f.$attrs ??= new Map()).set("__wrapped__", v));
method(fnType, "__get__", (f: any, o: any, _t: any) => (o === null ? f : bindMethod(f.$owner !== undefined ? selfChecked(f) : f, o)));
// (f.__call__(...), and the same for builtins, bound methods and types:
// their arguments as an array, keywords and BIG_CALL included, HARD-A78-1)
const callSlot = (m: any) => {
  m.$kw = (pos: any[], names: string[], values: any[]) => callKw(pos[0], pos.slice(1), names, values);
  return m;
};
callSlot(method(fnType, "__call__", (f: any, ...a: any[]) => f(...a)));

const bfType = builtinType("builtin_function_or_method", [object], () => raise(T.TypeError, "cannot create 'builtin_function_or_method' instances"));
getset(bfType, "__name__", (f) => f.__name__ ?? f.name);
getset(bfType, "__qualname__", (f) => f.__qualname__ ?? f.name);
getset(bfType, "__module__", (f) => f.__module__ ?? null); // (a module's functions: its name, as CPython's)
// (its docstring where it has one; None, not an AttributeError, where not:
// functools.cached_property and wraps read it)
getset(bfType, "__doc__", (f) => f.__doc__ ?? null);
// (CPython's text signature where one is given, inspect.signature's source for a builtin: time's and atexit's,
// src/runtime/modules.ts; None where not, as for a C function without one)
getset(bfType, "__text_signature__", (f) => f.__text_signature__ ?? null);
callSlot(method(bfType, "__call__", (f: any, ...a: any[]) => f(...a)));

// (pickled as CPython's: by name, getattr(obj, name) when bound)
const builtinGetattr = () => getattr(hooks.importModule("builtins"), "getattr");
// (a type's __new__ is bound to the type: pickled as getattr(type, "__new__"))
const newOf = (f: any) => f.$allocator ?? f.$newOf;
getset(bfType, "__self__", (f) => newOf(f) ?? raise(T.AttributeError, "'builtin_function_or_method' object has no attribute '__self__'"));
method(bfType, "__reduce__", (f: any) => (newOf(f) !== undefined ? tuple([builtinGetattr(), tuple([newOf(f), "__new__"])]) : f.$self !== undefined ? tuple([builtinGetattr(), tuple([f.$self, f.__name__ ?? f.name])]) : f.__qualname__ ?? f.__name__ ?? f.name));
// A builtin type's method, unbound (typeOf): method_descriptor, or a slot's
// wrapper_descriptor, as CPython's; pickled as getattr(type, name)
for (const [tname, kind] of [["method_descriptor", "method"], ["wrapper_descriptor", "slot wrapper"]] as const) {
  const dt = builtinType(tname, [object], () => raise(T.TypeError, `cannot create '${tname}' instances`));
  (T as any)[tname] = dt;
  getset(dt, "__name__", (f) => f.__name__ ?? f.name);
  getset(dt, "__qualname__", (f) => f.__qualname__ ?? f.name);
  getset(dt, "__doc__", (f) => f.__doc__ ?? null);
  getset(dt, "__text_signature__", (f) => f.__text_signature__ ?? null);
  getset(dt, "__objclass__", (f) => f.$owner);
  callSlot(method(dt, "__call__", (f: any, ...a: any[]) => f(...a)));
  method(dt, "__get__", (f: any, o: any = undefined, t: any = null) => {
    if (o === undefined) raise(T.TypeError, "__get__ expected at least 1 argument, got 0");
    if (o === null) return t === null ? raise(T.TypeError, "__get__(None, None) is invalid") : f;
    return bindMethod(selfChecked(f), o);
  });
  method(dt, "__repr__", (f: any) => `<${kind} '${f.__name__ ?? f.name}' of '${tpName(f.$owner)}' objects>`);
  method(dt, "__reduce__", (f: any) => tuple([builtinGetattr(), tuple([f.$owner, f.__name__ ?? f.name])]));
}
// (a method of any callable, called with the object first; a function binds as before)
function bindCallable(f: any, self: any): any {
  if (typeof f === "function") return bindMethod(f, self);
  const m: any = (...a: any[]) => callObj(f, [self, ...a]);
  m.$self = self;
  m.$func = f;
  m.$kw = (pos: any[], names: string[], values: any[]) => callKw(f, [self, ...pos], names, values);
  m.$kwPos = true;
  return m;
}
const methodType = builtinType("method", [object], (f: any, self: any) => {
  if (typeof f !== "function" && lookupType(typeOf(f), "__call__") === undefined) raise(T.TypeError, "first argument must be callable");
  return bindCallable(f, self);
});
method(methodType, "__reduce__", (m: any) => tuple([builtinGetattr(), tuple([m.$self, m.$func.__name__])]));
getset(methodType, "__self__", (m) => m.$self);
getset(methodType, "__func__", (m) => m.$func);
getset(methodType, "__name__", (m) => m.$func.__name__);
getset(methodType, "__qualname__", (m) => m.$func.__qualname__);
getset(methodType, "__doc__", (m) => m.$func.__doc__ ?? null);
callSlot(method(methodType, "__call__", (m: any, ...a: any[]) => m(...a)));
// Other attributes of a bound method are those of its function.
method(methodType, "__getattr__", (m: any, name: string) => getattr(m.$func, name));
method(methodType, "__eq__", (m: any, o: any) => (typeof o === "function" && o.$self !== undefined ? m.$func === o.$func && m.$self === o.$self : NotImplemented));
method(methodType, "__hash__", (m: any) => (O.id(m.$self) / 32) ^ O.id(m.$func));

const moduleType = objectType("module", [object], new Map(), "builtins");
T.module = moduleType;
method(moduleType, "__repr__", (m: any) => `<module '${m.__name__}'>`);
// A lazy namespace's names not loaded yet, which a use would load (Sage mode's session, lib/_sage_lazy.py _Session):
// dir(), `from __main__ import *` and tab completion have them too; none for any other namespace
export function lazyUnloaded(g: any): string[] {
  const lazy = g[NS_GLOBALS] === undefined ? g[NS_LAZY] : undefined;
  return lazy === undefined ? [] : (O.toArray(callObj(getattr(lazy, "_unloaded"), [])) as string[]);
}
// (as CPython's module.__dir__: the module's own __dir__() if it defines
// one, else the names in its __dict__; not the attributes of its type)
method(moduleType, "__dir__", (m: any) => {
  if (Object.prototype.hasOwnProperty.call(m, "__dir__")) return callObj(m.__dir__, []);
  return [...O.toArray(instanceDict(m)), ...lazyUnloaded(m)];
});
method(moduleType, "__init__", (m: any, name: string, doc: any = null) => {
  m.__name__ = name;
  m.__doc__ = doc;
  // (as CPython's module(): these too, None until an import sets them)
  m.__package__ = null;
  m.__loader__ = null;
  m.__spec__ = null;
  return null;
});
// A module's annotations (PEP 649/749): its __annotations__ if set, else
// what its __annotate__ gives (the module body's), kept in its namespace
// (none yet: None, kept in its namespace, as CPython's module_get_annotate;
// setting __annotations__ or deleting it makes it None)
getset(moduleType, "__annotate__", (m) => (Object.prototype.hasOwnProperty.call(m, "__annotate__") ? m.__annotate__ : (m.__annotate__ = null)), (m, v) => {
  checkAnnotate(v);
  m.__annotate__ = v;
  if (v !== null) delete m.__annotations__;
}, () => raise(T.TypeError, "cannot delete __annotate__ attribute"));
getset(moduleType, "__annotations__", (m) => {
  if (Object.prototype.hasOwnProperty.call(m, "__annotations__")) return m.__annotations__;
  const a = Object.prototype.hasOwnProperty.call(m, "__annotate__") ? m.__annotate__ : null;
  return (m.__annotations__ = a !== null ? callAnnotate(a) : new PyDict());
}, (m, v) => {
  m.__annotations__ = v;
  m.__annotate__ = null;
}, (m) => {
  if (!Object.prototype.hasOwnProperty.call(m, "__annotations__")) raise(T.AttributeError, "__annotations__");
  delete m.__annotations__;
  m.__annotate__ = null;
});
export function newModule(name: string): any {
  const m = new moduleType.$ctor!();
  m.__name__ = name;
  m.__doc__ = null;
  m.__package__ = name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : "";
  m.__spec__ = null;
  m.__loader__ = null;
  return m;
}

// ------------------------------------------------------------------ classes

// A class body's namespace from its metaclass's __prepare__ (made before
// the body, as CPython's __build_class__): the body's names are read,
// written and deleted through its own methods, an exact dict's storage
// otherwise, and the metaclass receives it itself
export class PreparedNs {
  private exact: boolean;
  constructor(public m: any, public meta: any, public kw: Map<string, any>) {
    this.exact = typeOf(m) === T.dict;
  }
  get(k: string): any {
    if (this.exact) return dictGet(this.m, k);
    try {
      return O.getitem(this.m, k);
    } catch (e) {
      // (a KeyError: unbound here, the globals next)
      if (isinstance(e, T.KeyError)) return undefined;
      throw e;
    }
  }
  has(k: string): boolean {
    return this.get(k) !== undefined;
  }
  set(k: string, v: any): this {
    if (this.exact) dictSet(this.m, k, v);
    else O.setitem(this.m, k, v);
    return this;
  }
  // (false, the name's NameError, for any failure, as DELETE_NAME's)
  delete(k: string): boolean {
    try {
      if (this.exact) return dictDelete(this.m, k);
      O.delitem(this.m, k);
      return true;
    } catch {
      return false;
    }
  }
}
// The metaclass of `class C(bases, metaclass=..., **kw)` and the other
// keywords: the explicit one, else type; a type is replaced by the most
// derived of it and the bases' types (a conflict: TypeError)
export function classMetaclass(bases: any[], kwNames: string[], kwValues: any[]): { meta: any; kw: Map<string, any> } {
  // (an explicit metaclass=None too: called, a TypeError)
  let meta: any = undefined;
  const kw = new Map<string, any>();
  kwNames.forEach((k, i) => (k === "metaclass" ? (meta = kwValues[i]) : kw.set(k, kwValues[i])));
  if (meta !== undefined && !isType(meta)) return { meta, kw };
  let winner: PyType = meta ?? T.type;
  for (const b of bases) {
    const mb = typeOf(b);
    if (winner.$mro.includes(mb)) continue;
    if (mb.$mro.includes(winner)) winner = mb;
    else raise(T.TypeError, "metaclass conflict: the metaclass of a derived class must be a (non-strict) subclass of the metaclasses of all its bases");
  }
  return { meta: winner, kw };
}
// A class statement's bases as CPython's update_bases (PEP 560): each that
// isn't a class and has __mro_entries__ replaced by the tuple that gives for
// the original bases; the same array when none was replaced
export function updateBases(bases: any[]): any[] {
  let out: any[] | null = null;
  // (the original bases, one tuple for every __mro_entries__ call)
  let orig: any = undefined;
  for (let i = 0; i < bases.length; i++) {
    const b = bases[i];
    let entries: any = undefined;
    if (!isType(b)) {
      entries = getattrOpt(b, "__mro_entries__");
      if (entries === NO_ATTR) entries = undefined;
    }
    if (entries === undefined) {
      out?.push(b);
      continue;
    }
    const r = callObj(entries, [(orig ??= tuple(bases.slice()))]);
    if (!isinstance(r, T.tuple)) raise(T.TypeError, "__mro_entries__ must return a tuple");
    out ??= bases.slice(0, i);
    out.push(...r);
  }
  // (the original bases tuple kept on the new array, for __orig_bases__)
  if (out !== null) (out as any).$orig = orig;
  return out ?? bases;
}
// The namespace a class body runs in, before it runs: its metaclass's
// __prepare__'s mapping, or for type's own a Map
// type's own __prepare__'s namespace, a Map, with the metaclass and the
// keywords found before the body: never looked up again after it
// (CORR-6C9-5)
export class ClassNs extends Map<string, any> {
  constructor(public meta: any, public kw: Map<string, any>) {
    super();
  }
}
const NO_PREPARE = {};
export function classNamespace(name: string, bases: any[], kwNames: string[], kwValues: any[]): ClassNs | PreparedNs {
  const { meta, kw } = classMetaclass(bases, kwNames, kwValues);
  // (only a missing one is none: __prepare__ = None is called, a TypeError)
  const prep = getattr(meta, "__prepare__", NO_PREPARE);
  if (prep === NO_PREPARE || prep === typePrepare) return new ClassNs(meta, kw);
  const m = callKw(prep, [name, tuple(bases)], [...kw.keys()], [...kw.values()]);
  if (!(m instanceof PyDict) && lookupDunder(m, "__getitem__") === undefined) raise(T.TypeError, `${isType(meta) ? getattr(meta, "__name__") : "<metaclass>"}.__prepare__() must return a mapping, not ${typeName(m)}`);
  return new PreparedNs(m, meta, kw);
}
// `class C(bases, **kw): body` once the body has filled `ns`.
export function makeClass(name: string, bases: any[], ns: Map<string, any> | PreparedNs, module: string, qualname: string, kwNames: string[], kwValues: any[]): PyType {
  if (ns instanceof PreparedNs) return callKw(ns.meta, [name, tuple(bases), ns.m], [...ns.kw.keys()], [...ns.kw.values()]);
  if (ns instanceof ClassNs) {
    const { meta, kw } = ns;
    if (!isType(meta)) return callKw(meta, [name, tuple(bases), nsDict(ns, module, qualname)], [...kw.keys()], [...kw.values()]);
    for (const b of bases) if (!isType(b)) raise(T.TypeError, `bases must be types, not ${typeName(b)}`);
    if (meta !== T.type) return callKw(meta, [name, tuple(bases), nsDict(ns, module, qualname)], [...kw.keys()], [...kw.values()]);
    return buildClass(name, bases, bodyCopy(ns, module, qualname), module, qualname, kw, T.type);
  }
  let meta: any = null;
  const kw = new Map<string, any>();
  kwNames.forEach((k, i) => (k === "metaclass" ? (meta = kwValues[i]) : kw.set(k, kwValues[i])));
  if (meta !== null && !isType(meta)) return callKw(meta, [name, tuple(bases), nsDict(ns, module, qualname)], [...kw.keys()], [...kw.values()]);
  for (const b of bases) if (!isType(b)) raise(T.TypeError, `bases must be types, not ${typeName(b)}`);
  // The most derived metaclass of the explicit one and the bases' types.
  let winner: PyType = meta ?? T.type;
  for (const b of bases) {
    const mb = typeOf(b);
    if (winner.$mro.includes(mb)) continue;
    if (mb.$mro.includes(winner)) winner = mb;
    else raise(T.TypeError, "metaclass conflict: the metaclass of a derived class must be a (non-strict) subclass of the metaclasses of all its bases");
  }
  if (winner !== T.type) {
    const prep = getattr(winner, "__prepare__", null);
    let d = nsDict(ns, module, qualname);
    if (prep !== null && prep !== typePrepare) {
      const pd = callKw(prep, [name, tuple(bases)], [...kw.keys()], [...kw.values()]);
      if (pd instanceof PyDict) {
        for (const [k, v] of d.$m) dictSet(pd, dictKeyOf(d, k), v);
        d = pd;
      }
    }
    return callKw(winner, [name, tuple(bases), d], [...kw.keys()], [...kw.values()]);
  }
  return buildClass(name, bases, bodyCopy(ns, module, qualname), module, qualname, kw, T.type);
}
// (the class's own dict: the body's namespace, which its annotations go on reading; the dict over it that locals() in
// the body gave, if one did, keeps a copy of it as it is now, as CPython's type_new copies the namespace for the
// class: a write to that dict later is not the class's)
function bodyCopy(ns: Map<string, any>, module: string, qualname: string): Map<string, any> {
  if (!ns.has("__module__")) ns.set("__module__", module);
  if (!ns.has("__qualname__")) ns.set("__qualname__", qualname);
  classDictHooks.detach!(ns);
  return ns;
}

// The namespace a metaclass is given: the class body's own, a dict over
// it (the one its __classdict__ is: classDictHooks.view), not a copy, as
// CPython's
function nsDict(ns: Map<string, any>, module: string, qualname: string): PyDict {
  if (!ns.has("__module__")) ns.set("__module__", module);
  if (!ns.has("__qualname__")) ns.set("__qualname__", qualname);
  return classDictHooks.view!(ns);
}

function buildClass(name: string, bases: any[], ns: Map<string, any>, module: string, qualname: string, kw: Map<string, any>, meta: PyType, basesTuple?: any): PyType {
  for (const b of bases) if (!isType(b)) raise(T.TypeError, `bases must be types, not ${typeName(b)}`);
  if (!ns.has("__module__")) ns.set("__module__", module);
  if (!ns.has("__qualname__")) ns.set("__qualname__", qualname);
  if (ns.has("__eq__") && !ns.has("__hash__")) ns.set("__hash__", null);
  // __new__ is implicitly a static method.
  const nw = ns.get("__new__");
  if (nw instanceof PyStaticMethod) ns.set("__new__", nw.f);
  const nw2 = ns.get("__new__");
  if (typeof nw2 === "function") nw2.$static = true;
  for (const k of ["__init_subclass__", "__class_getitem__"]) {
    const f = ns.get(k);
    if (typeof f === "function") ns.set(k, new PyClassMethod(f));
  }
  // __classcell__: the class body's cell for its methods' __class__, set
  // here, before __set_name__ and __init_subclass__, and not kept in the dict
  const cell = ns.get("__classcell__");
  if (cell !== undefined) {
    if (!(cell instanceof PyCell)) raise(T.TypeError, `__classcell__ must be a nonlocal cell, not ${repr(typeOf(cell))}`);
    ns.delete("__classcell__");
  }
  // __classdictcell__: the cell of the body's __classdict__, its
  // annotation scopes' view of the namespace, then the class's own dict,
  // set here, before __set_name__ and __init_subclass__, as CPython's
  const dcell = ns.get("__classdictcell__");
  if (dcell !== undefined) {
    if (!(dcell instanceof PyCell)) raise(T.TypeError, `__classdictcell__ must be a nonlocal cell, not ${repr(typeOf(dcell))}`);
    ns.delete("__classdictcell__");
  }
  // (the body's __annotate__ is the class's __annotate_func__, as CPython's)
  if (ns.has("__annotate__")) {
    ns.set("__annotate_func__", ns.get("__annotate__"));
    ns.delete("__annotate__");
  }
  // __slots__, as CPython's type_new: its names, mangled, become member
  // descriptors; the instances have no __dict__ unless a slot or a base
  // gives them one
  const best = bestBase(bases);
  let slotNames: string[] | null = null, slotDict = false, slotWeak = false;
  if (ns.has("__slots__")) {
    const sv = ns.get("__slots__");
    const items = typeof unbox(sv) === "string" ? [sv] : O.toArray(sv);
    // (nonempty __slots__ on a variable-size builtin base, as CPython's type_new: its TypeError, before any item is
    // looked at; a library class that emulates a C type's extra fields, time.struct_time's, says so with
    // __sagebrush_native_slots__, taken out of the namespace here)
    // (the marker honoured only in the library's own time module, while the library runs it; any slot counts,
    // __dict__ and __weakref__ too)
    const nativeSlots = ns.has("__sagebrush_native_slots__") && (module === "time" || module === "_pytime") && nativeSlotsOK.depth > 0;
    ns.delete("__sagebrush_native_slots__");
    const solid0 = solidBase(best);
    if (items.length && !nativeSlots && (solid0 === T.int || solid0 === T.tuple || solid0 === T.bytes)) raise(T.TypeError, `nonempty __slots__ not supported for subtype of '${best.$name}'`);
    const baseDict = bases.some(givesDict);
    slotNames = [];
    for (const it of items) {
      const n = unbox(it);
      if (typeof n !== "string") raise(T.TypeError, `__slots__ items must be strings, not '${typeName(it)}'`);
      if (!/^[\p{L}\p{Nl}_][\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}]*$/u.test(n)) raise(T.TypeError, "__slots__ must be identifiers");
      if (n === "__dict__") {
        if (baseDict || slotDict) raise(T.TypeError, "__dict__ slot disallowed: we already got one");
        slotDict = true;
        continue;
      }
      if (n === "__weakref__") {
        slotWeak = true;
        continue;
      }
      // (a private name mangled, as CPython's _Py_Mangle)
      const owner = name.replace(/^_+/, "");
      slotNames.push(n.startsWith("__") && !n.endsWith("__") && owner !== "" ? `_${owner}${n}` : n);
    }
    for (const n of slotNames) if (ns.has(n)) raise(T.ValueError, `'${n}' in __slots__ conflicts with class variable`);
    // (sorted, as CPython's ht_slots: the members' order, and their offsets)
    slotNames.sort(cmpCodePoints);
  }
  const cls = objectType(name, bases.length ? bases : [object], ns, module);
  // (its __bases__ the tuple type() was given, kept before any __set_name__ or __init_subclass__ hook reads or sets it,
  // as CPython's type_new)
  if (basesTuple !== undefined) (cls as any).$basesTuple = basesTuple;
  (cls as any).$heap = true;
  (cls as any).$bestBase = best;
  if (slotNames !== null) {
    // (the slots below it along its layout: its best base's, or the nearest base's along that line that has them)
    let below = 0;
    for (let c: any = best; c; c = c.$bestBase ?? c.$bases?.[0])
      if (c.$slotCount !== undefined) {
        below = c.$slotCount;
        break;
      }
    slotNames.forEach((n, i) => ns.set(n, new PyMember(cls, n, below + i)));
    (cls as any).$layout = heapLayout(best, bases.length ? bases : [object], slotNames, slotDict, slotWeak);
    (cls as any).$slotCount = below + slotNames.length;
    if (!slotDict && !bases.some(givesDict)) (cls as any).$noDict = true;
    if (slotNames.length) (cls as any).$slotLayout = true;
  }
  if (cell !== undefined) cell.v = cls;
  if (dcell !== undefined) classDictHooks.bind!(dcell, cls);
  if (meta !== T.type) (cls as any).$meta = meta;
  cls.$qualname = ns.get("__qualname__");
  ns.delete("__qualname__");
  // __set_name__ hooks see the original namespace even if one changes it.
  for (const [k, v] of [...ns]) {
    if (v !== null && typeof v === "object") {
      const sn = lookupType(typeOf(v), "__set_name__");
      if (sn !== undefined) callDescrHook(sn, v, [cls, k]);
    }
  }
  // (super(cls, cls).__init_subclass__(**kw), as CPython's init_subclass: the first class after cls in its MRO that
  // defines it, bound as super binds it (a classmethod to cls, a staticmethod's function, a descriptor's __get__
  // with no instance, a callable object as it is); object's own takes no keywords)
  let isub: any = undefined, isubOwner: any = undefined;
  for (const c of cls.$mro.slice(1)) {
    if (c.$dict.has("__init_subclass__")) {
      isub = c.$dict.get("__init_subclass__");
      isubOwner = c;
      break;
    }
  }
  const kwNames = [...kw.keys()], kwValues = [...kw.values()];
  if (isub === undefined || isubOwner === object) {
    if (kw.size) raise(T.TypeError, `${cls.$qualname ?? name}.__init_subclass__() takes no keyword arguments`);
  } else if (isub instanceof PyClassMethod) callKw(isub.f, [cls], kwNames, kwValues);
  // (a plain function: one set on the class after it was made, as a class body's def is a classmethod already; super
  // passes it no instance, as CPython's)
  else if (typeof isub === "function") callKw(isub, [], kwNames, kwValues);
  else {
    const g = isub !== null && typeof isub === "object" ? lookupType(typeOf(isub), "__get__") : undefined;
    callKw(g !== undefined ? callDescrGet(g, isub, null, cls) : isub, [], kwNames, kwValues);
  }
  return cls;
}

// (the time module's factory running lib/_pytime.py: only then is __sagebrush_native_slots__ honoured, so a user's
// class naming the time module can't claim it)
export const nativeSlotsOK = { depth: 0 };
// (CPython's best_base: the base whose solid base is the most derived of all the bases'; several whose layouts can't
// be one, its TypeError, only where a slotted class is involved, the builtin bases' own checks being elsewhere)
function bestBase(bases: any[]): any {
  if (!bases.length) return object;
  const solids = bases.map(solidBase);
  const slotted = solids.some((c: any) => c.$slotLayout === true);
  // (each base in turn, as CPython's best_base: one that is no base type is refused, and a layout conflict with the
  // bases before it found, before a later base is looked at)
  if (bases[0].$final === true) notBaseType(bases[0]);
  let best = bases[0], winner = solids[0], layout = jsLayoutWith(null, bases[0]);
  for (let i = 1; i < bases.length; i++) {
    if (bases[i].$final === true) notBaseType(bases[i]);
    layout = jsLayoutWith(layout, bases[i]);
    const c = solids[i];
    if (winner.$mro.includes(c)) continue;
    if (c.$mro.includes(winner)) {
      winner = c;
      best = bases[i];
    } else if (slotted) raise(T.TypeError, "multiple bases have instance lay-out conflict");
  }
  return best;
}
// (a base whose instances carry a dict: a class without __slots__ of its own (or with __dict__ in them), or a builtin
// exception type, whose instances keep their attributes)
function givesDict(b: any): boolean {
  return b.$heap === true ? b.$noDict !== true : b.$hasDict === true || b.$mro.includes(T.BaseException);
}
// (CPython's solid_base: the nearest class along the best bases that adds an instance layout, a class with slots of
// its own, else the builtin base; the builtin exceptions share BaseException's)
function solidBase(c: any): any {
  while (c.$heap === true) {
    if (c.$slotLayout === true) return c;
    c = c.$bestBase ?? c.$bases[0] ?? object;
  }
  return c.$mro.includes(T.BaseException) ? T.BaseException : c;
}

// ------------------------------------------------------------------ exceptions

const BaseException = objectType("BaseException", [object], new Map(), "builtins");
T.BaseException = BaseException;
// An exception's fields, as CPython's C struct has them: never entries of its __dict__ (vars(e) is {}), each kept in the
// instance's own `$f_NAME`. The runtime reads and writes e.NAME, through the accessors on the class's JS prototype, which
// its subclasses' prototypes have too; a Python program goes through the class's descriptor: a member, None until set,
// which excFields makes (BaseException's args has its own getset, below)
function excFields(c: PyType, names: string[], members = true): void {
  (c as any).$excFields = true;
  for (const name of names) {
    const key = `$f_${name}`;
    Object.defineProperty(c.$ctor!.prototype, name, {
      get(this: any) { return this[key]; },
      set(this: any, v: any) { this[key] = v; },
      configurable: true,
    });
    if (!members) continue;
    const m = new PyMember(c, name, 0);
    m.key = key;
    m.noneUnset = m.field = true;
    c.$dict.set(name, m);
  }
}
excFields(BaseException, ["args", "__cause__", "__context__", "__suppress_context__"], false);
const newException = (cls: PyType, ...args: any[]) => {
  const o = new cls.$ctor!();
  o.$f_args = tuple(args);
  // Exceptions raised by the runtime are thrown right after creation, so
  // capture the stack now; `raise` re-captures at the raise site.
  captureTraceback(o);
  return o;
};
// (as CPython's BaseException_new: keywords are ignored there, for a
// subclass's __init__ that takes them; args are the positional ones)
allocator(BaseException, newException, (pos: any[]) => newException(pos[0], ...pos.slice(1)));
const baseInit = method(BaseException, "__init__", (self: any, ...args: any[]) => {
  self.$f_args = tuple(args);
  return null;
});
// (...and BaseException_init refuses them, naming the type)
baseInit.$kw = (pos: any[], names: string[], _values: any[]) => {
  if (names.length) raise(T.TypeError, `${typeName(pos[0])}() takes no keyword arguments`);
  return baseInit(...pos);
};
// (args may be a tuple subclass's instance, sys.exit's: written by its own __str__ and __repr__, as CPython's)
method(BaseException, "__str__", (self: any) => {
  const a = self.$f_args;
  return a.length === 0 ? "" : a.length === 1 ? str(a[0]) : str(a);
});
method(BaseException, "__repr__", (self: any) => {
  const a = self.$f_args;
  return a.length === 1 ? `${typeName(self)}(${repr(a[0])})` : typeName(self) + repr(a);
});
method(BaseException, "with_traceback", (self: any, tb: any) => {
  if (tb !== null) raise(T.TypeError, "__traceback__ must be a traceback or None");
  return self;
});
// (as CPython's BaseException_add_note: a str (a subclass too), into __notes__, which must be a list if present)
method(BaseException, "add_note", (self: any, ...args: any[]) => {
  if (args.length !== 1) raise(T.TypeError, `BaseException.add_note() takes exactly one argument (${args.length} given)`);
  const note = args[0];
  if (!isinstance(note, T.str)) raise(T.TypeError, `add_note() argument must be str, not ${note === null ? "None" : typeName(note)}`);
  if (self.__notes__ === undefined) self.__notes__ = [];
  else if (!isinstance(self.__notes__, T.list)) raise(T.TypeError, "Cannot add note: __notes__ is not a list");
  self.__notes__.push(note);
  return null;
});
// (BaseException's getset descriptors, as CPython's: args any iterable stored as a tuple, never deleted; __cause__
// and __context__ None or an exception, __cause__'s assignment setting __suppress_context__, a bool; the runtime's
// own writes set the same properties directly)
const noDelete = (name: string) => () => raise(T.TypeError, `${name} may not be deleted`);
getset(BaseException, "args", (o) => o.$f_args ?? tuple([]), (o, v) => void (o.$f_args = tuple(O.toArray(v))), noDelete("args"));
const excOrNone = (v: any, what: string) => {
  if (v !== null && !isinstance(v, BaseException)) raise(T.TypeError, `exception ${what} must be None or derive from BaseException`);
  return v;
};
getset(BaseException, "__cause__", (o) => o.__cause__ ?? null, (o, v) => {
  o.__cause__ = excOrNone(v, "cause");
  o.__suppress_context__ = true;
}, noDelete("__cause__"));
getset(BaseException, "__context__", (o) => o.__context__ ?? null, (o, v) => void (o.__context__ = excOrNone(v, "context")), noDelete("__context__"));
getset(BaseException, "__suppress_context__", (o) => o.__suppress_context__ ?? false, (o, v) => {
  if (typeof v !== "boolean") raise(T.TypeError, "attribute value type must be bool");
  o.__suppress_context__ = v;
}, () => raise(T.TypeError, "can't delete numeric/char attribute"));
// (always None: the runtime has no traceback objects)
getset(BaseException, "__traceback__", () => null, (_o, v) => {
  if (v !== null) raise(T.TypeError, "__traceback__ must be a traceback or None");
}, noDelete("__traceback__"));
// (its type and args, then its instance dict when it has one; a copy or an unpickled one is made again by __init__, which
// sets the fields from args, as CPython's. The values of a class's __slots__ are added to that state, whose entries
// __setstate__ sets as attributes: CPython's copy of such an exception loses them. One whose class has an __init__ of
// its own, a Python function, is made without it, as any other object is: args need not be what it takes, class
// E(Exception) with __init__(self, code, field) passing one message on, where CPython's copy raises TypeError or is
// another exception. __new__ is given args, and the state has the fields.)
const excReduce = (self: any, state: PyDict | null, args: any = self.$f_args): any => {
  const t = typeOf(self), slots = slotValues(self), bare = madeWithoutInit(self);
  if (bare || slots.length > 0) {
    const set = fieldState(self);
    // (CPython's OSError.__new__ drops the args of a class with an __init__ of its own)
    if (bare && isinstance(self, T.OSError)) dictSet(set, shadowed(t, "args") ? "$f_args" : "args", self.$f_args);
    for (const [k, v] of slots) dictSet(set, k, v);
    const all = oneState(self, excDict(self), set);
    return tuple(bare ? [getattr(hooks.importModule("copyreg"), "__newobj__"), tuple([t, ...self.$f_args]), all] : [t, args, all]);
  }
  return tuple(state === null ? [t, args] : [t, args, state]);
};
// (a class's own method: a Python function, in a staticmethod for __new__)
const pythonMethod = (t: any, name: string): any => {
  let f = t.$mro.find((c: any) => c.$dict.has(name));
  if (f?.$heap !== true) return undefined;
  f = f.$dict.get(name);
  if (f instanceof PyStaticMethod) f = f.f;
  return typeOf(f) === T.function ? f : undefined;
};
const pyLen = (d: any): number => (d == null ? 0 : d.$m.size);
const madeWithoutInit = (self: any): boolean => {
  const t = typeOf(self);
  if (pythonMethod(t, "__init__") === undefined) return false;
  // (a class's own __new__, which must take the args)
  const f = pythonMethod(t, "__new__"), s = f?.$sig, n = self.$f_args.length + 1;
  if (f === undefined) return true;
  return !!s && n >= s.args.length - (f.__defaults__?.length ?? 0) && (n <= s.args.length || s.vararg !== null) && s.kwonly.length <= pyLen(f.__kwdefaults__);
};
// (the C fields that are set, None too, other than args; one whose name the class has given to something else by its key
// here, which __setstate__ knows)
const shadowed = (t: any, name: string): boolean => t.$mro.find((c: any) => c.$dict.has(name))?.$heap === true;
const OBJECT_FIELDS = new Map([["$code", "code"], ["$value", "value"], ["$name_", "name"], ["$attr_name", "name"]]);
const fieldState = (self: any): PyDict => {
  const d = new PyDict(), t = typeOf(self);
  const own = Object.keys(Object.getOwnPropertyDescriptors(self)).filter((k) => k.startsWith("$f_") && !k.startsWith("$f___") && k !== "$f_args").map((k) => [k, k.slice(3)]);
  for (const [key, name] of [["$code", "code"], ["$value", "value"], ["$start", "start"], ["$end", "end"], ["$written", "characters_written"], ["$attr_name", "name"], ["$name_", "name"], ...own]) {
    if (self[key] === undefined) continue;
    dictSet(d, shadowed(t, name) && (key.startsWith("$f_") || OBJECT_FIELDS.has(key)) ? key : name, self[key]);
  }
  return d;
};
const slotValues = (self: any): [string, any][] => {
  if (!typeOf(self).$mro.some((c: any) => c.$slotLayout === true)) return [];
  const names: any[] = O.toArray(callObj(getattr(hooks.importModule("copyreg"), "_slotnames"), [typeOf(self)]));
  return names.map((n): [string, any] => [n, getattrOpt(self, n)]).filter(([, v]) => v !== NO_ATTR);
};
// (what is set as attributes, and the instance dict's entries: one dict, which CPython's __setstate__ takes too, unless an
// entry has the name of a field or a slot; then the two apart, and None)
const oneState = (self: any, dict: PyDict | null, set: PyDict): any => {
  const entries = dict === null ? [] : [...dict.$m].map(([k, v]): [any, any] => [dictKeyOf(dict, k), v]);
  if (entries.some(([k]) => typeof k !== "string" || dictGet(set, k) !== undefined || typeOf(self).$mro.some((c: any) => c.$heap !== true && c !== object && c.$dict.has(k)))) return tuple([dict, set, null]);
  for (const [k, v] of entries) dictSet(set, k, v);
  return set.$m.size === 0 && dict === null ? null : set;
};
const stateWith = (self: any, extra: [string, any][]): PyDict => {
  const d = new PyDict();
  const own = excDict(self);
  if (own !== null) for (const [k, v] of own.$m) dictSet(d, dictKeyOf(own, k), v);
  for (const [k, v] of extra) dictSet(d, k, v);
  return d;
};
// (the instance dict, when it has entries or a program has asked for it, as CPython's is then made)
const excDict = (self: any): PyDict | null => (hasInstanceDict(self) && (instanceDictMade(self) || attrNames(self).length > 0) ? instanceDict(self) : null);
method(BaseException, "__reduce__", (self: any) => excReduce(self, excDict(self)));
// (the state: each entry set as an attribute, so "value" or "name" reaches its field through its descriptor; None
// nothing; anything else refused)
const isPyTuple = (x: any): x is any[] => Array.isArray(x) && (x as any).$t === true;
method(BaseException, "__setstate__", (self: any, state: any) => {
  if (state === null) return null;
  if (isPyTuple(state) && (state.length === 2 || state.length === 3) && state.every((x) => x === null || x instanceof PyDict)) {
    // (the instance dict's entries and what is set as attributes apart, oneState; or a pickle of Sagebrush's before that,
    // whose first dict had the fields too: an entry of a slot's name was the dict's)
    const [dict, set] = state;
    if (dict !== null && dict.$m.size > 0) {
      const own = instanceDict(self), fields = new PyDict();
      for (const [k0, v] of dict.$m) {
        const k = dictKeyOf(dict, k0);
        dictSet(state.length === 3 || (set !== null && dictGet(set, k) !== undefined) ? own : fields, k, v);
      }
      setStateOf(self, fields);
    }
    return set === null ? null : setStateOf(self, set);
  }
  return setStateOf(self, state);
});
const setStateOf = (self: any, state: any): null => {
  if (!(state instanceof PyDict)) raise(T.TypeError, "state is not a dictionary");
  for (const [k, v] of [...state.$m]) {
    // (the key as an exact str, as PyObject_SetAttr takes a str subclass's value; any other is its TypeError)
    const key = dictKeyOf(state, k);
    const name = typeof key === "string" ? key : key instanceof StrLayout ? (key.$v as string) : raise(T.TypeError, `attribute name must be string, not '${typeName(key)}'`);
    // (a class's own __setattr__ given the key itself, a str subclass's instance too, as PyObject_SetAttr passes it;
    // the built-in store by its exact str)
    if (name === "$f_args" ? isPyTuple(v) : (/^\$f_[a-z][a-z_0-9]*$/.test(name) && name.slice(3) in self) || (OBJECT_FIELDS.has(name) && lookupType(typeOf(self), OBJECT_FIELDS.get(name)!) !== undefined)) {
      storeSlot(self, name, v);
      continue;
    }
    const own = lookupType(typeOf(self), "__setattr__");
    if (own !== undefined && own !== lookupType(T.BaseException, "__setattr__") && own !== lookupType(object, "__setattr__")) O.lookupSpecial(self, "__setattr__")(self, key, v);
    else setattr(self, name, v);
  }
  return null;
};

function exc(name: string, base: PyType, extra?: (cls: PyType) => void): PyType {
  const cls = objectType(name, [base], new Map(), "builtins");
  T[name] = cls;
  extra?.(cls);
  return cls;
}
const Exception = exc("Exception", BaseException);
exc("SystemExit", BaseException, (c) => {
  method(c, "__init__", (self: any, ...args: any[]) => {
    self.$f_args = tuple(args);
    // (called again with no arguments, it keeps the code, as CPython's SystemExit_init)
    if (args.length > 0) self.$code = args.length === 1 ? args[0] : tuple(args);
    return null;
  });
  // (its code a field of the exception, a member descriptor as CPython's, so a subclass's own `code = 0`, property or
  // descriptor is what e.code and the exit status read, #16458; deleting it sets it to None)
  const code = new PyMember(c, "code", 0);
  code.key = "$code";
  code.noneUnset = code.field = true;
  c.$dict.set("code", code);
});
exc("KeyboardInterrupt", BaseException);
exc("GeneratorExit", BaseException);
exc("StopIteration", Exception, (c) => {
  // (its value a field of the exception, as CPython's member descriptor: never an entry of the instance's __dict__,
  // so `yield from` reads the stored value whatever the instance dict says)
  method(c, "__init__", (self: any, ...args: any[]) => {
    self.$f_args = tuple(args);
    self.$value = args.length ? args[0] : null;
    return null;
  });
  // (deleting it sets it to None, as CPython's T_OBJECT member does)
  getset(c, "value", (o: any) => o.$value ?? null, (o: any, v: any) => void (o.$value = v), (o: any) => void (o.$value = null));
});
exc("StopAsyncIteration", Exception);
const ArithmeticError = exc("ArithmeticError", Exception);
exc("ZeroDivisionError", ArithmeticError);
exc("OverflowError", ArithmeticError);
exc("FloatingPointError", ArithmeticError);
const LookupError = exc("LookupError", Exception);
exc("IndexError", LookupError);
exc("KeyError", LookupError, (c) => {
  method(c, "__str__", (self: any) => (self.$f_args.length === 1 ? repr(self.$f_args[0]) : BaseException.$dict.get("__str__")(self)));
});
exc("AssertionError", Exception);
const AttributeError = exc("AttributeError", Exception);
// (CPython's name and obj members: slots kept out of the instance dict, None until set. Pickled and copied as
// before them, AttributeError and its subclasses alike (object's reduce, the state its __getstate__ gives), with the
// name added to the dict part of that state, where it was kept before; obj never pickled, as CPython's (a miss's is
// its module or object). A state's "name" or "obj" restored into the instance dict, as a pickle written before them,
// is read back from there.)
for (const k of ["name", "obj"]) {
  const slot = "$attr_" + k;
  getset(AttributeError, k,
    (o: any) => (o[slot] !== undefined ? o[slot] : Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null),
    (o: any, v: any) => void setAttrSlot(o, slot, v),
    (o: any) => {
      delete o[slot];
      if (Object.prototype.hasOwnProperty.call(o, k)) delete o[k];
    });
}
function setAttrSlot(o: any, slot: string, v: any): void {
  Object.defineProperty(o, slot, { value: v, writable: true, enumerable: false, configurable: true });
}
// (its name and args beside the instance dict's entries, never obj, as CPython's AttributeError_getstate)
const attrState = method(AttributeError, "__getstate__", (self: any) =>
  stateWith(self, [...(self.$attr_name === undefined ? [] : [["name", self.$attr_name]]), ["args", self.$f_args]] as [string, any][]));
method(AttributeError, "__reduce__", (self: any) => excReduce(self, attrState(self)));
// The error for a public name of a library Sagebrush stands in for (numpy's, matplotlib's, ...) that it doesn't
// have yet: an AttributeError named as the builtin, so a traceback reads as CPython's, whose str() adds the hint
// of its hook, $hint (where to search for what Sagebrush has), made only when it is shown: a miss that hasattr()
// catches costs what a plain one does. The `_not_yet` module makes them (modules.ts), as does the runtime for a
// module or class with a __sagebrush_missing__ hook (object.ts raiseMissing).
export const NotYetError = objectType("AttributeError", [AttributeError], new Map(), "builtins");
const notYetStr = method(NotYetError, "__str__", (self: any) => {
  const s = BaseException.$dict.get("__str__")(self);
  const h = self.$hint;
  const r = h === undefined || h === null ? "" : callObj(h, [self.$attr_name ?? null]);
  return typeof r === "string" ? s + r : s;
});
method(NotYetError, "__repr__", (self: any) => `AttributeError(${repr(notYetStr(self))})`);
// (pickled and copied as the builtin it is named for, with the message as shown, its instance dict (an attribute
// set on it, its __notes__) and its name: it unpickles as a plain AttributeError, as CPython's error for the same
// miss does; the hint's hook, kept outside the dict, not pickled)
method(NotYetError, "__reduce__", (self: any) => {
  const state = new PyDict();
  for (const k of attrNames(self)) dictSet(state, k, self[k]);
  if (self.$attr_name !== undefined) dictSet(state, "name", self.$attr_name);
  return tuple([AttributeError, tuple([notYetStr(self)]), state]);
});
// (an exception's keyword-only members, as CPython 3.10's NameError(name=) and AttributeError(name=, obj=): args set
// first, as BaseException_init sets them, then the keywords checked (a bad one refused with CPython's hint, the args
// already new), then each member set in its slot, unset when not given, never through __setattr__ or past a class
// attribute that shadows it; __init__ a slot wrapper, by its words for a wrong receiver)
function keywordMembers(c: PyType, label: string, members: [string, string][]) {
  const init = c.$mro.find((m: any) => m.$dict.has("__init__"))?.$dict.get("__init__");
  const known = members.map(([k]) => k);
  const run = (self: any, args: any[], names: string[], values: any[]) => {
    if (init !== undefined) init(self, ...args);
    else self.$f_args = tuple(args);
    for (const k of names) {
      if (!known.includes(k)) unexpectedKeyword(label, k, known);
    }
    // (a member not given is unset, CPython's NULL: read as None, left out of a pickle's state)
    for (const [k, slot] of members) {
      const i = names.indexOf(k);
      if (i < 0) delete self[slot];
      else setAttrSlot(self, slot, values[i]);
    }
    return null;
  };
  const own = method(c, "__init__", (self: any, ...args: any[]) => run(self, args, [], []));
  own.$kw = (pos: any[], names: string[], values: any[]) => run(pos[0], pos.slice(1), names, values);
  own.$slotWrapper = true;
}
keywordMembers(AttributeError, "AttributeError", [["name", "$attr_name"], ["obj", "$attr_obj"]]);
exc("BufferError", Exception);
exc("EOFError", Exception);
// (as CPython's ImportError_init: keyword-only name, path and name_from, and
// msg, the message when there is exactly one argument; str() is msg when it
// is a str. The runtime's own import errors set name the same way)
const ImportError = exc("ImportError", Exception, (c) => {
  excFields(c, ["msg", "name", "path", "name_from"]);
  const init = method(c, "__init__", (self: any, ...args: any[]) => {
    self.$f_args = tuple(args);
    self.$f_msg = args.length === 1 ? args[0] : undefined;
    self.$f_name = self.$f_path = self.$f_name_from = undefined;
    return null;
  });
  init.$kw = (pos: any[], names: string[], values: any[]) => {
    const [self, ...args] = pos;
    // (as ImportError_init: args first, as BaseException_init sets them;
    // then the keywords, a bad one refused with msg, name, path and
    // name_from as they were; then those set)
    self.$f_args = tuple(args);
    for (const k of names) if (k !== "name" && k !== "path" && k !== "name_from") unexpectedKeyword("ImportError", k, ["name", "path", "name_from"]);
    init(self, ...args);
    names.forEach((k, i) => (self[`$f_${k}`] = values[i]));
    return null;
  };
  // (name, path and name_from, where set, beside the instance dict's entries, as CPython's ImportError_getstate)
  const state = (self: any): any => {
    const extra = ["name", "path", "name_from"].filter((k) => self[`$f_${k}`] !== undefined);
    return extra.length === 0 ? excDict(self) : stateWith(self, extra.map((k) => [k, self[`$f_${k}`]]));
  };
  method(c, "__reduce__", (self: any) => excReduce(self, state(self)));
  method(c, "__str__", (self: any) => (typeof self.$f_msg === "string" ? self.$f_msg : BaseException.$dict.get("__str__")(self)));
});
exc("ModuleNotFoundError", ImportError);
exc("MemoryError", Exception);
const NameError = exc("NameError", Exception);
// (its name member, None until set, as CPython 3.10's; NameError(msg, name=...) sets it)
getset(NameError, "name", (o: any) => (o.$name_ !== undefined ? o.$name_ : null), (o: any, v: any) => void setAttrSlot(o, "$name_", v), (o: any) => void delete o.$name_);
keywordMembers(NameError, "NameError", [["name", "$name_"]]);
exc("UnboundLocalError", NameError);
// (CPython's OSError has a winerror on Windows, and nowhere else)
export const WINDOWS = typeof process !== "undefined" && process.platform === "win32";
/** The code of a file's failed open, read or write, `code` node's. Windows' C library has one errno, EACCES, for a folder opened as a
 * file, a file that may not be opened and one another program holds: open() of a folder is a PermissionError there. */
export const fileCode = (code: string): string => (WINDOWS && (code === "EISDIR" || code === "EPERM" || code === "EBUSY") ? "EACCES" : code);
const OSError = exc("OSError", Exception, (c) => excFields(c, ["errno", "strerror", "filename", "filename2", ...(WINDOWS ? ["winerror"] : [])]));
T.IOError = T.EnvironmentError = OSError;
exc("FileNotFoundError", OSError);
exc("FileExistsError", OSError);
exc("PermissionError", OSError);
exc("IsADirectoryError", OSError);
exc("NotADirectoryError", OSError);
exc("TimeoutError", OSError);
exc("BlockingIOError", OSError);
exc("ChildProcessError", OSError);
const ConnectionError = exc("ConnectionError", OSError);
exc("BrokenPipeError", ConnectionError);
exc("ConnectionAbortedError", ConnectionError);
exc("ConnectionRefusedError", ConnectionError);
exc("ConnectionResetError", ConnectionError);
exc("InterruptedError", OSError);
exc("ProcessLookupError", OSError);
// OSError(errno, strerror, ...) is the subclass its errno names, as
// CPython's OSError.__new__ (exceptions.c errnomap, Linux's numbers): only
// OSError itself, with 2 to 5 arguments (as oserror_parse_args), an int errno
const ERRNO_CLASS = new Map<number, PyType>(
  ([[11, "BlockingIOError"], [114, "BlockingIOError"], [115, "BlockingIOError"], [32, "BrokenPipeError"], [108, "BrokenPipeError"],
    [10, "ChildProcessError"], [103, "ConnectionAbortedError"], [111, "ConnectionRefusedError"], [104, "ConnectionResetError"],
    [17, "FileExistsError"], [2, "FileNotFoundError"], [21, "IsADirectoryError"], [20, "NotADirectoryError"], [4, "InterruptedError"],
    [13, "PermissionError"], [1, "PermissionError"], [3, "ProcessLookupError"], [110, "TimeoutError"]] as const).map(([n, c]) => [n, T[c]]),
);
const osInitReads = (t: any): boolean => {
  const f = lookupType(t, "__init__");
  return f !== lookupType(OSError, "__init__") && lookupType(t, "__new__") === lookupType(OSError, "__new__");
};
// (the arguments read by __new__, and __init__ then does nothing, as CPython's; but by __init__ where the class has one of
// its own and no __new__, for that __init__ to give OSError's what it likes)
const osNew = (cls: any, ...args: any[]) => {
  const e = newException(errnoClass(cls, args), ...args);
  if (osInitReads(typeOf(e))) e.$f_args = tuple([]); // (none until OSError's __init__ is called, as CPython's)
  else osFields(e, args);
  return e;
};
/** An OSError's arguments on Windows: the fourth, an int, is Windows' own error number, and the first becomes the errno that belongs
 * to it, whatever was given, as CPython's does. (The table: CPython 3.14's PC/errmap.h, PSF License; ENOTEMPTY and the last two
 * are the numbers lib/errno.py has.) */
const ERRNO_OF_WINERROR: [number, number[]][] = [
  [2, [2, 3, 15, 18, 53, 67, 161, 206]], [7, [10]], [8, [11, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202]],
  [9, [6, 114, 130]], [10, [128, 129]], [11, [89, 164, 215]], [12, [7, 8, 9, 1816]],
  [13, [5, 16, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 65, 82, 83, 108, 132, 158, 167]],
  [17, [80, 183]], [18, [17]], [20, [267]], [24, [4]], [28, [112]], [32, [109, 232]], [39, [145]], [84, [1113]], [110, [258]],
];
export const errnoOfWinerror = (w: number): number => {
  if (((w & 0xffff0000) >>> 0) === 0x80070000) w &= 0xffff;
  if (w >= 10000 && w < 12000) return [10004, 10009, 10013, 10014, 10022, 10024].includes(w) ? w - 10000 : w;
  return ERRNO_OF_WINERROR.find(([, all]) => all.includes(w))?.[0] ?? 22;
};
const withWinerror = (args: any[]): any[] =>
  WINDOWS && args.length >= 4 && args.length <= 5 && args[3] !== null && isinstance(args[3], T.int) ? [errnoOfWinerror(Number(unbox(args[3]))), ...args.slice(1)] : args;
const errnoClass = (cls: any, args: any[]): any => {
  if (cls !== OSError || args.length < 2 || args.length > 5) return cls;
  const v = unbox(withWinerror(args)[0]);
  const n = typeof v === "boolean" ? +v : typeof v === "bigint" ? (v >= 0n && v < 1024n ? Number(v) : -1) : typeof v === "number" && Number.isInteger(v) ? v : -1;
  return ERRNO_CLASS.get(n) ?? cls;
};
allocator(OSError, osNew, (pos: any[]) => osNew(pos[0], ...pos.slice(1)));
let osFields: (self: any, args: any[]) => void = () => {}; // (below, with writtenOf)
const ReferenceError = exc("ReferenceError", Exception);
void ReferenceError;
const RuntimeError = exc("RuntimeError", Exception);
exc("NotImplementedError", RuntimeError);
exc("RecursionError", RuntimeError);
exc("PythonFinalizationError", RuntimeError);
// (as CPython's: SyntaxError(msg, (filename, lineno, offset, text[,
// end_lineno, end_offset])) sets those attributes, and str() adds the
// file's base name and the line when they are known)
const SyntaxError = exc("SyntaxError", Exception, (c) => {
  excFields(c, ["msg", "filename", "lineno", "offset", "text", "end_lineno", "end_offset", "print_file_and_line"]);
  method(c, "__init__", (self: any, ...args: any[]) => {
    self.$f_args = tuple(args);
    self.$f_msg = args.length >= 1 ? args[0] : undefined;
    for (const k of ["filename", "lineno", "offset", "text", "end_lineno", "end_offset", "print_file_and_line"]) self[`$f_${k}`] = undefined;
    if (args.length === 2) {
      const info = O.toArray(args[1]);
      if (info.length !== 4 && info.length !== 6) raise(T.IndexError, "tuple index out of range");
      [self.$f_filename, self.$f_lineno, self.$f_offset, self.$f_text] = info;
      if (info.length === 6) [self.$f_end_lineno, self.$f_end_offset] = info.slice(4);
    }
    return null;
  });
  method(c, "__str__", (self: any) => {
    const msg = str(self.$f_msg ?? null);
    // (a str subclass its own characters, whatever its methods say, as CPython reads it)
    const name: any = unbox(self.$f_filename ?? null);
    const file = typeof name === "string" ? name.slice(name.lastIndexOf("/") + 1) : null;
    const line = O.isPyInt(self.$f_lineno) && typeof self.$f_lineno !== "boolean" ? str(self.$f_lineno) : null;
    if (file !== null && line !== null) return `${msg} (${file}, line ${line})`;
    if (file !== null) return `${msg} (${file})`;
    if (line !== null) return `${msg} (line ${line})`;
    return msg;
  });
});
exc("IndentationError", SyntaxError);
// (CPython 3.13+: what compile() raises for input that stopped too soon, where it allows that; IPython shows it for
//  such a notebook cell, src/compile.ts incompleteCell)
exc("_IncompleteInputError", SyntaxError);
exc("TabError", (T as any).IndentationError);
exc("SystemError", Exception);
exc("TypeError", Exception);
const ValueError = exc("ValueError", Exception);
const UnicodeError = exc("UnicodeError", ValueError);
// UnicodeEncodeError(encoding, object, start, end, reason), and Decode's
// and Translate's, as CPython's (Objects/exceptions.c): the arguments
// parsed as "UOnnU" (Decode's object any bytes-like, kept as bytes;
// Translate's without the encoding), each kept as given (a str subclass
// too), start and end C ssize_t values; the start and end attributes take
// only an int (their setters, unlike the constructor, no __index__); and
// __str__ checking the object's type, naming the character (or byte) when
// the range is one long and inside it, else "characters in position
// start-end-1" with C's ssize_t arithmetic, positions exact
{
  const SMAX = 2n ** 63n - 1n, SMIN = -(2n ** 63n);
  const ssize = (v: any): number | bigint => {
    if (typeof v === "bigint" && (v > SMAX || v < SMIN)) raise(T.OverflowError, "Python int too large to convert to C ssize_t");
    return v;
  };
  const kinds: [string, boolean, boolean][] = [["UnicodeEncodeError", true, false], ["UnicodeDecodeError", true, true], ["UnicodeTranslateError", false, false]];
  for (const [name, hasEnc, bytesObj] of kinds) {
    exc(name, UnicodeError, (c) => {
      excFields(c, ["encoding", "object", "reason"]);
      // (a field deleted: C's NULL)
      const text = (v: any): string => (v === undefined ? "<NULL>" : str(v));
      const n = hasEnc ? 5 : 4;
      const strArg = (i: number, v: any): any => (typeof unbox(v) === "string" ? v : raise(T.TypeError, `argument ${i} must be str, not ${typeName(v)}`));
      method(c, "__init__", (self: any, ...args: any[]) => {
        self.$f_args = tuple(args);
        if (args.length !== n) raise(T.TypeError, `function takes exactly ${n} arguments (${args.length} given)`);
        let i = 0;
        if (hasEnc) self.$f_encoding = strArg(1, args[i++]);
        const o = args[i++];
        if (bytesObj) {
          const b = O.bufferOf(o);
          if (b === undefined) raise(T.TypeError, `a bytes-like object is required, not '${typeName(o)}'`);
          self.$f_object = typeOf(o) === T.bytes ? o : new PyBytes(b.slice());
        } else self.$f_object = strArg(hasEnc ? 2 : 1, o);
        self.$start = ssize(O.index(args[i++]));
        self.$end = ssize(O.index(args[i++]));
        self.$f_reason = strArg(n, args[i++]);
        return null;
      });
      for (const k of ["start", "end"] as const) {
        getset(c, k, (self: any) => self[`$${k}`] ?? null, (self: any, v: any) => {
          const u = unbox(v);
          if (!O.isPyInt(u)) raise(T.TypeError, "an integer is required");
          self[`$${k}`] = ssize(typeof u === "boolean" ? +u : u);
        });
      }
      method(c, "__str__", (self: any) => {
        if (self.$f_object === undefined) return "";
        const ob = unbox(self.$f_object);
        if (bytesObj ? !(ob instanceof PyBytes && !(ob instanceof PyByteArray)) : typeof ob !== "string") raise(T.TypeError, `UnicodeError 'object' attribute must be a ${bytesObj ? "bytes" : "string"}`);
        const len = BigInt(bytesObj ? ob.n : SP.cpLen(ob));
        const start = BigInt(self.$start), end = BigInt(self.$end);
        const what = name === "UnicodeEncodeError" ? "encode" : name === "UnicodeDecodeError" ? "decode" : "translate";
        const pre = hasEnc ? `'${text(self.$f_encoding)}' codec can't ${what}` : `can't ${what}`;
        if (start >= 0n && start < len && end >= 0n && end <= len && end === start + 1n) {
          const at = Number(start);
          if (bytesObj) return `${pre} byte 0x${ob.a[at].toString(16).padStart(2, "0")} in position ${start}: ${text(self.$f_reason)}`;
          const ch = [...ob][at].codePointAt(0)!;
          const esc = ch <= 0xff ? `\\x${ch.toString(16).padStart(2, "0")}` : ch <= 0xffff ? `\\u${ch.toString(16).padStart(4, "0")}` : `\\U${ch.toString(16).padStart(8, "0")}`;
          return `${pre} character '${esc}' in position ${start}: ${text(self.$f_reason)}`;
        }
        return `${pre} ${bytesObj ? "bytes" : "characters"} in position ${start}-${BigInt.asIntN(64, end - 1n)}: ${text(self.$f_reason)}`;
      });
    });
  }
}
const Warning = exc("Warning", Exception);
for (const w of ["UserWarning", "DeprecationWarning", "PendingDeprecationWarning", "SyntaxWarning", "RuntimeWarning", "FutureWarning", "ImportWarning", "UnicodeWarning", "BytesWarning", "ResourceWarning", "EncodingWarning"]) exc(w, Warning);

// BaseExceptionGroup and ExceptionGroup, as CPython 3.14's: the message, the
// exceptions as a tuple (args keeps the sequence given), subgroup() and
// split() by an exception type, a tuple of them or a predicate, each part
// made by derive() and given the original's traceback, cause, context and a
// copy of its notes (test/exception_group_cases.py).  except* is not
// compiled yet (frontend.ts).
const BaseExceptionGroup = exc("BaseExceptionGroup", BaseException);
const ExceptionGroup = objectType("ExceptionGroup", [BaseExceptionGroup, Exception], new Map(), "builtins");
T.ExceptionGroup = ExceptionGroup;
BaseExceptionGroup.$dict.set("__doc__", "A combination of multiple unrelated exceptions.");
ExceptionGroup.$dict.set("__doc__", null);
const egNew = (cls: PyType, args: any[]) => {
  if (args.length !== 2) raise(T.TypeError, `BaseExceptionGroup.__new__() takes exactly 2 arguments (${args.length} given)`);
  const [message, seq] = args;
  if (!isinstance(message, T.str)) raise(T.TypeError, `BaseExceptionGroup.__new__() argument 1 must be str, not ${typeName(message)}`);
  // (a sequence as PySequence_Check: its type has __getitem__ and is not a dict)
  if (seq === null || isinstance(seq, T.dict) || lookupType(typeOf(seq), "__getitem__") === undefined) raise(T.TypeError, "second argument (exceptions) must be a sequence");
  const excs = tuple(O.toArray(seq));
  if (excs.length === 0) raise(T.ValueError, "second argument (exceptions) must be a non-empty sequence");
  excs.forEach((e, i) => {
    if (!isinstance(e, BaseException)) raise(T.ValueError, `Item ${i} of second argument (exceptions) is not an exception`);
  });
  const nestsBase = excs.some((e) => !isinstance(e, Exception));
  if (cls === BaseExceptionGroup) {
    if (!nestsBase) cls = ExceptionGroup;
  } else if (cls === ExceptionGroup) {
    if (nestsBase) raise(T.TypeError, "Cannot nest BaseExceptions in an ExceptionGroup");
  } else if (nestsBase && cls.$mro.includes(Exception)) raise(T.TypeError, `Cannot nest BaseExceptions in '${cls.$name}'`);
  const o = newException(cls, message, seq);
  o.$egMessage = message;
  o.$egExcs = excs;
  o.$egSeq = seq;
  return o;
};
// (keywords are ignored here, as CPython's BaseExceptionGroup_new: only the positional arguments count)
allocator(BaseExceptionGroup, (cls: any, ...args: any[]) => egNew(cls, args), (pos: any[]) => egNew(pos[0], pos.slice(1)));
method(BaseExceptionGroup, "__init__", (self: any, ...args: any[]) => baseInit(self, ...args));
BaseExceptionGroup.$dict.get("__init__").$kw = (pos: any[], names: string[], _values: any[]) => {
  if (names.length) raise(T.TypeError, `${typeName(pos[0])}() takes no keyword arguments`);
  return baseInit(...pos);
};
const readonly = () => raise(T.AttributeError, "readonly attribute");
getset(BaseExceptionGroup, "message", (o) => o.$egMessage, readonly, readonly);
getset(BaseExceptionGroup, "exceptions", (o) => o.$egExcs, readonly, readonly);
method(BaseExceptionGroup, "__str__", (self: any) => {
  const n = self.$egExcs.length;
  return `${str(self.$egMessage)} (${n} sub-exception${n > 1 ? "s" : ""})`;
});
method(BaseExceptionGroup, "__repr__", (self: any) => {
  const seq = self.$egSeq;
  return `${typeName(self)}(${repr(self.$egMessage)}, ${isinstance(seq, T.list) ? repr([...self.$egExcs]) : repr(seq)})`;
});
method(BaseExceptionGroup, "derive", (self: any, excs: any) => callObj(BaseExceptionGroup, [self.$egMessage, excs]));
// (the condition of subgroup() and split(): a predicate on each exception,
// groups included, or the exception types it must be an instance of)
const egMatcher = (cond: any): ((e: any) => boolean) => {
  const isExcType = (c: any) => isType(c) && c.$mro.includes(BaseException);
  if (isExcType(cond)) return (e) => isinstance(e, cond);
  if (isinstance(cond, T.tuple) && [...cond].every(isExcType)) return (e) => [...cond].some((c) => isinstance(e, c));
  if (isCallable(cond) && !isType(cond)) return (e) => O.truth(callObj(cond, [e]));
  return raise(T.TypeError, "expected an exception type, a tuple of exception types, or a callable (other than a class)");
};
// (a group of some of orig's exceptions, made by orig's derive(), with orig's
// traceback, cause, context and a copy of its notes; None if there are none.
// Setting the cause also sets __suppress_context__, as PyException_SetCause
// does, and the notes are copied when they are a sequence as PySequence_Check
// has it: a str's are its characters, a dict's are not copied)
const egSubset = (orig: any, excs: any[]) => {
  if (excs.length === 0) return null;
  const derive = getattr(orig, "derive");
  const g = callObj(derive, [excs]);
  if (!isinstance(g, BaseExceptionGroup)) raise(T.TypeError, "derive must return an instance of BaseExceptionGroup");
  for (const k of ["__traceback__", "__context__", "__cause__"]) setattr(g, k, getattr(orig, k));
  setattr(g, "__suppress_context__", true);
  const notes = getattr(orig, "__notes__", null);
  if (notes !== null && !isinstance(notes, T.dict) && lookupType(typeOf(notes), "__getitem__") !== undefined) setattr(g, "__notes__", O.toArray(notes).slice());
  return g;
};
const egSplit = (exc: any, match: (e: any) => boolean, withRest: boolean): [any, any] => {
  if (match(exc)) return [exc, null];
  if (!isinstance(exc, BaseExceptionGroup)) return [null, withRest ? exc : null];
  const matched: any[] = [];
  const rest: any[] = [];
  for (const e of exc.$egExcs) {
    const [m, r] = egSplit(e, match, withRest);
    if (m !== null) matched.push(m);
    if (r !== null) rest.push(r);
  }
  return [egSubset(exc, matched), withRest ? egSubset(exc, rest) : null];
};
method(BaseExceptionGroup, "subgroup", (self: any, cond: any) => egSplit(self, egMatcher(cond), false)[0]);
method(BaseExceptionGroup, "split", (self: any, cond: any) => tuple(egSplit(self, egMatcher(cond), true)));

// ------------------------------------------------------------------ numbers

const isInt = Number.isInteger;

// A str as int(), float() and complex() read it, CPython's
// _PyUnicode_TransformDecimalAndSpaceToASCII: each non-ASCII Unicode decimal
// digit (Nd) its ASCII digit, each non-ASCII whitespace character
// (str.isspace) a space; at the first other non-ASCII character a "?", where
// the text ends, as CPython's (no literal has a "?"; complex()'s underscore
// check sees what is before it, CORR follow-up of fbb39db5).
// (Then only ASCII whitespace is stripped, as CPython's Py_ISSPACE: not
// \x1c-\x1f, nor U+FEFF.)
const NON_ASCII_SPACE = /[\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
// (Unicode 16's decimal digits, CPython 3.14's: the engine's, but for those
// a later Unicode added, Unicode 17's U+11DE0..U+11DE9. Supplement the
// blocks absent from hosts with Unicode 15.1.)
const ND = /^(?![\u{11DE0}-\u{11DE9}])\p{Nd}$/u;
const isDecimal = (c: string) => ND.test(c) || DECIMAL_SUPPLEMENT.test(c);
const ndValues = new Map<number, number>();
// (a digit's value is its place in its block: Unicode's decimal digits come
// in runs of whole sets of ten, 0 to 9)
export function ndValue(ch: string): number {
  if (!isDecimal(ch)) return -1;
  const c = ch.codePointAt(0)!;
  let v = ndValues.get(c);
  if (v === undefined) {
    let z = c;
    while (isDecimal(String.fromCodePoint(z - 1))) z--;
    v = (c - z) % 10;
    ndValues.set(c, v);
  }
  return v;
}
export function asciiNumeral(s: string): string {
  if (!/[^\x00-\x7f]/.test(s)) return s;
  let out = "", n = 0;
  for (const ch of s) {
    if ((++n & 65535) === 0) O.pollInterrupt();
    if (ch.charCodeAt(0) < 128) out += ch;
    else if (NON_ASCII_SPACE.test(ch)) out += " ";
    else {
      const d = ndValue(ch);
      if (d < 0) return out + "?";
      out += String.fromCharCode(48 + d);
    }
  }
  return out;
}
export const stripAscii = (s: string): string => s.replace(/^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g, "");

// int() from text (plan-int-digit-oom r4): one pass over the input as it is,
// a str or a bytes-like view, that checks CPython's grammar, counts the
// digits and notes the quotes, with no copy of the text; then the configured
// digit limit, then memory admission (every base); and only then the digits
// the conversion needs, made once.  A copy made before admission was as
// large as the input: int() of a 40,000,000-digit string held it twice and
// could exhaust a small heap before refusing (int-digit-limits, Oct 25).
type IntText = string | Uint8Array;
const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13);
// the character at i as asciiNumeral maps it: [code, its width in units];
// a non-ASCII Unicode digit is 48 + its value, a non-ASCII space 32, any
// other non-ASCII character 63 ("?": never in a literal); bytes are only
// ASCII
function mappedAt(t: IntText, i: number): [number, number] {
  if (typeof t !== "string") {
    const c = t[i];
    return [c < 128 ? c : 63, 1];
  }
  const c = t.charCodeAt(i);
  if (c < 128) return [c, 1];
  const cp = t.codePointAt(i)!;
  const w = cp > 0xffff ? 2 : 1;
  const ch = t.slice(i, i + w);
  if (NON_ASCII_SPACE.test(ch)) return [32, w];
  const d = ndValue(ch);
  return [d < 0 ? 63 : 48 + d, w];
}
const digitOf = (c: number) => (c >= 48 && c <= 57 ? c - 48 : c >= 97 && c <= 122 ? c - 87 : c >= 65 && c <= 90 ? c - 55 : -1);
interface IntScan {
  ok: boolean;
  neg: boolean;
  base: number;
  digits: number; // (without the underscores)
  start: number; // the body, in units: after the sign, prefix and an underscore after it
  end: number;
  plain: boolean; // the body is only ASCII digits and letters: a slice of the input is the digits
  single: boolean; // the whole input has a ' / a " (for the error's quotes)
  double: boolean;
}
const POLL = 65536;
function scanInt(t: IntText, base: number): IntScan {
  const n = t.length, given = base;
  const r: IntScan = { ok: false, neg: false, base, digits: 0, start: 0, end: 0, plain: true, single: false, double: false };
  // (Stop tested every POLL characters inspected, counted across all the
  // passes, leading, trailing and body: never by a position, which the
  // trailing pass counts from the other end, the hardening review PR134-INTR-1)
  let work = 0;
  // Signed hex coefficient lists from the engine: validate a plain
  // token in one pass. Stay within a polling interval, accounting
  // for the scan even on a miss. intOfScan still admits the digits.
  if (base === 16 && typeof t === "string" && n < POLL) {
    if (/^-?[0-9a-fA-F]+$/.test(t)) {
      r.ok = true;
      r.neg = t[0] === "-";
      r.start = r.neg ? 1 : 0;
      r.end = n;
      r.digits = n - r.start;
      return r;
    }
    work = n;
  }
  const poll = () => {
    if (++work >= POLL) {
      work = 0;
      O.pollInterrupt();
    }
  };
  const quote = (c: number) => {
    if (c === 39) r.single = true;
    else if (c === 34) r.double = true;
  };
  // (the rest of an invalid str: only its quotes, for the error, still
  // polled; bytes' error takes its quotes from its first 200 bytes)
  const fail = (i: number): IntScan => {
    if (typeof t !== "string") return r;
    for (; i < n; i++) {
      poll();
      const c = typeof t === "string" ? t.charCodeAt(i) : t[i];
      quote(c);
    }
    return r;
  };
  // the trimmed bounds: ASCII whitespace, and what maps to a space
  let lo = 0, hi = n;
  while (lo < hi) {
    poll();
    const [c, w] = mappedAt(t, lo);
    if (!isSpace(c)) break;
    lo += w;
  }
  while (hi > lo) {
    poll();
    const last = typeof t === "string" && hi - 2 >= lo && t.charCodeAt(hi - 1) >= 0xdc00 && t.charCodeAt(hi - 1) <= 0xdfff && t.charCodeAt(hi - 2) >= 0xd800 && t.charCodeAt(hi - 2) <= 0xdbff ? hi - 2 : hi - 1;
    const [c] = mappedAt(t, last);
    if (!isSpace(c)) break;
    hi = last;
  }
  let i = lo;
  const at = (k: number) => (k < hi ? mappedAt(t, k) : ([-1, 0] as [number, number]));
  let [c, w] = at(i);
  if (c === 43 || c === 45) {
    r.neg = c === 45;
    quote(c);
    i += w;
    [c, w] = at(i);
  }
  // a prefix: 0x 0o 0b in either case, choosing the base (0) or matching it
  let prefixed = false;
  if (c === 48) {
    const [c2, w2] = at(i + w);
    const p = c2 === 120 || c2 === 88 ? 16 : c2 === 111 || c2 === 79 ? 8 : c2 === 98 || c2 === 66 ? 2 : 0;
    if (p !== 0 && (base === 0 || base === p)) {
      r.base = base = p;
      prefixed = true;
      i += w + w2;
      [c, w] = at(i);
      // (an underscore may follow a base prefix, as in 0x_1f: not start a number)
      if (c === 95) {
        i += w;
        [c, w] = at(i);
      }
    }
  }
  if (base === 0) r.base = base = 10;
  const zeroRule = !prefixed && given === 0;
  r.start = i;
  // the body: [0-9a-zA-Z]+(_[0-9a-zA-Z]+)*, each a digit of the base
  let prevUnderscore = true, allZero = true, any = false;
  for (; i < hi; ) {
    poll();
    [c, w] = mappedAt(t, i);
    quote(c);
    if (c === 95) {
      if (prevUnderscore) return fail(i + w);
      prevUnderscore = true;
      r.plain = false;
      i += w;
      continue;
    }
    const d = digitOf(c);
    if (d < 0 || d >= base) return fail(i + w);
    if (w !== 1 || (typeof t === "string" && t.charCodeAt(i) >= 128)) r.plain = false;
    if (d !== 0) allZero = false;
    any = true;
    prevUnderscore = false;
    r.digits++;
    i += w;
  }
  if (!any || prevUnderscore) return fail(hi);
  // (base 0: a leading 0 only in a zero: 0_0 and 00 are 0, 01 and 00_1 invalid)
  if (zeroRule && !allZero && mappedAt(t, r.start)[0] === 48) return fail(hi);
  r.end = hi;
  r.ok = true;
  return r;
}

// The digits of a scanned literal as the conversion takes them: ASCII, no
// underscores (either case: BigInt and parseInt read both).  A slice of the
// input where it is that already (V8 shares a str slice's characters);
// otherwise made in pieces, after admission, which counts them.
function digitsOf(t: IntText, r: IntScan): string {
  if (r.plain) {
    if (typeof t === "string") return t.slice(r.start, r.end);
    return Buffer.from(t.buffer, t.byteOffset + r.start, r.end - r.start).toString("latin1");
  }
  const pieces: string[] = [];
  let piece = "";
  for (let i = r.start; i < r.end; ) {
    const [c, w] = mappedAt(t, i);
    if (c !== 95) piece += String.fromCharCode(c);
    i += w;
    if (piece.length >= POLL) {
      pieces.push(piece);
      piece = "";
      O.pollInterrupt();
    }
  }
  pieces.push(piece);
  return pieces.join("");
}

// The int of a valid scanned literal: the configured digit limit (CPython's,
// every base but the powers of 2), then memory admission (every base: the
// digits, the value and its powers of the base, before any is made), then
// the digits and the value.
function intOfScan(t: IntText, r: IntScan): number | bigint {
  const base = r.base, pow2 = (base & (base - 1)) === 0;
  const m = intDigits.max;
  if (m > 0 && !pow2 && r.digits > m)
    raise(T.ValueError, `Exceeds the limit (${m} digits) for integer string conversion: value has ${r.digits} digits; use sys.set_int_max_str_digits() to increase the limit`);
  admitDigits(r.digits, (r.digits * Math.log2(base)) / 8);
  const d = digitsOf(t, r);
  // (bases 2, 8 and 16 natively, in linear time; the others, 4 and 32 too,
  // by halves, with Stop tested between the pieces)
  const v = base === 16 || base === 8 || base === 2 ? BigInt((base === 16 ? "0x" : base === 8 ? "0o" : "0b") + d) : parseDigits(d, base);
  return O.normBig(r.neg ? -v : v);
}

// int(x, base) of a str or a bytes-like view; an invalid literal's error
// shows it cut at 200 code points, as CPython's %.200R: a str with the
// quotes the scan saw in the whole of it; bytes-like in b'' form, from its
// first 200 bytes, as CPython's
function intFromText(x: IntText, base: number): number | bigint {
  const r = scanInt(x, base);
  if (r.ok) return intOfScan(x, r);
  const op = typeof x === "string" ? strReprPrefix(x, 200, r.single, r.double) : bytesReprPrefix(x, 200);
  return raise(T.ValueError, `invalid literal for int() with base ${base}: ${op}`);
}

export function intCall(x: any = undefined, base: any = undefined): any {
  if (base !== undefined) {
    // (CPython's order: the value's presence, the base, then the value's type)
    if (x === undefined) raise(T.TypeError, "int() missing string argument");
    const b = Number(O.index(base));
    if (b !== 0 && (b < 2 || b > 36)) raise(T.ValueError, "int() base must be >= 2 and <= 36, or 0");
    if (x instanceof StrLayout) x = x.$v;
    if (typeof x !== "string" && !(x instanceof PyBytes)) raise(T.TypeError, "int() can't convert non-string with explicit base");
    return intFromText(typeof x === "string" ? x : x.a.subarray(0, x.n), b);
  }
  if (x === undefined) return 0;
  if (typeof x === "number") {
    if (isInt(x)) return Number.isSafeInteger(x) ? x + 0 : O.normBig(BigInt(x));
    if (x !== x) raise(T.ValueError, "cannot convert float NaN to integer");
    if (!Number.isFinite(x)) raise(T.OverflowError, "cannot convert float infinity to integer");
    const t = Math.trunc(x);
    return Number.isSafeInteger(t) ? t + 0 : O.normBig(BigInt(t));
  }
  if (typeof x === "bigint") return x;
  if (typeof x === "boolean") return +x;
  if (x instanceof FloatBox) return intCall(x.v === 0 ? 0 : x.v);
  // (a bytes or bytearray subclass's own __int__ or __index__ goes first, below)
  if (typeof x === "string" || (x instanceof PyBytes && lookupType(typeOf(x), "__int__") === undefined && lookupType(typeOf(x), "__index__") === undefined)) return intCall(x, 10);
  for (const name of ["__int__", "__index__"]) if (lookupType(typeOf(x), name) !== undefined) return O.intResult(name, O.lookupSpecial(x, name)(x));
  // (a str subclass's text, then a buffer, read in place and held while it is; the error shows its bytes as bytes, as
  // CPython's)
  if (x instanceof StrLayout) return intCall(x, 10);
  const got = O.takeOrNone(x);
  if (got !== undefined) {
    try {
      return intFromText(got[0], 10);
    } finally {
      got[1]();
    }
  }
  if (x instanceof StrLayout) return intCall(x.$v, 10);
  raise(T.TypeError, `int() argument must be a string, a bytes-like object or a real number, not '${typeName(x)}'`);
}
const int = builtinType("int", [object], intCall);
int.$kw = (pos, names, values) => intCall(...bindArgs("int", sig(["x", "base"], { posonly: 1 }), pos, names, values));
const absBig = (x: any): bigint => {
  const b = BigInt(x);
  return b < 0n ? -b : b;
};
// (in hexadecimal: a binary string of a 2^29-bit integer exceeds V8's
// string length, so 2^(10^9) had no bit_length)
method(int, "bit_length", (x: any) => {
  if (!O.truth(x)) return 0;
  const h = absBig(x).toString(16);
  return (h.length - 1) * 4 + (32 - Math.clz32(parseInt(h[0], 16)));
});
method(int, "bit_count", (x: any) => [...absBig(x).toString(2)].filter((c) => c === "1").length);
// (an exact int, for a bool or an int subclass instance too, as CPython's)
const exactInt = (x: any) => {
  const v = unbox(x);
  return typeof v === "boolean" ? +v : v;
};
method(int, "conjugate", exactInt);
method(int, "__index__", exactInt);
method(int, "__trunc__", exactInt);
method(int, "__floor__", exactInt);
method(int, "__ceil__", exactInt);
// (pickling a subclass instance keeps its value: an int/float/str/bytes/tuple
// subclass, a Sage RealNumber among them, was pickled without it)
method(int, "__getnewargs__", (x: any) => tuple([unbox(x)]));
method(int, "__int__", exactInt);
method(int, "__float__", (x: any) => O.mkfloat(O.fv(x)!));
method(int, "__repr__", (x: any) => repr(unbox(x)));
method(int, "__hash__", (x: any) => O.hashExact(unbox(x)));
method(int, "__format__", formatNative);
method(int, "is_integer", () => true);
method(int, "as_integer_ratio", (x: any) => tuple([exactInt(x), 1]));
// (to_bytes and from_bytes: byteorder a str, "little" or "big", as
// CPython's argument clinic and int_to_bytes_impl check it)
// (in the order CPython's argument clinic and then the method's body check
// them: byteorder's type, signed's truth, once, then byteorder's value;
// the correctness review's CORR-E6D-2)
const byteorderStr = (fn: string, byteorder: any): string => {
  if (typeof byteorder !== "string" && !isinstance(byteorder, T.str)) raise(T.TypeError, `${fn}() argument 'byteorder' must be str, not ${typeName(byteorder)}`);
  return unbox(byteorder);
};
const littleEndian = (b: string): boolean => {
  if (b === "little") return true;
  if (b !== "big") raise(T.ValueError, "byteorder must be either 'little' or 'big'");
  return false;
};
// (n's bit length, n >= 0, from its hex digits)
const hexBits = (hex: string) => (hex === "0" ? 0 : 4 * (hex.length - 1) + (32 - Math.clz32(parseInt(hex[0], 16))));
// int.to_bytes(length=1, byteorder="big", *, signed=False) as CPython's
// int_to_bytes_impl: length an index-sized count, the byte order checked,
// then the length's sign, then the value against the length; linear, the
// bytes read from the value's hex digits (a byte at a time took 23 s for
// 415 KB)
method(int, "to_bytes", (x: any, length: any = 1, byteorder: any = "big", signed: any = false) => {
  const k = O.index(length);
  if (typeof k === "bigint" && (k > 9223372036854775807n || k < -9223372036854775808n)) raise(T.OverflowError, "Python int too large to convert to C ssize_t");
  const order = byteorderStr("to_bytes", byteorder);
  const isSigned = O.truth(signed);
  const little = littleEndian(order);
  const n = Number(k);
  if (n < 0) raise(T.ValueError, "length argument must be non-negative");
  const v = BigInt(x);
  if (v < 0n && !isSigned) raise(T.OverflowError, "can't convert negative int to unsigned");
  // (the digits of the value's magnitude only, never of the padding: a
  // negative value's two's complement in 8n bits is ~(-v - 1), which must
  // fit in 8n - 1 bits; the hardening review's limits finding on 6ce60e6b)
  const neg = v < 0n;
  const hex = (neg ? -v - 1n : v).toString(16);
  const bits = hexBits(hex);
  if (bits > 8 * n - (isSigned ? 1 : 0) && !(n === 0 && v === 0n)) raise(T.OverflowError, "int too big to convert");
  let a: Uint8Array;
  try {
    a = new Uint8Array(n);
  } catch (e) {
    if (e instanceof RangeError) raise(T.MemoryError);
    throw e;
  }
  // (the value's bytes at the end, big-endian, the rest padding: 0, or
  // 0xff for a negative value, whose bytes are those of -v - 1 inverted)
  if (neg) a.fill(255);
  const nb = hex === "0" ? 0 : (hex.length + 1) >> 1, odd = hex.length & 1;
  for (let i = 0; i < nb; i++) {
    if ((i & 65535) === 65535) O.pollInterrupt();
    const j = 2 * i - odd;
    const d = j < 0 ? parseInt(hex[0], 16) : parseInt(hex.slice(j, j + 2), 16);
    a[n - nb + i] = neg ? 255 - d : d;
  }
  if (little) a.reverse();
  return new PyBytes(a);
}, sig(["self", "length", "byteorder"], { kwonly: ["signed"] }));
// (the int itself, a plain one: a bool's 0 or 1, a subclass's value; a
// big int as it is, which + cannot convert)
const plainInt = (x: any) => {
  const v = typeof x === "object" && x !== null ? x.valueOf() : x;
  return typeof v === "bigint" ? v : +v;
};
getset(int, "real", plainInt);
getset(int, "imag", () => 0);
getset(int, "numerator", plainInt);
getset(int, "denominator", () => 1);

function parseFloatLiteral(s: string): number | undefined {
  const t = stripAscii(asciiNumeral(s)).toLowerCase().replace(/(?<=\d)_(?=\d)/g, "");
  if (/^[+-]?(inf|infinity)$/.test(t)) return t[0] === "-" ? -Infinity : Infinity;
  if (/^[+-]?nan$/.test(t)) return NaN;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(t)) return undefined;
  return parseFloat(t);
}
export function floatCall(x: any = 0): any {
  if (typeof x === "string") {
    const v = parseFloatLiteral(x);
    if (v === undefined) raise(T.ValueError, `could not convert string to float: ${repr(x)}`);
    // Each parsed NaN has its own identity, even for the canonical bit pattern.
    if (v !== v) return O.floatFromBits(stripAscii(asciiNumeral(x)).startsWith("-") ? 0xfff8000000000000n : 0x7ff8000000000000n);
    return O.mkfloat(v);
  }
  // (as CPython's PyNumber_Float: an int or float as it is; else __float__,
  // its result checked, which an int or float subclass may override; else
  // __index__)
  if (x instanceof FloatBox) return x;
  if (typeof x === "number" || typeof x === "bigint" || typeof x === "boolean") return O.mkfloat(O.fv(x)!);
  if (lookupType(typeOf(x), "__float__") !== undefined) return floatHook(x);
  const v = floatCallSafe(x) ?? O.fv(x);
  if (v !== undefined) return O.mkfloat(v);
  if (x instanceof StrLayout) return floatCall(x.$v);
  // (a bytes or bytearray, a subclass's too, as it is; else a buffer, a Python class's __buffer__ too, as CPython's
  // PyObject_GetBuffer: one that cannot give it is no buffer, the TypeError below)
  const got: [Uint8Array, () => void] | undefined =
    x instanceof PyBytes ? [x.a.subarray(0, x.n), NO_RELEASE] : pyExporter(x) && O.ndarrayBytes.of?.(x, true) !== undefined ? undefined : O.takeOrNone(x);
  if (got !== undefined) {
    try {
      const text = Buffer.from(got[0].buffer, got[0].byteOffset, got[0].length).toString("latin1");
      const literal = /[^\x00-\x7f]/.test(text) ? undefined : parseFloatLiteral(text);
      if (literal === undefined) raise(T.ValueError, `could not convert string to float: ${repr(x)}`);
      return literal !== literal ? floatCall(text) : O.mkfloat(literal);
    } finally {
      got[1]();
    }
  }
  raise(T.TypeError, `float() argument must be a string or a real number, not '${typeName(x)}'`);
}
const float = builtinType("float", [object], floatCall);
bindClass(FloatBox, float);
// float.from_number(x), as CPython 3.14's: a real number only (no str), as PyFloat_AsDouble takes it (a float
// subclass's value, an int subclass's __float__, else __index__); an int past a double's range OverflowError; a
// subclass called with the float
// (an int's conversion to a double past its range: an exact int, or an int subclass through int's own __float__, as
// PyLong_AsDouble raises; a subclass's own __float__ returning infinity is its value)
export function intDoubleOverflow(x: any, v: number): void {
  if (Number.isFinite(v)) return;
  const n = x;
  if (isinstance(n, T.int) && !isinstance(n, float) && lookupType(typeOf(n), "__float__") === lookupType(T.int, "__float__"))
    raise(T.OverflowError, "int too large to convert to float");
}
// (a from_number classmethod: one positional argument, as CPython's METH_O, in its words)
export function fromNumberMethod(owner: string, f: (cls: any, x: any) => any): PyClassMethod {
  const fn = pyfn((cls: any, ...args: any[]) => {
    if (args.length !== 1) raise(T.TypeError, `${owner}.from_number() takes exactly one argument (${args.length} given)`);
    return f(cls, args[0]);
  }, "from_number");
  (fn as any).$kw = (pos: any[], names: string[], _values: any[]) => {
    if (names.length) raise(T.TypeError, `${owner}.from_number() takes no keyword arguments`);
    return fn(...pos);
  };
  return new PyClassMethod(fn);
}
float.$dict.set("from_number", fromNumberMethod("float", (cls: any, x: any) => {
  // An exact float passes through. A conversion via a double, including
  // a __float__ hook, produces a fresh float with the same NaN bits.
  if (cls === float && typeOf(x) === float) return x;
  const value = asDoubleBits(x);
  if (value === undefined) raise(T.TypeError, `must be real number, not ${typeName(x)}`);
  const v = O.fv(value)!;
  intDoubleOverflow(x, v);
  const r = v !== v ? O.floatFromBits(O.floatBits(value, v)) : O.mkfloat(v);
  return cls === float ? r : callObj(cls, [r]);
}));
method(float, "is_integer", (x: any) => isInt(O.fv(x)!));
method(float, "conjugate", (x: any) => x);
method(float, "__float__", (x: any) => {
  // (a subclass's value as a float, a NaN's bits kept)
  if (typeof x === "number" || x instanceof FloatBox) return x;
  const v = O.fv(x)!;
  return v !== v ? O.floatFromBits(O.floatBits(x, v)) : O.mkfloat(v);
});
// Keep the receiver so __float__ can distinguish a subclass from its exact float value.
(float.$dict.get("__float__") as any).$keepArgs = true;
method(float, "__getnewargs__", (x: any) => tuple([O.mkfloat(O.fv(unbox(x))!)]));
method(float, "__int__", (x: any) => intCall(x));
method(float, "__trunc__", (x: any) => intCall(x));
method(float, "__floor__", (x: any) => intCall(Math.floor(O.fv(x)!)));
method(float, "__ceil__", (x: any) => intCall(Math.ceil(O.fv(x)!)));
method(float, "__repr__", (x: any) => floatRepr(O.fv(x)!));
method(float, "__hash__", (x: any) => O.hashExact(unbox(x))); // (a subclass's __hash__ calling float.__hash__(self) recursed)
method(float, "__format__", formatNative);
method(float, "as_integer_ratio", (x: any) => {
  let v = O.fv(x)!;
  if (!Number.isFinite(v)) raise(v !== v ? T.ValueError : T.OverflowError, `cannot convert ${v !== v ? "NaN" : "Infinity"} to integer ratio`);
  let d = 1n;
  while (!isInt(v)) {
    v *= 2;
    d *= 2n;
  }
  let n = BigInt(v);
  while (d > 1n && n % 2n === 0n) {
    n /= 2n;
    d /= 2n;
  }
  return tuple([O.normBig(n), O.normBig(d)]);
});
getset(float, "real", (x) => x);
getset(float, "imag", () => new FloatBox(0));
// (CPython's: the sign, 0x, the leading digit (0 only for zero and subnormals), all 13
// digits of the fraction, and the binary exponent: 0x1.0000000000000p+0)
method(float, "hex", (x: any) => {
  const v = O.fv(x)!;
  if (v !== v) return "nan";
  if (!Number.isFinite(v)) return v < 0 ? "-inf" : "inf";
  const sign = v < 0 || Object.is(v, -0) ? "-" : "";
  if (v === 0) return sign + "0x0.0p+0";
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, v);
  const bits = dv.getBigUint64(0), biased = Number((bits >> 52n) & 0x7ffn);
  const e = biased ? biased - 1023 : -1022;
  return `${sign}0x${biased ? 1 : 0}.${(bits & ((1n << 52n) - 1n)).toString(16).padStart(13, "0")}p${e < 0 ? "-" : "+"}${Math.abs(e)}`;
});
function floatFromHex(s: string): any {
  const bad = () => raise(T.ValueError, "invalid hexadecimal floating-point string");
  if (/[\ud800-\udfff]/u.test(s)) encode(s, "utf-8");
  const t = stripAscii(s);
  const special = /^([+-]?)(inf|infinity|nan)$/i.exec(t);
  if (special) {
    if (special[2].toLowerCase() !== "nan") return special[1] === "-" ? -Infinity : Infinity;
    // (-nan keeps its sign bit, as CPython's)
    return O.floatFromBits(special[1] === "-" ? 0xfff8000000000000n : 0x7ff8000000000000n);
  }
  const m = /^([+-]?)(?:0x)?([0-9a-f]*)(?:\.([0-9a-f]*))?(?:p([+-]?\d+))?/i.exec(t);
  const end = m![0].length;
  // (a 'p' with no exponent digits is malformed; text after a whole exponent is checked last, after overflow,
  // as CPython's float_fromhex)
  if (!(m![2] + (m![3] ?? "")) || (m![4] === undefined && /^[pP]/.test(t[end] ?? ""))) return bad();
  const finish = (v: number) => end === t.length ? O.mkfloat(v) : bad();
  const neg = m![1] === "-", frac = m![3] ?? "";
  // the value is N 2^adj exactly; rounded to the nearest double, ties to even
  admitHeap(6 * end, "converting a hexadecimal float");
  const N = BigInt("0x" + m![2] + frac);
  const adj = BigInt(m![4] ?? 0) - 4n * BigInt(frac.length);
  if (N === 0n) return finish(neg ? -0 : 0);
  const e = BigInt(N.toString(2).length - 1) + adj; // 2^e <= value < 2^(e+1)
  const big = () => raise(T.OverflowError, "hexadecimal value too large to represent as a float");
  if (e > 1023n) big();
  if (e < -1076n) return finish(neg ? -0 : 0);
  const lsb = (e > -1022n ? e : -1022n) - 52n, shift = lsb - adj;
  let q: bigint;
  if (shift > 0n) {
    q = N >> shift;
    const rem = N - (q << shift), half = 1n << (shift - 1n);
    if (rem > half || (rem === half && (q & 1n))) q += 1n;
  } else q = N << -shift;
  const v = Number(q) * 2 ** Number(lsb);
  if (v === Infinity) big();
  return finish(neg ? -v : v);
}
const fromHex = pyfn((c: any, ...args: any[]) => {
  if (args.length !== 1) raise(T.TypeError, `float.fromhex() takes exactly one argument (${args.length} given)`);
  let s = args[0];
  if (s instanceof StrLayout) s = s.$v; // (a str subclass)
  if (typeof s !== "string") raise(T.TypeError, `bad argument type for built-in operation`);
  const f = floatFromHex(s);
  return c === float ? f : callObj(c, [f]);
}, "fromhex");
(fromHex as any).$kw = () => raise(T.TypeError, "float.fromhex() takes no keyword arguments");
float.$dict.set("fromhex", new PyClassMethod(fromHex));

builtinType("bool", [int], (x: any = false) => O.truth(x));
method(T.bool, "__repr__", (x: any) => (x ? "True" : "False"));

// ------------------------------------------------------------------ str

const S = builtinType("str", [object], (x: any = "", encoding: any = undefined, errors: any = undefined) => {
  // (an encoding or errors: each a str, then the object decoded, which must
  // be bytes-like, as CPython's unicode_new and PyUnicode_FromEncodedObject;
  // the correctness review A11)
  if (encoding !== undefined || errors !== undefined) {
    const strOf = (v: any, n: string): string => {
      const u = unbox(v);
      return typeof u === "string" ? u : raise(T.TypeError, `str() argument '${n}' must be str, not ${typeName(v)}`);
    };
    const enc = encoding === undefined ? "utf-8" : strOf(encoding, "encoding");
    const err = errors === undefined ? "strict" : strOf(errors, "errors");
    // (a bytes as it is, a bytearray subclass's by its own __buffer__)
    if (x instanceof PyBytes && !(x instanceof PyByteArray && pyExporter(x))) return decode(x, enc, err);
    if (typeof unbox(x) === "string") raise(T.TypeError, "decoding str is not supported");
    const got = O.takeOrNone(x) ?? raise(T.TypeError, `decoding to str: need a bytes-like object, ${typeName(x)} found`);
    try {
      return decode(new PyBytes(got[0].slice()), enc, err);
    } finally {
      got[1]();
    }
  }
  // (a __str__ returning a str subclass instance gives that instance, as
  // CPython's PyObject_Str; str's own __str__ gives an exact copy)
  if (x !== null && typeof x === "object" && !(x instanceof FloatBox)) {
    const f = O.lookupSpecial(x, "__str__");
    if (f !== undefined) {
      const r = f(x);
      if (typeof r === "string" || r instanceof StrLayout) return r;
      raise(T.TypeError, `__str__ returned non-string (type ${typeName(r)})`);
    }
  }
  return str(x);
});
S.$kw = (pos, names, values) => S(...bindArgs("str", sig(["object", "encoding", "errors"]), pos, names, values));

// (the Unicode codecs, src/runtime/unicodecs.ts)
export function decode(b: PyBytes, encoding: any = "utf-8", errors: any = "strict"): string {
  return UC.decodeBytes(b.a.subarray(0, b.n), encoding, errors);
}
export function encode(s: string, encoding: any = "utf-8", errors: any = "strict"): PyBytes {
  return UC.encodeStr(s, encoding, errors);
}

// (Python's whitespace, str.isspace's: JS's \s also has U+FEFF, which Python's hasn't)
const WS = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
const isWs = (c: string) => WS.test(c);
// Argument checks shared by str methods ("must be str, not int").
// (a str subclass's instance by its payload)
function needStr(x: any, what = "must be str"): string {
  if (x instanceof StrLayout) return x.$v as string;
  if (typeof x !== "string") raise(T.TypeError, `${what}, not ${typeName(x)}`);
  return x;
}
// (by code points, as CPython's: a supplementary character is one, never half of one; chars a str or a str
// subclass's payload)
export function stripChars(s: string, chars: any, left: boolean, right: boolean): string {
  if (chars instanceof StrLayout) chars = chars.$v;
  if (chars !== null && chars !== undefined && typeof chars !== "string") raise(T.TypeError, `${left && right ? "strip" : left ? "lstrip" : "rstrip"} arg must be None or str`);
  let i = 0, j = s.length;
  const set = chars === null || chars === undefined ? null : new Set(Array.from(chars as string));
  const drop = (c: string) => (set === null ? isWs(c) : set.has(c));
  const pairAt = (k: number) => k + 1 < j && /[\ud800-\udbff]/.test(s[k]) && /[\udc00-\udfff]/.test(s[k + 1]);
  if (left) {
    while (i < j) {
      const w = pairAt(i) ? 2 : 1;
      if (!drop(s.slice(i, i + w))) break;
      i += w;
    }
  }
  if (right) {
    while (j > i) {
      const w = j - 2 >= i && /[\ud800-\udbff]/.test(s[j - 2]) && /[\udc00-\udfff]/.test(s[j - 1]) ? 2 : 1;
      if (!drop(s.slice(j - w, j))) break;
      j -= w;
    }
  }
  return s.slice(i, j);
}
function splitWhitespace(s: string, maxsplit: number): string[] {
  const out: string[] = [];
  let i = 0;
  const n = s.length;
  while (i < n) {
    while (i < n && isWs(s[i])) i++;
    if (i >= n) break;
    if (maxsplit >= 0 && out.length === maxsplit) {
      out.push(s.slice(i));
      return out;
    }
    let j = i;
    while (j < n && !isWs(s[j])) j++;
    out.push(s.slice(i, j));
    i = j;
  }
  return out;
}
function rsplitWhitespace(s: string, maxsplit: number): string[] {
  const out: string[] = [];
  let j = s.length;
  while (j > 0) {
    while (j > 0 && isWs(s[j - 1])) j--;
    if (j <= 0) break;
    if (out.length === maxsplit) {
      out.push(s.slice(0, j));
      break;
    }
    let i = j;
    while (i > 0 && !isWs(s[i - 1])) i--;
    out.push(s.slice(i, j));
    j = i;
  }
  return out.reverse();
}
// (PySequence_Fast's: what is not iterable is "can only join an iterable"; an iterator's own errors are kept)
// (a subclass of list or tuple is iterated, its own __iter__ with it)
const plainList = (x: any): boolean => Array.isArray(x) && (x as any).$cls === undefined;
function joinItems(items: any): any[] {
  let it: any;
  try {
    it = O.iter(items);
  } catch (e: any) {
    if (isinstance(toPyExc(e), T.TypeError)) raise(T.TypeError, "can only join an iterable");
    throw e;
  }
  return O.toArray(it);
}
// start and end as UTF-16 offsets, from code-point positions (a start past
// the end stays past it)
function clampRange(s: string, start: any, end: any): [number, number] {
  const p = SP.pairs(s);
  const n = p === null ? s.length : s.length - p.n;
  // (start and end as slice indices: CPython's _PyEval_SliceIndex)
  let a = O.sliceIndex(start, 0);
  let b = O.sliceIndex(end, n);
  if (a < 0) a = Math.max(0, a + n);
  if (b < 0) b = Math.max(0, b + n);
  b = Math.min(b, n);
  if (p === null) return [a, b];
  return [a > n ? s.length + 1 : SP.unitOf(p, a), SP.unitOf(p, Math.max(b, 0))];
}
method(S, "join", (sep: string, items: any) => {
  const parts = plainList(items) ? items : joinItems(items);
  let out = parts;
  for (let i = 0; i < parts.length; i++) {
    if (typeof parts[i] === "string") continue;
    // an instance of a str subclass joins as its string
    if (parts[i] instanceof PrimBox && typeof parts[i].$v === "string") { if (out === parts) out = parts.slice(); out[i] = parts[i].$v; continue; }
    raise(T.TypeError, `sequence item ${i}: expected str instance, ${typeName(parts[i])} found`);
  }
  return SP.joinChecked(out, sep);
});
// (maxsplit through __index__, converted before sep is looked at, as
// CPython's clinic does)
method(S, "split", (s: string, sep: any = null, maxsplit: any = -1) => {
  const m = Number(AC.ssizeArg(maxsplit));
  if (sep === null) return splitWhitespace(s, m);
  if (sep instanceof StrLayout) sep = sep.$v;
  if (typeof sep !== "string") raise(T.TypeError, `must be str or None, not ${typeName(sep)}`);
  if (sep === "") raise(T.ValueError, "empty separator");
  const parts = SP.split(s, sep);
  if (m >= 0 && parts.length > m + 1) return [...parts.slice(0, m), parts.slice(m).join(sep)];
  return parts;
}, sig(["self", "sep", "maxsplit"]));
method(S, "rsplit", (s: string, sep: any = null, maxsplit: any = -1) => {
  const m = Number(AC.ssizeArg(maxsplit));
  if (sep === null) return m < 0 ? splitWhitespace(s, -1) : rsplitWhitespace(s, m);
  sep = needStr(sep, "must be str or None");
  if (sep === "") raise(T.ValueError, "empty separator");
  // (its matches taken from the right: "a,,,b" by ",," is "a," and "b")
  return SP.rsplit(s, sep, m);
}, sig(["self", "sep", "maxsplit"]));
// Python's line boundaries; LS and PS are built from char codes.
const LINE_BREAK = new RegExp("\\r\\n|[\\n\\r\\v\\f\\x1c\\x1d\\x1e\\x85" + String.fromCharCode(0x2028, 0x2029) + "]", "g");
method(S, "splitlines", (s: string, keepends: any = false) => {
  const out: string[] = [];
  const re = new RegExp(LINE_BREAK);
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    out.push(s.slice(last, O.truth(keepends) ? re.lastIndex : m.index));
    last = re.lastIndex;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}, sig(["self", "keepends"]));
method(S, "strip", (s: string, chars: any = null) => stripChars(s, chars, true, true));
method(S, "lstrip", (s: string, chars: any = null) => stripChars(s, chars, true, false));
method(S, "rstrip", (s: string, chars: any = null) => stripChars(s, chars, false, true));
// A method whose arguments CPython's _PyArg_UnpackKeywords reads: the first `need` by position only and required, the
// others also by name; its messages
export function clinicMethod(cls: PyType, name: string, params: string[], need: number, f: any): void {
  const n = params.length;
  const call = (self: any, pos: any[], names: string[], values: any[]): any => {
    const given = pos.length + names.length;
    if (given > n) raise(T.TypeError, `${name}() takes at most ${n} argument${n === 1 ? "" : "s"} (${given} given)`);
    if (pos.length < need) raise(T.TypeError, `${name}() takes at least ${need} positional argument${need === 1 ? "" : "s"} (${pos.length} given)`);
    if (names.length === 0) return f(self, ...pos);
    const a = pos.slice();
    for (let i = 0; i < names.length; i++) {
      const j = params.indexOf(names[i]);
      if (j < need) raise(T.TypeError, `${name}() got an unexpected keyword argument '${names[i]}'`);
      if (j < pos.length) raise(T.TypeError, `argument for ${name}() given by name ('${names[i]}') and position (${j + 1})`);
      a[j] = values[i];
    }
    for (let i = 0; i < a.length; i++) if (!(i in a)) a[i] = undefined;
    return f(self, ...a);
  };
  const m = method(cls, name, (self: any, ...pos: any[]) => call(self, pos, [], []), sig(["self", ...params], { posonly: need + 1 }), [1, Infinity]);
  m.$argRange = [1 + need, 1 + n];
  const plain = m.$kw;
  m.$kw = (pos: any[], names: string[], values: any[]): any => {
    if (pos.length === 0) raise(T.TypeError, `unbound method ${cls.$name}.${name}() needs an argument`);
    // (a receiver of another type is refused as by any method)
    if (!isinstance(pos[0], cls)) return plain !== undefined ? plain(pos.slice(0, 1), [], []) : m(pos[0]);
    return call(pos[0], pos.slice(1), names, values);
  };
}
// (count by keyword too, as Python 3.13's)
clinicMethod(S, "replace", ["old", "new", "count"], 2, (s: string, a: string, b: string, count: any = -1) => {
  a = needStr(a, "replace() argument 1 must be str");
  b = needStr(b, "replace() argument 2 must be str");
  let c = Number(AC.ssizeArg(count));
  // (matches on code-point boundaries, and no lone surrogates joined: SP)
  if (c < 0 && a !== "") return SP.joinChecked(SP.split(s, a), b);
  if (c < 0) c = Infinity;
  const out: string[] = [];
  let i = 0, k = 0;
  if (a === "") {
    for (const ch of s) {
      if (k++ < c) out.push(b);
      out.push(ch);
    }
    if (k < c) out.push(b);
    return SP.joinChecked(out, "");
  }
  while (k < c) {
    const j = SP.indexOf(s, a, i);
    if (j < 0) break;
    out.push(s.slice(i, j), b);
    i = j + a.length;
    k++;
  }
  out.push(s.slice(i));
  return SP.joinChecked(out, "");
});
// (sub a str, "find() argument 1 must be str, not int", as CPython's clinic)
function findImpl(s: string, sub: any, start: any, end: any, rev: boolean, name: string): number {
  sub = AC.strArg(name, "argument 1", sub);
  const [a, b] = clampRange(s, start, end);
  if (b - a < sub.length || a > s.length) return -1;
  // (only the asked-for part is searched: a miss there would otherwise read on to the string's end, for each call)
  const part = b < s.length || (rev && a > 0);
  const t = part ? s.slice(a, b) : s;
  let j = rev ? SP.lastIndexOf(t, sub, t.length - sub.length) : SP.indexOf(t, sub, part ? 0 : a);
  if (part && j >= 0) j += a;
  if (j < a || j + sub.length > b) return -1;
  const p = SP.pairs(s);
  return p === null ? j : SP.cpOf(p, j);
}
method(S, "find", (s: string, sub: string, start: any = undefined, end: any = undefined) => findImpl(s, sub, start, end, false, "find"));
method(S, "rfind", (s: string, sub: string, start: any = undefined, end: any = undefined) => findImpl(s, sub, start, end, true, "rfind"));
method(S, "index", (s: string, sub: string, start: any = undefined, end: any = undefined) => {
  const j = findImpl(s, sub, start, end, false, "index");
  if (j < 0) raise(T.ValueError, "substring not found");
  return j;
});
method(S, "rindex", (s: string, sub: string, start: any = undefined, end: any = undefined) => {
  const j = findImpl(s, sub, start, end, true, "rindex");
  if (j < 0) raise(T.ValueError, "substring not found");
  return j;
});
method(S, "count", (s: string, sub: any, start: any = undefined, end: any = undefined) => {
  sub = AC.strArg("count", "argument 1", sub);
  const [a, b] = clampRange(s, start, end);
  // (an interval that ends before it starts holds nothing, the empty string neither, as CPython's)
  if (a > s.length || b < a) return 0;
  const t = s.slice(a, b);
  return sub === "" ? SP.cpLen(t) + 1 : SP.split(t, sub).length - 1;
});
// (start and end converted once, before the prefix is looked at, as CPython
// parses its arguments; then a str, a str subclass by its payload, or a
// tuple of them, each checked only when reached, as CPython's tailmatch
// loop does: ("x", 5) is True)
function affix(s: string, x: any, start: any, end: any, ends: boolean): boolean {
  const name = ends ? "endswith" : "startswith";
  const [a, b] = clampRange(s, start, end);
  if (isinstance(x, T.tuple)) {
    for (const p of x as any[]) {
      if (typeof p !== "string" && !(p instanceof StrLayout)) raise(T.TypeError, `tuple for ${name} must only contain str, not ${typeName(p)}`);
      if (affixAt(s, p instanceof StrLayout ? p.$v : p, a, b, ends)) return true;
    }
    return false;
  }
  if (x instanceof StrLayout) x = x.$v;
  if (typeof x !== "string") raise(T.TypeError, `${name} first arg must be str or a tuple of str, not ${typeName(x)}`);
  return affixAt(s, x, a, b, ends);
}
function affixAt(s: string, x: string, a: number, b: number, ends: boolean): boolean {
  if (a > s.length || b < a) return false;
  const t = s.slice(a, b);
  return ends ? t.endsWith(x) && SP.onBoundaries(t, t.length - x.length, x.length) : t.startsWith(x) && SP.onBoundaries(t, 0, x.length);
}
method(S, "startswith", (s: string, p: any, start: any = undefined, end: any = undefined) => affix(s, p, start, end, false));
method(S, "endswith", (s: string, p: any, start: any = undefined, end: any = undefined) => affix(s, p, start, end, true));
method(S, "upper", (s: string) => SU.mapCase(s, "upper"));
method(S, "lower", (s: string) => SU.mapCase(s, "lower"));
// str.casefold: full case folding, per code point (no context, unlike
// lower()): Python 3.14's table (casefold-data.ts), read at the first use
// past ASCII; "Straße" is "strasse" (CORR-D1C-1)
let FOLD: Map<number, string> | null = null;
function casefold(s: string): string {
  if (/^[\x00-\x7f]*$/.test(s)) return s.toLowerCase();
  if (FOLD === null) {
    FOLD = new Map();
    for (const e of CASEFOLD.split(";")) {
      const i = e.indexOf(":");
      FOLD.set(parseInt(e.slice(0, i), 16), String.fromCodePoint(...e.slice(i + 1).split(",").map((h) => parseInt(h, 16))));
    }
  }
  let out = "";
  for (const ch of s) out += FOLD.get(ch.codePointAt(0)!) ?? ch;
  return out;
}
method(S, "casefold", (s: string) => casefold(s));
method(S, "swapcase", (s: string) => SU.mapCase(s, "swapcase"));
method(S, "capitalize", (s: string) => SU.mapCase(s, "capitalize"));
method(S, "title", (s: string) => SU.mapCase(s, "title"));
function allMatch(s: string, matches: (c: string) => boolean): boolean {
  let n = 0;
  for (const c of s) {
    if (!matches(c)) return false;
    if ((++n & 4095) === 0) O.pollInterrupt();
  }
  return true;
}
const nonemptyMatch = (matches: (c: string) => boolean) => (s: string) => s.length > 0 && allMatch(s, matches);
method(S, "isdigit", nonemptyMatch((c) => isDecimal(c) || SU.isNondecimalDigit(c)));
method(S, "isdecimal", nonemptyMatch(isDecimal));
method(S, "isnumeric", nonemptyMatch(SU.isNumeric));
method(S, "isalpha", nonemptyMatch(SU.isAlpha));
method(S, "isalnum", nonemptyMatch((c) => SU.isAlpha(c) || SU.isNumeric(c)));
// (CPython's whitespace exactly: JS's \s has U+FEFF too, which isn't)
const STR_SPACE = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
method(S, "isspace", nonemptyMatch((c) => STR_SPACE.test(c)));
method(S, "isascii", (s: string) => /^[\x00-\x7f]*$/.test(s));
method(S, "isupper", (s: string) => SU.hasCase(s, "upper"));
method(S, "islower", (s: string) => SU.hasCase(s, "lower"));
method(S, "isidentifier", (s: string) => SU.isIdentifier(s));
method(S, "isprintable", (s: string) => allMatch(s, SU.isPrintable));
method(S, "istitle", (s: string) => SU.hasCase(s, "title"));
// (the result's length in UTF-16 units checked first: s's, and the padding's
// code points times the fill's units, an astral fill two each)
function padTo(s: string, w: any, fill: string, where: string): string {
  const cp = SP.cpLen(s);
  if (w <= cp) return s;
  AC.allocStr(s.length + (Number(w) - cp) * fill.length);
  const n = Number(w) - cp;
  // (the fill meets s: no lone surrogates joined, SP.glue)
  if (where === "l") return SP.glue(s, fill.repeat(n));
  if (where === "r") return SP.glue(fill.repeat(n), s);
  const left = Math.floor(n / 2) + (n & Number(w) & 1);
  return SP.glue(SP.glue(fill.repeat(left), s), fill.repeat(n - left));
}
// (the width through __index__, then the fill character checked, padding
// needed or not: the correctness review A08)
method(S, "center", (s: string, w: any, fill: any = " ") => padTo(s, AC.ssizeArg(w), AC.fillCharArg(fill), "c"));
method(S, "ljust", (s: string, w: any, fill: any = " ") => padTo(s, AC.ssizeArg(w), AC.fillCharArg(fill), "l"));
method(S, "rjust", (s: string, w: any, fill: any = " ") => padTo(s, AC.ssizeArg(w), AC.fillCharArg(fill), "r"));
method(S, "zfill", (s: string, w: any) => {
  const sign = s[0] === "-" || s[0] === "+" ? s[0] : "";
  const wv = AC.ssizeArg(w);
  if (wv > SP.cpLen(s)) AC.allocStr(s.length + (Number(wv) - SP.cpLen(s)));
  const n = Number(wv) - SP.cpLen(s);
  return n > 0 ? sign + "0".repeat(n) + s.slice(sign.length) : s;
});
// str.translate and str.maketrans, as CPython's (their messages included);
// they take int and str subclasses' instances (not float's, nor __index__)
const intOrStr = (x: any): any => (x instanceof IntLayout || x instanceof StrLayout ? x.$v : x);
// (the longest string JS makes: past it, translate's output is a MemoryError
// before it is built, HARD-978-2)
const MAX_STR = 2 ** 29 - 24;
method(S, "translate", (s: string, table: any) => {
  // The output in blocks: unchanged runs are sliced, the pieces joined every
  // 4096 and the blocks appended, so memory goes with the output, not with a
  // JS entry per input character (HARD-C56-1).  A plain dict is read
  // directly for each character, without a KeyError per unmapped one: every
  // lookup is made, as CPython's (a key's __eq__ may count them, CORR-8E6-1),
  // and nothing is kept per code point (HARD-72C-1).
  const plain = table instanceof PyDict && (table as any).$cls === T.dict;
  const NONE = {}; // (a key that is not in the table: kept as is)
  let out = "";
  let pieces: string[] = [];
  let size = 0, n = 0, run = 0;
  // (every piece goes through put: a deleted or mapped character must not
  // leave a lone high surrogate before a lone low one, CORR-C4D-1)
  let high = false;
  const put = (piece: string) => {
    if (piece.length === 0) return;
    if (high && (piece.charCodeAt(0) & 0xfc00) === 0xdc00) SP.refuseMerge();
    high = (piece.charCodeAt(piece.length - 1) & 0xfc00) === 0xd800;
    pieces.push(piece);
  };
  const flush = (upto: number) => {
    if (upto > run) put(s.slice(run, upto));
    if (pieces.length >= 4096) {
      out += pieces.join("");
      pieces = [];
    }
  };
  for (let i = 0; i < s.length; ) {
    // (Stop, every 4096 characters: the table's __getitem__ may be a builtin)
    if ((++n & 4095) === 0) O.pollInterrupt();
    const cp = s.codePointAt(i)!;
    const w = cp > 0xffff ? 2 : 1;
    let r: any;
    if (plain) {
      // (each lookup made, as CPython's, but no KeyError raised for a miss)
      const v = dictGet(table, cp);
      r = v === undefined ? NONE : v;
    } else {
      try {
        r = O.getitem(table, cp);
      } catch (e: any) {
        if (!isinstance(toPyExc(e), T.LookupError)) throw e;
        r = NONE;
      }
    }
    if (r === NONE) {
      size += w;
      i += w;
      continue;
    }
    flush(i);
    i += w;
    run = i;
    if (r === null) continue;
    r = intOrStr(r);
    if (typeof r === "string") {
      size += r.length;
      if (size > MAX_STR) raise(T.MemoryError);
      put(r);
    } else if (O.isPyInt(r)) {
      const c = Number(r);
      if (!(c >= 0 && c < 0x110000)) raise(T.ValueError, "character mapping must be in range(0x110000)");
      size += c > 0xffff ? 2 : 1;
      if (size > MAX_STR) raise(T.MemoryError);
      put(String.fromCodePoint(c));
    } else raise(T.TypeError, "character mapping must return integer, None or str");
  }
  flush(s.length);
  return out + pieces.join("");
});
S.$dict.set("maketrans", new PyStaticMethod(pyfn((...a: any[]) => {
  if (a.length === 0) raise(T.TypeError, "maketrans expected at least 1 argument, got 0");
  if (a.length > 3) raise(T.TypeError, `maketrans expected at most 3 arguments, got ${a.length}`);
  const d = new PyDict();
  if (a.length === 1) {
    if (!(a[0] instanceof PyDict)) raise(T.TypeError, "if you give only one argument to maketrans it must be a dict");
    let n = 0;
    for (const k of O.toArray(a[0])) {
      if ((++n & 4095) === 0) O.pollInterrupt();
      const v = O.getitem(a[0], k);
      const kk = intOrStr(k);
      if (typeof kk === "string") {
        if ([...kk].length !== 1) raise(T.ValueError, "string keys in translatetable must be of length 1");
        dictSet(d, kk.codePointAt(0)!, v);
      } else if (O.isPyInt(kk)) dictSet(d, k, v);
      else raise(T.TypeError, "keys in translate table mustbe strings or integers");
    }
    return d;
  }
  // (the second and third are checked first, as CPython's argument parsing)
  for (let i = 1; i < a.length; i++) {
    if (typeof intOrStr(a[i]) !== "string") raise(T.TypeError, `maketrans() argument ${i + 1} must be str, not ${typeName(a[i])}`);
    a[i] = intOrStr(a[i]);
  }
  if (typeof intOrStr(a[0]) !== "string") raise(T.TypeError, "first maketrans argument must be a string if there is a second argument");
  a[0] = intOrStr(a[0]);
  // (by code points, both strings in step: no array of either, HARD-C56-1;
  // the dict has at most one entry per code point)
  const x: string = a[0], y: string = a[1];
  const count = (t: string) => {
    let k = 0;
    for (let i = 0; i < t.length; i += t.codePointAt(i)! > 0xffff ? 2 : 1) {
      if ((++k & 65535) === 0) O.pollInterrupt();
    }
    return k;
  };
  if (count(x) !== count(y)) raise(T.ValueError, "the first two maketrans arguments must have equal length");
  for (let i = 0, j = 0, n = 0; i < x.length; n++) {
    if ((n & 4095) === 4095) O.pollInterrupt();
    const c = x.codePointAt(i)!, e = y.codePointAt(j)!;
    dictSet(d, c, e);
    i += c > 0xffff ? 2 : 1;
    j += e > 0xffff ? 2 : 1;
  }
  if (a.length === 3) {
    const z: string = a[2];
    for (let i = 0, n = 0; i < z.length; n++) {
      if ((n & 4095) === 4095) O.pollInterrupt();
      const c = z.codePointAt(i)!;
      dictSet(d, c, null);
      i += c > 0xffff ? 2 : 1;
    }
  }
  return d;
}, "maketrans")));
// (searched by the separator's payload; the separator itself, a str subclass's instance too, in the result, as CPython's)
// (and, where the separator is not found, the receiver itself, a str subclass's instance too: self and the separator
// reach these methods as they were passed, $keepArgs)
method(S, "partition", (self: any, sepArg: any) => {
  const s = needStr(self), sep = needStr(sepArg);
  if (sep === "") raise(T.ValueError, "empty separator");
  const i = SP.indexOf(s, sep, 0);
  return i < 0 ? tuple([self, "", ""]) : tuple([s.slice(0, i), sepArg, s.slice(i + sep.length)]);
});
method(S, "rpartition", (self: any, sepArg: any) => {
  const s = needStr(self), sep = needStr(sepArg);
  if (sep === "") raise(T.ValueError, "empty separator");
  const i = SP.lastIndexOf(s, sep, s.length);
  return i < 0 ? tuple(["", "", self]) : tuple([s.slice(0, i), sepArg, s.slice(i + sep.length)]);
});
// (the separator kept as it was passed, a str subclass's instance too, for a subclass's receiver as well)
for (const name of ["partition", "rpartition"]) (S.$dict.get(name) as any).$keepArgs = true;
// (a str argument only: the correctness review A09)
method(S, "removeprefix", (s: string, p: any) => ((p = AC.strArg("removeprefix", "argument", p)), s.startsWith(p) && SP.onBoundaries(s, 0, p.length) ? s.slice(p.length) : s));
method(S, "removesuffix", (s: string, p: any) => ((p = AC.strArg("removesuffix", "argument", p)), p && s.endsWith(p) && SP.onBoundaries(s, s.length - p.length, p.length) ? s.slice(0, -p.length) : s));
method(S, "encode", (s: string, encoding: any = "utf-8", errors: any = "strict") => encode(s, encoding, errors), sig(["self", "encoding", "errors"]));
method(S, "expandtabs", (s: string, ts: any = 8) => {
  let out = "", col = 0;
  const n = AC.cIntArg(ts);
  // (the result's whole length counted first, without building it: a tab's
  // spaces and every other character's units, suffix too)
  {
    let units = 0, c0 = 0;
    for (const c of s) {
      if (c === "\t") {
        const k = n > 0 ? n - (c0 % n) : 0;
        units += k;
        c0 += k;
        if (units > AC.MAX_STR) AC.allocStr(units);
      } else {
        units += c.length;
        c0 = c === "\n" || c === "\r" ? 0 : c0 + 1;
      }
    }
    AC.allocStr(units);
  }
  const seams: number[] = []; // (a tab expanded to nothing joins its neighbours: SP.checkSeams)
  for (const c of s) {
    if (c === "\t") {
      const k = n > 0 ? n - (col % n) : 0;
      if (k === 0) seams.push(out.length);
      out += " ".repeat(k);
      col += k;
    } else {
      out += c;
      col = c === "\n" || c === "\r" ? 0 : col + 1;
    }
  }
  return SP.checkSeams(out, seams);
}, sig(["self", "tabsize"]));
// (the arguments as they are, a str subclass's instance formatted by its own methods: $keepArgs)
method(S, "format", (s: any, ...args: any[]) => strFormat(unbox(s), args, new Map())).$keepArgs = true;
S.$dict.get("format").$kw = (pos: any[], names: string[], values: any[]) => strFormat(unbox(pos[0]), pos.slice(1), new Map(names.map((n, i) => [n, values[i]])));
method(S, "format_map", (s: any, m: any) => strFormat(unbox(s), null, m)).$keepArgs = true;
method(S, "__len__", (s: string) => SP.cpLen(s));
method(S, "__contains__", (s: string, x: any) => O.contains(s, x));
// (the index as it is, a TypeError or IndexError naming its own class: $keepArgs)
method(S, "__getitem__", (s: any, k: any) => O.getitem(unbox(s), k)).$keepArgs = true;
method(S, "__add__", (s: string, x: any) => ((x = unbox(x)), typeof x === "string" ? SP.glue(s, x) : NotImplemented));
// (a builtin sequence's own repeat takes an index, else a TypeError, never
// NotImplemented, as CPython's wrapper of its sq_repeat)
method(S, "__mul__", (s: string, x: any) => O.strRepeat(s, O.ssizeCount(x)));
method(S, "__mod__", (s: string, x: any) => O.strFormatOpHook.f(s, x));
method(S, "__eq__", (s: string, x: any) => ((x = unbox(x)), typeof x === "string" ? s === x : NotImplemented));
method(S, "__lt__", (s: string, x: any) => ((x = unbox(x)), typeof x === "string" ? O.strCmp(s, x) < 0 : NotImplemented));
method(S, "__hash__", (s: any) => O.hashAny(unbox(s)));
// (an exact str, of a subclass's too: its overrides gone, as CPython's)
method(S, "__str__", (s: any) => (s instanceof StrLayout ? s.$v : s));
method(S, "__getnewargs__", (s: any) => tuple([unbox(s)]));
method(S, "__repr__", (s: string) => repr(s));
method(S, "__format__", (s: string, spec: string) => formatNative(s, spec));
method(S, "__iter__", (s: string) => O.iter(s));

// A decimal field index is an exact Py_ssize_t, including Unicode decimal digits. A nondecimal field is a
// string key instead. Keep the accumulator bounded even for a long run of digits (or leading zeros).
function decimalFieldIndex(field: string): number | bigint | null {
  if (!field) return null;
  let value = 0n, seen = 0;
  for (const ch of field) {
    const digit = ndValue(ch);
    if (digit < 0) return null;
    if ((++seen & 1023) === 0) O.pollInterrupt();
    value = value * 10n + BigInt(digit);
    if (value > 0x7fffffffffffffffn) raise(T.ValueError, "Too many decimal digits in format string");
  }
  return O.normBig(value);
}

// str.format: "{0.attr[key]!r:>{width}}"
// (args null: format_map's, which has none)
export function strFormat(s: string, args: any[] | null, kw: any): string | StrLayout {
  let out = "";
  // (a template that is one field and nothing else: its __format__ result itself, a str
  // subclass's instance too, as CPython's unicode writer hands back its sole string; an
  // empty result is never kept, so that is an exact '')
  let sole: any;
  let auto = 0;
  const lookup = (field: string): any => {
    const m = /^([^.[]*)(.*)$/s.exec(field)!;
    let first: any = m[1];
    let v: any;
    if (first === "") {
      if (auto < 0) raise(T.ValueError, "cannot switch from manual field specification to automatic field numbering");
      first = auto++;
    } else {
      const index = decimalFieldIndex(first);
      if (index !== null) {
        if (auto > 0) raise(T.ValueError, "cannot switch from automatic field numbering to manual field specification");
        auto = -1;
        first = index;
      }
    }
    if (typeof first !== "string") {
      if (args === null) raise(T.ValueError, "Format string contains positional fields");
      if (first >= args.length) raise(T.IndexError, `Replacement index ${first} out of range for positional args tuple`);
      v = args[first];
    } else if (kw instanceof Map) {
      if (!kw.has(first)) throw markRaised(T.KeyError(first));
      v = kw.get(first);
    } else v = O.getitem(kw, first);
    // (CPython's FieldNameIterator_next)
    const rest = m[2];
    let i = 0;
    while (i < rest.length) {
      const dot = rest[i] === ".";
      if (!dot && rest[i] !== "[") raise(T.ValueError, "Only '.' or '[' may follow ']' in format field specifier");
      const start = ++i;
      while (i < rest.length && (dot ? rest[i] !== "." && rest[i] !== "[" : rest[i] !== "]")) i++;
      if (!dot && i >= rest.length) raise(T.ValueError, "Missing ']' in format string");
      const name = rest.slice(start, i);
      const index = dot ? null : decimalFieldIndex(name);
      if (!dot) i++;
      if (name === "") raise(T.ValueError, "Empty attribute in format string");
      v = dot ? getattr(v, name) : O.getitem(v, index ?? name);
    }
    return v;
  };
  const expand = (t: string, depth: number): string => {
    // (CPython's MarkupIterator_next and parse_field, Objects/stringlib/unicode_format.h, so that its error comes first)
    let r = "";
    const seams: number[] = [];
    const end = t.length;
    let pos = 0;
    while (pos < end) {
      const start = pos;
      let c = "";
      while (pos < end) {
        const d = t[pos++];
        if (d === "{" || d === "}") {
          c = d;
          break;
        }
      }
      if (c === "") {
        r += t.slice(start, pos);
        break;
      }
      if (c === "}" && t[pos] !== c) raise(T.ValueError, "Single '}' encountered in format string");
      if (pos >= end) raise(T.ValueError, "Single '{' encountered in format string");
      if (t[pos] === c) {
        // (an escaped brace: no field follows this literal text)
        r += t.slice(start, pos++);
        continue;
      }
      r += t.slice(start, pos - 1);
      // the field's name, up to a : or ! outside brackets, or its end
      const name = pos;
      c = "";
      while (pos < end) {
        c = t[pos++];
        if (c === "{") raise(T.ValueError, "unexpected '{' in field name");
        if (c === "[") while (pos < end && t[pos] !== "]") pos++;
        else if (c === "}" || c === ":" || c === "!") break;
      }
      const field = t.slice(name, pos - 1);
      let conv: string | null = null, spec = "";
      if (c === "!") {
        if (pos >= end) raise(T.ValueError, "end of string while looking for conversion specifier");
        conv = String.fromCodePoint(t.codePointAt(pos)!);
        pos += conv.length;
        if (pos < end) {
          c = t[pos++];
          if (c !== "}" && c !== ":") raise(T.ValueError, "expected ':' after conversion specifier");
        }
      }
      if (c === "!" || c === ":") {
        const from = pos;
        let level = 1;
        while (pos < end && level > 0) {
          c = t[pos++];
          if (c === "{") level++;
          else if (c === "}") level--;
        }
        if (level > 0) raise(T.ValueError, "unmatched '{' in format spec");
        spec = t.slice(from, pos - 1);
      } else if (c !== "}") raise(T.ValueError, "expected '}' before end of string");
      let v = lookup(field);
      // (a NUL is no conversion, as CPython's, which marks a field without one by it)
      if (conv !== null && conv !== "\0") {
        if (conv !== "r" && conv !== "s" && conv !== "a") {
          const k = conv.codePointAt(0)!;
          raise(T.ValueError, `Unknown conversion specifier ${k > 32 && k < 127 ? conv : "\\x" + k.toString(16)}`);
        }
        v = formatConvert(v, conv);
      }
      if (spec.includes("{")) {
        if (depth > 0) raise(T.ValueError, "Max string recursion exceeded");
        spec = expand(spec, depth + 1);
      }
      // (a field's ends are seams: no lone surrogates joined)
      seams.push(r.length);
      const f = format(v, spec);
      if (depth === 0 && start === 0 && name === 1 && pos === end && unbox(f) !== "") sole = f;
      r += unbox(f);
      seams.push(r.length);
    }
    return SP.checkSeams(r, seams);
  };
  // (a field's specification may have fields of its own, theirs none)
  out = expand(s, 0);
  return sole ?? out;
}

// ------------------------------------------------------------------ list, tuple

// (listOf: through its iterator, then its length hint; PySequence_List too, which object_new's abstract names take
// through hooks.toList)
hooks.toList = listOf;
const list = builtinType("list", [object], (x: any = undefined) => (x === undefined ? [] : listOf(x)));
(list as any).$collFlag = "seq"; // (Py_TPFLAGS_SEQUENCE, finishType)
// Some lazy families know the cost of making all their elements at
// once. Checking here leaves len(x) and partial iteration independent
// of whether the entire list or tuple would fit.
function checkMaterialization(x: any) {
  if (x?.$cls === undefined) return;
  const check = O.lookupSpecial(x, "__sagebrush_materialize__");
  if (check !== undefined) check(x);
}

// (tuple(x) is x itself only for an exact tuple: a subclass's instance is
// copied into a new exact tuple through its iterator, its own __iter__ if
// it has one, as CPython's tuple_new does)
const tupleType = builtinType("tuple", [object], (x: any = undefined) => {
  if (x === undefined) return tuple([]);
  if (Array.isArray(x) && (x as any).$t === true && typeOf(x) === tupleType) return x;
  checkMaterialization(x);
  return tuple(O.toArray(Array.isArray(x) ? O.iter(x) : x));
});
(tupleType as any).$collFlag = "seq";

// list.sort as CPython 3.14's listsort: reverse read as a truth value once (sorted()'s and sort()'s argument
// parsing); the list empty while it sorts, so a key or a comparison sees [] and a mutation of the list is its
// ValueError at the end (a list left with items; CPython's also catches an append undone, by its allocation); the
// keys made in order, then reversed with the items for reverse=True; CPython's timsort (listsort.ts), so the same
// comparisons in the same order: an inconsistent or partial order gives CPython's result, and a comparison that
// raises leaves the items where CPython's merges leave them (reversed back for reverse=True).
export function sortList(a: any[], key: any, reverse: any): void {
  const rev = O.truth(reverse);
  const items = a.slice();
  a.length = 0;
  let keys = items;
  try {
    if (key !== null && key !== undefined) {
      keys = new Array(items.length);
      for (let i = 0; i < items.length; i++) keys[i] = callObj(key, [items[i]]);
    }
  } catch (e) {
    a.length = 0;
    for (const v of items) a.push(v);
    throw e;
  }
  if (rev) {
    if (keys !== items) keys.reverse();
    items.reverse();
  }
  const lt = sortCompare(keys);
  let failed = false;
  try {
    timsort(keys, keys === items ? null : items, lt);
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    const modified = a.length !== 0;
    if (rev) items.reverse();
    a.length = 0;
    for (const v of items) a.push(v);
    if (modified && !failed) raise(T.ValueError, "list modified during sort");
  }
}

// The comparison CPython's listsort picks from its keys' types (unsafe_*_compare): all of one type, that type's
// own __lt__ called directly, a NotImplemented from it then the full comparison (unsafe_object_compare); all
// non-empty exact tuples, the tuples' (unsafe_tuple_compare: the first item that differs by ==, at index 0 compared
// the way the first items' types choose); else the full comparison (safe_object_compare). Numbers and strs, whose
// `<` is the same either way, directly.
function sortCompare(keys: any[]): (x: any, y: any) => boolean {
  const safe = (x: any, y: any) => O.truth(O.lt(x, y));
  if (keys.length === 0) return safe;
  if (keys.every((k) => typeof k === "number")) return (x, y) => x < y;
  if (keys.every((k) => typeof k === "string")) return (x, y) => O.strCmp(x, y) < 0;
  const isTup = (k: any) => Array.isArray(k) && (k as any).$t === true && typeOf(k) === tupleType && k.length > 0;
  const inTuples = keys.every(isTup);
  const firsts = inTuples ? keys.map((k) => k[0]) : keys;
  const t = typeOf(firsts[0]);
  const sameType = firsts.every((k) => typeOf(k) === t);
  let byType: (x: any, y: any) => boolean = safe;
  if (sameType && t !== tupleType && lookupType(t, "__lt__") !== undefined) {
    // (__lt__ looked up again whenever the type has changed, a descriptor's bound at each call, as CPython's
    // slot_tp_richcompare finds the current one: one replaced mid-sort is the one called next; none, or a
    // NotImplemented, then the full comparison)
    // (an item whose class has changed since: still called directly when its type's tp_richcompare is the keys'
    // one, two Python classes' alike, as unsafe_object_compare checks the slot, not the type)
    const rc = richcompareOf(t);
    const direct = (x: any, y: any, f: any) => {
      const r = f === undefined ? NotImplemented : f(x, y);
      return r === NotImplemented ? safe(x, y) : O.truth(r);
    };
    let ver = -1, f: any;
    byType = (x, y) => {
      const tx = typeOf(x);
      if (tx !== t) return richcompareOf(tx) === rc ? direct(x, y, O.lookupSpecial(x, "__lt__")) : safe(x, y);
      if (t.$ver !== ver) {
        ver = t.$ver;
        f = O.lookupSpecial(x, "__lt__");
      }
      return direct(x, y, f);
    };
  }
  if (!inTuples) return byType;
  return (x: any, y: any) => {
    const n = Math.min(x.length, y.length);
    let i = 0;
    while (i < n && O.eqBool(x[i], y[i])) i++;
    if (i >= n) return x.length < y.length;
    return i === 0 ? byType(x[0], y[0]) : safe(x[i], y[i]);
  };
}

// A type's tp_richcompare as CPython's slot inheritance gives it: one shared function (slot_tp_richcompare) for
// every class with a Python-level comparison method in its MRO, else the builtin one found as its __lt__
const SLOT_RICHCOMPARE = {};
const COMPARISONS = ["__lt__", "__le__", "__eq__", "__ne__", "__gt__", "__ge__"];
function richcompareOf(t: any): any {
  for (const name of COMPARISONS) {
    const c = t.$mro.find((c: any) => c.$dict?.has(name));
    if (c !== undefined && c.$ctor !== null) return SLOT_RICHCOMPARE;
  }
  return lookupType(t, "__lt__");
}

// list(x): anything but an exact list or tuple copied through its iterator, its own __iter__ if it has one, after
// which its length hint is asked, as CPython's list_extend does (sorted()'s PySequence_List too)
export function listOf(x: any): any[] {
  checkMaterialization(x);
  if (Array.isArray(x) && (typeOf(x) === list || typeOf(x) === tupleType)) return O.toArray(x);
  const it = O.iter(x);
  O.lengthHint(x);
  return O.toArray(it);
}

// (the sort object_new uses for an abstract class's names, object.ts)
hooks.sortList = (a: any[]) => sortList(a, null, false);

method(list, "append", (a: any[], x: any) => {
  a.push(x);
  return null;
});
method(list, "extend", (a: any[], x: any) => {
  O.listExtend(a, x);
  return null;
});
method(list, "insert", (a: any[], i: any, x: any) => {
  let j = Number(AC.ssizeArg(i));
  if (j < 0) j = Math.max(0, j + a.length);
  a.splice(Math.min(j, a.length), 0, x);
  return null;
});
method(list, "pop", (a: any[], i: any = -1) => {
  // (the index a C ssize_t first, CPython's OverflowError past it, then the empty and range checks)
  const k = AC.ssizeArg(i);
  if (a.length === 0) raise(T.IndexError, "pop from empty list");
  let j = Number(k);
  if (j === -1) return a.pop();
  if (j < 0) j += a.length;
  if (j < 0 || j >= a.length) raise(T.IndexError, "pop index out of range");
  return a.splice(j, 1)[0];
});
method(list, "remove", (a: any[], x: any) => {
  for (let i = 0; i < a.length; i++) {
    if (O.eqBool(a[i], x)) {
      a.splice(i, 1);
      return null;
    }
  }
  raise(T.ValueError, "list.remove(x): x not in list");
});
// (list.index's and tuple.index's start and stop as CPython's
// _PyEval_SliceIndexNotNone: an int or an __index__, clamped; None and
// anything else its TypeError)
const boundNotNone = (v: any, dflt: number): number => {
  if (v === undefined) return dflt;
  if (v === null || !(O.isPyInt(v) || isinstance(v, T.int) || lookupType(typeOf(v), "__index__") !== undefined)) raise(T.TypeError, "slice indices must be integers or have an __index__ method");
  return O.sliceIndex(v, dflt);
};
const seqIndexOf = (a: any[], x: any, start: any, end: any, what: string) => {
  let lo = boundNotNone(start, 0), hi = boundNotNone(end, a.length);
  if (lo < 0) lo = Math.max(0, lo + a.length);
  if (hi < 0) hi += a.length;
  for (let i = lo; i < Math.min(hi, a.length); i++) if (O.eqBool(a[i], x)) return i;
  raise(T.ValueError, what === "list" ? "list.index(x): x not in list" : "tuple.index(x): x not in tuple");
};
method(list, "index", (a: any[], x: any, start: any = undefined, end: any = undefined) => seqIndexOf(a, x, start, end, "list"));
method(list, "count", (a: any[], x: any) => a.filter((v) => O.eqBool(v, x)).length);
method(list, "reverse", (a: any[]) => {
  a.reverse();
  return null;
});
method(list, "copy", (a: any[]) => a.slice());
method(list, "clear", (a: any[]) => {
  a.length = 0;
  return null;
});
method(list, "sort", (a: any[], key: any = null, reverse: any = false) => {
  sortList(a, key, reverse);
  return null;
}, sig(["self"], { kwonly: ["key", "reverse"] }));
// Subclass instances of list/tuple are plain arrays with an own $cls.
list.$jsBase = ListLayout;
tupleType.$jsBase = TupleLayout;
// (CPython's list___init___impl: the list cleared first, then list_extend, which iterates a subclass with its own
// __iter__ and keeps the items appended before an error)
method(list, "__init__", (a: any[], it: any = undefined) => {
  a.length = 0;
  if (it === undefined) return null;
  // (an exact list or tuple other than the list itself: list_extend's fast path by its items, with the backing store
  // sized once, since growing from empty by push reserves 17 slots even for a two-element Magma sequence)
  if (it !== a && Array.isArray(it) && (it as any).$cls === undefined) {
    const n = it.length;
    a.length = n;
    for (let i = 0; i < n; i++) a[i] = it[i];
  } else O.listExtend(a, it);
  return null;
});
allocator(tupleType, (cls: PyType, it: any = undefined) => {
  checkMaterialization(it);
  const items = it === undefined ? [] : O.toArray(it);
  if (cls === tupleType) return tuple(items);
  const a = new cls.$ctor!();
  for (const v of items) a.push(v);
  return a;
});
const seqOps = (cls: PyType, isTuple: boolean) => {
  const same = (b: any) => Array.isArray(b) && !!(b as any).$t === isTuple;
  for (const op of ["__eq__", "__ne__", "__lt__", "__le__", "__gt__", "__ge__"]) method(cls, op, (a: any[], b: any) => (same(b) ? O.seqCmp(a, b, op) : NotImplemented));
  method(cls, "__len__", (a: any[]) => a.length);
  method(cls, "__getitem__", (a: any[], k: any) => O.arrGet(a, k));
  method(cls, "__contains__", (a: any[], x: any) => O.arrContains(a, x));
  method(cls, "__iter__", (a: any[]) => ((a as any).$t === true ? new O.TupleIter(a) : new O.ListIter(a)));
  method(cls, "__repr__", (a: any[]) => seqRepr(a));
  method(cls, "__mul__", (a: any[], n: any) => O.repeatArray(a, O.ssizeCount(n)));
  method(cls, "__rmul__", (a: any[], n: any) => O.repeatArray(a, O.ssizeCount(n)));
};
seqOps(list, false);
seqOps(tupleType, true);
method(list, "__setitem__", (a: any[], k: any, v: any) => (O.arrSet(a, k, v), null));
method(list, "__delitem__", (a: any[], k: any) => (O.arrDel(a, k), null));
method(list, "__iadd__", (a: any[], b: any) => {
  O.listExtend(a, b);
  return a;
});
// (in place, as CPython's list_inplace_repeat: the count through __index__,
// so an alias sees it; [1] *= Index() made a new list)
method(list, "__imul__", (a: any[], n: any) => O.listInplaceRepeat(a, n, true));
method(list, "__add__", (a: any[], b: any) => (Array.isArray(b) && !(b as any).$t ? [...a, ...b] : NotImplemented));
list.$dict.set("__hash__", null);

method(tupleType, "index", (a: any[], x: any, start: any = undefined, end: any = undefined) => seqIndexOf(a, x, start, end, "tuple"));
method(tupleType, "count", (a: any[], x: any) => a.filter((v) => O.eqBool(v, x)).length);
method(tupleType, "__hash__", (a: any[]) => O.hashTupleOf(a));
method(tupleType, "__getnewargs__", (a: any[]) => tuple([tuple([...a])]));
method(tupleType, "__add__", (a: any[], b: any) => (Array.isArray(b) && (b as any).$t ? tuple([...a, ...b]) : NotImplemented));

// ------------------------------------------------------------------ dict

function dictCall(x: any = undefined): PyDict {
  const d = new PyDict();
  if (x !== undefined) O.dictUpdate(d, x);
  return d;
}
const dict = builtinType("dict", [object], dictCall);
(dict as any).$collFlag = "map"; // (Py_TPFLAGS_MAPPING, finishType)
dict.$kw = (pos, names, values) => {
  if (pos.length > 1) raise(T.TypeError, `dict expected at most 1 argument, got ${pos.length}`);
  const d = dictCall(pos[0]);
  names.forEach((n, i) => dictSet(d, n, values[i]));
  return d;
};
bindClass(PyDict, dict);
dict.$jsBase = PyDict;
method(dict, "__init__", (d: PyDict, x: any = undefined) => {
  if (x !== undefined) O.dictUpdate(d, x);
  return null;
});
dict.$dict.get("__init__").$kw = (pos: any[], names: string[], values: any[]) => {
  const d = pos[0];
  if (pos.length > 2) raise(T.TypeError, `dict expected at most 1 argument, got ${pos.length - 1}`);
  if (pos.length > 1) O.dictUpdate(d, pos[1]);
  names.forEach((n, i) => dictSet(d, n, values[i]));
  return null;
};

// Live views over a dict: kind 0 keys, 1 values, 2 items.
export class DictView {
  constructor(public d: PyDict, public kind: number) {}
}
const viewTypes = ["dict_keys", "dict_values", "dict_items"].map((name, kind) => {
  const vt = builtinType(name, [object], () => raise(T.TypeError, `cannot create '${name}' instances`));
  method(vt, "__iter__", (v: DictView) => O.dictIter(v.d, v.kind));
  method(vt, "__len__", (v: DictView) => v.d.$m.size);
  if (kind !== 1) vt.$dict.set("__hash__", null);
  method(vt, "__reversed__", (v: DictView) => new O.DictRevIter(v.d, v.kind));
  method(vt, "__repr__", (v: DictView) => `${name}(${repr(O.toArray(O.dictIter(v.d, v.kind)))})`);
  method(vt, "__contains__", (v: DictView, x: any) => {
    if (kind === 0) return dictGet(v.d, x) !== undefined;
    if (kind === 1) return O.contains(O.toArray(new O.DictValueIter(v.d)), x);
    // (only a pair, a tuple of two, is an item, as CPython's dictitems_contains: anything else is not in the view)
    if (!isinstance(x, T.tuple) || x.length !== 2) return false;
    const w = dictGet(v.d, x[0]);
    return w !== undefined && O.eqBool(w, x[1]);
  });
  if (kind !== 1) {
    // (CPython's PySet_New of a binary operator's other operand: a set or frozenset (a subclass too) by its table, its
    // hashes kept and its __iter__ not called; an exact dict by its keys, likewise; anything else through the
    // iteration protocol, each element hashed, Stop polled)
    const cloneDict = (d: PyDict, values: boolean): PyDict => {
      const r = new PyDict();
      r.$m = values ? new Map(d.$m) : new Map([...d.$m.keys()].map((k) => [k, true]));
      r.$orig = d.$orig && new Map(d.$orig);
      r.$buckets = d.$buckets && new Map([...d.$buckets].map(([h, l]) => [h, l.slice()]));
      // (its numeric keys' index rebuilt on demand, from the keys themselves: a set made by set algebra writes its
      // table directly and doesn't mark them, so 1+0j still finds the int key 1)
      r.$nidx = null;
      for (const k of r.$m.keys()) if (isNumericKey(k)) r.$hasNum = true;
      return r;
    };
    const walk = (x: any, f: (v: any) => void) => {
      const it = O.iter(x);
      for (let n = 1; ; n++) {
        if ((n & 1023) === 0) O.pollInterrupt();
        const v = it.$next();
        if (v === DONE) return;
        f(v);
      }
    };
    const setNew = (x: any): O.PySet => {
      const r = O.newSet();
      if (x instanceof O.PySet) r.$d = cloneDict(x.$d, true);
      else if (x instanceof PyDict && typeOf(x) === T.dict) r.$d = cloneDict(x, false);
      else walk(x, (v) => O.setAdd(r, v));
      (r.$d as any).$elem = true;
      return r;
    };
    // (the view's own containment: a key by the dict's lookup (an unhashable one its "dict key" TypeError), an item
    // only as a pair, its value compared, as dictkeys_contains and dictitems_contains)
    const has = (w: DictView, x: any): boolean => {
      if (w.kind === 0) return dictGet(w.d, x) !== undefined;
      if (!isinstance(x, T.tuple) || x.length !== 2) return false;
      const got = dictGet(w.d, x[0]);
      return got !== undefined && O.eqBool(got, x[1]);
    };
    // (a set's lookup of x, x hashed once, an unhashable one's own TypeError, as set_intersection's PyObject_Hash)
    const hashOf = (x: any): Hash | undefined => (typeof x === "object" && x !== null ? O.hashKey(x) : undefined);
    // CPython's _PyDictView_Intersect: an exact set at least as large walks the view, keeping the view's elements the
    // set has (set.intersection); another view larger than this one is walked against it instead; else the other
    // operand is walked, each element kept that the view contains
    const intersect = (v: DictView, other: any): any => {
      const n = v.d.$m.size;
      const result = O.newSet();
      if (other instanceof O.PySet && typeOf(other) === T.set && n <= other.$d.$m.size) {
        walk(v, (x) => {
          const h = hashOf(x);
          if (dictGet(other.$d, x, h) !== undefined) dictSet(result.$d, x, true, h);
        });
        return result;
      }
      if (other instanceof DictView && other.kind !== 1 && other.d.$m.size > n) [v, other] = [other, v];
      walk(other, (x) => {
        if (has(v, x)) O.setAdd(result, x);
      });
      return result;
    };
    // (CPython's dictitems_xor, two items views: the second's pairs whose key the first lacks or holds with another
    // value, then the first's pairs not matched; a matched pair is never hashed whole, so its unhashable value is no
    // error)
    const itemsXor = (a: DictView, b: DictView): any => {
      // (the first's dict copied as CPython's PyDict_Copy copies it: by its table when its type keeps dict's
      // __iter__, else through keys() and [])
      // (an empty one copied as a new empty dict, as PyDict_Copy's first case, nothing of the subclass called)
      const temp = a.d.$m.size === 0 ? new PyDict() : typeOf(a.d) === T.dict || isOwnSlot(lookupType(typeOf(a.d), "__iter__"), lookupType(T.dict, "__iter__")) ? cloneDict(a.d, true) : (() => {
        const t = new PyDict();
        O.dictUpdate(t, a.d, true);
        return t;
      })();
      const result = O.newSet();
      // (the second's entries with their stored hashes, as _PyDict_Next gives them: never hashed again)
      let polled = 0;
      for (const [mk, val2] of [...b.d.$m]) {
        // (Stop, every 1024 entries: a large view's XOR is long)
        if ((++polled & 1023) === 0) O.pollInterrupt();
        const stored = mk !== null && typeof mk === "object";
        const key = stored ? mk.k : dictKeyOf(b.d, mk), h = stored ? mk.h : undefined;
        const val1 = dictGet(temp, key, h);
        if (val1 !== undefined && O.eqBool(val1, val2)) dictDelete(temp, key, h);
        else O.setAdd(result, tuple([key, val2]));
      }
      O.forEach(O.toArray(O.dictIter(temp, 2)), (pair: any) => O.setAdd(result, pair));
      return result;
    };
    // (the view as the right operand, as CPython's dictviews_or, _sub and _xor called with it second: PySet_New of the
    // left operand, then updated with, less, or symmetric-differenced with the view's elements)
    const reflected = (v: DictView, other: any, f: string): any => {
      if (f === "and") return intersect(v, other);
      if (f === "xor" && v.kind === 2 && other instanceof DictView && other.kind === 2) return itemsXor(other, v);
      const r = setNew(other);
      if (f === "or") walk(v, (x) => O.setAdd(r, x));
      else if (f === "sub") walk(v, (x) => void dictDelete(r.$d, x));
      else {
        const o = setNew(v);
        for (const x of O.setItems(o)) {
          const h = hashOf(x);
          if (dictGet(r.$d, x, h) !== undefined) dictDelete(r.$d, x);
          else dictSet(r.$d, x, true, h);
        }
      }
      return r;
    };
    for (const [op, f] of [["__and__", "and"], ["__or__", "or"], ["__sub__", "sub"], ["__xor__", "xor"]] as const) {
      method(vt, op, (v: DictView, other: any) =>
        f === "and" ? intersect(v, other) : f === "xor" && v.kind === 2 && other instanceof DictView && other.kind === 2 ? itemsXor(v, other) : O.setOp(O.newSet(O.dictIter(v.d, v.kind)), O.newSet(other), f === "xor" ? "ixor" : f));
      method(vt, "__r" + op.slice(2), (v: DictView, other: any) => reflected(v, other, f));
    }
    // (set-like comparisons, as CPython's dictview_richcompare: against a set, a frozenset or another keys or items
    // view only, else NotImplemented; the sizes first, then whether every element of the one is in the other)
    const setLike = (o: any) => o instanceof O.PySet || (o instanceof DictView && o.kind !== 1);
    const size = (o: any) => (o instanceof DictView ? o.d.$m.size : o.$d.$m.size);
    const within = (a: any, b: any) => {
      for (const x of O.toArray(O.iter(a))) if (!O.contains(b, x)) return false;
      return true;
    };
    const cmp: [string, (n: number, m: number) => boolean, boolean][] = [
      ["__eq__", (n, m) => n === m, false], ["__lt__", (n, m) => n < m, false], ["__le__", (n, m) => n <= m, false],
      ["__gt__", (n, m) => n > m, true], ["__ge__", (n, m) => n >= m, true],
    ];
    for (const [op, sizes, flip] of cmp) {
      method(vt, op, (v: DictView, o: any) => {
        if (!setLike(o)) return NotImplemented;
        return sizes(v.d.$m.size, size(o)) && (flip ? within(o, v) : within(v, o));
      });
    }
    method(vt, "__ne__", (v: DictView, o: any) => (setLike(o) ? !(v.d.$m.size === size(o) && within(v, o)) : NotImplemented));
  }
  return vt;
});
Object.defineProperty(DictView.prototype, "$cls", {
  get(this: DictView) {
    return viewTypes[this.kind];
  },
});

method(dict, "keys", (d: PyDict) => new DictView(d, 0));
method(dict, "__reversed__", (d: PyDict) => new O.DictRevIter(d, 0));
method(dict, "values", (d: PyDict) => new DictView(d, 1));
method(dict, "items", (d: PyDict) => new DictView(d, 2));
method(dict, "get", (d: PyDict, k: any, dflt: any = null) => {
  const v = dictGet(d, k);
  return v === undefined ? dflt : v;
});
method(dict, "setdefault", (d: PyDict, k: any, dflt: any = null) => {
  // (the key hashed once for both, as CPython's, CORR-D77-2)
  const kh = dictKeyHash(d, k);
  const v = dictGet(d, k, kh);
  if (v !== undefined) return v;
  dictSet(d, k, dflt, kh);
  return dflt;
});
method(dict, "pop", (d: PyDict, k: any, dflt: any = undefined) => {
  // (an empty dict's: the default or KeyError, the key never hashed, as
  // CPython's dict_pop)
  // (but a class namespace's dict refuses a key other than a str even
  // when empty, the hardening review's HARD-E4A-1)
  const empty = d.$m.size === 0 && (d as any).$strOnly !== true;
  // (a str key not stored as itself: the entry an equal str-subclass key holds found in one comparison pass and that
  // entry removed, or none: one lookup, as CPython's dict_pop)
  // (an entry the key's __eq__ removed meanwhile, the dict cleared or the key re-inserted: the lookup restarted, as
  // CPython's does when the table changes)
  let e: any;
  while (!empty && typeof k === "string" && d.$buckets !== null && !d.$m.has(k) && (e = strBucket(d, k)) !== undefined && !d.$m.has(e));
  if (!empty && typeof k === "string" && d.$buckets !== null && !d.$m.has(k)) {
    if (e !== undefined) {
      const v = d.$m.get(e);
      dictDeleteEntry(d, e);
      return v;
    }
    if (dflt !== undefined) return dflt;
    throw markRaised(T.KeyError(k));
  }
  const kh = empty ? undefined : dictKeyHash(d, k);
  const v = empty ? undefined : dictGet(d, k, kh);
  if (v === undefined) {
    if (dflt !== undefined) return dflt;
    throw markRaised(T.KeyError(k));
  }
  dictDelete(d, k, kh);
  return v;
});
method(dict, "popitem", (d: PyDict) => {
  if (d.$m.size === 0) throw markRaised(T.KeyError("popitem(): dictionary is empty"));
  const mk = [...d.$m.keys()].pop();
  const k = dictKeyOf(d, mk);
  const v = d.$m.get(mk);
  // (the entry itself removed, its key not hashed again, as CPython's popitem)
  dictDeleteEntry(d, mk);
  return tuple([k, v]);
});
method(dict, "update", (d: PyDict, other: any = undefined) => {
  if (other !== undefined) O.dictUpdate(d, other);
  return null;
});
dict.$dict.get("update").$kw = (pos: any[], names: string[], values: any[]) => {
  const d = pos[0];
  if (pos.length > 2) raise(T.TypeError, `update expected at most 1 argument, got ${pos.length - 1}`);
  if (pos.length > 1) O.dictUpdate(d, pos[1]);
  names.forEach((n, i) => dictSet(d, n, values[i]));
  return null;
};
method(dict, "copy", (d: PyDict) => O.dictCopy(d));
method(dict, "clear", (d: PyDict) => {
  dictClear(d);
  return null;
});
function dictFromKeys(pos: any[]): PyDict {
  const n = pos.length - 1;
  if (n < 1) raise(T.TypeError, `fromkeys expected at least 1 argument, got ${n}`);
  if (n > 2) raise(T.TypeError, `fromkeys expected at most 2 arguments, got ${n}`);
  const [cls, keys, v = null] = pos;
  const d = callObj(cls, []);
  if (cls === dict) O.forEach(keys, (k) => dictSet(d, k, v));
  else O.forEach(keys, (k) => O.setitem(d, k, v));
  return d;
}
const fromKeys = positionalArray(pyfn((...pos: any[]) => dictFromKeys(pos), "fromkeys"), dictFromKeys);
fromKeys.$kw = (pos: any[], names: string[]) => {
  if (names.length) raise(T.TypeError, "dict.fromkeys() takes no keyword arguments");
  return dictFromKeys(pos);
};
dict.$dict.set("fromkeys", new PyClassMethod(fromKeys));
method(dict, "__len__", (d: PyDict) => d.$m.size);
method(dict, "__getitem__", (d: PyDict, k: any) => O.dictGetitem(d, k));
method(dict, "__setitem__", (d: PyDict, k: any, v: any) => (dictSet(d, k, v), null));
method(dict, "__delitem__", (d: PyDict, k: any) => {
  if (!dictDelete(d, k)) throw markRaised(T.KeyError(k));
  return null;
});
method(dict, "__contains__", (d: PyDict, k: any) => dictGet(d, k) !== undefined);
method(dict, "__iter__", (d: PyDict) => new O.DictIter(d));
method(dict, "__eq__", (d: PyDict, o: any) => (o instanceof PyDict ? O.dictEquals(d, o) : NotImplemented));
method(dict, "__ne__", (d: PyDict, o: any) => (o instanceof PyDict ? !O.dictEquals(d, o) : NotImplemented));
method(dict, "__or__", (d: PyDict, o: any) => {
  if (!(o instanceof PyDict)) return NotImplemented;
  const r = dictCall(d);
  O.dictUpdate(r, o);
  return r;
});
method(dict, "__ror__", (d: PyDict, o: any) => {
  if (!(o instanceof PyDict)) return NotImplemented;
  const r = dictCall(o);
  O.dictUpdate(r, d);
  return r;
});
method(dict, "__ior__", (d: PyDict, o: any) => (O.dictUpdate(d, o), d));
method(dict, "__repr__", (d: PyDict) => dictRepr(d));
dict.$dict.set("__hash__", null);

// ------------------------------------------------------------------ set, frozenset

const set = builtinType("set", [object], (x: any = undefined) => O.newSet(x));
const frozenset = builtinType("frozenset", [object], (x: any = undefined) =>
  // (an exact frozenset is itself; another set or frozenset, a subclass's too, is copied from its own
  // items, never through a subclass's __iter__, as CPython's set_update_internal)
  x instanceof O.PySet ? (x.$frozen && x.$cls === T.frozenset ? x : O.newSet(O.setItems(x), true)) : O.newSet(x, true));
class FrozenBase extends O.PySet {
  constructor() {
    super();
    this.$frozen = true;
  }
}
set.$jsBase = O.PySet;
frozenset.$jsBase = FrozenBase;
method(set, "__init__", (s: O.PySet, it: any = undefined) => {
  dictClear(s.$d);
  if (it !== undefined) O.forEach(it, (v) => O.setAdd(s, v));
  return null;
});
allocator(frozenset, (cls: PyType, it: any = undefined) => {
  const s = cls === frozenset ? O.newSet(undefined, true) : new cls.$ctor!();
  if (it !== undefined) O.forEach(it, (v) => O.setAdd(s, v));
  return s;
});
Object.defineProperty(O.PySet.prototype, "$cls", {
  get(this: O.PySet) {
    return this.$frozen ? frozenset : set;
  },
});
const asSet = (x: any) => (x instanceof O.PySet ? x : O.newSet(x));
// (CPython's setobject algorithms for the methods taking several operands: a set operand by its stored members (a
// subclass's __iter__ unused) with their stored hashes; any other iterable item by item, each key hashed once, an
// intersection or subset test stopping as soon as it knows, as CPython 3.14's)
const isSetArg = (x: any) => x instanceof O.PySet;
function setIntersect1(so: O.PySet, other: any): O.PySet {
  const r = O.newSet(undefined, so.$frozen);
  if (isSetArg(other)) return O.setOp(so, other, "and");
  const n = so.$d.$m.size;
  const it = O.iter(other);
  for (let v = it.$next(), i = 1; v !== DONE; v = it.$next(), i++) {
    if ((i & 1023) === 0) O.pollInterrupt();
    // (an unhashable item raises as its hash does, without the "as a set element" context: CPython's
    // set_intersection hashes it with PyObject_Hash)
    let kh: Hash | undefined;
    try {
      kh = dictKeyHash(so.$d, v);
    } catch (e) {
      const x = toPyExc(e);
      const m = typeOf(x) === T.TypeError ? /^cannot use '[^']*' as a set element \(([\s\S]*)\)$/.exec(String(getattr(x, "args", [""])[0] ?? "")) : null;
      if (m) raise(T.TypeError, m[1]);
      throw e;
    }
    if (dictGet(so.$d, v, kh) !== undefined) {
      dictSet(r.$d, v, true, kh);
      if (r.$d.$m.size === n) break;
    }
  }
  return r;
}
// (so less other's members, in place, each removed as it is reached: CPython's set_difference_update_internal)
function setDiscardAll(so: O.PySet, other: any): void {
  if (other === so) return void dictClear(so.$d);
  if (isSetArg(other)) {
    // (an operand more than 8 times larger replaced by its intersection with so, as CPython's: so's members kept)
    if (other.$d.$m.size >> 3 > so.$d.$m.size) other = O.setOp(so, other, "and");
    for (const [k, h] of O.setEntries(other)) dictDelete(so.$d, k, h);
    return;
  }
  const it = O.iter(other);
  for (let v = it.$next(), i = 1; v !== DONE; v = it.$next(), i++) {
    if ((i & 1023) === 0) O.pollInterrupt();
    dictDelete(so.$d, v);
  }
}
function setUnionInto(r: O.PySet, other: any): void {
  if (isSetArg(other)) return O.setMergeInto(r, other);
  O.forEach(other, (v) => O.setAdd(r, v));
}
const setMethods = (cls: PyType, mutable: boolean) => {
  method(cls, "copy", (s: O.PySet) => O.setCopy(s));
  // (each also as an array of its arguments, for s.union(*xs) of any length: BIG_CALL)
  const union = (a: any[]) => {
    const r = O.setCopy(a[0]);
    for (let i = 1; i < a.length; i++) {
      if ((i & 1023) === 0) O.pollInterrupt(); // (Stop reaches a long argument list)
      setUnionInto(r, a[i]);
    }
    return r;
  };
  const intersection = (a: any[]) => {
    if (a.length === 1) return O.setCopy(a[0]);
    let r: O.PySet = a[0];
    for (let i = 1; i < a.length; i++) {
      if ((i & 1023) === 0) O.pollInterrupt();
      r = setIntersect1(r, a[i]);
    }
    return r;
  };
  const difference = (a: any[]) => {
    const so: O.PySet = a[0];
    if (a.length === 1) return O.setCopy(so);
    // (the first operand a set: set_difference, which of the two it iterates by their sizes; then each further one
    // removed from the result)
    let r: O.PySet;
    if (isSetArg(a[1])) r = O.setOp(so, a[1], "sub");
    else {
      r = O.setCopy(so);
      setDiscardAll(r, a[1]);
    }
    for (let i = 2; i < a.length; i++) {
      if ((i & 1023) === 0) O.pollInterrupt();
      setDiscardAll(r, a[i]);
    }
    return r;
  };
  for (const [name, f] of [["union", union], ["intersection", intersection], ["difference", difference]] as const) {
    positionalArray(method(cls, name, (s: O.PySet, ...others: any[]) => f([s, ...others])), f);
  }
  method(cls, "symmetric_difference", (s: O.PySet, o: any) => O.setOp(s, asSet(o), "xor"));
  // (a set by its members; another iterable until it is known: a subset once every member is found, not a superset
  // at the first item missing, not disjoint at the first item shared)
  method(cls, "issubset", (s: O.PySet, o: any) => {
    if (isSetArg(o)) return O.setSubset(s, o);
    const n = s.$d.$m.size, found = O.newSet();
    const it = O.iter(o);
    for (let v = it.$next(), i = 1; v !== DONE; v = it.$next(), i++) {
      if ((i & 1023) === 0) O.pollInterrupt();
      // issubset hashes iterable items directly. Unlike issuperset, it
      // propagates a hash failure without the set-element context.
      const kh = typeof v === "string" ? undefined : O.hashKey(v);
      if (dictGet(s.$d, v, kh) !== undefined) {
        dictSet(found.$d, v, true, kh);
        if (found.$d.$m.size === n) return true;
      }
    }
    return found.$d.$m.size === n;
  });
  method(cls, "issuperset", (s: O.PySet, o: any) => {
    if (isSetArg(o)) return O.setSubset(o, s);
    const it = O.iter(o);
    for (let v = it.$next(), i = 1; v !== DONE; v = it.$next(), i++) {
      if ((i & 1023) === 0) O.pollInterrupt();
      if (dictGet(s.$d, v) === undefined) return false;
    }
    return true;
  });
  method(cls, "isdisjoint", (s: O.PySet, o: any) => {
    // (an exact set or frozenset by its members; a subclass, as CPython's set_isdisjoint, through its iterator)
    if (isSetArg(o) && (typeOf(o) === set || typeOf(o) === frozenset)) {
      const [x, y] = o.$d.$m.size <= s.$d.$m.size ? [o, s] : [s, o];
      for (const [k, h] of O.setEntries(x)) if (dictGet(y.$d, k, h) !== undefined) return false;
      return true;
    }
    const it = O.iter(o);
    for (let v = it.$next(), i = 1; v !== DONE; v = it.$next(), i++) {
      if ((i & 1023) === 0) O.pollInterrupt();
      if (dictGet(s.$d, v) !== undefined) return false;
    }
    return true;
  });
  method(cls, "__len__", (s: O.PySet) => s.$d.$m.size);
  method(cls, "__contains__", O.setLookup, null, [2, 2]);
  method(cls, "__iter__", (s: O.PySet) => new O.SetIter(s.$d));
  method(cls, "__repr__", (s: O.PySet) => setRepr(s));
  method(cls, "__eq__", (s: O.PySet, o: any) => (o instanceof O.PySet ? s.$d.$m.size === o.$d.$m.size && O.setSubset(s, o) : NotImplemented));
  // (the binary operators, reflected too, and for a set the in-place ones,
  // as CPython's slots: what a subclass inherits, CORR-A2B-1, -2)
  for (const [op, f] of [["__and__", "and"], ["__or__", "or"], ["__sub__", "sub"], ["__xor__", "xor"]] as const) {
    method(cls, op, (s: O.PySet, o: any) => (o instanceof O.PySet ? O.setOp(s, o, f) : NotImplemented));
    method(cls, "__r" + op.slice(2), (s: O.PySet, o: any) => (o instanceof O.PySet ? O.setOp(o, s, f) : NotImplemented));
    if (mutable) method(cls, "__i" + op.slice(2), (s: O.PySet, o: any) => (o instanceof O.PySet ? O.setInplace(s, o, f) : NotImplemented));
  }
  method(cls, "__le__", (s: O.PySet, o: any) => (o instanceof O.PySet ? cls.$dict.get("issubset")(s, o) : NotImplemented));
  method(cls, "__ge__", (s: O.PySet, o: any) => (o instanceof O.PySet ? cls.$dict.get("issuperset")(s, o) : NotImplemented));
  method(cls, "__lt__", (s: O.PySet, o: any) => (o instanceof O.PySet ? s.$d.$m.size < o.$d.$m.size && cls.$dict.get("issubset")(s, o) : NotImplemented));
  method(cls, "__gt__", (s: O.PySet, o: any) => (o instanceof O.PySet ? s.$d.$m.size > o.$d.$m.size && cls.$dict.get("issuperset")(s, o) : NotImplemented));
  if (!mutable) {
    method(cls, "__hash__", O.hashFrozensetExact);
    return;
  }
  cls.$dict.set("__hash__", null);
  method(cls, "add", (s: O.PySet, x: any) => (O.setAdd(s, x), null));
  method(cls, "discard", (s: O.PySet, x: any) => (O.setLookup(s, x, true), null));
  method(cls, "remove", (s: O.PySet, x: any) => {
    if (!O.setLookup(s, x, true)) throw markRaised(T.KeyError(x));
    return null;
  });
  method(cls, "pop", (s: O.PySet) => {
    const it = s.$d.$m.keys().next();
    if (it.done) throw markRaised(T.KeyError("pop from an empty set"));
    const k = dictKeyOf(s.$d, it.value);
    dictDelete(s.$d, k);
    return k;
  });
  method(cls, "clear", (s: O.PySet) => (dictClear(s.$d), null));
  const update = (a: any[]) => {
    const s: O.PySet = a[0];
    for (let i = 1; i < a.length; i++) {
      if ((i & 1023) === 0) O.pollInterrupt();
      setUnionInto(s, a[i]);
    }
    return null;
  };
  positionalArray(method(cls, "update", (s: O.PySet, ...others: any[]) => update([s, ...others])), update);
  method(cls, "symmetric_difference_update", (s: O.PySet, o: any) => (O.setReplace(s, O.setOp(s, asSet(o), "ixor")), null));
  // (the receiver's contents replaced only once every operand is done, as CPython's: an error leaves it as it was)
  const intersectionUpdate = (a: any[]) => (O.setReplace(a[0], intersection(a)), null);
  positionalArray(method(cls, "intersection_update", (s: O.PySet, ...os: any[]) => intersectionUpdate([s, ...os])), intersectionUpdate);
  // (each operand's members removed as they are reached, as CPython's set_difference_update)
  const differenceUpdate = (a: any[]) => {
    for (let i = 1; i < a.length; i++) {
      if ((i & 1023) === 0) O.pollInterrupt();
      setDiscardAll(a[0], a[i]);
    }
    return null;
  };
  positionalArray(method(cls, "difference_update", (s: O.PySet, ...os: any[]) => differenceUpdate([s, ...os])), differenceUpdate);
};
setMethods(set, true);
setMethods(frozenset, false);

// ------------------------------------------------------------------ range, slice

export class PyRange {
  constructor(public start: number, public stop: number, public step: number) {}
  get length(): number {
    const { start, stop, step } = this;
    if (step > 0) return start < stop ? Math.floor((stop - start - 1) / step) + 1 : 0;
    return start > stop ? Math.floor((start - stop - 1) / -step) + 1 : 0;
  }
}
// Ranges whose arguments do not all fit in doubles use BigInt arithmetic.
export class PyBigRange {
  constructor(public start: bigint, public stop: bigint, public step: bigint) {}
  get length(): bigint {
    const { start, stop, step } = this;
    if (step > 0n) return start < stop ? (stop - start - 1n) / step + 1n : 0n;
    return start > stop ? (start - stop - 1n) / -step + 1n : 0n;
  }
  at(i: bigint): any {
    return O.normBig(this.start + i * this.step);
  }
}
class BigRangeIter {
  n = 0;
  constructor(public cur: bigint, public left: bigint, public step: bigint) {}
  $next(): any {
    if (this.left <= 0n) return DONE;
    if ((++this.n & 65535) === 0) O.pollInterrupt();
    const v = this.cur;
    this.cur += this.step;
    this.left--;
    return O.normBig(v);
  }
}
// (CPython's iterator over a range past a C long: longrange_iterator)
class LongRangeIter extends BigRangeIter {}
const LONG_HI = 9223372036854775807n, LONG_LO = -9223372036854775808n;
const fitsLong = (v: bigint) => v >= LONG_LO && v <= LONG_HI;
// (CPython's range_iter and range_reverse: a range_iterator when start, stop, step, the length and the last
// step taken all fit in a C long, else a longrange_iterator)
function bigRangeIter(r: PyBigRange, reverse: boolean): BigRangeIter {
  const { start, stop, step } = r, n = r.length;
  let small = fitsLong(start) && fitsLong(stop) && fitsLong(step) && n <= LONG_HI;
  if (small && !reverse && n > 0n) small = step > 0n ? stop <= LONG_HI - (step - 1n) : stop >= LONG_LO + (-1n - step);
  if (small && reverse) small = step !== LONG_LO && (step > 0n ? start >= LONG_LO + step : start <= LONG_HI + step);
  const Cls = small ? BigRangeIter : LongRangeIter;
  return reverse ? new Cls(start + (n - 1n) * step, n, -step) : new Cls(start, n, step);
}
const rangeArg = (v: any) => O.index(v);
// (a range's slice, as CPython's compute_slice: exact, from the slice's
// _PySlice_GetLongIndices, so a step past 2**53 stays an exact int)
function rangeSlice(start: bigint, step: bigint, n: bigint, k: O.PySlice): any {
  const [a, b, st] = O.sliceLongIndices(k, n);
  return makeRange(O.normBig(start + a * step), O.normBig(start + b * step), O.normBig(st * step));
}
// (CPython's range_contains/index/count: an exact int or a bool by arithmetic; anything else, an int subclass too,
// by searching the range's items for one equal to it, _PySequence_IterSearch)
const rangeExactInt = (x: any) => typeof x === "boolean" || (typeof x === "number" && isInt(x)) || typeof x === "bigint";
const rangeSearch = (r: any, x: any, mode: "contains" | "index" | "count"): any => {
  const it = O.iter(r);
  let i = 0, n = 0;
  for (let v = it.$next(); v !== DONE; v = it.$next(), i++) {
    if ((i & 65535) === 65535) O.pollInterrupt();
    if (v === x || O.truth(O.eq(v, x))) {
      if (mode === "contains") return true;
      if (mode === "index") return i;
      n++;
    }
  }
  if (mode === "contains") return false;
  // (the search's own message, as CPython's _PySequence_IterSearch)
  if (mode === "index") raise(T.ValueError, "sequence.index(x): x not in sequence");
  return n;
};
// (CPython's range_hash: hash((len, None, None)) when empty, hash((len, start, None)) for one item, else
// hash((len, start, step)): equal ranges hash alike)
const rangeHash = (n: any, start: any, step: any) =>
  O.hashTupleOf(Number(n) === 0 ? [n, null, null] : Number(n) === 1 ? [n, start, null] : [n, start, step]);
// (whether a range's span, stop - start, is past the doubles' exact integers)
function rangeSpanWide(a: any, b: any): boolean {
  if (typeof a === "bigint" || typeof b === "bigint") {
    const v = BigInt(b) - BigInt(a);
    return v > 9007199254740991n || v < -9007199254740991n;
  }
  return Math.abs(b - a) > 9007199254740991;
}
export function makeRange(a: any, b: any = undefined, c: any = undefined): any {
  const args = b === undefined ? [0, rangeArg(a), 1] : [rangeArg(a), rangeArg(b), c === undefined ? 1 : rangeArg(c)];
  if (Number(args[2]) === 0) raise(T.ValueError, "range() arg 3 must not be zero");
  // (the BigInt form when an argument, or the span from start to stop, is past the doubles' exact integers: a
  // length or an index computed in doubles there would round)
  if (args.some((x) => typeof x === "bigint") || rangeSpanWide(args[0], args[1])) return new PyBigRange(BigInt(args[0]), BigInt(args[1]), BigInt(args[2]));
  return new PyRange(args[0] as number, args[1] as number, args[2] as number);
}
const bigRangeMethods: Record<string, (r: PyBigRange, ...a: any[]) => any> = {
  __iter__: (r) => bigRangeIter(r, false),
  __reversed__: (r) => bigRangeIter(r, true),
  __len__: (r) => {
    const n = r.length;
    if (n > 9223372036854775807n) raise(T.OverflowError, "Python int too large to convert to C ssize_t");
    return O.normBig(n);
  },
  __contains__: (r, x) => {
    if (!rangeExactInt(x)) return rangeSearch(r, x, "contains");
    const v = BigInt(x);
    const inside = r.step > 0n ? v >= r.start && v < r.stop : v <= r.start && v > r.stop;
    return inside && (v - r.start) % r.step === 0n;
  },
  __getitem__: (r, k) => {
    const n = r.length;
    if (k instanceof O.PySlice) return rangeSlice(r.start, r.step, n, k);
    let i = BigInt(O.index(k));
    if (i < 0n) i += n;
    if (i < 0n || i >= n) raise(T.IndexError, "range object index out of range");
    return r.at(i);
  },
  index: (r, x) => {
    if (!rangeExactInt(x)) return rangeSearch(r, x, "index");
    if (!bigRangeMethods.__contains__(r, x)) raise(T.ValueError, "range.index(x): x not in range");
    return O.normBig((BigInt(x) - r.start) / r.step);
  },
  count: (r, x) => (rangeExactInt(x) ? (bigRangeMethods.__contains__(r, x) ? 1 : 0) : rangeSearch(r, x, "count")),
  __bool__: (r) => r.length !== 0n,
  __repr__: (r) => (r.step === 1n ? `range(${r.start}, ${r.stop})` : `range(${r.start}, ${r.stop}, ${r.step})`),
  __hash__: (r) => rangeHash(O.normBig(r.length), O.normBig(r.start), O.normBig(r.step)),
};
const range = builtinType("range", [object], makeRange);
(range as any).$collFlag = "seq";
bindClass(PyRange, range);
bindClass(PyBigRange, range);
getset(range, "start", (r) => (typeof r.start === "bigint" ? O.normBig(r.start) : r.start));
getset(range, "stop", (r) => (typeof r.stop === "bigint" ? O.normBig(r.stop) : r.stop));
getset(range, "step", (r) => (typeof r.step === "bigint" ? O.normBig(r.step) : r.step));
method(range, "__iter__", (r: PyRange) => new O.RangeIter(r.start, r.stop, r.step));
method(range, "__reversed__", (r: PyRange) => {
  const n = r.length;
  return new O.RangeIter(r.start + (n - 1) * r.step, r.start - r.step, -r.step);
});
method(range, "__len__", (r: PyRange) => r.length);
method(range, "__bool__", (r: PyRange) => r.length !== 0);
method(range, "__contains__", (r: PyRange, x: any) => {
  if (!rangeExactInt(x)) return rangeSearch(r, x, "contains");
  x = Number(x);
  const inside = r.step > 0 ? x >= r.start && x < r.stop : x <= r.start && x > r.stop;
  return inside && (x - r.start) % r.step === 0;
});
method(range, "__getitem__", (r: PyRange, k: any) => {
  if (k instanceof O.PySlice) return rangeSlice(BigInt(r.start), BigInt(r.step), BigInt(r.length), k);
  return r.start + O.seqIndex(k, r.length, "range object") * r.step;
});
method(range, "index", (r: PyRange, x: any) => {
  if (!rangeExactInt(x)) return rangeSearch(r, x, "index");
  if (!O.truth(range.$dict.get("__contains__")(r, x))) raise(T.ValueError, "range.index(x): x not in range");
  return (Number(x) - r.start) / r.step;
});
method(range, "count", (r: PyRange, x: any) => (rangeExactInt(x) ? (O.truth(range.$dict.get("__contains__")(r, x)) ? 1 : 0) : rangeSearch(r, x, "count")));
method(range, "__repr__", (r: PyRange) => (r.step === 1 ? `range(${r.start}, ${r.stop})` : `range(${r.start}, ${r.stop}, ${r.step})`));
method(range, "__eq__", (r: PyRange, o: any) => {
  if (!(o instanceof PyRange)) return NotImplemented;
  const n = r.length;
  if (n !== o.length) return false;
  return n === 0 || (r.start === o.start && (n === 1 || r.step === o.step));
});
method(range, "__hash__", (r: PyRange) => rangeHash(r.length, r.start, r.step));

const sliceType = builtinType("slice", [object], (a: any, b: any = undefined, c: any = undefined) => (b === undefined ? new O.PySlice(null, a, null) : new O.PySlice(a, b, c ?? null)));
bindClass(O.PySlice, sliceType);
getset(sliceType, "start", (s) => s.start);
getset(sliceType, "stop", (s) => s.stop);
getset(sliceType, "step", (s) => s.step);
// (exact, as CPython's slice_indices: _PySlice_GetLongIndices)
method(sliceType, "indices", (s: O.PySlice, n: any) => {
  const len = BigInt(O.index(n));
  if (len < 0n) raise(T.ValueError, "length should not be negative");
  return tuple(O.sliceLongIndices(s, len).map(O.normBig));
});
method(sliceType, "__repr__", (s: O.PySlice) => `slice(${repr(s.start)}, ${repr(s.stop)}, ${repr(s.step)})`);
// (hashable and ordered as CPython 3.12+'s: by (start, stop, step), compared as tuples; the hash is slice_hash's)
method(sliceType, "__hash__", (s: O.PySlice) => O.hashSliceOf([s.start, s.stop, s.step]));
for (const [name, cmp] of [["__eq__", O.eq], ["__ne__", O.ne], ["__lt__", O.lt], ["__le__", O.le], ["__gt__", O.gt], ["__ge__", O.ge]] as const) {
  method(sliceType, name, (s: O.PySlice, o: any) => (o instanceof O.PySlice ? cmp(tuple([s.start, s.stop, s.step]), tuple([o.start, o.stop, o.step])) : NotImplemented));
}

// ------------------------------------------------------------------ bytes, bytearray

const Ty_lookup = (x: any, name: string) => lookupType(typeOf(x), name);
// bytes()'s and bytearray()'s encoding and errors are str, checked before
// anything else (a bytearray is not emptied), as CPython's argument parsing
function codecArgs(array: boolean, encoding: any, errors: any): [any, any] {
  const str = (v: any, what: string) => {
    if (v === undefined || typeof v === "string") return v;
    if (isinstance(v, T.str)) return unbox(v);
    return raise(T.TypeError, `${array ? "bytearray" : "bytes"}() argument '${what}' must be str, not ${v === null ? "None" : typeName(v)}`);
  };
  return [str(encoding, "encoding"), str(errors, "errors")];
}
// (`reserve`, if given, is told each length the result grows to before it
// is allocated or extended: bytearray.__init__ under an export refuses there,
// after one item of an iterable, as CPython's, never materializing it all)
// CPython's PyObject_Bytes, as int.from_bytes reads its argument: bytes as
// they are; an object's __bytes__, which must give bytes; a str refused;
// a buffer's bytes; each item of a list, tuple or other iterable through
// __index__, in range(0, 256); anything else "cannot convert"
function objectBytes(x: any): Uint8Array {
  if (x instanceof PyBytes && !(x instanceof PyByteArray) && typeOf(x) === T.bytes) return x.a.subarray(0, x.n);
  // (the type's __bytes__ as a special method: a staticmethod, a
  // classmethod, a property or any descriptor bound as CPython binds it, a
  // metaclass's for a class, a None one a TypeError when called;
  // the correctness review's CORR-E6D-1)
  const f = O.lookupSpecial(x, "__bytes__");
  if (f !== undefined) {
    const r = f(x);
    if (!(r instanceof PyBytes) || r instanceof PyByteArray) raise(T.TypeError, `__bytes__ returned non-bytes (type ${typeName(r)})`);
    return r.a.subarray(0, r.n);
  }
  const cannot = () => raise(T.TypeError, `cannot convert '${typeName(x)}' object to bytes`);
  if (typeof x === "string" || isinstance(x, T.str)) cannot();
  const buf = O.bufferOf(x);
  if (buf !== undefined) return buf;
  let it: any;
  try {
    it = O.iter(x);
  } catch (e: any) {
    if (isinstance(toPyExc(e), T.TypeError)) cannot();
    throw e;
  }
  const out: number[] = [];
  const END = {};
  for (let i = 0; ; i++) {
    if ((i & 65535) === 65535) O.pollInterrupt();
    const v = O.next(it, END);
    if (v === END) break;
    const d = O.index(v);
    if (!(d >= 0 && d < 256)) raise(T.ValueError, "bytes must be in range(0, 256)");
    out.push(Number(d));
  }
  return Uint8Array.from(out);
}
// (extend: bytearray.extend's source, a buffer or an iterable, never a count, its refusal "can't extend")
function toBytes(x: any, encoding: any = undefined, errors: any = undefined, array = false, reserve?: (n: number) => void, tn?: string, extend = false): Uint8Array {
  [encoding, errors] = codecArgs(array, encoding, errors);
  if (x !== undefined && typeof x !== "string" && isinstance(x, T.str)) x = unbox(x);
  if (typeof x !== "string") {
    // (with no source too: bytes(encoding='ascii') is TypeError, as CPython's)
    if (encoding !== undefined) raise(T.TypeError, "encoding without a string argument");
    if (errors !== undefined) raise(T.TypeError, "errors without a string argument");
  }
  if (x === undefined) return new Uint8Array(0);
  if (typeof x === "string") {
    if (encoding === undefined) raise(T.TypeError, "string argument without an encoding");
    return encode(x, encoding, errors ?? "strict").a;
  }
  if (encoding !== undefined) raise(T.TypeError, typeof x === "string" ? "" : "encoding without a string argument");
  if (O.isPyInt(x)) {
    // (CPython's own bounds only: past Py_ssize_t an OverflowError, and for
    // bytes past it less a bytes object's header; else as many bytes as the
    // host can allocate, a MemoryError saying so when it can't)
    const n = typeof x === "bigint" ? x : BigInt(Number(x));
    // (named by the object's own type, as CPython's PyNumber_AsSsize_t: an __index__ object's, an int subclass's)
    if (n > 9223372036854775807n || n < -9223372036854775808n) raise(T.OverflowError, `cannot fit '${tn ?? typeName(x)}' into an index-sized integer`);
    if (n < 0n) raise(T.ValueError, "negative count");
    if (!array && n > 9223372036854775807n - 33n) raise(T.OverflowError, "byte string is too large");
    const what = `${array ? "bytearray" : "bytes"}(${n})`;
    if (n > 9007199254740991n) raise(T.MemoryError, `${what}: past JavaScript's limit of 2**53 - 1 bytes`);
    reserve?.(Number(n));
    try {
      return new Uint8Array(Number(n));
    } catch (e: any) {
      // (the engine's own largest byte array, below JavaScript's limit (JavaScriptCore's: 4 GiB, and "Out of memory"): no memory ran out; else its refusal to allocate,
      //  as V8's "Array buffer allocation failed" and other engines' words for it; never a call stack's RangeError,
      //  which is a RecursionError (object.ts toPyExc))
      if (e instanceof RangeError && (/Invalid typed array length|invalid array length/i.test(e.message) || (e.message === "Out of memory" && n > 2n ** 32n))) raise(T.MemoryError, `${what}: past the largest byte array this JavaScript engine makes`);
      if (e instanceof RangeError && !/call stack/.test(e.message)) raise(T.MemoryError, `${what}: the computer couldn't give the ${n} bytes it needed`);
      throw e;
    }
  }
  // an object with __index__ is a count, and so is each item, as in CPython:
  // the special method resolved as any other (a staticmethod or classmethod
  // too), each item converted as it is fetched (bytes of Sage's Rational 4/2
  // was "not iterable")
  const index = (v: any): any => {
    if (O.isPyInt(v)) return typeof v === "boolean" ? +v : v;
    if (typeof v !== "object" || v === null) return undefined;
    const f = O.lookupSpecial(v, "__index__");
    if (f === undefined) return undefined;
    const r = f(v);
    // (a strict int subclass, bool among them: with CPython's DeprecationWarning)
    if (typeof r === "boolean" || (r instanceof PrimBox && isinstance(r, int))) return O.intResult("__index__", r);
    if (O.isPyInt(r)) return r;
    return { bad: r };
  };
  // (a count first, before the buffer, as CPython's bytes_new and bytearray_init: bytes(np.array(3)) is three zero
  // bytes; a TypeError from __index__, or a non-int it returns, is no count, and the buffer and iteration follow;
  // never for bytearray.extend)
  if (!extend && typeof x === "object" && x !== null && O.lookupSpecial(x, "__index__") !== undefined) {
    let n: any;
    try {
      n = index(x);
    } catch (e: any) {
      if (!isinstance(toPyExc(e), T.TypeError)) throw e;
    }
    if (n !== undefined && !(typeof n === "object" && "bad" in n)) return toBytes(n, undefined, undefined, array, reserve, typeName(x));
  }
  // (an ndarray is a buffer in NumPy: its raw bytes, never its items one byte each; null, it has none here; before the
  // exporters, its __buffer__, for memoryview, being refused)
  const raw = O.ndarrayBytes.of?.(x, extend);
  if (raw === null) raise(T.TypeError, extend ? `can't set bytearray slice from ${typeName(x)}` : `cannot convert '${typeName(x)}' object to ${array ? "bytearray" : "bytes"}`);
  if (raw !== undefined) return raw;
  // (a Python-level exporter (PEP 688) through its __buffer__(0), a bytes subclass's own too, the view released after
  // with __release_buffer__; then the runtime's own buffers)
  if (pyExporter(x)) {
    // (the constructors ask for any buffer, a strided one too; extend for a contiguous one)
    if (!extend) {
      const b = O.bytesHooks.take(x, true)!;
      const r = b[0].slice();
      b[1]();
      return r;
    }
    const view = O.lookupSpecial(x, "__buffer__")(x, 0);
    if (typeOf(view) !== T.memoryview) raise(T.TypeError, "__buffer__ returned non-memoryview object");
    const got = (O.bufferViewOf(view) ?? raise(T.BufferError, "memoryview: underlying buffer is not C-contiguous")).slice();
    if (lookupType(typeOf(x), "__release_buffer__") !== undefined) O.lookupSpecial(x, "__release_buffer__")(x, view);
    return got;
  }
  const buf = O.bufferOf(x);
  if (buf !== undefined) return buf.slice();
  // (bytes() consults __bytes__ before this, bytesFromDunder; bytearray() never does)
  // (an object whose iterator can't be had for a TypeError, whatever raised it: "cannot convert", as CPython's
  // (bytearray.extend's "can't extend"), not iter()'s own TypeError)
  let it: any;
  try {
    it = O.iter(x);
  } catch (e: any) {
    if (isinstance(toPyExc(e), T.TypeError))
      raise(T.TypeError, extend ? `can't extend bytearray with ${typeName(x)}` : `cannot convert '${typeName(x)}' object to ${array ? "bytearray" : "bytes"}`);
    throw e;
  }
  const out: number[] = [];
  const END = {};
  for (;;) {
    const v = O.next(it, END);
    if (v === END) break;
    const n = index(v);
    if (n === undefined) raise(T.TypeError, `'${typeName(v)}' object cannot be interpreted as an integer`);
    if (typeof n === "object") raise(T.TypeError, `__index__ returned non-int (type ${typeName(n.bad)})`);
    if (n < 0 || n > 255) raise(T.ValueError, array ? "byte must be in range(0, 256)" : "bytes must be in range(0, 256)");
    reserve?.(out.length + 1);
    out.push(Number(n));
  }
  return Uint8Array.from(out);
}
// (bytes(x) without an encoding or errors consults x's __bytes__ first, before the str refusal, the int count and the
// buffer, as CPython's bytes_new: a bytes subclass's override is used, an int subclass's too; its result must be bytes
// (a bytearray is refused) and is returned as it is, a subclass's bytes copied by its own constructor (subclassable).
// bytearray(x) never consults it)
function bytesFromDunder(x: any, enc: any, errors: any): PyBytes | undefined {
  if (x === undefined || enc !== undefined || errors !== undefined || (typeof x !== "object" && typeof x !== "function") || x === null) return undefined;
  const f = O.lookupSpecial(x, "__bytes__");
  if (f === undefined) return undefined;
  const r = f(x);
  if (!(r instanceof PyBytes) || r instanceof PyByteArray) raise(T.TypeError, `__bytes__ returned non-bytes (type ${typeName(r)})`);
  bytesBorrowed = r;
  return r;
}
// (the object bytes() last returned from __bytes__, someone else's: a subclass's constructor copies it rather than
// re-typing it, as bytes_subtype_new)
let bytesBorrowed: any = undefined;
const bytesType = builtinType("bytes", [object], (x: any = undefined, enc: any = undefined, errors: any = undefined) => bytesFromDunder(x, enc, errors) ?? new PyBytes(toBytes(x, enc, errors)));
const bytearray = builtinType("bytearray", [object], (x: any = undefined, enc: any = undefined, errors: any = undefined) => new PyByteArray(toBytes(x, enc, errors, true)));
bindClass(PyBytes, bytesType);
bindClass(PyByteArray, bytearray);
// (PyBytes_Check: a bytes, not a bytearray)
const ownBytes = (x: any): boolean => x instanceof PyBytes && !(x instanceof PyByteArray);
// bytes.__bytes__, as CPython's: the object itself when it is exactly bytes, else a plain bytes copy (super().__bytes__()
// in a subclass's override)
method(bytesType, "__bytes__", (b: PyBytes) => (typeOf(b) === bytesType ? b : new PyBytes(b.a.slice(0, b.n))));
for (const bt of [bytesType, bytearray]) {
  method(bt, "decode", (b: PyBytes, encoding: any = "utf-8", errors: any = "strict") => decode(b, encoding, errors), sig(["self", "encoding", "errors"]));
  clinicMethod(bt, "hex", ["sep", "bytes_per_sep"], 0, (b: PyBytes, sep: any = undefined, bps: any = undefined) => bytesHex(b.a.subarray(0, b.n), sep, bps));
  method(bt, "__contains__", (b: PyBytes, x: any) => O.bytesContains(b, x));
  // translate(table, /, delete=b'') as CPython's: table a 256-byte buffer or
  // None, delete a buffer, each C-contiguous (a strided memoryview is
  // CPython's BufferError); the result the receiver's base type (an exact
  // bytes left as it was is itself); CPython's argument messages
  // (each buffer held until the result is made, then released in order)
  const contiguous = (x: any, held: (() => void)[]): Uint8Array => {
    const b = O.bytesHooks.take(x);
    if (b === undefined) return AC.bufferArg(x);
    held.push(b[1]);
    return b[0];
  };
  const withHeld = <R>(run: (held: (() => void)[]) => R): R => {
    const held: (() => void)[] = [];
    try {
      return run(held);
    } finally {
      releaseAll(held);
    }
  };
  const translate = (b: PyBytes, table: any, del: any) => withHeld((held) => {
    // (bytes.translate reads a bytes object, a subclass's too, as it is, never by its __buffer__)
    const readable = (x: any): Uint8Array => (bt === bytesType && ownBytes(x) ? x.a.subarray(0, x.n) : contiguous(x, held));
    const t = table === null ? null : readable(table);
    if (t !== null && t.length !== 256) raise(T.ValueError, "translation table must be 256 characters long");
    const drop = new Uint8Array(256);
    if (del !== undefined) for (const v of readable(del)) drop[v] = 1;
    const src = b.a.subarray(0, b.n), out = new Uint8Array(b.n);
    let n = 0, same = true;
    for (let i = 0; i < src.length; i++) {
      const v = src[i];
      if (drop[v]) {
        same = false;
        continue;
      }
      const w = t === null ? v : t[v];
      if (w !== v) same = false;
      out[n++] = w;
    }
    if (same && typeOf(b) === bytesType) return b;
    return bt === bytearray ? new PyByteArray(out.slice(0, n)) : new PyBytes(out.slice(0, n));
  });
  const arity = (k: number) => {
    if (k === 0) raise(T.TypeError, "translate() takes at least 1 positional argument (0 given)");
    if (k > 2) raise(T.TypeError, `translate() takes at most 2 arguments (${k} given)`);
  };
  const tr: any = (b: PyBytes, ...a: any[]) => (arity(a.length), translate(b, a[0], a[1]));
  tr.$kw = (pos: any[], names: string[], values: any[]) => {
    const [b, ...a] = pos;
    // (as CPython's argument clinic: no positional argument, then too many
    // arguments in all, then the keywords' names)
    if (a.length === 0) arity(0);
    arity(a.length + names.length);
    let del: any = a[1];
    for (let i = 0; i < names.length; i++) {
      if (names[i] !== "delete") unexpectedKeyword("translate", names[i], ["delete"]);
      del = values[i];
    }
    return translate(b, a[0], del);
  };
  method(bt, "translate", tr);
  // maketrans(frm, to, /), a static method: the 256-byte table that maps
  // frm's bytes to to's, a bytes for either type
  const mk: any = pyfn((...a: any[]) => {
    if (a.length !== 2) raise(T.TypeError, `maketrans expected 2 arguments, got ${a.length}`);
    return withHeld((held) => {
      const frm = contiguous(a[0], held), to = contiguous(a[1], held);
      if (frm.length !== to.length) raise(T.ValueError, "maketrans arguments must have same length");
      const out = new Uint8Array(256);
      for (let i = 0; i < 256; i++) out[i] = i;
      for (let i = 0; i < frm.length; i++) out[frm[i]] = to[i];
      return new PyBytes(out);
    });
  }, "maketrans");
  mk.__qualname__ = `${bt.$name}.maketrans`;
  mk.$builtinMethod = true;
  bt.$dict.set("maketrans", new PyStaticMethod(mk));
  method(bt, "__len__", (b: PyBytes) => b.n);
  method(bt, "__mul__", (b: PyBytes, n: any) => O.repeatBytes(b, O.ssizeCount(n)));
  method(bt, "__rmul__", (b: PyBytes, n: any) => O.repeatBytes(b, O.ssizeCount(n)));
  if (bt === bytearray) method(bt, "__imul__", (b: PyByteArray, n: any) => O.bytearrayInplaceRepeat(b, n, true));
  method(bt, "__iter__", (b: PyBytes) => new O.BytesIter(b));
  method(bt, "__getitem__", (b: PyBytes, k: any) => O.getitem(b, k));
  method(bt, "__repr__", (b: PyBytes) => {
    const text = bytesRepr(b.a.subarray(0, b.n), bt === bytearray);
    return bt === bytearray ? `${typeOf(b).$name}(${text})` : text;
  });
  // Byte string conversion uses the base representation even when a subclass
  // overrides __repr__; its own __str__ override is still dispatched normally.
  method(bt, "__str__", (b: PyBytes) => bt.$dict.get("__repr__")(b));
  method(bt, "count", (b: PyBytes, x: any) => (O.isPyInt(x) ? b.a.subarray(0, b.n).filter((v) => v === Number(x)).length : decode(b, "latin1").split(decode(x, "latin1")).length - 1));
  method(bt, "find", (b: PyBytes, x: any) => (O.isPyInt(x) ? b.a.subarray(0, b.n).indexOf(Number(x)) : decode(b, "latin1").indexOf(decode(x, "latin1"))));
  method(bt, "startswith", (b: PyBytes, x: PyBytes) => decode(b, "latin1").startsWith(decode(x, "latin1")));
  method(bt, "endswith", (b: PyBytes, x: PyBytes) => decode(b, "latin1").endsWith(decode(x, "latin1")));
  method(bt, "join", (b: PyBytes, items: any) => new (bt === bytesType ? PyBytes : PyByteArray)(encode(O.toArray(items).map((x: PyBytes) => decode(x, "latin1")).join(decode(b, "latin1")), "latin1").a));
}
// A buffer as PyObject_GetBuffer(PyBUF_SIMPLE) gives one, for a comparison, with its release: a Python-level
// exporter's (PEP 688, a bytes, bytearray or str subclass's own too) through its __buffer__(0), a view that isn't a
// contiguous memoryview refused with no release, as slot_bf_getbuffer; else contiguous (a strided or released
// memoryview: none); any failure none, its error cleared, as bytearray_richcompare clears it
const NO_RELEASE = () => {};
// (the memory of x held where it is until the release, as a Py_buffer holds it: a bytearray or array, x itself or the
// one a memoryview is of, is not re-sized meanwhile, and the view not released)
const pin = (x: any): (() => void) => {
  const view = typeOf(x) === T.memoryview ? x : undefined, of = view === undefined ? x : view.obj;
  const o = of instanceof PyByteArray || (O.arrayHooks.cls !== null && of instanceof O.arrayHooks.cls) ? of : undefined;
  if (view === undefined && o === undefined) return NO_RELEASE;
  if (view !== undefined) view.$exports++;
  if (o !== undefined) o.$exports++;
  return () => {
    if (view !== undefined) view.$exports--;
    if (o !== undefined) o.$exports--;
  };
};
// (every buffer held released in the order taken, one whose release fails with a KeyboardInterrupt or a Stop too)
const releaseAll = (held: (() => void)[]): void => {
  let failed: { e: any } | null = null;
  for (const release of held) {
    try {
      release();
    } catch (e) {
      failed ??= { e };
    }
  }
  if (failed !== null) throw failed.e;
};
// (a Python exception from __release_buffer__ is CPython's unraisable one: reported there, the result kept; a
// KeyboardInterrupt, a Stop, and a runtime fault or limit go on, as bytes.fromhex's)
const keptThroughRelease = (e: any) => e !== null && typeof e === "object" && isinstance(e, T.BaseException) && !isinstance(e, T.KeyboardInterrupt);
function simpleBuffer(s: any): [Uint8Array, () => void] | undefined {
  // (an ndarray's raw bytes, when it is C-contiguous)
  const raw = O.ndarrayBytes.of?.(s, true);
  if (raw !== undefined) return raw === null ? undefined : [raw, NO_RELEASE];
  if (!pyExporter(s)) {
    if (s instanceof PyBytes) return [s.a.subarray(0, s.n), pin(s)];
    const v = O.bufferViewOf(s);
    return v === undefined ? undefined : [v, pin(s)];
  }
  try {
    return exportedBuffer(s);
  } catch (e) {
    if (!keptThroughRelease(e)) throw e;
    return undefined;
  }
}
const notContiguous = (x: any): never =>
  typeOf(x) === T.memoryview && x.released ? raise(T.ValueError, "operation forbidden on released memoryview object") : raise(T.BufferError, "memoryview: underlying buffer is not C-contiguous");
// (a Python exporter's, with whatever error it has)
function exportedBuffer(s: any): [Uint8Array, () => void] {
  const view = O.lookupSpecial(s, "__buffer__")(s, 0);
  if (typeOf(view) !== T.memoryview) raise(T.TypeError, "__buffer__ returned non-memoryview object");
  const buf: Uint8Array = O.bufferViewOf(view) ?? notContiguous(view);
  const unpin = pin(view);
  const release = () => {
    unpin();
    // (a class statement's own __release_buffer__ only, as the join's: bytearray's built-in one is for a direct call)
    const rel = lookupType(typeOf(s), "__release_buffer__");
    if (rel === undefined || rel === lookupType(bytearray, "__release_buffer__")) return;
    try {
      O.lookupSpecial(s, "__release_buffer__")(s, view);
    } catch (e) {
      if (!keptThroughRelease(e)) throw e;
    }
  };
  return [buf, release];
}
// (PyObject_CheckBuffer: an exporter at all, one whose export would be refused, a strided or released memoryview,
// included)
// (an array whose bytes are apart, NumPy's, copied; a memoryview or a Python exporter of such has none)
const plainBuffer = (s: any): [Uint8Array, () => void] | undefined => {
  if (typeOf(s) === T.memoryview || pyExporter(s)) return undefined;
  const b = O.bufferOf(s);
  return b === undefined ? undefined : [b, NO_RELEASE];
};
O.bytesHooks.cleared = (e) => keptThroughRelease(e);
O.bytesHooks.pin = pin;
O.bytesHooks.take = (x, apart = false) => {
  const t = typeOf(x);
  if (t === bytesType || t === bytearray) return [x.a.subarray(0, x.n), pin(x)];
  if (!isBuffer(x)) return undefined;
  const copied = (v: any): [Uint8Array, () => void] => [O.bufferOf(v)!.slice(), NO_RELEASE];
  const raw = O.ndarrayBytes.of?.(x, true);
  if (raw) return [raw, NO_RELEASE];
  if (raw === null) {
    const all = O.ndarrayBytes.of?.(x, false);
    if (all) return apart ? [all, NO_RELEASE] : raise(T.ValueError, "ndarray is not C-contiguous");
    return undefined; // (a string or object array's storage has another layout here)
  }
  if (!pyExporter(x)) return simpleBuffer(x) ?? plainBuffer(x) ?? (apart ? copied(x) : notContiguous(x));
  if (!apart) return exportedBuffer(x);
  // (through a memoryview: a Python __buffer__'s own errors, and its release)
  const m = callObj(T.memoryview, [x]), release = () => void callObj(getattr(m, "release"), []);
  const b = O.bufferViewOf(m);
  if (b !== undefined) {
    const unpin = pin(m);
    return [b, () => (unpin(), release())];
  }
  const c = copied(m);
  release();
  return c;
};
const isBuffer = (s: any): boolean =>
  s instanceof PyBytes || isinstance(s, T.memoryview) || lookupType(typeOf(s), "__buffer__") !== undefined || O.bufferOf(s) !== undefined;

// bytes' comparisons, as CPython's bytes_richcompare: a bytes (a subclass's instance too) against a bytes, else
// NotImplemented; bytearray's, as bytearray_richcompare: against any buffer (a str subclass's __buffer__ too). The
// contents compared here, so a subclass's own override is reached by the reflected dispatch (richCompare), not
// bypassed.
const bytesOrder = (x: Uint8Array, y: Uint8Array): number => {
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
};
for (const [op, test] of [["__eq__", (c: number) => c === 0], ["__ne__", (c: number) => c !== 0], ["__lt__", (c: number) => c < 0],
  ["__le__", (c: number) => c <= 0], ["__gt__", (c: number) => c > 0], ["__ge__", (c: number) => c >= 0]] as const) {
  method(bytesType, op, (b: PyBytes, o: any) => (o instanceof PyBytes && !(o instanceof PyByteArray) ? test(bytesOrder(b.a.subarray(0, b.n), o.a.subarray(0, o.n))) : NotImplemented));
  method(bytearray, op, (b: PyBytes, o: any) => {
    // (no hook runs for an operand that is no buffer at all, as PyObject_CheckBuffer is asked first)
    if (!isBuffer(o)) return NotImplemented;
    // (both buffers taken, self's first, compared, then released in that order: a release hook sees the result made)
    const x = simpleBuffer(b);
    if (x === undefined) return NotImplemented;
    let y: [Uint8Array, () => void] | undefined;
    try {
      y = simpleBuffer(o);
      return y === undefined ? NotImplemented : test(bytesOrder(x[0], y[0]));
    } finally {
      try {
        x[1]();
      } finally {
        if (y !== undefined) y[1]();
      }
    }
  });
}
method(bytesType, "__add__", O.concatBytes);
method(bytearray, "__add__", O.concatBytes);
method(bytesType, "__hash__", (b: PyBytes) => O.hashAny(decode(b, "latin1")) ^ 0x5bd1e995);
method(bytesType, "__getnewargs__", (b: PyBytes) => tuple([new PyBytes(b.a.slice(0, b.n))]));
bytearray.$dict.set("__hash__", null);
method(bytearray, "__setitem__", (b: PyByteArray, k: any, v: any) => (O.setitem(b, k, v), null));
method(bytearray, "__delitem__", (b: PyByteArray, k: any) => (O.bytearrayDel(b, k), null));
const grow = (b: PyByteArray, extra: number) => {
  if (b.n + extra > b.a.length) {
    const a = new Uint8Array(Math.max(16, (b.n + extra) * 2));
    a.set(b.a.subarray(0, b.n));
    b.a = a;
  }
};
// (b += x is in place, as CPython's bytearray_iconcat: every name of b sees it, and a loop of them is linear)
method(bytearray, "__iadd__", (b: PyByteArray, x: any) => {
  const add = O.bufferOf(x);
  // (x's own __radd__ is asked before the concatenation is refused, as CPython's +=)
  if (add === undefined) return NotImplemented;
  const n = add.length;
  if (n === 0) return b;
  checkResizable(b);
  // (CPython holds x's buffer while it re-sizes b: b += b is refused)
  if (x === b) raise(T.BufferError, "Existing exports of data: object cannot be re-sized");
  grow(b, n);
  b.a.set(add, b.n);
  b.n += n;
  return b;
});
method(bytearray, "append", (b: PyByteArray, x: any) => {
  const v = O.byteValue(x);
  checkResizable(b);
  grow(b, 1);
  b.a[b.n++] = v;
  return null;
});
// (each as CPython's Objects/bytearrayobject.c: the arguments converted first, an index past either end clamped, a
// re-size refused while the buffer is exported)
method(bytearray, "insert", (b: PyByteArray, index: any, item: any) => {
  let i = Number(AC.ssizeArg(index));
  const v = O.byteValue(item);
  checkResizable(b);
  if (i < 0) i = Math.max(0, i + b.n);
  if (i > b.n) i = b.n;
  grow(b, 1);
  b.a.copyWithin(i + 1, i, b.n++);
  b.a[i] = v;
  return null;
});
method(bytearray, "remove", (b: PyByteArray, value: any) => {
  const v = O.byteValue(value);
  const i = b.a.subarray(0, b.n).indexOf(v);
  if (i < 0) raise(T.ValueError, "value not found in bytearray");
  checkResizable(b);
  b.a.copyWithin(i, i + 1, b.n--);
  return null;
});
method(bytearray, "reverse", (b: PyByteArray) => {
  b.a.subarray(0, b.n).reverse();
  return null;
});
method(bytearray, "clear", (b: PyByteArray) => {
  if (b.n === 0) return null;
  checkResizable(b);
  b.a = new Uint8Array(0);
  b.n = 0;
  return null;
});
method(bytearray, "copy", (b: PyByteArray) => new PyByteArray(b.a.slice(0, b.n)));
// (Python 3.14's: the bytes added are zeros)
method(bytearray, "resize", (b: PyByteArray, size: any) => {
  const given = AC.ssizeArg(size), n = Number(given);
  if (n < 0) raise(T.ValueError, `Can only resize to positive sizes, got ${given}`);
  if (n === b.n) return null;
  checkResizable(b);
  if (n > b.n) {
    if (n > 2 ** 33) raise(T.MemoryError);
    grow(b, n - b.n);
    b.a.fill(0, b.n, n);
  }
  b.n = n;
  return null;
});
// b += x in place, so that every name of b sees it, as CPython's bytearray_iconcat: x a C-contiguous buffer, any
// failure to have one a TypeError; b itself is a buffer exported while b is re-sized
method(bytearray, "__iadd__", (b: PyByteArray, x: any) => {
  // (never an ndarray's: NumPy adds the items there)
  const buf = isBuffer(x) && O.ndarrayBytes.of?.(x, true) === undefined ? simpleBuffer(x) : undefined;
  if (buf === undefined) return raise(T.TypeError, `can't concat ${typeName(x)} to ${typeName(b)}`);
  try {
    const n = buf[0].length;
    if (n === 0) return b;
    checkResizable(b);
    grow(b, n);
    b.a.set(buf[0], b.n);
    b.n += n;
    return b;
  } finally {
    buf[1]();
  }
});
method(bytearray, "extend", (b: PyByteArray, x: any) => {
  if (typeof x === "string" || x instanceof StrLayout) {
    // (its items as any iterable's; a str's own, of which none is an integer)
    const out: number[] = [], it = O.iter(x);
    for (let v = it.$next(); v !== DONE; v = it.$next()) {
      if (typeof v === "string") raise(T.TypeError, `expected iterable of integers; got: '${typeName(x)}'`);
      out.push(O.byteValue(v));
    }
    x = new PyBytes(Uint8Array.from(out));
  } else if (!(x instanceof PyBytes) && isBuffer(x)) {
    const b = simpleBuffer(x) ?? plainBuffer(x) ?? raise(T.TypeError, `can't set bytearray slice from ${typeName(x)}`);
    x = new PyBytes(b[0].slice());
    b[1]();
  }
  // an iterable of bytes, never a count (extend(5) added five zero bytes)
  if (O.isPyInt(x) || (typeof x === "object" && x !== null && O.bufferOf(x) === undefined
      && lookupDunder(x, "__iter__") === undefined && lookupDunder(x, "__getitem__") === undefined)) {
    raise(T.TypeError, `can't extend bytearray with ${typeName(x)}`);
  }
  const add = toBytes(x, undefined, undefined, true, undefined, undefined, true);
  // (only a real re-size is refused while exported: extending by nothing
  // is not one, CORR-185-1)
  if (add.length === 0) return null;
  checkResizable(b);
  grow(b, add.length);
  b.a.set(add, b.n);
  b.n += add.length;
  return null;
});
method(bytearray, "pop", (b: PyByteArray, i: any = -1) => {
  // (bytearray.pop(index=-1), as CPython's: the index converted first, then the empty and range checks)
  let j = Number(AC.ssizeArg(i));
  if (b.n === 0) raise(T.IndexError, "pop from empty bytearray");
  if (j < 0) j += b.n;
  if (j < 0 || j >= b.n) raise(T.IndexError, "pop index out of range");
  checkResizable(b);
  const v = b.a[j];
  b.a.copyWithin(j, j + 1, b.n);
  b.n--;
  return v;
});

// ------------------------------------------------------------------ iterators

// Iterator vocabulary:
// - $next() is the internal step: a value or DONE (the exhaustion sentinel).
// - __next__ is the Python boundary: a value or a raised StopIteration.
// - O.lastStop.e carries a source's StopIteration, including its payload,
//   across the internal DONE return. Clear it before starting a new step.
// Stored fields retain their runtime names: it/its = source iterator(s),
// i = counter/index, f = callable, a/get = reverse sequence/accessor.

// Expose an internal iterator class as a Python type.
export function iteratorType(name: string, jsClass: any, call?: (...a: any[]) => any): PyType {
  const iteratorClass = builtinType(name, [object], call ?? (() => raise(T.TypeError, `cannot create '${name}' instances`)));
  bindClass(jsClass, iteratorClass);
  method(iteratorClass, "__iter__", (iterator: any) => iterator);
  method(iteratorClass, "__next__", (iterator: any) => {
    O.lastStop.e = null;
    const value = iterator.$next();
    if (value === DONE) throw O.lastStop.e ?? markRaised(T.StopIteration());
    return value;
  });
  return iteratorClass;
}
iteratorType("list_iterator", O.ListIter);
iteratorType("tuple_iterator", O.TupleIter);
// (a range too long for doubles iterates as a range_iterator while it fits in a C long, as CPython's)
bindClass(BigRangeIter, iteratorType("range_iterator", O.RangeIter));
iteratorType("longrange_iterator", LongRangeIter);
iteratorType("str_ascii_iterator", O.StrIter);
iteratorType("dict_keyiterator", O.DictIter);
iteratorType("dict_valueiterator", O.DictValueIter);
iteratorType("dict_itemiterator", O.DictItemIter);
iteratorType("dict_reversekeyiterator", O.DictRevIter);
iteratorType("set_iterator", O.SetIter);
iteratorType("bytes_iterator", O.BytesIter);
iteratorType("generator_wrapper", O.GenIter);
// Python's "iterator" is its __getitem__ adapter. ProtoIter wraps Python
// iterators internally; iter() exposes the original Python object instead.
bindClass(O.ProtoIter, iteratorType("iterator", O.GetitemIter));

// One below Number.MAX_SAFE_INTEGER: at this boundary and beyond, use O.add,
// which handles integer promotion to bigint.
const ENUMERATE_NATIVE_INCREMENT_LIMIT = 9007199254740990;

export class Enumerate {
  constructor(public it: any, public i: any) {}
  $next(): any {
    // (each source step's StopIteration its own: a stale one, left by a loop the step ran, cleared first)
    O.lastStop.e = null;
    const value = this.it.$next();
    if (value === DONE) return DONE;
    const result = tuple([this.i, value]);
    this.i = typeof this.i === "number" && this.i < ENUMERATE_NATIVE_INCREMENT_LIMIT ? this.i + 1 : O.add(this.i, 1);
    return result;
  }
}
// Convert start through __index__ before obtaining the source iterator.
// Only an omitted start defaults to zero; explicit None must be converted.
const enumNew = (iterable: any, start: any): Enumerate => {
  const startIndex = start === undefined ? 0 : O.index(start);
  return new Enumerate(O.iter(iterable), startIndex);
};
const enumerate = iteratorType("enumerate", Enumerate, (iterable: any, start: any = undefined) => enumNew(iterable, start));
enumerate.$kw = (pos, names, values) => {
  const [iterable, start] = bindArgs("enumerate", sig(["iterable", "start"]), pos, names, values);
  return enumNew(iterable, start);
};

// Earlier sources have already yielded on this row. If a later source ends,
// report it immediately; do not probe any following sources. If the first
// source ends, probe the others in order and stop at the first extra value.
function strictEnd(name: string, iterators: any[], endedIndex: number): any {
  const precedingArguments = (count: number) => `argument${count === 1 ? " " : "s 1-"}${count}`;
  if (endedIndex > 0) raise(T.ValueError, `${name}() argument ${endedIndex + 1} is shorter than ${precedingArguments(endedIndex)}`);
  for (let index = 1; index < iterators.length; index++) {
    if (iterators[index].$next() !== DONE) raise(T.ValueError, `${name}() argument ${index + 1} is longer than ${precedingArguments(index)}`);
  }
  // All sources ended together. Python raises a fresh, valueless
  // StopIteration here, so discard the sources' saved exceptions.
  O.lastStop.e = null;
  return DONE;
}

// Admission order is observable through strict.__bool__: validate keyword
// count, then names, then convert truth. Callers obtain source iterators later;
// map also checks its positional argument count only after this function.
function strictKeyword(name: "zip" | "map", names: string[], values: any[]): boolean {
  if (names.length > 1) raise(T.TypeError, `${name}() takes at most 1 keyword argument (${names.length} given)`);
  for (const keyword of names) if (keyword !== "strict") unexpectedKeyword(name, keyword, ["strict"]);
  let strict = false;
  names.forEach((_keyword, index) => (strict = O.truth(values[index])));
  return strict;
}

export class Zip {
  constructor(public its: any[], public strict: boolean) {}
  $next(): any {
    const iterators = this.its;
    if (iterators.length === 0) return DONE;
    const values = new Array(iterators.length);
    for (let index = 0; index < iterators.length; index++) {
      O.lastStop.e = null;
      const value = iterators[index].$next();
      // Earlier values stay consumed; later sources are untouched unless
      // strictEnd must check them after the first source ends.
      if (value === DONE) return this.strict ? strictEnd("zip", iterators, index) : DONE;
      values[index] = value;
    }
    return tuple(values);
  }
}
const zip = iteratorType("zip", Zip, (...iterables: any[]) => new Zip(iterables.map(O.iter), false));
zip.$kw = (pos, names, values) => {
  const strict = strictKeyword("zip", names, values);
  return new Zip(pos.map(O.iter), strict);
};
(zip as any).$kwPos = true; // Route arbitrary-length positional calls through the keyword adapter too.

export class MapIter {
  constructor(public f: any, public its: any[], public strict = false) {}
  $next(): any {
    const args = new Array(this.its.length);
    for (let index = 0; index < this.its.length; index++) {
      O.lastStop.e = null;
      const value = this.its[index].$next();
      if (value === DONE) return this.strict ? strictEnd("map", this.its, index) : DONE;
      args[index] = value;
    }
    // Call only after every source yielded; exhaustion never invokes f.
    const mapping = this.f;
    return typeof mapping === "function" ? mapping(...args) : callObj(mapping, args);
  }
}
const map = iteratorType("map", MapIter, (mapping: any, ...iterables: any[]) => {
  if (iterables.length === 0) raise(T.TypeError, "map() must have at least two arguments.");
  return new MapIter(mapping, iterables.map(O.iter));
});
map.$kw = (pos, names, values) => {
  const strict = strictKeyword("map", names, values);
  if (pos.length < 2) raise(T.TypeError, "map() must have at least two arguments.");
  return new MapIter(pos[0], pos.slice(1).map(O.iter), strict);
};
(map as any).$kwPos = true;

export class FilterIter {
  constructor(public f: any, public it: any) {}
  $next(): any {
    for (;;) {
      // (each source step's StopIteration its own: one a predicate's loop left, cleared first)
      O.lastStop.e = null;
      const value = this.it.$next();
      if (value === DONE) return DONE;
      if (this.f === null ? O.truth(value) : O.truth(callObj(this.f, [value]))) return value;
    }
  }
}
iteratorType("filter", FilterIter, (predicate: any, iterable: any) => new FilterIter(predicate, O.iter(iterable)));

// (a list's item past its end, read by reversed's getter: CPython's
// IndexError, which ends the iteration)
const PAST_END = {};
export class ReversedIter {
  // (its fields and methods are the runtime's, $-named, so that a subclass's
  // instance may have attributes of any name, as CPython's: $a the sequence,
  // $i the next index, $get the item getter, $size the sequence's current
  // length for __length_hint__, a list's storage, as list's own reverse
  // iterator, else len())
  $fresh = false;
  constructor(public $a: any, public $i: number, public $get: (i: number) => any, public $size: () => number) {}
  // As CPython's reversed_next: the item at the index taken before the read,
  // and then that index less one (a getter that calls next on the same
  // iterator reads the same index again, and the outer read still moves on
  // by one from where it started). An IndexError or StopIteration from
  // reading it ends the iteration; any other error is raised and ends it
  // too. Once ended, the sequence is dropped, and the iteration stays ended
  // however the sequence grows. (Before, a list cleared or shortened under
  // the iterator gave a SystemError, and a getter's error was skipped over.)
  $next(): any {
    const index = this.$i;
    if (index >= 0) {
      let item: any;
      try {
        item = this.$get(index);
      } catch (e: any) {
        this.$end();
        const x = toPyExc(e);
        if (isinstance(x, T.IndexError) || isinstance(x, T.StopIteration)) return DONE;
        throw e;
      }
      if (item !== PAST_END) {
        this.$i = index - 1;
        return item;
      }
    }
    this.$end();
    return DONE;
  }
  $end(): void {
    this.$i = -1;
    this.$a = null;
    this.$get = () => PAST_END;
    this.$size = () => 0;
  }
}
const storedReversed = (a: any[]) => new ((a as any).$t ? ReversedIter : ListRevIter)(a, a.length - 1, (index) => (index < a.length ? a[index] : PAST_END), () => a.length);
iteratorType("reversed", ReversedIter, (sequence: any) => {
  // Retain the live array, with its initial length fixing the starting index.
  // (a list's own reverse iterator (ListRevIter), a tuple's the generic one, as CPython's: a tuple has no __reversed__)
  // (a subclass is asked for its __reversed__, below: its own, or list's)
  if (Array.isArray(sequence) && ((sequence as any).$cls === undefined || lookupType(typeOf(sequence), "__reversed__") === undefined)) return fresh(storedReversed(sequence));
  // r is the reverse hook; gi below is the item getter. These local names
  // also occur in existing native errors for non-callable hooks.
  const r = lookupType(typeOf(sequence), "__reversed__");
  if (r === null) raise(T.TypeError, `'${typeName(sequence)}' object is not reversible`);
  // (a hook's result as it is: never a subclass's instance, even an iterator reversed() made inside the hook)
  if (r !== undefined) {
    const hooked = O.lookupSpecial(sequence, "__reversed__")(sequence);
    if (hooked instanceof ReversedIter) hooked.$fresh = false;
    return hooked;
  }
  const gi = lookupType(typeOf(sequence), "__getitem__");
  if (gi === undefined) raise(T.TypeError, `'${typeName(sequence)}' object is not reversible`);
  if (typeof sequence === "string") {
    // Copy Unicode code points, rather than indexing UTF-16 code units.
    const codePoints = [...sequence];
    return fresh(new ReversedIter(codePoints, codePoints.length - 1, (index) => codePoints[index], () => codePoints.length));
  }
  const getitem = O.specialOf(sequence, gi, "__getitem__");
  return fresh(new ReversedIter(sequence, O.len(sequence) - 1, (index) => getitem(sequence, index), () => O.len(sequence)));
});
method(list, "__reversed__", storedReversed);
// (CPython's reversed_len and listreviter_len: the index taken first; 0
// once ended, without asking the sequence; else the items left, the
// sequence's current length asked each time, 0 if it is now shorter)
method(T.reversed, "__length_hint__", (it: ReversedIter) => {
  const index = it.$i;
  if (index < 0 || it.$a === null) return 0;
  const size = it.$size(), position = index + 1;
  return size < position ? 0 : position;
});

// `gen.throw(E)`, `gen.throw(E, v)`, `gen.throw(e)`.
// generator.throw(typ, val) as CPython's _gen_throw normalizes it: a class with no value (or None) instantiated
// bare, with a tuple called with its items, with an instance of it that instance, else called with the value; an
// instance with no separate value (or None) as it is, with one CPython's TypeError
export function throwable(e: any, v: any): any {
  if (isType(e)) {
    if (!e.$mro.includes(T.BaseException)) raise(T.TypeError, "exceptions must be classes or instances deriving from BaseException, not type");
    if (v === undefined || v === null) return e();
    if (isinstance(v, e)) return v;
    return isinstance(v, T.tuple) ? callObj(e, [...v]) : e(v);
  }
  if (e === null || typeof e !== "object" || !isinstance(e, T.BaseException)) raise(T.TypeError, `exceptions must be classes or instances deriving from BaseException, not ${typeName(e)}`);
  if (v !== undefined && v !== null) raise(T.TypeError, "instance exception may not have a separate value");
  return e;
}

// Generators are JS generator objects.
const generator = builtinType("generator", [object], () => raise(T.TypeError, "cannot create 'generator' instances"));
const genResult = (r: IteratorResult<any>) => {
  if (r.done) throw O.stopIteration(r.value);
  return r.value;
};
method(generator, "__iter__", (g: Generator) => g);
method(generator, "__next__", (g: Generator) => genResult(O.genStep(g, false, undefined)));
method(generator, "send", (g: Generator, v: any) => genResult(O.genStep(g, false, v)));
method(generator, "throw", (g: any, e: any, v: any = undefined, tb: any = undefined) => {
  let x: any;
  const args = v === undefined ? [e] : tb === undefined ? [e, v] : [e, v, tb];
  try {
    // (a third argument other than None: CPython's TypeError, checked first; no Sagebrush object is a traceback)
    if (tb !== undefined && tb !== null) raise(T.TypeError, "throw() third argument must be a traceback object");
    x = throwable(e, v);
  } catch (err: any) {
    // Invalid here, but a delegate's throw() may accept it: send a TypeError
    // that carries the original arguments (see yieldFrom).
    x = err;
    (args as any).invalid = err.args[0];
  }
  Object.defineProperty(x, "$rawThrow", { value: args, configurable: true, writable: true });
  if (!isinstance(x, T.GeneratorExit)) return genResult(O.genStep(g, true, x));
  const prev = O.closing.e;
  O.closing.e = x;
  try {
    return genResult(O.genStep(g, true, x));
  } finally {
    O.closing.e = prev;
  }
});
// close() throws GeneratorExit in at the paused yield, as CPython does, so
// `except GeneratorExit` and `finally` both see it.
method(generator, "close", (g: any) => {
  if (!g.$started) {
    g.$started = true;
    g.$finished = true;
    g.return(undefined);
    return null;
  }
  let r: IteratorResult<any>;
  const prev = O.closing.e;
  const ge = (O.closing.e = T.GeneratorExit());
  try {
    r = O.genStep(g, true, ge);
  } catch (e: any) {
    if (isinstance(e, T.GeneratorExit) || isinstance(e, T.StopIteration)) return null;
    throw e;
  } finally {
    O.closing.e = prev;
  }
  if (!r.done) raise(T.RuntimeError, "generator ignored GeneratorExit");
  return r.value ?? null;
});
getset(generator, "gi_running", (g: any) => g.$running === true);
getset(generator, "__name__", (g: any) => g.$fn?.__name__ ?? "<genexpr>");
getset(generator, "__qualname__", (g: any) => g.$fn?.__qualname__ ?? "<genexpr>");
method(generator, "__repr__", (g: any) => `<generator object ${g.$fn?.__qualname__ ?? "<genexpr>"} at 0x${O.id(g).toString(16)}>`);

// ------------------------------------------------------------------ dir

export function dir(x: any = undefined): any[] {
  if (!isType(x)) {
    const f = lookupType(typeOf(x), "__dir__");
    if (f !== undefined && f !== objectDir) {
      const r = O.toArray(O.lookupSpecial(x, "__dir__")(x));
      return r.sort((a, b) => (O.truth(O.lt(a, b)) ? -1 : O.truth(O.lt(b, a)) ? 1 : 0));
    }
  }
  return defaultDir(x);
}
function defaultDir(x: any): any[] {
  const names = new Set<string>();
  if (isType(x)) for (const c of x.$mro) for (const k of c.$dict.keys()) names.add(k);
  else {
    if (hasInstanceDict(x)) for (const k of attrNames(x)) names.add(k);
    for (const c of typeOf(x).$mro) for (const k of c.$dict.keys()) names.add(k);
  }
  return [...names].sort();
}

// Helpers for builtin modules.
export function lookupDunder(x: any, name: string): any {
  const f = lookupType(typeOf(x), name);
  if (typeof f === "function") return dunderFn(f);
  return f !== null && typeof f === "object" && f.asDunder !== undefined ? f.asDunder() : f;
}
// float(x) for objects with __float__/__index__, or undefined: the hooks
// dispatched as special methods, their results checked (a strict subclass's
// with a DeprecationWarning), as CPython's
export function floatCallSafe(x: any): number | undefined {
  const t = typeOf(x);
  if (lookupType(t, "__float__") !== undefined) return O.floatResult(x, O.lookupSpecial(x, "__float__")(x));
  if (lookupType(t, "__index__") !== undefined) {
    const n = O.intResult("__index__", O.lookupSpecial(x, "__index__")(x));
    return typeof n === "bigint" ? O.bigToFloat(n) : n;
  }
  return undefined;
}
// x.__float__(), its result checked, as a Python float: a NaN result's bits kept
function floatHook(x: any): any {
  const r = O.lookupSpecial(x, "__float__")(x);
  const v = O.floatResult(x, r);
  if (r instanceof FloatBox) return r;
  const bits = O.floatNanBits(r);
  return bits === undefined ? O.mkfloat(v) : O.floatFromBits(bits);
}
// PyFloat_AsDouble as a Python float, for the callers that read a NaN's bits (math.copysign): a float subclass's
// value, else as asDouble below, a __float__ result's NaN bits kept; else undefined
export function asDoubleBits(x: any): any {
  if (typeof x === "number" || x instanceof FloatBox) return x;
  if (typeOf(x).$mro.includes(float)) return unbox(x);
  if (typeof x !== "bigint" && typeof x !== "boolean" && lookupType(typeOf(x), "__float__") !== undefined) return floatHook(x);
  const v = asDouble(x);
  return v === undefined ? undefined : O.mkfloat(v);
}
// PyFloat_AsDouble: a float (a subclass's value too) or an exact int or bool
// as it is; else __float__ (an int subclass's override), else __index__;
// else undefined
export function asDouble(x: any): number | undefined {
  if (typeof x === "number" || typeof x === "bigint" || typeof x === "boolean" || x instanceof FloatBox || typeOf(x).$mro.includes(float)) return O.fv(x);
  return floatCallSafe(x);
}

// A builtin type for a runtime JS class, created by a builtin module.
export function builtinTypeFor(name: string, jsClass: any, module: string, call: (...a: any[]) => any): PyType {
  const t = builtinType(name, [object], call, module);
  bindClass(jsClass, t);
  return t;
}

// object.__class__ and object.__dict__ (a snapshot for now; writes through
// __dict__ are not reflected).
// (as CPython's object_set_class: a class; both classes a class statement made (a builtin type is immutable), unless
// both are ModuleType or its subclasses; then compatible_for_assignment, the same deallocator and layout. Ours: a
// class over a builtin's JS representation (a list's or an int's subclass) keeps its class)
getset(object, "__class__", (o) => typeOf(o), (o, c) => {
  if (!isType(c)) raise(T.TypeError, `__class__ must be set to a class, not '${typeName(c)}' object`);
  const old: any = typeOf(o);
  const modules = c.$mro.includes(moduleType) && old.$mro.includes(moduleType);
  // (over a layout classes add nothing to, _random.Random's, which is a mutable type itself in CPython: any two whose
  // CPython layouts agree; one of another layout is refused there, in CPython's words)
  const joins = (t: any): boolean => t.$jsBase?.$joins === true;
  if ((joins(old) || joins(c)) && (joins(old) || old.$heap === true) && (joins(c) || (c as any).$heap === true) && o !== null && typeof o === "object") {
    compatibleForAssignment(old, c, "__class__");
    if (c === old) return;
    if (joins(old) && joins(c) && c.$ctor !== null) {
      Object.setPrototypeOf(o, c.$ctor!.prototype);
      return;
    }
  }
  if ((!modules && ((c as any).$heap !== true || old.$heap !== true)) || c.$ctor === null || c.$jsBase !== null || old.$jsBase !== null || o === null || typeof o !== "object")
    raise(T.TypeError, "__class__ assignment only supported for mutable types or ModuleType subclasses");
  compatibleForAssignment(old, c, "__class__");
  Object.setPrototypeOf(o, c.$ctor!.prototype);
});
// (an instance's __dict__ descriptor, as CPython's lookup finds it along the MRO, in the class that gave its instances
// a dict over its base's (a builtin exception type's own): sys._clear_type_descriptors takes it out of a class, and an
// instance none of whose classes still has one has none to read, set or delete; its attributes are still its own)
const ownsDict = (c: any): boolean => (c.$heap === true ? c.$noDict !== true && !givesDict(c.$bestBase ?? object) : c === T.BaseException || c.$hasDict === true);
const dictCleared = (o: any): boolean => {
  const mro = typeOf(o).$mro;
  return mro.some((c: any) => c.$dictDescrCleared === true) && !mro.some((c: any) => ownsDict(c) && c.$dictDescrCleared !== true);
};
// (an instance whose classes' descriptor is cleared still has its attributes, and "__dict__" is then one of them as
// any other name, as CPython's generic getattr finds no descriptor: object.ts's genericGetattr, genericSetattr and
// genericDelattr pass it by, so x.__dict__ = d stores d and vars(x) reads it back; reached anyway, by super(), object's
// raises, and a class's own, saved from vars(C) before it was cleared, still reads and sets the instance's attributes)
setDictClearedOf(dictCleared);
const noDict = (o: any): never => raise(T.AttributeError, `'${typeName(o)}' object has no attribute '__dict__'`);
const dictOf = (o: any): any => (hasInstanceDict(o) ? instanceDict(o) : noDict(o));
const setDictOf = (o: any, v: any): void => {
  if (!hasInstanceDict(o)) noDict(o);
  if (isinstance(o, T.module)) raise(T.AttributeError, "readonly attribute");
  if (!(v instanceof PyDict)) raise(T.TypeError, `__dict__ must be set to a dictionary, not a '${typeName(v)}'`);
  // (the dict becomes the instance's own, as CPython's, never a copy: one that cannot be shared is refused in words,
  // nothing changed; design/python-deviations.md, "Assigning __dict__ shares the dict or refuses")
  const why = adoptInstanceDict(o, v);
  if (why !== null) raise(T.NotImplementedError, `assigning this dict to ${typeName(o)}.__dict__ is not supported in Sagebrush: ${why}, so the instance's attributes cannot share it`);
};
const delDictOf = (o: any): void => {
  if (!hasInstanceDict(o)) noDict(o);
  raise(T.TypeError, "cannot delete __dict__");
};
getset(object, "__dict__", (o) => (dictCleared(o) ? noDict(o) : dictOf(o)), (o, v) => (dictCleared(o) ? noDict(o) : setDictOf(o, v)), (o) => (dictCleared(o) ? noDict(o) : delDictOf(o)));
classDict = { get: dictOf, set: setDictOf, del: delDictOf };
for (const type of [staticmethod, classmethod]) getset(type, "__dict__", dictOf, setDictOf, delDictOf);

// bytes/bytearray methods that mirror str methods run the str version on a
// latin-1 view and convert results back to the receiver's type.
{
  const latin = (x: any): any => {
    if (x instanceof PyBytes) return decode(x, "latin1");
    if (Array.isArray(x)) return (x as any).$t ? tuple(x.map(latin)) : x.map(latin);
    return x;
  };
  const back = (x: any, Cls: any): any => {
    if (typeof x === "string") return new Cls(encode(x, "latin1").a);
    // (an ASCII method's bytes, its own copy)
    if (x instanceof Uint8Array) return new Cls(x);
    if (Array.isArray(x)) return (x as any).$t ? tuple(x.map((v) => back(v, Cls))) : x.map((v) => back(v, Cls));
    return x;
  };
  const latinOf = (b: Uint8Array): string => Buffer.from(b.buffer, b.byteOffset, b.length).toString("latin1");
  // (the methods' arguments by kind, converted in CPython's clinic order: b
  // bytes-like, b? bytes-like or None, c a fill byte, i a Py_ssize_t, t a C
  // int (a tab size), p a truth value (PyObject_IsTrue: splitlines' keepends), * as it is; a kind ending in ! after all the others, as an
  // object the method itself converts: split's sep after maxsplit)
  const BYTES_ARGS: Record<string, string[]> = {
    split: ["b?!", "i"], rsplit: ["b?!", "i"], strip: ["b?"], lstrip: ["b?"], rstrip: ["b?"], partition: ["b"], rpartition: ["b"],
    replace: ["b", "b", "i"], removeprefix: ["b"], removesuffix: ["b"], center: ["i", "c"], ljust: ["i", "c"], rjust: ["i", "c"],
    zfill: ["i"], expandtabs: ["t"], splitlines: ["p"],
  };
  const names = ["split", "rsplit", "strip", "lstrip", "rstrip", "partition", "rpartition", "replace", "index", "rindex", "find", "rfind", "count", "startswith", "endswith", "upper", "lower", "splitlines", "center", "ljust", "rjust", "zfill", "isdigit", "isalpha", "isspace", "isalnum", "isupper", "islower", "istitle", "isascii", "title", "capitalize", "swapcase", "removeprefix", "removesuffix", "expandtabs", "join"];
  // (the methods whose bytes semantics are ASCII's, as CPython's bytes_methods.c: only A-Z and a-z are letters and
  // change case, 0-9 digits, space, \t, \n, \r, \v and \f whitespace, and \n, \r and \r\n line ends; any other
  // byte, 0x80-0xff too, is neither and stays as it is.  Each takes the receiver's bytes and the arguments as
  // converted for str's; undefined, with explicit chars or a separator, is str's method on the latin-1 view)
  // (each on the bytes in place, by value: no copy of the input, never a JS string, one pass, as CPython's)
  const lo = (k: number) => k >= 97 && k <= 122, up = (k: number) => k >= 65 && k <= 90, dig = (k: number) => k >= 48 && k <= 57;
  const ws = (k: number) => k === 32 || (k >= 9 && k <= 13);
  const all = (b: Uint8Array, p: (k: number) => boolean) => {
    if (b.length === 0) return false;
    for (let i = 0; i < b.length; i++) if (!p(b[i])) return false;
    return true;
  };
  // (has a letter of one case and none of the other)
  const onlyCase = (b: Uint8Array, want: (k: number) => boolean, other: (k: number) => boolean) => {
    let seen = false;
    for (let i = 0; i < b.length; i++) {
      if (other(b[i])) return false;
      if (want(b[i])) seen = true;
    }
    return seen;
  };
  // (a copy with each byte mapped by f(byte, index))
  const mapB = (b: Uint8Array, f: (k: number, i: number) => number) => {
    const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = f(b[i], i);
    return out;
  };
  const toUp = (k: number) => (lo(k) ? k - 32 : k), toLo = (k: number) => (up(k) ? k + 32 : k);
  // (unchanged, the input view itself: the wrapper returns the receiver or copies it)
  const stripB = (b: Uint8Array, left: boolean, right: boolean) => {
    let i = 0, j = b.length;
    if (left) while (i < j && ws(b[i])) i++;
    if (right) while (j > i && ws(b[j - 1])) j--;
    return i === 0 && j === b.length ? b : b.slice(i, j);
  };
  // (the pieces made as the scan goes: past nsplit words the rest is one piece, so memory is the result's)
  const splitB = (b: Uint8Array, nsplit: number): Uint8Array[] => {
    const out: Uint8Array[] = [];
    let i = 0;
    const n = b.length;
    while (i < n) {
      while (i < n && ws(b[i])) i++;
      if (i >= n) break;
      if (nsplit >= 0 && out.length === nsplit) {
        out.push(b.slice(i));
        break;
      }
      let j = i;
      while (j < n && !ws(b[j])) j++;
      out.push(b.slice(i, j));
      i = j;
    }
    return out;
  };
  const rsplitB = (b: Uint8Array, nsplit: number): Uint8Array[] => {
    const out: Uint8Array[] = [];
    let j = b.length;
    while (j > 0) {
      while (j > 0 && ws(b[j - 1])) j--;
      if (j <= 0) break;
      if (nsplit >= 0 && out.length === nsplit) {
        out.push(b.slice(0, j));
        break;
      }
      let i = j;
      while (i > 0 && !ws(b[i - 1])) i--;
      out.push(b.slice(i, j));
      j = i;
    }
    return out.reverse();
  };
  const ASCII: Record<string, (b: Uint8Array, ...a: any[]) => any> = {
    upper: (b) => mapB(b, toUp),
    lower: (b) => mapB(b, toLo),
    swapcase: (b) => mapB(b, (k) => (lo(k) ? k - 32 : up(k) ? k + 32 : k)),
    capitalize: (b) => mapB(b, (k, i) => (i === 0 ? toUp(k) : toLo(k))),
    // (a letter after a letter lower, after anything else upper)
    title: (b) => mapB(b, (k, i) => (i > 0 && (lo(b[i - 1]) || up(b[i - 1])) ? toLo(k) : toUp(k))),
    isdigit: (b) => all(b, dig),
    isalpha: (b) => all(b, (k) => lo(k) || up(k)),
    isalnum: (b) => all(b, (k) => lo(k) || up(k) || dig(k)),
    isspace: (b) => all(b, ws),
    islower: (b) => onlyCase(b, lo, up),
    isupper: (b) => onlyCase(b, up, lo),
    // (upper-case letters only after what is no letter, lower-case ones only after a letter, and a letter at all)
    istitle: (b) => {
      let cased = false, prev = false;
      for (let i = 0; i < b.length; i++) {
        const u = up(b[i]), l = lo(b[i]);
        if ((u && prev) || (l && !prev)) return false;
        prev = u || l;
        cased ||= prev;
      }
      return cased;
    },
    isascii: (b) => b.every((k) => k < 128),
    strip: (b, chars = null) => (chars === null ? stripB(b, true, true) : undefined),
    lstrip: (b, chars = null) => (chars === null ? stripB(b, true, false) : undefined),
    rstrip: (b, chars = null) => (chars === null ? stripB(b, false, true) : undefined),
    split: (b, sep = null, nsplit = -1) => (sep === null ? splitB(b, Number(nsplit)) : undefined),
    rsplit: (b, sep = null, nsplit = -1) => (sep === null ? rsplitB(b, Number(nsplit)) : undefined),
    // (keepends already a bool, converted with the other arguments)
    splitlines: (b, keepends = false) => {
      const out: Uint8Array[] = [];
      const n = b.length;
      let last = 0;
      for (let i = 0; i < n; i++) {
        const k = b[i];
        if (k !== 10 && k !== 13) continue;
        const end = k === 13 && i + 1 < n && b[i + 1] === 10 ? i + 2 : i + 1;
        out.push(b.slice(last, keepends ? end : i));
        last = end;
        i = end - 1;
      }
      if (last < n) out.push(b.slice(last));
      return out;
    },
  };
  for (const [bt, Cls] of [[T.bytes, PyBytes], [T.bytearray, PyByteArray]] as const) {
    for (const name of names) {
      const f = S.$dict.get(name), A = ASCII[name];
      if (f === undefined) throw new Error(`internal: str.${name} missing`);
      const intArg = ["index", "rindex", "find", "rfind", "count"].includes(name);
      // (the ASCII method on the receiver's bytes, once every argument is converted; else, or with explicit chars
      // or a separator, str's on the latin-1 view.  The receiver itself for bytes with nothing stripped)
      const run = (self: PyBytes, out: any[]) => {
        if (A !== undefined) {
          const view = self.a.subarray(0, self.n);
          const r = A(view, ...out);
          if (r === view) return Cls === PyBytes ? self : back(view.slice(), Cls);
          if (r !== undefined) return back(r, Cls);
        }
        const r = f(latin(self), ...out);
        if (Cls === PyBytes && typeof r === "string" && r.length === self.n && /strip|just|center|zfill|remove/.test(name)) return self;
        return back(r, Cls);
      };
      const m = function (self: PyBytes, ...args: any[]) {
        // (each item bytes-like: a memoryview too)
        // (every item's buffer taken, then all read, then all released, as CPython's; the receiver held throughout)
        if (name === "join") return O.whileHeld(self, () => {
          const items = plainList(args[0]) ? args[0].slice() : joinItems(args[0]), parts: string[] = new Array(items.length);
          const held: (() => void)[] = [], late: [number, Uint8Array][] = [];
          try {
            for (let i = 0; i < items.length; i++) {
              const v = items[i];
              if (typeOf(v) === bytesType) {
                parts[i] = latin(v);
                continue;
              }
              const b = isBuffer(v) ? simpleBuffer(v) ?? plainBuffer(v) : undefined;
              if (b === undefined) raise(T.TypeError, `sequence item ${i}: expected a bytes-like object, ${typeName(v)} found`);
              held.push(b[1]);
              late.push([i, b[0]]);
            }
            for (const [i, b] of late) parts[i] = latinOf(b);
            return back(f(latin(self), parts), Cls);
          } finally {
            releaseAll(held);
          }
        });
        // (bytes' startswith and endswith: a bytes-like object or a tuple of
        // them, each checked only when reached, with CPython's messages)
        if (name === "startswith" || name === "endswith") {
          const matches = (x: any, item: boolean): boolean | undefined => {
            // (a bytes object, a subclass's too, as it is; a TypeError from another's buffer is that of no buffer; the
            // buffer held while it is compared)
            if (ownBytes(x)) return f(latin(self), latinOf(x.a.subarray(0, x.n)), ...rest);
            return O.whileHeld(self, () => {
              let b: [Uint8Array, () => void] | undefined;
              try {
                b = O.bytesHooks.take(x);
              } catch (e: any) {
                if (item || !isinstance(toPyExc(e), T.TypeError)) throw e;
              }
              if (b === undefined) return undefined;
              try {
                return f(latin(self), latinOf(b[0]), ...rest);
              } finally {
                b[1]();
              }
            });
          };
          // (start and end converted once, first, as for str: plain numbers
          // after that, which str's method takes as they are)
          const [x, ...raw] = args;
          const rest = raw.map((v) => (v === undefined || v === null ? v : O.sliceIndex(v, 0)));
          if (isinstance(x, T.tuple)) {
            for (const p of x as any[]) {
              const t = matches(p, true);
              if (t === undefined) raise(T.TypeError, `a bytes-like object is required, not '${typeName(p)}'`);
              if (t) return true;
            }
            return false;
          }
          return matches(x, false) ?? raise(T.TypeError, `${name} first arg must be bytes or a tuple of bytes, not ${typeName(x)}`);
        }
        // (each argument converted as CPython's clinic does, whether or not
        // it is needed: bytes-like ones through the buffer protocol, a
        // fill byte, None where it means the default; the correctness review A08, A09)
        const kinds = BYTES_ARGS[name];
        if (kinds !== undefined) {
          // (a bytes-like argument held as its live view until the result is made, and released then, in the arguments'
          // order: a later __index__ may write into it, not resize it, as CPython's Py_buffer)
          // (a NumPy array's bytes are a copy: one taken before an argument whose conversion runs Python code, which
          // could write into it, is refused, never an answer from the copy, the correctness review CORR-3C7-5)
          const out = args.slice();
          const held: (() => void)[] = [];
          let copied = false;
          // (an int or int subclass is taken by its value, a builtin
          // buffer by its bytes: only another object's __index__ or
          // __buffer__ runs Python code)
          const runsCode = (a: any, k: string) =>
            k === "p" ? typeof a !== "boolean" : k === "i" || k === "t" ? !(typeof a === "number" || typeof a === "bigint" || typeof a === "boolean" || typeOf(a).$mro.includes(T.int)) : k === "c" ? false : (a instanceof PyBytes ? pyExporter(a) : (typeOf(a) as any).$heap === true);
          try {
            const one = (i: number) => {
              const a = args[i], k = (kinds[i] ?? "*").replace("!", "");
              if (a === undefined || k === "*" || (k === "b?" && a === null)) return;
              if (copied && runsCode(a, k)) raise(T.NotImplementedError, `${typeName(self)}.${name}() with a NumPy array argument before one converted by Python code is not supported yet`);
              if (k === "i") out[i] = AC.ssizeArg(a);
              else if (k === "t") out[i] = AC.cIntArg(a);
              else if (k === "p") out[i] = O.truth(a);
              else if (k === "c") out[i] = String.fromCharCode(AC.byteCharArg(name, `argument ${i + 1}`, a));
              else if (ownBytes(a) && !pyExporter(a)) out[i] = AC.bufferArg(a);
              else {
                const own = kinds[i].endsWith("!") ? self : null, whole = Cls !== PyBytes && (name === "partition" || name === "rpartition"); // (these two make a bytearray of it)
                const b = O.whileHeld(own, () => O.bytesHooks.take(a, whole));
                if (b === undefined) out[i] = AC.bufferArg(a);
                else if (whole) {
                  out[i] = b[0].slice();
                  b[1]();
                } else {
                  out[i] = b[0];
                  held[i] = own === null ? b[1] : () => O.whileHeld(own, b[1]);
                  copied ||= O.ndarrayBytes.of?.(a, true) !== undefined;
                }
              }
            };
            for (let i = 0; i < args.length; i++) if (!(kinds[i] ?? "").endsWith("!")) one(i);
            for (let i = 0; i < args.length; i++) if ((kinds[i] ?? "").endsWith("!")) one(i);
            for (let i = 0; i < out.length; i++) if (out[i] instanceof Uint8Array) out[i] = latinOf(out[i]);
            // (a bytes object past Py_ssize_t's limit: CPython's _PyBytes_FromSize)
            if (Cls === PyBytes && kinds[0] === "i" && name !== "split" && name !== "rsplit" && out[0] !== undefined && BigInt(out[0]) > 2n ** 63n - 34n) raise(T.OverflowError, "byte string is too large");
            const r = run(self, out);
            // (a bytes' separator given back is the object itself, of whatever type)
            if (Cls === PyBytes && (name === "partition" || name === "rpartition") && r[1].n > 0) return tuple([r[0], args[0], r[2]]);
            return r;
          } finally {
            releaseAll(held.filter((r) => r !== undefined));
          }
        }
        // (find, rfind, index, rindex and count: start and end first, each
        // converted once, as slice indices, then the subject: an int byte or
        // bytes-like; index's and rindex's "subsection not found")
        if (intArg) {
          const idx = args.slice(1).map((a) => (a === undefined ? a : O.sliceIndexExact(a)));
          const a = args[0];
          const search = (sub: string): any => {
            // (one byte looked for forward: searched in the receiver's bytes between start and end, not in a latin-1
            // copy of all of it, so a scan of a large buffer a line at a time, as BufferedReader.readline's, is linear)
            if (sub.length === 1 && (name === "find" || name === "index")) {
              const n = self.n;
              let a = O.sliceIndex(idx[0], 0), e = O.sliceIndex(idx[1], n);
              if (a < 0) a = Math.max(0, a + n);
              if (e < 0) e = Math.max(0, e + n);
              e = Math.min(e, n);
              const j = a < e ? self.a.subarray(a, e).indexOf(sub.charCodeAt(0)) : -1;
              if (j < 0 && name === "index") raise(T.ValueError, "subsection not found");
              return j < 0 ? -1 : j + a;
            }
            if (name === "index" || name === "rindex") {
              const j = S.$dict.get(name === "index" ? "find" : "rfind")(latin(self), sub, ...idx);
              if (j < 0) raise(T.ValueError, "subsection not found");
              return j;
            }
            return f(latin(self), sub, ...idx);
          };
          if (!O.isPyInt(a)) return O.whileHeld(self, () => {
            const b = O.bytesHooks.take(a) ?? raise(T.TypeError, `argument should be integer or bytes-like object, not '${typeName(a)}'`);
            try {
              return search(latinOf(b[0]));
            } finally {
              b[1]();
            }
          });
          const v = Number(a);
          if (!(v >= 0 && v < 256)) raise(T.ValueError, "byte must be in range(0, 256)");
          return search(String.fromCharCode(v));
        }
        const conv = args.map((a, i) => {
          // (find, rfind, index, rindex and count: after the subject, start
          // and end, slice indices, which str's method checks)
          if (intArg && i >= 1) return a;
          if (intArg && i === 0 && O.isPyInt(a)) {
            const v = Number(a);
            if (!(v >= 0 && v < 256)) raise(T.ValueError, "byte must be in range(0, 256)");
            return String.fromCharCode(v);
          }
          if (intArg && i === 0) return latinOf(AC.bufferArg(a));
          if (typeof a === "string") raise(T.TypeError, `a bytes-like object is required, not 'str'`);
          return a === undefined ? a : latin(a);
        });
        return run(self, conv);
      };
      // (str's signature and positional counts, as CPython's bytes methods': excess arguments a TypeError before any
      // is converted, whichever implementation runs)
      method(bt, name, m, name === "replace" ? null : f.$sig ?? null, f.$argRange);
    }
  }
  const fromhex = (cls: any, ...given: any[]) => {
    if (given.length !== 1) raise(T.TypeError, `${cls.$mro.includes(bytearray) ? "bytearray" : "bytes"}.fromhex() takes exactly one argument (${given.length} given)`);
    let s = given[0];
    // (a str, or any bytes-like object read byte by byte, as CPython 3.14's: bytes, bytearray, a memoryview, an
    // array; a byte past ASCII is a non-hexadecimal one at its position)
    if (typeof s !== "string" && isinstance(s, T.str)) s = unbox(s);
    if (typeof s === "string") {
      // (a str's first character past ASCII is refused before anything else is read, as CPython's)
      const bad = s.search(/[^\x00-\x7f]/);
      if (bad >= 0) raise(T.ValueError, `non-hexadecimal number found in fromhex() arg at position ${bad}`);
    } else {
      // (a contiguous buffer only, as PyObject_GetBuffer's PyBUF_SIMPLE)
      const got = O.bytesHooks.take(s);
      const buf = got?.[0].slice();
      got?.[1]();
      if (buf === undefined) raise(T.TypeError, `fromhex() argument must be str or bytes-like, not ${typeName(s)}`);
      let t = "";
      for (let i = 0; i < buf.length; i++) t += String.fromCharCode(buf[i]);
      s = t;
    }
    // Whitespace (ASCII's only, as CPython's Py_ISSPACE) may only separate bytes.
    const out: number[] = [];
    for (let i = 0; i < s.length; ) {
      if (/[\t-\r ]/.test(s[i])) {
        i++;
        continue;
      }
      // (a hex digit with nothing after it: CPython 3.14's own words for an odd count)
      if (i + 1 === s.length && /[0-9a-fA-F]/.test(s[i])) raise(T.ValueError, "fromhex() arg must contain an even number of hexadecimal digits");
      if (!/^[0-9a-fA-F]{2}$/.test(s.slice(i, i + 2))) raise(T.ValueError, `non-hexadecimal number found in fromhex() arg at position ${/[0-9a-fA-F]/.test(s[i]) ? i + 1 : i}`);
      out.push(parseInt(s.slice(i, i + 2), 16));
      i += 2;
    }
    const a = Uint8Array.from(out);
    // (as CPython's: the base's own value, else the class (a subclass of either) called with the bytes, its __new__
    // and __init__ run)
    if (cls === T.bytearray) return new PyByteArray(a);
    return cls === T.bytes ? new PyBytes(a) : callObj(cls, [new PyBytes(a)]);
  };
  T.bytes.$dict.set("fromhex", new PyClassMethod(pyfn(fromhex, "fromhex")));
  T.bytearray.$dict.set("fromhex", new PyClassMethod(pyfn(fromhex, "fromhex")));
  // int.from_bytes(bytes, byteorder="big", *, signed=False) as CPython's
  // int_from_bytes_impl: the byte order checked, then the bytes as
  // PyObject_Bytes gives them, then the value, linear, from their hex
  // digits (a shift per byte was quadratic: 136 ms for 42 KB), made the
  // class's (a subclass called with it, bool's a bool)
  const fromBytes = (cls: any, b: any, byteorder: any = "big", signed: any = false) => {
    const order = byteorderStr("from_bytes", byteorder);
    const isSigned = O.truth(signed);
    const little = littleEndian(order);
    const a = objectBytes(b);
    const n = a.length;
    let hex = "";
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      if ((i & 65535) === 65535) O.pollInterrupt();
      const d = a[little ? n - 1 - i : i];
      hex += d < 16 ? "0" + d.toString(16) : d.toString(16);
      if (hex.length >= 65536) parts.push(hex), (hex = "");
    }
    parts.push(hex);
    let v = n ? BigInt("0x" + parts.join("")) : 0n;
    if (isSigned && n && a[little ? n - 1 : 0] >= 128) v -= 1n << BigInt(8 * n);
    const r = O.normBig(v);
    return cls === T.int ? r : callObj(cls, [r]);
  };
  const fromBytesSig = sig(["cls", "bytes", "byteorder"], { kwonly: ["signed"] });
  const fromBytesCall = (pos: any[], names: string[] = [], values: any[] = []) => {
    const n = pos.length - 1, total = n + names.length;
    if (total > 3) raise(T.TypeError, `from_bytes() takes at most 3 arguments (${total} given)`);
    if (n > 2) raise(T.TypeError, `from_bytes() takes at most 2 positional arguments (${n} given)`);
    const [cls, b, order, signed] = bindArgs("from_bytes", fromBytesSig, pos, names, values);
    if (b === undefined) raise(T.TypeError, "from_bytes() missing required argument 'bytes' (pos 1)");
    return fromBytes(cls, b, order, signed);
  };
  const fromBytesMethod = pyfn((...pos: any[]) => fromBytesCall(pos), "from_bytes", fromBytesSig);
  fromBytesMethod.$kw = fromBytesCall;
  fromBytesMethod.$kwPos = true;
  T.int.$dict.set("from_bytes", new PyClassMethod(fromBytesMethod));
  // (as CPython's oserror_init: with 2 to 5 arguments, errno, strerror,
  // filename, winerror and filename2, the args then only the first two
  // once a filename is given; an exact BlockingIOError's numeric third
  // argument is characters_written instead)
  // (characters_written as PyNumber_AsSsize_t converts it: an index, and a
  // ValueError past the signed 64-bit range, CORR-D77-5)
  const writtenOf = (v: any): any => {
    const k = O.index(v);
    const b = typeof k === "bigint" ? k : BigInt(k);
    if (b < -(2n ** 63n) || b >= 2n ** 63n) raise(T.ValueError, `cannot fit '${typeName(v)}' into an index-sized integer`);
    return k;
  };
  osFields = (self, args) => {
    args = withWinerror(args);
    self.$f_args = tuple(args);
    self.$f_winerror = WINDOWS && args.length >= 4 && args.length <= 5 && args[3] !== null && isinstance(args[3], T.int) ? args[3] : undefined;
    // (each unset, CPython's NULL: read as None, but not None to __str__ and __reduce__; the files of an earlier call stay)
    self.$f_errno = self.$f_strerror = undefined;
    if (args.length < 2 || args.length > 5) return;
    self.$f_errno = args[0];
    self.$f_strerror = args[1];
    if (args.length < 3 || args[2] === null) return;
    const f = args[2];
    if (typeOf(self) === T.BlockingIOError && (isinstance(f, T.complex) || ["__index__", "__int__", "__float__"].some((k) => lookupType(typeOf(f), k) !== undefined))) {
      Object.defineProperty(self, "$written", { value: writtenOf(f), writable: true, configurable: true });
      return;
    }
    self.$f_filename = f;
    if (args.length >= 5 && args[4] !== null) self.$f_filename2 = args[4];
    self.$f_args = tuple([args[0], args[1]]);
  };
  method(T.OSError, "__init__", (self: any, ...args: any[]) => {
    if (osInitReads(typeOf(self))) osFields(self, args);
    return null;
  });
  method(T.OSError, "__reduce__", (self: any) => {
    let args = self.$f_args;
    // (as CPython's OSError_reduce: a set filename, even None, is passed on,
    // and a set filename2, even None, after it with winerror None)
    if (args.length === 2 && self.$f_filename !== undefined) {
      args = self.$f_filename2 === undefined
        ? tuple([...args, self.$f_filename, ...(self.$f_winerror === undefined ? [] : [self.$f_winerror])])
        : tuple([...args, self.$f_filename, self.$f_winerror ?? null, self.$f_filename2]);
    }
    return excReduce(self, excDict(self), args);
  });
  // (a C Py_ssize_t there: -1 is unset, as on reading, CORR-D77-5)
  getset(
    T.BlockingIOError,
    "characters_written",
    (self: any) => (self.$written === undefined || self.$written === -1 ? raise(T.AttributeError, "characters_written") : self.$written),
    (self: any, v: any) => void Object.defineProperty(self, "$written", { value: writtenOf(v), writable: true, configurable: true }),
  );
  method(T.OSError, "__str__", (self: any) => {
    const { $f_errno: errno, $f_strerror: strerror, $f_filename: filename, $f_filename2: filename2 } = self;
    if (filename === undefined && (errno === undefined || strerror === undefined)) return T.BaseException.$dict.get("__str__")(self);
    const files = filename === undefined ? "" : `: ${repr(filename)}${filename2 === undefined ? "" : ` -> ${repr(filename2)}`}`;
    return `[${self.$f_winerror === undefined ? `Errno ${str(errno ?? null)}` : `WinError ${str(self.$f_winerror)}`}] ${str(strerror ?? null)}${files}`;
  });
}

// ------------------------------------------------------------------ subclassing builtin types

// Numeric dunders on int and float, so `int.__add__(a, b)`, `super().__add__`
// and reflected dispatch with subclasses behave as in CPython.
{
  const isNum = (x: any) => O.isPyInt(x) || O.isPyFloat(x);
  const bits = [["and", O.and], ["or", O.or], ["xor", O.xor]] as const;
  const intValue = (x: any) => typeof x === "boolean" ? +x : x;
  // NumPy's wide ints are represented as boxed int subclasses. Leave them boxed
  // here so a Python bool on the left can reach the NumPy reflected operator.
  const numValue = (x: any): any => {
    if (x instanceof IntLayout && x.$cls.$module === "numpy" && (x.$cls.$name === "int64" || x.$cls.$name === "uint64")) return x;
    return unbox(x);
  };
  const numDunders = (cls: PyType, ok: (x: any) => boolean, intOnly: boolean) => {
    const operandValue = intOnly ? numValue : unbox;
    const bin = (name: string, f: (a: any, b: any) => any) => {
      method(cls, `__${name}__`, (a: any, b: any) => ((b = operandValue(b)), ok(b) ? f(unbox(a), b) : NotImplemented));
      method(cls, `__r${name}__`, (a: any, b: any) => ((b = operandValue(b)), ok(b) ? f(b, unbox(a)) : NotImplemented));
    };
    bin("add", O.add);
    bin("sub", O.sub);
    bin("mul", O.mul);
    bin("truediv", O.truediv);
    bin("floordiv", O.floordiv);
    bin("mod", O.mod);
    bin("divmod", O.divmod);
    // Float's slot refuses a modulus before looking at the other operand.
    method(cls, "__pow__", (a: any, b: any, m: any = null) => {
      if (m !== null && !intOnly) raise(T.TypeError, "pow() 3rd argument not allowed unless all arguments are integers");
      b = operandValue(b);
      if (!ok(b)) return NotImplemented;
      if (m === null) return O.pow(unbox(a), b);
      m = unbox(m);
      return O.isPyInt(m) ? O.pow(unbox(a), b, m) : NotImplemented;
    });
    method(cls, "__rpow__", (a: any, b: any, m: any = null) => {
      if (m !== null && !intOnly) raise(T.TypeError, "pow() 3rd argument not allowed unless all arguments are integers");
      b = operandValue(b);
      if (!ok(b)) return NotImplemented;
      if (m === null) return O.pow(b, unbox(a));
      m = unbox(m);
      return O.isPyInt(m) ? O.pow(b, unbox(a), m) : NotImplemented;
    });
    if (intOnly) {
      bin("lshift", O.lshift);
      bin("rshift", O.rshift);
      for (const [name, f] of bits) bin(name, (a, b) => f(intValue(a), b));
      method(cls, "__invert__", (a: any) => O.invert(intValue(unbox(a))));
    }
    // (int's take only ints, float's ints and floats: int.__eq__(1, 1.0) is
    // NotImplemented, as CPython's long_richcompare; the correctness review A01)
    for (const [n, f] of [["eq", O.eq], ["ne", O.ne], ["lt", O.lt], ["le", O.le], ["gt", O.gt], ["ge", O.ge]] as const) {
      method(cls, `__${n}__`, (a: any, b: any) => ((b = operandValue(b)), ok(b) ? f(unbox(a), b) : NotImplemented));
    }
    method(cls, "__neg__", (a: any) => O.neg(unbox(a)));
    method(cls, "__pos__", (a: any) => O.pos(unbox(a)));
    method(cls, "__abs__", (a: any) => O.abs(unbox(a)));
    method(cls, "__bool__", (a: any) => O.truth(unbox(a)));
  };
  numDunders(int, O.isPyInt, true);
  numDunders(float, isNum, false);
  for (const [name, f] of bits) {
    method(T.bool, `__${name}__`, (a: any, b: any) => ((b = numValue(b)), O.isPyInt(b) ? f(a, b) : NotImplemented));
    method(T.bool, `__r${name}__`, (a: any, b: any) => ((b = numValue(b)), O.isPyInt(b) ? f(b, a) : NotImplemented));
  }
  method(T.bool, "__invert__", (a: any) => O.invert(a));
  method(S, "__ne__", (s: string, x: any) => ((x = unbox(x)), typeof x === "string" ? s !== x : NotImplemented));
  method(S, "__le__", (s: string, x: any) => ((x = unbox(x)), typeof x === "string" ? O.strCmp(s, x) <= 0 : NotImplemented));
  method(S, "__gt__", (s: string, x: any) => ((x = unbox(x)), typeof x === "string" ? O.strCmp(s, x) > 0 : NotImplemented));
  method(S, "__ge__", (s: string, x: any) => ((x = unbox(x)), typeof x === "string" ? O.strCmp(s, x) >= 0 : NotImplemented));
  method(S, "__rmul__", (s: string, x: any) => O.strRepeat(s, O.ssizeCount(unbox(x))));
}

// int, float, str: the subclass instance boxes the value.
const proxies = new Map<PyType, PyType>();
function unboxing(f: any): any {
  // (a method that returns an argument itself, partition's separator, takes its arguments as they are: $keepArgs)
  const keep = f.$keepArgs === true;
  const w = function (self: any, ...args: any[]) {
    return keep ? f(self, ...args) : f(unbox(self), ...args.map(unbox));
  };
  pyfn(w, f.__name__, f.$sig ?? null);
  // (keywords: the base method's own way with them, or its refusal of them)
  if (f.$kw !== undefined) (w as any).$kw = (pos: any[], names: string[], values: any[]) => (keep ? f.$kw(pos, names, values) : f.$kw(pos.map(unbox), names, values.map(unbox)));
  // (arguments already bound by the signature: past the positional count's check, as the base method's own)
  (w as any).$argRange = f.$argRange;
  if (f.$raw !== undefined) (w as any).$raw = (self: any, ...args: any[]) => (keep ? f.$raw(self, ...args) : f.$raw(unbox(self), ...args.map(unbox)));
  (w as any).$builtinMethod = true;
  (w as any).$owner = f.$owner; // (the base type's: a str subclass's upper is str's, checked as str's)
  (w as any).__qualname__ = f.__qualname__;
  (w as any).$unboxing = true;
  (w as any).$orig = f; // (as Python sees it: the base's own, selfChecked)
  return w;
}
hooks.primProxy = (base: PyType): PyType => {
  let px = proxies.get(base);
  if (px !== undefined) return px;
  const d = new Map<string, any>();
  for (const [k, v] of base.$dict) {
    if (k === "__new__" || k === "__init__") continue;
    if (typeof v === "function" && v.$builtinMethod === true) d.set(k, k === "__format__" ? v : unboxing(v));
    else if (v instanceof GetSet) d.set(k, Object.assign(new GetSet(v.owner, v.name, (o) => v.get(unbox(o)), v.set), { $orig: v }));
  }
  px = { $name: base.$name, $qualname: base.$name, $module: "builtins", $dict: d, $bases: [], $mro: [], $subclasses: [], $ver: 0, $hidden: true } as any;
  px!.$mro = [px!, ...base.$mro];
  proxies.set(base, px!);
  return px!;
};
for (const [P, L] of [[int, IntLayout], [float, FloatLayout], [S, StrLayout]] as const) {
  P.$jsBase = L;
  // (a subclass's instance boxes the value: the exact one, as CPython's
  // unicode_subtype_new copies it, when P gave a subclass instance, as
  // str() does for a __str__ returning one, CORR-B14-1; never a box in a
  // box)
  const box = (cls: any, v: any) => {
    if (cls === P) return v;
    if (v instanceof PrimBox) v = v.$v;
    if (v instanceof PrimBox) throw new Error(`internal: a boxed ${P.$name} inside a ${cls.$name}`);
    const o = new cls.$ctor!();
    o.$v = v;
    return o;
  };
  allocator(P, (cls: any, ...args: any[]) => box(cls, P(...args)), (pos, names, values) => box(pos[0], callKw(P, pos.slice(1), names, values)));
}
getset(type, "__mro__", (c) => tuple(c.$mro.filter((x: any) => !x.$hidden)));
// (C3 over the class's bases as they are now, CPython's mro_implementation, whatever its __mro__ is)
method(type, "mro", (c: any) => mroImplementation(c).filter((x: any) => !x.$hidden));

// Types whose instances are runtime JS objects: a subclass instance is the
// base type's object re-prototyped onto the subclass.
// `fields`: the layout's own implementation property names (not Python attributes).
export function subclassable(P: PyType, jsClass: any, fields: string[] = [], copyReturnedArg = false, adoptable?: (o: any) => boolean, copyOf?: (o: any) => any) {
  P.$jsBase = jsClass;
  // (and the layout's methods, which the runtime calls on an instance: array's `get`)
  fields = [...fields, ...Object.getOwnPropertyNames(jsClass.prototype).filter((k) => k !== "constructor" && !k.startsWith("$"))];
  if (fields.length) P.$impl = new Set(fields);
  // (a subclass's instance is the base type's object, re-prototyped; for a value type (copyReturnedArg: complex),
  // when the base call handed back one of its own arguments, as complex(z) gives z itself, a copy of it, so the
  // caller's object keeps its type and value. An iterator type's argument handed back is kept as it is: a reversed
  // subclass whose __reversed__ returns itself stays that one iterator, as CPython's)
  const adopt = (cls: any, o: any, args: any[]) => {
    if (cls === P || (adoptable !== undefined && !adoptable(o))) return o;
    // (every own property, non-enumerable and Symbol-keyed ones too, so no hidden slot or cache is dropped; the copy
    // is a plain object, right for these bases: an Array-backed base, if one ever joins, needs Array.from plus its $
    // fields instead)
    if (copyReturnedArg && args.includes(o)) o = Object.create(Object.getPrototypeOf(o), Object.getOwnPropertyDescriptors(o));
    else if (copyOf !== undefined) o = copyOf(o);
    Object.setPrototypeOf(o, cls.$ctor!.prototype);
    return o;
  };
  allocator(P, (cls: any, ...args: any[]) => adopt(cls, P(...args), args), (pos, names, values) => adopt(pos[0], callKw(P, pos.slice(1), names, values), [...pos.slice(1), ...values]));
}
// (a subclass's bytes from __bytes__ are a new object holding a copy, never the one __bytes__ returned re-typed)
subclassable(bytesType, PyBytes, ["a", "n"], false, undefined, (o: any) => {
  if (o !== bytesBorrowed) return o;
  bytesBorrowed = undefined;
  return new PyBytes(o.a.slice(0, o.n));
});
subclassable(bytearray, PyByteArray, ["a", "n"]);
// (bytes' and bytearray's own __buffer__ are memoryview.ts's: a view of the object's own storage, made there without
// the type's __buffer__. bytearray's release releases the view (its views not counted as exports
// (design/python-deviations.md). The runtime reads a builtin's storage directly: only a class statement's own
// __buffer__ is a Python-level exporter, pyExporter)
// (a view released, as bytearray_releasebuffer ends the export: the memoryview its own __buffer__ gave is released, so it
// compares unequal and refuses use after, as CPython's)
method(bytearray, "__release_buffer__", (_b: any, view: any) => {
  // (a view of this bytearray's own memory, a slice of its export too, as CPython checks the view's exporter; not one
  // another object owns that a subclass's __buffer__ returned)
  if (typeOf(view) === T.memoryview && view.obj === _b) callObj(getattr(view, "release"), []);
  return null;
});
// bytearray.__new__ makes an empty one, and __init__ fills it, as CPython's
// (its __new__ gave the filled bytearray, so __new__(bytearray, b"xy") had 2)
{
  const empty = (cls: any) => {
    const o = new PyByteArray(new Uint8Array(0));
    if (cls !== bytearray) Object.setPrototypeOf(o, cls.$ctor!.prototype);
    return o;
  };
  allocator(bytearray, (cls: any, ..._args: any[]) => empty(cls), (pos) => empty(pos[0]));
  method(bytearray, "__init__", (b: PyByteArray, source: any = undefined, encoding: any = undefined, errors: any = undefined) => {
    // (emptied, then filled, as CPython's: each a re-size, refused while
    // exported, and a bad source leaves it empty; but bad encoding or
    // errors types are refused first, leaving it as it was)
    codecArgs(true, encoding, errors);
    if (b.n !== 0) checkResizable(b);
    b.n = 0;
    // (under an export, refused as soon as it would grow: an exact list or
    // tuple before its items are converted, another iterable after its
    // first item, a count before its allocation, as CPython's; HARD-CBE-1)
    if (b.$exports > 0 && source !== undefined && (typeOf(source) === T.list || typeOf(source) === T.tuple) && source.length > 0) checkResizable(b);
    const a = toBytes(source, encoding, errors, true, b.$exports > 0 ? (n) => { if (n !== 0) checkResizable(b); } : undefined);
    if (a.length !== 0) checkResizable(b);
    b.a = a;
    b.n = a.length;
    return null;
  }, sig(["self", "source", "encoding", "errors"]));
}
subclassable(T.map, MapIter, ["f", "its", "strict"]);
subclassable(T.filter, FilterIter, ["f", "it"]);
subclassable(T.zip, Zip, ["its", "strict"]);
subclassable(T.enumerate, Enumerate, ["it", "i"]);
// (a reversed subclass's instance only from the generic sequence path, as CPython's reversed_new_impl: a list's own
// reverse iterator, or what a __reversed__ hook returns, is returned as it is, whatever the class called)
subclassable(T.reversed, ReversedIter, [], false, (o: any) => o instanceof ReversedIter && o.$fresh && !(o instanceof ListRevIter) && !(o.$fresh = false));
for (const [type, Layout] of [[staticmethod, PyStaticMethod], [classmethod, PyClassMethod]] as const) {
  subclassable(type, Layout, ["f"]);
  (type as any).$hasDict = true;
  // (the function is given to __init__, which a subclass may define with arguments of its own)
  const blank = (cls: PyType) => {
    const w = cls === type ? new Layout(null) : new cls.$ctor!();
    w.f = null;
    return w;
  };
  allocator(type, (cls: PyType, ..._args: any[]) => blank(cls), (pos) => blank(pos[0]));
  method(type, "__init__", (w: any, f: any) => (wrapsFunction(w, f), null));
  method(type, "__repr__", (w: any) => `<${type.$name}(${repr(w.f)})>`);
}
// property subclasses commonly override __init__ and call super().__init__.
property.$jsBase = PyProperty;
property.$impl = new Set(["fget", "fset", "fdel", "doc", "name", "getterDoc"]);
{
  const blank = (cls: PyType) => {
    const o = cls === property ? new PyProperty(null, null, null, null) : new cls.$ctor!();
    o.fget = o.fset = o.fdel = o.doc = null;
    return o;
  };
  allocator(property, (cls: PyType, ..._args: any[]) => blank(cls), (pos) => blank(pos[0]));
}
method(property, "__init__", (p: PyProperty, fget: any = null, fset: any = null, fdel: any = null, doc: any = null) => {
  initProperty(p, fget, fset, fdel, doc);
  return null;
}, sig(["self", "fget", "fset", "fdel", "doc"]));

// Named tuples made by the runtime (sys.version_info, os.stat_result, ...).
const structseqTypes = new Map<string, PyType>();
// (`extra`: fields beyond the tuple, attributes only, as os.stat_result's st_*_ns are CPython's)
export function structseq(name: string, fields: string[], values: any[], extra: string[] = [], extraValues: any[] = [], noNew = false): any {
  let cls = structseqTypes.get(name);
  if (cls === undefined) {
    const d = new Map<string, any>();
    cls = objectType(name.slice(name.lastIndexOf(".") + 1), [tupleType], d, name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : "builtins");
    // (each field is read-only, as CPython's member descriptors are: "readonly attribute" to set or delete)
    const readonly = () => raise(T.AttributeError, "readonly attribute");
    fields.forEach((f, i) => d.set(f, new GetSet(cls!, f, (o) => o[i], readonly, readonly)));
    // (an extra field of a tuple field's name is its attribute: stat_result's float st_atime over the tuple's int)
    extra.forEach((f, i) => d.set(f, new GetSet(cls!, f, (o) => o.$extra[i], readonly, readonly)));
    // (sys.flags and sys.version_info can't be made from Python, as CPython's can't)
    if (noNew) allocator(cls, () => raise(T.TypeError, `cannot create '${name}' instances`));
    d.set("n_fields", fields.length + extra.length);
    d.set("n_sequence_fields", fields.length);
    d.set("_fields", tuple(fields));
    const c = cls;
    method(c, "__repr__", (o: any) => `${name}(${fields.map((f, i) => `${f}=${repr(o[i])}`).join(", ")})`);
    structseqTypes.set(name, cls);
  }
  const o = new cls.$ctor!();
  for (const v of values) o.push(v);
  if (extra.length) Object.defineProperty(o, "$extra", { value: extraValues });
  return o;
}

// ------------------------------------------------------------------ coroutines

// `async def` compiles to a JS generator function whose generator objects
// have type coroutine (via `$cls` on the function's prototype).
export const coroutine = builtinType("coroutine", [object], () => raise(T.TypeError, "cannot create 'coroutine' instances"));
// (its own methods, doing what a generator's do: a method is its owner's
// alone, and checks for it, so the generator's cannot be shared)
for (const n of ["send", "throw", "close"]) {
  const g = generator.$dict.get(n);
  const f = method(coroutine, n, (c: any, ...a: any[]) => g(c, ...a), g.$sig ?? null);
  if (g.$kw !== undefined) f.$kw = (pos: any[], names: string[], values: any[]) => g.$kw(pos, names, values);
}
method(coroutine, "__repr__", (g: any) => `<coroutine object ${g.$fn?.__qualname__ ?? "?"} at 0x${O.id(g).toString(16)}>`);
// coro.__await__() is an iterator over the same frames.
export class CoroWrapper {
  constructor(public g: any) {}
  $next(): any {
    const r = O.genStep(this.g, false, undefined);
    return r.done ? (O.lastStop.e = O.stopIteration(r.value), DONE) : r.value;
  }
}
const coroWrapper = iteratorType("coroutine_wrapper", CoroWrapper);
method(coroWrapper, "send", (w: CoroWrapper, v: any) => genResult(O.genStep(w.g, false, v)));
method(coroWrapper, "throw", (w: CoroWrapper, e: any, v: any = undefined) => generator.$dict.get("throw")(w.g, e, v));
method(coroWrapper, "close", (w: CoroWrapper) => generator.$dict.get("close")(w.g));
method(coroutine, "__await__", (g: any) => new CoroWrapper(g));
getset(coroutine, "cr_running", () => false);
getset(coroutine, "__name__", (g: any) => g.$fn?.__name__ ?? "?");
getset(coroutine, "__qualname__", (g: any) => g.$fn?.__qualname__ ?? "?");

// types.SimpleNamespace
export const SimpleNamespace = objectType("SimpleNamespace", [object], new Map(), "types");
{
  const init = method(SimpleNamespace, "__init__", (self: any, ...a: any[]) => {
    if (a.length) raise(T.TypeError, "SimpleNamespace() takes no positional arguments");
    return null;
  });
  init.$kw = (pos: any[], names: string[], values: any[]) => {
    if (pos.length > 2) raise(T.TypeError, "SimpleNamespace expected at most 1 positional argument");
    const self = pos[0];
    // (as attributes are set: a name is a string, and never one of the runtime's own)
    const put = (k: any, v: any) => {
      if (typeof k !== "string") raise(T.TypeError, `keywords must be strings, not '${typeName(k)}'`);
      setattr(self, k, v);
    };
    if (pos.length === 2) O.forEach(callObj(T.dict, [pos[1]]), (k: any) => put(k, O.getitem(pos[1], k)));
    names.forEach((n, i) => put(n, values[i]));
    return null;
  };
  method(SimpleNamespace, "__repr__", (self: any) => {
    const ks = Object.keys(self).filter((k) => k[0] !== "$");
    return `${typeOf(self) === SimpleNamespace ? "namespace" : typeName(self)}(${ks.map((k) => `${k}=${repr(self[k])}`).join(", ")})`;
  });
  method(SimpleNamespace, "__eq__", (a: any, b: any) => {
    if (!isinstance(b, SimpleNamespace)) return NotImplemented;
    const ka = Object.keys(a).filter((k) => k[0] !== "$"), kb = Object.keys(b).filter((k) => k[0] !== "$");
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && O.eqBool(a[k], b[k]));
  });
  SimpleNamespace.$dict.set("__hash__", null);
}
export function simpleNamespace(fields: Record<string, any>): any {
  const o = new SimpleNamespace.$ctor!();
  Object.assign(o, fields);
  return o;
}

// bytes.hex(sep, bytes_per_sep): groups count from the right when
// bytes_per_sep > 0, from the left when < 0.
export function bytesHex(a: Uint8Array, sep: any = undefined, bps: any = undefined): string {
  const h = Buffer.from(a).toString("hex");
  const k = bps === undefined ? 1 : Number(AC.cIntArg(bps));
  if (sep === undefined) return h;
  // (as CPython's _Py_strhex_impl: len(sep) first, then its type)
  if (O.len(sep) !== 1) raise(T.ValueError, "sep must be length 1.");
  sep = unbox(sep);
  if (sep instanceof PyBytes && !(sep instanceof PyByteArray)) sep = String.fromCharCode(sep.a[0]);
  if (typeof sep !== "string") raise(T.TypeError, "sep must be str or bytes.");
  if (sep.charCodeAt(0) > 127) raise(T.ValueError, "sep must be ASCII.");
  if (k === 0 || a.length === 0) return h;
  const groups: string[] = [];
  const n = a.length, size = Math.abs(k);
  if (k > 0) {
    for (let end = n; end > 0; end -= size) groups.unshift(h.slice(Math.max(0, end - size) * 2, end * 2));
  } else {
    for (let st = 0; st < n; st += size) groups.push(h.slice(st * 2, Math.min(n, st + size) * 2));
  }
  return groups.join(sep);
}

// bytes % args
for (const [bt, Cls] of [[T.bytes, PyBytes], [T.bytearray, PyByteArray]] as const) {
  method(bt, "__mod__", (b: PyBytes, x: any) => O.whileHeld(b, () => new Cls(encode(percentFormat(decode(b, "latin1"), x, true), "latin1").a)));
}

// Big ranges share the range type: each method dispatches on the class.
for (const [name, bf] of Object.entries(bigRangeMethods)) {
  const f = T.range.$dict.get(name);
  // (an argument count checked first, for both forms, with CPython's messages: its methods' and its slot
  // wrappers')
  const k = bf.length - 1;
  const arity = (n: number) =>
    name === "index" || name === "count" ? `range.${name}() takes exactly one argument (${n} given)`
      : name === "__reversed__" ? `range.__reversed__() takes no arguments (${n} given)`
      : `expected ${k} argument${k === 1 ? "" : "s"}, got ${n}`;
  method(T.range, name, (r: any, ...a: any[]) => {
    if (a.length !== k) raise(T.TypeError, arity(a.length));
    return r instanceof PyBigRange ? bf(r, ...a) : f(r, ...a);
  });
}
{
  const eq = T.range.$dict.get("__eq__");
  method(T.range, "__eq__", (r: any, o: any) => {
    if (!(r instanceof PyBigRange) && !(o instanceof PyBigRange)) return eq(r, o);
    if (!(o instanceof PyRange) && !(o instanceof PyBigRange)) return NotImplemented;
    const big = (x: any) => (x instanceof PyBigRange ? x : new PyBigRange(BigInt(x.start), BigInt(x.stop), BigInt(x.step)));
    const a = big(r), b = big(o), n = a.length;
    if (n !== b.length) return false;
    return n === 0n || (a.start === b.start && (n === 1n || a.step === b.step));
  });
}

// (shared by typing.Union and types.GenericAlias) an attribute, or undefined
// for an AttributeError
const typingAttr = (o: any, name: string): any => {
  try {
    return getattr(o, name);
  } catch (e: any) {
    if (!isinstance(toPyExc(e), T.AttributeError)) throw e;
    return undefined;
  }
};
// (an item of a union's or an alias's repr, as CPython's
// _Py_typing_type_repr: ... for Ellipsis, None for NoneType, an alias's
// (anything with __origin__ and __args__) own repr, a class or function by
// its __module__ and __qualname__, without "builtins.", anything else its
// repr; a class too through its attributes: a metaclass may answer them)
const typingTypeRepr = (t: any): string => {
  if (t === Ellipsis) return "...";
  if (t === T.NoneType) return "None";
  if (typingAttr(t, "__origin__") !== undefined && typingAttr(t, "__args__") !== undefined) return repr(t);
  const qn = typingAttr(t, "__qualname__");
  if (qn === undefined) return repr(t);
  const m = typingAttr(t, "__module__");
  if (m === undefined || m === null) return repr(t);
  return m === "builtins" ? str(qn) : `${str(m)}.${str(qn)}`;
};
// (the type variables among args, nested ones too, in order, each once:
// what has __typing_subst__, or an arg's own __parameters__; lists and
// tuples descended without the JS stack, and one holding itself a
// RecursionError, as CPython's _Py_make_parameters, which recurses)
const typingParams = (args: any[]): any[] => {
  const out: any[] = [];
  const have = new Set<any>();
  const push = (p: any) => {
    if (!have.has(p)) {
      have.add(p);
      out.push(p);
    }
  };
  const path = new Set<any>([args]);
  // (each entry: the items walked, the next index, and the list or tuple they came from, for the cycle check)
  const stack: [any[], number, any][] = [[args, 0, args]];
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (top[1] >= top[0].length) {
      path.delete(top[2]);
      stack.pop();
      continue;
    }
    const t = top[0][top[1]++];
    if (isType(t)) continue;
    if (Array.isArray(t) && (isinstance(t, T.list) || isinstance(t, T.tuple))) {
      if (path.has(t)) raise(T.RecursionError, "maximum recursion depth exceeded in __parameter__ calculation");
      path.add(t);
      // (a list as CPython's PySequence_Tuple takes it, through its iterator (a subclass's own __iter__ too); a
      // tuple by its items)
      stack.push([isinstance(t, T.list) ? O.toArray(t) : t, 0, t]);
      continue;
    }
    if (typingAttr(t, "__typing_subst__") !== undefined) {
      push(t);
      continue;
    }
    const sub = typingAttr(t, "__parameters__");
    if (sub !== undefined && isinstance(sub, T.tuple)) for (const p of sub) push(p);
  }
  return out;
};

// typing.Union (types.UnionType, CPython 3.14's Objects/unionobject.c): X | Y
// on types, aliases and unions, Union[X, ...] on anything a type, usable
// with isinstance/issubclass. Its members in order, each once (hashable ones
// by hash and equality, others by equality), None as NoneType, a union's
// own members in place of it.
export class PyUnion {
  // (the members by kind, for equality and hashing, as CPython's: the
  // hashable ones with their hashes, each taken once when the union was made (a frozenset's members, which
  // CPython's union keeps), the others in order; params: the computed __parameters__, kept once computed)
  hashable: any[] = [];
  lanes: bigint[] = [];
  // (the hashable members' frozenset table as CPython lays it out: each slot a member's index or -1, which sets the
  // order equality compares in; hashed: whether its hash was taken, which CPython's frozenset then keeps and
  // equality compares first)
  table: number[] = [];
  hashed = false;
  unhashable: any[] | null = null;
  params: any[] | undefined = undefined;
  constructor(public args: any[]) {}
}
// CPython's set probe (setobject.c, LINEAR_PROBES 9, PERTURB_SHIFT 5) over a table of member indices (-1 empty): the
// member found for x, each one of an equal hash on the way compared by identity, then by ==, the table's member
// first; else -1 and the empty slot where x would go. cmp false: set_insert_clean's, the first empty slot
function setProbe(t: number[], lanes: bigint[], keys: any[], x: any, lane: bigint, cmp: boolean): [number, number] {
  const mask = BigInt(t.length - 1), h = BigInt.asUintN(64, lane);
  let perturb = h, i = Number(h & mask);
  for (;;) {
    const probes = i + 9 <= t.length - 1 ? 9 : 0;
    for (let j = i; j <= i + probes; j++) {
      const k = t[j];
      if (k < 0) return [-1, j];
      if (cmp && lanes[k] === lane && (keys[k] === x || O.truth(O.eq(keys[k], x)))) return [k, j];
    }
    perturb >>= 5n;
    i = Number((BigInt(i) * 5n + 1n + perturb) & mask);
  }
}
const tableSize = (minused: number): number => {
  let size = 8;
  while (size <= minused) size *= 2;
  return size;
};
// (set_table_resize: the smallest power of 2 from 8 over minused, the members reinserted in slot order)
function setResize(t: number[], lanes: bigint[], minused: number): number[] {
  const n: number[] = new Array(tableSize(minused)).fill(-1);
  for (const k of t) if (k >= 0) n[setProbe(n, lanes, [], null, lanes[k], false)[1]] = k;
  return n;
}
export const unionType = builtinTypeFor("Union", PyUnion, "typing", () => raise(T.TypeError, "cannot create 'typing.Union' instances"));
// (X | Y: the union, or NotImplemented; GenericAlias's | too)
let unionOf: (a: any, b: any) => any;
{
  // (what | joins without asking typing.py, as CPython's is_unionable: None,
  // a class, an alias, a union, a type alias statement's TypeAliasType)
  const typeAliasType = (): any => getattr(hooks.importModule("_typing"), "TypeAliasType");
  const unionable = (x: any): boolean => x === null || isType(x) || x instanceof PyGenericAlias || x instanceof PyUnion || (typeof x === "object" && typeOf(x).$name === "TypeAliasType" && typeOf(x) === typeAliasType());
  // (a member as Union[...] takes it: a class or the like as it is, any
  // other through typing's _type_check, which may refuse it)
  const checked = (x: any): any => (unionable(x) ? x : callObj(getattr(hooks.importModule("typing"), "_type_check"), [x, "Union[arg, ...]: each arg must be a type."]));
  // (CPython's unionbuilder: the members, each once, a union's spread)
  const build = (items: any[], check: boolean): any => {
    const args: any[] = [];
    // (the hashable members by their exact hashes, as CPython's unionbuilder's set: each hashed once, then found by
    // an equal hash and identity or equality; the unhashable ones in a list, by equality)
    const hashable: any[] = [];
    const lanes: bigint[] = [];
    let table: number[] = new Array(8).fill(-1);
    let unhashable: any[] | null = null;
    const add = (x: any) => {
      if (x === null) x = T.NoneType;
      else if (x instanceof PyUnion) {
        for (const y of x.args) add(y);
        return;
      }
      if (check) x = checked(x);
      let lane: bigint | undefined;
      try {
        lane = O.memberLane(x);
      } catch (e: any) {
        if (!isinstance(toPyExc(e), T.TypeError)) throw e;
      }
      if (lane === undefined) {
        if (unhashable !== null && O.truth(O.contains(unhashable, x))) return;
        (unhashable ??= []).push(x);
      } else {
        // (as CPython's unionbuilder: PySet_Contains, then PySet_Add, each hashing x again and probing the set's
        // table, comparing each member of an equal hash on the way; the add's slot is the one the probe ends at,
        // and the table grows as a set's does)
        if (setProbe(table, lanes, hashable, x, O.memberLane(x), true)[0] >= 0) return;
        const added = O.memberLane(x);
        const [found, slot] = setProbe(table, lanes, hashable, x, added, true);
        if (found < 0) {
          table[slot] = hashable.length;
          hashable.push(x);
          lanes.push(added);
          if (hashable.length * 5 >= (table.length - 1) * 3) table = setResize(table, lanes, hashable.length * 4);
        }
      }
      args.push(x);
    };
    for (const x of items) add(x);
    if (args.length === 0) raise(T.TypeError, "Cannot take a Union of no types.");
    if (args.length === 1) return args[0];
    const u = new PyUnion(args);
    u.hashable = hashable;
    u.lanes = lanes;
    // (the frozenset made of the set: its table, the set's as it is when that is the size set_merge picks, else
    // rebuilt in the set's slot order)
    u.table = hashable.length * 5 >= 21 && table.length !== tableSize(hashable.length * 2) ? setResize(table, lanes, hashable.length * 2) : table;
    u.unhashable = unhashable;
    return u;
  };
  // (X | Y on classes, aliases and unions, as CPython's _Py_union_type_or)
  const make = (a: any, b: any): any => (unionable(a) && unionable(b) ? build([a, b], false) : NotImplemented);
  unionOf = make;
  method(type, "__or__", (a: any, b: any) => make(a, b));
  method(type, "__ror__", (a: any, b: any) => make(b, a));
  // (a union's own |, checked, as CPython's union_nb_or: a member that
  // isn't a class goes to typing's _type_check)
  method(unionType, "__or__", (a: any, b: any) => build([a, b], true));
  method(unionType, "__ror__", (a: any, b: any) => build([b, a], true));
  // (Union[X, ...]: _Py_union_from_tuple, checked)
  unionType.$dict.set("__class_getitem__", new PyClassMethod(builtin((_cls: any, item: any) => build(typeOf(item) === T.tuple ? [...item] : [item], true), "__class_getitem__")));
  method(unionType, "__repr__", (u: PyUnion) => u.args.map(typingTypeRepr).join(" | "));
  method(unionType, "__eq__", (u: PyUnion, o: any) => {
    if (!(o instanceof PyUnion)) return NotImplemented;
    // (the hashable members as CPython's frozensets compare, by PyObject_RichCompareBool: the same frozenset, equal
    // at once; else the same number, their hashes if both were taken, then each of u's members in its table's order
    // looked up in o's table by its kept hash, so no member is hashed again)
    if (u !== o) {
      if (u.hashable.length !== o.hashable.length) return false;
      if (u.hashed && o.hashed && O.hashOfLanes(u.lanes) !== O.hashOfLanes(o.lanes)) return false;
      for (const k of u.table) if (k >= 0 && setProbe(o.table, o.lanes, o.hashable, u.hashable[k], u.lanes[k], true)[0] < 0) return false;
    }
    if (u.unhashable === null || o.unhashable === null) return u.unhashable === o.unhashable;
    if (u.unhashable.length !== o.unhashable.length) return false;
    return u.unhashable.every((x) => O.truth(O.contains(o.unhashable!, x))) && o.unhashable.every((x) => O.truth(O.contains(u.unhashable!, x)));
  });
  // (as CPython's union_hash: an unhashable member's own error, then its frozenset's hash)
  method(unionType, "__hash__", (u: PyUnion) => {
    if (u.unhashable !== null) {
      for (const x of u.unhashable) O.hashAny(x);
      raise(T.TypeError, `union contains ${u.unhashable.length} unhashable elements`);
    }
    u.hashed = true;
    return O.normBig(O.hashOfLanes(u.lanes));
  });
  // (dir() without __module__, which CPython's union answers without listing it)
  method(unionType, "__dir__", (u: PyUnion) => O.toArray(callObj(object.$dict.get("__dir__"), [u])).filter((n: any) => n !== "__module__"));
  (unionType as any).$final = true;
  // (each member in order through the whole protocol, stopping at the
  // first that holds, as isinstance() with a tuple: an alias raises only
  // when it is reached)
  method(unionType, "__instancecheck__", (u: PyUnion, x: any) => u.args.some((t) => hooks.isinstance(x, t)));
  method(unionType, "__subclasscheck__", (u: PyUnion, c: any) => u.args.some((t) => hooks.issubclass(c, t)));
  method(unionType, "__mro_entries__", (u: PyUnion, _bases: any) => raise(T.TypeError, `Cannot subclass ${repr(u)}`));
  getset(unionType, "__args__", (u: PyUnion) => tuple(u.args));
  getset(unionType, "__parameters__", (u: PyUnion) => (u.params ??= tuple(typingParams(u.args))));
  getset(unionType, "__origin__", (_u: PyUnion) => unionType);
  // (an instance's __name__, __qualname__ and __module__, as CPython's: the type's)
  getset(unionType, "__name__", (_u: PyUnion) => "Union");
  getset(unionType, "__qualname__", (_u: PyUnion) => "Union");
  getset(unionType, "__module__", (_u: PyUnion) => "typing");
  // (its type variables substituted, as CPython's union_getitem: _Py_subs_parameters (lib/_typing.py), then a union
  // of the new members, checked)
  method(unionType, "__getitem__", (u: PyUnion, k: any) => {
    if ((u.params ??= tuple(typingParams(u.args))).length === 0) raise(T.TypeError, `${repr(u)} is not a generic class`);
    return build([...callObj(getattr(hooks.importModule("_typing"), "_subs_parameters"), [u, tuple(u.args), u.params, k])], true);
  });
}

// types.GenericAlias: list[int] and the like, as CPython's
// Objects/genericaliasobject.c: __origin__ and __args__, CPython's repr,
// equality and hash by value, the origin's other attributes, calling it
// makes an origin instance (its __orig_class__ set), a base class through
// __mro_entries__, never an isinstance() class. Substituting type variables
// isn't done yet: refused.
export class PyGenericAlias {
  // (starred: *list[int], what unpacking an alias gives; params: the
  // computed __parameters__, kept once computed)
  starred = false;
  params: any[] | undefined = undefined;
  constructor(public origin: any, public args: any[]) {}
}
// (the __class_getitem__ of the builtins that are generic, as CPython 3.14's:
// it makes the alias; memoryview's set by src/runtime/memoryview.ts)
// (a tuple of arguments kept as given, so __args__ is that tuple, as CPython's Py_GenericAlias)
export const genericClassGetitem = new PyClassMethod(builtin((cls: any, item: any) => new PyGenericAlias(cls, isinstance(item, T.tuple) ? item : [item]), "__class_getitem__"));
export const genericAliasType = builtinTypeFor("GenericAlias", PyGenericAlias, "types", (...a: any[]) => {
  if (a.length !== 2) raise(T.TypeError, `GenericAlias expected 2 arguments, got ${a.length}`);
  const [origin, args] = a;
  // (a tuple kept as given, so __args__ is that tuple, as CPython's ga_new)
  return new PyGenericAlias(origin, isinstance(args, T.tuple) ? args : [args]);
});
T.GenericAlias = genericAliasType;
{
  const ga = genericAliasType;
  // (the names an alias answers itself; every other its origin's)
  const OWN = new Set(["__class__", "__bases__", "__origin__", "__args__", "__unpacked__", "__parameters__", "__typing_unpacked_tuple_args__", "__mro_entries__", "__reduce_ex__", "__reduce__", "__copy__", "__deepcopy__"]);
  const attr = typingAttr;
  // (an item of the repr, as CPython's ga_repr_item: ... for Ellipsis, an
  // alias's (anything with __origin__ and __args__) own repr, a class or
  // function by its __module__ and __qualname__, without "builtins.",
  // anything else its repr; an argument that is a list, its items so in
  // brackets, only at the top: a list in it is its repr, as
  // ga_repr_items_list, so a list holding itself is [[...]] inside)
  const argRepr = (t: any): string => (Array.isArray(t) && typeOf(t) === T.list ? `[${t.map(typeRepr).join(", ")}]` : typeRepr(t));
  const typeRepr = typingTypeRepr;
  method(ga, "__repr__", (a: PyGenericAlias) => `${a.starred ? "*" : ""}${typeRepr(a.origin)}[${a.args.length ? a.args.map(argRepr).join(", ") : "()"}]`);
  method(ga, "__getattribute__", (a: PyGenericAlias, name: string) => (OWN.has(name) ? genericGetattr(a, name, typeOf(a)) : getattr(a.origin, name)));
  getset(ga, "__origin__", (a) => a.origin);
  getset(ga, "__args__", (a) => tuple(a.args));
  getset(ga, "__unpacked__", (a) => a.starred);
  getset(ga, "__typing_unpacked_tuple_args__", (a) => (a.starred && a.origin === T.tuple ? tuple(a.args) : null));
  // (unpacking, *list[int]: one starred alias, as CPython's ga_iter)
  method(ga, "__iter__", (a: PyGenericAlias) => {
    const s = new PyGenericAlias(a.origin, a.args);
    s.starred = true;
    return O.iter([s]);
  });
  const params = typingParams;
  // (computed once, when first asked for and it succeeds, then kept)
  const paramsOf = (a: PyGenericAlias): any[] => (a.params ??= tuple(params(a.args)));
  getset(ga, "__parameters__", paramsOf);
  method(ga, "__mro_entries__", (a: PyGenericAlias, _bases: any) => tuple([a.origin]));
  method(ga, "__eq__", (a: PyGenericAlias, o: any) => {
    if (!(o instanceof PyGenericAlias)) return NotImplemented;
    if (a.starred !== o.starred) return false;
    return O.truth(O.eq(a.origin, o.origin)) && O.truth(O.eq(tuple(a.args), tuple(o.args)));
  });
  method(ga, "__hash__", (a: PyGenericAlias) => O.hashXor([O.hashExact(a.origin), O.hashExact(tuple(a.args))]));
  method(ga, "__or__", (a: any, b: any) => unionOf(a, b));
  method(ga, "__ror__", (a: any, b: any) => unionOf(b, a));
  method(ga, "__instancecheck__", (_a: any, _o: any) => raise(T.TypeError, "isinstance() argument 2 cannot be a parameterized generic"));
  method(ga, "__subclasscheck__", (_a: any, _o: any) => raise(T.TypeError, "issubclass() argument 2 cannot be a parameterized generic"));
  // (its type variables substituted, as CPython's ga_getitem: _Py_subs_parameters (lib/_typing.py), an alias of the
  // same origin, unpacked if it was)
  method(ga, "__getitem__", (a: PyGenericAlias, k: any) => {
    if (paramsOf(a).length === 0) raise(T.TypeError, `${repr(a)} is not a generic class`);
    const r = new PyGenericAlias(a.origin, [...callObj(getattr(hooks.importModule("_typing"), "_subs_parameters"), [a, tuple(a.args), paramsOf(a), k])]);
    r.starred = a.starred;
    return r;
  });
  // (by its own type: a subclass's instance copies as one)
  method(ga, "__reduce__", (a: PyGenericAlias) => {
    if (a.starred) raise(T.NotImplementedError, `reducing an unpacked alias (${repr(a)}) is not supported yet`);
    return tuple([typeOf(a), tuple([a.origin, tuple(a.args)])]);
  });
  method(ga, "__dir__", (a: PyGenericAlias) => {
    const names = new Set<string>([...O.toArray(callObj(hooks.importModule("builtins").dir, [a.origin])), ...OWN]);
    return [...names].sort();
  });
  const call = (a: PyGenericAlias, pos: any[], names: string[], values: any[]) => {
    const r = callKw(a.origin, pos, names, values);
    try {
      setattr(r, "__orig_class__", a);
    } catch (e: any) {
      const pe = toPyExc(e);
      if (!isinstance(pe, T.AttributeError) && !isinstance(pe, T.TypeError)) throw e;
    }
    return r;
  };
  const callFn: any = method(ga, "__call__", (a: PyGenericAlias, ...pos: any[]) => call(a, pos, [], []));
  // (by keyword: the receiver checked as method()'s own path checks it)
  callFn.$kw = (pos: any[], names: string[], values: any[]) => {
    if (!(pos[0] instanceof PyGenericAlias)) raise(T.TypeError, `descriptor '__call__' for 'types.GenericAlias' objects doesn't apply to a '${typeName(pos[0])}' object`);
    return call(pos[0], pos.slice(1), names, values);
  };
  callFn.$kwPos = true;
  // (subclassed by collections.abc's _CallableGenericAlias)
  subclassable(ga, PyGenericAlias, ["origin", "args"]);
  // (the builtins that are generic, as CPython 3.14's: their
  // __class_getitem__ makes the alias)
  for (const c of [T.list, T.tuple, T.dict, T.set, T.frozenset, T.enumerate, T.classmethod, T.staticmethod, T.BaseExceptionGroup]) c.$dict.set("__class_getitem__", genericClassGetitem);
  // (its __getattribute__ now in effect)
  bumpVersion(ga);
}

// Pickling support as in CPython's Objects/typeobject.c (reduce_newobj).
{
  const copyreg = () => hooks.importModule("copyreg");
  const objectGetstate = method(object, "__getstate__", (self: any) => {
    let state: any = null;
    if (hasInstanceDict(self)) {
      // The live attribute dict keeps the original key objects and excludes layout fields.
      const d = instanceDict(self);
      if (d.$m.size) state = d;
    }
    // (__slots__' values as CPython's object_getstate_default: those set,
    // by copyreg._slotnames, then (state, slots))
    const cls = typeOf(self);
    if (cls.$mro.some((c: any) => c.$dict.has("__slots__"))) {
      const slots = new PyDict();
      for (const n of O.toArray(callObj(getattr(copyreg(), "_slotnames"), [cls]))) {
        const v = getattrOpt(self, n);
        if (v !== NO_ATTR) dictSet(slots, n, v);
      }
      if (slots.$m.size) state = tuple([state, slots]);
    }
    return state;
  });
  const stateOf = (self: any) => callObj(getattr(self, "__getstate__"), []);
  for (const cls of [T.set, T.frozenset]) {
    method(cls, "__reduce__", (self: any) => tuple([typeOf(self), tuple([O.toArray(self)]), stateOf(self)]));
  }
  const reduceBytearray = (self: PyByteArray, proto: number | bigint) => {
    const state = stateOf(self);
    const args = self.n === 0 ? [] : proto < 3
      ? [decode(self, "latin-1"), "latin-1"]
      : [new PyBytes(self.a.slice(0, self.n))];
    return tuple([typeOf(self), tuple(args), state]);
  };
  method(T.bytearray, "__reduce__", (self: PyByteArray) => reduceBytearray(self, 2));
  // (the protocol is a C int there, as CPython's argument clinic "i")
  method(T.bytearray, "__reduce_ex__", (self: PyByteArray, proto: any = 0) => {
    const p = O.index(proto);
    if (p < -(2 ** 31) || p >= 2 ** 31) raise(T.OverflowError, "Python int too large to convert to C int");
    return reduceBytearray(self, p);
  });

  const reduceNewobj = (self: any) => {
    const cls = typeOf(self);
    if (cls.$ctor === null && cls.$module === "builtins" && lookupType(cls, "__getnewargs__") === undefined && lookupType(cls, "__getnewargs_ex__") === undefined) raise(T.TypeError, `cannot pickle '${cls.$name}' object`);
    let args: any[] = [];
    let kwargs: PyDict | null = null;
    const isTuple = (value: any): value is any[] => Array.isArray(value) && (value as any).$t === true;
    const gna = lookupType(cls, "__getnewargs_ex__");
    if (gna !== undefined) {
      const result = O.specialOf(self, gna, "__getnewargs_ex__")(self);
      if (!isTuple(result)) raise(T.TypeError, "__getnewargs_ex__ should return a tuple");
      if (result.length !== 2) raise(T.ValueError, "__getnewargs_ex__ should return a tuple of length 2");
      const [a, kw] = result;
      if (!isTuple(a) || !(kw instanceof PyDict)) raise(T.TypeError, "__getnewargs_ex__ must return a tuple and a dict");
      args = a;
      kwargs = kw;
    } else {
      const gn = lookupType(cls, "__getnewargs__");
      if (gn !== undefined) {
        const result = O.specialOf(self, gn, "__getnewargs__")(self);
        if (!isTuple(result)) raise(T.TypeError, "__getnewargs__ should return a tuple");
        args = result;
      }
    }
    const getstate = getattr(self, "__getstate__");
    // (a type whose state no attribute holds, _random.Random and its subclasses: with object's own __getstate__,
    // however it is reached, and no __getnewargs__ it would come back unseeded: CPython's object_getstate refuses)
    if (cls.$jsBase?.$joins === true && gna === undefined && lookupType(cls, "__getnewargs__") === undefined && getstate?.$self === self && isOwnSlot(getstate.$func, objectGetstate)) raise(T.TypeError, `cannot pickle '${typeName(self)}' object`);
    const state = callObj(getstate, []);
    const listitems = Array.isArray(self) && !(self as any).$t ? O.iter(self) : null;
    const dictitems = self instanceof PyDict ? O.iter(callObj(getattr(self, "items"), [])) : null;
    if (kwargs !== null && kwargs.$m.size) {
      return tuple([getattr(copyreg(), "__newobj_ex__"), tuple([cls, args, kwargs]), state, listitems, dictitems]);
    }
    return tuple([getattr(copyreg(), "__newobj__"), tuple([cls, ...args]), state, listitems, dictitems]);
  };
  const objectReduce = method(object, "__reduce__", (self: any) => callObj(getattr(copyreg(), "_reduce_ex"), [self, 0]));
  method(object, "__reduce_ex__", (self: any, proto: any = 0) => {
    const r = lookupType(typeOf(self), "__reduce__");
    if (r !== objectReduce) return callObj(getattr(self, "__reduce__"), []);
    if (Number(proto) >= 2) return reduceNewobj(self);
    return callObj(getattr(copyreg(), "_reduce_ex"), [self, proto]);
  });
}

// The dunders a builtin type defines as methods, not through its slot:
// method_descriptor in CPython, not wrapper_descriptor (CORR-D77-3)
for (const [t, name] of [[dict, "__getitem__"], [dict, "__contains__"], [list, "__getitem__"], [set, "__contains__"], [frozenset, "__contains__"]] as const) {
  const f = t.$dict.get(name);
  if (f !== undefined) f.$methodDescr = true;
}

// (an object whose class has a Python-level __buffer__, a class statement's own, not bytes' or bytearray's builtin
// one: PEP 688's exporter)
export function pyExporter(s: any): boolean {
  const f = lookupType(typeOf(s), "__buffer__");
  return f !== undefined && f !== lookupType(bytesType, "__buffer__") && f !== lookupType(bytearray, "__buffer__");
}

// (a list's reverse iterator, as reversed(list) gives one: reversed's steps, never adopted by a reversed subclass)
class ListRevIter extends ReversedIter {}
// (an iterator reversed() itself just made, by the sequence path, $fresh: only such a one becomes a subclass's
// instance, never an existing one a __reversed__ hook hands back)
function fresh(it: ReversedIter): ReversedIter {
  it.$fresh = true;
  return it;
}
