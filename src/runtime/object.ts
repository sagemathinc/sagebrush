// The object model: type objects, attribute lookup, calls, inline caches,
// exceptions.
//
// Value representation (see PLAN.md):
//   int    primitive integral number (always safe) | BigInt outside +-(2^53-1)
//   float  primitive non-integral number | FloatBox for integral values and -0.0
//   bool   JS boolean;  None  null;  str  JS string
//   list   JS Array;    tuple  JS Array with $t === true
//   other builtin values are instances of runtime classes whose prototype
//   carries `$cls` (their Python type);  instances of Python classes are
//   objects whose prototype chain holds only `$cls`, so a missing attribute
//   reads `undefined` and the instance dict is the object's own properties.
//
// `undefined` is never a Python value.  Runtime and compiled code use it for
// "missing": an unbound local, an absent attribute, an omitted argument.

export const hasOwn = Object.prototype.hasOwnProperty;

// ------------------------------------------------------------------ types

export interface PyType {
  (...args: any[]): any;
  $name: string;
  $qualname: string;
  $module: string;
  $dict: Map<string, any>;
  $bases: PyType[];
  $mro: PyType[];
  $ver: number;
  $subclasses: PyType[];
  // Instances of Python classes are created with `new $ctor()`.
  $ctor: (new () => any) | null;
  // True when some class in the MRO (other than `object`) overrides attribute
  // access, which disables the attribute caches.
  $customGet: boolean;
  $customSet: boolean;
  $kw?: (pos: any[], names: string[], values: any[]) => any;
  // JS class that instances of subclasses extend (list/tuple/dict/set layouts).
  $jsBase?: any;
  /** a JS-backed layout's own implementation field names (bytes' `a`/`n`, ...): not Python attributes */
  $impl?: Set<string>;
}

let versionCounter = 1;

// Builtin types, filled in as they are created.
export const T: Record<string, PyType> = Object.create(null);

// CPython's set_mro_error: the remaining lists' heads, each once, by name. Named by the name the class stores (a
// str subclass's by its value), without running any of the classes' own code: a metaclass's __name__, __hash__ or
// __eq__ could raise, or change the hierarchy while a __bases__ assignment is being undone.
function mroError(seqs: PyType[][]): never {
  const names = [...new Set(seqs.map((s) => s[0]))].map((c) => {
    const n = unbox(c.$name);
    return typeof n === "string" ? n : "?";
  });
  raise(T.TypeError, `Cannot create a consistent method resolution order (MRO) for bases ${names.join(", ")}`);
}

function c3Merge(seqs: PyType[][]): PyType[] {
  const out: PyType[] = [];
  seqs = seqs.map((s) => s.slice()).filter((s) => s.length);
  while (seqs.length) {
    let cand: PyType | undefined;
    for (const s of seqs) {
      const head = s[0];
      if (!seqs.some((o) => o.indexOf(head) > 0)) {
        cand = head;
        break;
      }
    }
    if (cand === undefined) mroError(seqs);
    out.push(cand);
    seqs = seqs.map((s) => (s[0] === cand ? s.slice(1) : s)).filter((s) => s.length);
  }
  return out;
}

function finishType(cls: PyType, name: string, bases: PyType[], dict: Map<string, any>, module: string) {
  cls.$name = name;
  cls.$qualname = name;
  cls.$module = module;
  cls.$dict = dict;
  cls.$bases = bases;
  cls.$mro = [cls, ...c3Merge([...bases.map((b) => b.$mro), bases])];
  cls.$ver = versionCounter++;
  cls.$subclasses = [];
  // (a subclass of a JS-backed builtin inherits the names of that builtin's
  // own implementation fields, so they are not exposed as Python attributes)
  for (const b of cls.$mro) if (b !== cls && b.$impl) for (const f of b.$impl) (cls.$impl ??= new Set()).add(f);
  for (const b of bases) b.$subclasses.push(cls);
  // (the Sequence or Mapping mark, "seq" or "map", CPython's Py_TPFLAGS_SEQUENCE / MAPPING: taken when the class is
  // made from the first class of its MRO that has one, as inherit_patma_flags; only ABCMeta changes it later)
  const marked = cls.$mro.find((b) => b !== cls && (b as any).$collFlag !== undefined);
  if (marked !== undefined) (cls as any).$collFlag = (marked as any).$collFlag;
  refreshFlags(cls);
}

function refreshFlags(cls: PyType) {
  // (any __slots__ in the MRO: only such a class's attribute reads try the sites' slot cache, getattrMiss)
  (cls as any).$slotted = cls.$mro.some((c) => c.$dict.has("__slots__"));
  cls.$customGet = cls.$mro.some((c) => c !== T.object && (c.$dict.has("__getattribute__") || c === T.type));
  cls.$customSet = cls.$mro.some((c) => c !== T.object && (c.$dict.has("__setattr__") || c.$dict.has("__delattr__")));
}

// (a type CPython makes without Py_TPFLAGS_BASETYPE, as a base: its own words, naming a lib class by c_name's name)
export function notBaseType(b: any): never {
  raise(T.TypeError, `type '${b.$tpName ?? (b.$module === "builtins" ? b.$name : `${b.$module}.${b.$name}`)}' is not an acceptable base type`);
}

// (the JS layout of a class with these bases so far, and one more base: a list/tuple/dict/set layout that is
// neither the other's subclass is CPython's layout conflict; the result is the more derived layout)
export function jsLayoutWith(layout: any, b: any): any {
  if (b.$jsBase === undefined || b.$jsBase === null) return layout;
  if (layout !== null && layout !== b.$jsBase && !(b.$jsBase.prototype instanceof layout) && !(layout.prototype instanceof b.$jsBase)) raise(T.TypeError, "multiple bases have instance lay-out conflict");
  return layout === null || b.$jsBase.prototype instanceof layout ? b.$jsBase : layout;
}

// A builtin type whose instances use a runtime representation.  `call`
// implements `T(...)`.
export function builtinType(name: string, bases: PyType[], call: (...args: any[]) => any, module = "builtins"): PyType {
  const cls = checkArity(call, name, false) as PyType;
  cls.$ctor = null;
  finishType(cls, name, bases, new Map(), module);
  cls.$dict.set("__new__", inheritedNew(cls));
  T[name] = cls;
  return cls;
}

// A type whose instances are ordinary attribute-dict objects: classes defined
// in Python, and builtin types that behave like them (exceptions, object).
export function objectType(name: string, bases: PyType[], dict: Map<string, any>, module: string): PyType {
  const cls = function (...args: any[]) {
    return construct(cls, args);
  } as PyType;
  cls.$kw = (pos, names, values) => constructKw(cls, pos, names, values);
  (cls as any).$kwPos = true;
  // Subclasses of list/tuple/dict/set use a JS subclass of the runtime
  // class (layout); everything else is an attribute-dict object.
  let layout: any = null;
  for (const b of bases) {
    if ((b as any).$final === true) {
      notBaseType(b);
    } else if (b.$jsBase !== undefined && b.$jsBase !== null) {
      layout = jsLayoutWith(layout, b);
    } else if (b.$ctor === null && b !== T.object) raise(T.TypeError, `subclassing '${b.$name}' is not supported yet`);
  }
  let Ctor: any;
  if (layout === ListLayout || layout === TupleLayout) {
    // Plain arrays with an own `$cls`, so V8's fast array builtins still apply.
    const isTuple = layout === TupleLayout;
    Ctor = function () {
      const a: any = [];
      a.$cls = cls;
      if (isTuple) a.$t = true;
      return a;
    };
  } else if (layout !== null) {
    Ctor = class extends layout {};
    Object.defineProperty(Ctor.prototype, "$cls", { value: cls, writable: true, configurable: true });
  } else {
    // (an exception's class: over its base's prototype, which has the accessors of the C fields, types.ts excFields)
    const up = bases.find((b: any) => b.$excFields === true) as any;
    const proto = Object.create(up === undefined ? null : up.$ctor.prototype);
    if (up !== undefined) (cls as any).$excFields = true;
    // (another base's fields too, class E(ValueError, OSError): one prototype, so its accessors copied)
    for (const b of bases as any[]) {
      if (b === up || b.$excFields !== true) continue;
      for (let q = b.$ctor.prototype; q !== null; q = Object.getPrototypeOf(q))
        for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(q))) if ((d as any).get !== undefined && !(k in proto)) Object.defineProperty(proto, k, d as any);
    }
    Object.defineProperty(proto, "$cls", { value: cls, writable: true, enumerable: true, configurable: true });
    Ctor = function () {} as any;
    Ctor.prototype = proto;
    // V8 keeps a new prototype in slow dictionary mode until a named store
    // on an instance updates an inline cache; do one now so `$cls` loads and
    // negative lookups through the prototype are fast from the start.
    new Ctor().$warm = 0;
  }
  cls.$ctor = Ctor;
  // (a layout marked $joins, _random.Random's, stays the builtin's own: two classes over it are bases together, as
  // CPython's best_base finds one solid base for both)
  cls.$jsBase = layout === null ? null : layout === ListLayout || layout === TupleLayout || layout.$joins === true ? layout : Ctor;
  finishType(cls, name, bases, dict, module);
  if (layout !== null && layout.prototype instanceof PrimBox) {
    const i = cls.$mro.findIndex((c) => c.$ctor === null && c.$jsBase !== undefined && c.$jsBase !== null);
    const px = hooks.primProxy(cls.$mro[i]);
    if (!cls.$mro.includes(px)) cls.$mro.splice(i, 0, px);
    refreshFlags(cls);
  }
  return cls;
}

// Layout markers for subclasses of list and tuple (see objectType).
export class ListLayout {}
export class TupleLayout {}
// Instances of metaclasses are type objects, made by type.__new__.
export class TypeLayout {}

// Instances of Python subclasses of int, float and str box the primitive
// value in `$v`.  The subclass's MRO gets a hidden copy of the base type
// whose methods unbox their arguments (see primProxy in types.ts).
export class PrimBox {
  declare $cls: any;
  $v: any;
}
export class IntLayout extends PrimBox {}
export class FloatLayout extends PrimBox {}
export class StrLayout extends PrimBox {}
export const unbox = (x: any): any => (x instanceof PrimBox ? x.$v : x);

export function isType(x: any): x is PyType {
  return typeof x === "function" && x.$dict !== undefined;
}

export function lookupType(cls: PyType, name: string): any {
  const mro = cls.$mro;
  for (let i = 0; i < mro.length; i++) {
    const v = mro[i].$dict.get(name);
    if (v !== undefined) return v;
  }
  return undefined;
}

// (type.__bases__ assignment, src/runtime/types.ts, as CPython's type_set_bases: the new bases and best base in place,
// then mro_hierarchy, each class's MRO made again and set at once, the class's then each subclass's; on an error, each
// MRO set put back unless a reentrant assignment set a newer one, and the bases unless it replaced them; the
// subclass links moved only when the bases are still these)
export function rebase(cls: PyType, bases: PyType[], basesTuple: any, best: PyType) {
  const oldBases = cls.$bases, oldTuple = (cls as any).$basesTuple, oldBest = (cls as any).$bestBase;
  cls.$bases = bases;
  (cls as any).$basesTuple = basesTuple;
  (cls as any).$bestBase = best;
  const temp: [PyType, PyType[], PyType[]][] = [];
  try {
    mroHierarchy(cls, temp);
  } catch (e) {
    for (let i = temp.length - 1; i >= 0; i--) {
      const [c, now, was] = temp[i];
      if (c.$mro === now) {
        c.$mro = was;
        bumpVersion(c);
      }
    }
    if ((cls as any).$basesTuple === basesTuple) {
      cls.$bases = oldBases;
      (cls as any).$basesTuple = oldTuple;
      (cls as any).$bestBase = oldBest;
    }
    throw e;
  }
  if ((cls as any).$basesTuple === basesTuple) {
    for (const b of oldBases) b.$subclasses = b.$subclasses.filter((x) => x !== cls);
    for (const b of bases) if (!b.$subclasses.includes(cls)) b.$subclasses.push(cls);
  }
  bumpVersion(cls);
}
// (CPython's mro_hierarchy: false when a reentrant assignment set the class's MRO while its own was being made)
function mroHierarchy(c: PyType, temp: [PyType, PyType[], PyType[]][]): boolean {
  const was = c.$mro;
  const now = mroInvoke(c);
  if (c.$mro !== was) return false;
  c.$mro = now;
  bumpVersion(c);
  temp.push([c, now, was]);
  for (const s of c.$subclasses.slice()) mroHierarchy(s, temp);
  return true;
}
// (CPython's mro_invoke: a class whose metaclass isn't type has its metaclass's mro() called, looked up on the
// metaclass, its result checked (mro_check: classes only, each with a layout the class's solid base has); else C3)
export const mroHooks: { check: ((c: PyType, mro: PyType[]) => void) | null } = { check: null };
function mroInvoke(c: PyType): PyType[] {
  const meta = typeOf(c);
  const custom = meta !== T.type;
  let r: any[];
  if (custom) {
    const f = lookupType(meta, "mro");
    if (f === undefined) raise(T.AttributeError, "mro");
    // (any iterable it returns, as a tuple: a Python list is the runtime's array)
    r = callObj(getattr(hooks.importModule("builtins"), "list"), [callSpecial(f, c, meta, [])]);
  } else r = mroImplementation(c);
  if (r.length === 0) raise(T.TypeError, "type MRO must not be empty");
  if (custom) mroHooks.check!(c, r);
  return r as PyType[];
}
// (CPython's mro_implementation: C3 over the class's bases as they are now)
export function mroImplementation(c: PyType): PyType[] {
  return [c, ...c3Merge([...c.$bases.map((b) => b.$mro), c.$bases])];
}

export function bumpVersion(cls: PyType) {
  cls.$ver = versionCounter++;
  refreshFlags(cls);
  for (const s of cls.$subclasses) bumpVersion(s);
}

// The first name of each class's dict that was added after the class was made: the class's __dict__ view shows its slot
// for the instances' __dict__ before it, where CPython's type_new puts it (types.ts's ClassMap)
const firstAdded = new WeakMap<PyType, string>();
export const firstAddedName = (cls: PyType): string | undefined => firstAdded.get(cls);
// The namespace of a class made from a dict (type(name, bases, dict)) that has keys other than plain strs. As in the dict
// it was copied from (PyDict's own store): a str subclass's key that hashes and compares as its value is stored under its
// value, the key itself kept in `orig`; one with a __hash__ or __eq__ of its own, or another object, under its {k, h}
// entry in `buckets`, found by a name of the same hash it compares equal to, as CPython's look-up in a type's dict finds it.
export class KeyedMap extends Map<any, any> {
  orig: Map<any, any> | null;
  buckets: Map<number, any[]> | null = null;
  hasNum: boolean;
  constructor(d: PyDict) {
    super(d.$m);
    this.orig = d.$orig === null ? null : new Map(d.$orig);
    this.hasNum = d.$hasNum;
    for (const mk of super.keys())
      if (mk !== null && typeof mk === "object") {
        const b = bucketOf(mk.h), l = (this.buckets ??= new Map()).get(b);
        if (l === undefined) this.buckets.set(b, [mk]);
        else l.push(mk);
      }
  }
  // (a dict's copy if a key isn't a plain str, else a Map)
  static of(d: PyDict): Map<any, any> {
    if (d.$orig !== null && d.$orig.size) return new KeyedMap(d);
    for (const mk of d.$m.keys()) if (typeof mk !== "string") return new KeyedMap(d);
    return new Map(d.$m);
  }
  // (what a dict over this one, the class's __dict__, needs to give its keys back)
  lend(d: PyDict): void {
    d.$orig = this.orig;
    d.$buckets = this.buckets;
    d.$hasNum = this.hasNum;
  }
  // (a key as the dict's owner wrote it)
  keyOf(mk: any): any {
    return mk !== null && typeof mk === "object" ? mk.k : this.orig?.get(mk) ?? mk;
  }
  private at(k: any): any {
    if (this.buckets === null || typeof k !== "string" || super.has(k)) return k;
    const h = hooks.hash(k), l = this.buckets.get(bucketOf(h));
    if (l !== undefined) for (const e of l.slice()) if (e.h === h && hooks.eq(e.k, k)) return e;
    return k;
  }
  get(k: any): any {
    return super.get(this.at(k));
  }
  has(k: any): boolean {
    return super.has(this.at(k));
  }
  set(k: any, v: any): this {
    // (while Map's own constructor fills it, there are no buckets yet)
    return super.set(this.buckets == null ? k : this.at(k), v);
  }
  delete(k: any): boolean {
    const mk = this.at(k);
    this.orig?.delete(mk);
    if (mk !== null && typeof mk === "object") {
      const l = this.buckets!.get(bucketOf(mk.h))!;
      l.splice(l.indexOf(mk), 1);
    }
    return super.delete(mk);
  }
}

export function classSet(cls: PyType, name: string, value: any): void {
  if (!cls.$dict.has(name) && firstAdded.get(cls) === undefined) firstAdded.set(cls, name);
  cls.$dict.set(name, value);
}
export function classDelete(cls: PyType, name: string): boolean {
  if (firstAdded.get(cls) === name) {
    // (the one added after it, if any, is now the first)
    const names = [...cls.$dict.keys()];
    const next = names[names.indexOf(name) + 1];
    if (next === undefined) firstAdded.delete(cls);
    else firstAdded.set(cls, next);
  }
  return cls.$dict.delete(name);
}

export function setTypeAttr(cls: PyType, name: string, value: any) {
  if (cls.$ctor === null && cls.$module === "builtins") raise(T.TypeError, `cannot set '${name}' attribute of immutable type '${cls.$name}'`);
  // a data descriptor of the metaclass takes it (type's __name__,
  // __qualname__, or a metaclass's property), as CPython's type.__setattr__
  const d = lookupType(typeOf(cls), name);
  if (d !== undefined && d !== null && typeof d === "object") {
    const set = lookupType(typeOf(d), "__set__");
    if (set !== undefined) {
      callDescrHook(set, d, [cls, value]);
      bumpVersion(cls);
      return;
    }
    // (a data descriptor with no __set__, a delete-only one: CPython's AttributeError, never the class's dict)
    if (lookupType(typeOf(d), "__delete__") !== undefined) raise(T.AttributeError, "__set__");
  }
  classSet(cls, name, value);
  bumpVersion(cls);
}

