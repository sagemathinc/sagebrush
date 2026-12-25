// TeX programming in a document, a lazy chunk (dist/sagebrush-latex-programming.js): \newcount and \newtoks, \loop,
// \uppercase, \MakeUppercase and their lower-case ones, ifthen's \ifthenelse and \whiledo, and etoolbox's tests, toggles
// and list commands; \ifmmode and \ensuremath. The main group asks for it when a document uses one (render.mjs needProgramming; pipeline.mjs
// declaresProgramming preloads it); the CLI and the tests install it at once. From the packages' and LaTeX's
// documentation and pdflatex's output only (LPPL).
import { packageCommands } from "./implied.mjs";
import { CAT, isCs, catOf, codeOf, mkChar, SPACE_TOK, meaning } from "./demo-machine.mjs";

const B = mkChar(CAT.BGROUP, 123), E = mkChar(CAT.EGROUP, 125), other = (ch) => mkChar(CAT.OTHER, ch.charCodeAt(0));
const macro = (body) => meaning("macro", { pre: [], delims: [], body, long: true, prot: false });
const isB = (t) => !isCs(t) && catOf(t) === CAT.BGROUP, isE = (t) => !isCs(t) && catOf(t) === CAT.EGROUP;
const nameOf = (m, t) => (t !== null && isCs(t) ? m.intern.name(t) : null);
// (a token list expanded as \edef does)
const expanded = (m, l) => { m.pushList([...l, E]); m.edefDepth++; try { return m.readExpandedAfterBrace(); } finally { m.edefDepth--; } };
// (the same for \MakeUppercase, which leaves formulas and \ensuremath's argument unexpanded, for \ifmmode there)
const expandedText = (m, l) => {
  const out = []; m.pushList([...l, E]); m.edefDepth++;
  try {
    for (let d = 0, math = null; ;) {
      const t = math ? m.nextRaw() : m.nextX(), n = nameOf(m, t); if (t === null) return out;
      if (!m.lastNoexpand) { if (isB(t)) d++; else if (isE(t) && --d < 0) return out; }
      out.push(t); m.charge(1);
      if (n === math && math) math = null;
      else if (!isCs(t) && catOf(t) === CAT.MATH) math = math === "$" ? null : math ?? "$";
      else if (!math && (n === "(" || n === "[")) math = n === "(" ? ")" : "]";
      else if (!math && n === "ensuremath") out.push(B, ...m.readArgRaw(), E);
    }
  } finally { m.edefDepth--; }
};
// what \ifdef and \isundefined ask: a name the machine has, or one only the renderer or KaTeX knows, where the document's class
// or a package it loads defines it (pdflatex's own answers): OWNERS says whose a name is, OWN is KaTeX's and nobody's in LaTeX
const words = (s) => s.split(" "), OWNERS = {};
for (const [who, names] of Object.entries({
  "hyperref": "href hypersetup autoref nolinkurl texorpdfstring hyperref phantomsection", "url hyperref": "url", "graphicx": "includegraphics graphicspath scalebox resizebox rotatebox reflectbox",
  "color xcolor": "color textcolor definecolor colorbox fcolorbox pagecolor", "xcolor": "colorlet", "amsmath": "text eqref tag intertext dfrac tfrac binom dbinom tbinom cfrac iint iiint DeclareMathOperator operatorname boldsymbol numberwithin align gather multline split aligned gathered alignat flalign cases pmatrix bmatrix matrix vmatrix",
  "amsfonts amssymb": "mathbb mathfrak", "amssymb": "mathscr leqslant geqslant nexists varnothing blacksquare square", "natbib": "citep citet citeauthor citeyear citealt citealp bibpunct setcitestyle", "cleveref": "cref Cref crefrange crefname Crefname", "amsthm": "theoremstyle proof newtheoremstyle qedhere",
  "setspace": "doublespacing onehalfspacing singlespacing setstretch", "enumitem": "setlist newlist", "geometry": "geometry newgeometry", "caption": "captionof captionsetup", "listings": "lstlisting lstinline lstset", "bm": "bm", "siunitx": "SI si num qty unit", "cancel": "cancel", "booktabs": "toprule midrule bottomrule",
})) for (const n of words(names)) (OWNERS[n] ??= []).push(...words(who));
const OWN = new Set(words("R N Z C Q Reals reals natnums cnums Complex alef argmax argmin bold Bbb frak exist empty image infin isin lang rang part plim real sdot sub sube supe weierp diamonds hearts clubs spades")), BOOKS = /book|report|memoir|scrreprt|^(svmono|cambridge.*)$/;
const KERNEL = new Set(words("parindent parskip textwidth linewidth columnwidth textheight baselineskip item title author date thanks tableofcontents listoffigures listoftables itemize enumerate description equation eqnarray displaymath math figure table tabular array center flushleft flushright quote quotation verse verbatim minipage picture theindex thebibliography document titlepage abstract list trivlist tabbing sloppypar"));
const defined = (m, t) => {
  if (t === undefined || !isCs(t)) return false;
  const n = m.intern.name(t), x = m.mean(t);
  // (\chapter: this machine has it for every class)
  if (n === "chapter" && !/^l?macro$/.test(x?.type)) return BOOKS.test(m.getS("sb:cls") ?? "");
  if (x !== undefined) return true;
  const env = n.startsWith("end") ? n.slice(3) : n;
  if (Object.hasOwn(OWNERS, env)) return OWNERS[env].some((p) => m.loaded("pkg", p));
  return KERNEL.has(env) || m.getS("thm:" + env) !== undefined || (!OWN.has(n) && m.extMean(t) !== undefined);
};
const trim = (l) => { let a = 0, b = l.length; while (a < b && l[a] === SPACE_TOK) a++; while (b > a && l[b - 1] === SPACE_TOK) b--; return l.slice(a, b); };
const same = (a, b) => a.length === b.length && a.every((t, i) => t === b[i]);
// (a character's other case: one character for one, as TeX's \uccode; \MakeUppercase's ß is SS)
const caseOf = (t, up, text) => {
  if (isCs(t) || (catOf(t) !== CAT.LETTER && catOf(t) !== CAT.OTHER)) return [t];
  const c = String.fromCodePoint(codeOf(t)), u = up ? c.toUpperCase() : c.toLowerCase();
  return u === c || (!text && [...u].length > 1) ? [t] : [...u].map((x) => mkChar(CAT.LETTER, x.codePointAt(0)));
};
const PAIRS = { ae: "AE", oe: "OE", o: "O", l: "L", aa: "AA", ss: "SS", i: "I", j: "J", dh: "DH", dj: "DJ", ng: "NG", th: "TH" };
const LOWER = Object.fromEntries(Object.entries(PAIRS).filter(([k]) => !/^(i|j|ss)$/.test(k)).map(([a, b]) => [b, a]));
// (what \MakeUppercase leaves as it is: math, and the arguments of commands that name something)
const KEPT = new Set(["ref", "eqref", "pageref", "autoref", "cref", "Cref", "label", "cite", "citep", "citet", "begin", "end", "NoCaseChange", "url", "ensuremath", "includegraphics", "hspace", "vspace", "footnotemark", "color", "textcolor"]);

