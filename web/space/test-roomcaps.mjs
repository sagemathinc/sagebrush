// ci: web-browser/space order=7 runner=bun
// A file's room within the viewer's limits (src/pyroom.ts, src/jsroom.ts, src/coderoom.ts), in Bun (Sage's parser
// is TypeScript): what is parsed is at most ROOM_TEXT bytes in UTF-8; and a room is checked
// whole before it is laid out, so one over the limits never is, Python's or JavaScript's. The sentinel is laid.rooms
// (src/roomlayout.ts), the count of layouts begun: a refused room leaves it as it was.
//   bun web/space/test-roomcaps.mjs
import { cellNames, pythonRoom } from "./src/pyroom.ts";
import { jsRoom } from "./src/jsroom.ts";
import { laid } from "./src/roomlayout.ts";
import { run } from "./src/run.ts";
import { notebookRoom, parsed } from "./src/nbroom.ts";
import { LIMITS, ROOM_TEXT, utf8Bytes } from "./src/read.ts";

let failures = 0;
const ok = (c, what, detail) => { console.log((c ? "ok   " : "FAIL ") + what + (c || detail === undefined ? "" : `: ${JSON.stringify(detail)}`)); if (!c) failures++; };
const refused = (f, re) => { try { f(); return null; } catch (e) { return re.test(String(e?.message)) ? true : String(e?.message); } };

// IPython 9.19.1 (#2818): a notebook cell run again in its room keeps the displayed text in place.
{
  const code = "print('left', end='')\ndisplay(3)\nprint('right')";
  const kernel = { execute(src, opts, sink) {
    if (src === code) { sink.out("left"); sink.display({ "text/plain": "3" }); sink.out("right\n"); }
    sink.done(0);
  } };
  const r = await run(code, "python", { kernel });
  ok(r.out === "left3\nright\n", "text display between writes in a room", r.out);
}

// ---- a Sage file is held to ROOM_TEXT bytes (UTF-8) as typed, exactly
{
  const stmts = "R.<x> = QQ[]\n".repeat(20000), euros = 20000; // (then a comment of € and a's to fill it)
  const fill = (extra) => stmts + "#" + "€".repeat(euros) + "a".repeat(ROOM_TEXT - stmts.length - 2 - 3 * euros + extra) + "\n";
  ok(utf8Bytes(fill(0)) === ROOM_TEXT && utf8Bytes(fill(1)) === ROOM_TEXT + 1, "the exact samples: 1,048,576 bytes, and one more");
  let exact = null;
  try { exact = pythonRoom(fill(0), { path: "cap.sage" }); } catch (e) { exact = String(e?.message); }
  ok(typeof exact === "object" && exact?.nodes?.length >= 1, "a Sage file of exactly 1 MiB (€ in it) is entered", exact);
  ok(refused(() => pythonRoom(fill(1), { path: "cap.sage" }), /too long to enter/) === true, "one byte more isn't");
}

// ---- Sage's ranges (`..`) take no longer than other code
{
  // (an ordinary Sage file with a few ranges)
  const plain = "R.<x> = QQ[]\nfor i in [1..10]:\n    print(i^2)\nv = [2,4..20]\ndef f(n):\n    return sum([1..n])\n";
  let r = null;
  try { r = pythonRoom(plain, { path: "plain.sage" }); } catch (e) { r = String(e?.message); }
  ok(r?.nodes?.some((n) => n.name === "f"), "an ordinary Sage file with a few ranges is entered", r);
  // (1 MiB of ranges, closed and never closed, each in a child given a real deadline)
  for (const [what, text, want] of [["ranges, one to a line", '"v = [1..2]\\n".repeat(Math.floor((1 << 20) / 11))', /^entered$/], ["ranges never closed", '"[1,..,".repeat(Math.floor((1 << 20) / 6))', /SyntaxError/]]) {
    const child = Bun.spawnSync(["bun", "-e", `import { pythonRoom } from ${JSON.stringify(new URL("./src/pyroom.ts", import.meta.url).pathname)};
      try { pythonRoom(${text}, { path: "worst.sage" }); console.log("entered"); } catch (e) { console.log(String(e?.message)); }`], { timeout: 20000, stdout: "pipe", stderr: "pipe" });
    const said = child.stdout.toString().trim();
    ok(child.exitCode === 0 && want.test(said), `1 MiB of ${what}: done within 20 s`, { code: child.exitCode, said, signal: child.signalCode });
  }
}

