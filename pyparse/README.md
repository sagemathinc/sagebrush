# pyparse: CPython's parser, generated in TypeScript

A Python 3.14 parser for JavaScript engines, generated from **CPython's own
grammar and actions**. It produces the same AST as `ast.parse`, with every
position identical, and the same `SyntaxError`s: type, message, line,
offset and end position. It is the front end for the browser and agent-artifact
version of Sagebrush, and it replaces tree-sitter in the pyjs spike.

```ts
import { parse, PegenError } from "./src/index";
try {
  const tree = parse("x = [1, 2 3]\n");
} catch (e) {
  // e.info: { type: "SyntaxError", msg: "invalid syntax. Perhaps you forgot a comma?",
  //           lineno: 1, offset: 6, end_lineno: 1, end_offset: 11, text: ... }
}
```

## Results (2026-10-04)

| Corpus | Identical to CPython 3.14 |
|---|---|
| Standard library (`/usr/lib/python3.14`) | **628 / 628** ASTs |
| site-packages: numpy, pandas, matplotlib, pyarrow, IPython, ... | **4327 / 4327** ASTs |
| Sage library | **2594 / 2594** ASTs |
| CPython's `Lib/test/test_syntax.py` | **463 / 463** syntax errors, 126 / 126 valid snippets |

The checks are `test/compare_stdlib.py` and `test/compare_errors.py`. Both
sides dump canonical JSON with every field, every position and type-tagged
constants (floats compared bit for bit), and the hashes are compared.

| | pyparse | tree-sitter (previous front end) | CPython (C) |
|---|---|---|---|
| Size | **222 KB minified, 36 KB gzipped** (plus an optional lazily loaded 220 KB Unicode-name table, used only for `\N{...}`) | 146 KB gzipped (WASM), plus a lowering pass | — |
| Parse `_pydecimal.py` (6,400 lines), warm | 46 ms | 38 ms parse + about 20 ms lowering | 19 ms |
| Output | CPython's AST and SyntaxErrors | a concrete syntax tree with generic ERROR nodes | — |

On error messages, the spike with tree-sitter printed `SyntaxError: invalid syntax` with no location for
`x = [1, 2 3]`. It even **ran** a program missing an indented block, because
tree-sitter's error recovery silently repaired it. pyparse matches CPython
on all of `test_syntax.py`.

## How it is built

`gen/build.py` (Python, build time only) reads `vendor/cpython`, which holds
the files from CPython v3.14.4 under the PSF license:

| Input | Output | What it is |
|---|---|---|
| `Grammar/Tokens` | `src/tokens.gen.ts` | token numbers and operator tables |
| `Parser/Python.asdl` | `src/ast.gen.ts` | `_PyAST_*` node constructors; nodes are `{_type, ...fields}`, sequences never null |
| `Grammar/python.gram` | `src/parser.gen.ts` | 13k lines, 445 rule functions |

The parser generator is a TypeScript back end for pegen that mirrors its C
back end: memoization, left recursion, cut, lookahead, and `invalid_*` rules
gated on the second pass. The grammar's C actions are translated
mechanically to TypeScript:

- casts dropped;
- `e->v.Name.id` becomes `e.id`;
- `EXTRA` becomes a location tuple;
- `RAISE_*` and `CHECK*` macros become functions.

The rest is ported by hand:

| File | Ports | Lines |
|---|---|---|
| `src/lexer.ts` | `Parser/lexer/lexer.c`, byte-based so columns are CPython's UTF-8 offsets; includes f-/t-string modes and CPython's tokenizer error messages | 1051 |
| `src/pegen.ts` | `pegen.c` and `pegen_errors.c`: the two-pass `run_parser`, error locations, and the tokenizer-error priority rules | 448 |
| `src/helpers.ts` | `action_helpers.c` and `string_parser.c` | 637 |

```sh
python3 gen/build.py && python3 gen/unames.py   # regenerate
../node_modules/.bin/tsc -p .                   # compile (TypeScript 7: ~0.3 s)
python3 test/compare_stdlib.py /usr/lib/python3.14
python3 test/compare_errors.py ~/data/cpython-src/Lib/test/test_syntax.py
```

Upgrading to a new CPython release means re-vendoring four files and
regenerating; the hand-ported parts change rarely.

