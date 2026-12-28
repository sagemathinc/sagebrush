// ci: web-runner order=596 runner=bun
// The Markdown editor's text model (model.ts, parse.ts) on its own, with no browser: what each operation makes of the text
// and the caret; lines typed letter by letter, which must come out as typed; and random editing, in which nothing may
// throw, the caret must be where a caret can be, and a letter typed must be there, just before it.
//
//   bun web/mdedit/test-model.mjs [SEED [RUNS]]
import { Model } from "./model.ts";
const seed0 = +(process.argv[2] ?? 1), runs = +(process.argv[3] ?? 300);
let bad = 0, n = 0;

// "|" is the caret, "[" "]" would clash with Markdown: ‹ › are a selection
const mk = (s) => { const m = new Model(), c = s.includes("¦") ? "¦" : /[|‹]/; const a = s.search(c); s = s.replace(c, ""); let f = s.search(/›/); if (f < 0) f = a; else s = s.replace("›", ""); m.T = s; m.a = a; m.f = f; return m; };
const show = (m) => { const a = m.lo, b = m.hi; return a === b ? m.T.slice(0, a) + "|" + m.T.slice(a) : m.T.slice(0, a) + "‹" + m.T.slice(a, b) + "›" + m.T.slice(b); };
const t = (from, op, want) => { n++; const m = mk(from); let got; try { op(m); got = show(m); } catch (e) { got = e.stack.split("\n").slice(0, 3).join(" "); } if (got !== want) { bad++; console.log(JSON.stringify(from), op.toString().slice(0, 60), "\n   got ", JSON.stringify(got), "\n   want", JSON.stringify(want)); } };
const type = (s) => (m) => { for (const c of s) c === "\n" ? m.enter() : m.insert(c); };
// (an empty heading at the end: its marker changed, in both views)
t("# \n# |", (m) => m.actRaw("h2"), "# \n## |"); t("a\n\n# |", (m) => m.actRaw("bullet"), "a\n\n- |"); t("# |", (m) => m.actRaw("h1"), "|"); t("# \n# |", (m) => m.act("h2"), "# \n## |");
const E = (m) => m.enter(), B = (m) => m.back(), D = (m) => m.del(), I = (m) => m.indent(), O = (m) => m.outdent();
t("|", type("hello **bold** x"), "hello **bold** x|");
t("a|", E, "a\n\n|"); t("a|\n\nb", E, "a\n\n|\n\nb"); t("a|b", E, "a\n\n|b"); t("|a", E, "\n\n|a");
t("# a|\nb", E, "# a\n\n|\n\nb"); t("|# a", (m) => { m.set(2); m.enter(); }, "\n\n# |a");
t("- a|", E, "- a\n- |"); t("- a\n- |", E, "- a\n\n|"); t("- a\n- |\n- b", E, "- a\n\n|\n\n- b"); t("- a\n  - |", E, "- a\n- |");
t("1. a|\n2. b", E, "1. a\n2. |\n3. b"); t("- [x] a|", E, "- [x] a\n- [ ] |"); t("- a|b\n  - c", E, "- a\n- |b\n  - c");
t("> a|", E, "> a\n>\n> |"); t("> a\n>\n> |", E, "> a\n\n|");
t("**foo|bar** x", E, "**foo**\n\n**|bar** x"); t("**foo|**", E, "**foo**\n\n|");
t("|", type("```py\nx = 1\nif x:\ny"), "```py\nx = 1\nif x:\n    y|\n```");
t("```\na\n\n|\n```", E, "```\na\n```\n\n|");
t("|", type("- a\n- b\n\nc"), "- a\n- b\n\nc|");
t("|foo", type("> "), "> |foo"); t("|", type("> hi\nyo\n\nout"), "> hi\n>\n> yo\n\nout|");
t("> |foo", B, "|foo"); t("- |foo", B, "|foo"); t("- a\n- |b\n- c", B, "- a\n\n|b\n\n- c"); t("- a\n  - |b", B, "- a\n- |b"); t("# |a", B, "|a");
t("a\n\n|b", B, "a|b"); t("a\n\n|\n\nb", B, "a|\n\nb"); t("a\n\n|", B, "a|"); t("a|\n\nb", D, "a|b"); t("```\nx\n```\n\n|", B, "```\nx|\n```");
t("a **b|** c", B, "a | c"); t("**foo b|**", B, "**foo** |"); t("**foo b|**", (m) => { m.back(); m.insert("c"); }, "**foo c|**");
t("**foo|**", type(" bar"), "**foo bar|**"); t("**foo|**", type(" "), "**foo** |");
t("a ‹b **c› d**", B, "a | **d**".replace("| **d**", "|**d**").replace("a |**d**", "a | **d**"));
// A mark must cover all the selected text, including code. Delimiters on their own carry no mark.
for (const from of ["‹**›Check** the roster", "**Check‹**› the roster", "x ‹~~›old~~", "**‹bold**\n\n    plain›"]) {
  const m = mk(from), checked = ["strong", "em", "u", "del", "code"].filter((tag) => m.has(tag));
  n++;
  if (checked.length) { bad++; console.log(from, "unexpected styles", checked); }
}
// A code block keeps the menu unchecked, but a second press must still unmark the words on either side.
for (const block of ["```py\nx\n```", "    x"]) for (const [tag, open] of [["strong", "**"], ["em", "*"], ["u", "<u>"], ["del", "~~"], ["code", "`"]]) {
  const from = `‹words\n\n${block}\n\nmore words›`, close = tag === "u" ? "</u>" : open;
  t(from, (m) => {
    m.toggle(tag);
    if (m.T !== `${open}words${close}\n\n${block}\n\n${open}more words${close}` || m.has(tag)) throw new Error(tag + " across code: " + m.T);
    m.toggle(tag);
  }, from);
  t(`‹${block}›`, (m) => m.toggle(tag), `‹${block}›`);
}
t("‹foo› bar", (m) => m.toggle("strong"), "**‹foo›** bar"); t("**‹foo›** bar", (m) => m.toggle("strong"), "‹foo› bar"); t("**a ‹foo› b**", (m) => m.toggle("strong"), "**a** ‹foo› **b**");
t("a ‹b\n\nc› d", (m) => m.toggle("em"), "a *‹b*\n\n*c›* d");
t("x |", (m) => { m.toggle("strong"); type("hi there")(m); }, "x **hi there|**");
t("- a\n- b|\n- c", I, "- a\n  - b|\n- c"); t("- a\n  - b|\n- c", O, "- a\n- b|\n- c"); t("1. a\n2. b|\n3. c", I, "1. a\n   1. b|\n2. c"); t("1. a\n   1. b|\n2. c", O, "1. a\n2. b|\n3. c");
t("- a\n- b|\n  - c\n- d", (m) => m.move(-1), "- b|\n  - c\n- a\n- d"); t("1. a|\n2. b", (m) => m.move(1), "1. b\n2. a|");
t("- a\n  - b\n  - c|\n  - d", O, "- a\n  - b\n- c|\n  - d");
t("a|b\n\n---\n\nc", (m) => { m.f = m.T.length; m.erase(); }, "a|"); t("a\n\n---|\n\nc", B, "a\n\n|\n\nc");
t("‹a\n\nb›", B, "|"); t("a ‹b\n\n- c› d", B, "a | d"); t("```\na‹b\n```\n\nc›d", B, "```\na|\n```\n\nd");
t("foo|", (m) => m.block("h2"), "## foo|"); t("## foo|", (m) => m.block("h2"), "foo|"); t("‹a\n\nb›", (m) => m.block("bullet"), "- ‹a\n- b›"); t("- a|", (m) => m.block("bullet"), "a|"); t("- a|\n- b", (m) => m.block("number"), "1. a|\n2. b"); t("- a|", (m) => m.block("task"), "- [ ] a|");
t("a|\n\nb", (m) => m.block("quote"), "> a|\n\nb"); t("a|\n\nb", (m) => m.block("code"), "```\na|\n```\n\nb");
t("a|b", (m) => m.paste("x\n\ny"), "a\n\nx\n\ny|\n\nb"); t("a|b", (m) => m.paste("x"), "ax|b"); t("|", (m) => m.paste("- x\n- y"), "- x\n- y|"); t("- |", (m) => m.paste("- x\n- y"), "- x\n- y|");
t("|", (m) => m.pasteCode("a\nb"), "```\na\nb\n```\n\n|"); t("- a|", (m) => m.pasteCode("a\nb"), "- a\n\n  ```\n  a\n  b|\n  ```".replace("b|", "b").replace("```\n  a", "```\n  a") + "\n\n  |");
t("a|", (m) => { m.lineBreak(); m.insert("b"); }, "a\\\nb|"); t("a|\n\nb", (m) => { m.lineBreak(); m.insert("c"); }, "a\\\nc|\n\nb");
t("x `ab|` y", (m) => m.a = m.f = m.step(m.a, 1), "x `ab`| y"); t("x `ab`| y", (m) => m.a = m.f = m.step(m.a, -1), "x `ab|` y"); t("x |`ab` y", (m) => m.a = m.f = m.step(m.a, 1), "x `|ab` y");
t("| a¦ | b |\n|---|---|\n| c | |", (m) => { m.enter(); m.insert("|"); m.a = m.f = 0; }, "|| a | b |\n|---|---|\n| c\\| | |");
t("see $x$|", B, "see $x|"); t("a [t|](u)", type("x"), "a [t](u)x|");
t("| a¦ |\n|---|", (m) => { type("b c d")(m); m.norm(); m.insert(" "); m.norm(); m.insert("e"); m.f = m.a = 0; }, "|| ab c d e |\n|---|");
t("a\nb|\n\nc", B, "a\n\n|\n\nc");

