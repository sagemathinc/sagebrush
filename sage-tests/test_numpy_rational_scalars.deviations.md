# Sage's Rational beside one NumPy number, in `np.full` and in empty selections: where Sagebrush answers otherwise than Sage 10.10

Names of the NumPy numbers: `i8` = `np.int64(2)`, `i4` = `np.int32(3)`, `i1` = `np.int8(7)`, `u1` = `np.uint8(3)`, `u8` = `np.uint64(5)`, `f8` = `np.float64(1.5)`, `f4` = `np.float32(0.1)`, `c16` = `np.complex128(1+2j)`, `c8` = `np.complex64(2j)`, `b1` = `np.True_`, `i80` = `np.int64(0)`, `nan` = `np.float64('nan')`. `1/2`, `-7/3`, `4` stand for Rationals, `w` = `QQ(2^53+1)`, `b` = `QQ(2^63)`, `big` = `QQ(2^70)`. Each value with its type. Errors by class.

## A NumPy number on the left

The Rational is taken as the NumPy scalar its array of no dimensions holds (O2), a 64-bit integer exactly; an integer past int64 keeps its own operator. 9 of 984 rows differ.

**1. `%` with an integer past int64 (7 rows, by choice).** The element is Python's int, not Sage's Integer.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `i8 % big` | 2 Integer | 2 int |
| `i4 % big` | 3 Integer | 3 int |
| `i1 % big` | 7 Integer | 7 int |
| `u1 % big` | 3 Integer | 3 int |
| `u8 % big` | 5 Integer | 5 int |
| `b1 % big` | 1 Integer | 1 int |
| `i80 % big` | 0 Integer | 0 int |

**2. The last digit of a complex power (2 rows).**

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `c16 ** -7/3` | np.complex128(-0.12972567493363332-0.08101475895610762j) complex128 | np.complex128(-0.12972567493363335-0.08101475895610763j) complex128 |
| `c8 ** -7/3` | np.complex128(-0.1718412046248253+0.09921256574801249j) complex128 | np.complex128(-0.17184120462482533+0.09921256574801249j) complex128 |

The test rounds one more power, and there the name `round` differs: Sage's `round` of an `np.float64` is an element of `RDF`, here it stays an `np.float64` (`round(f4 ** z, 15)`, the same digits).

**3. `np.errstate` and complex division by zero (not reported yet).** Real numbers report their floating-point errors.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.complex128(1) / QQ(0)` under `np.errstate(all='raise')` | FloatingPointError | inf+nanj complex128 |

## A NumPy number on the right

**4. `np.bool` on the right of `+ - * / // % ** divmod`, and `np.float32` on the right of `divmod`, are refused with a TypeError where the Rational's own operator would give another number or type (by choice, O2).** Answered as in Sage are an integer past int64 with a bool, but for `%` and `divmod`, which Sage refuses; and `divmod` of 0, by 0, or by a float32 whose shortest decimal is its value (3.25, not 0.1: Sage reads the decimal, 1/10). With `np.False_` as with `b1`.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `1/2 divmod f4` | (5 Rational, 0 int) | TypeError |
| `-7/3 divmod f4` | (-70/3 Rational, 0 int) | TypeError |
| `4 divmod f4` | (40 Rational, 0 int) | TypeError |
| `w divmod f4` | (90071992547409930 Rational, 0 int) | TypeError |
| `1/2 + b1` | np.float64(1.5) float64 | TypeError |
| `1/2 - b1` | np.float64(-0.5) float64 | TypeError |
| `1/2 * b1` | np.float64(0.5) float64 | TypeError |
| `1/2 / b1` | np.float64(0.5) float64 | TypeError |
| `1/2 // b1` | np.float64(0.0) float64 | TypeError |
| `1/2 ** b1` | np.float64(0.5) float64 | TypeError |
| `-7/3 + b1` | np.float64(-1.3333333333333335) float64 | TypeError |
| `-7/3 - b1` | np.float64(-3.3333333333333335) float64 | TypeError |
| `-7/3 * b1` | np.float64(-2.3333333333333335) float64 | TypeError |
| `-7/3 / b1` | np.float64(-2.3333333333333335) float64 | TypeError |
| `-7/3 // b1` | np.float64(-3.0) float64 | TypeError |
| `-7/3 ** b1` | np.float64(-2.3333333333333335) float64 | TypeError |
| `4 + b1` | np.int64(5) int64 | TypeError |
| `4 - b1` | np.int64(3) int64 | TypeError |
| `4 * b1` | np.int64(4) int64 | TypeError |
| `4 / b1` | np.float64(4.0) float64 | TypeError |
| `4 // b1` | np.int64(4) int64 | TypeError |
| `4 ** b1` | np.int64(4) int64 | TypeError |
| `0 + b1` | np.int64(1) int64 | TypeError |
| `0 - b1` | np.int64(-1) int64 | TypeError |
| `0 * b1` | np.int64(0) int64 | TypeError |
| `0 / b1` | np.float64(0.0) float64 | TypeError |
| `0 // b1` | np.int64(0) int64 | TypeError |
| `0 ** b1` | np.int64(0) int64 | TypeError |
| `w + b1` | np.int64(9007199254740994) int64 | TypeError |
| `w - b1` | np.int64(9007199254740992) int64 | TypeError |
| `w * b1` | np.int64(9007199254740993) int64 | TypeError |
| `w / b1` | np.float64(9007199254740992.0) float64 | TypeError |
| `w // b1` | np.int64(9007199254740993) int64 | TypeError |
| `big divmod f4` | (11805916207174113034240 Rational, 0 int) | TypeError |

