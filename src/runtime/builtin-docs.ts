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

// (the text signatures alone of the other functions of builtins, math, cmath and _operator that have one in CPython
// 3.14.10, by signature: "signature", its functions; what inspect.signature(operator.add) reads. A name the runtime
// doesn't have is not asked for)
const SIGNATURES: Record<string, [string, string][]> = {
  builtins: [
    ["($module, /, name, globals=None, locals=None, fromlist=(),\n           level=0)", "__import__"],
    ["($module, async_iterable, /)", "aiter"],
    ["($module, aiterator, default=<unrepresentable>, /)", "anext"],
    ["($module, obj, /)", "ascii callable hash id"],
    ["($module, number, /)", "bin hex oct"],
    ["($module, /, *args, **kws)", "breakpoint"],
    ["($module, i, /)", "chr"],
    ["($module, /, source, filename, mode, flags=0,\n        dont_inherit=False, optimize=-1, *, _feature_version=-1)", "compile"],
    ["($module, obj, name, /)", "delattr hasattr"],
    ["($module, source, /, globals=None, locals=None)", "eval"],
    ["($module, source, /, globals=None, locals=None, *, closure=None)", "exec"],
    ["($module, value, format_spec='', /)", "format"],
    ["($module, /)", "globals locals"],
    ["($module, prompt='', /)", "input"],
    ["($module, obj, class_or_tuple, /)", "isinstance"],
    ["($module, cls, class_or_tuple, /)", "issubclass"],
    ["($module, character, /)", "ord"],
    ["($module, /, *args, sep=' ', end='\\n', file=None, flush=False)", "print"],
    ["($module, obj, name, value, /)", "setattr"],
    ["($module, iterable, /, start=0)", "sum"],
  ],
  math: [
    ["($module, x, /)", "acos acosh asin asinh atan atanh cbrt cosh degrees erf erfc exp2 expm1 fabs gamma isfinite isinf isnan lgamma log10 log1p log2 modf radians sinh tan tanh trunc ulp"],
    ["($module, y, x, /)", "atan2"],
    ["($module, n, k, /)", "comb"],
    ["($module, x, y, /)", "copysign fmod pow remainder"],
    ["($module, p, q, /)", "dist sumprod"],
    ["($module, x, y, z, /)", "fma"],
    ["($module, seq, /)", "fsum"],
    ["($module, n, /)", "isqrt"],
    ["($module, /, *integers)", "lcm"],
    ["($module, x, i, /)", "ldexp"],
    ["($module, x, y, /, *, steps=None)", "nextafter"],
    ["($module, n, k=None, /)", "perm"],
  ],
  cmath: [
    ["($module, z, /)", "acos acosh asin asinh atan atanh cos cosh exp isfinite isinf isnan log10 phase polar sin sinh sqrt tan tanh"],
    ["($module, /, a, b, *, rel_tol=1e-09, abs_tol=0.0)", "isclose"],
    ["($module, z, base=<unrepresentable>, /)", "log"],
    ["($module, r, phi, /)", "rect"],
  ],
  _operator: [
    ["($module, a, /)", "abs index inv invert is_none is_not_none neg not_ pos truth"],
    ["($module, a, b, /)", "add and_ concat contains countOf delitem eq floordiv ge getitem gt iadd iand iconcat ifloordiv ilshift imatmul imod imul indexOf ior ipow irshift is_ is_not isub itruediv ixor le lshift lt matmul mod mul ne or_ pow rshift sub truediv xor"],
    ["($module, obj, /, *args, **kwargs)", "call"],
    ["($module, obj, default=0, /)", "length_hint"],
    ["($module, a, b, c, /)", "setitem"],
  ],
};
let signatures: Map<string, string> | null = null;
export function builtinSignature(module: unknown, name: unknown): string | null {
  if (typeof module !== "string" || !Object.hasOwn(SIGNATURES, module)) return null;
  signatures ??= new Map(Object.entries(SIGNATURES).flatMap(([m, rows]) => rows.flatMap(([sig, names]) => names.split(" ").map((n): [string, string] => [m + "." + n, sig]))));
  return signatures.get(module + "." + String(name)) ?? null;
}