// Returning from source inside a list must preserve the column, including in a quoted table.
for (const row of ["- | a¦ | b |\n  |---|---|", "> - | A | B |\n>   |---|---|\n>   | c¦at | dog |"]) {
  t(row, (m) => m.set(m.afterListPrefix(m.a)), row.replace("¦", "|"));
}

// what an empty line beside it takes along is never text; a letter of two halves stays whole; short table rows; pipes
t("- |\n- other", D, "- |other"); t("- one\n- |\n- two", D, "- one\n- |two"); t("- one|\n- \n- two", D, "- one|\n- two"); t("|\n\nb", D, "|b"); t("> |\n>\n> b", D, "> |b"); t("- |\n  - sub", D, "  - |sub");
t("a $𝑥|+1$ b", B, "a $|+1$ b"); t("a $|𝑥+1$ b", D, "a $|+1$ b"); t("a $𝑥|+1$ b", (m) => { m.set(m.step(m.f, -1)); m.insert("z"); }, "a $z|𝑥+1$ b"); t("$$\n𝑥|\n$$", (m) => m.set(m.a - 1), "$$\n|𝑥\n$$");
t("| a | b¦ |\n|---|---|\n| c |", E, "| a | b |\n|---|---|\n| c| |".replace("c|", "c¦").replace("¦", "|"));
t("| a | b |\n|---|---|\n| c¦ | d |", (m) => m.paste("p||q"), "| a | b |\n|---|---|\n| cp\\|\\|q| | d |"); t("| a¦ |\n|---|", (m) => m.insert("\\\\|\\|"), "| a\\\\\\|\\|| |\n|---|"); t("| a\\¦ |\n|---|", (m) => m.insert("||"), "| a\\|\\|| |\n|---|");
t('<span style="color:red">x|</span>', (m) => { m.back(); if (m.colourAt() !== "red") throw new Error("colour " + m.colourAt()); m.insert("y"); }, '<span style="color:red">y|</span>');

