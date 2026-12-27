// The front end: pyparse, CPython 3.14's own grammar generated in
// TypeScript (../pyparse), lowered to pyjs's AST by ./frontend.
import * as A from "./ast";
import * as F from "./frontend";
import type { ParseWarning } from "../pyparse/src/index";

export { PySyntaxError } from "./frontend";

// Kept for callers that awaited parser initialization (the former
// tree-sitter front end needed it); pyparse is synchronous.
export async function initParser(): Promise<void> {}

export function parse(source: string, filename: string, mode: "exec" | "eval" | "single" = "exec", opts: { sage?: boolean; warn?: (w: ParseWarning) => void; interactive?: boolean; optimize?: number; future?: number; topAwait?: boolean } = {}): A.Module {
  return F.parse(source, filename, mode, opts);
}
