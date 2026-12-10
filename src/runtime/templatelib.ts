// string.templatelib's Template, Interpolation and TemplateIter (PEP 750,
// written from the Python 3.14 documentation and black-box runs of CPython
// 3.14.10): builtin types, as CPython's C types are, so that a t-string
// literal makes one without importing anything (intrinsics.tstring, which
// frontend.ts lowers a TemplateStr to), and no instance has a dict, a
// subclass or an uninitialized form. lib/string/templatelib.py names them.
import { T, PrimBox, raise, typeOf, typeName, tuple, hooks, getattr } from "./object";
import * as Ty from "./types";
import { repr } from "./format";
import { intrinsics } from "./builtins";

export class PyInterpolation {
  constructor(public value: any, public expression: any, public conversion: any, public formatSpec: any) {}
}
export class PyTemplate {
  // (strings and interpolations: tuples, made once; strings has one more)
  constructor(public strings: any, public interpolations: any) {}
}
class PyTemplateIter {
  i = 0;
  constructor(public parts: any[]) {}
}

const MOD = "string.templatelib";
// (a str by its real type, a subclass's included, as PyUnicode_Check; its text)
const isStr = (x: any): boolean => typeof x === "string" || typeOf(x).$mro.includes(T.str);
const text = (x: any): string => (x instanceof PrimBox ? x.$v : x);
const final = (t: any, doc: string) => {
  t.$final = true;
  t.$tpName = `${MOD}.${t.$name}`;
  t.$dict.set("__doc__", doc);
};
const readonly = (t: any, name: string, get: (o: any) => any) =>
  Ty.getset(t, name, get, () => raise(T.AttributeError, "readonly attribute"), () => raise(T.AttributeError, "readonly attribute"));

// Template(*args): consecutive strings joined (one alone kept as it is), an
// empty string between two interpolations and at either end
function makeTemplate(args: any[]): PyTemplate {
  const strings: any[] = [];
  const interps: any[] = [];
  let last: any = null;
  for (const a of args) {
    if (isStr(a)) last = last === null ? a : text(last) + text(a);
    else if (a instanceof PyInterpolation) {
      strings.push(last ?? "");
      interps.push(a);
      last = null;
    } else raise(T.TypeError, `Template.__new__ *args need to be of type 'str' or 'Interpolation', got ${typeName(a)}`);
  }
  strings.push(last ?? "");
  return new PyTemplate(tuple(strings), tuple(interps));
}
const TT = Ty.builtinTypeFor("Template", PyTemplate, MOD, (...args: any[]) => makeTemplate(args));
const templateKw = (pos: any[], names: string[]) => {
  if (names.length) raise(T.TypeError, "Template.__new__ only accepts *args arguments");
  return makeTemplate(pos);
};
(TT as any).$kw = (pos: any[], names: string[]) => templateKw(pos, names);
(TT as any).$kwPos = true;
Ty.allocator(TT, (_cls: any, ...args: any[]) => makeTemplate(args), (pos, names) => templateKw(pos.slice(1), names));
final(TT, "Template object");

// Interpolation(value, expression="", conversion=None, format_spec=""), as
// CPython's argument clinic parses and checks it
const FIELDS = ["value", "expression", "conversion", "format_spec"];
function makeInterpolation(pos: any[], names: string[], values: any[]): PyInterpolation {
  if (pos.length + names.length > 4) raise(T.TypeError, `Interpolation() takes at most 4 arguments (${pos.length + names.length} given)`);
  const got: any[] = pos.slice();
  names.forEach((n, k) => {
    const i = FIELDS.indexOf(n);
    if (i < 0) return;
    if (i < pos.length) raise(T.TypeError, `argument for Interpolation() given by name ('${n}') and position (${i + 1})`);
    got[i] = values[k];
  });
  if (got[0] === undefined) raise(T.TypeError, "Interpolation() missing required argument 'value' (pos 1)");
  const unknown = names.find((n) => !FIELDS.includes(n));
  if (unknown !== undefined) raise(T.TypeError, `Interpolation() got an unexpected keyword argument '${unknown}'`);
  const [value, expression = "", conversion = null, spec = ""] = [got[0], got[1], got[2], got[3]];
  const must = (name: string, x: any) => {
    if (!isStr(x)) raise(T.TypeError, `Interpolation() argument '${name}' must be str, not ${x === null ? "None" : typeName(x)}`);
  };
  must("expression", expression);
  if (conversion !== null) {
    must("conversion", conversion);
    const c = text(conversion);
    if (c !== "s" && c !== "a" && c !== "r") raise(T.ValueError, "Interpolation() argument 'conversion' must be one of 's', 'a' or 'r'");
  }
  must("format_spec", spec);
  return new PyInterpolation(value, expression, conversion, spec);
}
const IT = Ty.builtinTypeFor("Interpolation", PyInterpolation, MOD, (...a: any[]) => makeInterpolation(a, [], []));
(IT as any).$kw = makeInterpolation;
Ty.allocator(IT, (_cls: any, ...a: any[]) => makeInterpolation(a, [], []), (pos, names, values) => makeInterpolation(pos.slice(1), names, values));
final(IT, "Interpolation object");
IT.$dict.set("__match_args__", tuple(FIELDS.slice()));
readonly(IT, "value", (i: PyInterpolation) => i.value);
readonly(IT, "expression", (i: PyInterpolation) => i.expression);
readonly(IT, "conversion", (i: PyInterpolation) => i.conversion);
readonly(IT, "format_spec", (i: PyInterpolation) => i.formatSpec);
Ty.method(IT, "__repr__", (i: PyInterpolation) => `Interpolation(${repr(i.value)}, ${repr(i.expression)}, ${repr(i.conversion)}, ${repr(i.formatSpec)})`);
Ty.method(IT, "__reduce__", (i: PyInterpolation) => tuple([IT, tuple([i.value, i.expression, i.conversion, i.formatSpec])]));
IT.$dict.set("__class_getitem__", Ty.genericClassGetitem);