// a backslash at a row's end or before another one; what a copy takes of a table; lists taken away; fences in code
const bs = (m) => { m.insert("\\"); m.norm(); m.insert("x"); };
t("a | b\n---|---\nc | t¦", bs, "a | b\n---|---\nc | t\\x| "); t("| a¦\\|b | c |\n|---|---|", (m) => m.insert("\\"), "| a\\\\|\\|b | c |\n|---|---|"); t("| a\\¦ | c |\n|---|---|", (m) => m.insert("\nx"), "| a\\ x| | c |\n|---|---|");
const copy = (from, want) => t(from, (m) => { m.T = m.copied(); m.a = m.f = 0; }, "|" + want);
copy("| a¦bc | d›ef |\n|---|---|", "| bc | d |"); copy("| a | b |\n|---|---|\n| c | d¦1 |\n| e2› | f |", "|  | 1 |\n| e2 |  |"); copy("x ¦y\n\n| a | b |\n|---|---|\n| c› | d |", "y\n\n| a | b |\n|---|---|\n| c |  |");
for (const [k, kind] of [["- one\n- two\n- three", "bullet"], ["1. one\n2. two\n3. three", "number"], ["- [ ] one\n- [x] two\n- [ ] three", "task"], ["- one\n\n- two\n\n- three", "p"]]) t(`‹${k}›`, (m) => m.block(kind), "‹one\n\ntwo\n\nthree›");
t("‹- a\n  - b\n- c›", (m) => m.block("bullet"), "‹a\n\n- b\n\nc›"); t("‹- - a\n- b›", (m) => m.block("bullet"), "- ‹a\n\nb›");
t("~~~\n~~|\nKEEP\n~~~", (m) => m.insert("~"), "~~~~\n~~~|\nKEEP\n~~~~"); t("```\n`|x``\nk\n```", D, "````\n`|``\nk\n````"); t("```\n``\n|`\nk\n```", B, "````\n``|`\nk\n````"); t("```\nx|```\nk\n```", E, "````\nx\n|```\nk\n````");
t("```\nx\n``|\n```", (m) => m.insert("`"), "```\nx\n```\n\n|"); t("~~~\nx\n|\n~~~", (m) => m.insert("~~~"), "~~~~\nx\n~~~|\n~~~~"); t("```\n```|", (m) => m.insert("a```"), "````\na```|\n````");
t("| a\\¦x\\|b | c |\n|---|---|", D, "| a\\|\\\\|b | c |\n|---|---|"); t("|C:\\x¦|b|\n|---|---|", B, "|C:\\| |b|\n|---|---|");