// (as setTypeAttr: CPython's type.__setattr__ with no value, the same
// TypeError for a builtin class, a data descriptor of the metaclass
// deleting it: a class's __annotations__)
export function delTypeAttr(cls: PyType, name: string) {
  if (cls.$ctor === null && cls.$module === "builtins") raise(T.TypeError, `cannot set '${name}' attribute of immutable type '${cls.$name}'`);
  const d = lookupType(typeOf(cls), name);
  if (d !== undefined && d !== null && typeof d === "object") {
    // (type's own writable ones without a deleter, __name__ or __doc__:
    // CPython's check_set_special_type_attr)
    if (typeOf(d) === T.getset_descriptor && d.owner === T.type && d.set !== null && d.del === null) raise(T.TypeError, `cannot delete '${name}' attribute of immutable type '${cls.$name}'`);
    const del = lookupType(typeOf(d), "__delete__");
    if (del !== undefined) {
      callDescrHook(del, d, [cls]);
      bumpVersion(cls);
      return;
    }
    if (lookupType(typeOf(d), "__set__") !== undefined) raise(T.AttributeError, "__delete__");
  }
  if (!classDelete(cls, name)) raise(T.AttributeError, `type object '${cls.$name}' has no attribute '${name}'`);
  bumpVersion(cls);
}

// ------------------------------------------------------------------ values

export class FloatBox {
  constructor(public v: number, readonly nanBits?: bigint) {}
}
// Iterators implement $next(), returning DONE when exhausted.
export const DONE: any = Object.freeze({ done: true });
export const NotImplemented: any = Object.create(null);
export const Ellipsis: any = Object.create(null);

// The dunders CPython's builtin types give through their slots
// (typeobject.c slotdefs): their methods are wrapper_descriptors
export const SLOT_WRAPPERS = new Set(
  ("__getattribute__ __getattr__ __setattr__ __delattr__ __repr__ __str__ __hash__ __call__ __lt__ __le__ __eq__ __ne__ __gt__ __ge__ " +
    "__iter__ __next__ __get__ __set__ __delete__ __init__ __del__ __await__ __aiter__ __anext__ __add__ __radd__ __sub__ __rsub__ " +
    "__mul__ __rmul__ __mod__ __rmod__ __divmod__ __rdivmod__ __pow__ __rpow__ __neg__ __pos__ __abs__ __bool__ __invert__ " +
    "__lshift__ __rlshift__ __rshift__ __rrshift__ __and__ __rand__ __xor__ __rxor__ __or__ __ror__ __int__ __float__ __index__ " +
    "__iadd__ __isub__ __imul__ __imod__ __ipow__ __ilshift__ __irshift__ __iand__ __ixor__ __ior__ __truediv__ __rtruediv__ " +
    "__floordiv__ __rfloordiv__ __itruediv__ __ifloordiv__ __matmul__ __rmatmul__ __imatmul__ __len__ __getitem__ __setitem__ " +
    "__delitem__ __contains__ __buffer__ __release_buffer__").split(" "),
);
export function typeOf(x: any): PyType {
  switch (typeof x) {
    case "number":
      return Number.isInteger(x) ? T.int : T.float;
    case "string":
      return T.str;
    case "boolean":
      return T.bool;
    case "bigint":
      return T.int;
    case "function":
      if (x.$dict !== undefined) return x.$meta ?? T.type;
      if (x.$self !== undefined) return T.method;
      // (a builtin type's method, unbound: CPython's method_descriptor, or
      // wrapper_descriptor for a slot's dunder, but for the few a type defines
// as methods, $methodDescr; types.ts)
      if (x.$pyfn === true && x.$builtinMethod === true) return (SLOT_WRAPPERS.has(x.__name__) && x.$methodDescr !== true ? T.wrapper_descriptor : T.method_descriptor) ?? T.function;
      return x.$pyfn === true ? T.function : T.builtin_function_or_method;
    case "object": {
      if (x === null) return T.NoneType;
      const c = x.$cls;
      if (c !== undefined) return c;
      if (Array.isArray(x)) return (x as any).$t === true ? T.tuple : T.list;
      if (x === NotImplemented) return T.NotImplementedType;
      if (x === Ellipsis) return T.ellipsis;
      if (x[Symbol.toStringTag] === "Generator") return T.generator;
      return T.object;
    }
  }
  throw new Error(`internal error: ${String(x)} is not a Python value`);
}

// (a lib class standing for a CPython C type: its tp_name, _pyjs_types.c_name)
export function typeName(x: any): string {
  const t: any = typeOf(x);
  return t.$tpName ?? t.$name;
}

// x's type as CPython's %T formats it (_PyType_GetFullyQualifiedName): a C type's tp_name, else the class's
// module and qualified name, the module left out for builtins and __main__ ('mpmath.matrices.matrices.matrix')
export function fullTypeName(x: any): string {
  const t: any = typeOf(x);
  if (t.$tpName !== undefined) return t.$tpName;
  const dm = t.$dict?.get("__module__");
  const m = typeof dm === "string" ? dm : t.$module;
  return typeof m !== "string" || m === "builtins" || m === "__main__" ? t.$qualname ?? t.$name : `${m}.${t.$qualname ?? t.$name}`;
}

export function isinstance(x: any, cls: PyType): boolean {
  if (cls === T.object) return true;
  return typeOf(x).$mro.includes(cls);
}

// ------------------------------------------------------------------ functions

export interface Signature {
  args: string[];
  posonly: number;
  vararg: string | null;
  kwonly: string[];
  kwarg: string | null;
}

// Mark a JS function as a Python function (compiled code) or a builtin
// method that binds like one (takes self first).
export function pyfn(f: any, name: string, sig: Signature | null = null): any {
  f.$pyfn = true;
  f.__name__ = name;
  f.__qualname__ = name;
  if (sig !== null) f.$sig = sig;
  return f;
}

export function builtin(f: any, name: string, sig: Signature | null = null): any {
  f.__name__ = name;
  f.__qualname__ = name;
  if (sig !== null) f.$sig = sig;
  return f;
}

export function sig(args: string[], opts: Partial<Signature> = {}): Signature {
  return { args, posonly: opts.posonly ?? 0, vararg: opts.vararg ?? null, kwonly: opts.kwonly ?? [], kwarg: opts.kwarg ?? null };
}