// Template's members; + is CPython's sq_concat: the operator tries the other
// operand's __radd__ first (ops.ts binaryDunder, $sqConcat), a direct call
// doesn't
readonly(TT, "strings", (t: PyTemplate) => t.strings);
readonly(TT, "interpolations", (t: PyTemplate) => t.interpolations);
readonly(TT, "values", (t: PyTemplate) => tuple(t.interpolations.map((i: PyInterpolation) => i.value)));
Ty.method(TT, "__repr__", (t: PyTemplate) => `Template(strings=${repr(t.strings)}, interpolations=${repr(t.interpolations)})`);
// (the strings and interpolations in order, the empty strings left out)
Ty.method(TT, "__iter__", (t: PyTemplate) => {
  const parts: any[] = [];
  t.interpolations.forEach((i: any, k: number) => {
    if (text(t.strings[k]).length) parts.push(t.strings[k]);
    parts.push(i);
  });
  const end = t.strings[t.strings.length - 1];
  if (text(end).length) parts.push(end);
  return new PyTemplateIter(parts);
});
Ty.method(TT, "__add__", (t: PyTemplate, o: any) => {
  if (!(o instanceof PyTemplate)) raise(T.TypeError, `can only concatenate ${MOD}.Template (not "${typeName(o)}") to ${MOD}.Template`);
  const n = t.strings.length;
  const strings = [...t.strings.slice(0, n - 1), text(t.strings[n - 1]) + text(o.strings[0]), ...o.strings.slice(1)];
  return new PyTemplate(tuple(strings), tuple([...t.interpolations, ...o.interpolations]));
});
(TT as any).$sqConcat = true;
Ty.method(TT, "__reduce__", (t: PyTemplate) =>
  tuple([getattr(hooks.importModule(MOD), "_template_unpickle"), tuple([t.strings, t.interpolations])]));
TT.$dict.set("__class_getitem__", Ty.genericClassGetitem);

const TI = Ty.builtinTypeFor("TemplateIter", PyTemplateIter, MOD, (..._a: any[]) => raise(T.TypeError, `cannot create '${MOD}.TemplateIter' instances`));
final(TI, "");
TI.$dict.delete("__doc__");
Ty.method(TI, "__iter__", (it: PyTemplateIter) => it);
// (not picklable: copyreg's words by its __name__, pickle's by its tp_name)
Ty.method(TI, "__reduce__", (_it: PyTemplateIter) => raise(T.TypeError, "cannot pickle 'TemplateIter' object"));
Ty.method(TI, "__reduce_ex__", (_it: PyTemplateIter, _p: any) => raise(T.TypeError, `cannot pickle '${MOD}.TemplateIter' object`));
Ty.method(TI, "__next__", (it: PyTemplateIter) => (it.i < it.parts.length ? it.parts[it.i++] : raise(T.StopIteration)));

// a t-string literal (frontend.ts): one array of its strings and, between
// them, each interpolation's value, expression, conversion and format spec
intrinsics.tstring = (parts: any[]): PyTemplate => {
  const strings: any[] = [parts[0]];
  const interps: any[] = [];
  for (let k = 1; k < parts.length; k += 5) {
    interps.push(new PyInterpolation(parts[k], parts[k + 1], parts[k + 2], parts[k + 3]));
    strings.push(parts[k + 4]);
  }
  return new PyTemplate(tuple(strings), tuple(interps));
};
