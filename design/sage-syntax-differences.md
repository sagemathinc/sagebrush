# Where our Sage syntax differs from Sage 10.10

Sage's side is what Sage 10.10 prints or answers, asked through `sage-out`; the 4,979 answers are in `test/fixtures/pyparse-sage/answers.json`. The tables of the first part are printed from `differences.json` beside it, and `test/pyparse-sage.test.ts` fails when an answer differs and is not listed, or is listed and no longer differs. `⏎` is a line's end. Where both sides refuse, the message and its place may differ and are not listed: ours always point into the typed text.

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
| `x[*a..b]` | `x(ellipsis_range(*a,Ellipsis,b))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |
| `x[a:=1..2]` | `x(ellipsis_range(a:=Integer(1),Ellipsis,Integer(2)))` | refused: a range is not an index: write x[1:4] for a list, x[[1..3]] for a matrix |

### The value of R.<x> = v (our choice)
Sage puts the names into whatever bracket comes last, or nowhere, and so do we. We refuse the values for which its text can't run: the names go to a number or to x.0 (`S + 1` becomes S + Integer(1, names=('x',)), a TypeError; in a file the number is a name made at its top, so there `V.<a,b> = K^2` and `R.<x>, n = S, 3` are read), or the value never has generators: "s", -S, not S, a == b, a lambda, a dict or set; a list or several values, when no name stands beside R. An empty [] gets the names only at the value's end.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `K.<a> = f() + 1` | `K = f() + Integer(1, names=('a',)); (a,) = K._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `K.<a> = -f(1)` | `K = -f(Integer(1), names=('a',)); (a,) = K._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = "s"` | `R = "s"; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = 5` | `R = Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = [1]` | `R = [Integer(1)]; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = {}` | `R = {}; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = a, b[]` | `R = a, b['x']; (x,) = R._first_ngens(1)` | refused: empty brackets take the names of 'R.<x> = ...' only at its end |
| `R.<x> = QQ[[],[]]` | `R = QQ[[],['x']]; (x,) = R._first_ngens(1)` | `R = QQ[[], []]; (x,) = R._first_ngens(1)` |
| `R.<x> = QQ[x,[]]` | `R = QQ[x,['x']]; (x,) = R._first_ngens(1)` | `R = QQ[x, []]; (x,) = R._first_ngens(1)` |
| `R.<x> = a = 5` | `R = a = Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x>, phi = S, 3` | `R, phi  = S, Integer(3, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = -f(1)` | `R = -f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = ~f(1)` | `R = ~f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = yield 5` | `R = yield Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = S or T,` | `R = S or T,; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x>, phi = S, x.0` | `R, phi  = S, x.gen(0, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = not QQ['x']` | `R = not QQ['x']; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = lambda: QQ['x']` | `R = lambda: QQ['x']; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = QQ['x'], ` | `R = QQ['x'],; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = QQ['x'] + 0` | `R = QQ['x'] + Integer(0, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = QQ['x']^1` | `R = QQ['x']**Integer(1, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = -QQ['x']` | `R = -QQ['x']; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = QQ['x'] == QQ['x']` | `R = QQ['x'] == QQ['x']; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = f'x'` | `R = f'x'; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = 's'` | `R = 's'; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = ZZ['x'].0` | `R = ZZ['x'].gen(0, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x>, phi = QQ['x'], 3` | `R, phi  = QQ['x'], Integer(3, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = GF(4), ` | `S = GF(Integer(4)),; (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = GF(4),5` | `S = GF(Integer(4)),Integer(5, names=('y',)); (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = [GF(4)]` | `S = [GF(Integer(4))]; (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = lambda: GF(4)` | `S = lambda: GF(Integer(4), names=('y',)); (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = 'GF(4)'` | `S = 'GF(4)'; (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = {}` | `S = {}; (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = []` | `S = ['y']; (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = *GF(4)` | `S = *GF(Integer(4), names=('y',)); (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = not GF(4)` | `S = not GF(Integer(4), names=('y',)); (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = GF(4)^1` | `S = GF(Integer(4))**Integer(1, names=('y',)); (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = GF(4)*1` | `S = GF(Integer(4))*Integer(1, names=('y',)); (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = -GF(4)` | `S = -GF(Integer(4), names=('y',)); (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `S.<y> = 1 < GF(4)` | `S = Integer(1) < GF(Integer(4), names=('y',)); (y,) = S._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `L=[QQ['x'],3] ⏎ R.<x>, phi = *L` | `L=[QQ['x'],Integer(3)] ⏎ R, phi  = *L; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = 5 if a else 6` | `R = Integer(5) if a else Integer(6, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = 5 or 's'` | `R = Integer(5) or 's'; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = S % 5` | `R = S % Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x>, a = [b, []]` | `R, a  = [b, ['x']]; (x,) = R._first_ngens(1)` | `R, a  = [b, []]; (x,) = R._first_ngens(1)` |
| `R.<x>, a = {b, c}` | `R, a  = {b, c}; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x>, a = yield b, 5` | `R, a  = yield b, Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |
| `R.<x> = lambda: S` | `R = lambda: S; (x,) = R._first_ngens(1)` | refused: the right side of 'R.<x> = ...' must be a name, a call or an index |

### Several values after f(x) = (our choice)
Two values are a TypeError in Sage when it runs. Round brackets around the values work in both. One value with a comma after it, and *v, are read as in Sage.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f(x) = x, 2` | `__tmp__=var("x"); f = symbolic_expression(x, Integer(2)).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = x if y else z, 2` | `__tmp__=var("x"); f = symbolic_expression(x if y else z, Integer(2)).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = x,x` | `__tmp__=var("x"); f = symbolic_expression(x,x).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = x,1` | `__tmp__=var("x"); f = symbolic_expression(x,Integer(1)).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = x,*[]` | `__tmp__=var("x"); f = symbolic_expression(x,*[]).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = x,x,` | `__tmp__=var("x"); f = symbolic_expression(x,x,).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = *a, b` | `__tmp__=var("x"); f = symbolic_expression(*a, b).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = a, *b` | `__tmp__=var("x"); f = symbolic_expression(a, *b).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = *a, *b` | `__tmp__=var("x"); f = symbolic_expression(*a, *b).function(x)` | refused: write brackets around several values: f(x) = (..., ...) |
| `f(x) = y := 2, 3` | `__tmp__=var("x"); f = symbolic_expression(y := Integer(2), Integer(3)).function(x)` | refused: invalid syntax |

### Implicit multiplication after a keyword (our choice)
After `and`, `or`, `not`, `in`, `is`, `if`, `else`, `from` and `await` Sage makes a product at some places (`a in x y`, `if not x y:`) and none at others (`for i in x y:`, `not x y`), and no page gives the rule. We make it after these words everywhere, and never after another keyword (`return x y`), as in Sage. The words are PRODUCT_AFTER in sage-choices.ts.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `for x in y z: pass` | `for x in y z: pass` | `for x in y*z: pass` |
| `if x y: pass` | `if x y: pass` | `if x*y: pass` |
| `not x y` | `not x y` | `not x*y` |
| `for i in x y: pass` | `for i in x y: pass` | `for i in x*y: pass` |
| `await x y` | `await x y` | `await x*y` |
| `a = not x y` | `a = not x y` | `a = not x*y` |
| `[not x y]` | `[not x y]` | `[not x*y]` |
| `(await x y)` | `(await x y)` | `(await x*y)` |
| `a not in x y` | `a not in x y` | `a not in x*y` |
| `a is not x y` | `a is not x y` | `a is not x*y` |
| `if a and x y: pass` | `if a and x y: pass` | `if a and x*y: pass` |
| `t = await x y` | `t = await x y` | `t = await x*y` |
| `u v; await x y` | `u*v; await x y` | `u*v; await x*y` |
| `await x y z` | `await x y*z` | `await x*y*z` |
| `await x 2` | `await x Integer(2)` | `await x*Integer(2)` |
| `await x y + z w` | `await x y + z*w` | `await x*y + z*w` |
| `await x y^2` | `await x y**Integer(2)` | `await x*y**Integer(2)` |
| `await x  y` | `await x  y` | `await x*y` |
| `if x y z: pass` | `if x y*z: pass` | `if x*y*z: pass` |
| `if x 2: pass` | `if x Integer(2): pass` | `if x*Integer(2): pass` |
| `if x y + z w: pass` | `if x y + z*w: pass` | `if x*y + z*w: pass` |
| `if x y^2: pass` | `if x y**Integer(2): pass` | `if x*y**Integer(2): pass` |
| `if x  y: pass` | `if x  y: pass` | `if x*y: pass` |
| `t = not x y` | `t = not x y` | `t = not x*y` |
| `(not x y)` | `(not x y)` | `(not x*y)` |
| `u v; not x y` | `u*v; not x y` | `u*v; not x*y` |
| `not x y z` | `not x y*z` | `not x*y*z` |
| `not x 2` | `not x Integer(2)` | `not x*Integer(2)` |
| `not x y + z w` | `not x y + z*w` | `not x*y + z*w` |
| `not x y^2` | `not x y**Integer(2)` | `not x*y**Integer(2)` |
| `not x  y` | `not x  y` | `not x*y` |
| `t = a is not x y` | `t = a is not x y` | `t = a is not x*y` |
| `(a is not x y)` | `(a is not x y)` | `(a is not x*y)` |
| `u v; a is not x y` | `u*v; a is not x y` | `u*v; a is not x*y` |
| `a is not x y z` | `a is not x y*z` | `a is not x*y*z` |
| `a is not x 2` | `a is not x Integer(2)` | `a is not x*Integer(2)` |
| `a is not x y + z w` | `a is not x y + z*w` | `a is not x*y + z*w` |
| `a is not x y^2` | `a is not x y**Integer(2)` | `a is not x*y**Integer(2)` |
| `a is not x  y` | `a is not x  y` | `a is not x*y` |
| `t = a not in x y` | `t = a not in x y` | `t = a not in x*y` |
| `(a not in x y)` | `(a not in x y)` | `(a not in x*y)` |
| `u v; a not in x y` | `u*v; a not in x y` | `u*v; a not in x*y` |
| `a not in x y z` | `a not in x y*z` | `a not in x*y*z` |
| `a not in x 2` | `a not in x Integer(2)` | `a not in x*Integer(2)` |
| `a not in x y + z w` | `a not in x y + z*w` | `a not in x*y + z*w` |
| `a not in x y^2` | `a not in x y**Integer(2)` | `a not in x*y**Integer(2)` |
| `a not in x  y` | `a not in x  y` | `a not in x*y` |
| `raise e from x y` | `raise e from x y` | `raise e from x*y` |
| `u v; raise e from x y` | `u*v; raise e from x y` | `u*v; raise e from x*y` |
| `raise e from x y z` | `raise e from x y*z` | `raise e from x*y*z` |
| `raise e from x 2` | `raise e from x Integer(2)` | `raise e from x*Integer(2)` |
| `raise e from x y + z w` | `raise e from x y + z*w` | `raise e from x*y + z*w` |
| `raise e from x y^2` | `raise e from x y**Integer(2)` | `raise e from x*y**Integer(2)` |
| `raise e from x  y` | `raise e from x  y` | `raise e from x*y` |
| `for i in x y z: pass` | `for i in x y*z: pass` | `for i in x*y*z: pass` |
| `for i in x 2: pass` | `for i in x Integer(2): pass` | `for i in x*Integer(2): pass` |
| `for i in x y + z w: pass` | `for i in x y + z*w: pass` | `for i in x*y + z*w: pass` |
| `for i in x y^2: pass` | `for i in x y**Integer(2): pass` | `for i in x*y**Integer(2): pass` |
| `for i in x  y: pass` | `for i in x  y: pass` | `for i in x*y: pass` |
| `return x if y else z w` | `return x if y else z w` | `return x if y else z*w` |
| `[f(x y) for x in a b if c d]` | `[f(x*y) for x in a b if c*d]` | `[f(x*y) for x in a*b if c*d]` |
| `if x in a b and c d: pass` | `if x in a b and c*d: pass` | `if x in a*b and c*d: pass` |
| `if x y and z w: pass` | `if x y and z*w: pass` | `if x*y and z*w: pass` |

