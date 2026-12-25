# Sage's Rational beside one NumPy number, in `np.full` and in empty selections: where Sagebrush answers otherwise than Sage 10.10

Names of the NumPy numbers: `i8` = `np.int64(2)`, `i4` = `np.int32(3)`, `i1` = `np.int8(7)`, `u1` = `np.uint8(3)`, `u8` = `np.uint64(5)`, `f8` = `np.float64(1.5)`, `f4` = `np.float32(0.1)`, `c16` = `np.complex128(1+2j)`, `c8` = `np.complex64(2j)`, `b1` = `np.True_`, `i80` = `np.int64(0)`, `nan` = `np.float64('nan')`. `1/2`, `-7/3`, `4` stand for Rationals, `w` = `QQ(2^53+1)`, `b` = `QQ(2^63)`, `big` = `QQ(2^70)`. Each value with its type. Errors by class.

## A NumPy number on the left

It is taken as NumPy's array of no dimensions, the rule for arrays (O2). 87 of 984 rows differ.

**1. An int64 value past 2^53 that no double holds (78 rows, not supported yet).** The arrays here do not hold it; it is refused, never rounded.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `i8 + w` | np.int64(9007199254740995) int64 | NotImplementedError |
| `i8 - w` | np.int64(-9007199254740991) int64 | NotImplementedError |
| `i8 * w` | np.int64(18014398509481986) int64 | NotImplementedError |
| `i8 / w` | np.float64(2.220446049250313e-16) float64 | NotImplementedError |
| `i8 // w` | np.int64(0) int64 | NotImplementedError |
| `i8 % w` | np.int64(2) int64 | NotImplementedError |
| `i8 divmod w` | (np.int64(0) int64, np.int64(2) int64) | NotImplementedError |
| `i4 + w` | np.int64(9007199254740996) int64 | NotImplementedError |
| `i4 - w` | np.int64(-9007199254740990) int64 | NotImplementedError |
| `i4 * w` | np.int64(27021597764222979) int64 | NotImplementedError |
| `i4 / w` | np.float64(3.3306690738754696e-16) float64 | NotImplementedError |
| `i4 // w` | np.int64(0) int64 | NotImplementedError |
| `i4 % w` | np.int64(3) int64 | NotImplementedError |
| `i4 divmod w` | (np.int64(0) int64, np.int64(3) int64) | NotImplementedError |
| `i1 + w` | np.int64(9007199254741000) int64 | NotImplementedError |
| `i1 - w` | np.int64(-9007199254740986) int64 | NotImplementedError |
| `i1 * w` | np.int64(63050394783186951) int64 | NotImplementedError |
| `i1 / w` | np.float64(7.771561172376096e-16) float64 | NotImplementedError |
| `i1 // w` | np.int64(0) int64 | NotImplementedError |
| `i1 % w` | np.int64(7) int64 | NotImplementedError |
| `i1 divmod w` | (np.int64(0) int64, np.int64(7) int64) | NotImplementedError |
| `u1 + w` | np.int64(9007199254740996) int64 | NotImplementedError |
| `u1 - w` | np.int64(-9007199254740990) int64 | NotImplementedError |
| `u1 * w` | np.int64(27021597764222979) int64 | NotImplementedError |
| `u1 / w` | np.float64(3.3306690738754696e-16) float64 | NotImplementedError |
| `u1 // w` | np.int64(0) int64 | NotImplementedError |
| `u1 % w` | np.int64(3) int64 | NotImplementedError |
| `u1 divmod w` | (np.int64(0) int64, np.int64(3) int64) | NotImplementedError |
| `u8 + w` | np.float64(9007199254740996.0) float64 | NotImplementedError |
| `u8 - w` | np.float64(-9007199254740987.0) float64 | NotImplementedError |
| `u8 * w` | np.float64(4.503599627370496e+16) float64 | NotImplementedError |
| `u8 / w` | np.float64(5.551115123125783e-16) float64 | NotImplementedError |
| `u8 // w` | np.float64(0.0) float64 | NotImplementedError |
| `u8 % w` | np.float64(5.0) float64 | NotImplementedError |
| `u8 divmod w` | (np.float64(0.0) float64, np.float64(5.0) float64) | NotImplementedError |
| `f8 + w` | np.float64(9007199254740994.0) float64 | NotImplementedError |
| `f8 - w` | np.float64(-9007199254740990.0) float64 | NotImplementedError |
| `f8 * w` | np.float64(1.3510798882111488e+16) float64 | NotImplementedError |
| `f8 / w` | np.float64(1.6653345369377348e-16) float64 | NotImplementedError |
| `f8 // w` | np.float64(0.0) float64 | NotImplementedError |
| `f8 % w` | np.float64(1.5) float64 | NotImplementedError |
| `f8 divmod w` | (np.float64(0.0) float64, np.float64(1.5) float64) | NotImplementedError |
| `f4 + w` | np.float64(9007199254740992.0) float64 | NotImplementedError |
| `f4 - w` | np.float64(-9007199254740992.0) float64 | NotImplementedError |
| `f4 * w` | np.float64(900719938895872.0) float64 | NotImplementedError |
| `f4 / w` | np.float64(1.1102230411687688e-17) float64 | NotImplementedError |
| `f4 // w` | np.float64(0.0) float64 | NotImplementedError |
| `f4 % w` | np.float64(0.10000000149011612) float64 | NotImplementedError |
| `f4 divmod w` | (np.float64(0.0) float64, np.float64(0.10000000149011612) float64) | NotImplementedError |
| `c16 + w` | np.complex128(9007199254740992+2j) complex128 | NotImplementedError |
| `c16 - w` | np.complex128(-9007199254740991+2j) complex128 | NotImplementedError |
| `c16 * w` | np.complex128(9007199254740992+1.8014398509481984e+16j) complex128 | NotImplementedError |
| `c16 / w` | np.complex128(1.1102230246251565e-16+2.220446049250313e-16j) complex128 | NotImplementedError |
| `c8 + w` | np.complex128(9007199254740992+2j) complex128 | NotImplementedError |
| `c8 - w` | np.complex128(-9007199254740992+2j) complex128 | NotImplementedError |
| `c8 * w` | np.complex128(1.8014398509481984e+16j) complex128 | NotImplementedError |
| `c8 / w` | np.complex128(2.220446049250313e-16j) complex128 | NotImplementedError |
| `b1 + w` | np.int64(9007199254740994) int64 | NotImplementedError |
| `b1 - w` | np.int64(-9007199254740992) int64 | NotImplementedError |
| `b1 * w` | np.int64(9007199254740993) int64 | NotImplementedError |
| `b1 / w` | np.float64(1.1102230246251565e-16) float64 | NotImplementedError |
| `b1 // w` | np.int64(0) int64 | NotImplementedError |
| `b1 % w` | np.int64(1) int64 | NotImplementedError |
| `b1 divmod w` | (np.int64(0) int64, np.int64(1) int64) | NotImplementedError |
| `i80 + w` | np.int64(9007199254740993) int64 | NotImplementedError |
| `i80 - w` | np.int64(-9007199254740993) int64 | NotImplementedError |
| `i80 * w` | np.int64(0) int64 | NotImplementedError |
| `i80 / w` | np.float64(0.0) float64 | NotImplementedError |
| `i80 // w` | np.int64(0) int64 | NotImplementedError |
| `i80 % w` | np.int64(0) int64 | NotImplementedError |
| `i80 divmod w` | (np.int64(0) int64, np.int64(0) int64) | NotImplementedError |
| `nan + w` | np.float64(nan) float64 | NotImplementedError |
| `nan - w` | np.float64(nan) float64 | NotImplementedError |
| `nan * w` | np.float64(nan) float64 | NotImplementedError |
| `nan / w` | np.float64(nan) float64 | NotImplementedError |
| `nan // w` | np.float64(nan) float64 | NotImplementedError |
| `nan % w` | np.float64(nan) float64 | NotImplementedError |
| `nan divmod w` | (np.float64(nan) float64, np.float64(nan) float64) | NotImplementedError |

