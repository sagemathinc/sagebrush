# Where our Sage syntax differs from Sage 10.10

Sage's side is what Sage 10.10 prints or answers, asked through `sage-out`; the 1,789 answers are in `test/fixtures/pyparse-sage/answers.json`. The tables of the first part are printed from `differences.json` beside it, and `test/pyparse-sage.test.ts` fails when an answer differs and is not listed, or is listed and no longer differs. `⏎` is a line's end. Where both sides refuse, the message and its place may differ and are not listed: ours always point into the typed text.

"Our choice" marks what no page and no answer of Sage's asks for. The refusals among them, with their messages, are in `pyparse/src/sage-choices.ts`; three can be turned round there by changing one line: `SUBSCRIPT_RANGE`, `BACKSLASH` and `implicitAllowed`. The others need a rule in `pyparse/gen/sage.gram` or `pyparse/src/lexer.ts` as well.

To print the tables again: `node dist/test/sage-table.js`, in `pyparse/`.

## Text

### A range as an index (our choice)
In Sage this calls x, so for a list it fails with "'list' object is not callable". Turned round by SUBSCRIPT_RANGE.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `x[1..3]` | `x(ellipsis_range(Integer(1),Ellipsis,Integer(3)))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |
| `a[1..2]` | `a(ellipsis_range(Integer(1),Ellipsis,Integer(2)))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |
| `a.b[1..2]` | `a.b(ellipsis_range(Integer(1),Ellipsis,Integer(2)))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |
| `x[1..3,2]` | `x(ellipsis_range(Integer(1),Ellipsis,Integer(3),Integer(2)))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |
| `x[1,2..3]` | `x(ellipsis_range(Integer(1),Integer(2),Ellipsis,Integer(3)))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |
| `R.<x> = QQ[1..3]` | `R = QQ(ellipsis_range(Integer(1),Ellipsis,Integer(3)), names=('x',)); (x,) = R._first_ngens(1)` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |
| `x[1..3, step=2]` | `x(ellipsis_range(Integer(1),Ellipsis,Integer(3), step=Integer(2)))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |

### The value of R.<x> = v (our choice)
Sage puts the names into whatever bracket comes last, or nowhere. We take a name, an attribute, a call or an index.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `K.<a> = f() + 1` | `K = f() + Integer(1, names=('a',)); (a,) = K._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `K.<a> = f(b) if c else d(e)` | `K = f(b) if c else d(e, names=('a',)); (a,) = K._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `K.<a> = -f(1)` | `K = -f(Integer(1), names=('a',)); (a,) = K._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `K.<a> = await f(1)` | `K = await f(Integer(1), names=('a',)); (a,) = K._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = "s"` | `R = "s"; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = 5` | `R = Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = [1]` | `R = [Integer(1)]; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = {}` | `R = {}; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = a, b[]` | `R = a, b['x']; (x,) = R._first_ngens(1)` | refused: empty brackets take the names of 'R.<x> = ...' only at its end |
| `R.<x> = QQ[[],[]]` | `R = QQ[[],['x']]; (x,) = R._first_ngens(1)` | `R = QQ[[], []]; (x,) = R._first_ngens(1)` |
| `R.<x> = QQ[x,[]]` | `R = QQ[x,['x']]; (x,) = R._first_ngens(1)` | `R = QQ[x, []]; (x,) = R._first_ngens(1)` |

### Several values after f(x) = (our choice)
Two values are a TypeError in Sage when it runs; with one value and a comma, Sage's text is an ordinary call. Round brackets around the values work in both.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f(x) = x, 2` | `__tmp__=var("x"); f = symbolic_expression(x, Integer(2)).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = x,` | `__tmp__=var("x"); f = symbolic_expression(x,).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = x if y else z, 2` | `__tmp__=var("x"); f = symbolic_expression(x if y else z, Integer(2)).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = *x` | `__tmp__=var("x"); f = symbolic_expression(*x).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |

### Implicit multiplication after a keyword (our choice)
Sage makes a product after some keywords at some places and not at others, and no page gives the rule. We never make one directly after a keyword. Turned round by implicitAllowed.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `x y in z w` | `x*y in z*w` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |
| `a and x y` | `a and x*y` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |
| `a or x y` | `a or x*y` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |
| `a if x y else z` | `a if x*y else z` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |
| `a if x else y z` | `a if x else y*z` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |
| `a is x y` | `a is x*y` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |
| `a in x y` | `a in x*y` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |
| `[a for a in b c]` | `[a for a in b*c]` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |
| `[a for a in b if c d]` | `[a for a in b if c*d]` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |
| `if not x y: pass` | `if not x*y: pass` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |
| `x if y else z w` | `x if y else z*w` | refused: implicit multiplication does not reach a name right after a keyword: write '*' |

### Implicit multiplication with an f-string (our choice)
No product with a string in Sage either; only the f makes the difference.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `x f"s"` | `x*f"s"` | refused: invalid syntax |

### A number before a keyword (our choice)
The digits stay a Python int in Sage. We make them Sage's Integer, as everywhere.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `1if x else 2` | `1if x else Integer(2)` | `Integer(1) if x else Integer(2)` |
| `1or 2` | `1or Integer(2)` | `Integer(1) or Integer(2)` |
| `5in L` | `5in L` | `Integer(5) in L` |
| `2if x else 3` | `2if*x else Integer(3)` | `Integer(2) if x else Integer(3)` |
| `2if x else 3` | `2if x else Integer(3)` | `Integer(2) if x else Integer(3)` |

### A keyword before .5 (our choice)
Sage reads a generator, which is an error. We read the number.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `1 if 0 else.5` | `Integer(1) if Integer(0) else.gen(5)` | `Integer(1) if Integer(0) else RealNumber('.5')` |
| `x if y else.0` | `x if y else.gen(0)` | `x if y else RealNumber('.0')` |
| `return.5` | `return.gen(5)` | `return RealNumber('.5')` |
| `not.5` | `not.gen(5)` | `not RealNumber('.5')` |
| `if.5:pass` | `if.gen(5):pass` | `if RealNumber('.5'): pass` |

### Numbers in match patterns (our choice)
Sage's text is a class pattern. We keep Python's meaning, a number.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `match x: ⏎   case 1: pass` | `match x: ⏎   case Integer(1): pass` | `match x: ⏎   case 1: pass` |
| `match x: ⏎   case 1: pass` | `match*x: ⏎   case*Integer(1): pass` | `match x: ⏎   case 1: pass` |
| `match x: ⏎   case -1.5: pass` | `match x: ⏎   case -RealNumber('1.5'): pass` | `match x: ⏎   case -1.5: pass` |

### A statement after a colon (our choice)
Sage leaves the form unchanged there, so it is a SyntaxError. It is a statement like any other here.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `if 1: K.<x> = QQ[]` | `if Integer(1): K.<x> = QQ[]` | `if Integer(1): ⏎   K = QQ['x']; (x,) = K._first_ngens(1)` |
| `for i in L: K.<x> = QQ[]` | `for i in L: K.<x> = QQ[]` | `for i in L: ⏎   K = QQ['x']; (x,) = K._first_ngens(1)` |
| `if 1: f(x) = x` | `if Integer(1): f(x) = x` | `if Integer(1): ⏎   var("x"); f = symbolic_expression(x).function(x)` |
| `for x in y: f(x) = x` | `for x in y: f(x) = x` | `for x in y: ⏎   var("x"); f = symbolic_expression(x).function(x)` |

### Python's own numbers followed by a dot (our choice)
A SyntaxError in Sage.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `1r.real` | `1.real` | `(1).real` |

### Generators of numbers and constants (our choice)
Sage writes a call of gen; for a real number that is an AttributeError when it runs. 5r.0 is Python's 5.0 there.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `1.0.0` | `RealNumber('1.0').gen(0)` | refused: invalid syntax |
| `5.0.0` | `RealNumber('5.0').gen(0)` | refused: invalid syntax |
| `0x1.5` | `Integer(0x1).gen(5)` | refused: invalid syntax |
| `5r.0` | `5.0` | refused: invalid syntax |
| `None.0` | `None.gen(0)` | refused: invalid syntax |
| `True.0` | `True.gen(0)` | refused: invalid syntax |

### A generator's number (our choice)
We take plain decimal digits directly after the dot, with or without r or l, and refuse the rest. x.0.1 is a generator of a generator, where Sage's text is a SyntaxError.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `x.00` | `x.gen(00)` | refused: a generator's number is written in plain digits, as in x.0 |
| `A.00r` | `A.gen(00)` | refused: a generator's number is written in plain digits, as in x.0 |
| `x. 0` | `x. Integer(0)` | refused: invalid syntax |
| `x.0.1` | `x.gen(0).1` | `x.gen(0).gen(1)` |
| `G.0.1.2` | `G.gen(0).1.2` | `G.gen(0).gen(1).gen(2)` |
| `x.0.1.2` | `x.gen(0).1.2` | `x.gen(0).gen(1).gen(2)` |
| `R.1.5` | `R.gen(1).5` | `R.gen(1).gen(5)` |
| `x.1.5` | `x.gen(1).5` | `x.gen(1).gen(5)` |
| `A.0r.1` | `A.gen(0).1` | `A.gen(0).gen(1)` |
| `A.0r.1r` | `A.gen(0).1` | `A.gen(0).gen(1)` |

### Ranges with *a, another keyword than step, := or two pairs of dots (our choice)
Another keyword is a TypeError in Sage when it runs. Of the rest, Sage's text hands it on as it is; no page we have says what they should mean.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `[*a..b]` | `(ellipsis_range(*a,Ellipsis,b))` | refused: invalid syntax |
| `[1..3,*a]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),*a))` | refused: invalid syntax |
| `f(1..3, k=2)` | `f(ellipsis_iter(Integer(1),Ellipsis,Integer(3), k=Integer(2)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `f(*a, 1..3)` | `f(ellipsis_iter(*a, Integer(1),Ellipsis,Integer(3)))` | refused: invalid syntax |
| `[a:=1..3]` | `(ellipsis_range(a:=Integer(1),Ellipsis,Integer(3)))` | refused: invalid syntax |
| `[1.. ..5]` | `(ellipsis_range(Integer(1),Ellipsis,Ellipsis,Integer(5)))` | refused: invalid syntax |
| `[1..3, foo=2]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3), foo=Integer(2)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `f(1..3, step=2, k=1)` | `f(ellipsis_iter(Integer(1),Ellipsis,Integer(3), step=Integer(2), k=Integer(1)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `class A(1..3): pass` | `class A(ellipsis_iter(Integer(1),Ellipsis,Integer(3))): pass` | refused: invalid syntax |

### Numbers that Sage reads as two things
Sage's text is a name such as _7, a product with a name such as b1, or an int without digits. We give Python's error, or the number typed.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `0_7` | `Integer(_7)` | refused: leading zeros in decimal integer literals are not permitted; use an 0o prefix for octal integers |
| `00_1` | `Integer(_1)` | refused: leading zeros in decimal integer literals are not permitted; use an 0o prefix for octal integers |
| `00` | `Integer()` | `Integer(0)` |
| `0_0` | `Integer(_0)` | `Integer(0)` |
| `0b1x` | `Integer(0)*b1x` | refused: invalid binary literal |
| `0b12` | `Integer(0)*b12` | refused: invalid digit '2' in binary literal |
| `1__0` | `Integer(1)*__0` | refused: invalid decimal literal |
| `0b1 x` | `Integer(0)*b1*x` | `Integer(0b1)*x` |
| `0o7 x` | `Integer(0)*o7*x` | `Integer(0o7)*x` |

### Hexadecimal and binary numbers with j (our choice)
Sage makes ComplexNumber(0, '0x1'). Python refuses the form, and we follow Python.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `0x1j` | `ComplexNumber(0, '0x1')` | refused: invalid hexadecimal literal |
| `0b1j` | `ComplexNumber(0, '0b1')` | refused: invalid binary literal |

### Names in odd places
Sage's text is broken, or names no variable.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `K.<x.y> = QQ[]` | `K = QQ['x.y']; (x.y,) = K._first_ngens(1)` | refused: invalid syntax |
| `R.<x...> = QQ[]` | `R = QQ['xEllipsis']; (xEllipsis,) = R._first_ngens(1)` | refused: invalid syntax |
| `f(*x) = x` | `__tmp__=var("*x"); f = symbolic_expression(x).function(*x)` | refused: cannot assign to function call here. Maybe you meant '==' instead of '='? |
| `f(x) = y = 2` | `__tmp__=var("x"); f = symbolic_expression(y = Integer(2)).function(x)` | refused: invalid syntax |
| `f(x) = ` | `__tmp__=var("x"); f = symbolic_expression( ).function(x)` | refused: invalid syntax |
| `f(x) = y := 2` | `__tmp__=var("x"); f = symbolic_expression(y := Integer(2)).function(x)` | refused: invalid syntax |

### names= or step= given twice
The same error as Python's for Sage's text, but in what was typed, and already from the parser.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `R.<x> = f(names='q')` | `R = f(names='q', names=('x',)); (x,) = R._first_ngens(1)` | refused: keyword argument repeated: names |
| `[1..3, step=2, step=3]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3), step=Integer(2), step=Integer(3)))` | refused: keyword argument repeated: step |

### Forms that Sage breaks
Sage's text is a SyntaxError or means something else; the meaning is clear.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `R.<x> = PolynomialRing(QQ,)` | `R = PolynomialRing(QQ,, names=('x',)); (x,) = R._first_ngens(1)` | `R = PolynomialRing(QQ, names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = f(1,)` | `R = f(Integer(1),, names=('x',)); (x,) = R._first_ngens(1)` | `R = f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = f(a for a in b)` | `R = f(a for a in b, names=('x',)); (x,) = R._first_ngens(1)` | `R = f((a for a in b), names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = f(i for i in y)` | `R = f(i for i in y, names=('x',)); (x,) = R._first_ngens(1)` | `R = f((i for i in y), names=('x',)); (x,) = R._first_ngens(1)` |
| `from ... import x` | `from Ellipsis import x` | `from ... import x` |

### soft keywords (our choice)
With implicit multiplication Sage makes a product of the words match, case and type. We read Python's statements first.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `type x = y` | `type*x = y` | `type x = y` |

### A trailing comma in f(x,) = ...
The same variables: Sage calls var("x,").

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f(x,) = x` | `__tmp__=var("x,"); f = symbolic_expression(x).function(x,)` | `var("x"); f = symbolic_expression(x).function(x)` |
| `f(x, ⏎ )=x` | `__tmp__=var("x,"); f = symbolic_expression(x).function(x,)` | `var("x"); f = symbolic_expression(x).function(x)` |

### f"{x=}"
Sage shows its rewritten text before the =, we show what was typed.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f'{x^2=}'` | `f'{x**Integer(2)=}'` | `f'x^2={x**Integer(2)!r}'` |
| `f'{1=}'` | `f'{Integer(1)=}'` | `f'1={Integer(1)!r}'` |

### Real numbers in an f-string inside an f-string
The same value: Sage avoids the quotes with str().join(map(chr, ...)).

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f'{f"{1.5}"}'` | `f'{f"{RealNumber(str().join(map(chr, [49, 46, 53])))}"}'` | `f'{f"{RealNumber('1.5')}"}'` |

### time x = 1
Belongs to the cell splitter, not to the grammar.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `time x = 1` | `__time__ = cputime(); __wall__ = walltime(); x = Integer(1); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | refused: invalid syntax |

## When it runs, in cells, and in messages

| Input | Sage 10.10 answers | Here | |
|---|---|---|---|
| `A \ b` | SyntaxError: unexpected character after line continuation character | the same | our choice to keep it |
| `f(x) = x`, then `"__tmp__" in globals()` | `True` | `__tmp__` is not bound | our choice |
| a cell with `sage: 2+2` on a line inside `"""..."""` | the prompt is taken out of the string | the string stays as typed | our choice |
| `sage: "a\ ⏎ sage: b"` | `'ab'` | `'asage: b'` | our choice, the same rule |
| `>>> >>> 5` | SyntaxError | 5: prompts repeat in any order | our choice |
| `>>> sage: 5` | nothing is shown | 5 | our choice |
| `sage:  5` and `  5` (blanks before the first word) | 5 | IndentationError from the parser alone | the cell splitter has to take the blanks off (step 4) |
| `x.0 = 5` | cannot assign to function call here. ... | cannot assign to generator here. ... | our words |
| `1 = 2` | ValueError: The name "1" is not a valid Python identifier. | SyntaxError: cannot assign to literal here. ... | Python's words for the typed text |
| `del 5` | cannot delete function call | cannot delete literal | the same |
| `f(3) + 2^` and every other SyntaxError | line and columns of the rewritten text | of the typed text | the purpose of this work |