// A compiled function's call errors, in CPython's words (ceval.c's
// too_many_positional and missing_arguments): the function named by its
// __qualname__, every missing argument listed
function quoted(names: string[]): string {
  const q = names.map((n) => `'${n}'`);
  return q.length === 1 ? q[0] : q.length === 2 ? `${q[0]} and ${q[1]}` : `${q.slice(0, -1).join(", ")}, and ${q[q.length - 1]}`;
}
export function missingArgs(qual: string, kind: "positional" | "keyword-only", names: string[]): never {
  raise(T.TypeError, `${qual}() missing ${names.length} required ${kind} argument${names.length === 1 ? "" : "s"}: ${quoted(names)}`);
}
export function tooManyPositional(qual: string, argcount: number, defcount: number, given: number, kwonlyGiven = 0): never {
  const sig = defcount ? `from ${argcount - defcount} to ${argcount}` : `${argcount}`;
  const plural = defcount ? true : argcount !== 1;
  const kw = kwonlyGiven ? ` positional argument${given !== 1 ? "s" : ""} (and ${kwonlyGiven} keyword-only argument${kwonlyGiven !== 1 ? "s" : ""})` : "";
  raise(T.TypeError, `${qual}() takes ${sig} positional argument${plural ? "s" : ""} but ${given}${kw} ${given === 1 && !kwonlyGiven ? "was" : "were"} given`);
}
// (CPython's keyword-typo hint, Python/suggestions.c: the nearest of `candidates` to `name` by its Levenshtein distance,
// a move costing 2 and a case change 1, within (len(name) + len(candidate) + 3) * 2 / 6; "" when none is)
function kwSuggestion(name: string, candidates: string[]): string {
  const MOVE = 2, CASE = 1, MAX = 40;
  // (Py_TOLOWER: an ASCII letter's case only)
  const lower = (ch: string): string => (ch >= "A" && ch <= "Z" ? String.fromCharCode(ch.charCodeAt(0) + 32) : ch);
  const dist = (a: string, b: string, maxCost: number): number => {
    if (a === b) return 0;
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    a = a.slice(i); b = b.slice(i);
    let j = 0;
    while (j < a.length && j < b.length && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    a = a.slice(0, a.length - j); b = b.slice(0, b.length - j);
    if (!a.length || !b.length) return (a.length + b.length) * MOVE;
    if (a.length > MAX || b.length > MAX) return maxCost + 1;
    if (a.length > b.length) [a, b] = [b, a];
    if ((b.length - a.length) * MOVE > maxCost) return maxCost + 1;
    const row = Array.from({ length: a.length }, (_, k) => (k + 1) * MOVE);
    let result = 0;
    for (let bi = 0; bi < b.length; bi++) {
      let distance = (result = bi * MOVE), minimum = Infinity;
      for (let ai = 0; ai < a.length; ai++) {
        const sub = a[ai] === b[bi] ? 0 : lower(a[ai]) === lower(b[bi]) ? CASE : MOVE;
        const viaSub = distance + sub;
        distance = row[ai];
        result = Math.min(result + MOVE, distance + MOVE, viaSub);
        row[ai] = result;
        if (result < minimum) minimum = result;
      }
      if (minimum > maxCost) return maxCost + 1;
    }
    return result;
  };
  // (over the names' UTF-8 bytes, as suggestions.c reads them, an ASCII letter's case changed by its tolower)
  // (a byte at a time: a long name's bytes as one call's arguments would overflow the stack)
  const utf8 = (x: string): string => {
    let out = "";
    for (const b of new TextEncoder().encode(x)) out += String.fromCharCode(b);
    return out;
  };
  const nb = utf8(name);
  let best = "", bestDistance = Infinity;
  for (const c of candidates) {
    if (c === name) continue;
    const cb = utf8(c);
    const maxDistance = Math.min(Math.floor(((nb.length + cb.length + 3) * MOVE) / 6), bestDistance - 1);
    const d = dist(nb, cb, maxDistance);
    if (d > maxDistance) continue;
    best = c;
    bestDistance = d;
  }
  return best;
}
// (CPython's error for a keyword `name` doesn't take, with its hint: the nearest of `candidates`, the names it takes
// by keyword, as ceval's and the argument clinic's)
export function unexpectedKeyword(name: string, k: string, candidates: string[]): never {
  const hint = kwSuggestion(k, candidates);
  raise(T.TypeError, `${name}() got an unexpected keyword argument '${k}'${hint ? `. Did you mean '${hint}'?` : ""}`);
}
const defaultsOf = (fn: any): number => (fn.__defaults__ ? fn.__defaults__.length : 0);

// Lay out positional and keyword arguments as the implementation function's
// parameters: [...args, vararg tuple?, ...kwonly, kwarg dict?].  Missing
// arguments are `undefined`; the implementation applies defaults.  With fn,
// a compiled function (defn), its errors are CPython's, in CPython's order:
// the keywords' first, then too many positional arguments, then the missing
// positional and the missing keyword-only ones, each listed whole.
export function bindArgs(name: string, s: Signature, pos: any[], names: string[], values: any[], fn?: any): any[] {
  const n = s.args.length;
  if (fn !== undefined) name = String(fn.__qualname__);
  else if (pos.length > n && s.vararg === null) {
    raise(T.TypeError, `${name}() takes ${n} positional argument${n === 1 ? "" : "s"} but ${pos.length} ${pos.length === 1 ? "was" : "were"} given`);
  }
  const out = new Array(n);
  for (let i = 0; i < n && i < pos.length; i++) out[i] = pos[i];
  const kwonly = new Array(s.kwonly.length);
  let kwdict: any;
  if (s.kwarg !== null) kwdict = newDict();
  for (let i = 0; i < names.length; i++) {
    const k = names[i];
    const j = s.args.indexOf(k);
    if (j >= s.posonly) {
      if (out[j] !== undefined) raise(T.TypeError, `${name}() got multiple values for argument '${k}'`);
      out[j] = values[i];
      continue;
    }
    const m = s.kwonly.indexOf(k);
    if (m >= 0) {
      kwonly[m] = values[i];
      continue;
    }
    // (a str subclass key from a ** mapping kept as it was: kwDone's $keys)
    if (kwdict !== undefined) dictSet(kwdict, (names as any).$keys?.[i] ?? k, values[i]);
    else {
      // (a keyword no parameter takes: CPython's error names every positional-only parameter passed as a keyword, in
      // the parameters' order, whichever keyword it met first; only where there are none, this one)
      const posonly = s.args.slice(0, s.posonly).filter((x) => names.includes(x));
      if (posonly.length) raise(T.TypeError, `${name}() got some positional-only arguments passed as keyword arguments: '${posonly.join(", ")}'`);
      unexpectedKeyword(name, k, [...s.args.slice(s.posonly), ...s.kwonly]);
    }
  }
  if (fn !== undefined) {
    if (pos.length > n && s.vararg === null) tooManyPositional(name, n, defaultsOf(fn), pos.length, kwonly.filter((v) => v !== undefined).length);
    const required = n - defaultsOf(fn);
    const missing = s.args.filter((a, i) => i < required && out[i] === undefined);
    if (missing.length) missingArgs(name, "positional", missing);
    const kwd = fn.__kwdefaults__;
    const missingKw = s.kwonly.filter((a, i) => kwonly[i] === undefined && (kwd === null || kwd === undefined || dictGet(kwd, a) === undefined));
    if (missingKw.length) missingArgs(name, "keyword-only", missingKw);
  }
  if (s.vararg !== null) out.push(tuple(pos.slice(n)));
  for (const v of kwonly) out.push(v);
  if (s.kwarg !== null) out.push(kwdict);
  return out;
}

// A call with keywords bound to f's signature: a compiled function's by bindArgs alone; a builtin's with its counts and
// its required arguments checked as CPython's _PyArg_UnpackKeywords checks them, since the bound arguments go to the
// raw function, past the positional count's check
export function bindCall(f: any, pos: any[], names: string[], values: any[]): any[] {
  const s = f.$sig, range = f.$argRange;
  if (f.$defn || range === undefined) return bindArgs(f.__name__, s, pos, names, values, f.$defn ? f : undefined);
  const self = s.args[0] === "self" ? 1 : 0, total = s.args.length;
  const plural = (n: number) => (n === 1 ? "" : "s");
  if (self === 1 && f.$owner !== undefined && s.vararg === null && s.kwarg === null) {
    const given = pos.length - self + names.length, most = total - self + s.kwonly.length;
    if (given > most) raise(T.TypeError, `${f.__name__}() takes ${range[0] === most + self ? "exactly" : "at most"} ${most} ${pos.length === self ? "keyword " : ""}argument${plural(most)} (${given} given)`);
    const need = Math.min(s.posonly, range[0]) - self;
    if (pos.length - self < need) raise(T.TypeError, `${f.__name__}() takes ${need === total - self ? "exactly" : "at least"} ${need} positional argument${plural(need)} (${pos.length - self} given)`);
  }
  const out = bindArgs(f.__name__, s, pos, names, values);
  for (let i = self; i < range[0] && i < total; i++) if (out[i] === undefined) raise(T.TypeError, `${f.__name__}() missing required argument '${s.args[i]}' (pos ${i + 1 - self})`);
  return out;
}

export function tooManyArgs(f: any, given: number): never {
  tooManyPositional(String(f.__qualname__), f.$sig ? f.$sig.args.length : f.length, defaultsOf(f), given);
}

// (a positional call that left parameter `name` without a value: the
// parameters from it to the first with a default are all missing, as no
// keyword gave any of them)
export function missingArg(f: any, name: string, kwonly = false): never {
  const s = f.$sig;
  if (kwonly || !s) missingArgs(String(f.__qualname__), kwonly ? "keyword-only" : "positional", [name]);
  const i = s.args.indexOf(name);
  missingArgs(String(f.__qualname__), "positional", s.args.slice(i, Math.max(i + 1, s.args.length - defaultsOf(f))));
}

export function bindMethod(f: any, self: any): any {
  const m: any = (...a: any[]) => f(self, ...a);
  m.$self = self;
  // (__func__: a builtin method's receiver-checking form, never the raw function)
  m.$func = f.$owner !== undefined ? selfChecked(f) : f;
  m.$kw = (pos: any[], names: string[], values: any[]) => callKw(f, [self, ...pos], names, values);
  m.$kwPos = true;
  return m;
}

// The __call__ of f's type when it is not a function, bound as CPython's
// call slot binds it: through its own type's __get__(c, f, type(f)) when
// that exists (a classmethod, property or descriptor), else c itself
// (None then raises TypeError when called).
function callSlot(c: any, f: any): any {
  if (c === null) return null;
  const get = lookupType(typeOf(c), "__get__");
  return get !== undefined ? callObj(get, [c, f, typeOf(f)]) : c;
}

// Whether a function found on a type by a special-method lookup binds to the
// instance, as CPython's vectorcall_method binds only a descriptor: a Python
// function, or a builtin type's method (method_descriptor, wrapper_descriptor).
// A bound method, a builtin function and a type are not descriptors: CPython
// calls them without self (iterparse's `__next__ = gen.__next__`, `__call__ =
// len`).
// (typeOf's function cases without typeOf: this is on the per-call paths,
// callObj's __call__ and hash())
export function bindsAsDunder(f: any): boolean {
  return f.$pyfn === true && f.$self === undefined && f.$dict === undefined;
}
const NON_DESCRIPTOR = new WeakMap<any, any>();
// A function found by a special-method lookup, callable as f(self, ...args):
// itself when the call binds it; otherwise bound as CPython binds the rest,
// through its type's __get__ when it has one (a bound method's gives the
// method itself), else called with the arguments alone.  One wrapper per
// function, so a class and its subclass see the same one.
export function dunderFn(f: any): any {
  if (bindsAsDunder(f)) return f;
  let w = NON_DESCRIPTOR.get(f);
  if (w === undefined) {
    w = (self: any, ...args: any[]) => callObj(callSlot(f, self), args);
    w.$kw = (pos: any[], names: string[], values: any[]) => callKw(callSlot(f, pos[0]), pos.slice(1), names, values);
    w.$kwPos = true;
    NON_DESCRIPTOR.set(f, w);
  }
  return w;
}
// dunderFn for a lookup's result that may be absent or not a function
export const dunderOf = (f: any): any => (typeof f === "function" ? dunderFn(f) : f);

// A call with this many positional arguments or more is never spread into a
// JS call: V8 puts spread arguments on the stack, so f(*xs) of a few hundred
// thousand items was a RecursionError where CPython takes it.  It goes
// through the function's own array forms instead (callKw).
export const BIG_CALL = 2048;

export function callObj(f: any, args: any[]): any {
  if (args.length >= BIG_CALL) return callKw(f, args, [], []);
  if (typeof f === "function") return f(...args);
  const c = hooks.special(f, "__call__");
  if (c !== undefined) return c(f, ...args);
  raise(T.TypeError, `'${typeName(f)}' object is not callable`);
}

// Give a builtin that takes only positional arguments, any number of them, an
// array form for calls too big to spread (BIG_CALL); keywords stay refused.
export function positionalArray(f: any, impl: (pos: any[]) => any): any {
  f.$kw = (pos: any[], names: string[], _values: any[]) => {
    if (names.length) raise(T.TypeError, `${f.__name__ ?? f.$name ?? f.name}() takes no keyword arguments`);
    return impl(pos);
  };
  f.$kwPos = true;
  return f;
}

export function callKw(f: any, pos: any[], names: string[], values: any[]): any {
  if (typeof f === "function") {
    if (names.length === 0) {
      if (pos.length < BIG_CALL) return f(...pos);
      // The arguments as an array: a builtin's count checked first; then a
      // keyword adapter known to check the positional count itself ($kwPos:
      // compiled functions, bound methods, classes) or behind that check,
      // else the signature's binding; anything else is spread as before.
      if (f.$arity !== undefined) f.$arity(pos.length);
      if (f.$kw !== undefined) {
        if (f.$arity !== undefined || f.$kwPos === true) return f.$kw(pos, names, values);
      } else if (f.$sig !== undefined && f.$sig !== null) return (f.$raw ?? f)(...bindArgs(f.__name__, f.$sig, pos, names, values, f.$defn ? f : undefined));
      return f(...pos);
    }
    if (f.$kw !== undefined) return f.$kw(pos, names, values);
    if (f.$sig !== undefined) return (f.$raw ?? f)(...bindCall(f, pos, names, values));
    // (a builtin method by its qualified name, str.ljust(), as CPython 3.14's)
    raise(T.TypeError, `${f.$builtinMethod && f.__qualname__ ? f.__qualname__ : (f.__name__ ?? f.$name ?? f.name)}() takes no keyword arguments`);
  }
  const c = lookupType(typeOf(f), "__call__");
  if (c !== undefined) return typeof c === "function" && bindsAsDunder(c) ? callKw(c, [f, ...pos], names, values) : callKw(callSlot(c, f), pos, names, values);
  raise(T.TypeError, `'${typeName(f)}' object is not callable`);
}

// ------------------------------------------------------------------ construction

// Instances of a metaclass that overrides __call__ are created by it.
function metaCall(cls: any): any {
  const call = lookupType(cls.$meta, "__call__");
  if (call === hooks.typeCall) return undefined;
  // (a classmethod, a staticmethod or a callable object there, bound as any special method is)
  return typeof call === "function" ? dunderFn(call) : hooks.special(cls, "__call__");
}

function construct(cls: PyType, args: any[]): any {
  if ((cls as any).$meta !== undefined) {
    const call = metaCall(cls);
    if (call !== undefined) return call(cls, ...args);
  }
  return constructPlain(cls, args);
}

export function constructPlain(cls: PyType, args: any[]): any {
  if (cls.$ctor === null) return cls(...args);
  let c = (cls as any).$ni;
  if (c === undefined || c.ver !== cls.$ver) {
    const raw = lookupType(cls, "__new__");
    c = (cls as any).$ni = { ver: cls.$ver, nw: effectiveNew(raw), init: dunderOf(lookupType(cls, "__init__")), abs: raw === objectNew };
  }
  let nw = c.nw;
  let o: any;
  let init = c.init;
  let sub: any = null;
  if (nw !== undefined && nw !== objectNew) {
    // A staticmethod assigned after class creation (e.g. @warnings.deprecated)
    // is still a descriptor object here, with its own callable protocol.
    o = typeof nw === "function" ? nw(cls, ...args) : callObj(nw, [cls, ...args]);
    if (!isinstance(o, cls)) return o;
    // (an instance of a subclass is initialized by its own type's __init__,
    // as CPython's type.__call__ does: type(obj).__init__)
    const t = typeOf(o);
    if (t !== cls) ({ init, nw, sub } = subclassInit(t));
  } else {
    // (only object's own __new__ refuses an abstract class; a builtin base's allocator, list's, doesn't, as CPython's
    // object_new and list's tp_new)
    if (c.abs) abstractCheck(cls, args.length > 0 && init === objectInit);
    o = new cls.$ctor!();
  }
  if (init === objectInit) {
    if (args.length && (nw === undefined || nw === objectNew)) noArgs(cls, sub);
  } else {
    const r = init(o, ...args);
    if (r !== null) raise(T.TypeError, `__init__() should return None, not '${typeName(r)}'`);
  }
  return o;
}

function constructKw(cls: PyType, pos: any[], names: string[], values: any[]): any {
  if ((cls as any).$meta !== undefined) {
    const call = metaCall(cls);
    if (call !== undefined) return callKw(call, [cls, ...pos], names, values);
  }
  return constructPlainKw(cls, pos, names, values);
}

// the __init__ and __new__ that decide how type(obj) is initialized. Its
// __new__ is CPython's tp_new slot: the __new__ its MRO finds, but where
// that is object.__new__, set by a class (`__new__ = object.__new__`), the
// slot the type inherits from its first base (CORR-6AF-1).
function tpNew(t: any): any {
  const e = effectiveNew(lookupType(t, "__new__"));
  if (e !== objectNew || t === T.object) return e;
  const base = t.$bases?.[0];
  return base === undefined ? objectNew : tpNew(base);
}
function subclassInit(t: any): { init: any; nw: any; sub: any } {
  return { init: dunderOf(lookupType(t, "__init__")), nw: tpNew(t), sub: t };
}
// arguments object.__init__ can't take: CPython's object_new's message, or,
// for a returned subclass (its __new__ already ran), object_init's
function noArgs(cls: any, sub: any): never {
  raise(T.TypeError, sub === null ? `${cls.$name}() takes no arguments` : `${sub.$name}.__init__() takes exactly one argument (the instance to initialize)`);
}

export function constructPlainKw(cls: PyType, pos: any[], names: string[], values: any[]): any {
  if (cls.$ctor === null) return callKw(cls, pos, names, values);
  const raw = lookupType(cls, "__new__");
  let nw = effectiveNew(raw);
  let o: any;
  let init = dunderOf(lookupType(cls, "__init__"));
  let sub: any = null;
  if (nw !== undefined && nw !== objectNew) {
    o = callKw(nw, [cls, ...pos], names, values);
    if (!isinstance(o, cls)) return o;
    const t = typeOf(o);
    if (t !== cls) ({ init, nw, sub } = subclassInit(t));
  } else {
    if (raw === objectNew) abstractCheck(cls, pos.length + names.length > 0 && init === objectInit);
    o = new cls.$ctor!();
  }
  if (init === objectInit) {
    if (nw === undefined || nw === objectNew) noArgs(cls, sub);
    return o;
  }
  const r = callKw(init, [o, ...pos], names, values);
  if (r !== null) raise(T.TypeError, `__init__() should return None, not '${typeName(r)}'`);
  return o;
}

function checkObjectInit(self: any, excess: boolean): null {
  if (self === undefined) raise(T.TypeError, "descriptor '__init__' of 'object' object needs an argument");
  if (excess) {
    const cls = typeOf(self);
    const init = dunderOf(lookupType(cls, "__init__"));
    const nw = tpNew(cls);
    // (as CPython's object_init: object's own name for an overridden __init__, else the class's)
    if (init !== objectInit) noArgs(cls, T.object);
    // (a builtin type object.__new__ refuses ($ctor null: CPython's has its own tp_new, or none, as
    // string.templatelib.TemplateIter's) is not one whose tp_new is object_new)
    if ((nw === undefined || nw === objectNew) && cls.$ctor !== null) noArgs(cls, cls);
  }
  return null;
}

export const objectInit = pyfn(function __init__(self: any, ...args: any[]) {
  return checkObjectInit(self, args.length !== 0);
}, "__init__");
objectInit.$kw = (pos: any[], names: string[]) => checkObjectInit(pos[0], pos.length > 1 || names.length !== 0);
objectInit.$kwPos = true;
// (an abstract class, one whose own __abstractmethods__ is set and true (type's getset sets $abstract), is not
// instantiated, as CPython's object_new: Py_TPFLAGS_IS_ABSTRACT; `excess`, arguments object_new refuses (its class's
// __new__ not object's own, or its __init__ object's), refused first, as object_new's order)
export function abstractCheck(cls: PyType, excess: boolean): void {
  if ((cls as any).$abstract !== true) return;
  if (excess) noArgs(cls, null);
  // (the names listed, sorted and joined, an exception from any of those steps propagating, as CPython's object_new)
  const am = cls.$dict.get("__abstractmethods__");
  if (am === undefined) raise(T.AttributeError, "__abstractmethods__");
  const items = [...(hooks.toList(am) as any[])];
  hooks.sortList(items);
  const names = items.map((n) => {
    if (!isinstance(n, T.str)) raise(T.TypeError, `sequence item: expected str instance, ${typeName(n)} found`);
    return String(unbox(n));
  });
  const what = names.length === 1 ? `abstract method '${names[0]}'` : `abstract methods ${names.map((n) => `'${n}'`).join(", ")}`;
  raise(T.TypeError, `Can't instantiate abstract class ${cls.$qualname ?? cls.$name} without an implementation for ${what}`);
}
export const objectNew = builtin(function __new__(cls: PyType, ...args: any[]) {
  if (cls === undefined) raise(T.TypeError, "object.__new__(): not enough arguments");
  if (!isType(cls)) raise(T.TypeError, `object.__new__(X): X is not a type object (${typeName(cls)})`);
  if (cls.$ctor === null) raise(T.TypeError, `object.__new__(${(cls as any).$tpName ?? cls.$name}) is not safe, use ${(cls as any).$tpName ?? cls.$name}.__new__()`);
  if ((cls as any).$abstract === true) abstractCheck(cls, args.length > 0 && (tpNew(cls) !== objectNew || dunderOf(lookupType(cls, "__init__")) === objectInit));
  return new cls.$ctor();
}, "__new__");
objectNew.$static = true; // (a builtin __new__ is static: never bound to an instance, as CPython's)

// A builtin type's __new__ until it has its own (an allocator, types.ts):
// it makes only the type's subtypes ("dict.__new__(object): object is not a
// subtype of dict", as CPython's), through the next __new__ in its MRO
function inheritedNew(owner: PyType): any {
  const nw: any = builtin(function __new__(cls: any, ...args: any[]) {
    if (cls === undefined) raise(T.TypeError, `${owner.$name}.__new__(): not enough arguments`);
    if (!isType(cls)) raise(T.TypeError, `${owner.$name}.__new__(X): X is not a type object (${typeName(cls)})`);
    if (!cls.$mro.includes(owner)) raise(T.TypeError, `${owner.$name}.__new__(${cls.$name}): ${cls.$name} is not a subtype of ${owner.$name}`);
    return effectiveNew(nw)(cls, ...args);
  }, "__new__");
  nw.$allocator = owner;
  nw.$inherited = true;
  nw.$static = true;
  return nw;
}
// The __new__ an inherited one calls (constructing an instance of a subtype
// needs no check)
function effectiveNew(nw: any): any {
  while (nw !== undefined && nw.$inherited === true) {
    const mro = nw.$allocator.$mro;
    let next: any;
    for (let i = 1; i < mro.length && next === undefined; i++) next = mro[i].$dict.get("__new__");
    nw = next;
  }
  return nw;
}

// ------------------------------------------------------------------ attributes

export function isDataDescriptor(d: any): boolean {
  if (d === null || typeof d !== "object") return false;
  const t = typeOf(d);
  return lookupType(t, "__set__") !== undefined || lookupType(t, "__delete__") !== undefined;
}

// Python must never reach JavaScript objects (design/security.md).  Names
// starting with `$` are the runtime's own slots ($cls, $m, ...), so Python
// attribute access never sees them. A new attribute is defined as an own data
// property: besides making `__proto__` safe on layouts that inherit
// Object.prototype, this keeps a module in V8's fast-property representation
// when Python adds globals after its compiled body has run; one generic
// `o[name] = value` store otherwise normalizes a sufficiently large module to
// dictionary properties.
export const reservedName = (name: string): boolean => name.charCodeAt(0) === 36;
/** A lookup table with no prototype: only its own entries are ever found
 * (a Python-chosen key like "constructor" is not in it), design/security.md rule 6. */
export const table = <V extends object>(entries: V): V => Object.assign(Object.create(null), entries);
function reservedAttr(o: any, name: string): never {
  raise(T.AttributeError, `'${typeName(o)}' object attribute '${name}' is reserved: names starting with '$' belong to the runtime`);
}
// Property names that are the object's own business: an array's length and elements are its list's, and the runtime calls
// its methods (push, slice, filter, ...); a JS-backed layout has fields (bytes' `a`, complex's `im`). A Python attribute
// of such a name, on an instance of a class made from list, tuple, bytes, ..., is the property `$a_length`, `$a_filter`,
// `$a_im` (a `$` key, which no Python name reaches). Python never adds to Array.prototype, so a name is one or not for
// good. The attribute sites' fast paths read and write the property `name`: they never hold one of these.
const arrayName = (name: string): boolean => name in Array.prototype || /^\d+$/.test(name);
const implField = (o: any, name: string): boolean => o.$cls !== undefined && o.$cls.$impl !== undefined && o.$cls.$impl.has(name);
const takenName = (o: any, name: string): boolean => (Array.isArray(o) && arrayName(name)) || implField(o, name);
const propOf = (o: any, name: string): string => (takenName(o, name) ? `$a_${name}` : name);
const ownAttr = (o: any, name: string): boolean => hasOwn.call(o, propOf(o, name));
export function putAttr(o: any, name: string, v: any): void {
  // (every Python-named write comes here: setattr, the store cache, an
  // instance's __dict__ and its assignment, import *)
  name = propOf(o, name);
  // Namespace proxies must take their set trap: defining on the proxy would
  // put the name on its empty JavaScript target instead of in the Python
  // mapping.  (import * writes through both the exact-dict and layered forms.)
  if (o[NS_DICT] !== undefined || o[NS_GLOBALS] !== undefined) o[name] = v;
  else if (!hasOwn.call(o, name)) Object.defineProperty(o, name, { value: v, writable: true, enumerable: true, configurable: true });
  else o[name] = v;
}

// Instances with an attribute dict: objects created from a Python class or a
// module, never runtime-internal objects.
// (a class whose __slots__ give its instances none: $noDict, types.ts)
// (a built-in type whose own instances have one: $hasDict, staticmethod and classmethod)
// (nor a bare object(): object's instances have no __dict__, as CPython's, so setting an attribute on one is an
// AttributeError)
export function hasInstanceDict(o: any): boolean {
  return o !== null && typeof o === "object" && o.$cls !== undefined && (o.$cls.$ctor !== null || o.$cls.$hasDict === true) && o.$cls.$noDict !== true && o.$cls !== T.object;
}

// d, found on t for the instance o.  (None is JS null, which a
// descriptor's __get__ reads as access on the class: for the instance None,
// as on its type NoneType, a method is bound and a get/set descriptor gives
// its value, as CPython's lookup does; None.__class__ was the descriptor
// itself, and so isinstance(None, an ABC) a TypeError)
// A descriptor's __get__ as CPython's slot_tp_descr_get calls it: the raw class attribute called with the
// descriptor, the instance (None for a class) and the owner (a staticmethod's function, a callable object's
// __call__; a classmethod or other non-callable CPython's TypeError)
function callDescrGet(g: any, d: any, o: any, t: any): any {
  return typeof g === "function" ? g(d, o, t) : callObj(g, [d, o, t]);
}
// A descriptor's __set__, __delete__ or __set_name__ as CPython's vectorcall_method calls it: the class attribute
// bound to the descriptor as any method is (a function as a method, a staticmethod's function as it is, a
// classmethod bound to its class, a callable object as it is, another descriptor through its own __get__)
function callDescrHook(raw: any, d: any, args: any[]): any {
  if (typeof raw === "function") return callObj(dunderFn(raw), [d, ...args]);
  return callObj(descrGet(raw, d, typeOf(d)), args);
}
function descrGet(d: any, o: any, t: PyType): any {
  const none = o === null && t === T.NoneType;
  if (typeof d === "function") return d.$pyfn === true && (o !== null || none) && d.$static !== true ? bindMethod(d, o) : d;
  if (d !== null && typeof d === "object") {
    if (none && typeOf(d) === T.getset_descriptor) {
      if (!isinstance(o, d.owner)) raise(T.TypeError, `descriptor '${d.name}' for '${d.owner.$tpName ?? d.owner.$name}' objects doesn't apply to a 'NoneType' object`);
      return d.get(o);
    }
    const g = lookupType(typeOf(d), "__get__");
    if (g !== undefined) return callDescrGet(g, d, o, t);
  }
  return d;
}

// __getattr__(o, name); with a default (getattr(o, name, dflt)) an
// AttributeError from it gives the default, as in CPython.
function callGetattrHook(gf: any, o: any, name: string, dflt: any): any {
  if (typeof gf === "function") gf = dunderFn(gf);
  if (dflt === undefined) return gf(o, name);
  try {
    return gf(o, name);
  } catch (e) {
    if (!isinstance(e, T.AttributeError)) throw e;
    return dflt;
  }
}

export function getattr(o: any, key: any, dflt?: any): any {
  const name = attrName(key);
  if (reservedName(name)) {
    if (dflt !== undefined) return dflt;
    raise(T.AttributeError, `'${typeName(o)}' object has no attribute '${name}'`);
  }
  if (isType(o)) {
    // (a metaclass's own __getattribute__, then its __getattr__, as
    // CPython's slot_tp_getattr_hook; type's own lookup otherwise)
    const meta = typeOf(o);
    if (meta !== T.type) {
      const ga = lookupType(meta, "__getattribute__");
      const own = ga !== undefined && ga !== T.object.$dict.get("__getattribute__") && ga !== T.type.$dict.get("__getattribute__");
      const gf = lookupType(meta, "__getattr__");
      if (own || gf !== undefined) {
        try {
          return own ? metaHookCall(ga, o, meta, hookKey(ga, key, name)) : typeGetattr(o, name);
        } catch (e) {
          if (!isinstance(e, T.AttributeError)) throw e;
          if (gf === undefined) {
            if (dflt !== undefined) return dflt;
            throw e;
          }
        }
        try {
          return metaHookCall(gf, o, meta, hookKey(gf, key, name));
        } catch (e) {
          if (dflt === undefined || !isinstance(e, T.AttributeError)) throw e;
          return dflt;
        }
      }
    }
    return typeGetattr(o, name, dflt);
  }
  const t = typeOf(o);
  if (t.$customGet) {
    const raw = lookupType(t, "__getattribute__");
    const ga = dunderOf(raw);
    if (ga !== undefined) {
      try {
        return ga(o, hookKey(raw, key, name));
      } catch (e) {
        if (!isinstance(e, T.AttributeError)) throw e;
        const gf = lookupType(t, "__getattr__");
        if (gf !== undefined) return callGetattrHook(gf, o, hookKey(gf, key, name), dflt);
        if (dflt !== undefined) return dflt;
        throw e;
      }
    }
  }
  return genericGetattr(o, name, t, dflt, true, key);
}

// What getattr(o, name) gives, or NO_ATTR where it would raise AttributeError: hasattr(), getattr() with a
// default and the runtime's own probes.  getattr's default path answers a plain miss (nothing on the type, the
// instance, a class's __getattr__ or a module's PEP 562 one; an unset __slots__ slot; a property without a getter)
// without building an AttributeError and its traceback;
// an AttributeError that user code raises (a property's getter, a __getattr__, a __getattribute__ override) is
// still built, and only it, of the AttributeError family, means absent.  Any other exception propagates.
// (NO_ATTR never reaches Python: getattr only hands its default back.)
export const NO_ATTR: any = Object.freeze(Object.create(null));
export function getattrOpt(o: any, name: any): any {
  try {
    return getattr(o, name, NO_ATTR);
  } catch (e: any) {
    if (e?.$cls !== undefined && isinstance(e, T.AttributeError)) return NO_ATTR;
    throw e;
  }
}

// (types.ts: whether an instance's classes' __dict__ descriptor is cleared, sys._clear_type_descriptors; then
// "__dict__" is an ordinary name of its attributes, as CPython's generic getattr, setattr and delattr find no
// descriptor for it, while super() and a saved descriptor still reach object's and the class's own)
let dictClearedOf: (o: any) => boolean = () => false;
export function setDictClearedOf(f: (o: any) => boolean): void {
  dictClearedOf = f;
}
const plainDictName = (o: any, name: string, d: any): boolean =>
  name === "__dict__" && d !== undefined && d === T.object.$dict.get("__dict__") && hasInstanceDict(o) && dictClearedOf(o);

// (hook false: object.__getattribute__ itself, CPython's
// PyObject_GenericGetAttr, which never calls __getattr__; the slot does,
// once. A class as the object: its own __dict__ is its instance dict, read
// raw)
export function genericGetattr(o: any, name: string, t: PyType, dflt?: any, hook = true, key: any = name): any {
  if (key !== name) attrKeyCheck(key);
  if (reservedName(name)) return getattr(o, name, dflt);
  let d = lookupType(t, name);
  if (plainDictName(o, name, d)) d = undefined;
  const ownDict = isType(o) ? o.$dict.has(name) : hasInstanceDict(o) && ownAttr(o, name);
  // A data descriptor without __get__ yields to the instance dict.
  if (d !== undefined && isDataDescriptor(d) && (lookupType(typeOf(d), "__get__") !== undefined || !ownDict)) {
    // (with a default, a builtin descriptor's own miss, an unset slot or a property without a getter, answered
    // without building its AttributeError: then __getattr__, as CPython's slot_tp_getattr_hook)
    if (dflt !== undefined && descrMisses(d, o)) {
      const gf = hook ? lookupType(t, "__getattr__") : undefined;
      return gf !== undefined ? callGetattrHook(gf, o, hookKey(gf, key, name), dflt) : dflt;
    }
    return hook ? descrGetOrGetattr(d, o, t, key) : descrGet(d, o, t);
  }
  if (ownDict) return isType(o) ? o.$dict.get(name) : o[propOf(o, name)];
  if (typeof o === "function" && o.$attrs !== undefined && o.$attrs.has(name)) return o.$attrs.get(name);
  if (d !== undefined) return hook ? descrGetOrGetattr(d, o, t, key) : descrGet(d, o, t);
  const gf = hook ? lookupType(t, "__getattr__") : undefined;
  if (gf !== undefined) return callGetattrHook(gf, o, hookKey(gf, key, name), dflt);
  if (t.$name === "module" && hasInstanceDict(o) && typeof o.__name__ === "string") {
    // PEP 562: a module-level __getattr__ answers for missing attributes
    const g = Object.prototype.hasOwnProperty.call(o, "__getattr__") ? o.__getattr__ : undefined;
    if (g !== undefined && name !== "__getattr__") {
      if (dflt === undefined) return callObj(g, [key]);
      try {
        return callObj(g, [key]);
      } catch (e: any) {
        if (isinstance(e, T.AttributeError)) return dflt;
        throw e;
      }
    }
    // (a session's module, Sage mode's __main__: a Sage name it hasn't loaded yet, from its _Session, NS_LAZY, as a
    // global load's miss gets it, so __main__.X and getattr(__main__, X) are Sage's)
    const lazy = o[NS_LAZY];
    if (lazy !== undefined) {
      // (the session itself back: not one of its names, modules.ts lazyName)
      const v = callObj(getattr(lazy, "_miss"), [name]);
      if (v !== lazy) return dictMeta(globalsDict(o)).loads++, v;
    }
    if (dflt !== undefined) return dflt;
    raiseMissing(`module '${o.__name__}' has no attribute '${name}'`, ownMissing(o), name, o, key);
  }
  if (dflt !== undefined) return dflt;
  raiseMissing(`'${(t as any).$tpName ?? t.$name}' object has no attribute '${name}'`, t.$dict.get("__sagebrush_missing__"), name, o, key);
}

// A builtin descriptor's __get__ -> whether its get of o would raise its own AttributeError (types.ts: a
// member_descriptor's unset slot, a property with no getter), so a lookup with a default skips building it.  A
// probe is false wherever __get__ would do anything else (a wrong receiver's TypeError, a getter to call).
const descrMissProbes = new Map<any, (d: any, o: any) => boolean>();
export function setDescrMissProbe(get: any, probe: (d: any, o: any) => boolean): void {
  descrMissProbes.set(get, probe);
}
function descrMisses(d: any, o: any): boolean {
  if (d === null || typeof d !== "object") return false;
  const g = lookupType(typeOf(d), "__get__");
  const p = g === undefined ? undefined : descrMissProbes.get(g);
  return p !== undefined && p(d, o);
}

// (a miss's name and obj, set on its error as CPython's: in AttributeError's name and obj slots (types.ts), never
// the instance dict; pickled, name kept and obj not, as CPython's AttributeError_getstate)
export function missingNameObj(e: any, name: any, obj: any): any {
  Object.defineProperty(e, "$attr_name", { value: name, writable: true, enumerable: false, configurable: true });
  Object.defineProperty(e, "$attr_obj", { value: obj, writable: true, enumerable: false, configurable: true });
  return e;
}

// What a library class or module of Sagebrush's that lacks a public name
// raises: its __sagebrush_missing__'s `error`, whose str() adds the hook's
// hint, where to search for what Sagebrush has (the _not_yet module,
// modules.ts: a name of numpy's, matplotlib's, ... not in Sagebrush yet).
function ownMissing(m: any): any {
  return Object.prototype.hasOwnProperty.call(m, "__sagebrush_missing__") ? m.__sagebrush_missing__ : undefined;
}
// (the AttributeError of the hook's own type, its `error`, which adds the hint
// only when it is shown, from its name and hook: a miss that hasattr() catches
// costs no more than a plain one)
function raiseMissing(msg: string, h: any, name: string, o: any, key: any): never {
  // (a private name, or a package's submodule not imported yet: CPython's plain AttributeError; either way with name
  // and obj, as CPython's)
  const plain = h === undefined || name.startsWith("_") || h.$submodules?.includes(name);
  const e = newException(plain ? T.AttributeError : h.$attrs?.get("error") ?? getattr(h, "error", T.AttributeError), [msg]);
  missingNameObj(e, key, o);
  // (the _not_yet module's hook: kept out of the instance dict; another library's error class (pandas') reads its own _sagebrush_hint)
  if (!plain) {
    if (h.$notYet === true) Object.defineProperty(e, "$hint", { value: h, writable: true, enumerable: false, configurable: true });
    else e._sagebrush_hint = h;
  }
  if (handledExceptions.length !== 0) setContext(e);
  throw e;
}

// An AttributeError from a descriptor's __get__ falls back to __getattr__.
function descrGetOrGetattr(d: any, o: any, t: PyType, name: string): any {
  if (d === null || typeof d !== "object") return descrGet(d, o, t);
  const gf = lookupType(t, "__getattr__");
  if (gf === undefined) return descrGet(d, o, t);
  try {
    return descrGet(d, o, t);
  } catch (e) {
    if (!isinstance(e, T.AttributeError)) throw e;
    return callGetattrHook(gf, o, name, undefined);
  }
}

// (a metaclass's hook called as CPython's call_attribute: a function with
// the class, a descriptor bound through its __get__, another callable with
// the name alone)
function metaHookCall(f: any, cls: any, meta: any, name: string): any {
  if (typeof f === "function" && bindsAsDunder(f)) return f(cls, name);
  const get = lookupType(typeOf(f), "__get__");
  return get !== undefined ? callObj(callDescrGet(get, f, cls, meta), [name]) : callObj(f, [name]);
}
export function typeGetattr(cls: PyType, name: string, dflt?: any): any {
  const meta = (cls as any).$meta ?? T.type;
  const md = lookupType(meta, name);
  // (a metaclass data descriptor wins only with a getter, as CPython's type_getattro: a set-only one leaves the
  // class's own value)
  if (md !== undefined && isDataDescriptor(md) && (typeof md !== "object" || md === null || lookupType(typeOf(md), "__get__") !== undefined)) return descrGet(md, cls, meta);
  const d = lookupType(cls, name);
  if (d !== undefined) {
    if (typeof d === "function") return unboundFunction(d); // functions on a class are plain functions (builtin ones check their receiver)
    if (d !== null && typeof d === "object") {
      const g = lookupType(typeOf(d), "__get__");
      if (g !== undefined) return callDescrGet(g, d, null, cls);
    }
    return d;
  }
  if (md !== undefined) return descrGet(md, cls, meta);
  if (dflt !== undefined) return dflt;
  raise(T.AttributeError, `type object '${cls.$name}' has no attribute '${name}'`);
}

// A builtin method (types.ts method(): a JS function taking self first, its
// immutable owner in $owner) as Python may hold it: `list.append` and friends
// check self's type, as CPython's do, on every way of calling them
// (positionally, by keyword, self= included).  The raw function trusts its
// receiver; it is used only where the receiver is known to be right (an
// instance's own lookup) and is never handed to Python: class lookup, the
// class's __dict__, super(), function.__get__ and a bound method's __func__
// all give this form.  One per function, made for its owner (never for the
// class it happened to be reached through: bool.bit_length checks for int).
// The arguments str's own methods read as a str value, by position (self
// being 0) and by keyword: there, and only there, a str subclass's
// instance is taken by its value, as CPython's C methods take it.  Every
// other argument is passed as it is, so its own protocol applies: join's
// iterable is iterated, translate's table indexed, splitlines' keepends
// tested for truth, an index or a width read through __index__, format's
// and %'s arguments formatted with their own __repr__, __str__, __format__.
// (partition and rpartition take their separator as it is: it is in their result, a str subclass's instance too)
const STR_VALUE_ARGS: Record<string, number[]> = {
  split: [1], rsplit: [1], replace: [1, 2],
  count: [1], find: [1], rfind: [1], index: [1], rindex: [1], startswith: [1], endswith: [1],
  strip: [1], lstrip: [1], rstrip: [1], removeprefix: [1], removesuffix: [1],
  center: [2], ljust: [2], rjust: [2], encode: [1, 2], __format__: [1],
  __contains__: [1], __add__: [1], __eq__: [1], __ne__: [1], __lt__: [1], __le__: [1], __gt__: [1], __ge__: [1],
};
const STR_VALUE_KEYWORDS: Record<string, string[]> = { split: ["sep"], rsplit: ["sep"], encode: ["encoding", "errors"] };
const strBox = (a: any) => a instanceof PrimBox && typeof a.$v === "string";
// (whether a type's lookup found a builtin's own slot method: the raw function, or the receiver-checking wrapper
// Python code gets from it (a class body's __iter__ = dict.__iter__ stores that), as CPython sees one slot)
export const isOwnSlot = (found: any, raw: any): boolean => found === raw || (raw !== undefined && raw !== null && found !== undefined && found === raw.$selfChecked);
export function selfChecked(f: any): any {
  if (f.$selfChecked !== undefined) return f.$selfChecked;
  // (a subclass's unboxing copy of int's, float's or str's method is that
  // method as Python sees it: J.__repr__ is int.__repr__, as in CPython)
  if (f.$orig !== undefined) return (f.$selfChecked = selfChecked(f.$orig));
  const cls: PyType = f.$owner;
  if (cls === undefined) throw new Error(`selfChecked: ${f.__name__} has no owner`);
  // (a slot wrapper's words for a slot's method, as CPython's __init__ is one; a method descriptor's otherwise)
  const slot = f.$slotWrapper === true;
  const check = (self: any) => {
    if (self === undefined) raise(T.TypeError, slot ? `descriptor '${f.__name__}' of '${cls.$name}' object needs an argument` : `unbound method ${cls.$name}.${f.__name__}() needs an argument`);
    if (!isinstance(self, cls)) raise(T.TypeError, slot ? `descriptor '${f.__name__}' requires a '${(cls as any).$tpName ?? cls.$name}' object but received a '${typeName(self)}'` : `descriptor '${f.__name__}' for '${(cls as any).$tpName ?? cls.$name}' objects doesn't apply to a '${typeName(self)}' object`);
  };
  // (int's, float's and str's own methods take a subclass instance, a box,
  // as self by its value, as CPython's: str.__eq__(K('ab'), 'ab'), or a
  // class body's __hash__ = str.__hash__; of the other arguments only the
  // str values STR_VALUE_ARGS names, any other passed as it is; __format__
  // takes the instance itself, an empty spec being str(self), as CPython's)
  const prim = (cls === T.str || cls === T.int || cls === T.float) && f.__name__ !== "__format__" && f.$keepArgs !== true;
  const valueArgs = cls === T.str ? STR_VALUE_ARGS[f.__name__] : undefined;
  const valueKeywords = cls === T.str ? STR_VALUE_KEYWORDS[f.__name__] : undefined;
  // (argument i, self being 0, as passed on)
  const arg = (a: any, i: number) => (valueArgs?.includes(i) && strBox(a) ? a.$v : a);
  const c: any = function (self: any, ...args: any[]) {
    check(self);
    return f(prim && self instanceof PrimBox ? self.$v : self, ...args.map((a, i) => arg(a, i + 1)));
  };
  // (its name, signature, qualname, ...; not the raw function's own keyword
  // adapter, nor anything leading back to the raw function)
  for (const k of Object.keys(f)) if (k !== "$kw" && k !== "$raw" && k !== "$selfChecked") c[k] = f[k];
  // keywords: the receiver is checked once it is known (self= included), then
  // the raw function (or its own adapter) runs
  const kw = f.$kw;
  if (kw !== undefined) {
    c.$kw = (pos: any[], names: string[], values: any[]) => {
      check(pos[0]);
      if (prim && pos[0] instanceof PrimBox) pos = [pos[0].$v, ...pos.slice(1)];
      if (valueArgs) pos = [pos[0], ...pos.slice(1).map((a, i) => arg(a, i + 1))];
      if (valueKeywords) values = values.map((v, j) => (valueKeywords.includes(names[j]) && strBox(v) ? v.$v : v));
      return kw(pos, names, values);
    };
  } else if (f.$sig !== undefined) {
    c.$kw = (pos: any[], names: string[], values: any[]) => {
      if (pos.length === 0) check(undefined); // (the receiver is never a keyword)
      const a = bindCall(f, pos, names, values);
      check(a[0]);
      if (prim && a[0] instanceof PrimBox) a[0] = a[0].$v;
      if (valueArgs) for (let i = 1; i < a.length; i++) a[i] = arg(a[i], i);
      return (f.$raw ?? f)(...a);
    };
    c.$kwPos = true;
  }
  c.$selfChecked = c;
  f.$selfChecked = c;
  return c;
}

// A function found in a class's dict, as Python sees it when no instance binds it.
export function unboundFunction(d: any): any {
  return d.$owner !== undefined ? selfChecked(d) : d;
}

// A special method found on a type, called for self as CPython's
// vectorcall_method: a function (or a builtin type's method) with self
// first; another object with a __get__ (staticmethod, classmethod, a
// descriptor) bound by it to self and owner, then called with the rest; any
// other callable with the rest (the correctness review CORR-96B-1)
function callSpecial(f: any, self: any, owner: any, args: any[]): any {
  if (typeof f === "function" && !isType(f) && f.$self === undefined && (typeOf(f) === T.function || f.$builtinMethod === true)) return f(self, ...args);
  const get = lookupType(typeOf(f), "__get__");
  // (the __get__ called as CPython's slot_tp_descr_get: the raw one found on
  // the descriptor's type, with (descriptor, receiver, owner), through the
  // callable protocol: a staticmethod's function, a classmethod's TypeError)
  if (get !== undefined) return callObj(callObj(get, [f, self, owner]), args);
  return callObj(f, args);
}
// A class's attribute set and deleted through its metaclass's own
// __setattr__ and __delattr__ when it has one, as CPython's type slots
// (type's own: typeSetattr, typeDelattr)
export function setattr(o: any, key: any, v: any): void {
  const name = attrName(key);
  if (reservedName(name)) reservedAttr(o, name);
  if (isType(o)) {
    const meta = typeOf(o);
    if (meta !== T.type) {
      const sa = lookupType(meta, "__setattr__");
      if (sa !== undefined && sa !== typeSetattr) {
        callSpecial(sa, o, meta, [key, v]);
        return;
      }
    }
    return setTypeAttr(o, name, v);
  }
  const t = typeOf(o);
  if (t.$customSet) {
    const sa = lookupType(t, "__setattr__");
    if (sa !== undefined && sa !== objectSetattr) {
      callSpecial(sa, o, t, [key, v]);
      return;
    }
  }
  genericSetattr(o, name, v, t, key);
}

export { callDescrHook, callDescrGet };
export function genericSetattr(o: any, name: string, v: any, t: PyType, key: any = name) {
  if (key !== name) attrKeyCheck(key);
  if (reservedName(name)) reservedAttr(o, name);
  let d = lookupType(t, name);
  if (plainDictName(o, name, d)) d = undefined;
  if (d !== undefined && d !== null && typeof d === "object") {
    const s = lookupType(typeOf(d), "__set__");
    if (s !== undefined) {
      callDescrHook(s, d, [o, v]);
      return;
    }
    // (a delete-only data descriptor: CPython's AttributeError, never the instance's dict)
    if (lookupType(typeOf(d), "__delete__") !== undefined) raise(T.AttributeError, "__set__");
  }
  // (None has no __dict__: CPython's AttributeError, after a data
  // descriptor's own answer, such as __class__'s TypeError)
  if (o === null) raise(T.AttributeError, `'NoneType' object has no attribute '${name}' and no __dict__ for setting new attributes`);
  if (hasInstanceDict(o)) {
    if (key === name) putAttr(o, name, v);
    else setAttrKey(instanceDict(o), name, key, v);
    return;
  }
  if (typeof o === "function" && o.$pyfn === true) {
    if (name === "__defaults__" || name === "__name__" || name === "__qualname__" || name === "__doc__" || name === "__module__") o[name] = v;
    else (o.$attrs ??= new Map()).set(name, v);
    return;
  }
  if (d !== undefined) raise(T.AttributeError, `'${(t as any).$tpName ?? t.$name}' object attribute '${name}' is read-only`);
  raise(T.AttributeError, `'${(t as any).$tpName ?? t.$name}' object has no attribute '${name}' and no __dict__ for setting new attributes`);
}

// (object's on a class is CPython's hackcheck TypeError: a class's
// attributes are type's to set)
export function notForType(o: any, fn: string): void {
  if (isType(o)) raise(T.TypeError, `can't apply this ${fn} to ${typeName(o)} object`);
}
// (a slot wrapper's arguments, as CPython's: the receiver, then exactly n
// more, checked before anything is read or changed, the correctness review CORR-96B-2)
export function slotArgs(fn: string, owner: string, a: ArrayLike<any>, n: number, receiver?: (x: any) => void): void {
  if (a.length === 0) raise(T.TypeError, `descriptor '${fn}' of '${owner}' object needs an argument`);
  receiver?.(a[0]);
  if (a.length - 1 !== n) raise(T.TypeError, n === 2 ? `${fn} expected 2 arguments, got ${a.length - 1}` : `expected 1 argument, got ${a.length - 1}`);
}
// (keywords refused with a slot wrapper's message)
export function noKeywords(f: any): any {
  f.$kw = (pos: any[], names: string[], values: any[]) => (names.length ? raise(T.TypeError, `wrapper ${f.__name__}() takes no keyword arguments`) : f(...pos));
  return f;
}
// Use the spelling for property and descriptor lookup, but pass the original
// Python name to user hooks and to the instance dict on a new store.
export function attrName(key: any): string {
  if (typeof key === "string") return key;
  if (key instanceof StrLayout) return key.$v;
  return raise(T.TypeError, `attribute name must be string, not '${typeName(key)}'`);
}
// (a str subclass name used by the generic lookup and the instance dict, which hold one property per spelling: its
// hash and equality must be its spelling's. Checked there only: a user hook receives the name unhashed, as CPython's)
function attrKeyCheck(key: any): void {
  if (key instanceof StrLayout && primitiveKey(key) === undefined && (keyHash(null, key) !== hooks.hash(key.$v) || !hooks.eq(key, key.$v)))
    raise(T.TypeError, `attribute name of type '${typeName(key)}' does not match its str value`);
}
// (the name a lookup hook receives: the original object for a hook written in Python, as CPython passes it; its
// spelling for a builtin one (super's, GenericAlias's), which looks names up by it and finds what the original finds.
// A __setattr__ or __delattr__ hook always receives the original: a builtin one may store it, as dict.__setitem__
// does for a class that uses it as its __setattr__)
function hookKey(f: any, key: any, name: string): any {
  if (key === name) return name;
  if (typeof f !== "function") return key;
  return typeOf(f) === T.function ? key : name;
}
export const objectSetattr = noKeywords(pyfn(function __setattr__(o: any, name: string, v: any) {
  slotArgs("__setattr__", "object", arguments, 2);
  notForType(o, "__setattr__");
  genericSetattr(o, attrName(name), v, typeOf(o), name);
  return null;
}, "__setattr__"));

// type.__setattr__ and type.__delattr__ (types.ts puts them on type)
const typeAttrName = (fn: string, c: any, name: any): string => {
  if (!isType(c)) raise(T.TypeError, `descriptor '${fn}' requires a 'type' object but received a '${typeName(c)}'`);
  // (a str subclass by its spelling, as CPython's type_setattro stores an exact str)
  return attrName(name);
};
const typeReceiver = (fn: string) => (c: any) => {
  if (!isType(c)) raise(T.TypeError, `descriptor '${fn}' requires a 'type' object but received a '${typeName(c)}'`);
};
export const typeSetattr = noKeywords(pyfn(function __setattr__(c: any, name: any, v: any) {
  slotArgs("__setattr__", "type", arguments, 2, typeReceiver("__setattr__"));
  setTypeAttr(c, typeAttrName("__setattr__", c, name), v);
  return null;
}, "__setattr__"));
export const typeDelattr = noKeywords(pyfn(function __delattr__(c: any, name: any) {
  slotArgs("__delattr__", "type", arguments, 1, typeReceiver("__delattr__"));
  delTypeAttr(c, typeAttrName("__delattr__", c, name));
  return null;
}, "__delattr__"));
export function delattr(o: any, key: any): void {
  const name = attrName(key);
  if (reservedName(name)) reservedAttr(o, name);
  if (isType(o)) {
    const meta = typeOf(o);
    if (meta !== T.type) {
      const dl = lookupType(meta, "__delattr__");
      if (dl !== undefined && dl !== typeDelattr) {
        callSpecial(dl, o, meta, [key]);
        return;
      }
    }
    return delTypeAttr(o, name);
  }
  const t = typeOf(o);
  const dl = lookupType(t, "__delattr__");
  if (dl !== undefined && dl.$genericDelattr !== true) {
    callSpecial(dl, o, t, [key]);
    return;
  }
  genericDelattr(o, name, t, key);
}

export function genericDelattr(o: any, name: string, t: PyType, key: any = name): void {
  if (key !== name) attrKeyCheck(key);
  if (reservedName(name)) reservedAttr(o, name);
  if (name === "__dict__" && hasInstanceDict(o) && lookupType(t, "__dict__") === lookupType(T.object, "__dict__") && !t.$mro.some((c: any) => c.$dictDescrCleared === true)) {
    // (an exception's is a C descriptor's, which refuses)
    if (t.$mro.includes(T.BaseException as any)) raise(T.TypeError, "cannot delete __dict__");
    if (isinstance(o, T.module)) raise(T.AttributeError, "readonly attribute");
    detachInstanceDict(o);
    for (const k of attrNames(o)) delete o[propOf(o, k)];
    return;
  }
  let d = lookupType(t, name);
  if (plainDictName(o, name, d)) d = undefined;
  if (d !== undefined && d !== null && typeof d === "object") {
    const del = lookupType(typeOf(d), "__delete__");
    if (del !== undefined) {
      callDescrHook(del, d, [o]);
      return;
    }
    if (lookupType(typeOf(d), "__set__") !== undefined) raise(T.AttributeError, "__delete__");
  }
  // (a session's module, Sage mode's __main__: `del __main__.X` deletes X for good, as `del X` does, index.ts delName;
  // a Sage name not loaded yet deletes as a bound one does)
  const lazy = hasInstanceDict(o) ? o[NS_LAZY] : undefined;
  const unloaded = lazy !== undefined && callObj(getattr(lazy, "_delete"), [name]) === true;
  if (hasInstanceDict(o) && ownAttr(o, name)) {
    delete o[propOf(o, name)];
    forgetKeyObject(o, name);
    return;
  }
  if (unloaded) return;
  if (typeof o === "function" && o.$attrs?.delete(name)) return;
  // (an object without a __dict__ (a bare object(), None, a slotted instance) says so, as CPython's generic delete)
  // (a builtin function has none either; a Python function has one)
  const noDict = !hasInstanceDict(o) && (typeof o !== "function" || t.$name === "builtin_function_or_method");
  // (name and obj set for a str subclass's name only, as CPython 3.14.10's: an exact str's delete leaves them None)
  const msg = `'${(t as any).$tpName ?? t.$name}' object has no attribute '${name}'${noDict ? " and no __dict__ for setting new attributes" : ""}`;
  if (key === name) raise(T.AttributeError, msg);
  raiseMissing(msg, undefined, name, o, key);
}

// ------------------------------------------------------------------ inline caches
//
// Each attribute or method-call site gets its own small generated function,
// so each owns its V8 type feedback.  Caches are keyed on (class, version);
// any change to a class or its bases bumps the version.

// The prototype an instance of a Python class has: its constructor's (an
// array, for a list or tuple subclass).
function instanceProto(cls: PyType): any {
  return cls.$jsBase === ListLayout || cls.$jsBase === TupleLayout ? Array.prototype : cls.$ctor!.prototype;
}

// (types.ts's PyMember, a __slots__ member descriptor: its JS prototype carries this symbol, set once when types.ts
// loads; no Python object can have a property keyed by a JS symbol)
export const SLOT_MEMBER = Symbol("slot member");
let slotMemberProto: any = null;
export function setSlotMemberProto(p: any): void {
  if (slotMemberProto === null) {
    slotMemberProto = p;
    Object.defineProperty(p, SLOT_MEMBER, { value: true });
  }
}

function getattrMiss(o: any, name: string, S: any): any {
  if (isType(o)) {
    // Class attributes that are plain values or functions can be cached
    // on (class, version); descriptors and type's own attributes cannot.
    const v = getattr(o, name);
    const d = lookupType(o, name);
    if (d !== undefined && d === v && lookupType(typeOf(o), name) === undefined && (typeof d !== "object" || d === null || lookupType(typeOf(d), "__get__") === undefined)) {
      S.tc = o;
      S.tv = o.$ver;
      S.tval = v;
    }
    return v;
  }
  if (o !== null && typeof o === "object" && o.$cls !== undefined) {
    const cls: PyType = o.$cls;
    // (a __slots__ member's value, cached for the site, outside the stub so that its fast paths keep their shape,
    // and tried only for a class with __slots__ in its MRO, so that no other read pays for it: the instance's own
    // runtime key, the own-property check kept when hardened; unset, the slow path)
    if ((cls as any).$slotted === true && cls === S.mc && cls.$ver === S.mv) {
      const t = o[S.mk];
      if (t !== undefined && (!hardened || hasOwn.call(o, S.mk))) return t;
    }
    if (!cls.$customGet && cls.$ctor !== null) {
      const d = lookupType(cls, name);
      if (d === undefined || !isDataDescriptor(d)) {
        if (ownAttr(o, name)) {
          if (takenName(o, name)) return o[propOf(o, name)]; // (never cached: the fast path reads the property `name`)
          // The fast path answers with any property of that name, so a name
          // that is also on the JavaScript prototype chain of the class's
          // instances (a list or dict subclass's `constructor`, `push`) is
          // never cached: Python never adds to these prototypes, so a name
          // not on the chain now never will be.
          // (and only for an object that has its class's layout: never one
          // whose `$cls` says otherwise)
          const proto = Object.getPrototypeOf(o);
          if (proto === instanceProto(cls) && (cls.$jsBase === null || !(name in proto))) {
            S.c = cls;
            S.v = cls.$ver;
            S.k = 0;
          }
          return o[name];
        }
        if (d !== undefined && !implField(o, name) && !(typeof d === "function" && d.$pyfn === true) && (d === null || typeof d !== "object" || lookupType(typeOf(d), "__get__") === undefined)) {
          S.c = cls;
          S.v = cls.$ver;
          S.k = 1;
          S.val = d;
          return d;
        }
      } else if ((cls as any).$slotted === true && d !== null && typeof d === "object" && d[SLOT_MEMBER] === true && Object.getPrototypeOf(d) === slotMemberProto && cls.$mro.includes(d.owner) && d.readOnly !== true) {
        // A __slots__ member of the class (member_descriptor is a builtin type: its __get__ never changes): the
        // value is the instance's own property under the member's key. Cached only for an object with its
        // class's own layout, as above; a version bump (a class attribute set over the name) drops it, and an
        // unset slot takes the slow path, for the AttributeError or __getattr__. Never a read-only one (types.ts's
        // cTypeMember): a site that reads and stores it shares this cache, and its store must raise.
        if (Object.getPrototypeOf(o) === instanceProto(cls)) {
          S.mc = cls;
          S.mv = cls.$ver;
          S.mk = d.key;
        }
      }
    }
  }
  return getattr(o, name);
}

// (a __slots__ member's store: the instance's own runtime key. For an object without a __dict__, by plain assignment,
// so that instances made alike keep one shape (a `$` key, which no attribute listing includes); for one with a
// __dict__, non-enumerable, so that listing its attributes (vars(), len of its __dict__) never walks its slots)
export function storeSlot(o: any, key: string, v: any): void {
  if (hasOwn.call(o, key) || (o.$cls as any)?.$noDict === true) o[key] = v;
  else Object.defineProperty(o, key, { value: v, writable: true, configurable: true, enumerable: false });
}

function setattrMiss(o: any, name: string, v: any, S: any): void {
  if (o !== null && typeof o === "object" && o.$cls !== undefined) {
    const cls: PyType = o.$cls;
    // (a __slots__ member's store, cached for the site as its reads are (getattrMiss): for an object with its
    // class's own layout and no __setattr__ of its own, while the class's version holds; else the slow path)
    if ((cls as any).$slotted === true && cls === S.mc && cls.$ver === S.mv && Object.getPrototypeOf(o) === instanceProto(cls)) {
      storeSlot(o, S.mk, v);
      return;
    }
    if ((cls as any).$slotted === true && !cls.$customSet && !reservedName(name) && !(cls.$impl !== undefined && cls.$impl.has(name))) {
      const d = lookupType(cls, name);
      if (d !== null && typeof d === "object" && d[SLOT_MEMBER] === true && Object.getPrototypeOf(d) === slotMemberProto && cls.$mro.includes(d.owner) && d.readOnly !== true && Object.getPrototypeOf(o) === instanceProto(cls)) {
        S.mc = cls;
        S.mv = cls.$ver;
        S.mk = d.key;
        storeSlot(o, d.key, v);
        return;
      }
    }
    // (never a runtime slot or a layout's own implementation field: not cached, so the fast path never writes one)
    if (!cls.$customSet && cls.$ctor !== null && (cls as any).$noDict !== true && !reservedName(name) && !(cls.$impl !== undefined && cls.$impl.has(name))) {
      const d = lookupType(cls, name);
      if (d === undefined || !isDataDescriptor(d)) {
        if (!takenName(o, name)) {
          S.c = cls;
          S.v = cls.$ver;
        }
        putAttr(o, name, v);
        return;
      }
    }
  }
  setattr(o, name, v);
}

// Receiver kinds without a `$cls` (primitives and arrays).
export const BK_STR = 1, BK_LIST = 2, BK_TUPLE = 3, BK_INT = 4, BK_FLOAT = 5;
export function builtinKind(o: any): number {
  switch (typeof o) {
    case "string":
      return BK_STR;
    case "number":
      return Number.isInteger(o) ? BK_INT : BK_FLOAT;
    case "bigint":
      return BK_INT;
    case "object":
      // (an exact list or tuple only: a Python subclass's instance, its class in $cls, has its own methods, so a call
      // site that cached list's never takes it for one)
      if (Array.isArray(o) && (o as any).$cls === undefined) return (o as any).$t === true ? BK_TUPLE : BK_LIST;
  }
  return 0;
}
const KIND_TYPE: Record<number, string> = { [BK_STR]: "str", [BK_LIST]: "list", [BK_TUPLE]: "tuple", [BK_INT]: "int", [BK_FLOAT]: "float" };

const CALL_WAYS = 4;
// own-dict function calls that missed their site's cache (test/isinstance-fast.test.ts)
let callMisses = 0;
/** obj.f(...) calls of a function in obj's own dict that took the slow path so far */
export const ownCallMisses = (): number => callMisses;
function callMethodMiss(o: any, name: string, args: any[], S: any): any {
  if (isType(o)) {
    // Methods looked up on a class (functions, staticmethods, classmethods)
    // are stable for a given class version.
    const f = getattr(o, name);
    if (typeof f === "function" && lookupType(typeOf(o), name) === undefined) {
      S.tc = o;
      S.tv = o.$ver;
      S.tf = f;
    }
    return callObj(f, args);
  }
  if (o !== null && typeof o === "object" && o.$cls !== undefined) {
    const cls: PyType = o.$cls;
    if (!cls.$customGet && !(cls.$ctor !== null && hasOwn.call(o, propOf(o, name)))) {
      const d = lookupType(cls, name);
      if (typeof d === "function" && d.$pyfn === true && d.$static !== true) {
        if (!implField(o, name)) fillCallSite(S, cls, d);
        return d(o, ...args);
      }
    } else if (!cls.$customGet && cls.$ctor !== null && cls.$jsBase === null && (cls as any).$noDict !== true && args.length < BIG_CALL) {
      // A function in the object's own dict, a module's above all (mod.func(...)): getattr gives it whenever the
      // class has no data descriptor of the name, so the site keeps the class and its version and calls what the
      // object holds then; rebinding or deleting the name, assigning __class__ (another class) or a change to the
      // class (a version bump: a descriptor added, __getattribute__ defined) is seen there.  A PEP 562
      // __getattr__ answers only names the module lacks, which never take this path.  Only where the class has no
      // object of the name (nothing, or a function: never a data descriptor): a descriptor instance's type can
      // gain __set__/__delete__, or the descriptor another __class__, with no bump of this class's version, so an
      // instance attribute shadowing one takes getattr each time.
      callMisses++;
      const f = o[name];
      const d = lookupType(cls, name);
      if (typeof f === "function" && (d === null || typeof d !== "object") && ownAttr(o, name) && Object.getPrototypeOf(o) === instanceProto(cls)) {
        S.oc = cls;
        S.ov = cls.$ver;
        return f(...args);
      }
    }
  } else {
    const k = builtinKind(o);
    if (k !== 0) {
      const d = T[KIND_TYPE[k]].$dict.get(name) ?? lookupType(T[KIND_TYPE[k]], name);
      if (typeof d === "function" && d.$pyfn === true) {
        S.bk = k;
        S.bfn = d;
        return d(o, ...args);
      }
    }
  }
  return callObj(getattr(o, name), args);
}

// ------------------------------------------------------------------ the Sage layer's own calls
// In a program in Python mode that imports sage, a method that gives Python code Sage's Integer (lib/_sage_integers.py)
// has the method it was made from in $plain, and the library's own code calls that one: it counts in ints, as in Sage
// mode.  So the library's modules get a runtime object of their own there (src/runtime/index.ts plainRuntime), whose
// sites and operators ask for $plain; a person's code has the usual ones.
/** The names of the methods that have a $plain (setPlain): a site of any other name is the usual one's */
const plainNames = new Set<string>();
/** The class whose instances the library reads as ints (mulPlain), and what runs after each module of the library */
export const sageLayer: { integer: any; after: any; python: boolean } = { integer: null, after: null, python: false };
/** A name's value read in code written in Sage: a function that tells Python's ints from Sage's has its form for that code
 *  in $sage (lib/_sage_integers.py; src/frontend.ts SAGE_FORMS) */
export const sageForm = (v: any): any => (typeof v === "function" && v.$sage !== undefined ? v.$sage : v);
/** The object to read such a name from, there: a module (sage.all) whose function has a form gives way to one that holds the form */
export function sageOwner(o: any, name: string): any {
  if (!sageLayer.python || o === null || typeof o !== "object" || !isinstance(o, T.module)) return o;
  const f = getattr(o, name), form = sageForm(f); // (sage.all's __getattr__ finds it: lib/_sage_shim.py)
  if (form === f) return o;
  const holder = (form.$sageHolder ??= new T.module.$ctor!());
  holder[name] = form;
  return holder;
}
export function setPlain(name: string, f: any, plain: any): void {
  f.$plain = plain;
  plainNames.add(name);
}
export const plainName = (name: string): boolean => plainNames.has(name);
// f, a function as getattr gives it: the plain one, bound to the same object
function plainOf(f: any): any {
  if (typeof f !== "function") return f;
  if (f.$plain !== undefined) return f.$plain;
  const g = f.$self === undefined ? undefined : f.$func?.$plain;
  return g === undefined ? f : bindMethod(g, f.$self);
}
function callMethodMissPlain(o: any, name: string, args: any[], S: any): any {
  if (!plainNames.has(name)) return callMethodMiss(o, name, args, S);
  if (o !== null && typeof o === "object" && o.$cls !== undefined) {
    const cls: PyType = o.$cls;
    if (!cls.$customGet && !(cls.$ctor !== null && hasOwn.call(o, propOf(o, name)))) {
      const d = lookupType(cls, name);
      if (typeof d === "function" && d.$pyfn === true && d.$static !== true) {
        const f = d.$plain ?? d;
        if (!implField(o, name)) fillCallSite(S, cls, f);
        return f(o, ...args);
      }
    }
  }
  return callObj(plainOf(getattr(o, name)), args);
}
const getattrMissPlain = (o: any, name: string, S: any): any => (plainNames.has(name) ? plainOf(getattr(o, name)) : getattrMiss(o, name, S));
export const siteGetPlain = (name: string, library?: 1): ((o: any) => any) => siteGet(name, library, getattrMissPlain);
export const siteCallPlain = (name: string, n: number, library?: 1): ((o: any, ...args: any[]) => any) => siteCall(name, n, library, callMethodMissPlain);

function fillCallSite(S: any, cls: PyType, fn: any) {
  for (let i = 0; i < CALL_WAYS; i++) {
    if (S["c" + i] === cls) {
      S["v" + i] = cls.$ver;
      S["f" + i] = fn;
      return;
    }
  }
  const i = S.next;
  S.next = (i + 1) % CALL_WAYS;
  S["c" + i] = cls;
  S["v" + i] = cls.$ver;
  S["f" + i] = fn;
}

// (for the sites' generated code: also no attribute of an array kept under its `$a_` key, for the names that have one)
const noArrayAttr = (name: string): string => (arrayName(name) ? ` && o[${JSON.stringify("$a_" + name)}] === undefined` : "");

const jsName = (name: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : "attr");

// The attribute-read backstop (design/security.md, SEC-5DE-1): a cached read
// of an instance attribute returns a value only when it is the object's own
// property, so that even an object forging another class's tag could never
// get an inherited JavaScript property (constructor: Function) from a site.
// The primary rule is getattrMiss's (a site is primed only by an object with
// its class's own prototype); this is defense in depth, and costs about half
// as much again on attribute-heavy code.  On by default; SAGEBRUSH_HARDENED=0
// in the environment, or setHardened(false) before any code is compiled, turns
// it off.  It is chosen as each read site is generated, so off costs nothing.
let hardened = !(typeof process === "object" && process?.env?.SAGEBRUSH_HARDENED === "0");
/** Turn the attribute-read backstop on or off: for read sites generated from now on (so, before code runs). */
export function setHardened(on: boolean): void {
  hardened = on;
}
export const isHardened = (): boolean => hardened;

// Each site is a closure of its own over its cache S. A person's code compiles the function that makes it for each site;
// the library's modules (`library`, src/compile.ts) compile one for a kind, name and argument count: `--sage` makes
// 17,934 sites at its start, of 2,478 kinds, most of them never called, and compiling each took 155 ms of it.
const siteMakers = new Map<string, Function>();

export function siteGet(name: string, library?: 1, miss = getattrMiss): (o: any) => any {
  // (mc, mv, mk: a __slots__ member's cache, which getattrMiss reads first; present from the start, so that its
  // test is one load of a field the object always has)
  const S = { c: null, v: -1, k: 0, val: undefined, tc: undefined as any, tv: -1, tval: undefined, mc: null as any, mv: -1, mk: "" };
  const key = `get${hardened ? "+" : "-"}${name}`;
  let make = library === 1 ? siteMakers.get(key) : undefined;
  if (make === undefined) {
    const p = JSON.stringify(name);
    const own = hardened ? `if (hasOwn.call(o, ${p})) { const t = o[${p}]; if (t !== undefined) return t; }` : `{ const t = o[${p}]; if (t !== undefined) return t; }`;
    make = new Function("S", "miss", "hasOwn", `"use strict"; return function get_${jsName(name)}(o) {
  if (o != null && o.$cls === S.c && S.c.$ver === S.v) {
    if (S.k === 0) { ${own} }
    else if (o[${p}] === undefined || (S.c.$jsBase !== null && !hasOwn.call(o, ${p})${noArrayAttr(name)})) return S.val;
  } else if (o === S.tc && o.$ver === S.tv) return S.tval;
  return miss(o, ${p}, S);
};`);
    if (library === 1) siteMakers.set(key, make);
  }
  return make(S, miss, hasOwn);
}

export function siteSet(name: string, library?: 1): (o: any, v: any) => void {
  // (mc, mv, mk: a __slots__ member's cache, which setattrMiss reads first, present from the start as siteGet's)
  const S = { c: null, v: -1, mc: null as any, mv: -1, mk: "" };
  const key = `set${hardened ? "+" : "-"}${name}`;
  let make = library === 1 ? siteMakers.get(key) : undefined;
  if (make === undefined) {
    const p = JSON.stringify(name);
    // A store to `__proto__` or `length` always takes the slow path (see putAttr).
    const fast = name === "__proto__" || name === "length" ? "" : `if (o != null && o.$cls === S.c && S.c.$ver === S.v) { o[${p}] = v; return; }`;
    make = new Function("S", "miss", `"use strict"; return function set_${jsName(name)}(o, v) {
  ${fast}
  miss(o, ${p}, v, S);
};`);
    if (library === 1) siteMakers.set(key, make);
  }
  return make(S, setattrMiss);
}

export function siteCall(name: string, n: number, library?: 1, miss = callMethodMiss): (o: any, ...args: any[]) => any {
  // (oc, ov: the class, and its version, of objects whose own dict holds the function called, a module's)
  const S: any = { next: 0, bk: 0, bfn: null, tc: undefined, tv: -1, tf: null, oc: null, ov: -1 };
  for (let i = 0; i < CALL_WAYS; i++) {
    S["c" + i] = null;
    S["v" + i] = -1;
    S["f" + i] = null;
  }
  const key = `call${n}:${hardened ? "+" : "-"}${name}`;
  let make = library === 1 ? siteMakers.get(key) : undefined;
  if (make === undefined) {
    const ps = Array.from({ length: n }, (_, i) => "a" + i).join(", ");
    const c = n ? ", " : "";
    const p = JSON.stringify(name);
    const ways = Array.from({ length: CALL_WAYS }, (_, i) => `    if (k === S.c${i} && k.$ver === S.v${i}) return S.f${i}(o${c}${ps});`).join("\n");
    make = new Function("S", "miss", "kind", "hasOwn", `"use strict"; return function call_${jsName(name)}(o${c}${ps}) {
  if (o != null) {
    const k = o.$cls;
    if (k !== undefined) {
      const f = o[${p}];
      if (f === undefined || (k.$jsBase !== null && !hasOwn.call(o, ${p})${noArrayAttr(name)})) {
${ways}
      } else if (k === S.oc && k.$ver === S.ov && typeof f === "function"${hardened ? ` && hasOwn.call(o, ${p})` : ""}) return f(${ps});
    }
  }
  if (o === S.tc && o.$ver === S.tv) return S.tf(${ps});
  if (S.bk !== 0 && kind(o) === S.bk) return S.bfn(o${c}${ps});
  return miss(o, ${p}, [${ps}], S);
};`);
    if (library === 1) siteMakers.set(key, make);
  }
  return make(S, miss, builtinKind, hasOwn);
}

// ------------------------------------------------------------------ exceptions

// Raised Python exceptions are thrown as the exception instance itself.  The
// JS stack is captured into `$tb` when raised, for tracebacks.
// The exceptions being handled, innermost last (sys.exception(),
// sys.exc_info()): an except clause's exception while it is matched and its
// body runs, a finally's or a with's while an exception passes through it.
// A generator's entries are its own: genStep moves them off when it pauses
// and back when it resumes, as CPython keeps them in each frame.
export const handledExceptions: any[] = [];
// Where each exception is caught, with the raise it belongs to: its
// traceback runs from that frame to where it was raised, as CPython's tb
// chain, however the stack changes after (CORR-6AF-2). Only the catching
// frame is needed, so only the top JS frames are captured (a whole stack
// costs as much as the raise's own capture); a later catch replaces the
// record, one per exception. Runtime-internal catches (StopIteration ending
// a loop, getattr's default...) don't come here: only compiled except,
// finally and with do.
const CATCH_FRAMES = 1;
export function excEnter(e: any): void {
  handledExceptions.push(e);
  if (e !== null && typeof e === "object" && e.$tb !== undefined) {
    const at: any = {};
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = CATCH_FRAMES;
    try {
      Error.captureStackTrace(at, excEnter);
    } finally {
      Error.stackTraceLimit = limit;
    }
    e.$caught = { tb: e.$tb, at };
  }
}
// (by identity: a generator resumed outside the frame that ran it may not
// have its entries on top)
export function excLeave(e: any): void {
  const n = handledExceptions.length - 1;
  if (handledExceptions[n] === e) handledExceptions.length = n;
  else {
    const i = handledExceptions.lastIndexOf(e);
    if (i >= 0) handledExceptions.splice(i, 1);
  }
}
export function currentExc(): any {
  const n = handledExceptions.length;
  return n === 0 ? null : handledExceptions[n - 1];
}
// What raising e does to its __context__, as CPython's _PyErr_SetObject: the
// exception being handled becomes it, with any cycle back to e cut.
export function setContext(e: any): void {
  const h = currentExc();
  if (h === null || h === e) return;
  let o = h, slow = h, step = false;
  for (;;) {
    const c = o.__context__;
    if (c === null || c === undefined) break;
    if (c === e) {
      o.__context__ = null;
      break;
    }
    o = c;
    // (a cycle not through e, made by assigning __context__, would loop)
    if (o === slow) break;
    if (step) slow = slow.__context__;
    step = !step;
  }
  e.__context__ = h;
}

export function raise(cls: PyType, msg?: string): never {
  const e = newException(cls, msg === undefined ? [] : [msg]);
  if (handledExceptions.length !== 0) setContext(e);
  throw e;
}

// (a name lookup's miss, as CPython's _PyEval_FormatExcCheckArg: a NameError whose name member is the name; an
// unbound local's UnboundLocalError has none)
export function raiseNameError(name: string, msg: string): never {
  const e = newException(T.NameError, [msg]);
  Object.defineProperty(e, "$name_", { value: name, writable: true, enumerable: false, configurable: true });
  if (handledExceptions.length !== 0) setContext(e);
  throw e;
}

export function newException(cls: PyType, args: any[]): any {
  const e = cls(...args);
  captureTraceback(e);
  return markRaised(e);
}

// An exception that is raised, by Python code (raiseExc) or by the runtime
// (raise, newException, the few direct throws, toPyExc's conversions): it
// has a traceback of its own even if only the runtime catches it, unlike
// one never raised (CORR-581-1). O(1): a plain property (a "$" name, which
// Python's attribute and __dict__ views leave out), far cheaper than
// defineProperty on this path.
export function markRaised(e: any): any {
  if (e !== null && typeof e === "object") e.$raised = true;
  return e;
}

export function captureTraceback(e: any, force = false) {
  if (e.$tb === undefined || force) {
    const holder: any = {};
    Error.captureStackTrace(holder, captureTraceback);
    Object.defineProperty(e, "$tb", { value: holder, writable: true, enumerable: false, configurable: true });
  }
}

// `raise X` / `raise X from Y` in compiled code.
export function raiseExc(x: any, cause?: any): any {
  let e = x;
  if (isType(x)) {
    if (!x.$mro.includes(T.BaseException)) raise(T.TypeError, "exceptions must derive from BaseException");
    e = x();
  } else if (!isinstance(x, T.BaseException)) raise(T.TypeError, "exceptions must derive from BaseException");
  if (cause !== undefined) {
    const c = isType(cause) ? cause() : cause;
    if (c !== null && !isinstance(c, T.BaseException)) raise(T.TypeError, "exception causes must derive from BaseException");
    e.__cause__ = c;
    e.__suppress_context__ = true;
  }
  setContext(e);
  captureTraceback(e, true);
  return markRaised(e);
}

// Convert anything caught by a JS `catch` into a Python exception.
export function toPyExc(e: any): any {
  if (e !== null && typeof e === "object" && e.$cls !== undefined && isinstance(e, T.BaseException)) return e;
  if (e instanceof TypeError && /Generator is already running|Generator is executing/.test(e.message)) {
    const r = T.ValueError("generator already executing");
    Object.defineProperty(r, "$tb", { value: e, writable: true, enumerable: false });
    return markRaised(r);
  }
  // A sandboxed runtime refused an operation: Deno permissions (NotCapable,
  // PermissionDenied) or Node's permission model (ERR_ACCESS_DENIED).
  if (e instanceof Error && (e.name === "NotCapable" || e.name === "PermissionDenied" || (e as any).code === "ERR_ACCESS_DENIED")) {
    const r = T.PermissionError(e.message.split("\n")[0]);
    Object.defineProperty(r, "$tb", { value: e, writable: true, enumerable: false });
    return markRaised(r);
  }
  // An allocation JS can't make (a string or array past its maximum
  // length, an ArrayBuffer it can't allocate, a BigInt past the engine's
  // largest, V8's or JavaScriptCore's, 2^20 bits, so Bun's): MemoryError,
  // as CPython's when memory runs out, not an internal error (HARD-978-2).
  // (JavaScriptCore sizes a result before it computes or allocates it, so
  // nothing is spent first) It says which limit: the JavaScript engine's own,
  // a hard limit and no cap of ours, or memory the computer couldn't give.
  if (e instanceof RangeError && /^Failed to allocate memory|Invalid string length|Invalid array length|Array buffer allocation failed|Invalid typed array length|Maximum BigInt size exceeded|BigInt generated from this operation is too big|(Map|Set) maximum size exceeded|WebAssembly\.Memory\.grow|failed to grow memory|WebAssembly\.\w+\(\): Out of memory|^WebAssembly kernel workspace: /.test(e.message)) {
    // (a WebAssembly kernel's workspace, src/runtime/wasm_room.ts: its own words, with the bytes it needed)
    const why = /^WebAssembly kernel workspace: /.test(e.message) ? e.message : engineLimit(e.message);
    const r = why === undefined ? T.MemoryError() : T.MemoryError(why);
    Object.defineProperty(r, "$tb", { value: e, writable: true, enumerable: false });
    return markRaised(r);
  }
  // (V8 says that the stack is full in two ways: the second is of a regular expression it compiles there)
  if (e instanceof RangeError && /call stack/.test(e.message) || e instanceof SyntaxError && /^Invalid regular expression: [^]*: Stack overflow$/.test(e.message)) {
    const r = T.RecursionError("maximum recursion depth exceeded");
    Object.defineProperty(r, "$tb", { value: e, writable: true, enumerable: false });
    return markRaised(r);
  }
  // (V8 keeps a stack in the form it is first read in: its call sites are
  // taken first, for the traceback (the frames that caught it are found
  // among them), and the message's text is made from them; reading e.stack
  // as text first left only text, and printing the traceback failed. The
  // sites are kept on the error ($sites), so the same error made a Python
  // one again (a catch that only asks its type, then rethrows it) still has
  // them; its header as V8 makes it, the error's toString)
  let tb: any = e instanceof Error ? e : {};
  let text: string | null = null;
  if (e instanceof Error) {
    let sites: any = (e as any).$sites;
    if (sites === undefined) {
      const prev = (Error as any).prepareStackTrace;
      (Error as any).prepareStackTrace = (_: any, cs: any[]) => cs;
      try {
        sites = e.stack;
      } finally {
        (Error as any).prepareStackTrace = prev;
      }
      if (Array.isArray(sites)) {
        let head: string;
        try {
          head = String(e);
        } catch {
          head = "Error";
        }
        text = head + sites.map((cs: any) => `\n    at ${cs}`).join("");
        try {
          Object.defineProperty(e, "$sites", { value: sites, enumerable: false });
          e.stack = text;
        } catch {}
      } else if (sites) text = String(sites);
    }
    if (Array.isArray(sites)) tb = { stack: sites };
  }
  if (text === null) text = e && e.stack ? e.stack : String(e);
  const r = T.SystemError(`internal error: ${text}`);
  Object.defineProperty(r, "$tb", { value: tb, writable: true, enumerable: false });
  return markRaised(r);
}

// The JavaScript engine's limit a RangeError hit, in words (V8's figures, and JavaScriptCore's where its message is its
// own), for its MemoryError; none for one it doesn't name.
const ENGINE_LIMITS: [RegExp, string][] = [
  [/Invalid array length/, "a list, tuple or other array past the JavaScript engine's largest (about 2**27 = 134,217,728 items in V8: Chrome, Edge, the app, the CLI on Node)"],
  [/(Map|Set) maximum size exceeded/, "a dict or set past the JavaScript engine's largest (2**24 = 16,777,216 entries in V8: Chrome, Edge, the app, the CLI on Node)"],
  [/Invalid string length/, "a string past the JavaScript engine's largest (2**29 - 24 = 536,870,888 characters in V8: Chrome, Edge, the app, the CLI on Node)"],
  [/Maximum BigInt size exceeded/, "an int past the JavaScript engine's largest (2**30 bits in V8: Chrome, Edge, the app, the CLI on Node)"],
  [/BigInt generated from this operation is too big/, "an int past the JavaScript engine's largest (2**20 bits in JavaScriptCore: Safari, Bun)"],
  [/Invalid typed array length/, "an array buffer past the JavaScript engine's length limit"],
  [/Array buffer allocation failed/, "the computer couldn't give the memory an array buffer needed"],
  // (Node's own, its TextEncoder's among them: ERR_MEMORY_ALLOCATION_FAILED)
  [/^Failed to allocate memory/, "the computer couldn't give the memory needed"],
  [/WebAssembly\.Memory\.grow\(\): Maximum memory size exceeded|would exceed the memory's declared maximum size|expects the delta to be a valid page count/, "a WebAssembly module's memory past its maximum (4 GiB at most: wasm32)"],
  // (Firefox's "failed to grow memory" doesn't say which: taken as the computer's)
  [/WebAssembly\.Memory\.grow|Unable to grow instance memory|failed to grow memory/, "a WebAssembly module's memory: more than the computer could give"],
  // (setting up a WebAssembly module, src/runtime/kernels.ts's: its compiled code or its memory)
  [/WebAssembly\.\w+\(\): Out of memory/, "a WebAssembly module: more than the computer could give"],
];
function engineLimit(message: string): string | undefined {
  return ENGINE_LIMITS.find(([re]) => re.test(message))?.[1];
}

export function excMatch(e: any, spec: any): boolean {
  if (Array.isArray(spec)) return spec.some((s) => excMatch(e, s));
  if (!isType(spec) || !spec.$mro.includes(T.BaseException)) raise(T.TypeError, "catching classes that do not inherit from BaseException is not allowed");
  return isinstance(e, spec);
}

// ------------------------------------------------------------------ containers used by the core

export function tuple(a: any[]): any[] {
  (a as any).$t = true;
  return a;
}

// dict: a Map from normalized keys.  Strings, ints, floats, None and bools
// normalize to JS primitives so that 1, 1.0 and True collide as in Python.
// Other keys hash to a number and live in per-hash buckets; their Map key is
// the bucket entry, which keeps one insertion order for all keys.
export class PyDict {
  declare $cls: any; // on the prototype: dict, or a Python subclass
  $m = new Map<any, any>();
  $orig: Map<any, any> | null = null; // normalized -> original key, when they differ
  $buckets: Map<number, any[]> | null = null; // bucketOf(hash) -> entries {k, h}, h the exact hash
  // hash -> numeric primitive keys, built on demand so that an object key
  // equal to a number (e.g. mpmath's mpf(1) == 1) finds its entry.
  $nidx: Map<Hash, any[]> | null = null;
  $hasNum = false;
  // (the keys deleted since the dict was made, cleared or copied compactly:
  // CPython's deleted entries, which dict.copy counts, ops.ts's dictCopy)
  $dead = 0;
  // (what its iterators need, made by the first one, or by a Map shared
  // with something else: until then, no change to the dict counts anything)
  $it: DictMeta | null = null;
}

// A dict's changes, as its iterators need them (one per dict, its size
// fixed; an iterator keeps what they were when it began, and compares).
export interface DictMeta {
  // (clear()s: a dict's iterator then goes on in the emptied dict from the
  // same position, as CPython's goes on in its new table)
  clears: number;
  // (changes to its keys or values other than a new key, which changes its
  // size: a deletion, a clear(), a value stored over one there; reversed()
  // takes its keys and values at the start, and while this and the size are
  // as they were, they are the dict's)
  ver: number;
  // (a Map also changed without the dict, a function's attributes: then
  // reversed() counts on neither)
  shared: boolean;
  // (the reversed() of its values that took no keys yet, if any: told just
  // before a key is deleted, so that it takes them as they were)
  rev: WeakRef<{ keep(): void }> | null;
  // (the lazy names, NS_LAZY, that a first use put there: a loop over the dict isn't disturbed by those)
  loads: number;
}

export function dictMeta(d: PyDict): DictMeta {
  return (d.$it ??= { clears: 0, ver: 0, shared: false, rev: null, loads: 0 });
}

// A store into a dict that has had an iterator: one over a key already
// there (the size is the same) is a change to its values, counted in ver; a
// new key changes the size. (Only a plain Map: the other kinds are always
// looked up.)
function put(d: PyDict, x: DictMeta, mk: any, v: any): void {
  const m = d.$m;
  if (m.constructor === Map) {
    const n = m.size;
    m.set(mk, v);
    if (m.size === n) x.ver++;
  } else m.set(mk, v);
}

// The numeric primitive key in `d` equal to the object key `k`, if any.
// A dict key's (a set element's) hash: an exact TypeError from it becomes
// CPython 3.14's "cannot use 'list' as a dict key (unhashable type:
// 'list')" (dict_unhashable_type; a set's dict is marked $elem)
function keyHash(d: PyDict | null, k: any): Hash {
  try {
    return hooks.hash(k);
  } catch (e: any) {
    if (e === null || typeof e !== "object" || e.$cls !== T.TypeError) throw e;
    const msg = dunderFn(lookupType(typeOf(e), "__str__"))(e);
    return raise(T.TypeError, `cannot use '${typeName(k)}' as a ${(d as any)?.$elem === true ? "set element" : "dict key"} (${msg})`);
  }
}
// (h: k's hash, made once by the caller, as CPython hashes a key once per
// operation, CORR-D77-2)
function numAlias(d: PyDict, k: any, h: Hash): any {
  // (a str subclass key with its own __eq__ or __hash__ is the str key of
  // its value when it hashes as that str and the two compare equal, as
  // CPython's lookup compares them: K('ab') finds 'ab')
  if (k instanceof PrimBox && typeof k.$v === "string" && d.$m.has(k.$v) && h === hooks.hash(k.$v) && hooks.eq(k.$v, k)) return k.$v;
  if (!d.$hasNum) return undefined;
  let idx = d.$nidx;
  if (idx === null) {
    idx = d.$nidx = new Map();
    for (const pk of d.$m.keys()) {
      if (isNumericKey(pk)) {
        const h = typeof pk === "symbol" ? 0 : hooks.hash(pk);
        const l = idx.get(h);
        if (l === undefined) idx.set(h, [pk]);
        else l.push(pk);
      }
    }
  }
  const l = idx.get(h);
  // (compared as the key the dict holds, 1.0 as the float it is, not the canonical number standing for it, as
  // CPython's lookup compares the stored key: a probe whose __eq__ tells a float from an int finds it)
  if (l !== undefined) for (const pk of l) if (hooks.eq(dictKeyOf(d, pk), k)) return pk;
  return undefined;
}

// The live `__dict__` of an instance: a PyDict whose `$m` is this Map-like
// view of the object's own (non-`$`) properties.
const isAttrKey = (k: string) => k[0] !== "$";
/** The names in an instance's attribute dict (its `__dict__`, `vars()`, `dir()`). */
export const attrNames = (o: any): string[] =>
  Array.isArray(o) || o.$cls?.$impl !== undefined
    ? Object.keys(o).flatMap((k) => (k.startsWith("$a_") ? [k.slice(3)] : isAttrKey(k) && !takenName(o, k) ? [k] : []))
    : Object.keys(o).filter(isAttrKey);
export class AttrMap {
  // (what it held when the instance got another dict: its iterators go on in that, as CPython's on the old dict)
  frozen: Map<string, any> | null = null;
  constructor(public o: any) {}
  protected names(): string[] {
    return attrNames(this.o);
  }
  get(k: any): any {
    return typeof k === "string" && isAttrKey(k) && hasOwn.call(this.o, propOf(this.o, k)) ? this.o[propOf(this.o, k)] : undefined;
  }
  has(k: any): boolean {
    return typeof k === "string" && isAttrKey(k) && hasOwn.call(this.o, propOf(this.o, k));
  }
  set(k: any, v: any): this {
    if (typeof k !== "string") raise(T.TypeError, `instance __dict__ keys must be str here, not '${typeName(k)}'`);
    if (reservedName(k)) raise(T.TypeError, `instance __dict__ key '${k}' is reserved: names starting with '$' belong to the runtime`);
    putAttr(this.o, k, v);
    return this;
  }
  delete(k: any): boolean {
    if (!this.has(k)) return false;
    delete this.o[propOf(this.o, k)];
    return true;
  }
  clear(): void {
    for (const k of this.names()) delete this.o[propOf(this.o, k)];
  }
  get size(): number {
    return this.names().length;
  }
  // (the names taken when the iteration begins; each reached is passed over if it is gone by then, its value
  // read then; names added since follow, once, in their order: so an iteration ends, never yields a name twice
  // and never a deleted one, as CPython's over its table; a dict replaced since goes on in what it held)
  // (all three type arguments spelled out: Generator<string>'s defaulted TReturn and TNext are any, which makes each
  //  call an opaque site in the js-arraybuffer census, and tsc 7's parity walk can't see type arguments: #15566)
  private *walk(names: string[]): Generator<string, void, undefined> {
    const seen = new Set(names);
    const has = (k: string) => (this.frozen !== null ? this.frozen.has(k) : this.has(k));
    for (const k of names) if (has(k)) yield k;
    // (names added since, each once, in their order, each checked when reached: a later edit's additions follow and
    // its deletions are passed over; the current names read once per pass, again only when a pass is done, so an
    // iteration stays linear)
    for (;;) {
      const cur = (this.frozen !== null ? [...this.frozen.keys()] : this.names()).filter((k) => !seen.has(k));
      if (cur.length === 0) return;
      for (const k of cur) {
        if (seen.has(k)) continue;
        seen.add(k);
        if (has(k)) yield k;
      }
    }
  }
  // (the names taken at the call, not at the first next(): a generator's body starts lazily)
  private started(): Generator<string, void, undefined> {
    return this.walk(this.names());
  }
  at(k: string): any {
    return this.frozen !== null ? this.frozen.get(k) : this.o[propOf(this.o, k)];
  }
  keys(): IterableIterator<string> {
    return this.started();
  }
  values(): IterableIterator<any> {
    const g = this.started();
    return (function* (m: AttrMap) {
      for (const k of g) yield m.at(k);
    })(this);
  }
  entries(): IterableIterator<[string, any]> {
    const g = this.started();
    return (function* (m: AttrMap) {
      for (const k of g) yield [k, m.at(k)] as [string, any];
    })(this);
  }
  [Symbol.iterator](): IterableIterator<[string, any]> {
    return this.entries();
  }
  forEach(f: (v: any, k: string) => void): void {
    for (const k of this.names()) f(this.o[propOf(this.o, k)], k);
  }
}
const instanceDicts = new WeakMap<object, PyDict>();
// A successful attribute delete also drops the original key kept by the dict.
function forgetKeyObject(o: any, name: string): void {
  instanceDicts.get(o)?.$orig?.delete(name);
}
export const instanceDictMade = (o: any): boolean => instanceDicts.get(o) !== undefined;
export function instanceDict(o: any): PyDict {
  let d = instanceDicts.get(o);
  if (d === undefined) {
    // (a module's: the one dict its code's globals() gives, as CPython's)
    if (isinstance(o, T.module) && o[NS_DICT] === undefined && o[NS_GLOBALS] === undefined) d = globalsDict(o);
    else {
      d = new PyDict();
      (d as any).$m = new AttrMap(o);
    }
    instanceDicts.set(o, d);
  }
  return d;
}

// (the instance's attribute dict, if it has one, made a dict of its own with
// what it holds now: the next instanceDict(o) is a new one)
export function detachInstanceDict(o: any): void {
  const d = instanceDicts.get(o);
  if (d === undefined) return;
  const old = d.$m as any;
  const m = new Map(d.$m.entries());
  if (old instanceof AttrMap) old.frozen = m;
  (d as any).$m = m;
  instanceDicts.delete(o);
}

// (o.__dict__ = d, as CPython's: d becomes the instance's attribute dict, d's items its attributes, so the two stay one
// (no copy). null when done; else why d cannot be shared, for the setter's refusal: the attribute storage takes str
// keys only, and one dict cannot be two objects' attributes)
export function adoptInstanceDict(o: any, d: PyDict): string | null {
  if (instanceDicts.get(o) === d) return null;
  if (typeOf(d) !== T.dict) return "it is a dict subclass";
  if (d.$m instanceof AttrMap && !((d.$m as any) instanceof ObjMap)) return "it is already another object's attribute dict";
  if (d.$m.constructor !== Map) return "it is a namespace's dict";
  if (d.$it !== null && d.$it.shared) return "it is already another object's attribute dict";
  if (d.$it !== null) return "it has been iterated (an iterator over it would not follow the attributes)";
  // (by the keys it holds now: bucket or original-key records left by keys since deleted don't count)
  for (const k of d.$m.keys()) {
    if (typeof k !== "string" || d.$orig?.get(k) !== undefined) return "it has a key that is not a plain str";
    // (a "$" name: refused as setattr refuses it)
    if (reservedName(k)) reservedAttr(o, k);
  }
  const items = [...d.$m];
  detachInstanceDict(o);
  for (const k of attrNames(o)) delete o[propOf(o, k)];
  for (const [k, v] of items) putAttr(o, k, v);
  (d as any).$m = new AttrMap(o);
  d.$buckets = null;
  d.$orig = null;
  d.$hasNum = false;
  d.$nidx = null;
  instanceDicts.set(o, d);
  return null;
}

export function newDict(): PyDict {
  return new PyDict();
}

// A key's hash, exact: a bigint past the safe integers (ops.ts's hashKey). The buckets are kept by a safe integer
// made of it, a cheap Map key (its high and low bits: hashes that follow each other don't share a bucket), and an entry
// matches only a key of the same exact hash, as CPython compares the full hashes before __eq__.
export type Hash = number | bigint;
export const bucketOf = (h: Hash): number => (typeof h === "number" ? h : Number(BigInt.asIntN(53, h ^ (h >> 53n))));
// Hooks filled in by ops.ts (hash and equality need the full operator set).
export const hooks: { hash: (x: any) => Hash; special: (o: any, name: string) => any; eq: (a: any, b: any) => boolean; repr: (x: any) => string; primProxy: (base: PyType) => PyType; typeCall: any; importModule: (name: string) => any; callerModule: () => string; excResumed: (e: any) => void; excThrown: (e: any) => void; genRaised: (e: any) => void; isinstance: (x: any, spec: any) => boolean; issubclass: (c: any, spec: any) => boolean; toList: (x: any) => any[]; sortList: (a: any[]) => void; realIsinstance: (x: any, spec: any) => boolean; realIssubclass: (c: any, spec: any) => boolean } = {
  typeCall: null,
  // (isinstance() and issubclass()'s whole protocol, builtins.ts; never
  // through the replaceable builtins)
  isinstance: () => false,
  issubclass: () => false,
  toList: (x) => (Array.isArray(x) ? x : []),
  sortList: (a) => void a.sort(),
  realIsinstance: () => false,
  realIssubclass: () => false,
  // (a generator's handled exception, as it resumes; one thrown into a
  // generator: the traceback bookkeeping, index.ts)
  excResumed: () => {},
  excThrown: () => {},
  genRaised: () => {},
  importModule: () => null,
  callerModule: () => "__main__",
  hash: () => 0,
  // (ops.ts's special(): a special method of o's type through its per-class
  // cache, bound as CPython binds it)
  special: () => undefined,
  eq: (a, b) => a === b,
  repr: (x) => String(x),
  primProxy: (b) => b,
};

// A symbol keeps each boxed NaN on the Map fast path by identity. $orig
// recovers the Python key. Its public hash stays zero for numeric aliases.
const nanKeys = new WeakMap<object, symbol>();
export function isNumericKey(k: any): boolean {
  return typeof k === "number" || typeof k === "bigint" || typeof k === "symbol";
}

function primitiveKey(k: any, owner = k): any {
  switch (typeof k) {
    case "string":
    case "number":
    case "bigint":
      return k;
    case "boolean":
      return k ? 1 : 0;
    case "object":
      if (k === null) return null;
      if (k instanceof FloatBox) {
        if (Number.isNaN(k.v)) {
          let key = nanKeys.get(owner);
          if (key === undefined) nanKeys.set(owner, (key = Symbol()));
          return key;
        }
        const v = k.v + 0;
        return Number.isSafeInteger(v) ? v : Number.isFinite(v) ? BigInt(v) : v;
      }
      // A str/int/float subclass keeping the base __hash__ and __eq__ is
      // the same key as its value.
      if (k instanceof PrimBox && lookupType(k.$cls, "__hash__")?.$unboxing === true && lookupType(k.$cls, "__eq__")?.$unboxing === true) return primitiveKey(k.$v, k);
  }
  return undefined;
}

function bucketEntry(d: PyDict, k: any, create: boolean, h: Hash = keyHash(d, k)): any {
  const b = bucketOf(h);
  let list = d.$buckets?.get(b);
  if (list !== undefined) {
    for (const e of list) if (e.k === k || (e.h === h && hooks.eq(e.k, k))) return e;
  }
  if (!create) return undefined;
  const e = { k, h };
  d.$buckets ??= new Map();
  if (list === undefined) d.$buckets.set(b, (list = []));
  list.push(e);
  return e;
}

// A dict over a class namespace (index.ts's ClassMap) takes str keys
// only: any other is refused here, before its hash, its __eq__ or any of
// the dict's own state is touched (the hardening review's HARD-E4A-1)
function strOnly(d: PyDict, k: any): void {
  if ((d as any).$strOnly === true && typeof k !== "string") raise(T.NotImplementedError, "a key other than a str in a class's __classdict__ is not supported yet");
}

// A key's hash for the dict operations below when it is an object key (one
// hashed by Python code), else undefined: an operation made of two (get
// then set, get then delete) hashes it once, as CPython's (CORR-D77-2);
// a class namespace's dict refuses it first, unhashed
export function dictKeyHash(d: PyDict, k: any): Hash | undefined {
  if (typeof k === "string") return undefined;
  strOnly(d, k);
  return primitiveKey(k) !== undefined ? undefined : keyHash(d, k);
}

// (a str key, or one that is the key of its str (k, s by default), not stored as such: a key held by its hash (a str
// subclass with its own __eq__ or __hash__) that hashes as it and compares equal to it, as CPython's lookup compares
// any key of the same hash: S('x') is found by 'x', and K('ab') whose __eq__ declines by 'ab' through str's reflected ==)
export function strBucket(d: PyDict, s: string, k: any = s): any {
  return d.$buckets === null ? undefined : bucketEntry(d, k, false, hooks.hash(s));
}

export function dictGet(d: PyDict, k: any, kh?: Hash): any {
  if (typeof k === "string") {
    const v = d.$m.get(k);
    if (v !== undefined || d.$buckets === null) return v;
    const e = strBucket(d, k);
    // (an entry the key's __eq__ removed meanwhile: the lookup restarted, as CPython's does when the table changes)
    if (e !== undefined && !d.$m.has(e)) return dictGet(d, k, kh);
    return e === undefined ? undefined : d.$m.get(e);
  }
  strOnly(d, k);
  const p = primitiveKey(k);
  if (p !== undefined) {
    const v = d.$m.get(p);
    if (v !== undefined || d.$buckets === null || p === null) return v;
    const e = typeof p === "string" ? strBucket(d, p, k) : bucketEntry(d, k, false);
    return e === undefined ? undefined : d.$m.get(e);
  }
  const h = kh ?? keyHash(d, k); // (unhashable keys raise even on a miss)
  const e = d.$buckets === null ? undefined : bucketEntry(d, k, false, h);
  if (e !== undefined) return d.$m.get(e);
  const a = numAlias(d, k, h);
  return a === undefined ? undefined : d.$m.get(a);
}

// Record the first key only after a successful store, including through setattr.
function setAttrKey(d: PyDict, name: string, key: StrLayout, v: any): void {
  const fresh = !d.$m.has(name);
  d.$m.set(name, v);
  if (fresh) (d.$orig ??= new Map()).set(name, key);
}

export function dictSet(d: PyDict, k: any, v: any, kh?: Hash): void {
  if (typeof k === "string") {
    if (d.$buckets !== null && !d.$m.has(k)) {
      const e = strBucket(d, k);
      // (an entry its key's __eq__ removed meanwhile, the dict cleared or the key re-inserted: the lookup restarted, as
      // CPython's does when the table changes)
      if (e !== undefined && !d.$m.has(e)) return dictSet(d, k, v, kh);
      if (e !== undefined) {
        const x = d.$it;
        if (x === null) d.$m.set(e, v);
        else put(d, x, e, v);
        return;
      }
    }
    const x = d.$it;
    if (x === null) d.$m.set(k, v);
    else put(d, x, k, v);
    return;
  }
  strOnly(d, k);
  // (an instance's attribute dict takes str keys only: any other refused by it before a bucket entry is made, so a
  // refused key leaves nothing behind)
  if (d.$m instanceof AttrMap) {
    if (k instanceof StrLayout) setAttrKey(d, attrName(k), k, v);
    else d.$m.set(k, v);
    return;
  }
  const p = primitiveKey(k);
  if (p !== undefined) {
    if (p !== null && d.$buckets !== null && !d.$m.has(p)) {
      const e = typeof p === "string" ? strBucket(d, p, k) : bucketEntry(d, k, false);
      if (e !== undefined) {
        const x = d.$it;
        if (x === null) d.$m.set(e, v);
        else put(d, x, e, v);
        return;
      }
    }
    if (p !== k && !d.$m.has(p)) (d.$orig ??= new Map()).set(p, k);
    if (isNumericKey(p)) {
      d.$hasNum = true;
      d.$nidx = null;
    }
    const x = d.$it;
    if (x === null) d.$m.set(p, v);
    else put(d, x, p, v);
    return;
  }
  const h = kh ?? keyHash(d, k);
  if (d.$hasNum && (d.$buckets === null || bucketEntry(d, k, false, h) === undefined)) {
    const a = numAlias(d, k, h);
    if (a !== undefined) {
      const x = d.$it;
      if (x === null) d.$m.set(a, v);
      else put(d, x, a, v);
      return;
    }
  }
  const e = bucketEntry(d, k, true, h);
  // (read after the key's __eq__ and __hash__ have run, which may make the
  // dict's first iterator)
  const x = d.$it;
  if (x === null) d.$m.set(e, v);
  else put(d, x, e, v);
}

// (a deletion, about to be made, in a dict that has had an iterator: a
// reversed() of its values that took no keys takes them now, as they are;
// counted even if there is no such key, which only makes a reversed() look
// each up)
function beforeDelete(x: DictMeta): void {
  x.ver++;
  if (x.rev !== null) {
    const r = x.rev.deref();
    x.rev = null;
    r?.keep();
  }
}

export function dictDelete(d: PyDict, k: any, kh?: Hash): boolean {
  if (typeof k !== "string") strOnly(d, k);
  const x = d.$it;
  if (x !== null) beforeDelete(x);
  const p = primitiveKey(k);
  if (p !== undefined) {
    d.$orig?.delete(p);
    if (d.$m.delete(p)) {
      d.$nidx = null;
      d.$dead++;
      return true;
    }
    if (p === null || d.$buckets === null) return false;
    if (typeof p === "string") {
      const e = strBucket(d, p, k);
      if (e === undefined) return false;
      // (an entry the key's __eq__ removed meanwhile, the dict cleared or the key re-inserted: restarted, as below)
      const list = d.$buckets?.get(bucketOf(e.h));
      if (list === undefined || !d.$m.has(e)) return dictDelete(d, k, kh);
      list.splice(list.indexOf(e), 1);
      return d.$m.delete(e);
    }
  }
  const h = kh ?? keyHash(d, k);
  const e = d.$buckets === null ? undefined : bucketEntry(d, k, false, h);
  if (e === undefined) {
    const a = p === undefined ? numAlias(d, k, h) : undefined;
    if (a !== undefined) {
      d.$orig?.delete(a);
      d.$nidx = null;
      const gone = d.$m.delete(a);
      if (gone) d.$dead++;
      return gone;
    }
    return false;
  }
  // (an entry the key's __eq__ removed meanwhile, the dict cleared or the key re-inserted during the lookup: the lookup
  // restarted, as CPython's does when the table changes)
  const list = d.$buckets?.get(bucketOf(e.h));
  if (list === undefined || !d.$m.has(e)) return dictDelete(d, k, kh);
  list.splice(list.indexOf(e), 1);
  d.$dead++;
  return d.$m.delete(e);
}

// (the entry stored under the Map key mk removed, its key not hashed or compared again: popitem's)
export function dictDeleteEntry(d: PyDict, mk: any): void {
  const x = d.$it;
  if (x !== null) beforeDelete(x);
  if (mk !== null && typeof mk === "object" && d.$buckets !== null) {
    const list = d.$buckets.get(bucketOf(mk.h));
    if (list !== undefined) {
      const i = list.indexOf(mk);
      if (i >= 0) list.splice(i, 1);
    }
  } else {
    d.$orig?.delete(mk);
    d.$nidx = null;
  }
  d.$m.delete(mk);
}

// Convert a Map key back to the Python key object.
export function dictKeyOf(d: PyDict, mk: any): any {
  if (mk !== null && typeof mk === "object") return mk.k;
  if (d.$orig !== null) {
    const o = d.$orig.get(mk);
    if (o !== undefined) return o;
  }
  return mk;
}

export function dictClear(d: PyDict) {
  d.$nidx = null;
  d.$m.clear();
  const x = d.$it;
  if (x !== null) {
    x.clears++;
    x.ver++;
  }
  d.$orig = null;
  d.$buckets = null;
  d.$dead = 0;
}

// bytes and bytearray share a byte buffer; only bytearray's length changes.
export class PyBytes {
  constructor(public a: Uint8Array, public n: number = a.length) {}
}
// A bytearray counts the exports of its buffer (CPython's ob_exports): while
// one is held it may be written but not re-sized (BufferError).
export class PyByteArray extends PyBytes {
  $exports = 0;
}
export function checkResizable(b: PyByteArray) {
  if (b.$exports > 0) raise(T.BufferError, "Existing exports of data: object cannot be re-sized");
}
// f() with an export of x's buffer held (a bytearray's), released on every path
export function withExport<R>(x: any, f: () => R): R {
  if (!(x instanceof PyByteArray)) return f();
  x.$exports++;
  try {
    return f();
  } finally {
    x.$exports--;
  }
}
export function isBytesLike(x: any): x is PyBytes {
  return x instanceof PyBytes;
}

// ------------------------------------------------------------------ builtin arity

// [min, max] positional arguments of a JS function, from its source:
// parameters before the first default are required; `...rest` is unbounded.
export function jsArity(f: any): [number, number] {
  const src = Function.prototype.toString.call(f);
  const open = src.indexOf("(");
  const arrow = src.indexOf("=>");
  if (open < 0 || (arrow >= 0 && arrow < open)) return [1, 1]; // `x => ...`
  let depth = 0, i = open, params = "";
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) break;
    }
    if (i > open) params += depth === 1 && c === "," ? "\u0000" : c;
  }
  const parts = params.split("\u0000").map((p) => p.trim()).filter((p) => p.length);
  if (parts.some((p) => p.startsWith("..."))) return [f.length, Infinity];
  return [f.length, parts.length];
}