// ---- a Sage file's numbers are made at its top, so R.<x> = v may end in one there; in a cell it's an error
{
  let r = null;
  try { r = pythonRoom("V.<a,b> = QQ^2\ndef f(n):\n    return n*a\n", { path: "gens.sage" }); } catch (e) { r = String(e?.message); }
  ok(r?.nodes?.some((n) => n.name === "f"), "V.<a,b> = QQ^2 in a Sage file is entered", r);
  ok(cellNames("V.<a,b> = QQ^2", { sage: true }) === null && cellNames("V.<a,b> = F(QQ, 2)", { sage: true }) !== null, "…and in a cell it isn't read");
}

// ---- the t of Sage's f(t) = t^2 is that definition's own: it hides no other t, and reads none
{
  const file = (s) => pythonRoom("t = 7\n\ndef zz(): pass\n\n" + s + "\n", { path: "own.sage" }).edges.some((e) => e.to === "b:1");
  const cell = (s) => cellNames(s, { sage: true }).uses.includes("t");
  for (const [what, src, reads] of [
    ["a default beside it", "def g(a=t):\n    f(t) = t^2\n    return a", true],
    ["a read after it", "def g():\n    f(t) = t^2\n    return t", true],
    ["a definition in a function inside", "def g():\n    def h():\n        f(t) = t\n    return t", true],
    ["a method's default", "class A:\n    def m(self, a=t):\n        f(t) = t", true],
    ["a class body", "class A:\n    f(t) = t\n    b = t", true],
    ["a read before it in a block", "if zz:\n    print(t)\n    f(t) = t", true],
    ["the definition alone", "def g():\n    f(t) = t.x() + t(3)", false],
    ["the definition in a block", "if zz:\n    f(t) = t^2", false],
    ["a function's own t", "def g():\n    t = 1\n    f(t) = t\n    return t", false],
    ["a default of the same name", "def g(t=t):\n    return t", true],
    ["a decorator beside a local t", "@d(t)\ndef g():\n    t = 1", true],
  ]) ok(file(src) === reads && cell(src) === reads, `f(t) = t^2: ${what} ${reads ? "reads the file's t" : "doesn't read the file's t"}`, [file(src), cell(src)]);
  ok(cellNames("def g():\n    f(t) = t\nh(x) = x", { sage: true }).defs.sort().join() === "g,h,x", "…a function's f(t) = t binds no name of the cell, the cell's own h(x) = x binds x");
}