### Implicit multiplication with an f-string (our choice)
No product with a plain string in Sage either; only the letter before it (f, t) makes the difference. Sage's product repeats the text; read here, a forgotten comma would do that without a word.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `x f"s"` | `x*f"s"` | refused: invalid syntax |
| `2f"{2^3}"` | `Integer(2)*f"{Integer(2)**Integer(3)}"` | refused: invalid syntax |
| `[1..3] f"a"` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3)))*f"a"` | refused: invalid syntax |

### Implicit multiplication with ... (our choice)
Sage makes a product with Ellipsis, a TypeError when it runs. "..." is no factor here.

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
| `x.00if 1 else 2` | `x.gen(00)if*Integer(1) else Integer(2)` | `x.gen(00)if Integer(1) else Integer(2)` |
| `5r.5if x else 2` | `5.5if*x else Integer(2)` | `5.5if x else Integer(2)` |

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
| `if c: R.<x> = S or f(1)` | `if c: R.<x> = S or f(Integer(1))` | `if c: R = S or f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` |
| `if c: R.<x>, a = b, c` | `if c: R.<x>, a = b, c` | `if c: R, a  = b, c; (x,) = R._first_ngens(1)` |
| `if c: f(x) = x,` | `if c: f(x) = x,` | `if c: var("x"); f = symbolic_expression(x,).function(x)` |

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

### A line that ends beside the dot of x.0 (our choice)
Sage's text is xRealNumber('.0') or x.Integer(0), which nothing has. (R.<x> = v is read with a line's end on either side of its dot.)

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `x\ ⏎ .00` | `xRealNumber('.00')` | refused: invalid syntax |

### Python's own numbers followed by a dot (our choice)
A SyntaxError in Sage. (5r.0, 5r. and 5r.e5 are Python's numbers 5.0, 5. and 5.e5 in both.) Outside brackets 5r..real is 5.0.real there; two dots are a range's here.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `1r.real` | `1.real` | `(1).real` |
| `2r.real` | `2.real` | `(2).real` |
| `2L.real` | `2.real` | `(2).real` |
| `1_0r.real` | `1_0.real` | `(1_0).real` |
| `1_0L.real` | `1_0.real` | `(1_0).real` |
| `5r. x` | `5. x` | `5 . x` |
| `5r.real` | `5.real` | `5 .real` |
| `5r.x` | `5.x` | `5 .x` |
| `5r.e` | `5.e` | `5 .e` |
| `5r.e+5` | `5.e+Integer(5)` | `5.e+5` |
| `5r.r` | `5.r` | `5 .r` |
| `5r.E` | `5.E` | `5 .E` |
| `5L.real` | `5.real` | `5 .real` |
| `5R.real` | `5.real` | `5 .real` |
| `5r.bit_length()` | `5.bit_length()` | `5 .bit_length()` |
| `5r..real` | `5..real` | refused: invalid syntax |
| `5r.e5r` | `5.e5r` | `5 .e5r` |
| `5r.R` | `5.R` | `5 .R` |
| `5r.L` | `5.L` | `5 .L` |
| `5r.jr` | `5.jr` | `5 .jr` |
| `5r.rr` | `5.rr` | `5 .rr` |
| `5r._5` | `5._5` | `5 ._5` |
| `5r. real` | `5. real` | `5 . real` |
| `5r.imag` | `5.imag` | `5 .imag` |
| `5r.__class__` | `5.__class__` | `5 .__class__` |
| `5r.a` | `5.a` | `5 .a` |

### Generators of numbers and constants (our choice)
Sage writes a call of gen, an AttributeError when it runs.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `1.0.0` | `RealNumber('1.0').gen(0)` | refused: invalid syntax |
| `5.0.0` | `RealNumber('5.0').gen(0)` | refused: invalid syntax |
| `0x1.5` | `Integer(0x1).gen(5)` | refused: invalid syntax |
| `None.0` | `None.gen(0)` | refused: invalid syntax |
| `True.0` | `True.gen(0)` | refused: invalid syntax |
| `2.5_2.5` | `RealNumber('2.5_2').gen(5)` | refused: invalid syntax |
| `2.5.0` | `RealNumber('2.5').gen(0)` | refused: invalid syntax |
| `0x1f_2.5` | `Integer(0x1f_2).gen(5)` | refused: invalid syntax |
| `0x1f.0` | `Integer(0x1f).gen(0)` | refused: invalid syntax |
| `2e+1.5` | `RealNumber('2e+1').gen(5)` | refused: invalid syntax |
| `.5.5` | `RealNumber('.5').gen(5)` | refused: invalid syntax |

### A generator's number (our choice)
We take plain decimal digits directly after the dot, with or without r or l, and .00 as 0; the rest we refuse. x.0.1 is a generator of a generator, where Sage's text is a SyntaxError. With implicit multiplication x.0e-1 is x.0 times e, minus 1, where Sage makes no product and its text is a SyntaxError. After x. Sage reads 0x1f, 0b1 and 0o7 as numbers, which gives x.Integer(0x1f), a call of an attribute that nothing has.

| Input | Sage 10.10 prints | Here |
|---|---|---|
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
| `x.00.0` | `x.gen(00).0` | `x.gen(00).gen(0)` |
| `R.0.0` | `R.gen(0).0` | `R.gen(0).gen(0)` |
| `R.00.0` | `R.gen(00).0` | `R.gen(00).gen(0)` |
| `R.0.00` | `R.gen(0).00` | `R.gen(0).gen(00)` |
| `R. 0` | `R. Integer(0)` | refused: invalid syntax |
| `S.0x1` | `S.Integer(0x1)` | refused: a generator's number is written in plain digits, as in x.0 |
| `S.0b1` | `S.Integer(0b1)` | refused: a generator's number is written in plain digits, as in x.0 |
| `S.0o1` | `S.Integer(0o1)` | refused: a generator's number is written in plain digits, as in x.0 |
| `S.1.0` | `S.gen(1).0` | `S.gen(1).gen(0)` |
| `S.0.1` | `S.gen(0).1` | `S.gen(0).gen(1)` |
| `R. 00` | `R. Integer()` | refused: invalid syntax |
| `R.00.5` | `R.gen(00).5` | `R.gen(00).gen(5)` |

### Ranges with another keyword than step, two commas or two pairs of dots (our choice)
Another keyword is a TypeError in Sage when it runs, and so are [1.. ..5] and class A(1..3). Two commas are an error everywhere else in Python; Sage's text drops one of them.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f(1..3, k=2)` | `f(ellipsis_iter(Integer(1),Ellipsis,Integer(3), k=Integer(2)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `[1.. ..5]` | `(ellipsis_range(Integer(1),Ellipsis,Ellipsis,Integer(5)))` | refused: invalid syntax |
| `[1..3, foo=2]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3), foo=Integer(2)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `f(1..3, step=2, k=1)` | `f(ellipsis_iter(Integer(1),Ellipsis,Integer(3), step=Integer(2), k=Integer(1)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `class A(1..3): pass` | `class A(ellipsis_iter(Integer(1),Ellipsis,Integer(3))): pass` | refused: invalid syntax |
| `[1..3, k=2]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3), k=Integer(2)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `sum(1..3, k=2)` | `sum(ellipsis_iter(Integer(1),Ellipsis,Integer(3), k=Integer(2)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `sum(1..3, start=2)` | `sum(ellipsis_iter(Integer(1),Ellipsis,Integer(3), start=Integer(2)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `max(1..3, key=lambda t:-t)` | `max(ellipsis_iter(Integer(1),Ellipsis,Integer(3), key=lambda t:-t))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `sorted(1..3, reverse=True)` | `sorted(ellipsis_iter(Integer(1),Ellipsis,Integer(3), reverse=True))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `sorted(1..3, key=None)` | `sorted(ellipsis_iter(Integer(1),Ellipsis,Integer(3), key=None))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `[1..3,step=2,k=3]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),step=Integer(2),k=Integer(3)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `[1..3,,]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),))` | refused: invalid syntax |
| `[1..3,,*[5]]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),*[Integer(5)]))` | refused: invalid syntax |
| `[1..3,*a,k=2]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),*a,k=Integer(2)))` | refused: a range takes no keyword but step=, as in [1..3, step=2] |
| `[1..3,*a,,]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),*a,))` | refused: invalid syntax |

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
| `0x_1` | `0x_1` | `Integer(0x_1)` |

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
| `R.<x> = S if c else f(1,)` | `R = S if c else f(Integer(1),, names=('x',)); (x,) = R._first_ngens(1)` | `R = S if c else f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = S if c else f(i for i in y)` | `R = S if c else f(i for i in y, names=('x',)); (x,) = R._first_ngens(1)` | `R = S if c else f((i for i in y), names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = S or f(1,)` | `R = S or f(Integer(1),, names=('x',)); (x,) = R._first_ngens(1)` | `R = S or f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = S or f(t for t in [])` | `R = S or f(t for t in [], names=('x',)); (x,) = R._first_ngens(1)` | `R = S or f((t for t in []), names=('x',)); (x,) = R._first_ngens(1)` |

### soft keywords (our choice)
With implicit multiplication Sage makes a product of the words match, case and type. We read Python's statements first.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `type x = y` | `type*x = y` | `type x = y` |
| `match x y: ⏎   case 1: pass` | `match*x*y: ⏎   case*Integer(1): pass` | `match x*y: ⏎   case 1: pass` |
| `match x y z: ⏎   case 1: pass` | `match*x*y*z: ⏎   case*Integer(1): pass` | `match x*y*z: ⏎   case 1: pass` |
| `match x 2: ⏎   case 1: pass` | `match*x*Integer(2): ⏎   case*Integer(1): pass` | `match x*Integer(2): ⏎   case 1: pass` |
| `match x y + z w: ⏎   case 1: pass` | `match*x*y + z*w: ⏎   case*Integer(1): pass` | `match x*y + z*w: ⏎   case 1: pass` |
| `match x y^2: ⏎   case 1: pass` | `match*x*y**Integer(2): ⏎   case*Integer(1): pass` | `match x*y**Integer(2): ⏎   case 1: pass` |
| `match f(x) y: ⏎   case 1: pass` | `match*f(x)*y: ⏎   case*Integer(1): pass` | `match f(x)*y: ⏎   case 1: pass` |
| `match 2 x: ⏎   case 1: pass` | `match*Integer(2)*x: ⏎   case*Integer(1): pass` | `match Integer(2)*x: ⏎   case 1: pass` |
| `match x  y: ⏎   case 1: pass` | `match*x*y: ⏎   case*Integer(1): pass` | `match x*y: ⏎   case 1: pass` |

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

## preparse's text

`preparseText` (`pyparse/src/sage-text.ts`) gives Sage's text character by character in 6,694 of 7,746 answers, among them every example of the manual and its faq; of the 4,979 in `answers.json` 4,323, and 3,261 of the 3,301 that both the parser and Python can read. A text that is too deep for the parser's stack is read statement by statement; one that is still too deep, or that Python refuses for more than 200 brackets in each other, gets its numbers, `^`, `x.0`, ranges and products, but not `R.<x> = v` and `f(x) = e`. The others are listed here, with both texts, and `test/pyparse-sage-text.test.ts` holds the list to that. The options do as the manual says; `reset=False` is open (the manual doesn't say what it keeps) and raises an error. The tables are in `test/fixtures/pyparse-sage/text-differences.json`; to print them: `node dist/test/sage-table.js --text`, in `pyparse/`.

### Sage's text is no Python, ours is
A broken text isn't copied; ours means what the parser reads.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `1r.real` | `1.real` | `1 .real` |
| `x.0.1` | `x.gen(0).1` | `x.gen(0).gen(1)` |
| `G.0.1.2` | `G.gen(0).1.2` | `G.gen(0).gen(1).gen(2)` |
| `R.1.5` | `R.gen(1).5` | `R.gen(1).gen(5)` |
| `R.<x> = PolynomialRing(QQ,)` | `R = PolynomialRing(QQ,, names=('x',)); (x,) = R._first_ngens(1)` | `R = PolynomialRing(QQ, names=('x',)); (x,) = R._first_ngens(1)` |
| `if 1: K.<x> = QQ[]` | `if Integer(1): K.<x> = QQ[]` | `if Integer(1): K = QQ['x']; (x,) = K._first_ngens(1)` |
| `for i in L: K.<x> = QQ[]` | `for i in L: K.<x> = QQ[]` | `for i in L: K = QQ['x']; (x,) = K._first_ngens(1)` |
| `R.<x> = f(a for a in b)` | `R = f(a for a in b, names=('x',)); (x,) = R._first_ngens(1)` | `R = f((a for a in b), names=('x',)); (x,) = R._first_ngens(1)` |
| `if 1: f(x) = x` | `if Integer(1): f(x) = x` | `if Integer(1): __tmp__=var("x"); f = symbolic_expression(x).function(x)` |
| `for x in y: f(x) = x` | `for x in y: f(x) = x` | `for x in y: __tmp__=var("x"); f = symbolic_expression(x).function(x)` |
| `2if x else 3` | `2if*x else Integer(3)` | `Integer(2)if x else Integer(3)` |
| `1 if 0 else.5` | `Integer(1) if Integer(0) else.gen(5)` | `Integer(1) if Integer(0) else RealNumber('.5')` |
| `x if y else.0` | `x if y else.gen(0)` | `x if y else RealNumber('.0')` |
| `return.5` | `return.gen(5)` | `return RealNumber('.5')` |
| `match x: ⏎   case -1.5: pass` | `match x: ⏎   case -RealNumber('1.5'): pass` | `match x: ⏎   case -1.5: pass` |
| `x.1.5` | `x.gen(1).5` | `x.gen(1).gen(5)` |
| `x.0.1.2` | `x.gen(0).1.2` | `x.gen(0).gen(1).gen(2)` |
| `not.5` | `not.gen(5)` | `not RealNumber('.5')` |
| `if.5:pass` | `if.gen(5):pass` | `if RealNumber('.5'):pass` |
| `[1,..,..,5]` | `(ellipsis_range(Integer(1),Ellipsis,,Ellipsis,Integer(5)))` | `(ellipsis_range(Integer(1),Ellipsis,Ellipsis,Integer(5)))` |
| `R.<x> = f(1,)` | `R = f(Integer(1),, names=('x',)); (x,) = R._first_ngens(1)` | `R = f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = f(i for i in y)` | `R = f(i for i in y, names=('x',)); (x,) = R._first_ngens(1)` | `R = f((i for i in y), names=('x',)); (x,) = R._first_ngens(1)` |
| `match x: ⏎   case 1: pass` | `match*x: ⏎   case*Integer(1): pass` | `match x: ⏎   case 1: pass` |
| `type x = y` | `type*x = y` | `type x = y` |
| `A.0r.1` | `A.gen(0).1` | `A.gen(0).gen(1)` |
| `A.0r.1r` | `A.gen(0).1` | `A.gen(0).gen(1)` |
| `2r.real` | `2.real` | `2 .real` |
| `2L.real` | `2.real` | `2 .real` |
| `007if x else 3` | `007if x else Integer(3)` | `Integer(7)if x else Integer(3)` |
| `007if x else 3` | `007if*x else Integer(3)` | `Integer(7)if x else Integer(3)` |
| `1_0r.real` | `1_0.real` | `1_0 .real` |
| `1_0L.real` | `1_0.real` | `1_0 .real` |
| `2.if x else 3` | `Integer(2).if x else Integer(3)` | `RealNumber('2.')if x else Integer(3)` |
| `2.5if x else 3` | `RealNumber('2.')5if x else Integer(3)` | `RealNumber('2.5')if x else Integer(3)` |
| `2.5if x else 3` | `RealNumber('2.')5if*x else Integer(3)` | `RealNumber('2.5')if x else Integer(3)` |
| `0x1fif x else 3` | `0x1fif*x else Integer(3)` | `Integer(0x1f)if x else Integer(3)` |
| `x.9007199254740993.0` | `x.gen(9007199254740993).0` | `x.gen(9007199254740993).gen(0)` |
| `if a: R.<x>, phi = S` | `if a: R.<x>, phi = S` | `if a: R, phi  = S; (x,) = R._first_ngens(1)` |
| `f(x, # c ⏎ y) = 2` | `f(x, # c ⏎ y) = Integer(2)` | `__tmp__=var("x,y"); f = symbolic_expression(Integer(2)).function(x,y)` |
| `f(x # c ⏎ ) = 2` | `f(x # c ⏎ ) = Integer(2)` | `__tmp__=var("x"); f = symbolic_expression(Integer(2)).function(x)` |
| `R.<x> = f(# c ⏎ )` | `R = f(# c ⏎ , names=('x',)); (x,) = R._first_ngens(1)` | `R = f(# c ⏎ names=('x',)); (x,) = R._first_ngens(1)` |
| `5.if x else 2` | `Integer(5).if x else Integer(2)` | `RealNumber('5.')if x else Integer(2)` |
| `x().0.1` | `x().gen(0).1` | `x().gen(0).gen(1)` |
| `f"\N{DIGIT ONE}{2^3}"` | `f"\N{DIGIT*ONE}{Integer(2)**Integer(3)}"` | `f"\N{DIGIT ONE}{Integer(2)**Integer(3)}"` |
| `x.0if a else b` | `x.gen(0)if*a else b` | `x.gen(0)if a else b` |
| `x.0and b` | `x.gen(0)and*b` | `x.gen(0)and b` |
| `x.0e-1` | `x.gen(0)e-1` | `x.gen(0)*e-Integer(1)` |
| `2.0x` | `RealNumber('2.')0x` | `RealNumber('2.0')*x` |
| `R.<x>,= S` | `R.<x>,= S` | `R, = S; (x,) = R._first_ngens(1)` |
| `R.<x>,=S` | `R.<x>,=S` | `R, = S; (x,) = R._first_ngens(1)` |
| `[1, # c ⏎  ..,5]` | `(ellipsis_range(Integer(1), # c ⏎  ,Ellipsis,Integer(5)))` | `(ellipsis_range(Integer(1), # c ⏎  Ellipsis,Integer(5)))` |
| `[1, .. # c ⏎  ,5]` | `(ellipsis_range(Integer(1),Ellipsis, # c ⏎  ,Integer(5)))` | `(ellipsis_range(Integer(1),Ellipsis # c ⏎  ,Integer(5)))` |
| `R.<x> = f(1, # c ⏎ )` | `R = f(Integer(1), # c ⏎ , names=('x',)); (x,) = R._first_ngens(1)` | `R = f(Integer(1), # c ⏎  names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = f(#c ⏎ )` | `R = f(#c ⏎ , names=('x',)); (x,) = R._first_ngens(1)` | `R = f(#c ⏎ names=('x',)); (x,) = R._first_ngens(1)` |
| `x.0.1 + 2` | `x.gen(0).1 + Integer(2)` | `x.gen(0).gen(1) + Integer(2)` |
| `x.0r` numeric_literals | `x.gen(0)r` | `x.gen(0)` |
| `x.0E-1` | `x.gen(0)e-1` | `x.gen(0)*E-Integer(1)` |
| `1E-1E-1` | `1e-RealNumber('1e-1')` | `RealNumber('1e-1')*E-Integer(1)` |
| `2E-1if a else b` | `2e-1if*a else b` | `RealNumber('2e-1')if a else b` |
| `match x: ⏎     case 1+2jr: pass` | `match x: ⏎     case Integer(1)+2J: pass` | `match x: ⏎     case 1+2J: pass` |
| `match x: ⏎     case 1r+2j: pass` | `match x: ⏎     case 1+ComplexNumber(0, '2'): pass` | `match x: ⏎     case 1+2j: pass` |
| `match x: ⏎     case 1-2j: pass` | `match x: ⏎     case Integer(1)-ComplexNumber(0, '2'): pass` | `match x: ⏎     case 1-2j: pass` |
| `match x: ⏎     case {2: x, 3r: y}: pass` | `match x: ⏎     case {Integer(2): x, 3: y}: pass` | `match x: ⏎     case {2: x, 3: y}: pass` |
| `match x: ⏎     case -2.5: pass` | `match x: ⏎     case -RealNumber('2.5'): pass` | `match x: ⏎     case -2.5: pass` |
| `time x ␍ ⏎ y ␍ ⏎ ` file | `__time__ = cputime(); __wall__ = walltime(); x ⏎ ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ y` | `__time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ y` |
| `time x ␍ ⏎ y ␍ ⏎ ` do_time | `__time__ = cputime(); __wall__ = walltime(); x ␍; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ y ␍ ⏎ ` | `__time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ␍ ⏎ y ␍ ⏎ ` |
| `a if\ ⏎ .5else\ ⏎ .5` | `a if.5elseRealNumber('.5')` | `a if RealNumber('.5')else RealNumber('.5')` |
| `a if\ ⏎ .5else\ ⏎ .5` file | `_sage_const_p5 = RealNumber('.5') ⏎ a if.5else_sage_const_p5 ` | `_sage_const_p5 = RealNumber('.5') ⏎ a if _sage_const_p5 else _sage_const_p5 ` |
| `from\ ⏎ .\ ⏎ import\ ⏎ x` | `from.importx` | `from.import x` |
| `from\ ⏎ .\ ⏎ import\ ⏎ x` file | `from.importx` | `from.import x` |
| `from a import\ ⏎ x` | `from a importx` | `from a import x` |
| `from a import\ ⏎ x` file | `from a importx` | `from a import x` |
| `5r\ ⏎ .real` | `5.real` | `5 .real` |
| `1if\ ⏎ 2else\ ⏎ 3` | `1if2elseInteger(3)` | `Integer(1)if Integer(2)else Integer(3)` |
| `1if\ ⏎ 2else\ ⏎ 3` file | `_sage_const_3 = Integer(3) ⏎ 1if2else_sage_const_3 ` | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ _sage_const_1 if _sage_const_2 else _sage_const_3 ` |
| `return\ ⏎ f'{1}'` | `returnf'{Integer(1)}'` | `return f'{Integer(1)}'` |
| `return\ ⏎ f'{1}'` file | `_sage_const_1 = Integer(1) ⏎ returnf'{_sage_const_1 }'` | `_sage_const_1 = Integer(1) ⏎ return f'{_sage_const_1 }'` |
| `x or\ ⏎ r'a'` | `x orr'a'` | `x or r'a'` |
| `x or\ ⏎ r'a'` file | `x orr'a'` | `x or r'a'` |
| `time x ␍ ⏎ 5` file | `_sage_const_5 = Integer(5) ⏎ __time__ = cputime(); __wall__ = walltime(); x ⏎ ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ _sage_const_5 ` | `_sage_const_5 = Integer(5) ⏎ __time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ _sage_const_5 ` |
| `time x ␍ ⏎ 5` do_time | `__time__ = cputime(); __wall__ = walltime(); x ␍; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ Integer(5)` | `__time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ␍ ⏎ Integer(5)` |
| `raise ...from ...` | `raise Ellipsisfrom Ellipsis` | `raise Ellipsis from Ellipsis` |
| `raise ...from ...` numeric_literals | `raise Ellipsisfrom Ellipsis` | `raise Ellipsis from Ellipsis` |
| `raise ...from ...` file | `raise Ellipsisfrom Ellipsis` | `raise Ellipsis from Ellipsis` |
| `raise ...from ...` file numeric_literals | `raise Ellipsisfrom Ellipsis` | `raise Ellipsis from Ellipsis` |
| `raise E from...` | `raise E fromEllipsis` | `raise E from Ellipsis` |
| `raise E from...` numeric_literals | `raise E fromEllipsis` | `raise E from Ellipsis` |
| `raise E from...` file | `raise E fromEllipsis` | `raise E from Ellipsis` |
| `raise E from...` file numeric_literals | `raise E fromEllipsis` | `raise E from Ellipsis` |
| `2r.real` file numeric_literals | `2.real` | `2 .real` |
| `raise ...\ ⏎ from E` | `raise Ellipsisfrom E` | `raise Ellipsis from E` |
| `raise ...\ ⏎ from E` file | `raise Ellipsisfrom E` | `raise Ellipsis from E` |
| `x if ...\ ⏎ else y` | `x if Ellipsiselse y` | `x if Ellipsis else y` |
| `x if ...\ ⏎ else y` file | `x if Ellipsiselse y` | `x if Ellipsis else y` |
| `0x1r\ ⏎ and x` | `0x1and x` | `0x1 and x` |
| `x or\ ⏎ ...` | `x orEllipsis` | `x or Ellipsis` |
| `x or\ ⏎ ...` file | `x orEllipsis` | `x or Ellipsis` |
| `x\ ⏎ if y else z` | `xif y else z` | `x if y else z` |
| `x\ ⏎ if y else z` file | `xif y else z` | `x if y else z` |
| `5\ ⏎ .real` numeric_literals | `5.real` | `5 .real` |
| `time x ␍` do_time | `__time__ = cputime(); __wall__ = walltime(); x ␍; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `__time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ␍` |
| `time x ␍` file | `__time__ = cputime(); __wall__ = walltime(); x ⏎ ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `__time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `time x ␍ ⏎ ` do_time | `__time__ = cputime(); __wall__ = walltime(); x ␍; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ ` | `__time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ␍ ⏎ ` |
| `time x ␍ ⏎ ` file | `__time__ = cputime(); __wall__ = walltime(); x ⏎ ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `__time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `from .. import a ⏎ y = [1..3]` | `from .. import a ⏎ y = [Integer(1)..Integer(3)]` | `from .. import a ⏎ y = (ellipsis_range(Integer(1),Ellipsis,Integer(3)))` |
| `from .. import a ⏎ y = [1..3]` file | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ from .. import a ⏎ y = [_sage_const_1 .._sage_const_3 ]` | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ from .. import a ⏎ y = (ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_3 ))` |
| `from .. import a ⏎ y = [1..3]` do_time | `from .. import a ⏎ y = [Integer(1)..Integer(3)]` | `from .. import a ⏎ y = (ellipsis_range(Integer(1),Ellipsis,Integer(3)))` |
| `y = [1..3] ⏎ from .. import a` | `y = [Integer(1)..Integer(3)] ⏎ from .. import a` | `y = (ellipsis_range(Integer(1),Ellipsis,Integer(3))) ⏎ from .. import a` |
| `y = [1..3] ⏎ from .. import a` file | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ y = [_sage_const_1 .._sage_const_3 ] ⏎ from .. import a` | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ y = (ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_3 )) ⏎ from .. import a` |
| `y = [1..3] ⏎ from .. import a` do_time | `y = [Integer(1)..Integer(3)] ⏎ from .. import a` | `y = (ellipsis_range(Integer(1),Ellipsis,Integer(3))) ⏎ from .. import a` |
| `y = f(1..3) ⏎ from .. import a ⏎ x[1..2] ⏎ ...` | `y = f(Integer(1)..Integer(3)) ⏎ from .. import a ⏎ x[Integer(1)..Integer(2)] ⏎ ...` | `y = f(ellipsis_iter(Integer(1),Ellipsis,Integer(3))) ⏎ from .. import a ⏎ x(ellipsis_range(Integer(1),Ellipsis,Integer(2))) ⏎ ...` |
| `y = f(1..3) ⏎ from .. import a ⏎ x[1..2] ⏎ ...` file | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2) ⏎ y = f(_sage_const_1 .._sage_const_3 ) ⏎ from .. import a ⏎ x[_sage_const_1 .._sage_const_2 ] ⏎ ...` | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2) ⏎ y = f(ellipsis_iter(_sage_const_1 ,Ellipsis,_sage_const_3 )) ⏎ from .. import a ⏎ x(ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_2 )) ⏎ ...` |
| `y = f(1..3) ⏎ from .. import a ⏎ x[1..2] ⏎ ...` do_time | `y = f(Integer(1)..Integer(3)) ⏎ from .. import a ⏎ x[Integer(1)..Integer(2)] ⏎ ...` | `y = f(ellipsis_iter(Integer(1),Ellipsis,Integer(3))) ⏎ from .. import a ⏎ x(ellipsis_range(Integer(1),Ellipsis,Integer(2))) ⏎ ...` |
| `from .. import (a, ⏎ b) ⏎ x = ...; (1..n); 'a..b'` | `from .. import (a, ⏎ b) ⏎ x = ...; (Integer(1)..n); 'a..b'` | `from .. import (a, ⏎ b) ⏎ x = ...; (ellipsis_iter(Integer(1),Ellipsis,n)); 'a..b'` |
| `from .. import (a, ⏎ b) ⏎ x = ...; (1..n); 'a..b'` file | `_sage_const_1 = Integer(1) ⏎ from .. import (a, ⏎ b) ⏎ x = ...; (_sage_const_1 ..n); 'a..b'` | `_sage_const_1 = Integer(1) ⏎ from .. import (a, ⏎ b) ⏎ x = ...; (ellipsis_iter(_sage_const_1 ,Ellipsis,n)); 'a..b'` |
| `from .. import (a, ⏎ b) ⏎ x = ...; (1..n); 'a..b'` do_time | `from .. import (a, ⏎ b) ⏎ x = ...; (Integer(1)..n); 'a..b'` | `from .. import (a, ⏎ b) ⏎ x = ...; (ellipsis_iter(Integer(1),Ellipsis,n)); 'a..b'` |
| `from .... import a; ...` | `from Ellipsis. import a; Ellipsis` | `from .... import a; Ellipsis` |
| `from .... import a; ...` file | `from Ellipsis. import a; Ellipsis` | `from .... import a; Ellipsis` |
| `from .... import a; ...` do_time | `from Ellipsis. import a; Ellipsis` | `from .... import a; Ellipsis` |
| `time ... ⏎ from .. import a` file | `time ... ⏎ from .. import a` | `__time__ = cputime(); __wall__ = walltime(); ...; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ from .. import a` |
| `time ... ⏎ from .. import a` do_time | `time ... ⏎ from .. import a` | `__time__ = cputime(); __wall__ = walltime(); ...; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ from .. import a` |
| `from .. import a; f(..., 1..3)` | `from .. import a; f(..., Integer(1)..Integer(3))` | `from .. import a; f(ellipsis_iter(..., Integer(1),Ellipsis,Integer(3)))` |
| `from .. import a; f(..., 1..3)` file | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ from .. import a; f(..., _sage_const_1 .._sage_const_3 )` | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ from .. import a; f(ellipsis_iter(..., _sage_const_1 ,Ellipsis,_sage_const_3 ))` |
| `from .. import a; f(..., 1..3)` do_time | `from .. import a; f(..., Integer(1)..Integer(3))` | `from .. import a; f(ellipsis_iter(..., Integer(1),Ellipsis,Integer(3)))` |
| `from .. import a; f(1..3, ...)` | `from .. import a; f(Integer(1)..Integer(3), ...)` | `from .. import a; f(ellipsis_iter(Integer(1),Ellipsis,Integer(3), ...))` |
| `from .. import a; f(1..3, ...)` file | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ from .. import a; f(_sage_const_1 .._sage_const_3 , ...)` | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ from .. import a; f(ellipsis_iter(_sage_const_1 ,Ellipsis,_sage_const_3 , ...))` |
| `from .. import a; f(1..3, ...)` do_time | `from .. import a; f(Integer(1)..Integer(3), ...)` | `from .. import a; f(ellipsis_iter(Integer(1),Ellipsis,Integer(3), ...))` |
| `time  import math ⏎ time f(x) = x^2 ⏎ return x.1.2 ⏎ ` do_time | `__time__ = cputime(); __wall__ = walltime(); import math; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ __time__ = cputime(); __wall__ = walltime(); __tmp__=var("x"); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))); f = symbolic_expression(x**Integer(2)).function(x) ⏎ return x.gen(1).2 ⏎ ` | `__time__ = cputime(); __wall__ = walltime(); import math; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ __time__ = cputime(); __wall__ = walltime(); __tmp__=var("x"); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))); f = symbolic_expression(x**Integer(2)).function(x) ⏎ return x.gen(1).gen(2) ⏎ ` |
| `type X = (a)(b);  ` do_time | `type*X = (a)*(b);  ` | `type X = (a)*(b);  ` |
| `raise E(007) from x.1.2 ⏎ x: ZZ = not 2 ⏎ ` file | `_sage_const_007 = Integer(7); _sage_const_2 = Integer(2) ⏎ raise E(_sage_const_007 ) from x.gen(1).2 ⏎ x: ZZ = not _sage_const_2 ` | `_sage_const_007 = Integer(7); _sage_const_2 = Integer(2) ⏎ raise E(_sage_const_007 ) from x.gen(1).gen(2) ⏎ x: ZZ = not _sage_const_2 ` |
| `for i in 1_000: y += u'2' ␍ ⏎ time return 'a^2' ␍ ⏎ ` file | `_sage_const_1_000 = Integer(1_000) ⏎ for i in _sage_const_1_000 : y += u'2' ⏎ __time__ = cputime(); __wall__ = walltime(); return 'a^2' ⏎ ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `_sage_const_1_000 = Integer(1_000) ⏎ for i in _sage_const_1_000 : y += u'2' ⏎ __time__ = cputime(); __wall__ = walltime(); return 'a^2'; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `raise\ ⏎ E(a^^b) from é^2 ␍ ⏎ del x` do_time | `raiseE(a^b) from é**Integer(2) ␍ ⏎ del x` | `raise E(a^b) from é**Integer(2) ␍ ⏎ del x` |
| `import math ⏎ assert f"{x.1:>{5}}", 1_000 ⏎ for i in t'{2^2}': R.<x,y> = PolynomialRing(QQ, 2)` do_time | `import math ⏎ assert f"{x.gen(1):>{Integer(5)}}", Integer(1)*_000 ⏎ for i in t'{2^2}': R.<x,y> = PolynomialRing(QQ, Integer(2))` | `import math ⏎ assert f"{x.gen(1):>{Integer(5)}}", Integer(1)*_000 ⏎ for i in t'{2^2}': R = PolynomialRing(QQ, Integer(2), names=('x', 'y',)); (x, y,) = R._first_ngens(2)` |
| `time assert u'2', [1, ␍ ⏎ 2] ⏎ global x ⏎ R.<x>=ZZ[]` file | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ __time__ = cputime(); __wall__ = walltime(); assert u'2', [_sage_const_1 , ⏎ ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ _sage_const_2 ] ⏎ global x ⏎ R = ZZ['x']; (x,) = R._first_ngens(1)` | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ __time__ = cputime(); __wall__ = walltime(); assert u'2', [_sage_const_1 , ⏎ _sage_const_2 ]; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ global x ⏎ R = ZZ['x']; (x,) = R._first_ngens(1)` |
| `(1..n) ⏎ from .. import a` file | `_sage_const_1 = Integer(1) ⏎ (_sage_const_1 ..n) ⏎ from .. import a` | `_sage_const_1 = Integer(1) ⏎ (ellipsis_iter(_sage_const_1 ,Ellipsis,n)) ⏎ from .. import a` |
| `x: ZZ = time# time x ⏎ import math ⏎ time @dec ⏎ def f(): R.<x,y> = PolynomialRing(QQ, 2)` file | `_sage_const_2 = Integer(2) ⏎ x: ZZ = time# time x ⏎ import math ⏎ time @dec ⏎ def f(): R.<x,y> = PolynomialRing(QQ, _sage_const_2 )` | `_sage_const_2 = Integer(2) ⏎ x: ZZ = time# time x ⏎ import math ⏎ time @dec ⏎ def f(): R = PolynomialRing(QQ, _sage_const_2 , names=('x', 'y',)); (x, y,) = R._first_ngens(2)` |
| `class A: import math   ⏎ def f(x, y=2^3): R.<x> = QQ[] ⏎ print(007, (a)(b)) ; ⏎ ` do_time | `class A: import math   ⏎ def f(x, y=Integer(2)**Integer(3)): R.<x> = QQ[] ⏎ print(Integer(7), (a)(b)) ; ⏎ ` | `class A: import math   ⏎ def f(x, y=Integer(2)**Integer(3)): R = QQ['x']; (x,) = R._first_ngens(1) ⏎ print(Integer(7), (a)(b)) ; ⏎ ` |
| `del x ⏎ async def f(): g( t ) = t.0` do_time | `del x ⏎ async def f(): g( t ) = t.gen(0)` | `del x ⏎ async def f(): __tmp__=var("t"); g = symbolic_expression(t.gen(0)).function(t)` |
| `y = ZZ['x'] + 5.gcd(3) \ ⏎  ⏎ while a^^b: R.<x> = f(1..3)` file | `_sage_const_5 = Integer(5); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1) ⏎ y = ZZ['x'] + _sage_const_5 .gcd(_sage_const_3 )  ⏎ while a^b: R.<x> = f(ellipsis_iter(_sage_const_1 ,Ellipsis,_sage_const_3 ))` | `_sage_const_5 = Integer(5); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1) ⏎ y = ZZ['x'] + _sage_const_5 .gcd(_sage_const_3 )  ⏎ while a^b: R = f(ellipsis_iter(_sage_const_1 ,Ellipsis,_sage_const_3 ), names=('x',)); (x,) = R._first_ngens(1)` |
| `match ...: ⏎     case 2.5r \| 3: R.<x>=ZZ[]` do_time ignore_prompts | `match Ellipsis: ⏎     case 2.5 \| Integer(3): R.<x>=ZZ[]` | `match Ellipsis: ⏎     case 2.5 \| 3: R = ZZ['x']; (x,) = R._first_ngens(1)` |
| `x ⏎ for i in a[1:2,...]: R.<x>=ZZ[]` file | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ x ⏎ for i in a[_sage_const_1 :_sage_const_2 ,Ellipsis]: R.<x>=ZZ[]` | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ x ⏎ for i in a[_sage_const_1 :_sage_const_2 ,Ellipsis]: R = ZZ['x']; (x,) = R._first_ngens(1)` |
| `match 1\ ⏎ +2: ␍ ⏎     case [1r, *_] if x^2: pass ␍ ⏎     case {2r: x}: R.<x> = QQ[['x']]` file | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ match _sage_const_1 +_sage_const_2 : ⏎     case [1 , *_] if x**_sage_const_2 : pass ⏎     case {2 : x}: R.<x> = QQ[['x']]` | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ match _sage_const_1 +_sage_const_2 : ⏎     case [1 , *_] if x**_sage_const_2 : pass ⏎     case {2 : x}: R = QQ[['x']]; (x,) = R._first_ngens(1)` |
| `global x ⏎ def f(x, y=2^3): ⏎     def f(x, y=2^3): A.<x> = B = QQ[]` | `global x ⏎ def f(x, y=Integer(2)**Integer(3)): ⏎     def f(x, y=Integer(2)**Integer(3)): A.<x> = B = QQ[]` | `global x ⏎ def f(x, y=Integer(2)**Integer(3)): ⏎     def f(x, y=Integer(2)**Integer(3)): A = B = QQ['x']; (x,) = A._first_ngens(1)` |
| `async def f(): g( t ) = t.0 ⏎ ` numeric_literals | `async def f(): g( t ) = t.gen(0) ⏎ ` | `async def f(): __tmp__=var("t"); g = symbolic_expression(t.gen(0)).function(t) ⏎ ` |
| `R.<x>=ZZ[] ⏎ match x\ ⏎ .y: ⏎     case 2r\ ⏎ if x^2: return x is not 2	# é` do_time | `R = ZZ['x']; (x,) = R._first_ngens(1) ⏎ match*x.y: ⏎     case*2if x**Integer(2): return x is not Integer(2)	# é` | `R = ZZ['x']; (x,) = R._first_ngens(1) ⏎ match x.y: ⏎     case 2 if x**Integer(2): return x is not Integer(2)	# é` |
| `x: ZZ = [1..3] ⏎ @dec ⏎ def f(): ⏎     from . import a ⏎ time @dec ⏎ def f(): from .. import a` do_time | `x: ZZ = [Integer(1)..Integer(3)] ⏎ @dec ⏎ def f(): ⏎     from . import a ⏎ time @dec ⏎ def f(): from .. import a` | `x: ZZ = (ellipsis_range(Integer(1),Ellipsis,Integer(3))) ⏎ @dec ⏎ def f(): ⏎     from . import a ⏎ time @dec ⏎ def f(): from .. import a` |
| `class A: ⏎     raise E(é^2) from 2^3 ⏎ 2^3 ⏎ class A: f(x) = 2 if x else 3 ⏎ ` file | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ class A: ⏎     raise E(é**_sage_const_2 ) from _sage_const_2 **_sage_const_3  ⏎ _sage_const_2 **_sage_const_3  ⏎ class A: f(x) = _sage_const_2  if x else _sage_const_3 ` | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ class A: ⏎     raise E(é**_sage_const_2 ) from _sage_const_2 **_sage_const_3  ⏎ _sage_const_2 **_sage_const_3  ⏎ class A: __tmp__=var("x"); f = symbolic_expression(_sage_const_2  if x else _sage_const_3 ).function(x)` |
| `time R.<x,y> = PolynomialRing(QQ, 2) \ ␍ ⏎  ␍ ⏎ time return '%s'%2` do_time | `__time__ = cputime(); __wall__ = walltime(); R = PolynomialRing(QQ, Integer(2)) \; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))); (x, y,) = R._first_ngens(2) ⏎  ␍ ⏎ __time__ = cputime(); __wall__ = walltime(); return '%s'%Integer(2); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `__time__ = cputime(); __wall__ = walltime(); R = PolynomialRing(QQ, Integer(2), names=('x', 'y',)); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))); (x, y,) = R._first_ngens(2) ␍ ⏎ __time__ = cputime(); __wall__ = walltime(); return '%s'%Integer(2); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `while f"{2^3}": ⏎     raise E(b'2^3') from x[1..3,step=2] ⏎ from .. import a` file numeric_literals | `while f"{Integer(2)**Integer(3)}": ⏎     raise E(b'2^3') from x[Integer(1)..Integer(3),step=Integer(2)] ⏎ from .. import a` | `while f"{Integer(2)**Integer(3)}": ⏎     raise E(b'2^3') from x(ellipsis_range(Integer(1),Ellipsis,Integer(3),step=Integer(2))) ⏎ from .. import a` |
| `time from . import a ␍` do_time | `__time__ = cputime(); __wall__ = walltime(); from . import a ␍; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `__time__ = cputime(); __wall__ = walltime(); from . import a; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ␍` |
| `f"{x.1:>{5}}"; 1e5r ⏎ from .. import\ ⏎ a ⏎ type X = rf'{2^2}\d' ⏎ ` file | `_sage_const_5 = Integer(5); _sage_const_2 = Integer(2) ⏎ f"{x.gen(1):>{_sage_const_5 }}"; 1e5  ⏎ from .. importa ⏎ type X = rf'{_sage_const_2 **_sage_const_2 }\d'` | `_sage_const_5 = Integer(5); _sage_const_2 = Integer(2) ⏎ f"{x.gen(1):>{_sage_const_5 }}"; 1e5  ⏎ from .. import a ⏎ type X = rf'{_sage_const_2 **_sage_const_2 }\d'` |
| `match t'{2^2}': ⏎     case 2 if x^2: K.<a> = NumberField(x^2+1) ⏎     case 2.5r \| 3: x ⏎ x` do_time | `match t'{2^2}': ⏎     case Integer(2) if x**Integer(2): K.<a> = NumberField(x**Integer(2)+Integer(1)) ⏎     case 2.5 \| Integer(3): x ⏎ x` | `match t'{2^2}': ⏎     case 2 if x**Integer(2): K = NumberField(x**Integer(2)+Integer(1), names=('a',)); (a,) = K._first_ngens(1) ⏎     case 2.5 \| 3: x ⏎ x` |
| `while {1:2, 3:x^2}: ⏎     from .. import a ⏎     assert 0x1f, 1_000 ⏎ x\ ⏎ .y; (1..n) ⏎ ` do_time | `while {Integer(1):Integer(2), Integer(3):x**Integer(2)}: ⏎     from .. import a ⏎     assert Integer(0x1f), Integer(1_000) ⏎ x.y; (Integer(1)..n) ⏎ ` | `while {Integer(1):Integer(2), Integer(3):x**Integer(2)}: ⏎     from .. import a ⏎     assert Integer(0x1f), Integer(1_000) ⏎ x.y; (ellipsis_iter(Integer(1),Ellipsis,n)) ⏎ ` |
| `time assert (x := 2), [1..3] ␍ ⏎ ` file | `_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ __time__ = cputime(); __wall__ = walltime(); assert (x := _sage_const_2 ), (ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_3 )) ⏎ ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ __time__ = cputime(); __wall__ = walltime(); assert (x := _sage_const_2 ), (ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_3 )); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `return f"{2^3}" ⏎ time  y = z = [1, ␍ ⏎ 2]` file | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1) ⏎ return f"{_sage_const_2 **_sage_const_3 }" ⏎ __time__ = cputime(); __wall__ = walltime(); y = z = [_sage_const_1 , ⏎ ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ _sage_const_2 ]` | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1) ⏎ return f"{_sage_const_2 **_sage_const_3 }" ⏎ __time__ = cputime(); __wall__ = walltime(); y = z = [_sage_const_1 , ⏎ _sage_const_2 ]; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `time  from . import a ␍ ⏎ ` file | `__time__ = cputime(); __wall__ = walltime(); from . import a ⏎ ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `__time__ = cputime(); __wall__ = walltime(); from . import a; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `time from . import a ⏎ time print([1, ␍ ⏎ 2], 007)	# é` file | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_007 = Integer(7) ⏎ __time__ = cputime(); __wall__ = walltime(); from . import a; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ __time__ = cputime(); __wall__ = walltime(); print([_sage_const_1 , ⏎ ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ _sage_const_2 ], _sage_const_007 )	# é` | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_007 = Integer(7) ⏎ __time__ = cputime(); __wall__ = walltime(); from . import a; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ __time__ = cputime(); __wall__ = walltime(); print([_sage_const_1 , ⏎ _sage_const_2 ], _sage_const_007 )	; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))# é` |
| `type X = f"{x.1:>{5}}" ⏎ y = z =\ ⏎ [1, ␍ ⏎ 2] ⏎ ` do_time | `type*X = f"{x.gen(1):>{Integer(5)}}" ⏎ y = z =[Integer(1), ␍ ⏎ Integer(2)] ⏎ ` | `type X = f"{x.gen(1):>{Integer(5)}}" ⏎ y = z =[Integer(1), ␍ ⏎ Integer(2)] ⏎ ` |
| `class\ ⏎ A: ⏎     x` | `classA: ⏎     x` | `class A: ⏎     x` |
| `f(x) = x^2; f(x) = 2 if x else\ ⏎ 3 ⏎ ` | `__tmp__=var("x"); f = symbolic_expression(x**Integer(2)).function(x); __tmp__=var("x"); f = symbolic_expression(Integer(2) if x elseInteger(3)).function(x) ⏎ ` | `__tmp__=var("x"); f = symbolic_expression(x**Integer(2)).function(x); __tmp__=var("x"); f = symbolic_expression(Integer(2) if x else Integer(3)).function(x) ⏎ ` |
| `time x: ZZ = time^2 ␍ ⏎ class A: ␍ ⏎     time global x ␍ ⏎     from ... import a` do_time | `__time__ = cputime(); __wall__ = walltime(); x: ZZ = time**Integer(2) ␍; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ class A: ␍ ⏎     __time__ = cputime(); __wall__ = walltime(); global x ␍; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎     from Ellipsis import a` | `__time__ = cputime(); __wall__ = walltime(); x: ZZ = time**Integer(2); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ␍ ⏎ class A: ␍ ⏎     __time__ = cputime(); __wall__ = walltime(); global x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ␍ ⏎     from ... import a` |
| `for x in y z: pass` | `for x in y z: pass` | `for x in y*z: pass` |
| `if x y: pass` | `if x y: pass` | `if x*y: pass` |
| `not x y` | `not x y` | `not x*y` |
| `for i in x y: pass` | `for i in x y: pass` | `for i in x*y: pass` |
| `await x y` | `await x y` | `await x*y` |
| `a = not x y` | `a = not x y` | `a = not x*y` |
| `[not x y]` | `[not x y]` | `[not x*y]` |
| `(await x y)` | `(await x y)` | `(await x*y)` |
| `a not in x y` | `a not in x y` | `a not in x*y` |
| `a is not x y` | `a is not x y` | `a is not x*y` |
| `if a and x y: pass` | `if a and x y: pass` | `if a and x*y: pass` |
| `t = await x y` | `t = await x y` | `t = await x*y` |
| `u v; await x y` | `u*v; await x y` | `u*v; await x*y` |
| `await x y z` | `await x y*z` | `await x*y*z` |
| `await x 2` | `await x Integer(2)` | `await x*Integer(2)` |
| `await x y + z w` | `await x y + z*w` | `await x*y + z*w` |
| `await x y^2` | `await x y**Integer(2)` | `await x*y**Integer(2)` |
| `await x  y` | `await x  y` | `await x*y` |
| `if x y z: pass` | `if x y*z: pass` | `if x*y*z: pass` |
| `if x 2: pass` | `if x Integer(2): pass` | `if x*Integer(2): pass` |
| `if x y + z w: pass` | `if x y + z*w: pass` | `if x*y + z*w: pass` |
| `if x y^2: pass` | `if x y**Integer(2): pass` | `if x*y**Integer(2): pass` |
| `if x  y: pass` | `if x  y: pass` | `if x*y: pass` |
| `t = not x y` | `t = not x y` | `t = not x*y` |
| `(not x y)` | `(not x y)` | `(not x*y)` |
| `u v; not x y` | `u*v; not x y` | `u*v; not x*y` |
| `not x y z` | `not x y*z` | `not x*y*z` |
| `not x 2` | `not x Integer(2)` | `not x*Integer(2)` |
| `not x y + z w` | `not x y + z*w` | `not x*y + z*w` |
| `not x y^2` | `not x y**Integer(2)` | `not x*y**Integer(2)` |
| `not x  y` | `not x  y` | `not x*y` |
| `t = a is not x y` | `t = a is not x y` | `t = a is not x*y` |
| `(a is not x y)` | `(a is not x y)` | `(a is not x*y)` |
| `u v; a is not x y` | `u*v; a is not x y` | `u*v; a is not x*y` |
| `a is not x y z` | `a is not x y*z` | `a is not x*y*z` |
| `a is not x 2` | `a is not x Integer(2)` | `a is not x*Integer(2)` |
| `a is not x y + z w` | `a is not x y + z*w` | `a is not x*y + z*w` |
| `a is not x y^2` | `a is not x y**Integer(2)` | `a is not x*y**Integer(2)` |
| `a is not x  y` | `a is not x  y` | `a is not x*y` |
| `t = a not in x y` | `t = a not in x y` | `t = a not in x*y` |
| `(a not in x y)` | `(a not in x y)` | `(a not in x*y)` |
| `u v; a not in x y` | `u*v; a not in x y` | `u*v; a not in x*y` |
| `a not in x y z` | `a not in x y*z` | `a not in x*y*z` |
| `a not in x 2` | `a not in x Integer(2)` | `a not in x*Integer(2)` |
| `a not in x y + z w` | `a not in x y + z*w` | `a not in x*y + z*w` |
| `a not in x y^2` | `a not in x y**Integer(2)` | `a not in x*y**Integer(2)` |
| `a not in x  y` | `a not in x  y` | `a not in x*y` |
| `raise e from x y` | `raise e from x y` | `raise e from x*y` |
| `u v; raise e from x y` | `u*v; raise e from x y` | `u*v; raise e from x*y` |
| `raise e from x y z` | `raise e from x y*z` | `raise e from x*y*z` |
| `raise e from x 2` | `raise e from x Integer(2)` | `raise e from x*Integer(2)` |
| `raise e from x y + z w` | `raise e from x y + z*w` | `raise e from x*y + z*w` |
| `raise e from x y^2` | `raise e from x y**Integer(2)` | `raise e from x*y**Integer(2)` |
| `raise e from x  y` | `raise e from x  y` | `raise e from x*y` |
| `for i in x y z: pass` | `for i in x y*z: pass` | `for i in x*y*z: pass` |
| `for i in x 2: pass` | `for i in x Integer(2): pass` | `for i in x*Integer(2): pass` |
| `for i in x y + z w: pass` | `for i in x y + z*w: pass` | `for i in x*y + z*w: pass` |
| `for i in x y^2: pass` | `for i in x y**Integer(2): pass` | `for i in x*y**Integer(2): pass` |
| `for i in x  y: pass` | `for i in x  y: pass` | `for i in x*y: pass` |
| `match x y: ⏎   case 1: pass` | `match*x*y: ⏎   case*Integer(1): pass` | `match x*y: ⏎   case 1: pass` |
| `match x y z: ⏎   case 1: pass` | `match*x*y*z: ⏎   case*Integer(1): pass` | `match x*y*z: ⏎   case 1: pass` |
| `match x 2: ⏎   case 1: pass` | `match*x*Integer(2): ⏎   case*Integer(1): pass` | `match x*Integer(2): ⏎   case 1: pass` |
| `match x y + z w: ⏎   case 1: pass` | `match*x*y + z*w: ⏎   case*Integer(1): pass` | `match x*y + z*w: ⏎   case 1: pass` |
| `match x y^2: ⏎   case 1: pass` | `match*x*y**Integer(2): ⏎   case*Integer(1): pass` | `match x*y**Integer(2): ⏎   case 1: pass` |
| `match f(x) y: ⏎   case 1: pass` | `match*f(x)*y: ⏎   case*Integer(1): pass` | `match f(x)*y: ⏎   case 1: pass` |
| `match 2 x: ⏎   case 1: pass` | `match*Integer(2)*x: ⏎   case*Integer(1): pass` | `match Integer(2)*x: ⏎   case 1: pass` |
| `match x  y: ⏎   case 1: pass` | `match*x*y: ⏎   case*Integer(1): pass` | `match x*y: ⏎   case 1: pass` |
| `R.<x> = S if c else f(1,)` | `R = S if c else f(Integer(1),, names=('x',)); (x,) = R._first_ngens(1)` | `R = S if c else f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = S if c else f(i for i in y)` | `R = S if c else f(i for i in y, names=('x',)); (x,) = R._first_ngens(1)` | `R = S if c else f((i for i in y), names=('x',)); (x,) = R._first_ngens(1)` |
| `x.00.0` | `x.gen(00).0` | `x.gen(00).gen(0)` |
| `5r. x` | `5. x` | `5 . x` |
| `5r.real` | `5.real` | `5 .real` |
| `5r.x` | `5.x` | `5 .x` |
| `5r.e` | `5.e` | `5 .e` |
| `5r.e+5` | `5.e+Integer(5)` | `5.e+5` |
| `5r.r` | `5.r` | `5 .r` |
| `5r.E` | `5.E` | `5 .E` |
| `x.00if 1 else 2` | `x.gen(00)if*Integer(1) else Integer(2)` | `x.gen(00)if Integer(1) else Integer(2)` |
| `5r.5if x else 2` | `5.5if*x else Integer(2)` | `5.5if x else Integer(2)` |
| `R.0.0` | `R.gen(0).0` | `R.gen(0).gen(0)` |
| `R.00.0` | `R.gen(00).0` | `R.gen(00).gen(0)` |
| `R.0.00` | `R.gen(0).00` | `R.gen(0).gen(00)` |
| `S.1.0` | `S.gen(1).0` | `S.gen(1).gen(0)` |
| `S.0.1` | `S.gen(0).1` | `S.gen(0).gen(1)` |
| `5L.real` | `5.real` | `5 .real` |
| `5R.real` | `5.real` | `5 .real` |
| `5r.bit_length()` | `5.bit_length()` | `5 .bit_length()` |
| `R.<x> = S or f(1,)` | `R = S or f(Integer(1),, names=('x',)); (x,) = R._first_ngens(1)` | `R = S or f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = S or f(t for t in [])` | `R = S or f(t for t in [], names=('x',)); (x,) = R._first_ngens(1)` | `R = S or f((t for t in []), names=('x',)); (x,) = R._first_ngens(1)` |
| `5r.e5r` | `5.e5r` | `5 .e5r` |
| `5r.R` | `5.R` | `5 .R` |
| `5r.L` | `5.L` | `5 .L` |
| `5r.jr` | `5.jr` | `5 .jr` |
| `5r.rr` | `5.rr` | `5 .rr` |
| `5r._5` | `5._5` | `5 ._5` |
| `5r. real` | `5. real` | `5 . real` |
| `5r.imag` | `5.imag` | `5 .imag` |
| `5r.__class__` | `5.__class__` | `5 .__class__` |
| `5r.a` | `5.a` | `5 .a` |
| `R.00.5` | `R.gen(00).5` | `R.gen(00).gen(5)` |
| `return x if y else z w` | `return x if y else z w` | `return x if y else z*w` |
| `[f(x y) for x in a b if c d]` | `[f(x*y) for x in a b if c*d]` | `[f(x*y) for x in a*b if c*d]` |
| `if x in a b and c d: pass` | `if x in a b and c*d: pass` | `if x in a*b and c*d: pass` |
| `if x y and z w: pass` | `if x y and z*w: pass` | `if x*y and z*w: pass` |
| `if c: R.<x> = S or f(1)` | `if c: R.<x> = S or f(Integer(1))` | `if c: R = S or f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` |
| `if c: R.<x>, a = b, c` | `if c: R.<x>, a = b, c` | `if c: R, a  = b, c; (x,) = R._first_ngens(1)` |
| `if c: f(x) = x,` | `if c: f(x) = x,` | `if c: __tmp__=var("x"); f = symbolic_expression(x,).function(x)` |
| `R.<x> = S if c else f(1,) ⏎ ` file | `_sage_const_1 = Integer(1) ⏎ R = S if c else f(_sage_const_1 ,, names=('x',)); (x,) = R._first_ngens(1)` | `_sage_const_1 = Integer(1) ⏎ R = S if c else f(_sage_const_1 , names=('x',)); (x,) = R._first_ngens(1)` |
| `R.<x> = S if c else f(i for i in y) ⏎ ` file | `R = S if c else f(i for i in y, names=('x',)); (x,) = R._first_ngens(1)` | `R = S if c else f((i for i in y), names=('x',)); (x,) = R._first_ngens(1)` |
| `5r.0 ⏎ ` file | `5 .0` | `5.0 ` |
| `5r.5r ⏎ ` file | `5 .5 ` | `5.5 ` |
| `5r. ⏎ ` file | `5 .` | `5. ` |
| `5r.0 + 1 ⏎ ` file | `_sage_const_1 = Integer(1) ⏎ 5 .0 + _sage_const_1 ` | `_sage_const_1 = Integer(1) ⏎ 5.0  + _sage_const_1 ` |
| `[5r.0..7] ⏎ ` file | `_sage_const_7 = Integer(7) ⏎ (ellipsis_range(5 .0,Ellipsis,_sage_const_7 ))` | `_sage_const_7 = Integer(7) ⏎ (ellipsis_range(5.0 ,Ellipsis,_sage_const_7 ))` |
| `5r.0.real ⏎ ` file | `5 .0.real` | `5.0 .real` |
| `5r.5j ⏎ ` file | `5 .5j` | `5.5j ` |

