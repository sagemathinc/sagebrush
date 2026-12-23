// The JavaScript of a MATLAB instruction (src/jit/emit-js.ts): plain double arithmetic, which is MATLAB's, and
// checked element loads and stores of a column-major array, whose buffer and sizes are kept in locals of their own.
import type { Inst, Ty, Value } from "./ir";
import { refuse } from "./infer";

/** An array value's locals: its buffer, its first element's place, its rows, columns and number of elements. */
export function arrayLocals(v: Value, name: (v: Value) => string) {
  const a = name(v);
  return {
    declare: [`${a}d = null`, `${a}o = 0`, `${a}m = 0`, `${a}c = 0`, `${a}n = 0`],
    set: [`${a}d = ${a}.data; ${a}o = ${a}.offset; ${a}m = ${a}.shape[1]; ${a}c = ${a}.shape[0]; ${a}n = ${a}m * ${a}c;`],
  };
}

interface Host {
  name(v: Value): string;
  tag(v: Value): string;
  num(v: Value): string;
  konst(x: unknown): string;
  isUnion(v: Value): boolean;
  type(v: Value): Ty;
}
const SIGN: Record<string, string> = { add: "+", sub: "-", mul: "*", div: "/", lt: "<", le: "<=", gt: ">", ge: ">=", eq: "===", ne: "!==" };

export function matlabInst(i: Inst, h: Host): string[] {
  const a = i.args, v = h.name(i), t = h.type(i), note = (i as any).note ?? {};
  const logical = (x: Value) => { const y = h.type(x); return y.k === "scalar" && y.rep === "bool"; };
  if (typeof i.imm === "function") {
    if (a.some(h.isUnion) && i.op === "call") return refuse("an argument that is a double or a logical");
    if (h.isUnion(i) && i.op !== "call") return refuse(`${i.op} giving a double or a logical`);
    const run = `${v} = ${h.konst(i.imm)}(c${a.map((x) => ", " + h.name(x)).join("")});`;
    return h.isUnion(i) ? [run, `${h.tag(i)} = c.rk;`] : [run];
  }
  switch (i.op) {
    case "add": case "sub": case "mul": case "div": return [`${v} = ${h.num(a[0])} ${SIGN[i.op]} ${h.num(a[1])};`];
    case "cmp": return [`${v} = ${h.num(a[0])} ${SIGN[note.rel]} ${h.num(a[1])};`];
    case "neg": return [`${v} = -${h.num(a[0])};`];
    case "copy": return t.k === "arr" ? [`${v} = H.copy(${h.name(a[0])});`] : [`${v} = ${h.name(a[0])};`, ...(h.isUnion(i) ? [`${h.tag(i)} = ${h.tag(a[0])};`] : [])];
    case "tuple": return [`${v} = [${a.map(h.name).join(", ")}];`];
    case "item": return [`${v} = ${h.name(a[0])}[${Number(i.imm)}];`];
    case "not": case "math": {
      const x = h.num(a[0]), f = i.op === "not" ? "not" : note.fn;
      if (f === "not" && logical(a[0])) return [`${v} = !${h.name(a[0])};`];
      if (f === "truth" && logical(a[0])) return [`${v} = ${h.name(a[0])};`];
      switch (f) {
        case "not": case "truth": return [`if (${x} !== ${x}) H.bail("NaN as a logical");`, `${v} = ${x} ${f === "not" ? "===" : "!=="} 0;`];
        case "abs": case "floor": case "ceil": return [`${v} = Math.${f}(${x});`];
        case "fix": return [`${v} = Math.trunc(${x});`];
        case "sqrt": return [`if (${x} < 0) H.bail("a complex square root");`, `${v} = Math.sqrt(${x}) + 0;`];
        case "isnan": return [`${v} = ${x} !== ${x};`];
        case "isinf": return [`${v} = ${x} === Infinity || ${x} === -Infinity;`];
        case "isfinite": return [`${v} = ${x} - ${x} === 0;`];
        default: return refuse(`the function ${f}`);
      }
    }
    case "len": {
      // (the last subscript of n: with one the number of elements, with two the rows or the columns)
      if (h.type(a[0]).k !== "arr") return [`${v} = 1;`];
      const k = (a[1] as Inst).imm, x = h.name(a[0]);
      return [`${v} = ${x}${i.imm === 1 ? "n" : k === 0 ? "m" : "c"};`];
    }
    case "load": {
      const [check, at] = place(a[0], a.slice(1)), e = `${h.name(a[0])}d[${at}]`;
      return [check, `${v} = ${t.k === "scalar" && t.rep === "bool" ? `${e} !== 0` : e};`];
    }
    case "store": {
      const [check, at] = place(a[0], a.slice(1, -1)), x = a[a.length - 1];
      // (a logical array stays one: the number becomes a logical)
      if ((h.type(a[0]) as any).el.rep === "bool" && !logical(x)) return [check, `if (${h.name(x)} !== ${h.name(x)}) H.bail("NaN as a logical");`, `${h.name(a[0])}d[${at}] = ${h.name(x)} !== 0;`];
      return [check, `${h.name(a[0])}d[${at}] = ${logical(x) || h.isUnion(x) ? `+${h.name(x)}` : h.name(x)};`];
    }
    default: return refuse(`${i.op} in MATLAB code`);
  }
  // (the element's place, after a check that each subscript is a whole number within the array: growth and errors are
  //  the interpreter's)
  function place(arr: Value, ix: Value[]): [string, string] {
    const A = h.name(arr), ks = ix.map(h.name);
    const within = (k: string, n: string) => `${k} >= 1 && ${k} <= ${n} && Math.floor(${k}) === ${k}`;
    if (ks.length === 1) return [`if (!(${within(ks[0], A + "n")})) H.bail("index out of range");`, `${A}o + ${ks[0]} - 1`];
    return [`if (!(${within(ks[0], A + "m")} && ${within(ks[1], A + "c")})) H.bail("index out of range");`, `${A}o + (${ks[1]} - 1) * ${A}m + ${ks[0]} - 1`];
  }
}