**2. `%` with an integer past int64 (7 rows, by choice).** The element is Python's int, not Sage's Integer.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `i8 % big` | 2 Integer | 2 int |
| `i4 % big` | 3 Integer | 3 int |
| `i1 % big` | 7 Integer | 7 int |
| `u1 % big` | 3 Integer | 3 int |
| `u8 % big` | 5 Integer | 5 int |
| `b1 % big` | 1 Integer | 1 int |
| `i80 % big` | 0 Integer | 0 int |

**3. The last digit of a complex power (2 rows).**

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `c16 ** -7/3` | np.complex128(-0.12972567493363332-0.08101475895610762j) complex128 | np.complex128(-0.12972567493363335-0.08101475895610763j) complex128 |
| `c8 ** -7/3` | np.complex128(-0.1718412046248253+0.09921256574801249j) complex128 | np.complex128(-0.17184120462482533+0.09921256574801249j) complex128 |

## A NumPy number on the right

**4. `np.bool` on the right of `+ - * / // % ** divmod`, and `np.float32` on the right of `divmod`, are refused with a TypeError (52 rows, by choice, O2).** In 12 of them Sage refuses too.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `1/2 divmod f4` | (5 Rational, 0 int) | TypeError |
| `-7/3 divmod f4` | (-70/3 Rational, 0 int) | TypeError |
| `4 divmod f4` | (40 Rational, 0 int) | TypeError |
| `0 divmod f4` | (0 Rational, 0 int) | TypeError |
| `w divmod f4` | (90071992547409930 Rational, 0 int) | TypeError |
| `big divmod f4` | (11805916207174113034240 Rational, 0 int) | TypeError |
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
| `big + b1` | 1180591620717411303425 Rational | TypeError |
| `big - b1` | 1180591620717411303423 Rational | TypeError |
| `big * b1` | 1180591620717411303424 Rational | TypeError |
| `big / b1` | 1180591620717411303424 Rational | TypeError |
| `big // b1` | 1180591620717411303424 Rational | TypeError |