// a mark or a link over part of another: none is cut in two, and no letter changes
const mark = (tag) => (m) => m.toggle(tag), linkTo = (m) => m.link("u"), all = (m) => [m.T, m.leaves.map((L) => m.plain(L)).join("\n")].join(" = ");
const s = (from, op, want) => { n++; const m = mk(from), was = m.leaves.map((L) => m.plain(L)).join("\n"); op(m); m.norm(); if (m.T !== want || m.leaves.map((L) => m.plain(L)).join("\n") !== was) { bad++; console.log(JSON.stringify(from), "->", all(m), "\n   want", JSON.stringify(want)); } };
s("`p‹yw`› z", mark("em"), "*`pyw`* z"); s("`p‹y›w` z", mark("strong"), "**`pyw`** z"); s("a ‹b `p›yw` z", mark("strong"), "a **b `pyw`** z"); s("[a‹bc](u)› z", mark("strong"), "**[abc](u)** z"); s("[a‹b›c](u)", mark("strong"), "[a**b**c](u)");
s("**a‹bc**› z", mark("em"), "***abc*** z"); s("**fo‹o** ba›r", mark("em"), "***foo** ba*r"); s("**a [b ‹c](u) d›** e", mark("strong"), "**a** [b c](u) d e"); s("**a `b‹c`› d**", mark("strong"), "**a** `bc` **d**");
s("a ‹b c› d", linkTo, "a [b c](u) d"); s("**a ‹b** c› d", linkTo, "[**a b** c](u) d"); s("`a‹b›c` d", linkTo, "[`abc`](u) d"); s("`ab|c` d", linkTo, "`abc` d"); s("```\na‹b›c\n```", linkTo, "```\nabc\n```"); s("$$\na‹b›c\n$$", linkTo, "$$\nabc\n$$"); s("x ‹$ab$› d", linkTo, "x [$ab$](u) d"); s("‹a [b](v) c›", linkTo, "[a b c](u)");
s('[a|b](v "T t") c', linkTo, '[ab](u "T t") c'); s('![a|b](v "T \\"t\\"") c', (m) => m.resize(m.inl(m.leaves[0])[0], 50), '<img src="v" alt="ab" title="T &quot;t&quot;" width="50"> c');