// ---- \ifmmode: read off the groups the machine keeps (demo-machine.mjs: a formula is one, a cell, a heading's text)
// (commands whose argument is text, in a formula too: how many arguments come before it)
const TEXT = new Map([..."mbox makebox fbox framebox hbox vbox vcenter shortstack makecell thead reflectbox llap rlap clap emph intertext shortintertext tag text textrm textbf textit textsf texttt textsc textup textmd textsl textnormal textsuperscript textsubscript"
  .split(" ").map((n) => [n, 0]), ..."parbox raisebox colorbox scalebox rotatebox".split(" ").map((n) => [n, 1]), ["fcolorbox", 2], ["resizebox", 2]]);
const ENSURE = new Map([["ensuremath", 0]]);
const MATH_ENV = /^((display)?math|IEEEeqnarray|equation|x+alignat|multline)\*?$/;
// (what takes the \ensuremath after it whole, as LaTeX's macros do; TeX's own \hat and ^ take its first token; a group is 0)
const ARG_DUE = /\\(sqrt *(\[[^\]]*\])?|overline|underline|boxed|boldsymbol|math(bf|rm|cal|bb|frak|sf|it|tt|scr)|([dtc]?frac|[dt]?binom|overset|underset|stackrel)( *(\w|\\[A-Za-z]+))?) *$/;
const MATH = mkChar(CAT.MATH, 36), LB = other("["), RB = other("]");
function mathMode(M) {
  if (M.inMath) return;
  const { oneLine, mathTok } = M;
  // (what one group says: math, text, or undefined, what is around it)
  M.groupMath = function (g) {
    if (g.kind === "math") return true;
    if (g.kind === "cell") return !/^(tabular|longtable)/.test(g.env);
    if (g.kind === "arg") return false;
    if (g.kind === "brace") return this.argOwner(g, TEXT) ? false : this.argOwner(g, ENSURE) || undefined;
    if (g.env === "minipage" || g.env === "tikzpicture") return false;
    return MATH_ENV.test(g.env) && this.getS("m:" + g.env) === undefined ? true : undefined;
  };
  M.inMath = function (k = this.groups.length) {
    while (k-- > 0) { const g = this.groups[k]; if (!("math" in g)) g.math = this.groupMath(g); if (g.math !== undefined) return g.math; }
    return false;
  };
  // (an \item's label, before its ], is one line too)
  M.oneLine = function () {
    if (oneLine.call(this)) return true;
    let i = this.ev.length - 1, d = 0; for (const low = Math.max(0, i - 99); i >= low; i--) { const e = this.ev[i]; if (e?.k === "c") d++; else if (e?.k === "o" && --d < 0) return false; else if (e === RB && !d) return false; else if (e === LB && !d) return nameOf(this, this.ev[i - 1] ?? null) === "item"; }
    return false;
  };
  M.mathTok = function (k, t) {
    if (k === "label") { const o = this.readOptRaw(); if (o) this.pushList([LB, ...o.map((x) => (x === MATH ? other("$") : x)), RB]); return; }
    if (k === "text") {
      // (its argument without braces, \text\RR: given them)
      const a = this.inMath() ? this.skipSpacesRaw() : null; if (a !== null) this.pushList(/macro/.test(isCs(a) ? this.mean(a)?.type : "") ? [B, a, E] : [a]);
      return;
    }
    // (a formula empty once expanded, $\iffalse x\fi$, and one line's $$ are no display: a space between)
    const e = k === "$" && this.ev.findLast((e) => !/pos$/.test(e.k)) === t, was = this.groups.at(-1), pair = this.mathPair;
    mathTok.call(this, k, t);
    if (e && (pair === true ? was?.kind !== "math" : !pair && was?.kind === "math" && !was.display)) this.emitTok(SPACE_TOK);
  };
}
function mathPrims(P) {
  for (const n of ["item", "bibitem"]) P.mathToks.set(P.csTok(n), "close");
  P.mathToks.set(P.csTok("hyperref"), "label");
  for (const [n, k] of TEXT) if (!k && !/box$|stack|cell|head/.test(n)) P.mathToks.set(P.csTok(n), "text");
  P.xprim("ifmmode", function () { this.condResult(this.inMath()); }, true);
  // \ensuremath: in a formula, its argument alone, in braces where it is a command's; in text, a formula (the spaces: no
  // $$ with a $ of the argument's). Half typed, no } before the paragraph's end: as it stands, for the renderer
  P.prim("ensuremath", function (t) {
    let a; try { a = this.readArgShortRaw(); } catch (e) { if (e.text === undefined) throw e; this.put(t); this.pushList(this.tokenizeString(e.text)); return; }
    if (!this.inMath()) { this.pushList([MATH, SPACE_TOK, ...a, SPACE_TOK, MATH]); return; }
    let s = this.ev.slice(-99).map((e) => (e.k ? { o: "{", c: "}" }[e.k] ?? "" : this.toks2str([e]))).join("");
    for (let w; w !== s; ) { w = s; s = s.replace(/\{[^{}]*\}/g, "0"); }
    this.pushList(ARG_DUE.test(s) ? [B, ...a, E] : a);
  });
}

