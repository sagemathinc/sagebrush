// The JavaScript of a MATLAB instruction (src/jit/emit-js.ts): plain double arithmetic, which is MATLAB's, and
// checked element loads and stores of a column-major array, whose buffer and sizes are kept in locals of their own.
import { type Block, type Inst, type Param, type ScalarTy, type Ty, type Value, successors, tyKey } from "./ir";
import { refuse } from "./infer";
import { INTS, numberIn } from "./matlab-ops";

/** An array value's locals: its buffer, its first element's place, its rows, columns and number of elements. */
export function arrayLocals(v: Value, name: (v: Value) => string) {
  const a = name(v);
  return {
    declare: [`${a}d = null`, `${a}o = 0`, `${a}m = 0`, `${a}c = 0`, `${a}n = 0`],
    set: [`${a}d = ${a}.data; ${a}o = ${a}.offset; ${a}m = ${a}.shape[1]; ${a}c = ${a}.shape[0]; ${a}n = ${a}m * ${a}c;`],
  };
}

/** Where each array's locals are cleared, so that it can be freed while the call goes on: after an instruction, its
 * last use in a block that no later one needs it in, and at the start of a block that the way there needed it for. */
export function deadArrays(order: Block[], params: Value[]) {
  const isArr = (v: Value) => v.ty?.k === "arr" && !params.includes(v);
  const live = new Map<Block, Set<Value>>(order.map((b) => [b, new Set()]));
  // (what a block's terminator passes on, and what its successors need)
  const out = (b: Block) => {
    const s = new Set<Value>();
    for (const [to, args] of successors(b)) {
      for (const v of args) if (isArr(v)) s.add(v);
      for (const v of live.get(to)!) if (!to.params.includes(v as Param)) s.add(v);
    }
    if (b.term?.k === "ret" && b.term.value && isArr(b.term.value)) s.add(b.term.value);
    return s;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const b of [...order].reverse()) {
      const s = out(b);
      for (let k = b.insts.length - 1; k >= 0; k--) { s.delete(b.insts[k]); for (const v of b.insts[k].args) if (isArr(v)) s.add(v); }
      if (s.size !== live.get(b)!.size) { live.set(b, s); changed = true; }
    }
  }
  const after = new Map<Inst, Value[]>(), at = new Map<Block, Set<Value>>(order.map((b) => [b, new Set()]));
  for (const b of order) {
    const s = out(b);
    for (const [to] of successors(b)) for (const v of s) if (!live.get(to)!.has(v) && !to.params.includes(v as Param)) at.get(to)!.add(v);
    for (let k = b.insts.length - 1; k >= 0; k--) {
      const i = b.insts[k];
      for (const v of new Set([i, ...i.args])) if (isArr(v) && !s.has(v)) { after.set(i, [...(after.get(i) ?? []), v]); s.add(v); }
    }
  }
  return { after, at };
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
  if (typeof i.imm === "function" && i.op !== "store") {
    if (a.some(h.isUnion) && i.op === "call") return refuse("an argument that is a double or a logical");
    if (h.isUnion(i) && i.op !== "call") return refuse(`${i.op} giving a double or a logical`);
    const run = `${v} = ${h.konst(i.imm)}(c${a.map((x) => ", " + h.name(x)).join("")});`;
    return h.isUnion(i) ? [run, `${h.tag(i)} = c.rk;`] : [run];
  }
  switch (i.op) {
    case "add": case "sub": case "mul": case "div": {
      const int = t.k === "scalar" ? INTS[t.rep] : undefined;
      // (two integers of the class: their exact result, or one far past its bounds)
      if (int) return [`${v} = ${h.num(a[0])} ${SIGN[i.op]} ${h.num(a[1])}${i.op === "mul" ? " + 0" : ""};`, `if (${v} > ${int.hi}) ${v} = ${int.hi}; else if (${v} < ${int.lo}) ${v} = ${int.lo};`];
      return [`${v} = ${h.num(a[0])} ${SIGN[i.op]} ${h.num(a[1])};`];
    }
    // (the number, in the class its rule gives it)
    case "callRuntime": return [`${v} = ${h.num(a[0])};`];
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
      // (outside the array: it grows, and its locals follow)
      const ix = a.slice(1, -1), [, at, test] = place(a[0], ix), x = a[a.length - 1], el = (h.type(a[0]) as { el: ScalarTy }).el;
      const same = tyKey(h.type(x)) === tyKey(el), to = same ? null : numberIn(el), n = h.num(x);
      return [`if (!(${test})) { ${h.konst(i.imm)}(c, ${[a[0], ...ix].map(h.name).join(", ")}); ${arrayLocals(a[0], h.name).set[0]} }`,
        `${h.name(a[0])}d[${at}] = ${to ? `${h.konst(to)}(${n})` : n};`];
    }
    default: return refuse(`${i.op} in MATLAB code`);
  }
  // (the element's place, after a check that each subscript is a whole number within the array: errors are the
  //  interpreter's)
  function place(arr: Value, ix: Value[]): [check: string, at: string, test: string] {
    const A = h.name(arr), ks = ix.map(h.name);
    const within = (k: string, n: string) => `${k} >= 1 && ${k} <= ${n} && Math.floor(${k}) === ${k}`;
    const test = ks.length === 1 ? within(ks[0], A + "n") : `${within(ks[0], A + "m")} && ${within(ks[1], A + "c")}`;
    return [`if (!(${test})) H.bail("index out of range");`, ks.length === 1 ? `${A}o + ${ks[0]} - 1` : `${A}o + (${ks[1]} - 1) * ${A}m + ${ks[0]} - 1`, test];
  }
}