### Numbers before a keyword and in patterns, 00, from ... (our choice)
As in the first part: the number is Sage's Integer before a keyword, and Python's in a pattern. Sage's texts Integer() and Integer(_0) lose the digits, and `from Ellipsis import` is another import.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `00` | `Integer()` | `Integer(0)` |
| `1if x else 2` | `1if x else Integer(2)` | `Integer(1)if x else Integer(2)` |
| `1or 2` | `1or Integer(2)` | `Integer(1)or Integer(2)` |
| `5in L` | `5in L` | `Integer(5)in L` |
| `2if x else 3` | `2if x else Integer(3)` | `Integer(2)if x else Integer(3)` |
| `match x: ⏎   case 1: pass` | `match x: ⏎   case Integer(1): pass` | `match x: ⏎   case 1: pass` |
| `from ... import x` | `from Ellipsis import x` | `from ... import x` |
| `0_0` | `Integer(_0)` | `Integer(0)` |
| `0b1 x` | `Integer(0)*b1*x` | `Integer(0b1)*x` |
| `0o7 x` | `Integer(0)*o7*x` | `Integer(0o7)*x` |
| `1_0if x else 3` | `1_0if x else Integer(3)` | `Integer(1_0)if x else Integer(3)` |
| `0x1fif x else 3` | `0x1fif x else Integer(3)` | `Integer(0x1f)if x else Integer(3)` |
| `00_0` | `Integer(_0)` | `Integer(0)` |
| `00_0` | `Integer()*_0` | `Integer(0)*_0` |
| `1jif x else 2` | `1jif x else Integer(2)` | `ComplexNumber(0, '1')if x else Integer(2)` |
| `00.x` | `Integer().x` | `Integer(0).x` |
| `00_x` | `Integer()*_x` | `Integer(0)*_x` |
| `1if x else 2.5` | `1if x else RealNumber('2.5')` | `Integer(1)if x else RealNumber('2.5')` |
| `00` file | `_sage_const_00 = Integer() ⏎ _sage_const_00 ` | `_sage_const_00 = Integer(0) ⏎ _sage_const_00 ` |
| `1if x else 2` file | `_sage_const_2 = Integer(2) ⏎ 1if x else _sage_const_2 ` | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ _sage_const_1 if x else _sage_const_2 ` |
| `match x: ⏎   case 1: pass ⏎ ` file | `_sage_const_1 = Integer(1) ⏎ match x: ⏎   case _sage_const_1 : pass` | `match x: ⏎   case 1: pass` |
| `2E-1if a else b` | `2E-1if a else b` | `RealNumber('2E-1')if a else b` |
| `2E-1if a else b` | `2e-1if a else b` | `RealNumber('2e-1')if a else b` |
| `match x: ⏎     case 2j: pass` | `match x: ⏎     case ComplexNumber(0, '2'): pass` | `match x: ⏎     case 2j: pass` |
| `match x: ⏎     case 3.5: pass` | `match x: ⏎     case RealNumber('3.5'): pass` | `match x: ⏎     case 3.5: pass` |
| `match x: ⏎     case [1r, 2]: pass` | `match x: ⏎     case [1, Integer(2)]: pass` | `match x: ⏎     case [1, 2]: pass` |
| `match x: ⏎     case 0x1f: pass` | `match x: ⏎     case Integer(0x1f): pass` | `match x: ⏎     case 0x1f: pass` |
| `match x: ⏎     case 1e3: pass` | `match x: ⏎     case RealNumber('1e3'): pass` | `match x: ⏎     case 1e3: pass` |
| `match x: ⏎     case 007: pass` | `match x: ⏎     case Integer(7): pass` | `match x: ⏎     case 7: pass` |
| `match x: ⏎     case 2 as y: pass` | `match x: ⏎     case Integer(2) as y: pass` | `match x: ⏎     case 2 as y: pass` |
| `match x: ⏎     case .5: pass` | `match x: ⏎     case RealNumber('.5'): pass` | `match x: ⏎     case .5: pass` |
| `match x: ⏎     case 5.: pass` | `match x: ⏎     case RealNumber('5.'): pass` | `match x: ⏎     case 5.: pass` |
| `match x: ⏎     case 2: pass` file | `_sage_const_2 = Integer(2) ⏎ match x: ⏎     case _sage_const_2 : pass` | `match x: ⏎     case 2: pass` |
| `match 2r: ⏎     case 2: 2r + 2` | `match 2: ⏎     case Integer(2): 2 + Integer(2)` | `match 2: ⏎     case 2: 2 + Integer(2)` |
| `from ... import a` | `from Ellipsis import a` | `from ... import a` |
| `from ... import a` numeric_literals | `from Ellipsis import a` | `from ... import a` |
| `from ... import a` file | `from Ellipsis import a` | `from ... import a` |
| `from ... import a` file numeric_literals | `from Ellipsis import a` | `from ... import a` |
| `from ...a import b` | `from Ellipsisa import b` | `from ...a import b` |
| `from ...a import b` numeric_literals | `from Ellipsisa import b` | `from ...a import b` |
| `from ...a import b` file | `from Ellipsisa import b` | `from ...a import b` |
| `from ...a import b` file numeric_literals | `from Ellipsisa import b` | `from ...a import b` |
| `from ... import a; ...; raise E from ...` | `from Ellipsis import a; Ellipsis; raise E from Ellipsis` | `from ... import a; Ellipsis; raise E from Ellipsis` |
| `from ... import a; ...; raise E from ...` numeric_literals | `from Ellipsis import a; Ellipsis; raise E from Ellipsis` | `from ... import a; Ellipsis; raise E from Ellipsis` |
| `from ... import a; ...; raise E from ...` file | `from Ellipsis import a; Ellipsis; raise E from Ellipsis` | `from ... import a; Ellipsis; raise E from Ellipsis` |
| `from ... import a; ...; raise E from ...` file numeric_literals | `from Ellipsis import a; Ellipsis; raise E from Ellipsis` | `from ... import a; Ellipsis; raise E from Ellipsis` |
| `2if x else 3` file | `_sage_const_3 = Integer(3) ⏎ 2if x else _sage_const_3 ` | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ _sage_const_2 if x else _sage_const_3 ` |
| `from ... import a;   ⏎ import math ⏎ assert x[1..3,step=2], 1\ ⏎ +2 ⏎ ` | `from Ellipsis import a;   ⏎ import math ⏎ assert x(ellipsis_range(Integer(1),Ellipsis,Integer(3),step=Integer(2))), Integer(1)+Integer(2) ⏎ ` | `from ... import a;   ⏎ import math ⏎ assert x(ellipsis_range(Integer(1),Ellipsis,Integer(3),step=Integer(2))), Integer(1)+Integer(2) ⏎ ` |
| `try: ⏎     from ... import a ⏎     time x: ZZ = rf'{2^2}\d' ⏎ except E: from ... import a` do_time numeric_literals | `try: ⏎     from Ellipsis import a ⏎     __time__ = cputime(); __wall__ = walltime(); x: ZZ = rf'{2**2}\d'; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ except E: from Ellipsis import a` | `try: ⏎     from ... import a ⏎     __time__ = cputime(); __wall__ = walltime(); x: ZZ = rf'{2**2}\d'; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ except E: from ... import a` |
| `y = x is not 2 ⏎ with x[1..3,step=2] as x: ⏎     print('%s'%2, 2r) ; ⏎     from ... import a ⏎ ` file | `_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ y = x is not _sage_const_2  ⏎ with x(ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_3 ,step=_sage_const_2 )) as x: ⏎     print('%s'%_sage_const_2 , 2 ) ; ⏎     from Ellipsis import a` | `_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ y = x is not _sage_const_2  ⏎ with x(ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_3 ,step=_sage_const_2 )) as x: ⏎     print('%s'%_sage_const_2 , 2 ) ; ⏎     from ... import a` |
| `from ... import a ⏎ ` file | `from Ellipsis import a` | `from ... import a` |
| `y, z = 1.5, time^2 ⏎ match time^2: ⏎     case 007 if x^2: from . import a ⏎ del x ⏎ ` file | `_sage_const_1p5 = RealNumber('1.5'); _sage_const_2 = Integer(2); _sage_const_007 = Integer(7) ⏎ y, z = _sage_const_1p5 , time**_sage_const_2  ⏎ match time**_sage_const_2 : ⏎     case _sage_const_007  if x**_sage_const_2 : from . import a ⏎ del x` | `_sage_const_1p5 = RealNumber('1.5'); _sage_const_2 = Integer(2) ⏎ y, z = _sage_const_1p5 , time**_sage_const_2  ⏎ match time**_sage_const_2 : ⏎     case 7 if x**_sage_const_2 : from . import a ⏎ del x` |
| `match t'{2^2}': ⏎     case 2: load('a')   ⏎ ` file | `_sage_const_2 = Integer(2) ⏎ match t'{2^2}': ⏎     case _sage_const_2 : load('a')  ` | `match t'{2^2}': ⏎     case 2: load('a')  ` |
| `match 1\ ␍ ⏎ +2: ␍ ⏎     case 2: from .. import a ␍ ⏎     case 'a' if x^2: from . import a ␍ ⏎ ` | `match Integer(1)\ ␍ ⏎ +Integer(2): ␍ ⏎     case Integer(2): from .. import a ␍ ⏎     case 'a' if x**Integer(2): from . import a ␍ ⏎ ` | `match Integer(1)\ ␍ ⏎ +Integer(2): ␍ ⏎     case 2: from .. import a ␍ ⏎     case 'a' if x**Integer(2): from . import a ␍ ⏎ ` |
| `match [1..3]: ⏎  \ ⏎    case (2jr): y = z = -1.e3 \ ⏎  ⏎ raise E(x.12) from 2^3` file | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_1pe3 = RealNumber('1.e3'); _sage_const_2 = Integer(2) ⏎ match (ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_3 )): ⏎     case (2J ): y = z = -_sage_const_1pe3   ⏎ raise E(x.gen(12)) from _sage_const_2 **_sage_const_3 ` | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_1pe3 = RealNumber('1.e3'); _sage_const_2 = Integer(2) ⏎ match (ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_3 )): ⏎  case (2J ): y = z = -_sage_const_1pe3   ⏎ raise E(x.gen(12)) from _sage_const_2 **_sage_const_3 ` |
| `match [i^2 for i in (1..5)]: ⏎     case 2 as z: pass ⏎ type X = rf'{2^2}\d' ⏎ ` | `match [i**Integer(2) for i in (ellipsis_iter(Integer(1),Ellipsis,Integer(5)))]: ⏎     case Integer(2) as z: pass ⏎ type X = rf'{Integer(2)**Integer(2)}\d' ⏎ ` | `match [i**Integer(2) for i in (ellipsis_iter(Integer(1),Ellipsis,Integer(5)))]: ⏎     case 2 as z: pass ⏎ type X = rf'{Integer(2)**Integer(2)}\d' ⏎ ` |
| `f"{2^3}"; 1.5 ⏎ match 3.5r: ⏎     case [1r, *_]: y = 2^3 ⏎     case 2.5r \| 3: type X = (x := 2)` do_time | `f"{Integer(2)**Integer(3)}"; RealNumber('1.5') ⏎ match 3.5: ⏎     case [1, *_]: y = Integer(2)**Integer(3) ⏎     case 2.5 \| Integer(3): type X = (x := Integer(2))` | `f"{Integer(2)**Integer(3)}"; RealNumber('1.5') ⏎ match 3.5: ⏎     case [1, *_]: y = Integer(2)**Integer(3) ⏎     case 2.5 \| 3: type X = (x := Integer(2))` |
| `import math ⏎ from ... import a` file | `import math ⏎ from Ellipsis import a` | `import math ⏎ from ... import a` |
| `from ... import a ⏎ ` | `from Ellipsis import a ⏎ ` | `from ... import a ⏎ ` |
| `R. 00` | `R. Integer()` | `R. Integer(0)` |