export function install(M) {
  mathMode(M);
  M.changeCase = function (up) {
    const l = expandedText(this, this.readArgRaw()), out = [];
    for (let i = 0, math = null; i < l.length; i++) {
      const t = l[i], n = nameOf(this, t);
      if (n === "(" || n === "[") math = n === "(" ? ")" : "]"; else if (n !== null && n === math) math = null;
      if (!isCs(t) && catOf(t) === CAT.MATH) math = math === "$" ? null : math ?? "$";
      if (math) { out.push(t); continue; }
      if (n === null) { out.push(...caseOf(t, up, true)); continue; }
      const to = (up ? PAIRS : LOWER)[n];
      if (to && Object.hasOwn(up ? PAIRS : LOWER, n)) { if (/^(SS|I|J)$/.test(to)) out.push(...[...to].map((c) => mkChar(CAT.LETTER, c.charCodeAt(0)))); else out.push(this.csTok(to)); continue; }
      if (n !== "NoCaseChange") out.push(t);
      if (!KEPT.has(n)) continue;
      // (its options and its first argument)
      let k = i + 1, d = 0;
      while (l[k] === SPACE_TOK) k++;
      if (l[k] === other("[")) { while (k < l.length && l[k] !== other("]")) k++; k++; }
      if (k < l.length && isB(l[k])) { do { if (isB(l[k])) d++; else if (isE(l[k])) d--; k++; } while (k < l.length && d); } else k++;
      out.push(...l.slice(i + 1, k)); i = k - 1;
    }
    this.pushList([B, ...out, E]);
  };
  // (a token list read by itself: what reads past its end finds nothing, and what is left of it is dropped)
  M.alone = function (l, f) { const s = this.stack; this.stack = [{ kind: "list", toks: l, i: 0 }]; try { return f(); } finally { this.stack = s; } };
  // (an argument; `cut` when the document ends inside it or before it, half typed: then nothing of it is dropped)
  M.argCut = function () {
    const t = this.skipSpacesRaw(); if (t === null) { this.cut = true; return []; }
    if (!isB(t)) return [t];
    const out = [];
    for (let d = 1; ;) {
      const u = this.nextRaw(); if (u === null) { this.d("E-RUNAWAY"); this.cut = true; return out; }
      if (isB(u)) d++; else if (isE(u) && --d === 0) return out;
      out.push(u); this.charge(1);
    }
  };
  M.said = function (name) { this.mark({ k: "own", kind: "command", name }); return 0; };
  // ---- ifthen's test: comparisons and named tests, \and, \or and \not from left to right, \( \) or braces around some
  M.ifthenTest = function (toks) {
    const is = (t, re) => { const n = nameOf(this, t); return n !== null && re.test(n); }, or = this.csTok("or"), OR = this.csTok("OR");
    // (a page's or a label's number isn't known here: said)
    const unknown = (l) => { const x = l.find((t) => is(t, /^(page)?ref$/)); if (x !== undefined) this.said(nameOf(this, x)); return x !== undefined; };
    const int = () => { const t = this.numeric(() => this.skipSpacesX()); if (t === null) return 0; if (unknown([t])) { this.readArgRaw(); return 0; } this.back(t); return this.scanInt(); };
    const one = (d) => {
      const t = this.skipSpacesRaw(), n = nameOf(this, t);
      if (t === null || d > 100) return false;
      if (isB(t)) { const g = this.readGroupRaw(); return this.alone(g, () => all(d + 1)); }
      if (is(t, /^(not|NOT)$/)) return !one(d + 1);
      if (n === "(") { const v = all(d + 1), c = this.skipSpacesRaw(); if (!is(c, /^\)$/) && c !== null) this.back(c); return v; }
      if (n === "equal") { const a = this.readArgRaw(), b = this.readArgRaw(); return !unknown([...a, ...b]) && same(expanded(this, a), expanded(this, b)); }
      if (n === "isundefined") { const x = trim(this.readArgRaw())[0]; return x !== undefined && isCs(x) && !defined(this, x); }
      if (n === "boolean") return isTrue(this, this.nameArg());
      if (n === "isodd") { const l = this.readArgRaw(); return !unknown(l) && (this.alone(l, () => this.scanInt()) & 1) === 1; }
      if (n === "lengthtest") { this.readArgRaw(); return !!this.said("lengthtest"); }
      this.back(t);
      // (a macro that stands for a test)
      if (n !== null && /^l?macro$/.test(this.mean(t)?.type)) { this.nextXOnce(); return one(d + 1); }
      const a = int(), op = this.skipSpacesX(), b = int();
      return op === other("<") ? a < b : op === other(">") ? a > b : a === b;
    };
    const all = (d) => {
      for (let v = one(d); ;) {
        const t = this.skipSpacesRaw();
        if (is(t, /^(and|AND)$/)) { const w = one(d); v = v && w; } else if (is(t, /^OR$/)) { const w = one(d); v = v || w; }
        else { if (t !== null) this.back(t); return v; }
      }
    };
    // (\or is TeX's own, which ends a number's digits by acting: ifthen's \OR here)
    const n = this.ev.length, v = this.alone(toks.map((t) => (t === or ? OR : t)), () => all(0));
    this.undecided = this.ev.length > n;
    return v;
  };
  // (a loop whose pass changes nothing the document has, twice over, never ends: said, and stopped, so that the rest goes on)
  M.stuck = function (name) {
    const now = this.stateKey(), k = this.passKey?.[0] === now ? this.passKey[1] + 1 : 0;
    this.passKey = k > 1 ? null : [now, k];
    if (k > 1) this.said(name);
    return k > 1;
  };
  // (the branch taken, of the two arguments that follow; both, when the document ends in them)
  M.choose = function (v) { this.cut = false; const a = this.argCut(), b = this.argCut(); this.pushList(this.cut ? [...a, ...b] : v ? a : b); };
  M.setFlag = function (n, v, global) { this.setS("m:if" + n, this.getS("m:if" + (v ? "true" : "false")), global); this.finishAssignment(); };
  // (a name as \csname reads it, expanded)
  M.nameArg = function () { return this.readCounterName(this.readArgRaw()); };
  // ---- plain TeX's and LaTeX's own, in the machine from the start
  M.extraPrims = function (P) {
    mathPrims(P);
    for (const [nm, type] of [["newcount", "count"], ["newtoks", "toksdef"]]) P.prim(nm, function () {
      const cs = this.nextRaw(), n = nameOf(this, cs); if (n === null) { if (cs !== null) this.back(cs); return; }
      this.setS("m:" + n, meaning(type, { n: nm + "@" + n }), true);
    });
    // (LaTeX's own scratch counters)
    for (const [nm, n] of [["@tempcnta", "@tempcnta"], ["@tempcntb", "@tempcntb"], ["count@", 255]]) P.A = P.A.set("m:" + nm, meaning("count", { n }));
    // (and its names for small numbers, \advance\count@\@ne)
    for (const [nm, n] of [["@ne", 1], ["tw@", 2], ["thr@@", 3], ["sixt@@n", 16], ["@cclv", 255], ["@cclvi", 256], ["m@ne", -1]]) P.A = P.A.set("m:" + nm, meaning("mathchardef", { n, num: true }));
    // (\loop BODY \repeat, BODY with an \if... whose \fi is \repeat's: run again while it is true)
    P.prim("loop", function () {
      const body = []; let d = 0, test = -1;
      for (;;) {
        const t = this.nextRaw(), n = nameOf(this, t);
        // (no \repeat, half typed: the body as it stands, once)
        if (t === null || (isE(t) && d === 0)) { this.said("loop"); this.pushList(t === null ? body : [...body, t]); return; }
        if (isB(t)) d++; else if (isE(t)) d--; else if (d === 0 && n === "repeat") break;
        else if (d === 0 && /^if(num|dim|odd)$/.test(n)) test = body.length;
        body.push(t); this.charge(1);
      }
      // (a number or a length this machine doesn't have would keep it going for ever: once, and said)
      const x = test < 0 ? undefined : body.slice(test + 1).find((t) => t !== SPACE_TOK), fi = this.csTok("fi");
      if (x !== undefined && isCs(x) && this.numeric(() => this.mean(x)) === undefined) { this.said("loop"); this.pushList([...body, fi]); return; }
      this.setS("m:sb@iterate", macro([...body, this.csTok("sb@again"), fi]), false);
      this.pushList([this.csTok("sb@iterate")]);
    });
    P.prim("sb@again", function () { const fi = this.nextRaw(); this.pushList(this.stuck("loop") ? [fi] : [fi, this.csTok("sb@iterate")]); });
    for (const [nm, up] of [["uppercase", true], ["lowercase", false]]) P.prim(nm, function () {
      // (what is before the brace is expanded, \uppercase\expandafter{\x})
      const b = this.skipSpacesX(); if (b === null) return; this.back(b);
      this.pushList(this.readArgRaw().flatMap((t) => caseOf(t, up, false)));
    });
    for (const [nm, up] of [["MakeUppercase", true], ["MakeLowercase", false]]) P.prim(nm, function () { this.changeCase(up); });
  };
}