**5. Every other operation keeps the Rational's own operator (open: a task of its own).** Of the 928 rows with the numbers above 206 differ: 144 comparisons with a real number and 24 `==` and `!=` with a complex number, a NumPy bool in Sage and a Python bool here; 8 of `big` with `<`, `<=`, `>`, `>=` and a complex number; 27 `%` beside a NumPy integer; 3 last digits of a complex power. `%` beside a float32 with an integral value is a TypeError in Sage only.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `1/2 < f8` | np.True_ bool | True bool |
| `1/2 == c16` | np.False_ bool | False bool |
| `big > c16`, `big >= c16`, `big > c8`, `big >= c8` | np.True_ bool | TypeError |
| `big < c16`, `big <= c16`, `big < c8`, `big <= c8` | np.False_ bool | TypeError |
| `4 % i8` | 0 Integer | np.int64(0) int64 |
| `big % i8` | 0 Integer | OverflowError |
| `w % np.float32(2)` | TypeError | 1 int |
| `1/2 % np.float32(2)` | TypeError | ZeroDivisionError |

## `np.full`, stores and object arrays

**6. Bytes dtypes, `'S'`, `'S3'` and so on (not supported yet).** This NumPy has no arrays of bytes; `np.array`, `np.full`, `np.full_like` and stores refuse them, whatever the value.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.full(2, 1/2, dtype='S3')` | [b'0.5', b'0.5'], \|S3 | NotImplementedError |
| `np.zeros(0, dtype='S3').fill(1/2)` | ValueError | NotImplementedError |

**7. An integer past 2^53 that no double holds, stored into an int64 or uint64 array, or in a list for a text dtype (not supported yet).** The arrays here do not hold it; it is refused, never rounded.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.full(2, [w, 1], dtype='U')` | ['9', '1'], <U1 | NotImplementedError |
| `np.zeros(1, dtype=np.int64).fill(w)` | None, the array [9007199254740993] | NotImplementedError |
| `np.zeros(1, dtype=np.uint64).fill(QQ(2^65)/3)` | None, the array [12297829382473034410] | NotImplementedError |

**8. A Python int and Sage's Integer are one type here, so the elements of an object array that are one or the other cannot be told apart (by choice).** An int beside an integral Rational is divided exactly, as Sage divides an Integer: no value is rounded without a sign. Where the elements are Python's ints Sage gives a float. `obj` is the object array of Python's ints [1, 5], `ints` that of [2^53+1, 1, 5]. In every other operation the elements are Python's int where Sage has an Integer.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `obj / QQ(4)`, `np.divide(obj, QQ(4))` | [0.25, 1.25], float | [1/4, 5/4], Rational |
| `obj / w` | [1.1102230246251564e-16, 5.551115123125782e-16], float | [1/9007199254740993, 5/9007199254740993], Rational |
| `QQ(4) / obj` | [4.0, 0.8], float | [4, 4/5], Rational |
| `QQ(0) / obj` | [0.0, 0.0], float | [0, 0], Rational |
| `w / obj` | [9007199254740992.0, 1801439850948198.5], float | [9007199254740993, 9007199254740993/5], Rational |
| `obj ^ QQ(-1)` | [1.0, 0.2], float | [1, 1/5], Rational |
| `ints / QQ(1)` | [9007199254740992.0, 1.0, 5.0], float | [9007199254740993, 1, 5], Rational |
| `np.array(2^53+1, dtype=object) / QQ(1)` | 9007199254740992.0 float | 9007199254740993 Rational |
| `obj % b` | [1, 5], Integer | [1, 5], int |
| `np.array([1, 5], dtype=object) + QQ(1)` | [2, 6], Integer | [2, 6], int |
| `np.array([1, 5], dtype=object) % (1/2)` | TypeError | [0.0, 0.0], float |

**9. An integral Rational to the power of a Rational in an object array.** It is Python's int there: the value is the same.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `QQ(1) ^ np.array([1/3], dtype=object)` | [1], Rational | [1], int |
| `QQ(0) ^ np.array([1/3], dtype=object)` | [0], Rational | [0], int |
