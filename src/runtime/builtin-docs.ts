// Public CPython 3.14.10 __doc__ and __text_signature__ observations (no source introspection).
// Documentation: Copyright (c) 2001 Python Software Foundation; PSF License Agreement,
// see NOTICE.md and cdn/LICENSE-CPython.txt. The registration plumbing below is Sagebrush's own.
// The immutable recording and public help() checks are in test/builtin-help-cpython.json and
// test/builtin-help.test.ts. This is a bounded set of common functions, not a claim that every builtin is
// documented. Null signatures stay unknown: min/max and math.log have docs without a parsed signature.
const DOCUMENTATION: Record<string, readonly [string | null, string]> = {
  "builtins.abs": ["($module, x, /)", "Return the absolute value of the argument."],
  "builtins.all": ["($module, iterable, /)", "Return True if bool(x) is True for all values x in the iterable.\n\nIf the iterable is empty, return True."],
  "builtins.any": ["($module, iterable, /)", "Return True if bool(x) is True for any x in the iterable.\n\nIf the iterable is empty, return False."],
  "builtins.divmod": ["($module, x, y, /)", "Return the tuple (x//y, x%y).  Invariant: div*y + mod == x."],
  "builtins.len": ["($module, obj, /)", "Return the number of items in a container."],
  "builtins.max": [null, "max(iterable, *[, default=obj, key=func]) -> value\nmax(arg1, arg2, *args, *[, key=func]) -> value\n\nWith a single iterable argument, return its biggest item. The\ndefault keyword-only argument specifies an object to return if\nthe provided iterable is empty.\nWith two or more positional arguments, return the largest argument."],
  "builtins.min": [null, "min(iterable, *[, default=obj, key=func]) -> value\nmin(arg1, arg2, *args, *[, key=func]) -> value\n\nWith a single iterable argument, return its smallest item. The\ndefault keyword-only argument specifies an object to return if\nthe provided iterable is empty.\nWith two or more positional arguments, return the smallest argument."],
  "builtins.pow": ["($module, /, base, exp, mod=None)", "Equivalent to base**exp with 2 arguments or base**exp % mod with 3 arguments\n\nSome types, such as ints, are able to use a more efficient algorithm\nwhen invoked using the three argument form."],
  "builtins.round": ["($module, /, number, ndigits=None)", "Round a number to a given precision in decimal digits.\n\nThe return value is an integer if ndigits is omitted or None.\nOtherwise the return value has the same type as the number.  ndigits\nmay be negative."],
  "builtins.sorted": ["($module, iterable, /, *, key=None, reverse=False)", "Return a new list containing all items from the iterable in ascending order.\n\nA custom key function can be supplied to customize the sort order, and the\nreverse flag can be set to request the result in descending order."],
  "builtins.repr": ["($module, obj, /)", "Return the canonical string representation of the object.\n\nFor many object types, including most builtins, eval(repr(obj)) == obj."],
  "math.ceil": ["($module, x, /)", "Return the ceiling of x as an Integral.\n\nThis is the smallest integer >= x."],
  "math.cos": ["($module, x, /)", "Return the cosine of x (measured in radians)."],
  "math.exp": ["($module, x, /)", "Return e raised to the power of x."],
  "math.factorial": ["($module, n, /)", "Find n!."],
  "math.floor": ["($module, x, /)", "Return the floor of x as an Integral.\n\nThis is the largest integer <= x."],
  "math.frexp": ["($module, x, /)", "Return the mantissa and exponent of x, as pair (m, e).\n\nIf x is a finite nonzero number, then m is a float with\n0.5 <= abs(m) < 1.0 and an integer e is such that\nx == m * 2**e exactly.  Else, return (x, 0)."],
  "math.gcd": ["($module, /, *integers)", "Greatest Common Divisor."],
  "math.hypot": ["($module, /, *coordinates)", "Multidimensional Euclidean distance from the origin to a point.\n\nRoughly equivalent to:\n    sqrt(sum(x**2 for x in coordinates))\n\nFor a two dimensional point (x, y), gives the hypotenuse\nusing the Pythagorean theorem:  sqrt(x*x + y*y).\n\nFor example, the hypotenuse of a 3/4/5 right triangle is:\n\n    >>> hypot(3.0, 4.0)\n    5.0"],
  "math.isclose": ["($module, /, a, b, *, rel_tol=1e-09, abs_tol=0.0)", "Determine whether two floating-point numbers are close in value.\n\n  rel_tol\n    maximum difference for being considered \"close\", relative to the\n    magnitude of the input values\n  abs_tol\n    maximum difference for being considered \"close\", regardless of the\n    magnitude of the input values\n\nReturn True if a is close in value to b, and False otherwise.\n\nFor the values to be considered close, the difference between them\nmust be smaller than at least one of the tolerances.\n\n-inf, inf and NaN behave similarly to the IEEE 754 Standard.  That\nis, NaN is not close to anything, even itself.  inf and -inf are\nonly close to themselves."],
  "math.log": [null, "log(x, [base=math.e])\nReturn the logarithm of x to the given base.\n\nIf the base is not specified, returns the natural logarithm (base e) of x."],
  "math.prod": ["($module, iterable, /, *, start=1)", "Calculate the product of all the elements in the input iterable.\n\nThe default start value for the product is 1.\n\nWhen the iterable is empty, return the start value.  This function is\nintended specifically for use with numeric values and may reject\nnon-numeric types."],
  "math.sin": ["($module, x, /)", "Return the sine of x (measured in radians)."],
  "math.sqrt": ["($module, x, /)", "Return the square root of x."],
};

// Only the two public metadata attributes are installed, on the real registered callable. In particular,
// display metadata does not change argument binding, expose runtime slots, or materialize lazy module values.
export function documentBuiltin(f: any, module: string, name: string): void {
  const key = module + "." + name;
  if (!Object.hasOwn(DOCUMENTATION, key)) return;
  const [signature, doc] = DOCUMENTATION[key];
  f.__doc__ = doc;
  f.__text_signature__ = signature;
}
