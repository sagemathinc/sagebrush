// CPython's AST of a source, as Python values (lib/ast.py builds its nodes from them): pyparse's tree
// (CPython 3.14's grammar, ../pyparse), each node a tuple (its class name, a dict of its fields and
// positions), a list field a list, a constant its value.  And the way back: the tree compile() is given.
import { PyComplex as ParseComplex } from "../pyparse/src/pegen";
import { PySingleton, Py_None, Py_Ellipsis } from "../pyparse/src/helpers";
import { TreeConstant } from "./frontend";
import { Ellipsis, tuple, PyDict, dictSet, dictGet, FloatBox, PyBytes, T, getattr, raise, raiseExc, typeName } from "./runtime/object";
import { fbox, fv, normBig, toArray } from "./runtime/ops";
import { repr } from "./runtime/format";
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

// ---- the tree compile() is given

// (the fields that are names; alias's and ImportFrom's may have dots)
const NAMES: Record<string, string[]> = {
  Name: ["id"], Attribute: ["attr"], FunctionDef: ["name"], AsyncFunctionDef: ["name"], ClassDef: ["name"], arg: ["arg"], keyword: ["arg"],
  alias: ["name", "asname"], ImportFrom: ["module"], Global: ["names"], Nonlocal: ["names"], ExceptHandler: ["name"], MatchAs: ["name"],
  MatchStar: ["name"], MatchMapping: ["rest"], MatchClass: ["kwd_attrs"], TypeVar: ["name"], ParamSpec: ["name"], TypeVarTuple: ["name"],
};
const IDENTIFIER = /^[\p{XID_Start}_]\p{XID_Continue}*$/u;
const isIdentifier = (s: string) => IDENTIFIER.test(s) && s.normalize("NFKC") === s;

const refuse = (what: string): never => raise(T.NotImplementedError, `compile() can't make code of this tree yet: ${what}`);

// A Constant's value as the parser has a literal's, or a TreeConstant.
function literal(v: any): any {
  if (v === null) return Py_None;
  if (v === Ellipsis) return Py_Ellipsis;
  if (typeof v === "boolean" || typeof v === "string" || typeof v === "bigint") return v;
  if (typeof v === "number") return Number.isInteger(v) ? BigInt(v) : v;
  if (v instanceof FloatBox) return fv(v);
  if (v instanceof PyComplex) return Object.is(v.re, 0) ? new ParseComplex(v.im) : new TreeConstant("complex", v.re, v.im, []);
  if (v instanceof PyBytes) return v.a.slice(0, v.n);
  const name = typeName(v);
  if (name === "tuple" || name === "frozenset") return new TreeConstant(name, 0, 0, toArray(v).map(literal));
  return refuse(`a Constant's value is a ${name}`);
}

/** The nodes of lib/ast.py, which has converted and validated them as CPython's compile() does (_compile_tree), as
 *  the compiler's parser gives a source's: what src/frontend.ts reads in place of a source.  What no source gives and CPython
 *  refuses only later is refused here, with its class of error; what CPython takes and this compiler doesn't, in words.
 *  nodes: lib/ast.py's _NODES, each class's fields and positions. */
