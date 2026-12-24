// A function's variable that is not set, or not any more, is UnboundLocalError wherever it is read: the compiler leaves
// the check out only where the variable is certain to be set. What is evaluated first counts too: `x in y` is x, then y,
// and a method is looked up before its arguments are read. The answers are CPython 3.14's.
import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/compile";

const ROWS: [body: string, answer: string][] = [
  ["for i in [1,2]: break\nelse: u = 1\nreturn u", "unset u"],
  ["while True: break\nelse: u = 1\nreturn u", "unset u"],
  ["for i in range(2): break\nelse: u = 1\nreturn u", "unset u"],
  ["for i in []: pass\nelse: u = 1\nreturn u", "1"],
  ["u = 1\nfor i in [1]: del u\nreturn u", "unset u"],
  ["u = 1\nfor i in range(2):\n    v = u\n    del u\nreturn v", "unset u"],
  ["u = 1\nwhile u:\n    del u\nreturn u", "unset u"],
  ["u = 1\nfor i in [1,2]: break\nelse: del u\nreturn u", "1"],
  ["u = 1\nfor i in [1,2]: pass\nelse: del u\nreturn u", "unset u"],
  ["u = 1\ntry: del u\nexcept KeyError: pass\nreturn u", "unset u"],
  ["u = 1\ntry:\n    del u\n    1/0\nexcept ZeroDivisionError: return u", "unset u"],
  ["u = 1\ntry: 1/0\nexcept ZeroDivisionError: del u\nreturn u", "unset u"],
  ["u = 1\ntry: pass\nexcept ZeroDivisionError: pass\nelse: del u\nreturn u", "unset u"],
  ["u = 1\ntry: del u\nfinally: v = u\nreturn u", "unset u"],
  ["u = 1\ntry: pass\nfinally: del u\nreturn u", "unset u"],
  ["u = 1\nfor i in [1]:\n    try: 1/0\n    except ZeroDivisionError as u: pass\nreturn u", "unset u"],
  ["u = 1\ntry: 1/0\nexcept ZeroDivisionError as u: pass\nreturn u", "unset u"],
  ["u = 1\ntry: 1/0\nexcept ZeroDivisionError as u: del u\nreturn u", "unset u"],
  ["import contextlib\nu = 1\nwith contextlib.nullcontext(): del u\nreturn u", "unset u"],
  ["import contextlib\nwith contextlib.suppress(ZeroDivisionError):\n    1/0\n    u = 1\nreturn u", "unset u"],
  ["match 3:\n    case 4: u = 1\nreturn u", "unset u"],
  ["match 3:\n    case [u, 5]: pass\n    case _: pass\nreturn u", "unset u"],
  ["match [3, 4]:\n    case [u, 5]: pass\n    case _: pass\nreturn 0", "0"],
  ["if False and (u := 1): pass\nreturn u", "unset u"],
  ["v = 0 and (u := 1)\nreturn u", "unset u"],
  ["v = [0 for i in [] if (u := i)]\nreturn u", "unset u"],
  ["v = 1 if True else (u := 2)\nreturn u", "unset u"],
  ["v = 1 < 0 < (u := 2)\nreturn u", "unset u"],
  ["for u in []: pass\nreturn u", "unset u"],
  ["for i in [1,2]:\n    if i == 1: continue\n    u = 1\n    break\nelse: w = 1\nreturn w", "unset w"],
  ["u = 1\nif True: del u\nreturn u", "unset u"],
  ["u = 1\ndel u\nu += 1\nreturn u", "unset u"],
  ["assert True, (u := 1)\nreturn u", "unset u"],
  ["u = 1\nfor i in range(2):\n    for j in range(2):\n        v = u\n    del u\nreturn v", "unset u"],
  ["while (u := 0): pass\nreturn u", "0"],
  ["while False and (u := 0): pass\nreturn u", "unset u"],
  ["try: [][0]\nexcept ZeroDivisionError: u = 1\nexcept IndexError: return u", "unset u"],
  ["try: pass\nexcept ZeroDivisionError: u = 1\nelse: return u", "unset u"],
  ["try: v = 1\nexcept ZeroDivisionError: u = 1\nelse: return v", "1"],
  ["v = (u := u + 1)\nreturn v", "unset u"],
  ["for i in range(2):\n    if i: return u\n    try: 1/0\n    except ZeroDivisionError as u: v = u\nreturn u", "unset u"],
  ["with open('/dev/null') as u, open('/dev/null') as v: w = 1\nreturn w, u.closed", "(1, True)"],
  ["import contextlib\nclass S:\n    def __enter__(self): raise KeyError\n    def __exit__(self, *a): return True\nwith contextlib.suppress(KeyError), S() as u: pass\nreturn u", "unset u"],
  ["def g(p):\n    for i in range(2):\n        v = p\n        del p\n    return v\nreturn g(1)", "unset p"],
  ["a, u = 1, 2\nfor i in range(2):\n    a = u\n    del (a, [u])\nreturn a", "unset u"],
  ["try: u = 1\nfinally: v = 2\nreturn u + v", "3"],
  ["def g():\n    try: u = 1; yield u\n    finally: w = u\n    return\nreturn list(g())", "[1]"],
  ["match [3, 4]:\n    case [u, 5]: pass\n    case _: pass\nreturn u", "unset u"],
  ["match {'a': 1}:\n    case {'b': u} | {'a': 2 as u}: pass\nreturn u", "unset u"],
  ["u = [w := 1, w]\nreturn u", "[1, 1]"],
  ["if (u := 5) > 3: return u\nreturn 0", "5"],
  ["g = lambda: [0 and (k := 3), k]\nreturn g()", "unset k"],
  ["class C:\n    x = 1\n    del x\n    y = x\nreturn C", "NameError: name 'x' is not defined"],
  ["return (u := 1) in [1, u]", "True"],
  ["return (u := 1) not in [1, u]", "False"],
  ["False and (u := 1)\nreturn None.append(u)", "AttributeError: 'NoneType' object has no attribute 'append'"],
  ["False and (u := 1)\nreturn [].append(None.append([u]))", "AttributeError: 'NoneType' object has no attribute 'append'"],
  ["False and (u := 1)\ntry: None.append(u)\nexcept AttributeError: return 5", "5"],
  ["False and (u := 1)\nreturn [].append(u)", "unset u"],
  ["return (u := u in (u := [1]))", "unset u"],
  ["return [(u := u + 1) for i in [0]]", "unset u"],
  ["u = 1\ndel u\nreturn [u for i in [0]]", "unset u"],
  ["u = 1\ndel u\nreturn {i: [u for j in [0]] for i in [0]}", "unset u"],
  ["u = 1\ndel u\nreturn list(u for i in [0])", "NameError: cannot access free variable 'u' where it is not associated with a value in enclosing scope"],
  ["u = 1\ndel u\nreturn [(lambda: u)() for i in [0]]", "NameError: cannot access free variable 'u' where it is not associated with a value in enclosing scope"],
  ["u = 1\ndel u\nreturn list([u for i in [0]] for j in [0])", "NameError: cannot access free variable 'u' where it is not associated with a value in enclosing scope"],
  ["try: [(u := u + 1) for i in [0]]\nexcept UnboundLocalError: return 5", "5"],
  ["l = []\nl.append(1) in [l.append(2)]\nreturn l", "[1, 2]"],
  ["l = []\n(l.append(1) or 1) in (l.append(2) or [1]) in (l.append(3) or [True])\nreturn l", "[1, 2, 3]"],
  ["u = 1\nreturn u in (u := [1]), u", "(True, [1])"],
  ["u = [1]\nreturn (u := 1) in [u], 1 in [u]", "(True, True)"],
];
test("reading a variable that is perhaps not set", async () => {
  await C.initParser();
  C.R.importModule("sys").path.push(C.libDir());
  const functions = ROWS.map(([body], k) => `def f${k}():\n    ${body.replaceAll("\n", "\n    ")}\n`).join("");
  const m: any = C.execModule(`${functions}
def answer(f):
    try:
        return repr(f())
    except UnboundLocalError as e:
        return str(e).replace("cannot access local variable '", "unset ").replace("' where it is not associated with a value", "")
    except BaseException as e:
        return type(e).__name__ + ": " + str(e)
answers = [answer(f) for f in (${ROWS.map((_, k) => "f" + k).join(", ")},)]
`, "<unset>", "unset_names", false);
  assert.deepEqual(ROWS.map(([body], k) => [body, m.answers[k]]), ROWS);
});