**5. Every other operation keeps the Rational's own operator (174 of 928 rows differ, open: a task of its own).** 144 are comparisons with a real NumPy number, a NumPy bool in Sage and a Python bool here; 27 are `%` beside a NumPy integer, a Sage Integer there, NumPy's integer or an OverflowError here; 3 are the last digit of a complex power. (72 comparisons with a complex number are answered by the NumPy number, as in Sage.)

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `4 % i8` | 0 Integer | np.int64(0) int64 |
| `big % i8` | 0 Integer | OverflowError |

## `np.full`, stores and object arrays

**6. Bytes dtypes, `'S'`, `'S3'` and so on (not supported yet).** This NumPy has no arrays of bytes; `np.array`, `np.full`, `np.full_like` and stores refuse them, whatever the value.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.full(2, 1/2, dtype='S3')` | [b'0.5', b'0.5'], \|S3 | NotImplementedError |

**7. A list with an integer past 2^53 that no double holds, into a text dtype (not supported yet).** The list is first an int64 array, as in group 1.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.full(2, [w, 1], dtype='U')` | ['9', '1'], <U1 | NotImplementedError |

**8. `s % a` with an object array on the right (by choice).** Both sides are treated alike, as for other arrays.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `QQ(4) % np.array([1, 5], dtype=object)` | TypeError | [0, 4], object |

**9. `a % b` with an object array and an integer past int64 (by choice).** The elements are Python's int, not Sage's Integer, as in group 2.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.array([1, 5], dtype=object) % b` | [1, 5], object, elements Integer | [1, 5], object, elements int |