// ---- a method's header (defaults, decorators, annotations) is read in the class body around it: a name bound there
// before is the class's, not the file's; so neither a cycle nor a link that isn't there
{
  const point = "class Point:\n    x = 0\n    def __init__(self, x=x):\n        self.x = x\n\nx = Point().x\nprint(x)\n";
  const setter = "class C:\n    @property\n    def value(self):\n        return 1\n    @value.setter\n    def value(self, v):\n        pass\n\nc = C()\nvalue = c.value\n";
  for (const sage of [false, true]) {
    const mode = sage ? "sage" : "python";
    const links = (s) => pythonRoom(s, { sage }).edges.map((e) => `${e.from} > ${e.to} ${e.kind}`).join(", ");
    const cells = (...codes) => notebookRoom({ mode, cells: codes.map((code, i) => ({ id: "c" + i, code })) }).edges.map((e) => `${e.from} > ${e.to}`).join(", ");
    ok(links(point) === "b:6 > c:Point calls", `${mode}: a default that reads the class's own x: no link back`, links(point));
    ok(links(setter) === "b:9 > c:C calls", `${mode}: @value.setter reads the class's own value: no link back`, links(setter));
    const [cls, rest] = point.split("\n\n"), one = cells(cls, rest), above = cells("x = 5", cls), plain = cells("y = 5", cls);
    ok(one.split(", ").length === 1 && one !== "" && above === plain, `${mode}: the same in a notebook, also below another x`, [one, above, plain]);
    // (a file whose first block binds x, a class, and whether the class is linked to that x)
    for (const [what, src, want] of [
      ["bound in the class before", "class A:\n    x = 0\n    def m(self, y=x): pass", false],
      ["bound in the class only after", "class A:\n    def m(self, x=x): pass\n    x = 0", true],
      ["not bound in the class", "class A:\n    def m(self, x=x): pass", true],
      ["bound under an if", "class A:\n    if x9:\n        x = 0\n    def m(self, x=x): pass", false],
      ["bound and deleted", "class A:\n    x = 0\n    del x\n    def m(self, x=x): pass", false],
      ["bound in a loop", "class A:\n    for x in []: pass\n    def m(self, x=x): pass", false],
      ["a class with a metaclass", "class A(metaclass=M):\n    def m(self, x=x): pass", false],
      ["bound in the class around the class", "class A:\n    x = 0\n    class B:\n        def m(self, y=x): pass", true],
      ["a method under an if, bound before it", "class A:\n    x = 0\n    if x9:\n        def m(self, y=x): pass", false],
      ["a decorator, bound before", "class A:\n    x = 0\n    @x\n    def m(self): pass", false],
      ["a decorator, not bound", "class A:\n    @x.y\n    def m(self, x): pass", true],
      ["an annotation, bound before", "class A:\n    x = int\n    def m(self, y: x): pass", false],
      ["an annotation, not bound", "class A:\n    def m(self, x: x): pass", true],
      ["an annotation, bound after (by the version)", "class A:\n    def m(self, x: x): pass\n    x = int", false],
      ["a lambda's body doesn't see the class's", "class A:\n    x = 0\n    def m(self, y=lambda: x): pass", true],
      ["a lambda's own", "class A:\n    def m(self, y=lambda x: x): pass", false],
      ["a comprehension's first iterable does", "class A:\n    x = []\n    def m(self, y=[1 for i in x]): pass", false],
      ["a comprehension's element doesn't", "class A:\n    x = 0\n    def m(self, y=[x for i in x]): pass", true],
      ["the header's is the class's, the body's the file's", "class A:\n    x = 0\n    def m(self, y=x): return x", true],
      ["a function's default of its parameter's name", "def g(x=x): return x", true],
    ]) {
      const e = pythonRoom("x = 7\n\ndef zz(): pass\n\n" + src + "\n", { sage }).edges;
      ok(e.some((l) => l.to === "b:1") === want, `${mode}: x ${what}: ${want ? "the file's" : "no link to the file's"}`, e);
    }
    ok(links("def g(len=len): return len('a')\n\nlen = g()\n") === "b:3 > f:g calls", `${mode}: a default read before the file binds the name: no link`, links("def g(len=len): return len('a')\n\nlen = g()\n"));
  }
}