function arityError(name: string, min: number, max: number, n: number, self: boolean): never {
  const d = self ? 1 : 0;
  const [lo, hi, got] = [min - d, max - d, n - d];
  let msg: string;
  if (lo === hi) msg = `${name}() takes ${lo === 0 ? "no arguments" : lo === 1 ? "exactly one argument" : `exactly ${lo} arguments`} (${got} given)`;
  else if (got < lo) msg = `${name} expected at least ${lo} argument${lo === 1 ? "" : "s"}, got ${got}`;
  else msg = `${name} expected at most ${hi} argument${hi === 1 ? "" : "s"}, got ${got}`;
  raise(T.TypeError, msg);
}

// Wrap a builtin so calls with the wrong number of positional arguments
// raise TypeError.  The wrapper has a fixed parameter list so V8 inlines it.
export function checkArity(f: any, name: string, self: boolean, range?: [number, number]): any {
  let [min, max] = range ?? jsArity(f);
  // A method written without parameters still receives self.
  if (self && range === undefined && max === 0) max = 1;
  // Keyword-only parameters cannot be passed positionally.
  const s = f.$sig;
  if (range === undefined && s !== undefined && s !== null && s.vararg === null && s.kwonly.length > 0) {
    max = s.args.length;
    min = Math.min(min, max);
  }
  let w: any;
  if (max === Infinity) {
    w = function (...a: any[]) {
      if (a.length < min) arityError(name, min, max, a.length, self);
      return f(...a);
    };
  } else {
    const ps = Array.from({ length: max }, (_, i) => "a" + i).join(", ");
    w = new Function("f", "err", `"use strict"; return function ${/^[A-Za-z_]\w*$/.test(name) ? name + "_" : "builtin"}(${ps}) { const n = arguments.length; if (n < ${min} || n > ${max}) err(n); return f(${ps}); };`)(f, (n: number) => arityError(name, min, max, n, self));
  }
  for (const k of Object.keys(f)) w[k] = f[k];
  // Keyword calls bind all parameters and call the unchecked function.
  w.$raw = f;
  w.$argRange = [min, max]; // (the positional counts it takes: test/module-arity.test.ts)
  // (the count check, for calls too big to spread: BIG_CALL)
  w.$arity = (n: number) => {
    if (n < min || n > max) arityError(name, min, max, n, self);
  };
  return w;
}