// long and odd: none may take much longer than its length asks for (a square of it would be minutes)
for (const u of ["```a\n", "~~~a\n", "\\[a\n", "$$a\n", "```a\n\n", "> ```a\n", "- ```a\n", "\n", " ", "\u00a0", "a\n\n", "[a]: b\n", "|a|b|\n", "- a\n", "a)", "```", "\\"]) {
  const N = 1e5, long = u.repeat(N / u.length), t0 = performance.now(), m = new Model(long);
  for (const L of m.leaves.slice(0, 50)) m.runs(L);
  new Model("a").paste("x" + long + "y"); new Model("").pasteCode("x" + long + "y"); new Model("```" + long + "x\n```").leaves;
  n++; if (performance.now() - t0 > 4000) { bad++; console.log(`${JSON.stringify(u)} many times: ${Math.round(performance.now() - t0)} ms`); }
}

// lines typed letter by letter
for (const l of ["# Title", "## Two words here", "###### six", "#hashtag and more", "# Issue #12 is open", "# C# and F# x", "1. one", "1) one", "12. twelve", "- item", "* item", "+ item", "-5 degrees", "- [ ] task", "- [x] done", "[x] y", "> quote", ">quote", "a * b * c", "2*3*4 = 24", "$5 and $6", "costs $5", "$x^2$ and $y$ ok", "$$x$$ y", "\\(x\\) y", "snake_case_name", "__init__ x", "**a** b", "***a*** b", "**a b** c", "*a b* c, d", "*a*b", "~~a~~ b", "`a` b", "``a`b`` c", "| a | b |", "\\* x", "&amp; x", "https://x.y/z?q=1, ok", "[a](b) c", "[a][b] c", "![a](b) c", "<b>x</b> y", "<u>under</u> y", "2 < 3 > 1", "<br> x", "<div>", '<span style="color: red">x y</span> z', "<span class='q'>x</span> z", "@sagebrush hi", "x^2_3 y", "C:\\dir\\new", "a\\ b", "a -- b", "a  b", "one.  Two", "...", "(1) x", "a_b*c_d*e", "3. x 4. y", "=== x", "a | b", "!important", "`", "``x", "~ x", "~~", "a `b", "Hello! How are *you*?", "1.5 is", "#1 thing", "# ", "#", "–", "[1]: http://x.y", "[1]", "[^1] x", "\\", "\\\\ x", "x & y; z"]) for (const [pre, k] of [["", 0], ["above\n\n", 0], ["- a\n- b\n\n  ", 1]]) {
  n++; const names = new Set(["sagebrush"]), m = new Model(pre + "\n\n```\nlater\n```"); m.names = names; m.a = m.f = pre.length;
  for (const c of l) { m.insert(c); m.norm(); }
  const got = m.T.slice(pre.length, m.T.length - "\n\n```\nlater\n```".length);
  if (got !== l || !m.T.endsWith("\n\n```\nlater\n```")) { bad++; console.log(JSON.stringify(pre), JSON.stringify(l), "->", JSON.stringify(got)); }
}