### Numbers with 0x, 0o, 0b (our choice)
As in the first part: 0x_ff and 0X_FF are Sage's Integers too, and with implicit multiplication 0b1 stays a number.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `0x_ff` | `0x_ff` | `Integer(0x_ff)` |
| `0X_FF` | `0X_FF` | `Integer(0X_FF)` |
| `0X_FF` | `Integer(0)*X_FF` | `Integer(0X_FF)` |
| `0b1+1` | `Integer(0)*b1+Integer(1)` | `Integer(0b1)+Integer(1)` |
| `f"{0x_ff}"` | `f"{0x_ff}"` | `f"{Integer(0x_ff)}"` |
| `0b1.x` | `Integer(0)*b1.x` | `Integer(0b1).x` |
| `0b_1.x` | `0b_1.x` | `Integer(0b_1).x` |
| `0o_7_2` | `0o_7_2` | `Integer(0o_7_2)` |
| `0x_1` | `0x_1` | `Integer(0x_1)` |

### Letters that Python joins (our choice)
Python reads 𝑥, ⅷ and µ as the names x, viii and μ, and f(𝑥) = 𝑥 is a function of x: var gets that name. In R.<𝑥> = v the text has the letters as typed, as Sage's.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `f(𝑥) = 𝑥 + 1` | `__tmp__=var("𝑥"); f = symbolic_expression(𝑥 + Integer(1)).function(𝑥)` | `__tmp__=var("x"); f = symbolic_expression(𝑥 + Integer(1)).function(𝑥)` |
| `f(𝑥,y) = 𝑥 + 1` | `__tmp__=var("𝑥,y"); f = symbolic_expression(𝑥 + Integer(1)).function(𝑥,y)` | `__tmp__=var("x,y"); f = symbolic_expression(𝑥 + Integer(1)).function(𝑥,y)` |
| `f(é) = 1` | `__tmp__=var("é"); f = symbolic_expression(Integer(1)).function(é)` | `__tmp__=var("é"); f = symbolic_expression(Integer(1)).function(é)` |
| `f(ⅷ) = 1` | `__tmp__=var("ⅷ"); f = symbolic_expression(Integer(1)).function(ⅷ)` | `__tmp__=var("viii"); f = symbolic_expression(Integer(1)).function(ⅷ)` |
| `f(µ) = µ` | `__tmp__=var("µ"); f = symbolic_expression(µ).function(µ)` | `__tmp__=var("μ"); f = symbolic_expression(µ).function(µ)` |