/** Marks a module one of whose attributes is a getter, made at its first read (src/limits.ts). */
export const LAZY_ATTR = Symbol("a module attribute made at its first read");
// A Map-like view over an object's own properties, so a PyDict can be a
// live view of a module namespace (globals()).
export class ObjMap extends AttrMap {
  protected names(): string[] {
    // (a module with an attribute made at its first read, sys's: listing its names doesn't read it)
    if (this.o[LAZY_ATTR] === true) return attrNames(this.o);
    return Object.keys(this.o).filter((k) => k[0] !== "$" && this.o[k] !== undefined);
  }
  // (the runtime's own slots, `$...`, are no names: design/security.md rule 6)
  get(k: any): any {
    return typeof k === "string" && !reservedName(k) && Object.prototype.hasOwnProperty.call(this.o, k) ? this.o[k] : undefined;
  }
  has(k: any): boolean {
    return this.o[LAZY_ATTR] === true ? super.has(k) : this.get(k) !== undefined;
  }
  set(k: any, v: any): this {
    if (typeof k !== "string") raise(T.TypeError, "module namespace keys must be strings");
    if (reservedName(k)) raise(T.TypeError, `namespace key '${k}' is reserved: names starting with '$' belong to the runtime`);
    putAttr(this.o, k, v);
    return this;
  }
}
export function globalsDict(g: any): PyDict {
  // (exec/eval's namespace over a dict: that dict itself; a property must
  // not be defined on the proxy, whose get answers from the dict)
  const own = g[NS_DICT];
  if (own !== undefined) return own;
  // (a layered namespace, exec/eval with locals: its globals' dict)
  const back = g[NS_GLOBALS];
  if (back !== undefined) return globalsDict(back);
  if (g.$globalsDict === undefined) {
    const d = new PyDict();
    (d as any).$m = new ObjMap(g);
    Object.defineProperty(g, "$globalsDict", { value: d, enumerable: false });
  }
  return g.$globalsDict;
}
// The namespace object behind a globals dict, or a proxy over a plain dict
// (exec/eval with an explicit globals mapping).
export const NS_DICT = Symbol("globals dict");

