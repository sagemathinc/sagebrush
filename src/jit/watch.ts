// Which functions may be compiled without a marker (design/jit-auto.md §3): decided once, from the source, where the
// function is compiled to JavaScript anyway. A function that does not pass pays nothing afterwards.
import type { Stmt } from "../ast";

// What the compiler always refuses.
const NEVER = new Set(["List", "Dict", "Set", "Comp", "FString", "Try", "With", "Yield", "YieldFrom", "Await", "Lambda", "Global",
  "Nonlocal", "ClassDef", "FunctionDef", "Import", "ImportFrom", "Delete", "Starred", "Match"]);

/** For the tests: every function is watched. */
export const watching = { every: false };

/** It has a loop, does not call itself, and has nothing the compiler always refuses. */
export function worthWatching(st: Extract<Stmt, { k: "FunctionDef" }>): boolean {
  if (st.isAsync || st.decorators.length || st.args.vararg || st.args.kwarg || st.args.kwonly.length || !st.args.args.length) return false;
  if (watching.every) return true;
  let loop = false;
  const look = (x: any): boolean => {
    if (x === null || typeof x !== "object") return true;
    if (Array.isArray(x)) return x.every(look);
    if (NEVER.has(x.k)) return false;
    // (an exception is the interpreter's to make, whatever it is made of)
    if (x.k === "Raise") return true;
    // (it gains little, and with the look in front it could not call itself as deep)
    if (x.k === "Call" && x.func.k === "Name" && x.func.id === st.name) return false;
    if (x.k === "For" || x.k === "While") loop = true;
    for (const k in x) if (!look(x[k])) return false;
    return true;
  };
  return look(st.body) && loop;
}