### An empty [] beside other things (our choice)
R.<x> = QQ[x,[]] keeps its list, as in the first part.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `R.<x> = QQ[[],[]]` | `R = QQ[[],['x']]; (x,) = R._first_ngens(1)` | `R = QQ[[],[]]; (x,) = R._first_ngens(1)` |
| `R.<x> = QQ[x,[]]` | `R = QQ[x,['x']]; (x,) = R._first_ngens(1)` | `R = QQ[x,[]]; (x,) = R._first_ngens(1)` |
| `R.<x>, a = [b, []]` | `R, a  = [b, ['x']]; (x,) = R._first_ngens(1)` | `R, a  = [b, []]; (x,) = R._first_ngens(1)` |

### A file with from __future__ import (our choice)
Sage writes the numbers before it, which Python refuses. Ours stand right after it.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `from __future__ import annotations ⏎ 2 ⏎ ` file | `_sage_const_2 = Integer(2) ⏎ from __future__ import annotations ⏎ _sage_const_2 ` | `from __future__ import annotations; _sage_const_2 = Integer(2) ⏎ _sage_const_2 ` |
| `"""doc""" ⏎ from __future__ import annotations ⏎ x = 2 ⏎ ` file | `_sage_const_2 = Integer(2) ⏎ """doc""" ⏎ from __future__ import annotations ⏎ x = _sage_const_2 ` | `"""doc""" ⏎ from __future__ import annotations; _sage_const_2 = Integer(2) ⏎ x = _sage_const_2 ` |
| `from __future__ import division ⏎ 1` file | `_sage_const_1 = Integer(1) ⏎ from __future__ import division ⏎ _sage_const_1 ` | `from __future__ import division; _sage_const_1 = Integer(1) ⏎ _sage_const_1 ` |

### load and attach in a file (our choice)
Open: the manual only says that these lines get attention. They stay as typed.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `load "x_nofile.sage" ⏎ ` file | `sage.repl.load.load(sage.repl.load.base64.b64decode("Inhfbm9maWxlLnNhZ2Ui"),globals(),False) ⏎ ` | `load "x_nofile.sage"` |
| `attach x.sage ⏎ ` file | `sage.repl.load.load(sage.repl.load.base64.b64decode("eC5zYWdl"),globals(),True) ⏎ ` | `attach x.sage` |