## Sage's syntax: a second grammar

`parseSage` in `src/sage.ts` reads Sage's syntax (`2^3`, `R.<x> = QQ[]`, `f(x) = x^2`, `[1..n]`, `x.0`, and `2x` with
implicit multiplication) as a grammar of its own. Nothing is rewritten before parsing, so every node and every error has
its place in the typed text. The rules come from Sage's manual and from printed answers of Sage 10.10.

```ts
import { parseSage, lowerSage } from "./src/sage";
const tree = parseSage("r = 2^3/z\n");            // Python's nodes, and SageNumber, SageGen, SageRange, ...
const python = lowerSage(tree, { hoist: true });  // Python's nodes only; hoist: a file's numbers are made once, at its top
```

`gen/sage.gram` is laid over CPython's `python.gram` by the same `gen/build.py`. A rule in it takes the place of Python's
rule of that name, and `PYTHON` in it stands for Python's own alternatives. The result, `src/sage-parser.gen.ts`, is a
subclass of Python's parser that holds only the rules that differ. Python's own generated files don't depend on it.

| File | What it is |
|---|---|
| `gen/sage.gram` | the rules |
| `src/lexer.ts` | the tokens (`..`, `.<`, `x.0`, Sage's numbers, prompts), only with the option `syntax` |
| `src/sage-actions.ts` | the rules' actions |
| `src/sage-choices.ts` | what we refuse by our own choice, with the messages |
| `src/sage.ts` | the nodes, `parseSage` and `lowerSage` |
| `src/sage-text.ts` | `preparseText` and `preparseFileText`: `preparse` and `preparse_file`, the text as Sage prints it |

Where we differ from Sage, and why: `design/sage-syntax-differences.md`. Its tables are printed by
`node dist/test/sage-table.js`, run in `pyparse/` after compiling.

| (2026-12-25, Node 24.22) | Python's parser | Sage's parser |
|---|---|---|
| Size of the generated parser, minified / gzipped | 154 KB / 17.2 KB | 17.3 KB / 2.7 KB more |
| Size with everything it needs, without the Unicode names | | 26.4 KB / 6.2 KB more than Python alone |
| `_pydecimal.py` (6,500 lines), warm | 40 ms | 44 ms, and 2 ms for the lowering |
| `typing.py` (3,900 lines), warm | 25 ms | 28 ms, and 1 ms |
| `inspect.py` (3,400 lines), warm | 25 ms | 28 ms, and 1 ms |

`preparseText("R.<x> = QQ[]; 2^3")` gives Python text: each form writes its replacement over its own place, everything
else stays as typed. A text that doesn't parse gets the part that single tokens decide (numbers, `^`, `x.0`, ranges), and
nothing is refused. It takes 57 ms for `_pydecimal.py`, parsing included.

The checks are tests of the repository, run from its top after compiling (about 6 s):

```sh
node --test dist/test/pyparse-sage.test.js dist/test/pyparse-sage-text.test.js
SAGE_SYNTAX_LIBRARY=/usr/lib/python3.14 node --test dist/test/pyparse-sage.test.js   # and a whole library, about 13 s
```

They compare about 3,500 printed answers of Sage 10.10 with our trees (`test/fixtures/pyparse-sage/`), and Python files
read by both parsers, which must give the same tree apart from numbers and `^`. An answer that differs has to be listed
in `differences.json`, with our meaning. Speed: `node dist/test/bench.js [--sage] FILE...`, in `pyparse/`.

## Bugs the corpora found

- **Null sequences:** C's `NULL` for an empty sequence had to become `[]`.
- **`constructor`:** a Python name was taken for a keyword through `Object.prototype` (`KEYWORDS["constructor"]`).
- **The NUL byte:** CPython counts the C string's terminating NUL when an error offset points just past a line.
- **`\N{...}`:** named escapes needed a Unicode name table.

## Not yet

- Type comments (`PyCF_TYPE_COMMENTS`), interactive and eval modes, and `feature_version`.
- Warnings: invalid escape sequences and numeric literals followed by keywords.
- The `-X` byte-offset quirks of non-UTF-8 source encodings.
- Performance work. The obvious candidates are allocating fewer closures in lookahead, decoding token text lazily, and specializing `expect` for keywords.
- Magma, in the same pegen notation.