export function codeTree(root: any, filename: any, nodes: any): any {
  let odd = false;
  const syntaxError = (d: any, msg: string): never => {
    throw raiseExc(T.SyntaxError(msg, tuple([filename, d.lineno, d.col_offset + 1, null, d.end_lineno, d.end_col_offset + 1])));
  };
  const debug = (d: any, name: any, deleted = false) => {
    if (name === "__debug__") syntaxError(d, `cannot ${deleted ? "delete" : "assign to"} __debug__`);
  };
  const holder: any = {};
  // (iteratively: a long sum or a long elif chain is a deep tree. Each entry: a node, or a list of them, where its raw
  // form goes, and, for one of an f- or t-string's values or format spec, which)
  const work: [any, any, string | number, string][] = [[root, holder, "tree", ""]];
  while (work.length) {
    const [node, into, at, part] = work.pop()!;
    if (Array.isArray(node)) {
      const out: any[] = (into[at] = new Array(node.length));
      // (pushed from the last, so that the nodes are visited in their order)
      for (let i = node.length - 1; i >= 0; i--) {
        if (node[i] !== null && typeof node[i] === "object") work.push([node[i], out, i, part]);
        else out[i] = node[i];
      }
      continue;
    }
    const type = typeName(node);
    const raw: any = { _type: type };
    const children: [any, any, string, string][] = [];
    const fields = getattr(node, "__dict__");
    // (the grammar's fields and positions alone: contexts and operators are one node in every tree, ast.parse's too, so a
    // program's own attributes may be on them)
    const [, names, positions] = dictGet(nodes, type);
    for (const k of [...toArray(names), ...toArray(positions)]) {
      const v = dictGet(fields, k);
      if (v === undefined) continue;
      if (k === "value" && (type === "Constant" || type === "MatchSingleton")) raw.value = literal(v);
      else if (k === "str" && type === "Interpolation") {
        if (typeof v !== "string") refuse(`an Interpolation's str must be a str, not ${typeName(v)}`);
        raw.str = v;
      } else if (v !== null && typeof v === "object") {
        raw[k] = null; // (its place among the fields)
        children.push([v, raw, k, k === "format_spec" ? "spec" : k !== "values" ? "" : type === "JoinedStr" ? "f" : type === "TemplateStr" ? "t" : ""]);
      } else raw[k] = v;
    }
    work.push(...children.reverse());
    for (const field of NAMES[type] ?? []) {
      const dots = (type === "alias" && field === "name") || type === "ImportFrom";
      const given: any = getattr(node, field);
      for (const name of Array.isArray(given) ? given : [given]) {
        if (name === null || (name === "*" && type === "alias" && field === "name" && part === "from")) continue;
        if (!(dots ? name.split(".") : [name]).every(isIdentifier)) refuse(`${type}.${field} must be ${dots ? "identifiers with dots between them" : "a Python identifier, normalized as Python's NFKC"}, not ${repr(name)}`);
      }
    }
    into[at] = raw;
    switch (type) {
      case "Name":
      case "Attribute": {
        const ctx = typeName(getattr(node, "ctx"));
        if (ctx !== "Load") debug(raw, type === "Name" ? raw.id : raw.attr, ctx === "Del");
        break;
      }
      case "FunctionDef":
      case "AsyncFunctionDef":
      case "ClassDef":
      case "MatchAs":
      case "MatchStar":
      case "ExceptHandler":
        debug(raw, raw.name);
        break;
      case "arg":
      case "keyword":
        debug(raw, raw.arg);
        break;
      case "alias":
        debug(raw, raw.asname ?? raw.name);
        break;
      case "MatchMapping":
        debug(raw, raw.rest);
        break;
      case "MatchClass":
        for (const name of getattr(node, "kwd_attrs")) debug(raw, name);
        break;
      case "ImportFrom": {
        const names: any[] = getattr(node, "names");
        if (names.some((a) => getattr(a, "name") === "*") && (names.length > 1 || getattr(names[0], "asname") !== null)) refuse("an ImportFrom of * must have no other name, and no asname");
        if (raw.module === null && !raw.level) refuse("an ImportFrom without a module must have a level above 0");
        for (const w of work) if (w[1] === raw && w[2] === "names") w[3] = "from";
        break;
      }
      case "Starred":
        if (typeName(getattr(node, "ctx")) === "Del") syntaxError(raw, "can't use starred expression here");
        break;
      case "AugAssign":
      case "AnnAssign": {
        const target = typeName(getattr(node, "target"));
        if (type === "AnnAssign" && target === "Starred") syntaxError(raw, "starred assignment target must be in a list or tuple");
        if (!["Name", "Attribute", "Subscript"].includes(target)) raise(T.SystemError, `${type}.target must be a Name, an Attribute or a Subscript, not a ${target}`);
        break;
      }
      case "FormattedValue":
      case "Interpolation":
        if (![-1, 115, 114, 97].includes(raw.conversion)) raise(T.SystemError, `${type}.conversion must be -1, or the code of s, r or a, not ${raw.conversion}`);
        break;
    }
    // (an f- or t-string's parts: of an f-string's values and a format spec, a str, a field or an f-string)
    if (part === "t" ? !(type === "Interpolation" || (type === "Constant" && typeof raw.value === "string")) : type === "Interpolation") refuse(`${part === "t" ? "a TemplateStr's values must be Constants with a str and Interpolations, not" : "outside a TemplateStr's values there can't be"} ${type === "Constant" ? "a Constant with another value" : type}`);
    else if (part === "f" || part === "spec") {
      if (type === "JoinedStr" ? part === "f" : type === "FormattedValue" && part === "spec") odd = true;
      if (!(type === "JoinedStr" || type === "FormattedValue" || (type === "Constant" && typeof raw.value === "string")))
        refuse(`${part === "f" ? "a JoinedStr's values" : "a format_spec"} must be ${part === "f" ? "Constants with a str, FormattedValues and JoinedStrs" : "a JoinedStr, a FormattedValue or a Constant with a str"}, not ${type === "Constant" ? "a Constant with another value" : type}`);
    } else if (type === "FormattedValue") {
      odd = true;
      into[at] = { ...raw, _type: "JoinedStr", values: [raw] };
    }
  }
  if (odd) holder.tree.odd = true;
  return holder.tree;
}