### Forms that our parser refuses (our choice)
Sage's text is Python there, but the first part says why we refuse the form. Such a text gets the token rules alone: numbers, ^, x.0, ranges and products, not R.<x> = v nor f(x) = e.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `1.0.0` | `RealNumber('1.0').gen(0)` | `RealNumber('1.0')RealNumber('.0')` |
| `0x1.5` | `Integer(0x1).gen(5)` | `Integer(0x1)RealNumber('.5')` |
| `K.<a> = f() + 1` | `K = f() + Integer(1, names=('a',)); (a,) = K._first_ngens(1)` | `K.<a> = f() + Integer(1)` |
| `K.<x.y> = QQ[]` | `K = QQ['x.y']; (x.y,) = K._first_ngens(1)` | `K.<x.y> = QQ[]` |
| `R.<x...> = QQ[]` | `R = QQ['xEllipsis']; (xEllipsis,) = R._first_ngens(1)` | `R.<x Ellipsis> = QQ[]` |
| `R.<x> = f(names='q')` | `R = f(names='q', names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = f(names='q')` |
| `R.<x> = a, b[]` | `R = a, b['x']; (x,) = R._first_ngens(1)` | `R.<x> = a, b[]` |
| `f(x) = x, 2` | `__tmp__=var("x"); f = symbolic_expression(x, Integer(2)).function(x)` | `f(x) = x, Integer(2)` |
| `f(*x) = x` | `__tmp__=var("*x"); f = symbolic_expression(x).function(*x)` | `f(*x) = x` |
| `f(x) = y = 2` | `__tmp__=var("x"); f = symbolic_expression(y = Integer(2)).function(x)` | `f(x) = y = Integer(2)` |
| `f(x) = ` | `__tmp__=var("x"); f = symbolic_expression( ).function(x)` | `f(x) = ` |
| `K.<a> = -f(1)` | `K = -f(Integer(1), names=('a',)); (a,) = K._first_ngens(1)` | `K.<a> = -f(Integer(1))` |
| `0x1j` | `ComplexNumber(0, '0x1')` | `0x1j` |
| `0b1j` | `ComplexNumber(0, '0b1')` | `0b1j` |
| `0_7` | `Integer(_7)` | `0_7` |
| `00_1` | `Integer(_1)` | `00_1` |
| `None.0` | `None.gen(0)` | `None RealNumber('.0')` |
| `True.0` | `True.gen(0)` | `True RealNumber('.0')` |
| `5.0.0` | `RealNumber('5.0').gen(0)` | `RealNumber('5.0')RealNumber('.0')` |
| `[1.. ..5]` | `(ellipsis_range(Integer(1),Ellipsis,Ellipsis,Integer(5)))` | `(ellipsis_range(Integer(1),Ellipsis, ,Ellipsis,Integer(5)))` |
| `R.<x> = "s"` | `R = "s"; (x,) = R._first_ngens(1)` | `R.<x> = "s"` |
| `R.<x> = 5` | `R = Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = Integer(5)` |
| `R.<x> = [1]` | `R = [Integer(1)]; (x,) = R._first_ngens(1)` | `R.<x> = [Integer(1)]` |
| `R.<x> = {}` | `R = {}; (x,) = R._first_ngens(1)` | `R.<x> = {}` |
| `R.<x> = QQ[1..3]` | `R = QQ(ellipsis_range(Integer(1),Ellipsis,Integer(3)), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = QQ(ellipsis_range(Integer(1),Ellipsis,Integer(3)))` |
| `f(x) = x if y else z, 2` | `__tmp__=var("x"); f = symbolic_expression(x if y else z, Integer(2)).function(x)` | `f(x) = x if y else z, Integer(2)` |
| `0b1x` | `Integer(0)*b1x` | `0b1x` |
| `0b12` | `Integer(0)*b12` | `0b12` |
| `x f"s"` | `x*f"s"` | `x f"s"` |
| `007_2` | `Integer(7_2)` | `007_2` |
| `007_2_3` | `Integer(7_2_3)` | `007_2_3` |
| `2.5_2.5` | `RealNumber('2.5_2').gen(5)` | `RealNumber('2.5_2')RealNumber('.5')` |
| `2.5.0` | `RealNumber('2.5').gen(0)` | `RealNumber('2.5')RealNumber('.0')` |
| `0x1f_2.5` | `Integer(0x1f_2).gen(5)` | `Integer(0x1f_2)RealNumber('.5')` |
| `0x1fj` | `ComplexNumber(0, '0x1f')` | `0x1fj` |
| `0x1fJ` | `ComplexNumber(0, '0x1f')` | `0x1fJ` |
| `0x1fe1j` | `ComplexNumber(0, '0x1fe1')` | `0x1fe1j` |
| `0x1f.0` | `Integer(0x1f).gen(0)` | `Integer(0x1f)RealNumber('.0')` |
| `0_9` | `Integer(_9)` | `0_9` |
| `0b` | `Integer(0)*b` | `0b` |
| `0o` | `Integer(0)*o` | `0o` |
| `2e+1.5` | `RealNumber('2e+1').gen(5)` | `RealNumber('2e+1')RealNumber('.5')` |
| `.5.5` | `RealNumber('.5').gen(5)` | `RealNumber('.5')RealNumber('.5')` |
| `R.<x> = a = 5` | `R = a = Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = a = Integer(5)` |
| `R.<x>, phi = S, 3` | `R, phi  = S, Integer(3, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x>, phi = S, Integer(3)` |
| `2f"{2^3}"` | `Integer(2)*f"{Integer(2)**Integer(3)}"` | `Integer(2)f"{Integer(2)**Integer(3)}"` |
| `x.0x1f` | `x.Integer(0x1f)` | `x.0x1f` |
| `x.0b1` | `x.Integer(0b1)` | `x.0b1` |
| `x.0o7` | `x.Integer(0o7)` | `x.0o7` |
| `x.0X1F` | `x.Integer(0X1F)` | `x.0X1F` |
| `x ...` | `x*Ellipsis` | `x Ellipsis` |
| `[x ...]` | `[x*Ellipsis]` | `[x Ellipsis]` |
| `(x) ...` | `(x)*Ellipsis` | `(x) Ellipsis` |
| `2 ...` | `Integer(2)*Ellipsis` | `Integer(2) Ellipsis` |
| `[1 ...]` | `[Integer(1)*Ellipsis]` | `[Integer(1) Ellipsis]` |
| `[1...3]` | `[Integer(1)*Ellipsis3]` | `[Integer(1)Ellipsis Integer(3)]` |
| `[1..3] f"a"` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3)))*f"a"` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3))) f"a"` |
| `R.<x> = f(1..3, k=2)` | `R = f(ellipsis_iter(Integer(1),Ellipsis,Integer(3), k=Integer(2)), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = f(ellipsis_iter(Integer(1),Ellipsis,Integer(3), k=Integer(2)))` |
| `R.<x> = f(1..3, k=2)` file | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2) ⏎ R = f(ellipsis_iter(_sage_const_1 ,Ellipsis,_sage_const_3 , k=_sage_const_2 ), names=('x',)); (x,) = R._first_ngens(1)` | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2) ⏎ R.<x> = f(ellipsis_iter(_sage_const_1 ,Ellipsis,_sage_const_3 , k=_sage_const_2 ))` |
| `...3` file | `_sage_const_3 = Integer(3) ⏎ Ellipsis_sage_const_3 ` | `_sage_const_3 = Integer(3) ⏎ Ellipsis _sage_const_3 ` |
| `time...` do_time | `timeEllipsis` | `time Ellipsis` |
| `time...` file | `timeEllipsis` | `time Ellipsis` |
| `time ...x` do_time | `__time__ = cputime(); __wall__ = walltime(); Ellipsisx; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `__time__ = cputime(); __wall__ = walltime(); Ellipsis x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `time ...x` file | `__time__ = cputime(); __wall__ = walltime(); Ellipsisx; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `__time__ = cputime(); __wall__ = walltime(); Ellipsis x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `2r x` file | `2*x` | `2  x` |
| `1e5r x` file | `1e5*x` | `1e5  x` |
| `5r x` file | `5*x` | `5  x` |
| `R.<x> = -f(1)` | `R = -f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = -f(Integer(1))` |
| `R.<x> = ~f(1)` | `R = ~f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = ~f(Integer(1))` |
| `R.<x> = yield 5` | `R = yield Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = yield Integer(5)` |
| `R.<x> = S or T,` | `R = S or T,; (x,) = R._first_ngens(1)` | `R.<x> = S or T,` |
| `R.<x>, phi = S, x.0` | `R, phi  = S, x.gen(0, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x>, phi = S, x.gen(0)` |
| `R.<x> = not QQ['x']` | `R = not QQ['x']; (x,) = R._first_ngens(1)` | `R.<x> = not QQ['x']` |
| `R.<x> = lambda: QQ['x']` | `R = lambda: QQ['x']; (x,) = R._first_ngens(1)` | `R.<x> = lambda: QQ['x']` |
| `R.<x> = QQ['x'], ` | `R = QQ['x'],; (x,) = R._first_ngens(1)` | `R.<x> = QQ['x'], ` |
| `R.<x> = QQ['x'] + 0` | `R = QQ['x'] + Integer(0, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = QQ['x'] + Integer(0)` |
| `R.<x> = QQ['x']^1` | `R = QQ['x']**Integer(1, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = QQ['x']**Integer(1)` |
| `R.<x> = -QQ['x']` | `R = -QQ['x']; (x,) = R._first_ngens(1)` | `R.<x> = -QQ['x']` |
| `R.<x> = QQ['x'] == QQ['x']` | `R = QQ['x'] == QQ['x']; (x,) = R._first_ngens(1)` | `R.<x> = QQ['x'] == QQ['x']` |
| `R.<x> = f'x'` | `R = f'x'; (x,) = R._first_ngens(1)` | `R.<x> = f'x'` |
| `R.<x> = 's'` | `R = 's'; (x,) = R._first_ngens(1)` | `R.<x> = 's'` |
| `R.<x> = ZZ['x'].0` | `R = ZZ['x'].gen(0, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = ZZ['x'].gen(0)` |
| `R.<x>, phi = QQ['x'], 3` | `R, phi  = QQ['x'], Integer(3, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x>, phi = QQ['x'], Integer(3)` |
| `f(x) = x,x` | `__tmp__=var("x"); f = symbolic_expression(x,x).function(x)` | `f(x) = x,x` |
| `f(x) = x,1` | `__tmp__=var("x"); f = symbolic_expression(x,Integer(1)).function(x)` | `f(x) = x,Integer(1)` |
| `f(x) = x,*[]` | `__tmp__=var("x"); f = symbolic_expression(x,*[]).function(x)` | `f(x) = x,*[]` |
| `f(x) = x,x,` | `__tmp__=var("x"); f = symbolic_expression(x,x,).function(x)` | `f(x) = x,x,` |
| `S.0x1` | `S.Integer(0x1)` | `S.0x1` |
| `S.0b1` | `S.Integer(0b1)` | `S.0b1` |
| `S.0o1` | `S.Integer(0o1)` | `S.0o1` |
| `[1..3,,]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),))` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),,))` |
| `S.<y> = GF(4), ` | `S = GF(Integer(4)),; (y,) = S._first_ngens(1)` | `S.<y> = GF(Integer(4)), ` |
| `S.<y> = GF(4),5` | `S = GF(Integer(4)),Integer(5, names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = GF(Integer(4)),Integer(5)` |
| `S.<y> = [GF(4)]` | `S = [GF(Integer(4))]; (y,) = S._first_ngens(1)` | `S.<y> = [GF(Integer(4))]` |
| `S.<y> = lambda: GF(4)` | `S = lambda: GF(Integer(4), names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = lambda: GF(Integer(4))` |
| `S.<y> = 'GF(4)'` | `S = 'GF(4)'; (y,) = S._first_ngens(1)` | `S.<y> = 'GF(4)'` |
| `S.<y> = {}` | `S = {}; (y,) = S._first_ngens(1)` | `S.<y> = {}` |
| `S.<y> = []` | `S = ['y']; (y,) = S._first_ngens(1)` | `S.<y> = []` |
| `S.<y> = *GF(4)` | `S = *GF(Integer(4), names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = *GF(Integer(4))` |
| `S.<y> = not GF(4)` | `S = not GF(Integer(4), names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = not GF(Integer(4))` |
| `S.<y> = GF(4)^1` | `S = GF(Integer(4))**Integer(1, names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = GF(Integer(4))**Integer(1)` |
| `S.<y> = GF(4)*1` | `S = GF(Integer(4))*Integer(1, names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = GF(Integer(4))*Integer(1)` |
| `S.<y> = -GF(4)` | `S = -GF(Integer(4), names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = -GF(Integer(4))` |
| `S.<y> = 1 < GF(4)` | `S = Integer(1) < GF(Integer(4), names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = Integer(1) < GF(Integer(4))` |
| `L=[QQ['x'],3] ⏎ R.<x>, phi = *L` | `L=[QQ['x'],Integer(3)] ⏎ R, phi  = *L; (x,) = R._first_ngens(1)` | `L=[QQ['x'],Integer(3)] ⏎ R.<x>, phi = *L` |
| `[1..3,,*[5]]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),*[Integer(5)]))` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),,*[Integer(5)]))` |
| `[1..3,*a,,]` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),*a,))` | `(ellipsis_range(Integer(1),Ellipsis,Integer(3),*a,,))` |
| `R.<x> = 5 if a else 6` | `R = Integer(5) if a else Integer(6, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = Integer(5) if a else Integer(6)` |
| `R.<x> = 5 or 's'` | `R = Integer(5) or 's'; (x,) = R._first_ngens(1)` | `R.<x> = Integer(5) or 's'` |
| `R.<x> = S % 5` | `R = S % Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = S % Integer(5)` |
| `R.<x>, a = {b, c}` | `R, a  = {b, c}; (x,) = R._first_ngens(1)` | `R.<x>, a = {b, c}` |
| `R.<x>, a = yield b, 5` | `R, a  = yield b, Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x>, a = yield b, Integer(5)` |
| `R.<x> = lambda: S` | `R = lambda: S; (x,) = R._first_ngens(1)` | `R.<x> = lambda: S` |
| `f(x) = *a, b` | `__tmp__=var("x"); f = symbolic_expression(*a, b).function(x)` | `f(x) = *a, b` |
| `f(x) = a, *b` | `__tmp__=var("x"); f = symbolic_expression(a, *b).function(x)` | `f(x) = a, *b` |
| `f(x) = *a, *b` | `__tmp__=var("x"); f = symbolic_expression(*a, *b).function(x)` | `f(x) = *a, *b` |
| `f(x) = y := 2, 3` | `__tmp__=var("x"); f = symbolic_expression(y := Integer(2), Integer(3)).function(x)` | `f(x) = y := Integer(2), Integer(3)` |
| `R.<x> = -f(1) ⏎ ` file | `_sage_const_1 = Integer(1) ⏎ R = -f(_sage_const_1 , names=('x',)); (x,) = R._first_ngens(1)` | `_sage_const_1 = Integer(1) ⏎ R.<x> = -f(_sage_const_1 )` |
| `R.<x> = ~f(1) ⏎ ` file | `_sage_const_1 = Integer(1) ⏎ R = ~f(_sage_const_1 , names=('x',)); (x,) = R._first_ngens(1)` | `_sage_const_1 = Integer(1) ⏎ R.<x> = ~f(_sage_const_1 )` |
| `R.<x> = S or T, ⏎ ` file | `R = S or T,; (x,) = R._first_ngens(1)` | `R.<x> = S or T,` |
| `R.<x>, phi = S, x.0 ⏎ ` file | `R, phi  = S, x.gen(0, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x>, phi = S, x.gen(0)` |
| `time R.<x> = S, T` do_time | `__time__ = cputime(); __wall__ = walltime(); R = S, T; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))); (x,) = R._first_ngens(1)` | `__time__ = cputime(); __wall__ = walltime(); R.<x> = S, T; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `time R.<x> = S, T ⏎ ` file | `__time__ = cputime(); __wall__ = walltime(); R = S, T; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))); (x,) = R._first_ngens(1)` | `__time__ = cputime(); __wall__ = walltime(); R.<x> = S, T; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |

### Neither text is Python
What the tokenizer refuses stays as typed (x.1_0, 1.5x), and an R.<x> or f(x) = in a text that doesn't parse stays too.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `x.0x` | `x.gen(0)x` | `x.0x` |
| `x.0e1` | `x.gen(0)e1` | `x.0e1` |
| `x.0_1` | `x.gen(0)_1` | `x.0_1` |
| `R.<x,> = QQ[]` | `R = QQ['x, ']; (x, ,) = R._first_ngens(2)` | `R.<x,> = QQ[]` |
| `K.<a> = QQ[][]` | `K = QQ[]['a']; (a,) = K._first_ngens(1)` | `K.<a> = QQ[][]` |
| `K.<a> = (L)` | `K = (L, names=('a',)); (a,) = K._first_ngens(1)` | `K.<a> = (L)` |
| `K.<x> = S.<y> = QQ[]` | `K = S.<y> = QQ['x']; (x,) = K._first_ngens(1)` | `K.<x> = S.<y> = QQ[]` |
| `K.<x>, b = QQ[], 2` | `K, b  = QQ[], Integer(2, names=('x',)); (x,) = K._first_ngens(1)` | `K.<x>, b = QQ[], Integer(2)` |
| `K.<1> = QQ[]` | `K = QQ['Integer(1)']; (Integer(1),) = K._first_ngens(1)` | `K.<Integer(1)> = QQ[]` |
| `R.<x> == QQ[]` | `R = = QQ['x']; (x,) = R._first_ngens(1)` | `R.<x> == QQ[]` |
| `R.<x> = QQ[],` | `R = QQ[],; (x,) = R._first_ngens(1)` | `R.<x> = QQ[],` |
| `f(x) = g(x) = x` | `__tmp__=var("x"); f = symbolic_expression(g(x) = x).function(x)` | `f(x) = g(x) = x` |
| `f(x) = yield` | `__tmp__=var("x"); f = symbolic_expression(yield).function(x)` | `f(x) = yield` |
| `f(if) = 2` | `__tmp__=var("if"); f = symbolic_expression(Integer(2)).function(if)` | `f(if) = Integer(2)` |
| `[1...5]` | `[1Ellipsis5]` | `[Integer(1)Ellipsis Integer(5)]` |
| `[1....5]` | `[1Ellipsis.5]` | `[Integer(1)EllipsisRealNumber('.5')]` |
| `[1...3]` | `[1Ellipsis3]` | `[Integer(1)Ellipsis Integer(3)]` |
| `[1.,3...9]` | `[RealNumber('1.'),3Ellipsis9]` | `[RealNumber('1.'),Integer(3)Ellipsis Integer(9)]` |
| `0777r` | `0777` | `0777r` |
| `R.<x, ⏎ y> = QQ[]` | `R = QQ['x,  ⏎ y']; (x,  ⏎ y,) = R._first_ngens(2)` | `R.<x, ⏎ y> = QQ[]` |
| `0x1jr` | `0x1J` | `0x1jr` |
| `007r` | `007` | `007r` |
| `042L` | `042` | `042L` |
| `x.01` | `x.gen(01)` | `x.01` |
| `x.0y` | `x.gen(0)y` | `x.0y` |
| `x.1e` | `x.gen(1)e` | `x.1e` |
| `lambda.0` | `lambda.gen(0)` | `lambda RealNumber('.0')` |
| `and.5` | `and.gen(5)` | `and RealNumber('.5')` |
| `in.5` | `in.gen(5)` | `in RealNumber('.5')` |
| `is.5` | `is.gen(5)` | `is RealNumber('.5')` |
| `or.5` | `or.gen(5)` | `or RealNumber('.5')` |
| `R.<x> = QQ[] []` | `R = QQ[] ['x']; (x,) = R._first_ngens(1)` | `R.<x> = QQ[] []` |
| `R.<x> = QQ[][[]]` | `R = QQ[][['x']]; (x,) = R._first_ngens(1)` | `R.<x> = QQ[][[]]` |
| `R.<x> = f(QQ[])` | `R = f(QQ[], names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = f(QQ[])` |
| `R.<x> = f(QQ[])[]` | `R = f(QQ[])['x']; (x,) = R._first_ngens(1)` | `R.<x> = f(QQ[])[]` |
| `R.<x> = QQ[# c ⏎ ]` | `R = QQ[# c ⏎ ]; (x,) = R._first_ngens(1)` | `R.<x> = QQ[# c ⏎ ]` |
| `R.<if> = QQ[]` | `R = QQ['if']; (if,) = R._first_ngens(1)` | `R.<if> = QQ[]` |
| `R.<x> = K.<y> ` | `R = K.<y>; (x,) = R._first_ngens(1)` | `R.<x> = K.<y> ` |
| `async(x) = 2` | `__tmp__=var("x"); async = symbolic_expression(Integer(2)).function(x)` | `async(x) = Integer(2)` |
| `x)y` | `x)*y` | `x)y` |
| `print x y` | `print x y` | `print x*y` |
| `0b1 x` | `Integer(0)*b1 x` | `Integer(0b1) x` |
| `0o7 x` | `Integer(0)*o7 x` | `Integer(0o7) x` |
| `A.0rx` | `A.gen(0)rx` | `A.0rx` |
| `A.0rr` | `A.gen(0)rr` | `A.0rr` |
| `A.0j` | `A.gen(0)j` | `A.0j` |
| `A.0jr` | `A.gen(0)J` | `A.0jr` |
| `A.01r` | `A.gen(01)` | `A.01r` |
| `A.1_0r` | `A.gen(1)_0` | `A.1_0r` |
| `A.0r2` | `A.gen(0)r2` | `A.0r2` |
| `A.0r_` | `A.gen(0)r_` | `A.0r_` |
| `A.0rin A` | `A.gen(0)rin A` | `A.0rin A` |
| `A.0ll` | `A.gen(0)ll` | `A.0ll` |
| `A.0LL` | `A.gen(0)LL` | `A.0LL` |
| `A.01l` | `A.gen(01)` | `A.01l` |
| `A.0lx` | `A.gen(0)lx` | `A.0lx` |
| `A.01l` | `A.gen(01)*l` | `A.01l` |
| `2é` | `2é` | `Integer(2)é` |
| `2𝑥` | `2𝑥` | `Integer(2)𝑥` |
| `007_2r` | `007_2` | `007_2r` |
| `007R` | `007` | `007R` |
| `007rL` | `007` | `007rL` |
| `007Lr` | `007` | `007Lr` |
| `007L` | `007` | `007L` |
| `007l` | `007` | `007l` |
| `007é` | `007é` | `Integer(7)é` |
| `007𝑥` | `007𝑥` | `Integer(7)𝑥` |
| `007r.real` | `007.real` | `007r.real` |
| `007L.real` | `007.real` | `007L.real` |
| `1_0é` | `1_0é` | `Integer(1_0)é` |
| `1_0𝑥` | `1_0𝑥` | `Integer(1_0)𝑥` |
| `2.e+1x` | `Integer(2).e+1x` | `2.e+1x` |
| `2.5e` | `RealNumber('2.')5e` | `2.5e` |
| `2.5E` | `RealNumber('2.')5E` | `2.5E` |
| `2.5e+pi` | `RealNumber('2.')5e+pi` | `2.5e+pi` |
| `2.5e + 1` | `RealNumber('2.')5e + Integer(1)` | `2.5e + Integer(1)` |
| `2.5e-x` | `RealNumber('2.')5e-x` | `2.5e-x` |
| `2.5e+` | `RealNumber('2.')5e+` | `2.5e+` |
| `2.5e_1` | `RealNumber('2.')5e_1` | `2.5e_1` |
| `2.5e1x` | `RealNumber('2.')5e1x` | `2.5e1x` |
| `2.5e+1x` | `RealNumber('2.')5e+1x` | `2.5e+1x` |
| `2.5ex` | `RealNumber('2.')5ex` | `2.5ex` |
| `2.5e.x` | `RealNumber('2.')5e.x` | `2.5e.x` |
| `2.5e(1)` | `RealNumber('2.')5e(Integer(1))` | `2.5e(Integer(1))` |
| `2.5_` | `RealNumber('2.')5_` | `2.5_` |
| `2.5_x` | `RealNumber('2.')5_x` | `2.5_x` |
| `2.5__2` | `RealNumber('2.')5__2` | `2.5__2` |
| `2.5_2x` | `RealNumber('2.')5_2x` | `2.5_2x` |
| `2.5_e1` | `RealNumber('2.')5_e1` | `2.5_e1` |
| `2.5LL` | `RealNumber('2.')5LL` | `2.5LL` |
| `2.5rr` | `RealNumber('2.')5rr` | `2.5rr` |
| `2.5jL` | `RealNumber('2.')5jL` | `2.5jL` |
| `2.5Lj` | `RealNumber('2.')5Lj` | `2.5Lj` |
| `2.5jrL` | `RealNumber('2.')5jrL` | `2.5jrL` |
| `2.5rLj` | `RealNumber('2.')5rLj` | `2.5rLj` |
| `2.5rjL` | `RealNumber('2.')5rjL` | `2.5rjL` |
| `2.5jx` | `RealNumber('2.')5jx` | `2.5jx` |
| `2.5rx` | `RealNumber('2.')5rx` | `2.5rx` |
| `2.5Lx` | `RealNumber('2.')5Lx` | `2.5Lx` |
| `2.5é` | `RealNumber('2.')5é` | `RealNumber('2.5')é` |
| `2.5𝑥` | `RealNumber('2.')5𝑥` | `RealNumber('2.5')𝑥` |
| `2.5x.0` | `RealNumber('2.')5x.0` | `2.5xRealNumber('.0')` |
| `2.5x^2` | `RealNumber('2.')5x**Integer(2)` | `2.5x**Integer(2)` |
| `0x1frj` | `0x1fJ` | `0x1frj` |
| `0x1fjr` | `0x1fJ` | `0x1fjr` |
| `0x1fe1jr` | `0x1fe1J` | `0x1fe1jr` |
| `0x1fe1rj` | `0x1fe1J` | `0x1fe1rj` |
| `0x1fé` | `0x1fé` | `Integer(0x1f)é` |
| `0x1f𝑥` | `0x1f𝑥` | `Integer(0x1f)𝑥` |
| `R.<x₁> = QQ[]` | `R = QQ['x₁']; (x₁,) = R._first_ngens(1)` | `R.<x₁> = QQ[]` |
| `f(x₁) = x₁` | `__tmp__=var("x₁"); f = symbolic_expression(x₁).function(x₁)` | `f(x₁) = x₁` |
| `R.<x> = S.<y> = QQ[]` | `R = S.<y> = QQ['x']; (x,) = R._first_ngens(1)` | `R.<x> = S.<y> = QQ[]` |
| `R.<x>, phi = (S, T)` | `R, phi  = (S, T, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x>, phi = (S, T)` |
| `f(x) = g(y) = 2` | `__tmp__=var("x"); f = symbolic_expression(g(y) = Integer(2)).function(x)` | `f(x) = g(y) = Integer(2)` |
| `f(x,,y) = 2` | `__tmp__=var("x,,y"); f = symbolic_expression(Integer(2)).function(x,,y)` | `f(x,,y) = Integer(2)` |
| `R.<x> = QQ[ # c ⏎ ]` | `R = QQ[ # c ⏎ ]; (x,) = R._first_ngens(1)` | `R.<x> = QQ[ # c ⏎ ]` |
| `R.<x> = QQ[][]` | `R = QQ[]['x']; (x,) = R._first_ngens(1)` | `R.<x> = QQ[][]` |
| `R.<x> = (QQ[])` | `R = (QQ[], names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = (QQ[])` |
| `R.<x> = f(1)(2)` | `R = f(Integer(1))*(Integer(2), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = f(Integer(1))*(Integer(2))` |
| `R.<x> = QQ[]^2` | `R = QQ[]**Integer(2, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = QQ[]**Integer(2)` |
| `R.<x> = 2x` | `R = 2x; (x,) = R._first_ngens(1)` | `R.<x> = 2x` |
| `07rL` | `07` | `07rL` |
| `07r` | `07` | `07r` |
| `07L` | `07` | `07L` |
| `0_1r` | `0_1` | `0_1r` |
| `0x1rj` | `0x1J` | `0x1rj` |
| `1.5_` | `RealNumber('1.')5_` | `1.5_` |
| `1.5_x` | `RealNumber('1.')5_x` | `1.5_x` |
| `09r` | `09` | `09r` |
| `0_7L` | `0_7` | `0_7L` |
| `x.1e+1` | `x.gen(1)e+1` | `x.1e+Integer(1)` |
| `x.0_x` | `x.gen(0)_x` | `x.0_x` |
| `A.0_1` | `A.gen(0)_1` | `A.0_1` |
| `x.0e` | `x.gen(0)e` | `x.0e` |
| `x.0pi` | `x.gen(0)pi` | `x.0pi` |
| `2.0x` | `RealNumber('2.')0x` | `2.0x` |
| `2²` | `2²` | `Integer(2)²` |
| `٣` | `Integer(٣)` | `٣` |
| `x.٣` | `x.gen(٣)` | `x.٣` |
| `2٣` | `Integer(2٣)` | `Integer(2)٣` |
| `2ℯ+1` | `2ℯ+Integer(1)` | `Integer(2)ℯ+Integer(1)` |
| `2é+1` | `2é+Integer(1)` | `Integer(2)é+Integer(1)` |
| `2é2` | `2é2` | `Integer(2)é2` |
| `R.<x> = a += 5` | `R = a += Integer(5, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = a += Integer(5)` |
| `R.<x>, phi = (S)` | `R, phi  = (S, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x>, phi = (S)` |
| `R.<x> = QQ{}` | `R = QQ{}; (x,) = R._first_ngens(1)` | `R.<x> = QQ{}` |
| `R.<x> = QQ<>` | `R = QQ<>; (x,) = R._first_ngens(1)` | `R.<x> = QQ<>` |
| `R.<x> = QQ[]()` | `R = QQ[](names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = QQ[]()` |
| `R.<x> = QQ[] if a else b` | `R = QQ[] if a else b; (x,) = R._first_ngens(1)` | `R.<x> = QQ[] if a else b` |
| `R.<x> = QQ[].f()` | `R = QQ[].f(names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = QQ[].f()` |
| `R.<x> = QQ[].f` | `R = QQ[].f; (x,) = R._first_ngens(1)` | `R.<x> = QQ[].f` |
| `f(x) = x;;` | `__tmp__=var("x"); f = symbolic_expression(x).function(x);;` | `f(x) = x;;` |
| `f(x) = (y = 2)` | `__tmp__=var("x"); f = symbolic_expression((y = Integer(2))).function(x)` | `f(x) = (y = Integer(2))` |
| `f(x) = 2x` | `__tmp__=var("x"); f = symbolic_expression(2x).function(x)` | `f(x) = 2x` |
| `x.0rif a else b` | `x.gen(0)rif a else b` | `x.0rif a else b` |
| `2²` | `Integer(2)*²` | `Integer(2)²` |
| `x.0j` | `x.gen(0)j` | `x.0j` |
| `x.0J` | `x.gen(0)J` | `x.0J` |
| `x.0rj` | `x.gen(0)J` | `x.0rj` |
| `x.0jr` | `x.gen(0)J` | `x.0jr` |
| `x.0jL` | `x.gen(0)jL` | `x.0jL` |
| `x.0Lj` | `x.gen(0)Lj` | `x.0Lj` |
| `x.0rr` | `x.gen(0)rr` | `x.0rr` |
| `x.0RR` | `x.gen(0)RR` | `x.0RR` |
| `x.0lj` | `x.gen(0)lj` | `x.0lj` |
| `x.0rjL` | `x.gen(0)rjL` | `x.0rjL` |
| `x.0jj` | `x.gen(0)jj` | `x.0jj` |
| `x.0jx` | `x.gen(0)jx` | `x.0jx` |
| `x.0rx` | `x.gen(0)rx` | `x.0rx` |
| `x.0e5x` | `x.gen(0)e5x` | `x.0e5x` |
| `x.0e_1` | `x.gen(0)e_1` | `x.0e_1` |
| `x.0ej` | `x.gen(0)ej` | `x.0ej` |
| `x.0e+1` | `x.gen(0)e+1` | `x.0e+Integer(1)` |
| `x.0e-1` | `x.gen(0)e-1` | `x.0e-Integer(1)` |
| `x.0E+1` | `x.gen(0)E+1` | `x.0E+Integer(1)` |
| `x.0r5` | `x.gen(0)r5` | `x.0r5` |
| `x.0r_1` | `x.gen(0)r_1` | `x.0r_1` |
| `x.0e5x` | `x.gen(0)e5*x` | `x.0e5x` |
| `x.0xg` | `x.gen(0)xg` | `x.0xg` |
| `x.0b` | `x.gen(0)b` | `x.0b` |
| `x.0bar` | `x.gen(0)bar` | `x.0bar` |
| `x.0x_f` | `x.gen(0)x_f` | `x.0x_f` |
| `x.0o` | `x.gen(0)o` | `x.0o` |
| `x.0b1x` | `x.gen(0)b1x` | `x.0b1x` |
| `x.0b2` | `x.gen(0)b2` | `x.0b2` |
| `x.0o8` | `x.gen(0)o8` | `x.0o8` |
| `x.0x1fr` | `x.gen(0)x1f` | `x.0x1fr` |
| `x.0x1fg` | `x.gen(0)x1fg` | `x.0x1fg` |
| `x.1x1f` | `x.gen(1)x1f` | `x.1x1f` |
| `x.10x1` | `x.gen(10)x1` | `x.10x1` |
| `A.0_x1` | `A.gen(0)_x1` | `A.0_x1` |
| `R.<x> = f(1)\ ⏎ b` | `R = f(Integer(1))b; (x,) = R._first_ngens(1)` | `R.<x> = f(Integer(1))b` |
| `R.<x> = f(1)\` | `R = f(Integer(1))\; (x,) = R._first_ngens(1)` | `R.<x> = f(Integer(1))\` |
| `R.<x> = QQ[] [ ]` | `R = QQ[] ['x']; (x,) = R._first_ngens(1)` | `R.<x> = QQ[] [ ]` |
| `f(x) = x^2;g(x) = 1..2` | `__tmp__=var("x"); f = symbolic_expression(x**Integer(2)).function(x);__tmp__=var("x"); g = symbolic_expression(Integer(1)..Integer(2)).function(x)` | `f(x) = x**Integer(2);g(x) = Integer(1)..Integer(2)` |
| `1.5x + 2` | `RealNumber('1.')5x + Integer(2)` | `1.5x + Integer(2)` |
| `x.1_0 + 2` | `x.gen(1)_0 + Integer(2)` | `x.1_0 + Integer(2)` |
| `x.01 + 2` | `x.gen(01) + Integer(2)` | `x.01 + Integer(2)` |
| `{1..2} + [1..2]` | `{Integer(1)..Integer(2)} + [Integer(1)..Integer(2)]` | `{Integer(1)..Integer(2)} + (ellipsis_range(Integer(1),Ellipsis,Integer(2)))` |
| `R.<x> = QQ[] + +` | `R = QQ[] + +; (x,) = R._first_ngens(1)` | `R.<x> = QQ[] + +` |
| `f"}" + 2` | `f"}" + Integer(2)` | `f"}" + 2` |
| `f(x) = 2x` numeric_literals | `__tmp__=var("x"); f = symbolic_expression(2x).function(x)` | `f(x) = 2x` |
| `x.0E-1` | `x.gen(0)E-1` | `x.0E-Integer(1)` |
| `R.<x> = QQ[ ⏎ ....: ]` | `R = QQ[ ⏎ Ellipsis.: ]; (x,) = R._first_ngens(1)` | `R.<x> = QQ[ ⏎ Ellipsis.: ]` |
| `R.<x> = f(..3)` | `R = f(ellipsis_iter(,Ellipsis,Integer(3)), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = f(ellipsis_iter(,Ellipsis,Integer(3)))` |
| `R.<x> = f(..3)` file | `_sage_const_3 = Integer(3) ⏎ R = f(ellipsis_iter(,Ellipsis,_sage_const_3 ), names=('x',)); (x,) = R._first_ngens(1)` | `_sage_const_3 = Integer(3) ⏎ R.<x> = f(ellipsis_iter(,Ellipsis,_sage_const_3 ))` |
| `match x: ⏎     case 007r: pass` | `match x: ⏎     case 007: pass` | `match x: ⏎     case 007r: pass` |
| `time and` do_time | `__time__ = cputime(); __wall__ = walltime(); and; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time and` |
| `time and: x` do_time | `__time__ = cputime(); __wall__ = walltime(); and: x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time and: x` |
| `time in` do_time | `__time__ = cputime(); __wall__ = walltime(); in; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time in` |
| `time in: x` do_time | `__time__ = cputime(); __wall__ = walltime(); in: x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time in: x` |
| `time is` do_time | `__time__ = cputime(); __wall__ = walltime(); is; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time is` |
| `time is: x` do_time | `__time__ = cputime(); __wall__ = walltime(); is: x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time is: x` |
| `time or` do_time | `__time__ = cputime(); __wall__ = walltime(); or; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time or` |
| `time or: x` do_time | `__time__ = cputime(); __wall__ = walltime(); or: x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time or: x` |
| `time f(a;b); c` do_time | `__time__ = cputime(); __wall__ = walltime(); f(a; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)));b); c` | `__time__ = cputime(); __wall__ = walltime(); f(a;b); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))); c` |
| `1e\ ⏎ 5` | `1eInteger(5)` | `1e Integer(5)` |
| `1e\ ⏎ 5` file | `_sage_const_5 = Integer(5) ⏎ 1e_sage_const_5 ` | `_sage_const_5 = Integer(5) ⏎ 1e _sage_const_5 ` |
| `1_\ ⏎ 0` | `1_Integer(0)` | `1_ Integer(0)` |
| `1_\ ⏎ 0` file | `_sage_const_0 = Integer(0) ⏎ 1__sage_const_0 ` | `_sage_const_0 = Integer(0) ⏎ 1_ _sage_const_0 ` |
| `  \ ⏎   x` | `    x` | `  x` |
| `  \ ⏎   x` file | `    x` | `  x` |
| `5r\ ⏎ for` | `5for` | `5 for` |
| `time 2x` do_time | `__time__ = cputime(); __wall__ = walltime(); 2x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time 2x` |
| `time 2x` file | `__time__ = cputime(); __wall__ = walltime(); 2x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time 2x` |
| `... f(x) = x^2` file | `_sage_const_2 = Integer(2) ⏎ Ellipsis f(x) = x**_sage_const_2 ` | `_sage_const_2 = Integer(2) ⏎ Ellipsis __tmp__=var("x"); f = symbolic_expression(x**_sage_const_2 ).function(x)` |
| `	...3` file | `_sage_const_3 = Integer(3) ⏎ 	Ellipsis_sage_const_3 ` | `_sage_const_3 = Integer(3) ⏎ 	Ellipsis _sage_const_3 ` |
| `2.5x` file | `_sage_const_2p = RealNumber('2.') ⏎ _sage_const_2p 5x` | `2.5x` |
| `2x 3y` file | `2*x 3*y` | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ _sage_const_2*x _sage_const_3*y` |
| `2x y` file | `2*x y` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*x y` |
| `a 2x` file | `a 2*x` | `_sage_const_2 = Integer(2) ⏎ a _sage_const_2*x` |
| `R.<x..> = 2; ...` | `R = Integer(2, names=('x..',)); (x..,) = R._first_ngens(1); ...` | `R.<x..> = Integer(2); ...` |
| `R.<x..> = 2; ...` file | `_sage_const_2 = Integer(2) ⏎ R = _sage_const_2; (x..,) = R._first_ngens(1); ...` | `_sage_const_2 = Integer(2) ⏎ R.<x..> = _sage_const_2 ; ...` |
| `x[{..}]; ...` | `x(ellipsis_range({,Ellipsis,})); Ellipsis` | `x[{..}]; ...` |
| `x[{..}]; ...` file | `x(ellipsis_range({,Ellipsis,})); Ellipsis` | `x[{..}]; ...` |
| `(...); (1..3) ; ]..[` | `(...); (Integer(1)..Integer(3)) ; ]..[` | `(...); (ellipsis_iter(Integer(1),Ellipsis,Integer(3))) ; ]..[` |
| `(...); (1..3) ; ]..[` file | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ (...); (_sage_const_1 .._sage_const_3 ) ; ]..[` | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ (...); (ellipsis_iter(_sage_const_1 ,Ellipsis,_sage_const_3 )) ; ]..[` |
| `in x y` | `in x y` | `in x*y` |
| `is x y` | `is x y` | `is x*y` |
| `else x y` | `else x y` | `else x*y` |
| `R.<x> = (S or T)` | `R = (S or T, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = (S or T)` |
| `R.<x> = S or (T)` | `R = S or (T, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = S or (T)` |
| `R.<x> = S or lambda: f(1)` | `R = S or lambda: f(Integer(1), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = S or lambda: f(Integer(1))` |
| `R.<x>, phi = S, (1,2)` | `R, phi  = S, (Integer(1),Integer(2), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x>, phi = S, (Integer(1),Integer(2))` |
| `f(x) = y := z := 2` | `__tmp__=var("x"); f = symbolic_expression(y := z := Integer(2)).function(x)` | `f(x) = y := z := Integer(2)` |
| `5r\ ⏎ .0` | `5RealNumber('.0')` | `5 RealNumber('.0')` |
| `R.<x> = \ ⏎ ` | `R = ; (x,) = R._first_ngens(1)` | `R.<x> = ` |
| `x.00y` | `x.gen(00)y` | `x.00y` |
| `x.00e` | `x.gen(00)e` | `x.00e` |
| `x.00e5` | `x.gen(00)e5` | `x.00e5` |
| `x.00_1` | `x.gen(00)_1` | `x.00_1` |
| `x.0_0` | `x.gen(0)_0` | `x.0_0` |
| `x.00j` | `x.gen(00)j` | `x.00j` |
| `5r.1x` | `5.1x` | `5r.1x` |
| `5r.5e` | `5.5e` | `5r.5e` |
| `1e3r.0` | `1e3.0` | `1e3RealNumber('.0')` |
| `0x1fr.0` | `0x1f.0` | `0x1fRealNumber('.0')` |
| `5jr.0` | `5J.0` | `5JRealNumber('.0')` |
| `5.0r.0` | `5.0.0` | `5.0RealNumber('.0')` |
| `5r.0r.0` | `5.0.0` | `5.0RealNumber('.0')` |
| `R.<x> = (QQ['x'])` | `R = (QQ['x'], names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = (QQ['x'])` |
| `R.<x> = (PolynomialRing(QQ))` | `R = (PolynomialRing(QQ), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = (PolynomialRing(QQ))` |
| `R.<x> = (PolynomialRing(QQ,'x'))` | `R = (PolynomialRing(QQ,'x'), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = (PolynomialRing(QQ,'x'))` |
| `R.<x> = (S := QQ['x'])` | `R = (S := QQ['x'], names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = (S := QQ['x'])` |
| `R.<x> = (S := PolynomialRing(QQ))` | `R = (S := PolynomialRing(QQ), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = (S := PolynomialRing(QQ))` |
| `R.<x> = (QQ['x'] if True else ZZ['x'])` | `R = (QQ['x'] if True else ZZ['x'], names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = (QQ['x'] if True else ZZ['x'])` |
| `R.<x> = QQ[] if True else ZZ[]` | `R = QQ[] if True else ZZ['x']; (x,) = R._first_ngens(1)` | `R.<x> = QQ[] if True else ZZ[]` |
| `R.<x> = QQ[] if False else ZZ[]` | `R = QQ[] if False else ZZ['x']; (x,) = R._first_ngens(1)` | `R.<x> = QQ[] if False else ZZ[]` |
| `R.01` | `R.gen(01)` | `R.01` |
| `S.01` | `S.gen(01)` | `S.01` |
| `S.010` | `S.gen(010)` | `S.010` |
| `S.1_0` | `S.gen(1)_0` | `S.1_0` |
| `S.0_0` | `S.gen(0)_0` | `S.0_0` |
| `S.0_1` | `S.gen(0)_1` | `S.0_1` |
| `S.01r` | `S.gen(01)` | `S.01r` |
| `S.1e0` | `S.gen(1)e0` | `S.1e0` |
| `S.1j` | `S.gen(1)j` | `S.1j` |
| `S.0e1` | `S.gen(0)e1` | `S.0e1` |
| `S.1_` | `S.gen(1)_` | `S.1_` |
| `S.10_0` | `S.gen(10)_0` | `S.10_0` |
| `S.0_` | `S.gen(0)_` | `S.0_` |
| `S.01_0` | `S.gen(01)_0` | `S.01_0` |
| `S.00_1` | `S.gen(00)_1` | `S.00_1` |
| `0b1r.0` | `0b1.0` | `0b1RealNumber('.0')` |
| `0b1r.1` | `0b1.1` | `0b1RealNumber('.1')` |
| `0o7r.1` | `0o7.1` | `0o7RealNumber('.1')` |
| `5.0r.1` | `5.0.1` | `5.0RealNumber('.1')` |
| `.5r.0` | `.5.0` | `.5RealNumber('.0')` |
| `5rj.0` | `5J.0` | `5JRealNumber('.0')` |
| `5.r.0` | `5..0` | `5.RealNumber('.0')` |
| `5r.0.0` | `5.0.0` | `5.0RealNumber('.0')` |
| `0x1fr.5` | `0x1f.5` | `0x1fRealNumber('.5')` |
| `0x10r.0` | `0x10.0` | `0x10RealNumber('.0')` |
| `[1...3.0]` | `[1Ellipsis3.0]` | `[Integer(1)Ellipsis RealNumber('3.0')]` |
| `S.<y> = (NumberField(x^2+1))` | `S = (NumberField(x**Integer(2)+Integer(1)), names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = (NumberField(x**Integer(2)+Integer(1)))` |
| `S.<y> = (T:=GF(4))` | `S = (T:=GF(Integer(4)), names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = (T:=GF(Integer(4)))` |
| `S.<y> = (GF(4),)` | `S = (GF(Integer(4)),, names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = (GF(Integer(4)),)` |
| `S.<y> = (yield)` | `S = (yield, names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = (yield)` |
| `S.<y> = ()` | `S = (names=('y',)); (y,) = S._first_ngens(1)` | `S.<y> = ()` |
| `S.<a,b> = (FreeGroup()); print(S,a)` | `S = (FreeGroup(), names=('a', 'b',)); (a, b,) = S._first_ngens(2); print(S,a)` | `S.<a,b> = (FreeGroup()); print(S,a)` |
| `S=QQ['x'];T=5 ⏎ R.<x>, phi = (S, T)` | `S=QQ['x'];T=Integer(5) ⏎ R, phi  = (S, T, names=('x',)); (x,) = R._first_ngens(1)` | `S=QQ['x'];T=Integer(5) ⏎ R.<x>, phi = (S, T)` |
| `R.<x> = S if S else (S)` | `R = S if S else (S, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = S if S else (S)` |
| `R.<x> = S if S else ()` | `R = S if S else (names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = S if S else ()` |
| `R.<x> = S or (1..3)` | `R = S or (ellipsis_iter(Integer(1),Ellipsis,Integer(3)), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = S or (ellipsis_iter(Integer(1),Ellipsis,Integer(3)))` |
| `R.<x> = S or [1..3]` | `R = S or (ellipsis_range(Integer(1),Ellipsis,Integer(3)), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = S or (ellipsis_range(Integer(1),Ellipsis,Integer(3)))` |
| `R.<x> = S or S = T` | `R = S or S = T; (x,) = R._first_ngens(1)` | `R.<x> = S or S = T` |
| `5r.5rr` | `5.5rr` | `5r.5rr` |
| `5r.5_` | `5.5_` | `5r.5_` |
| `5r.5a` | `5.5a` | `5r.5a` |
| `5r.5x` | `5.5x` | `5r.5x` |
| `[5r...7]` | `[5rEllipsis7]` | `[5Ellipsis Integer(7)]` |
| `5r.5.0` | `5.5.0` | `5.5RealNumber('.0')` |
| `f(x)=1..3` | `__tmp__=var("x"); f = symbolic_expression(Integer(1)..Integer(3)).function(x)` | `f(x)=Integer(1)..Integer(3)` |
| `R.00x` | `R.gen(00)x` | `R.00x` |
| `R.0x` | `R.gen(0)x` | `R.0x` |
| `R.00e5` | `R.gen(00)e5` | `R.00e5` |
| `R.00j` | `R.gen(00)j` | `R.00j` |
| `R.00_` | `R.gen(00)_` | `R.00_` |
| `R.<x> = await (f(1))` | `R = await (f(Integer(1)), names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = await (f(Integer(1)))` |
| `R.<x>, a = b, (c)` | `R, a  = b, (c, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x>, a = b, (c)` |
| `R.<x> = QQ[] or S` | `R = QQ[] or S; (x,) = R._first_ngens(1)` | `R.<x> = QQ[] or S` |
| `R.<x> = S if QQ[] else T` | `R = S if QQ[] else T; (x,) = R._first_ngens(1)` | `R.<x> = S if QQ[] else T` |
| `f(x) = 2x,` | `__tmp__=var("x"); f = symbolic_expression(2x,).function(x)` | `f(x) = 2x,` |
| `R.<x> = 2x ⏎ ` file | `R = 2x; (x,) = R._first_ngens(1)` | `R.<x> = 2x` |
| `R.<x> = (S or T) ⏎ ` file | `R = (S or T, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = (S or T)` |
| `R.<x> = S or (T) ⏎ ` file | `R = S or (T, names=('x',)); (x,) = R._first_ngens(1)` | `R.<x> = S or (T)` |
| `R.<x> = S or lambda: f(1) ⏎ ` file | `_sage_const_1 = Integer(1) ⏎ R = S or lambda: f(_sage_const_1 , names=('x',)); (x,) = R._first_ngens(1)` | `_sage_const_1 = Integer(1) ⏎ R.<x> = S or lambda: f(_sage_const_1 )` |
| `R.<x>, phi = S, (1,2) ⏎ ` file | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ R, phi  = S, (_sage_const_1 ,_sage_const_2 , names=('x',)); (x,) = R._first_ngens(1)` | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ R.<x>, phi = S, (_sage_const_1 ,_sage_const_2 )` |
| `f(x) = y := z := 2 ⏎ ` file | `_sage_const_2 = Integer(2) ⏎ __tmp__=var("x"); f = symbolic_expression(y := z := _sage_const_2 ).function(x)` | `_sage_const_2 = Integer(2) ⏎ f(x) = y := z := _sage_const_2 ` |
| `f(x) = y := z := 2` do_time | `__tmp__=var("x"); f = symbolic_expression(y := z := Integer(2)).function(x)` | `f(x) = y := z := Integer(2)` |
| `R.<x> = \ ⏎ ` file | `R = ; (x,) = R._first_ngens(1)` | `R.<x> = ` |
| `5r.0 x ⏎ ` file | `5 .0 x` | `5.0  x` |

### Words on both sides of a continued line
Sage takes the \ and the line end out, so `return` and `x` become `returnx`. Python reads two words: a blank stands there. Where a statement's own line begins with a \, its indentation is what stands before the \.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `time\ ⏎ x` file | `timex` | `__time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `time\ ⏎ x` do_time | `timex` | `__time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` |
| `def f(): ⏎     return\ ⏎ .5` | `def f(): ⏎     returnRealNumber('.5')` | `def f(): ⏎     return RealNumber('.5')` |
| `def f(): ⏎     return\ ⏎ .5` file | `_sage_const_p5 = RealNumber('.5') ⏎ def f(): ⏎     return_sage_const_p5 ` | `_sage_const_p5 = RealNumber('.5') ⏎ def f(): ⏎     return _sage_const_p5 ` |
| `return\ ⏎ .5` | `returnRealNumber('.5')` | `return RealNumber('.5')` |
| `return\ ⏎ .5` file | `_sage_const_p5 = RealNumber('.5') ⏎ return_sage_const_p5 ` | `_sage_const_p5 = RealNumber('.5') ⏎ return _sage_const_p5 ` |
| `return\ ⏎ ...` | `returnEllipsis` | `return Ellipsis` |
| `return\ ⏎ ...` file | `returnEllipsis` | `return Ellipsis` |
| `return\ ⏎ 5` | `returnInteger(5)` | `return Integer(5)` |
| `return\ ⏎ 5` file | `_sage_const_5 = Integer(5) ⏎ return_sage_const_5 ` | `_sage_const_5 = Integer(5) ⏎ return _sage_const_5 ` |
| `return\ ⏎ x` | `returnx` | `return x` |
| `return\ ⏎ x` file | `returnx` | `return x` |
| `not\ ⏎ .5` | `notRealNumber('.5')` | `not RealNumber('.5')` |
| `not\ ⏎ .5` file | `_sage_const_p5 = RealNumber('.5') ⏎ not_sage_const_p5 ` | `_sage_const_p5 = RealNumber('.5') ⏎ not _sage_const_p5 ` |
| `x\ ⏎ .5` | `xRealNumber('.5')` | `x RealNumber('.5')` |
| `x\ ⏎ .5` file | `_sage_const_p5 = RealNumber('.5') ⏎ x_sage_const_p5 ` | `_sage_const_p5 = RealNumber('.5') ⏎ x _sage_const_p5 ` |
| `x\ ⏎ .0` | `xRealNumber('.0')` | `x RealNumber('.0')` |
| `x\ ⏎ .0` file | `_sage_const_p0 = RealNumber('.0') ⏎ x_sage_const_p0 ` | `_sage_const_p0 = RealNumber('.0') ⏎ x _sage_const_p0 ` |
| `x\ ⏎ \ ⏎ y` | `xy` | `x y` |
| `x\ ⏎ \ ⏎ y` file | `xy` | `x y` |
| `in\ ⏎ .5` | `inRealNumber('.5')` | `in RealNumber('.5')` |
| `in\ ⏎ .5` file | `_sage_const_p5 = RealNumber('.5') ⏎ in_sage_const_p5 ` | `_sage_const_p5 = RealNumber('.5') ⏎ in _sage_const_p5 ` |
| `print\ ⏎ x` | `printx` | `print x` |
| `print\ ⏎ x` file | `printx` | `print x` |
| `lambda\ ⏎ x:5` | `lambdax:Integer(5)` | `lambda x:Integer(5)` |
| `lambda\ ⏎ x:5` file | `_sage_const_5 = Integer(5) ⏎ lambdax:_sage_const_5 ` | `_sage_const_5 = Integer(5) ⏎ lambda x:_sage_const_5 ` |
| `é\ ⏎ é` | `éé` | `é é` |
| `é\ ⏎ é` file | `éé` | `é é` |
| `5r\ ⏎ if x else y` | `5if x else y` | `5 if x else y` |
| `f'{a\ ⏎ b}'` | `f'{ab}'` | `f'{a b}'` |
| `f'{a\ ⏎ b}'` file | `f'{ab}'` | `f'{a b}'` |
| `0x\ ⏎ ff` | `0xff` | `0x ff` |
| `0x\ ⏎ ff` file | `0xff` | `0x ff` |
| `...\ ⏎ 3` file | `_sage_const_3 = Integer(3) ⏎ Ellipsis_sage_const_3 ` | `_sage_const_3 = Integer(3) ⏎ Ellipsis _sage_const_3 ` |
| `if a: ⏎     \ ⏎   x` | `if a: ⏎       x` | `if a: ⏎     x` |
| `if a: ⏎     \ ⏎   x` file | `if a: ⏎       x` | `if a: ⏎     x` |
| `[5r\ ⏎ for x in y]` | `[5for x in y]` | `[5 for x in y]` |
| `a\ ⏎ b\ ⏎ c` | `abc` | `a b c` |
| `a\ ⏎ b\ ⏎ c` file | `abc` | `a b c` |
| `is\ ⏎ ...` | `isEllipsis` | `is Ellipsis` |
| `is\ ⏎ ...` file | `isEllipsis` | `is Ellipsis` |
| `5\ ⏎ .5` numeric_literals | `5.5` | `5 .5` |
| `...\ ⏎ 5` file | `_sage_const_5 = Integer(5) ⏎ Ellipsis_sage_const_5 ` | `_sage_const_5 = Integer(5) ⏎ Ellipsis _sage_const_5 ` |
| `x\ ⏎ 5` file | `_sage_const_5 = Integer(5) ⏎ x_sage_const_5 ` | `_sage_const_5 = Integer(5) ⏎ x _sage_const_5 ` |
| `x\ ⏎ 5` | `xInteger(5)` | `x Integer(5)` |
| `time\ ⏎ y = 3.5r ⏎ é^2` file | `_sage_const_2 = Integer(2) ⏎ timey = 3.5  ⏎ é**_sage_const_2 ` | `_sage_const_2 = Integer(2) ⏎ __time__ = cputime(); __wall__ = walltime(); y = 3.5 ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ é**_sage_const_2 ` |
| `y, z = 2 if x else 3, f( ⏎ 2, ⏎ 3) ⏎ if ...: ⏎   \ ⏎   from . import a# time x ⏎ ` file | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ y, z = _sage_const_2  if x else _sage_const_3 , f( ⏎ _sage_const_2 , ⏎ _sage_const_3 ) ⏎ if Ellipsis: ⏎     from . import a# time x` | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ y, z = _sage_const_2  if x else _sage_const_3 , f( ⏎ _sage_const_2 , ⏎ _sage_const_3 ) ⏎ if Ellipsis: ⏎   from . import a# time x` |
| `from __future__ import \ ⏎ annotations ⏎ from . import a ⏎ y, z = ZZ['x'], f(1..3) ⏎ ` file | `_sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ from __future__ import annotations ⏎ from . import a ⏎ y, z = ZZ['x'], f(ellipsis_iter(_sage_const_1 ,Ellipsis,_sage_const_3 ))` | `from __future__ import annotations; _sage_const_1 = Integer(1); _sage_const_3 = Integer(3) ⏎ from . import a ⏎ y, z = ZZ['x'], f(ellipsis_iter(_sage_const_1 ,Ellipsis,_sage_const_3 ))` |
| `R.<x> = QQ[['x']] ⏎ from \ ⏎ ... import a` | `R = QQ[['x']]; (x,) = R._first_ngens(1) ⏎ from Ellipsis import a` | `R = QQ[['x']]; (x,) = R._first_ngens(1) ⏎ from ... import a` |
| `x\ ⏎ .00` | `xRealNumber('.00')` | `x RealNumber('.00')` |
| `x\ ⏎ .00` file | `_sage_const_p00 = RealNumber('.00') ⏎ x_sage_const_p00 ` | `_sage_const_p00 = RealNumber('.00') ⏎ x _sage_const_p00 ` |
| `5r.\ ⏎ 0` file | `_sage_const_0 = Integer(0) ⏎ 5 ._sage_const_0 ` | `_sage_const_0 = Integer(0) ⏎ 5. _sage_const_0 ` |

### Lines that end in \r\n or \r
Every line end stays where it was typed. Sage drops the one after R.<x> = v, puts the one after f(x) = e into the brackets and the one after `time x` before the ;, and takes a lone \r for a part of the line.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `x = 1 # a ␍2` | `x = Integer(1) # a ␍2` | `x = Integer(1) # a ␍Integer(2)` |
| `x = 1 # a ␍2` file | `_sage_const_1 = Integer(1) ⏎ x = _sage_const_1  # a ⏎ 2` | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ x = _sage_const_1  # a ⏎ _sage_const_2 ` |
| `x = 1 # a ␍2` do_time | `x = Integer(1) # a ␍2` | `x = Integer(1) # a ␍Integer(2)` |
| `R.<x> = QQ[] ␍ ⏎ y ⏎ ` | `R = QQ['x']; (x,) = R._first_ngens(1) ⏎ y ⏎ ` | `R = QQ['x']; (x,) = R._first_ngens(1) ␍ ⏎ y ⏎ ` |
| `R.<x> = QQ[] ␍ ⏎ y ⏎ ` do_time | `R = QQ['x']; (x,) = R._first_ngens(1) ⏎ y ⏎ ` | `R = QQ['x']; (x,) = R._first_ngens(1) ␍ ⏎ y ⏎ ` |
| `f(x) = x ␍ ⏎ y ⏎ ` | `__tmp__=var("x"); f = symbolic_expression(x ␍).function(x) ⏎ y ⏎ ` | `__tmp__=var("x"); f = symbolic_expression(x).function(x) ␍ ⏎ y ⏎ ` |
| `f(x) = x ␍ ⏎ y ⏎ ` file | `__tmp__=var("x"); f = symbolic_expression(x ⏎ ).function(x) ⏎ y` | `__tmp__=var("x"); f = symbolic_expression(x).function(x) ⏎ y` |
| `f(x) = x ␍ ⏎ y ⏎ ` do_time | `__tmp__=var("x"); f = symbolic_expression(x ␍).function(x) ⏎ y ⏎ ` | `__tmp__=var("x"); f = symbolic_expression(x).function(x) ␍ ⏎ y ⏎ ` |

### The word time
`time and x` goes on with a variable `time`, and `time` alone on its line is that variable. A timed statement ends where Python says, also after several lines.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `time f( ⏎ 1) ⏎ y` file | `_sage_const_1 = Integer(1) ⏎ __time__ = cputime(); __wall__ = walltime(); f(; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ _sage_const_1 ) ⏎ y` | `_sage_const_1 = Integer(1) ⏎ __time__ = cputime(); __wall__ = walltime(); f( ⏎ _sage_const_1 ); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ y` |
| `time f( ⏎ 1) ⏎ y` do_time | `__time__ = cputime(); __wall__ = walltime(); f(; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ Integer(1)) ⏎ y` | `__time__ = cputime(); __wall__ = walltime(); f( ⏎ Integer(1)); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ y` |
| `time and x` do_time | `__time__ = cputime(); __wall__ = walltime(); and x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time and x` |
| `time in x` do_time | `__time__ = cputime(); __wall__ = walltime(); in x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time in x` |
| `time is x` do_time | `__time__ = cputime(); __wall__ = walltime(); is x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time is x` |
| `time or x` do_time | `__time__ = cputime(); __wall__ = walltime(); or x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time or x` |
| `time and x` file | `__time__ = cputime(); __wall__ = walltime(); and x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time and x` |
| `time in x` file | `__time__ = cputime(); __wall__ = walltime(); in x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time in x` |
| `time is x` file | `__time__ = cputime(); __wall__ = walltime(); is x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time is x` |
| `time or x` file | `__time__ = cputime(); __wall__ = walltime(); or x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time or x` |
| `time;x` do_time | `__time__ = cputime(); __wall__ = walltime(); x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time;x` |
| `time if x else y` do_time | `__time__ = cputime(); __wall__ = walltime(); if x else y; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time if x else y` |
| `time if x else y` file | `__time__ = cputime(); __wall__ = walltime(); if x else y; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time if x else y` |
| `time not in x` do_time | `__time__ = cputime(); __wall__ = walltime(); not in x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time not in x` |
| `time not in x` file | `__time__ = cputime(); __wall__ = walltime(); not in x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time not in x` |
| `time is not x` do_time | `__time__ = cputime(); __wall__ = walltime(); is not x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time is not x` |
| `time is not x` file | `__time__ = cputime(); __wall__ = walltime(); is not x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time is not x` |
| `time ⏎ ` do_time | ` ⏎ __time__ = cputime(); __wall__ = walltime(); ;; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time ⏎ ` |
| `time ⏎ ` file | ` ⏎ __time__ = cputime(); __wall__ = walltime(); ;; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time` |
| `time ⏎ x` do_time | ` ⏎ __time__ = cputime(); __wall__ = walltime(); ;x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time ⏎ x` |
| `time ⏎ x` file | ` ⏎ __time__ = cputime(); __wall__ = walltime(); ;x; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))` | `time ⏎ x` |
| `time x = [1, ⏎ 2] ⏎ y` do_time | `__time__ = cputime(); __wall__ = walltime(); x = [Integer(1),; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ Integer(2)] ⏎ y` | `__time__ = cputime(); __wall__ = walltime(); x = [Integer(1), ⏎ Integer(2)]; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ y` |
| `time x = [1, ⏎ 2] ⏎ y` file | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ __time__ = cputime(); __wall__ = walltime(); x = [_sage_const_1 ,; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ _sage_const_2 ] ⏎ y` | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ __time__ = cputime(); __wall__ = walltime(); x = [_sage_const_1 , ⏎ _sage_const_2 ]; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ y` |
| `time x = (1, ⏎ 2); y` do_time | `__time__ = cputime(); __wall__ = walltime(); x = (Integer(1),; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ Integer(2)); y` | `__time__ = cputime(); __wall__ = walltime(); x = (Integer(1), ⏎ Integer(2)); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))); y` |
| `time x = (1, ⏎ 2); y` file | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ __time__ = cputime(); __wall__ = walltime(); x = (_sage_const_1 ,; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ _sage_const_2 ); y` | `_sage_const_1 = Integer(1); _sage_const_2 = Integer(2) ⏎ __time__ = cputime(); __wall__ = walltime(); x = (_sage_const_1 , ⏎ _sage_const_2 ); print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))); y` |
| `'%s'%2; x is not 2 ⏎ time y, z = f( ⏎ 2, ⏎ 3), a^^b # c 2^3 ⏎ ` file numeric_literals | `'%s'%Integer(2); x is not Integer(2) ⏎ __time__ = cputime(); __wall__ = walltime(); y, z = f(; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ Integer(2), ⏎ Integer(3)), a^b # c 2^3` | `'%s'%Integer(2); x is not Integer(2) ⏎ __time__ = cputime(); __wall__ = walltime(); y, z = f( ⏎ Integer(2), ⏎ Integer(3)), a^b ; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))# c 2^3` |

### Implicit products in a file (our choice)
The text is the one outside a file, with its numbers made once. Sage leaves 2 in 2x as Python's number, reads 2j and 2L as one number and 2.5x as 2. times 5x.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `2x` file | `2*x` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*x` |
| `2.5x` file | `_sage_const_2p = RealNumber('2.') ⏎ _sage_const_2p 5*x` | `_sage_const_2p5 = RealNumber('2.5') ⏎ _sage_const_2p5*x` |
| `2.5x` file | `_sage_const_2p = RealNumber('2.') ⏎ _sage_const_2p*5*x` | `_sage_const_2p5 = RealNumber('2.5') ⏎ _sage_const_2p5*x` |
| `2j` file | `_sage_const_2j = ComplexNumber(0, '2') ⏎ _sage_const_2j ` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*j` |
| `2jx` file | `2*jx` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*jx` |
| `2L` file | `2 ` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*L` |
| `2l` file | `2 ` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*l` |
| `2Lx` file | `2*Lx` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*Lx` |
| `2rx` file | `2*rx` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*rx` |
| `2x.0` file | `2*x.gen(0)` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*x.gen(0)` |
| `2x 3y` file | `2*x*3*y` | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ _sage_const_2*x*_sage_const_3*y` |
| `2x y` file | `2*x*y` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*x*y` |
| `2x^2` file | `_sage_const_2 = Integer(2) ⏎ 2*x**_sage_const_2 ` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*x**_sage_const_2 ` |
| `2e` file | `2*e` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*e` |
| `2e3x` file | `2e3*x` | `_sage_const_2e3 = RealNumber('2e3') ⏎ _sage_const_2e3*x` |
| `3x + 3` file | `_sage_const_3 = Integer(3) ⏎ 3*x + _sage_const_3 ` | `_sage_const_3 = Integer(3) ⏎ _sage_const_3*x + _sage_const_3 ` |
| `007x` file | `007*x` | `_sage_const_007 = Integer(7) ⏎ _sage_const_007*x` |
| `2x(3)` file | `_sage_const_3 = Integer(3) ⏎ 2*x(_sage_const_3 )` | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ _sage_const_2*x(_sage_const_3 )` |
| `2if x else 3` file | `_sage_const_3 = Integer(3) ⏎ 2if x else _sage_const_3 ` | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ _sage_const_2 if x else _sage_const_3 ` |
| `2if x else 3` file | `_sage_const_3 = Integer(3) ⏎ 2if*x else _sage_const_3 ` | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ _sage_const_2 if x else _sage_const_3 ` |
| `2if x else 3` file numeric_literals | `2if*x else Integer(3)` | `Integer(2)if x else Integer(3)` |
| `[2x..3y]` file | `(ellipsis_range(2*x,Ellipsis,3*y))` | `_sage_const_2 = Integer(2); _sage_const_3 = Integer(3) ⏎ (ellipsis_range(_sage_const_2*x,Ellipsis,_sage_const_3*y))` |
| `f(2x, 2)` file | `_sage_const_2 = Integer(2) ⏎ f(2*x, _sage_const_2 )` | `_sage_const_2 = Integer(2) ⏎ f(_sage_const_2*x, _sage_const_2 )` |
| `2_0x` file | `2*_0x` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*_0x` |
| `.5x` file | `.5*x` | `_sage_const_p5 = RealNumber('.5') ⏎ _sage_const_p5*x` |
| `2n` file | `2*n` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*n` |
| `2J` file | `_sage_const_2j = ComplexNumber(0, '2') ⏎ _sage_const_2j ` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*J` |
| `2x; 2` file | `_sage_const_2 = Integer(2) ⏎ 2*x; _sage_const_2 ` | `_sage_const_2 = Integer(2) ⏎ _sage_const_2*x; _sage_const_2 ` |
| `a 2x` file | `a*2*x` | `_sage_const_2 = Integer(2) ⏎ a*_sage_const_2*x` |
| `R.<x> = QQ['t'][]; f(x) = x^2 ⏎ time [1, ␍ ⏎ 2]; 2j` file | `_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_2j = ComplexNumber(0, '2') ⏎ R = QQ['t']['x']; (x,) = R._first_ngens(1); __tmp__=var("x"); f = symbolic_expression(x**_sage_const_2 ).function(x) ⏎ time [_sage_const_1 , ⏎ _sage_const_2 ]; _sage_const_2j ` | `_sage_const_2 = Integer(2); _sage_const_1 = Integer(1) ⏎ R = QQ['t']['x']; (x,) = R._first_ngens(1); __tmp__=var("x"); f = symbolic_expression(x**_sage_const_2 ).function(x) ⏎ time [_sage_const_1 , ⏎ _sage_const_2 ]; _sage_const_2*j` |

### Implicit products after a word that ends in time (our choice)
Sage puts no * after `time`, `cputime` or `xtime`. Open: the first part's parser makes a product there, and the text says what it reads.

| Input | Sage 10.10 prints | Here |
|---|---|---|
| `... time x` | `... time x` | `... time*x` |
| `... 3; time y` | `... Integer(3); time y` | `... Integer(3); time*y` |
| `time x` | `time x` | `time*x` |
| `a time b` | `a*time b` | `a*time*b` |
| `y = time x` | `y = time x` | `y = time*x` |
| `time 2` | `time Integer(2)` | `time*Integer(2)` |
| `time x y` | `time x*y` | `time*x*y` |
| `x; time y` | `x; time y` | `x; time*y` |
| `if 1: time x` | `if Integer(1): time x` | `if Integer(1): time*x` |
| `cputime x` | `cputime x` | `cputime*x` |
| `(time x)` | `(time x)` | `(time*x)` |
| `%time 2` | `%time Integer(2)` | `%time*Integer(2)` |
| `time  x = 2` | `time  x = Integer(2)` | `time*x = Integer(2)` |
| `time load('a')` | `time load('a')` | `time*load('a')` |
| `xtime y` | `xtime y` | `xtime*y` |
| `walltime x` | `walltime x` | `walltime*x` |
| `runtime x` | `runtime x` | `runtime*x` |
| `x.time y` | `x.time y` | `x.time*y` |
| `time.time x` | `time.time x` | `time.time*x` |
| `1time x` | `Integer(1)*time x` | `Integer(1)*time*x` |
| `class A: y, z = time^2, 1L ⏎ try: ⏎     time y, z = 1.5, 'a^2' ⏎ except E: del x ⏎ ` file | `_sage_const_2 = Integer(2); _sage_const_1p5 = RealNumber('1.5') ⏎ class A: y, z = time**_sage_const_2 , 1  ⏎ try: ⏎     __time__ = cputime(); __wall__ = walltime(); y, z = _sage_const_1p5 , 'a^2'; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ except E: del x` | `_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_1p5 = RealNumber('1.5') ⏎ class A: y, z = time**_sage_const_2 , _sage_const_1*L ⏎ try: ⏎     __time__ = cputime(); __wall__ = walltime(); y, z = _sage_const_1p5 , 'a^2'; print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__))) ⏎ except E: del x` |
| `assert 2^3, """a ⏎ 2^3""" ⏎ time  x is not 2; -1.e3 ⏎ ` | `assert Integer(2)**Integer(3), """a ⏎ 2^3""" ⏎ time  x is not Integer(2); -RealNumber('1.e3') ⏎ ` | `assert Integer(2)**Integer(3), """a ⏎ 2^3""" ⏎ time*x is not Integer(2); -RealNumber('1.e3') ⏎ ` |
