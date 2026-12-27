// LaTeX's own programming commands, those a package's file or a preamble between \makeatletter and \makeatother uses, a lazy
// chunk (dist/sagebrush-latex-internals.js): \@startsection, \@for, \g@addto@macro, a package's options (\DeclareOption,
// \ProcessOptions), \@setfontsize, the short verbatim characters (\MakeShortVerb), \@addtoreset and \counterwithin, and a book's
// \mainmatter and its kind. The main group has their names only
// (demo-machine.mjs INTERNALS): one that is run asks for this chunk (render.mjs needInternals; pipeline.mjs declaresInternals
// preloads it); the CLI and the tests install it at once. Each is what demo-machine.mjs had: from LaTeX's documentation and
// pdflatex's output only.
/** The commands by name, each run on the machine. */
export function install({ CAT, mkChar, isCs, catOf, isB, isE, meaning, strip, commaParts, BoundError, LEVELS, SHORTVERB_CLASSES, lineCounted }) {
  const T = Object.create(null), opts = (m, k) => m.getS("opt:" + k)?.data ?? [];
  // (a package's own size commands, \renewcommand\normalsize{\@setfontsize\normalsize\@xpt\@xipt}, and LaTeX 2.09's
  //  \@setsize\small{11pt}\ixpt\@ixpt: their arguments read, as LaTeX reads them, and the size passed on to the
  //  renderer unexpanded, which draws \normalsize and the rest itself; expanded, the size would run its own definition
  //  again, without end)
  //  (each argument read whole, braced or not; only LaTeX's own sizes go on, a document's own (\mysize) is nothing, the
  //  font size not drawn)
  const SIZES = new Set(["tiny", "scriptsize", "footnotesize", "small", "normalsize", "large", "Large", "LARGE", "huge", "Huge"]);
  const sizeOf = (m, a) => { const t = a.filter((x) => !(!isCs(x) && catOf(x) === CAT.SPACE)); return t.length === 1 && isCs(t[0]) && SIZES.has(m.intern.name(t[0])) ? t[0] : null; };
  T["@setfontsize"] = function () { const cs = sizeOf(this, this.readArgRaw()); this.readArgRaw(); this.readArgRaw(); if (cs !== null) this.emit(cs); };
  // (\fontsize{9}{11}, a number of points or with its unit: LaTeX's size nearest it, the text's own at 10pt; another
  //  length, 1.2em, is said)
  const UNIT = { "": 1, pt: 1, pc: 12, in: 72.27, cm: 28.453, mm: 2.8453, bp: 1.00375, dd: 1.07, cc: 12.84, sp: 1 / 65536 };
  T.fontsize = function () {
    const [, x, u] = /^\s*(\d*[.,]?\d*)\s*(?:true)?\s*([a-z]*)\s*$/i.exec(this.toks2str(this.expanded(this.readArgRaw()))) ?? [], n = parseFloat(x?.replace(",", ".")) * UNIT[u?.toLowerCase()], at = [5, 7, 8, 9, 10, 12, 14.4, 17.28, 20.74, 24.88]; this.readArgRaw();
    if (Number.isNaN(n)) this.mark({ k: "own", kind: "command", name: "fontsize" });
    else if (n > 0) this.emit(this.csTok([...SIZES][at.reduce((b, x, k) => (Math.abs(x - n) < Math.abs(at[b] - n) ? k : b), 0)]));
  };
  T["@setsize"] = function () { const cs = sizeOf(this, this.readArgRaw()); this.readArgRaw(); this.readArgRaw(); this.readArgRaw(); if (cs !== null) this.emit(cs); };
  // (a package file's own declarations, read in the document's own packages above: each takes its arguments; its
  //  options, below)
  // (ulem's \newcommand\hl{\bgroup\markoverwith{...}\ULon}: \ULon{text} ends the group)
  T.markoverwith = function () { this.readArgRaw(); };
  T.ULon = function () { const a = this.readArgRaw(); this.pushList([this.csTok("uline"), mkChar(CAT.BGROUP, 123), ...a, mkChar(CAT.EGROUP, 125), this.csTok("egroup")]); };
  T.ProvidesPackage = function () { this.readArgRaw(); this.readOptRaw(); };
  T.ProvidesFile = function () { this.readArgRaw(); this.readOptRaw(); };
  T.NeedsTeXFormat = function () { this.readArgRaw(); this.readOptRaw(); };
  // (its options, as pdflatex runs them: \ProcessOptions, those declared, in that order, that its \usepackage gives it,
  //  or a \PassOptionsToPackage, or the class was given; then \DeclareOption*'s code for each other one of its own.
  //  Starred: the class's it declares, then its own but those, each as it comes. One at a time, so an option's code can
  //  declare another; a declared one's code is gone once it has run, \DeclareOption*'s stays)
  const frame = (m) => { const fr = m.pkgFrames?.at(-1), st = fr?.steps[0]; if (st) { st.decl ??= new Map(); st.names ??= []; st.opts = fr.opts; } return st; };
  const setCur = (m, l) => m.defineMacro("CurrentOption", meaning("macro", { pre: [], delims: [], body: l, long: false, prot: false }), false);
  // (it: gives {o, code} at each turn; \CurrentOption is o while its code runs, and after them all what it was before)
  const runOpts = (m, it, end) => { (m.optRuns ??= []).push({ it, end, was: end ? [] : m.mean(m.csTok("CurrentOption"))?.body ?? [] }); m.pushList([m.csTok("sb@nextopt")]); };
  T["sb@nextopt"] = function () {
    const run = this.optRuns?.at(-1); if (!run) return;
    const { value: x, done } = run.it.next();
    if (done) { this.optRuns.pop(); setCur(this, run.was); run.end?.(); return; }
    this.charge(x.o.length + 1); setCur(this, x.o); this.pushList(x.code.concat([this.csTok("sb@nextopt")]));
  };
  T.DeclareOption = function () {
    const t = this.skipSpacesRaw(), any = t === mkChar(CAT.OTHER, 42); if (!any && t !== null) this.back(t);
    const o = any ? null : this.expanded(this.readArgRaw()), code = this.readArgRaw(), fr = frame(this);
    if (any) { if (fr) fr.other = code; } else if (fr) { const k = this.toks2str(o); fr.names.push(k); fr.decl.set(k, { o, code }); }
  };
  T.ExecuteOptions = function () {
    const l = this.optList(this.readArgRaw()), fr = frame(this), m = this;
    if (fr) runOpts(this, (function* () { for (const x of l) { const o = strip(x), d = fr.decl.get(m.toks2str(o)); if (d?.code) yield { o, code: d.code }; } })());
  };
  // (outside a package file, nothing; one list, bounded as \AtBeginDocument's)
  T.AtEndOfPackage = function () {
    const a = this.readArgRaw(), st = this.pkgFrames?.at(-1)?.steps[0]; if (!st || st.atEnd === null) return;
    const n = (st.atEnd?.length ?? 0) + a.length;
    if (n > this.limits.tokenList) throw new BoundError("E-BOUND-TOKENS");
    this.charge(n); this.reserve(n * 4); st.atEnd = (st.atEnd ?? []).concat(a);
  };
  T.OptionNotUsed = function () {};
  T.ProcessOptions = function () {
    const t = this.skipSpacesRaw(), given = t === mkChar(CAT.OTHER, 42); if (!given && t !== null) this.back(t);
    const fr = frame(this), m = this; if (!fr) return;
    const keyed = (l) => l.map((x) => { const o = strip(x), k = m.toks2str(o); return { o, k, raw: o === x ? k : null }; }), cls = keyed(opts(this, "cls")), own = keyed(opts(this, "pkg:" + fr.name).concat(fr.opts));
    const names = [...fr.names]; this.charge(cls.length + own.length + names.length);
    // (one's code run, then gone, a new one it gave itself too: a later option can declare it again)
    const once = function* (k, o) { const d = fr.decl.get(k); if (d?.code) { yield { o: o ?? d.o, code: d.code }; fr.decl.get(k).code = []; } };
    runOpts(this, (function* () {
      if (given) for (const x of cls) yield* once(x.k, x.o);
      else {
        const asked = new Set([...cls, ...own].map((x) => x.raw));   // (one in braces, {a}, isn't seen here but below, as in LaTeX)
        for (const k of names) if (asked.has(k)) yield* once(k);
      }
      // (one an earlier \ProcessOptions was through with: an unknown one, starred only)
      for (const x of own) { const d = fr.decl.get(x.k), code = d ? d.code ?? (given && fr.other) : fr.other; if (code) yield { o: x.o, code }; }
    })(), () => { for (const d of fr.decl.values()) d.code = null; });
  };
  // \@startsection{name}{level}{indent}{beforeskip}{afterskip}{style}, as a class or a preamble defines a heading with
  // it (\renewcommand{\paragraph}{\@startsection{paragraph}{4}\z@{..}{-.5em}{\bfseries}}): a heading at its level, a
  // standard name's the renderer's own (its numbering), another's numbered by its own counter (\newcounter{hsec}), its
  // arabic value; numbered only to secnumdepth, and only then its counter stepped, as LaTeX's \@sect; the style set
  // on the title as LaTeX does, before it as a group (\textit takes all of it); its afterskip, expanded, not above
  // zero (-.5em, \z@, a macro for one) a run-in heading, else one of its own (one given by a length, \gap: the
  // renderer's to decide, which has the lengths' values)
  T["@startsection"] = function () {
    const name = this.toks2str(this.readArgRaw()).trim(), level = parseInt(this.toks2str(this.readArgRaw()), 10);
    this.readArgRaw(); this.readArgRaw();
    const afterToks = this.readArgRaw(), style = this.readArgRaw();
    this.pushList([mkChar(CAT.BGROUP, 123)].concat(afterToks, [mkChar(CAT.EGROUP, 125)]));
    const gap = this.toks2str(this.readGroupExpanded()), after = gap.replace(/\s+/g, "");
    const own = LEVELS.indexOf(name) > 0, nm = own ? name : LEVELS[level < 0 ? 5 : level + 1] ?? "paragraph";
    const lead = /^[+]*(\d*[.,]?\d*)/.exec(after)[1];
    const runin = after.startsWith("-") || (after.startsWith("\\") ? false : !/[1-9]/.test(lead));
    const s = this.skipSpacesRaw(); const star = s === mkChar(CAT.OTHER, 42); if (!star && s !== null) this.back(s);
    const o = this.readOptRaw(), arg = this.readArgShortRaw();
    const dr = this.counterReg("secnumdepth"), depth = dr >= 0 ? this.regGet(dr) : 3, cr = this.counterReg(name);
    const numbered = !star && Number.isFinite(level) && level <= depth && cr >= 0;
    if (numbered) this.stepCounterRef(name);
    // (a counter of its own printed as LaTeX prints it, \the<counter>: \thesection.\arabic{exercise} is 1.1)
    const num = !own && numbered ? this.theText(name) : "";
    this.mark(Object.assign({ k: "sec", cmd: nm, star, short: o ? this.toks2str(o) : null, runin, ...(gap.includes("\\") ? { gap } : {}) }, own ? (Number.isFinite(level) ? { lvl: level } : {}) : { num }));
    const B = mkChar(CAT.BGROUP, 123), E = mkChar(CAT.EGROUP, 125);
    this.pushList([B].concat(style, [B], arg, [E, E, this.csTok("sb@eot")]));
  };
  T.MakeLinkTarget = function () {
    const s = this.skipSpacesRaw(); const star = s === mkChar(CAT.OTHER, 42); if (!star && s !== null) this.back(s);
    this.readOptRaw(); const a = this.readArgRaw();
    if (star) this.pushList([this.csTok("sb@hypertarget"), mkChar(CAT.BGROUP, 123)].concat(a, [mkChar(CAT.EGROUP, 125), mkChar(CAT.BGROUP, 123), mkChar(CAT.EGROUP, 125)]));
  };
  // \g@addto@macro\cs{tokens} (or {\cs}{tokens}): the tokens added to the end of a macro without parameters, globally
  // (the kernel's); an undefined one starts empty; anything else (a primitive, a macro with parameters) left as it
  // was. Bounded as \AtBeginDocument's hook is.
  T["g@addto@macro"] = function () {
    const c = this.readArgRaw(), a = this.readArgRaw(); const cs = c.length === 1 ? c[0] : null;
    if (cs === null || !isCs(cs)) return;
    const nm = this.intern.name(cs), m = this.getS("m:" + nm);
    const plain = m === undefined || (m.type === "macro" && !m.pre.length && !m.delims.length) || (m.type === "lmacro" && m.n === 0);
    if (!plain) return;
    const old = m ? m.body : [], n = old.length + a.length;
    if (n > this.limits.tokenList) throw new BoundError("E-BOUND-TOKENS");
    if (this.memBytes + n * 4 + 128 > this.limits.memBytes) throw new BoundError("E-BOUND-MEMORY");
    this.charge(n); this.reserve(n * 4 + 64);
    const { type, vh, ...rest } = m ?? { type: "macro", pre: [], delims: [], long: true, prot: false }; void vh;
    this.defineMacro(nm, meaning(type, Object.assign({}, rest, { body: old.concat(a) })), true);
  };
  // \@for\x:=list\do{body}, as the kernel's: the list one group: its braces off; its first token expanded once (a
  // macro holding the list, with its arguments: \lst,c is \lst's items and c); the body run for each comma-separated
  // item, \x defined as the item (one group: its braces off; spaces kept), and \x then \@nil, as the kernel leaves it;
  // an empty list, no run. The body kept once, as a macro of the loop's own, each run one call of it: a large body
  // costs its size once
  T["@for"] = function () {
    const cs = this.nextRaw(); if (cs === null || !isCs(cs)) return;
    let l = [];
    for (let t = this.nextRaw(), d = 0; ; t = this.nextRaw()) {
      if (t === null) throw new BoundError("E-RUNAWAY-DEF");
      if (d === 0 && isCs(t) && this.intern.name(t) === "do") break;
      if (isB(t)) d++; else if (isE(t)) d--;
      l.push(t); this.charge(1);
    }
    const body = this.readArgRaw();
    if (l[0] === mkChar(CAT.OTHER, 58) && l[1] === mkChar(CAT.OTHER, 61)) l = l.slice(2);
    l = strip(l);
    // (a macro with an optional argument expands once to its look for a [, one item with what follows it: that is a copy
    //  of the macro here, as LaTeX's \\lst is, so that the loop's variable or its body can define \lst again)
    const m0 = l.length && isCs(l[0]) ? this.mean(l[0]) : null;
    if (m0?.type === "lmacro" && m0.dflt) { const nm = "\\" + this.intern.name(l[0]); this.setS("m:" + nm, m0, false); l = [this.csTok(nm)].concat(l.slice(1)); }
    else if (m0) {
      const end = this.csTok("sb@forend");
      this.pushList(l.concat([end])); this.nextXOnce();
      l = [];
      for (let t = this.nextRaw(); t !== end; t = this.nextRaw()) { if (t === null) throw new BoundError("E-RUNAWAY-DEF"); l.push(t); this.charge(1); }
    }
    if (!l.length) return;
    const items = commaParts(l);
    const n = this.getS("sb:forn") ?? 0; this.setS("sb:forn", n + 1, true);
    const bodyCs = this.csTok("sb@for@" + n);
    this.defineMacro("sb@for@" + n, meaning("macro", { pre: [], delims: [], body, long: true, prot: false }), false);
    const B = mkChar(CAT.BGROUP, 123), E = mkChar(CAT.EGROUP, 125), def = this.csTok("def");
    let size = 6; for (const it of items) size += it.length + 5;
    if (size > this.limits.tokenList) throw new BoundError("E-BOUND-TOKENS");
    this.charge(size); this.reserve(size * 4);
    const out = [];
    for (const it of items) { out.push(def, cs, B); for (const t of strip(it)) out.push(t); out.push(E, bodyCs); }
    out.push(def, cs, B, this.csTok("@nil"), E);
    this.pushList(out);
  };
  // short verbatim (#622: amsldoc's |\begin{aligned}| opened an environment that took the rest of the document): a
  // character made active as \verb with itself as the delimiter, by \MakeShortVerb (doc, shortvrb; its * read and shown as \verb, as the preview shows \verb*),
  // \DefineShortVerb (fancyvrb), or the class at \begin{document} (SHORTVERB_CLASSES), undone by \DeleteShortVerb and
  // \UndefineShortVerb. Global, as doc's are; "sv:<code>" is 1 while it is, kept with the catcode before ("svcat:<code>", stale once deleted: the next \MakeShortVerb sets it)
  // and the active character's meaning before (\sb@sv@<char>), both from the first \MakeShortVerb (a second mustn't
  // keep the short verb as the one to restore), and in "svchars" (for \index below; kept after \DeleteShortVerb, harmless there)
  const shortVerb = (m, cp) => {
    const ch = String.fromCodePoint(cp);
    if (m.getS("sv:" + cp) === undefined) {
      m.setS("svcat:" + cp, m.cat(cp), true); m.letTo(m.csTok("sb@sv@" + ch), m.csTok("\u0001" + ch), true);
      { const s = m.getS("svchars") ?? ""; if (!s.includes(ch)) m.setS("svchars", s + ch, true); }
    }
    m.setS("sv:" + cp, 1, true); m.setS("cat:" + cp, CAT.ACTIVE, true);
    m.letTo(m.csTok("\u0001" + ch), m.csTok("sb@shortverb"), true);
  };
  const shortVerbArg = (m) => {       // {\|} or \|: the character's code, or null
    const cs = m.csArg(); if (cs === null) return null;
    const ch = m.intern.name(cs);
    if ([...ch].length !== 1) { m.d("E-SHORTVERB-ARG"); return null; }
    return ch.codePointAt(0);
  };
  for (const nm of ["MakeShortVerb", "DefineShortVerb"]) T[nm] = function () {
    if (nm === "MakeShortVerb") { const s = this.skipSpacesRaw(); if (s !== null && s !== mkChar(CAT.OTHER, 42)) this.back(s); }
    else this.readOptRaw();
    const cp = shortVerbArg(this); if (cp !== null) shortVerb(this, cp);
  };
  for (const nm of ["DeleteShortVerb", "UndefineShortVerb"]) T[nm] = function () {
    const cp = shortVerbArg(this); if (cp === null || this.getS("sv:" + cp) === undefined) return;
    this.setS("cat:" + cp, this.getS("svcat:" + cp), true); this.setS("sv:" + cp, undefined, true);
    const ch = String.fromCodePoint(cp); this.letTo(this.csTok("\u0001" + ch), this.csTok("sb@sv@" + ch), true);
  };
  T["sb@shortverb"] = function (t) {
    const f = this.stack[this.stack.length - 1];
    // (in the source: \verb, with the reader put back on this character, its delimiter; in an argument, already
    //  tokens: to the same active character, stopping at a blank line, as \verb's text can't span one, or at the
    //  list's end: no bound of its own, as a list is at most limits.tokenList long)
    if (f && f.kind === "file" && f.line !== null) { f.li -= this.intern.name(t).length - 1; return this.verbPrim.call(this); }
    const out = [];
    for (;;) {
      const u = this.nextRaw();
      if (u === null || u === t) break;
      if (isCs(u) && this.intern.name(u) === "par") { this.back(u); break; }
      out.push(u); this.charge(1);
    }
    this.mark({ k: "verb", text: this.toks2str(out) });
  };
  // (the matter switches, \sb@frontmatter...: \frontmatter and the others defined as them by the classes that have them
  //  only (documentclass), so a document's own \frontmatter elsewhere is its own. scrbook's sections have no chapter's
  //  number outside the main matter; memoir's front and back matter number no heading (secnumdepth -10), its main matter
  //  to \maxsecnumdepth, and its \backmatter counts figures and tables from 1)
  ["mainmatter", "frontmatter", "backmatter"].forEach((nm, v) => { T["sb@" + nm] = function () {
    const cls = this.getS("sb:cls");
    this.setS("sb:matter", v, true); this.mark({ k: "ctr", name: "sb@matter", v });
    if (cls === "scrbook") this.defThe("sbpre", v ? "" : "\\thechapter.");
    if (cls === "memoir") {
      if (v < 2) { const s = this.skipSpacesRaw(); if (s !== mkChar(CAT.OTHER, 42) && s !== null) this.back(s); }
      this.setDepth(v ? -10 : this.getS("sb:maxnum") ?? 1);
      for (const c of ["figure", "table"]) { const d = this.getS("fmtbase:the" + c); if (d) { this.setS("m:the" + c, d, true); this.mark({ k: "fmt", name: "the" + c, tpl: null }); } }
      if (v > 1) this.pushList(this.tokenizeString("\\setcounter{figure}{0}\\setcounter{table}{0}"));
    }
  }; });
  // memoir's \setsecnumdepth{subsection} and \maxsecnumdepth: secnumdepth now, and (the first in the preamble only) what
  //  \mainmatter sets it to
  for (const nm of ["setsecnumdepth", "maxsecnumdepth"]) T["sb@" + nm] = function () {
    const a = this.readArgString().trim(), d = a === "all" ? 5 : LEVELS.indexOf(a) - 1;
    if (nm[0] === "m" || !this.getS("sb:indoc")) this.setS("sb:maxnum", d, true);
    this.setDepth(d);
  };
  // (one a lazy renderer counts, an algorithm's: not numbered within another yet, and said)
  for (const nm of ["counterwithin", "counterwithout", "@addtoreset"]) T[nm] = function () {
    const s = this.skipSpacesRaw(), star = s === mkChar(CAT.OTHER, 42); if (!star && s !== null) this.back(s);
    const f = this.readOptRaw(), c = this.readCounterName(), p = this.readCounterName(), off = nm === "counterwithout";
    if (lineCounted(c)) { this.mark({ k: "own", kind: "command", name: nm }); return; }
    if (star || nm[0] === "@") this.resetWithin(c, p, off); else this.formatWithin(f, c, p, off);
  };
  // (the classes that have some from \begin{document} on)
  T["sb@svclass"] = function () { for (const ch of SHORTVERB_CLASSES.get(this.getS("sb:cls")) ?? "") shortVerb(this, ch.codePointAt(0)); };
  return T;
}