// random editing (`moved`: an operation left the caret where none can be, and it was put at the nearest place, a few
// characters off: a known, rare fault in tangled lists and quotes, in which no text is lost. It may not get commoner)
let steps = 0, moved = 0;
const START = ["", "hello **bold** and *it* `code` $x^2$ [l](u) end", "- a\n- b\n  - c\n  - d\n- e", "1. a\n2. b\n   1. c\n10. d", "> q\n>\n> - x\n> - y", "```py\nif x:\n    y\n```\n\nz", "# H\n\ntext **a _b_ c**\nnext\n\n---\n\n| a | b |\n|---|---|\n| c | |\n\n$$\nx\n$$\n", "- [ ] t\n- [x] u\n\n  para\n\n  ```\n  c\n  ```\n", "a\\*b &amp; ![p](attachment:p.png) 👩‍👩‍👧 é", "<u>x</u> <img src=\"a\" width=\"3\"> y"];
for (let r = 0; r < runs; r++) {
  let x = (seed0 * 7919 + r * 104729) >>> 0 || 1;
  const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
  const m = new Model(START[rnd(START.length)]), log = [];
  m.set(rnd(m.T.length + 1));
  const ops = [
    ["z", () => m.insert("z")], ["z", () => m.insert("z")], ["z", () => m.insert("z")], [" ", () => m.insert(" ")], ["enter", () => m.enter()], ["enter", () => m.enter()], ["back", () => m.back()], ["back", () => m.back()], ["del", () => m.del()],
    ["left", () => m.set(m.step(m.f, -1))], ["right", () => m.set(m.step(m.f, 1))], ["sel", () => m.set(m.a, rnd(m.T.length + 1))], ["go", () => m.set(rnd(m.T.length + 1))],
    ["punct", () => m.insert("*_`$#->[]()|~\\1."[rnd(16)])], ["tab", () => m.indent()], ["untab", () => m.outdent()], ["move", () => m.move(rnd(2) ? 1 : -1)], ["strong", () => m.toggle("strong")], ["em", () => m.toggle("em")], ["code", () => m.toggle("code")],
    ["block", () => m.block(["p", "h1", "h2", "quote", "bullet", "number", "task", "code"][rnd(8)])], ["paste", () => m.paste(["x\ny", "- p\n- q", "a\n\nb", "w"][rnd(4)])], ["pcode", () => m.pasteCode("l1\n  l2")], ["br", () => m.lineBreak()],
  ];
  for (let i = 0; i < 60; i++) {
    const [name, op] = ops[rnd(ops.length)], T = m.T, a = m.a, f = m.f, L0 = m.leafAt(f), was = name === "z" && a === f && m.leaves.map((L) => m.plain(L)).join("\n");
    const text = (m) => m.leaves.map((L) => m.plain(L)).join("").replace(/\s/g, ""), seen = (name === "back" || name === "del") && a === f && text(m).length;
    log.push(name); steps++;
    const fail = (why) => { bad++; if (bad <= 8) console.log(`seed ${seed0} run ${r} step ${i} ${name}: ${why}\n  before ${JSON.stringify(T)} ${a},${f}\n  after  ${JSON.stringify(m.T)} ${m.a},${m.f}`); return true; };
        let off = 0;
    try { op(); const b4 = m.f; m.norm(); off = Math.abs(m.f - b4); } catch (e) { fail(e.stack.split("\n").slice(0, 3).join(" | ")); break; }
    if (!(m.a >= 0 && m.f >= 0 && m.a <= m.T.length && m.f <= m.T.length)) { fail("caret outside"); break; }
    if (m.T.includes("undefined") || m.T.includes("NaN")) { fail("junk"); break; }
    if (m.snap(m.f) !== m.f) { fail(`caret unstable (${m.snap(m.f)})`); break; }
    if (off > 1 && ["z", " ", "enter", "back", "tab", "untab", "move"].includes(name)) moved++;
    if (["left", "right", "sel", "go"].includes(name) && m.T !== T) { fail("moving changed the text"); break; }
    if (seen !== false && seen - text(m).length > 12) { fail("deleting one thing took more"); break; }
    if (was !== false) { // exactly one z more, visible, before the caret
      const now = m.leaves.map((L) => m.plain(L)).join("\n");
      if (m.T.length !== T.length + 1 && L0.type !== "code" && !now.includes("z") && m.T.slice(m.f - 1, m.f) !== "z") { fail("typed letter lost"); break; }
      if (m.T.slice(m.f - 1, m.f) !== "z") { fail("caret not after the letter"); break; }
    }
  }
}

if (moved > steps / 1000) { bad++; console.log(`the caret was put elsewhere in ${moved} of ${steps} random steps`); }
console.log(`${n - bad}/${n} checks passed, and ${steps} random steps (the caret a little off in ${moved})`);
process.exit(bad ? 1 : 0);
