// CPython's AST of a source, as Python values (lib/ast.py builds its nodes from them): pyparse's tree
// (CPython 3.14's grammar, ../pyparse), each node a tuple (its class name, a dict of its fields and
// positions), a list field a list, a constant its value.
import { PyComplex as ParseComplex } from "../pyparse/src/pegen";
import { PySingleton } from "../pyparse/src/helpers";
import { Ellipsis, tuple, PyDict, dictSet, PyBytes } from "./runtime/object";
import { fbox, normBig } from "./runtime/ops";
import { PyComplex } from "./runtime/complex";

// (a Constant's value: an int, a float (an integral one boxed, as the compiler's), a complex, a str, bytes, a
// bool, None or Ellipsis)
function constant(v: any): any {
  if (typeof v === "bigint") return normBig(v);
  if (typeof v === "number") return Number.isInteger(v) ? fbox(v) : v;
  if (v instanceof ParseComplex) return new PyComplex(0, v.imag);
  if (v instanceof Uint8Array) return new PyBytes(Uint8Array.from(v));
  if (v instanceof PySingleton) return v.name === "None" ? null : Ellipsis;
  return v;
}

export function astValue(v: any): any {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.map(astValue);
  if (typeof v === "object" && typeof v._type === "string") {
    const d = new PyDict();
    for (const k of Object.keys(v)) {
      if (k === "_type") continue;
      dictSet(d, k, v._type === "Constant" && k === "value" ? constant(v[k]) : astValue(v[k]));
    }
    return tuple([v._type, d]);
  }
  if (typeof v === "bigint") return normBig(v);
  // (a position, a conversion or is_async: an int)
  if (typeof v === "number") return v;
  return constant(v);
}