const isTrue = (m, n) => n === "mmode" ? m.inMath() : m.sameMeaning(m.csTok("if" + n), m.csTok("iftrue"));
const newFlag = function () { const n = this.nameArg(); if (this.getS("m:if" + n) === undefined) this.pushList([this.csTok("newif"), this.csTok("if" + n)]); };
const tests = {
  ifthenelse() { this.cut = false; const t = this.argCut(); if (this.cut) { this.pushList(t); return; } this.choose(this.ifthenTest(t)); },
  whiledo() {
    this.cut = false; const t = this.argCut(), body = this.argCut(); if (this.cut) { this.pushList(body); return; }
    // (a test that can't be decided here, said: once, not for ever)
    const v = this.ifthenTest(t); if (this.undecided) this.pushList(body);
    else if (v && !this.stuck("whiledo")) this.pushList([...body, this.csTok("whiledo"), B, ...t, E, B, ...body, E]);
  },
  newboolean() { this.pushList([this.csTok("newif"), this.csTok("if" + this.nameArg())]); }, provideboolean: newFlag,
  setboolean() { const n = this.nameArg(); this.setFlag(n, /^true$/i.test(this.nameArg()), false); },
};
packageCommands({ packages: ["ifthen"], commands: tests });

// ---- etoolbox: its booleans (\newif's) and toggles (kept apart), tests that choose one of two arguments, and more
const TOG = "sb:tog:", eto = {};
const plainBody = (m) => (m && (m.type === "macro" ? !m.pre?.length && !m.delims?.length : m.type === "lmacro" && m.n === 0) ? m.body : null);
// (expandable, as etoolbox's are: \edef, \csname, \MakeUppercase and a number see the branch taken)
const xp = (name, f) => { f.x = true; eto[name] = f; };
const cond = (name, f) => xp(name, function () { this.choose(f.call(this)); });
const glob = (m) => m.prefix & 1, setTog = (m, n, v) => { m.setS(TOG + n, v ? "t" : "f", glob(m)); m.finishAssignment(); };
eto.newbool = eto.providebool = newFlag;
eto.setbool = function () { const n = this.nameArg(); this.setFlag(n, this.nameArg() === "true", glob(this)); };
eto.booltrue = function () { this.setFlag(this.nameArg(), true, glob(this)); };
eto.boolfalse = function () { this.setFlag(this.nameArg(), false, glob(this)); };
cond("ifbool", function () { return isTrue(this, this.nameArg()); });
cond("notbool", function () { return !isTrue(this, this.nameArg()); });
eto.newtoggle = eto.providetoggle = function () { const n = TOG + this.nameArg(); if (this.getS(n) === undefined) this.setS(n, "f", true); };
eto.settoggle = function () { const n = this.nameArg(); setTog(this, n, this.nameArg() === "true"); };
eto.toggletrue = function () { setTog(this, this.nameArg(), true); };
eto.togglefalse = function () { setTog(this, this.nameArg(), false); };
cond("iftoggle", function () { return this.getS(TOG + this.nameArg()) === "t"; });
cond("nottoggle", function () { return this.getS(TOG + this.nameArg()) !== "t"; });
cond("ifstrequal", function () { const a = this.readArgRaw(); return same(a, this.readArgRaw()); });
cond("ifstrempty", function () { return !this.readArgRaw().length; });
cond("ifblank", function () { return !trim(this.readArgRaw()).length; });
cond("notblank", function () { return !!trim(this.readArgRaw()).length; });
// (a name's meaning: the machine's, {} for one only the renderer knows, undefined)
const has = (m, t) => (defined(m, t) ? m.mean(t) ?? {} : undefined);
const argMeaning = (m) => has(m, trim(m.readArgRaw())[0]), csMeaning = (m) => has(m, m.csTok(m.nameArg()));
const relax = (x) => x?.type === "prim" && x.name === "relax";
for (const [p, get] of [["ifdef", argMeaning], ["ifcs", csMeaning]]) {
  const q = p === "ifdef" ? "ifdef" : "ifcs", none = (x) => x === undefined || (p === "ifcs" && relax(x));
  if (p === "ifdef") { cond("ifdef", function () { return !none(get(this)); }); cond("ifundef", function () { const x = get(this); return x === undefined || relax(x); }); }
  else { cond("ifcsdef", function () { return get(this) !== undefined; }); cond("ifcsundef", function () { return none(get(this)); }); }
  cond(q + "empty", function () { return plainBody(get(this))?.length === 0; });
  cond(q + "void", function () { const x = get(this); return x === undefined || relax(x) || !trim(plainBody(x) ?? [0]).length; });
  cond(q + "string", function () { const x = plainBody(get(this)), s = this.toks2str(this.readArgRaw()); return x !== null && this.toks2str(x) === s; });
}
// (a number, or an expression as \numexpr reads it: engine/lists.mjs's)
const num = (m) => { const l = m.readArgRaw(); return m.alone(l.some((t) => !isCs(t) && /[-+*/(]/.test(String.fromCodePoint(codeOf(t)))) ? [m.csTok("numexpr"), ...l, m.csTok("relax")] : l, () => m.scanInt()); };
cond("ifnumcomp", function () { const a = num(this), r = this.readArgString(), b = num(this); return r === "<" ? a < b : r === ">" ? a > b : a === b; });
for (const [n, f] of [["equal", (a, b) => a === b], ["greater", (a, b) => a > b], ["less", (a, b) => a < b]]) cond("ifnum" + n, function () { const a = num(this); return f(a, num(this)); });
cond("ifnumodd", function () { return (num(this) & 1) === 1; });
for (const [n, front, global] of [["appto", false, false], ["gappto", false, true], ["preto", true, false], ["gpreto", true, true]]) for (const cs of [false, true]) eto[(cs ? "cs" : "") + n] = function () {
  const nm = cs ? this.nameArg() : nameOf(this, trim(this.readArgRaw())[0] ?? null), a = this.readArgRaw(); if (nm === null) return;
  const m = this.getS("m:" + nm), old = m && !relax(m) ? m.body ?? [] : [];
  this.setS("m:" + nm, m?.body ? meaning(m.type, { ...m, body: front ? [...a, ...old] : [...old, ...a] }) : macro(a), global);
};
xp("csuse", function () { const t = this.csTok(this.nameArg()); if (defined(this, t)) this.back(t); });
for (const [n, d] of [["csdef", "def"], ["csgdef", "gdef"], ["csedef", "edef"], ["csxdef", "xdef"]]) eto[n] = function () { this.pushList([this.csTok(d), this.csTok(this.nameArg())]); };
for (const [n, d] of [["newrobustcmd", "newcommand"], ["renewrobustcmd", "renewcommand"], ["providerobustcmd", "providecommand"]]) eto[n] = function () { this.back(this.csTok(d)); };
// (a comma list's items, spaces before each and the braces around one dropped, an empty one skipped; each given to the command)
const bare = (m, x) => (x.length && isB(x[0]) ? m.alone(x, () => { const g = m.readArgRaw(); return m.nextRaw() === null ? g : x; }) : x);
const items = (l) => { const out = [[]]; let d = 0; for (const t of l) { if (isB(t)) d++; else if (isE(t)) d--; if (!d && t === other(",")) out.push([]); else out.at(-1).push(t); } return out.map((x) => { let a = 0; while (x[a] === SPACE_TOK) a++; return x.slice(a); }).filter((x) => x.length); };
eto.forcsvlist = function () { const h = this.readArgRaw(); this.pushList(items(this.readArgRaw()).flatMap((x) => [...h, B, ...bare(this, x), E])); };
eto.docsvlist = function () { this.pushList(items(this.readArgRaw()).flatMap((x) => [this.csTok("do"), B, ...bare(this, x), E])); };
packageCommands({ packages: ["etoolbox"], commands: eto });