// ---- a room is checked whole before it is laid out, and refused ones never are (Python, then JavaScript)
const langs = {
  python: { room: (t) => pythonRoom(t, { path: "many.py" }), fn: (i, body) => `def f${i}():\n    ${body || "pass"}\n`, call: (j) => `f${j}()` },
  javascript: { room: (t) => jsRoom(t, { path: "many.js" }), fn: (i, body) => `function f${i}() { ${body} }\n`, call: (j) => `f${j}();` },
};
for (const [lang, L] of Object.entries(langs)) {
  const fns = (n) => Array.from({ length: n }, (_, i) => L.fn(i, "")).join("");
  // (n functions each calling every other: n(n-1) links)
  const calling = (n) => Array.from({ length: n }, (_, i) => L.fn(i, Array.from({ length: n }, (_, j) => j).filter((j) => j !== i).map(L.call).join(lang === "python" ? "; " : " "))).join("");
  let before = laid.rooms, r = null;
  try { r = L.room(fns(LIMITS.nodes)); } catch (e) { r = String(e?.message); }
  ok(r?.nodes?.length === LIMITS.nodes && r.nodes.every((n) => Array.isArray(n.position)) && laid.rooms === before + 1, `${lang}: a file of ${LIMITS.nodes} functions is laid out, once`, typeof r === "string" ? r : laid.rooms - before);
  before = laid.rooms;
  ok(refused(() => L.room(fns(LIMITS.nodes + 1)), /more than 4000 objects/) === true && laid.rooms === before, `${lang}: one function more is refused before any layout begins`, laid.rooms - before);
  before = laid.rooms;
  try { r = L.room(calling(141)); } catch (e) { r = String(e?.message); }
  ok(r?.edges?.length === 141 * 140 && laid.rooms === before + 1, `${lang}: 141 functions calling each other (19,740 links) are laid out`, typeof r === "string" ? r : r?.edges?.length);
  before = laid.rooms;
  ok(refused(() => L.room(calling(150)), /more than 20000 links/) === true && laid.rooms === before, `${lang}: 150 of them (22,350 links) are refused before any layout begins`, laid.rooms - before);
}

// ---- a notebook's room: its cells and code admitted before any cell is parsed (parsed.cells, the sentinel)
{
  const nb = (cells, mode = "python") => ({ format: "sagebrush-notebook-cells", mode, cells });
  const room = (x) => { try { return notebookRoom(x, { path: "n.ipynb" }); } catch (e) { return String(e?.message); } };
  // (code exactly ROOM_TEXT in all, over two cells, € in it; then one byte more)
  const half = ROOM_TEXT / 2, cell = (n, k) => ({ id: "c" + k, code: "x = 1\n#" + "€".repeat(1000) + "a".repeat(n - 7 - 3000) });
  const at = [cell(half, 1), cell(half, 2)];
  ok(at.reduce((n, c) => n + utf8Bytes(c.code), 0) === ROOM_TEXT, "the cells' code is exactly 1 MiB in UTF-8");
  let before = parsed.cells;
  const r1 = room(nb(at));
  ok(r1?.nodes?.length === 2 && parsed.cells === before + 2, "a notebook of exactly 1 MiB of code is entered", r1);
  before = parsed.cells;
  ok(/too long to enter/.test(room(nb([cell(half, 1), cell(half + 1, 2)]))) && parsed.cells === before, "one byte more: refused before any cell is parsed");
  // (as many cells as a space may have objects; one more is refused before any is parsed)
  const many = (n) => Array.from({ length: n }, (_, k) => ({ id: "c" + k, code: "x = " + k }));
  before = parsed.cells;
  const r2 = room(nb(many(LIMITS.nodes)));
  ok(r2?.nodes?.length === LIMITS.nodes && parsed.cells === before + LIMITS.nodes, `${LIMITS.nodes} cells are entered`, typeof r2 === "string" ? r2 : r2?.nodes?.length);
  before = parsed.cells;
  ok(/more than 4000 cells/.test(room(nb(many(LIMITS.nodes + 1)))) && parsed.cells === before, "one cell more: refused before any is parsed");
  // (the count stops at the first cell past the limit: the next isn't even looked at)
  let touched = false;
  const later = { id: "later", get code() { touched = true; return "y = 2"; } };
  ok(/too long to enter/.test(room(nb([{ id: "big", code: "#".repeat(ROOM_TEXT + 1) }, later]))) && !touched, "the count stops at the first cell past 1 MiB: the cell after it isn't read");
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
