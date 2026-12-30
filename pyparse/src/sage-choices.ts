// Sage's syntax: what is Sagebrush's own choice, all in one place, so that each can be turned round.  Everything else
// follows Sage's manual or Sage 10.10's printed answers (design/sage-syntax-differences.md lists where we differ).

/** `x[1..3]`: Sage reads it as the call x(ellipsis_range(1, Ellipsis, 3)).  null: read it as Sage does. */
export const SUBSCRIPT_RANGE: string | null = "a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix";

/** `A \ b`: Python's own message, as in Sage 10.10 (null), or one of ours. */
export const BACKSLASH: string | null = null;

/** `[1..3, foo=2]`, `f(1..3, k=2)`: Sage hands any keyword to ellipsis_range or ellipsis_iter, which know only step
 *  (a TypeError when it runs).  `[1..3, **k]` is read: k can be {'step': 2}. */
export const RANGE_KEYWORD = "a range takes no keyword but step=, as in [1..3, step=2]";

/** `x.1_0`, `x.0e5`, `x.01` (x.00 is x.0). */
export const GENERATOR_NUMBER = "a generator's number is written in plain digits, as in x.0";

/** `R.<x> = f() + 1`: Sage gives the names to whatever bracket comes last, here Integer(1, names=...), a TypeError when
 *  it runs.  Read are the values that can have a _first_ngens then: usable in sage-actions.ts. */
export const GENS_VALUE = "the right side of 'R.<x> = ...' must be a name, a call or an index";

/** `R.<x> = f(QQ[])`, `R.<x> = QQ[][]`. */
export const EMPTY_BRACKETS = "empty brackets take the names of 'R.<x> = ...' only at its end";

/** `f(x) = x, 2`: symbolic_expression gets two arguments in Sage, a TypeError. */
export const FUNCTION_TUPLE = "write brackets around several values: f(x) = (..., ...)";

/** With implicit multiplication, `return x y`: a SyntaxError in Sage 10.10 too. */
export const IMPLICIT_REFUSED = "implicit multiplication does not reach a name right after a keyword: write '*'";

/** The keywords inside an expression, after which Sage 10.10 can make an implicit product: `a and x y`, `x if y else z w`,
 *  `if not x y:`.  It makes none there at other places (`not x y` alone, `if x y:`), and no page gives the rule: we make it
 *  after these words wherever they stand. */
const PRODUCT_AFTER = ["and", "or", "not", "in", "is", "if", "else", "from", "await"];

/** Whether a name after the word `before` (null: no word) can start an implicit product: after a keyword only behind
 *  those above, not in `return x y`. */
export function implicitAllowed(before: string | null, isKeyword: (word: string) => boolean): boolean {
  return before === null || !isKeyword(before) || PRODUCT_AFTER.includes(before);
}

/** `print x`: no product, so that Python's "Missing parentheses in call to 'print'" stays (as in Sage 10.10, where
 *  "x.print a" is no product either). */
export const NOT_A_FACTOR = ["print", "exec"];

/** The prompts of a pasted session, at a line's start.  "..." alone is Python's Ellipsis; "sage:" and "....:" alone
 *  are errors in Sage 10.10 too, ">>>" alone is not. */
export const PROMPT = /^[ \t]*(?:sage: |\.\.\.\.: |>>> |>>>(?=\r?\n|$)|\.\.\. )/;
