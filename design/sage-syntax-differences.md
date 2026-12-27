# Where our Sage syntax differs from Sage 10.10

Sage's side is what Sage 10.10 prints or answers, asked through `sage-out`; the 3,517 answers are in `test/fixtures/pyparse-sage/answers.json`. The tables of the first part are printed from `differences.json` beside it, and `test/pyparse-sage.test.ts` fails when an answer differs and is not listed, or is listed and no longer differs. `⏎` is a line's end. Where both sides refuse, the message and its place may differ and are not listed: ours always point into the typed text.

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
| `x[1.. ⏎   20, step=3]` | `x(ellipsis_range(Integer(1),Ellipsis, ⏎   Integer(20), step=Integer(3)))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |
| `2 [1..3]` | `Integer(2) (ellipsis_range(Integer(1),Ellipsis,Integer(3)))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |
| `[1..3][1..2]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3)))(ellipsis_range(Integer(1),Ellipsis,Integer(2)))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |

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
| `R.<x>, phi = S, T` | `R, phi  = S, T; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = 2x` | `R = Integer(2)*x; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = a = 5` | `R = a = Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x>, phi = S, 3` | `R, phi  = S, Integer(3, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x>, phi = yield` | `R, phi  = yield; (x,) = R._first_ngens(1)` | refused: invalid syntax |
| `R.<x> = yield` | `R = yield; (x,) = R._first_ngens(1)` | refused: invalid syntax |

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
No product with a plain string in Sage either; only the letter before it (f, t) makes the difference.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `x f"s"` | `x*f"s"` | refused: invalid syntax |
| `2f"{2^3}"` | `Integer(2)*f"{Integer(2)**Integer(3)}"` | refused: invalid syntax |
| `[1..3] f"a"` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3)))*f"a"` | refused: invalid syntax |

### Implicit multiplication with ... (our choice)
Sage makes a product with Ellipsis. "..." is no factor here.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `x ...` | `x*Ellipsis` | refused: invalid syntax |
| `[x ...]` | `[x*Ellipsis]` | refused: invalid syntax. Perhaps you forgot a comma? |
| `(x) ...` | `(x)*Ellipsis` | refused: invalid syntax |
| `2 ...` | `Integer(2)*Ellipsis` | refused: invalid syntax |
| `[1 ...]` | `[Integer(1)*Ellipsis]` | refused: invalid syntax. Perhaps you forgot a comma? |
| `[1...3]` | `[Integer(1)*Ellipsis3]` | refused: invalid syntax. Perhaps you forgot a comma? |

### A number before a keyword (our choice)
The digits stay a Python int in Sage, or its text is broken. We make them Sage's Integer, as everywhere, and with implicit multiplication the word stays a keyword.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `1if x else 2` | `1if x else Integer(2)` | `Integer(1) if x else Integer(2)` |
| `1or 2` | `1or Integer(2)` | `Integer(1) or Integer(2)` |
| `5in L` | `5in L` | `Integer(5) in L` |
| `2if x else 3` | `2if*x else Integer(3)` | `Integer(2) if x else Integer(3)` |
| `2if x else 3` | `2if x else Integer(3)` | `Integer(2) if x else Integer(3)` |
| `007if x else 3` | `007if x else Integer(3)` | `Integer(7) if x else Integer(3)` |
| `1_0if x else 3` | `1_0if x else Integer(3)` | `Integer(1_0) if x else Integer(3)` |
| `2.5if x else 3` | `RealNumber('2.')5if x else Integer(3)` | `RealNumber('2.5') if x else Integer(3)` |
| `0x1fif x else 3` | `0x1fif x else Integer(3)` | `Integer(0x1f) if x else Integer(3)` |
| `2.if x else 3` | `Integer(2).if x else Integer(3)` | `RealNumber('2.') if x else Integer(3)` |
| `007if x else 3` | `007if*x else Integer(3)` | `Integer(7) if x else Integer(3)` |
| `2.5if x else 3` | `RealNumber('2.')5if*x else Integer(3)` | `RealNumber('2.5') if x else Integer(3)` |
| `0x1fif x else 3` | `0x1fif*x else Integer(3)` | `Integer(0x1f) if x else Integer(3)` |
| `1jif x else 2` | `1jif x else Integer(2)` | `ComplexNumber(0, '1') if x else Integer(2)` |
| `5.if x else 2` | `Integer(5).if x else Integer(2)` | `RealNumber('5.') if x else Integer(2)` |
| `x.0if a else b` | `x.gen(0)if*a else b` | `x.gen(0) if a else b` |
| `x.0and b` | `x.gen(0)and*b` | `x.gen(0) and b` |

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
| `if a: R.<x>, phi = S` | `if a: R.<x>, phi = S` | `if a: ⏎   R, phi = S; (x,) = R._first_ngens(1)` |

### A comment between the brackets of a declaration (our choice)
Sage leaves the form unchanged, or puts a comma after the comment, so it is a SyntaxError. A comment has no meaning here, as everywhere in Python.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f(x, # c ⏎ y) = 2` | `f(x, # c ⏎ y) = Integer(2)` | `var("x,y"); f = symbolic_expression(Integer(2)).function(x,y)` |
| `f(x # c ⏎ ) = 2` | `f(x # c ⏎ ) = Integer(2)` | `var("x"); f = symbolic_expression(Integer(2)).function(x)` |
| `R.<x> = f(# c ⏎ )` | `R = f(# c ⏎ , names=('x',)); (x,) = R._first_ngens(1)` | `R = f(names=('x',)); (x,) = R._first_ngens(1)` |

### R.<x>,= S (our choice)
Sage reads this only with something between the comma and the "=", as in "R.<x>, = S". A blank has no meaning here, as in Python.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `R.<x>,= S` | `R.<x>,= S` | `R, = S; (x,) = R._first_ngens(1)` |
| `R.<x>,=S` | `R.<x>,=S` | `R, = S; (x,) = R._first_ngens(1)` |

### A backslash beside the dot of R.<x> (our choice)
".<" is one token here and follows the name directly, so no line can end beside its dot.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `R\ ⏎ .<x> = S` | `R = S; (x,) = R._first_ngens(1)` | refused: invalid syntax |
| `R.\ ⏎ <x> = S` | `R = S; (x,) = R._first_ngens(1)` | refused: invalid syntax |

### A backslash at the end of the last line (our choice)
Sage drops it, in every statement. We give Python's error: a line has to follow.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `R.<x> = f(1)\ ⏎ ` | `R = f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` | refused: unexpected EOF while parsing |
| `a = 5\ ⏎ ` | `a = Integer(5)` | refused: unexpected EOF while parsing |
| `f(x) = 2\ ⏎ ` | `__tmp__=var("x"); f = symbolic_expression(Integer(2)).function(x)` | refused: unexpected EOF while parsing |

### Python's own numbers followed by a dot (our choice)
A SyntaxError in Sage.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `1r.real` | `1.real` | `(1).real` |
| `2r.real` | `2.real` | `(2).real` |
| `2L.real` | `2.real` | `(2).real` |
| `1_0r.real` | `1_0.real` | `(1_0).real` |
| `1_0L.real` | `1_0.real` | `(1_0).real` |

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
| `2.5_2.5` | `RealNumber('2.5_2').gen(5)` | refused: invalid syntax |
| `2.5.0` | `RealNumber('2.5').gen(0)` | refused: invalid syntax |
| `0x1f_2.5` | `Integer(0x1f_2).gen(5)` | refused: invalid syntax |
| `0x1f.0` | `Integer(0x1f).gen(0)` | refused: invalid syntax |
| `2e+1.5` | `RealNumber('2e+1').gen(5)` | refused: invalid syntax |
| `.5.5` | `RealNumber('.5').gen(5)` | refused: invalid syntax |

### A generator's number (our choice)
We take plain decimal digits directly after the dot, with or without r or l, and refuse the rest. x.0.1 is a generator of a generator, where Sage's text is a SyntaxError. With implicit multiplication x.0e-1 is x.0 times e, minus 1, where Sage makes no product and its text is a SyntaxError. After x. Sage reads 0x1f, 0b1 and 0o7 as numbers, which gives x.Integer(0x1f), a call of an attribute that nothing has.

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
| `x.9007199254740993.0` | `x.gen(9007199254740993).0` | `x.gen(9007199254740993).gen(0)` |
| `x().0.1` | `x().gen(0).1` | `x().gen(0).gen(1)` |
| `x.0e-1` | `x.gen(0)e-1` | `x.gen(0)*e-Integer(1)` |
| `x.0x1f` | `x.Integer(0x1f)` | refused: a generator's number is written in plain digits, as in x.0 |
| `x.0b1` | `x.Integer(0b1)` | refused: a generator's number is written in plain digits, as in x.0 |
| `x.0o7` | `x.Integer(0o7)` | refused: a generator's number is written in plain digits, as in x.0 |
| `x.0X1F` | `x.Integer(0X1F)` | refused: a generator's number is written in plain digits, as in x.0 |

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
Sage's text is a name such as _7, a product with a name such as b1, or an int without digits. We give Python's error, or the number typed. (With implicit multiplication 0_7 is 0 times the name _7, here as in Sage.)

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `0_7` | `Integer(_7)` | refused: leading zeros in decimal integer literals are not permitted; use an 0o prefix for octal integers |
| `00_1` | `Integer(_1)` | refused: leading zeros in decimal integer literals are not permitted; use an 0o prefix for octal integers |
| `00` | `Integer()` | `Integer(0)` |
| `0_0` | `Integer(_0)` | `Integer(0)` |
| `0b1x` | `Integer(0)*b1x` | refused: invalid binary literal |
| `0b12` | `Integer(0)*b12` | refused: invalid digit '2' in binary literal |
| `0b1 x` | `Integer(0)*b1*x` | `Integer(0b1)*x` |
| `0o7 x` | `Integer(0)*o7*x` | `Integer(0o7)*x` |
| `007_2` | `Integer(7_2)` | refused: leading zeros in decimal integer literals are not permitted; use an 0o prefix for octal integers |
| `007_2_3` | `Integer(7_2_3)` | refused: leading zeros in decimal integer literals are not permitted; use an 0o prefix for octal integers |
| `0_9` | `Integer(_9)` | refused: leading zeros in decimal integer literals are not permitted; use an 0o prefix for octal integers |
| `0b` | `Integer(0)*b` | refused: invalid binary literal |
| `0o` | `Integer(0)*o` | refused: invalid octal literal |
| `00_0` | `Integer(_0)` | `Integer(0)` |
| `00_0` | `Integer()*_0` | `Integer(0)*_0` |
| `00.x` | `Integer().x` | `Integer(0).x` |
| `00_x` | `Integer()*_x` | `Integer(0)*_x` |
| `0b1+1` | `Integer(0)*b1+Integer(1)` | `Integer(0b1)+Integer(1)` |
| `0b1.x` | `Integer(0)*b1.x` | `Integer(0b1).x` |
| `0X_FF` | `Integer(0)*X_FF` | `Integer(0xFF)` |

### 2E-1 with implicit multiplication (our choice)
The same number: Sage writes a small e, we keep what was typed.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `2E-1` | `RealNumber('2e-1')` | `RealNumber('2E-1')` |
| `007E-1` | `RealNumber('007e-1')` | `RealNumber('007E-1')` |
| `2.5E-1` | `RealNumber('2.5e-1')` | `RealNumber('2.5E-1')` |

### "_" after 0x, 0b or 0o (our choice)
Sage leaves these numbers alone, so 0x_ff is Python's int and 0x_ff/2 a float, while 0xff is an Integer. We make them Integers too. With a suffix, as in 0x_ffr, they are an error in both.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `0x_ff` | `0x_ff` | `Integer(0xff)` |
| `0X_FF` | `0X_FF` | `Integer(0xff)` |
| `0b_1.x` | `0b_1.x` | `Integer(0b1).x` |
| `0o_7_2` | `0o_7_2` | `Integer(0o72)` |
| `f"{0x_ff}"` | `f"{0x_ff}"` | `f"{Integer(0xff)}"` |

### Hexadecimal and binary numbers with j (our choice)
Sage makes ComplexNumber(0, '0x1'). Python refuses the form, and we follow Python.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `0x1j` | `ComplexNumber(0, '0x1')` | refused: invalid hexadecimal literal |
| `0b1j` | `ComplexNumber(0, '0b1')` | refused: invalid binary literal |
| `0x1fj` | `ComplexNumber(0, '0x1f')` | refused: invalid hexadecimal literal |
| `0x1fJ` | `ComplexNumber(0, '0x1f')` | refused: invalid hexadecimal literal |
| `0x1fe1j` | `ComplexNumber(0, '0x1fe1')` | refused: invalid hexadecimal literal |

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

### Letters that Python reads as others, in f(𝑥) = ... (our choice)
Python reads the name 𝑥 as x, and ﬁ as fi. Sage calls var("𝑥"), which binds a name that no program can reach, and the next step looks for x: a NameError, unless x is there already. We call var("x"), so the form works; the variable is printed as x. In R.<𝑥> = QQ[] the ring gets the letters as typed, as in Sage.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f(𝑥) = 𝑥 + 1` | `__tmp__=var("𝑥"); f = symbolic_expression(𝑥 + Integer(1)).function(𝑥)` | `var("x"); f = symbolic_expression(x + Integer(1)).function(x)` |
| `f(𝑥,y) = 𝑥 + 1` | `__tmp__=var("𝑥,y"); f = symbolic_expression(𝑥 + Integer(1)).function(𝑥,y)` | `var("x,y"); f = symbolic_expression(x + Integer(1)).function(x,y)` |
| `f(é) = 1` | `__tmp__=var("é"); f = symbolic_expression(Integer(1)).function(é)` | `var("é"); f = symbolic_expression(Integer(1)).function(é)` |
| `f(ⅷ) = 1` | `__tmp__=var("ⅷ"); f = symbolic_expression(Integer(1)).function(ⅷ)` | `var("viii"); f = symbolic_expression(Integer(1)).function(viii)` |
| `f(µ) = µ` | `__tmp__=var("µ"); f = symbolic_expression(µ).function(µ)` | `var("μ"); f = symbolic_expression(μ).function(μ)` |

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
| `f"\N{DIGIT ONE}{2^3}"` | `f"\N{DIGIT*ONE}{Integer(2)**Integer(3)}"` | `f"1{Integer(2)**Integer(3)}"` |
| `2.0x` | `RealNumber('2.')0x` | `RealNumber('2.0')*x` |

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
| `f(x, y,) = 2` | `__tmp__=var("x,y,"); f = symbolic_expression(Integer(2)).function(x,y,)` | `var("x,y"); f = symbolic_expression(Integer(2)).function(x,y)` |

### f"{x=}"
Sage shows its rewritten text before the =, we show what was typed.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f'{x^2=}'` | `f'{x**Integer(2)=}'` | `f'x^2={x**Integer(2)!r}'` |
| `f'{1=}'` | `f'{Integer(1)=}'` | `f'1={Integer(1)!r}'` |
| `f"{x y=}"` | `f"{x*y=}"` | `f"x y={x*y!r}"` |

### Real numbers in an f-string inside an f-string
The same value: Sage avoids the quotes with str().join(map(chr, ...)).

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f'{f"{1.5}"}'` | `f'{f"{RealNumber(str().join(map(chr, [49, 46, 53])))}"}'` | `f'{f"{RealNumber('1.5')}"}'` |
| `f"{f'{2e+1}'}"` | `f"{f'{RealNumber(str().join(map(chr, [50, 101, 43, 49])))}'}"` | `f"{f'{RealNumber("2e+1")}'}"` |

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
| `f(𝑎) = 𝑎 + 1`, where nothing is called a | NameError: name 'a' is not defined | the function a + 1 | our choice; for `R.<𝑎> = QQ[]` both bind a, and the ring prints 𝑎 |
| `preparse('time x = 1', do_time=True)` | text that runs x = 1 and prints the time | the parser has no such option | plain `preparse` and a cell leave the word `time`: a SyntaxError in both |
| `1 = 2` | ValueError: The name "1" is not a valid Python identifier. | SyntaxError: cannot assign to literal here. ... | Python's words for the typed text |
| `del 5` | cannot delete function call | cannot delete literal | the same |
| `f(3) + 2^` and every other SyntaxError | line and columns of the rewritten text | of the typed text | the purpose of this work |