export const NS_GLOBALS = Symbol("globals of a layered namespace");
// A namespace whose missing names may be loaded on first use: Sage mode's session (lib/_sage_lazy.py _Session), its
// value the object the runtime asks (_miss(name) on a global load that misses, _delete(name) on `del name`).  Set
// only on a session's namespace, never on a library module's (builtinName, delName).
export const NS_LAZY = Symbol("a namespace's lazy names");
export const NS_LOCALS = Symbol("locals of a layered namespace");
// The globals behind a module's namespace: a layered one's (exec and eval
// with separate locals), else the namespace itself
export function realGlobals(g: any): any {
  // (every layer: exec's inside exec's, CORR-C0F-3)
  while (g[NS_GLOBALS] !== undefined) g = g[NS_GLOBALS];
  return g;
}
// locals() at a module's top level: the module's dict, or, in exec/eval with
// separate locals, the locals mapping
export function moduleLocals(g: any): PyDict {
  return g[NS_LOCALS] ?? globalsDict(g);
}
export function namespaceOf(d: any): any {
  if (d instanceof PyDict && (d.$m as any) instanceof ObjMap) return ((d.$m as any) as ObjMap).o;
  return new Proxy(Object.create(null), {
    // (a plain dict's lazy names, NS_LAZY: kept on the dict itself, as this proxy is made anew for each use)
    get: (_t, k) => (typeof k === "string" ? dictGet(d, k) : k === NS_DICT ? d : k === NS_LAZY ? d[NS_LAZY] : undefined),
    set: (_t, k, v) => (typeof k === "string" && dictSet(d, k, v), true),
    has: (_t, k) => typeof k === "string" && dictGet(d, k) !== undefined,
    deleteProperty: (_t, k) => (typeof k === "string" && dictDelete(d, k), true),
    ownKeys: () => [...d.$m.keys()].filter((k: any) => typeof k === "string"),
    getOwnPropertyDescriptor: (_t, k) => (typeof k === "string" && dictGet(d, k) !== undefined ? { value: dictGet(d, k), writable: true, enumerable: true, configurable: true } : undefined),
  });
}
