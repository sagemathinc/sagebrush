// TeX programming in a document, a lazy chunk (dist/sagebrush-latex-programming.js): \newcount and \newtoks, \loop,
// \uppercase, \MakeUppercase and their lower-case ones, ifthen's \ifthenelse and \whiledo, and etoolbox's tests, toggles
// and list commands; \ifmmode and \ensuremath. The main group asks for it when a document uses one (render.mjs needProgramming; pipeline.mjs
// declaresProgramming preloads it); the CLI and the tests install it at once. From the packages' and LaTeX's
// documentation and pdflatex's output only (LPPL).
import { packageCommands } from "./implied.mjs";
import { CAT, isCs, catOf, codeOf, mkChar, SPACE_TOK, meaning } from "./demo-machine.mjs";

const PMARK = 16;   // (a parameter in a macro's body: core/machine.mjs)
const B = mkChar(CAT.BGROUP, 123), E = mkChar(CAT.EGROUP, 125), other = (ch) => mkChar(CAT.OTHER, ch.charCodeAt(0));
// (a counter's number: engine/lists.mjs's, which follows the ones the renderer steps; null for the page and any other not known here; without that chunk, it is asked for)
const counterNow = (m, c) => { if (m.ctrNow) return m.ctrNow(c); if (c !== "page") m.mark({ k: "lists" }); const r = m.counterReg(c); return r < 0 || c === "page" ? null : m.regGet(r); };
// (the counters' texts, in what a test compares or reads: \value's digits, and \arabic, \alph and their kind also of a counter the
//  renderer writes; one not known here stands as it is, and the test says it)
const roman = (n) => [["m", 1000], ["cm", 900], ["d", 500], ["cd", 400], ["c", 100], ["xc", 90], ["l", 50], ["xl", 40], ["x", 10], ["ix", 9], ["v", 5], ["iv", 4], ["i", 1]].reduce((o, [r, v]) => { while (n >= v) { o += r; n -= v; } return o; }, "");
const FORMS = { value: String, arabic: String, roman: (n) => (n < 1e4 ? roman(n) : null), Roman: (n) => (n < 1e4 ? roman(n).toUpperCase() : null), alph: (n) => (n === 0 ? "" : n > 0 && n < 27 ? String.fromCharCode(96 + n) : null), Alph: (n) => (n === 0 ? "" : n > 0 && n < 27 ? String.fromCharCode(64 + n) : null) };
const chars = (x, name) => [...x].map((ch) => mkChar(/^(Roman|alph|Alph)$/.test(name) ? CAT.LETTER : CAT.OTHER, ch.charCodeAt(0)));
const TEXTS = Object.entries(FORMS).map(([name, f]) => ["m:" + name, meaning("xprim", { name, fn(t) {
  const c = this.readCounterName(), v = counterNow(this, c), x = v === null ? null : f(v);
  // (letters, but \roman's, as LaTeX makes them)
  if (x !== null) this.pushList(chars(x, name));
  else if (name === "value") this.back(this.csTok("c@" + c)); else { this.pushList([B, ...this.str2toks(c), E]); this.pushList([t], "back", { noexpand: true }); }
} })]);
// (the number an \edef kept, engine/lists.mjs's snapshot)
TEXTS.push(["m:sb@snap", meaning("xprim", { name: "sb@snap", fn(t) {
  const id = this.toks2str(this.readArgRaw()).trim(), k = this.getS("snf:" + id) ?? "arabic", v = this.getS("snv:" + id), x = v === undefined ? null : FORMS[k]?.(v) ?? null;
  if (x !== null) this.pushList(chars(x, k)); else { this.pushList([B, ...this.str2toks(id), E]); this.pushList([t], "back", { noexpand: true }); }
} })]);
const macro = (body) => meaning("macro", { pre: [], delims: [], body, long: true, prot: false });
const isB = (t) => !isCs(t) && catOf(t) === CAT.BGROUP, isE = (t) => !isCs(t) && catOf(t) === CAT.EGROUP;
const nameOf = (m, t) => (t !== null && isCs(t) ? m.intern.name(t) : null);
// (a token list expanded as \edef does)
// (on its own: a command at its end, half typed, doesn't read on into the document)
const expanded = (m, l) => { m.edefDepth++; try { return m.alone([...l, E], () => m.readExpandedAfterBrace()); } finally { m.edefDepth--; } };
// (a page's or a label's number isn't known here: said)
const unknownIn = (m, l) => {
  const x = l.find((t) => {
    const n = nameOf(m, t), c = /^(?:c@|the)([A-Za-z@]+)$/.exec(n)?.[1];
    return n !== null && (/^((page)?ref|sb@snap|arabic|[aA]lph|[rR]oman|fnsymbol)$/.test(n) || (c !== undefined && (c === "page" || (n[0] === "t" ? m.mean(t) === undefined && counterNow(m, c) !== null : counterNow(m, c) === null))));
  });
  if (x !== undefined) m.said(nameOf(m, x).replace(/^(c@.*|sb@snap)$/, "value"));
  return x !== undefined;
};
const withValue = (m, l) => {
  const { A, C } = m;
  for (const [k, v] of TEXTS) { const was = m.getS(k); if (was === undefined || was.type === "xprim") { const map = m.isCounterKey(k) ? "C" : "A"; m[map] = m[map].set(k, v); } }
  try { return expanded(m, l).filter((t) => !isEmpty(m, t)); } finally { m.A = A; m.C = C; }
};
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
      else if (!math && n === "(") math = ")";   // (a display's letters change too, as LaTeX's own does)
      else if (!math && n === "ensuremath") out.push(B, ...m.readArgRaw(), E);
    }
  } finally { m.edefDepth--; }
};
// what \ifdef and \isundefined ask: a name the machine has, or one only the renderer or KaTeX knows, where the document's class
// or a package it loads defines it: pdflatex's own answers for every name KaTeX has (\ifcsname in article, bare and with each
// package). OWNERS says whose a name is; OWN is KaTeX's and nobody's in LaTeX; the rest are the format's
const words = (s) => s.split(" "), OWNERS = {}, FONTS = "amsfonts amssymb newtxmath newpxmath";
// (which packages load which, where that matters here)
const LOADS = { tikz: "graphicx xcolor", pgfplots: "tikz graphicx xcolor", tcolorbox: "comment tikz graphicx xcolor", todonotes: "ifthen calc tikz graphicx xcolor", mdframed: "xcolor", colortbl: "color", minted: "xcolor float", siunitx: "color", rotating: "graphicx ifthen", pdflscape: "graphicx", adjustbox: "graphicx",
  empheq: "mathtools amsmath", physics: "amsmath", newtxmath: "amsmath", newpxmath: "amsmath", esint: "amsmath", subcaption: "caption", subfig: "caption", algorithm: "float ifthen", units: "ifthen", nicefrac: "ifthen", algorithm2e: "float", biblatex: "url ifthen", mathtools: "graphicx amsmath" };
for (const [who, names] of [
  ["hyperref todonotes", "phantomsection"], ["hyperref", "href hypersetup autoref nolinkurl texorpdfstring hyperref"], ["url hyperref", "url"], ["graphicx", "includegraphics graphicspath scalebox resizebox rotatebox reflectbox"],
  ["color xcolor", "color textcolor definecolor colorbox fcolorbox pagecolor"], ["xcolor", "colorlet"],
  ["amsmath", "theparentequation tag alignedat xalignat subarray allowdisplaybreaks displaybreak raisetag shoveleft shoveright eqref intertext DeclareMathOperator numberwithin align gather multline split aligned gathered alignat flalign subequations smallmatrix bmatrix Bmatrix vmatrix Vmatrix genfrac sideset hdotsfor Hat Check Tilde Acute Grave Dot Ddot Breve Bar Vec And DOTSB DOTSI DOTSX binom boldsymbol boxed cfrac dbinom ddddot dddot dfrac dotsb dotsc dotsi dotsm dotso iiint iint impliedby implies injlim lVert lvert mod notag operatorname operatornamewithlimits overleftrightarrow overset pmb pod projlim rVert rvert substack tbinom text tfrac underleftarrow underleftrightarrow underrightarrow underset varDelta varGamma varLambda varOmega varPhi varPi varPsi varSigma varTheta varUpsilon varXi varinjlim varliminf varlimsup varprojlim xleftarrow xrightarrow"],
  ["mathtools", "drcases mathtoolsset dcases rcases psmallmatrix bsmallmatrix shortintertext DeclarePairedDelimiter Colonapprox Coloneq Coloneqq Colonsim Eqcolon Eqqcolon approxcolon colonapprox coloneq coloneqq colonsim dblcolon eqcolon eqqcolon lparen mathclap mathllap mathrlap ordinarycolon overbracket real rparen simcolon underbracket vcentcolon xLeftarrow xLeftrightarrow xRightarrow xhookleftarrow xhookrightarrow xleftharpoondown xleftharpoonup xleftrightarrow xleftrightharpoons xmapsto xrightharpoondown xrightharpoonup xrightleftharpoons"],
  [FONTS, "Bbb bold checkmark circledR dashleftarrow dashrightarrow frak llcorner lozenge lrcorner maltese mathbb mathfrak rightsquigarrow square trianglelefteq trianglerighteq ulcorner urcorner vartriangleleft vartriangleright yen"],
  [FONTS.slice(9), "Bbbk Bumpeq Cap Doteq Finv Game Lleftarrow Lsh Rrightarrow Rsh Subset Supset Vdash Vvdash approxeq backepsilon backprime backsim backsimeq barwedge because beth between bigstar blacklozenge blacksquare blacktriangle blacktriangledown blacktriangleleft blacktriangleright boxdot boxminus boxplus boxtimes bumpeq centerdot circeq circlearrowleft circlearrowright circledS circledast circledcirc circleddash complement curlyeqprec curlyeqsucc curlyvee curlywedge curvearrowleft curvearrowright daleth diagdown diagup digamma divideontimes doteqdot dotplus doublebarwedge doublecap doublecup downdownarrows downharpoonleft downharpoonright eqcirc eqsim eqslantgtr eqslantless eth fallingdotseq geqq geqslant ggg gggtr gimel gnapprox gneq gneqq gnsim gtrapprox gtrdot gtreqless gtreqqless gtrless gtrsim gvertneqq hslash intercal leftarrowtail leftleftarrows leftrightarrows leftrightharpoons leftrightsquigarrow leftthreetimes leqq leqslant lessapprox lessdot lesseqgtr lesseqqgtr lessgtr lesssim lll llless lnapprox lneq lneqq lnsim looparrowleft looparrowright ltimes lvertneqq measuredangle multimap nLeftarrow nLeftrightarrow nRightarrow nVDash nVdash ncong nexists ngeq ngeqq ngeqslant ngtr nleftarrow nleftrightarrow nleq nleqq nleqslant nless nmid nparallel nprec npreceq nrightarrow nshortmid nshortparallel nsim nsubseteq nsubseteqq nsucc nsucceq nsupseteq nsupseteqq ntriangleleft ntrianglelefteq ntriangleright ntrianglerighteq nvDash nvdash pitchfork precapprox preccurlyeq precnapprox precneqq precnsim precsim restriction rightarrowtail rightleftarrows rightrightarrows rightthreetimes risingdotseq rtimes shortmid shortparallel smallfrown smallsetminus smallsmile sphericalangle subseteqq subsetneq subsetneqq succapprox succcurlyeq succnapprox succneqq succnsim succsim supseteqq supsetneq supsetneqq therefore thickapprox thicksim triangledown triangleq twoheadleftarrow twoheadrightarrow upharpoonleft upharpoonright upuparrows vDash varkappa varnothing varpropto varsubsetneq varsubsetneqq varsupsetneq varsupsetneqq vartriangle veebar"],
  ["mathrsfs", "mathscr"], ["stmaryrd", "llbracket rrbracket mapsfrom minuso"], ["cancel siunitx", "cancel"], ["cancel", "bcancel xcancel"], ["bm", "bm hm boldsymbol"], ["ulem", "sout uline uuline uwave xout dashuline dotuline"], ["soul", "so hl st caps"], ["soul siunitx", "ul"], ["braket physics", "bra ket braket"], ["braket", "Bra Ket Braket Set"], ["gensymb", "degree celsius ohm micro perthousand"], ["physics", "Res Tr braces cp cross dd derivative dyad erf ev eval expval gradient ip ketbra mel op order pb qty quantity rank abs norm comm dv pdv vb grad curl laplacian"], ["esint", "oiint"], ["hyperref", "pdfbookmark sectionautorefname subsectionautorefname chapterautorefname figureautorefname tableautorefname equationautorefname theoremautorefname"],
  ["subcaption subfigure", "subfigure"], ["subcaption", "subcaption"], ["multirow", "multirow"], ["longtable", "longtable"], ["tabularx", "tabularx"], ["array tabularx tabulary makecell colortbl diagbox siunitx", "arraybackslash"], ["float", "newfloat floatstyle restylefloat floatname listof"],
  ["wrapfig", "wrapfigure wraptable"], ["tikz", "tikz tikzpicture tikzset usetikzlibrary foreach pgfmathsetmacro"], ["fancyhdr", "fancyfoot fancyhead fancyhf headwidth"], ["csquotes", "blockquote textcquote"], ["multicol", "multicols"], ["comment verbatim", "comment"], ["titlesec", "titleformat titlespacing"],
  ["biblatex", "addbibresource printbibliography citeauthor citeyear cites textcite nolinkurl"], ["makecell", "makecell thead"], ["authblk", "affil"], ["amscd", "CD"], ["dsfont", "mathds"], ["relsize", "larger smaller"], ["nicefrac units", "nicefrac"], ["units", "unit"], ["todonotes", "todo missingfigure"], ["calc mathtools", "maxof minof"], ["calc mathtools physics", "real"], ["calc mathtools", "ratio"], ["physics", "lparen rparen"], ["siunitx", "text square"],
  ["mdframed", "mdframed"], ["framed", "framed shaded leftbar"], ["changepage", "changepage adjustwidth"], ["rotating", "rotate turn sideways sidewaysfigure sidewaystable"], ["pdflscape lscape", "landscape"], ["diagbox", "diagbox"], ["minted", "mint minted listing"], ["fancyvrb minted", "Verbatim"], ["marvosym", "Email Letter"], ["natbib biblatex", "bibname refname citename"], ["amsthm", "proofname thmhead"], ["hyperref url", "urlstyle"], ["hyperref", "textbeta appendixautorefname footnoteautorefname itemautorefname pageautorefname paragraphautorefname partautorefname subparagraphautorefname subsubsectionautorefname"], ["amsmath", "theparentequation leftroot uproot"], ["physics", "acomm acos asin atan tangent tr trace va vu"], ["siunitx", "bit byte celsius cm cubic degree fg fs gray hl micro minute mm ms nm ns ohm per percent pg ps second sisetup"], ["ifthen", "boolean ifthenelse newboolean provideboolean setboolean whiledo"], ["xspace", "xspace"], ["tcolorbox", "tcolorbox tcbset"], ["braket", "set"], ["algorithm", "algorithm thealgorithm"],
  ["natbib", "citep citet citeauthor citeyear citealt citealp bibpunct setcitestyle"], ["cleveref", "cref Cref crefrange crefname Crefname"], ["amsthm", "theoremstyle proof newtheoremstyle qedhere qed"],
  ["setspace", "spacing doublespacing onehalfspacing singlespacing setstretch"], ["enumitem", "setenumerate setitemize setdescription setlist newlist"], ["geometry", "geometry newgeometry"], ["caption", "captionof captionsetup ContinuedFloat"], ["listings", "lstdefinelanguage lstdefinestyle lstlisting lstinline lstset"], ["siunitx", "SI si num qty unit"], ["booktabs", "toprule midrule bottomrule cmidrule addlinespace"],
]) for (const n of words(names)) (OWNERS[n] ??= []).push(...words(who).flatMap((p) => [p, ...Object.keys(LOADS).filter((q) => words(LOADS[q]).includes(p))]));
// (the names a package has only from \begin{document} on)
const LATE = {}, COLONS = "Colonapprox Coloneq Coloneqq Colonsim Eqcolon Eqqcolon approxcolon colonapprox coloneq coloneqq colonsim dblcolon eqcolon eqqcolon simcolon graphicspath includegraphics reflectbox resizebox rotatebox scalebox", COLORS = "color colorbox definecolor fcolorbox pagecolor textcolor";
for (const [who, names] of [["mathtools empheq", COLONS], ["newtxmath newpxmath", "Coloneqq Eqqcolon"], ["caption subcaption subfig", "captionof"], ["minted", COLORS + " colorlet"], ["todonotes", "phantomsection"], ["biblatex", "bibname refname nolinkurl"],
  ["siunitx", COLORS + " bit byte cancel celsius cm cubic degree fg fs gray hl micro minute mm ms nm ns ohm per percent pg ps second square ul"]]) for (const p of words(who)) LATE[p] = new Set(words(names));
const OWN = new Set(words("C N Q R Z Alpha Beta Chi Complex Dagger Darr Epsilon Eta Harr Iota KaTeX Kappa Larr Lrarr Mu Nu Omicron Overrightarrow Rarr Reals Rho Tau Uarr Zeta alef alefsym angl angln approxcoloncolon arcctg arctg argmax argmin bull ch clubs cnums coloncolon coloncolonapprox coloncolonequals coloncolonminus coloncolonsim colonequals colonminus cosec cotg ctg cth dArr darr diamonds dotsx equalscolon equalscoloncolon exist gt hArr harr hearts htmlClass htmlId htmlStyle image imageof infin isin lArr lBrace lang larr lrArr lrarr lt mathreflectbox mathsfit minuscolon minuscoloncolon natnums notni omicron origof overgroup overleftharpoon overlinesegment overrightharpoon phase plim plusmn rArr rBrace rang rarr reals sdot sect sh simcoloncolon sixptsize spades sub sube supe tg thetasym uArr uarr undergroup underlinesegment utilde varvdots weierp widecheck xleftequilibrium xlongequal xrightequilibrium xrightleftarrows xtofrom xtwoheadleftarrow xtwoheadrightarrow"));
const COLOR = /^((blue|gold|green|maroon|mint|purple|red|teal|gray)[A-I]?|ka(Blue|Green)|orange|pink)$/, BOOKS = /book|report|memoir|scrreprt|^svmono$/;
// (the format's and article's names the machine doesn't have, drawn by the renderer or read past)
const KERNEL = new Set(words("empty matrix pmatrix cases hfil null strut displaylines sp vfill hrulefill underbar and char value limits line read break marks mark output rule Ref citation bibitem font em dimexpr skip marginpar columnsep headheight headsep footskip marginparsep twocolumn onecolumn paperwidth paperheight TH marginparwidth sc oddsidemargin evensidemargin topmargin hsize topskip box copy delimiter bfseries halign noindent frame repeat meaning span fill hfill mbox parbox expanded sl tabularnewline hline cline stretch multicolumn extracolsep centering raggedleft raggedright vline vrule dimen root ht narrower above symbol fam textbackslash textasciicircum textasciitilde unitlength vector circle oval qbezier makebox framebox dashbox put multiput thicklines thinlines linethickness setlength stop lower sb addcontentsline numberline active dotfill SS indent cr do patterns nocite looseness vbox ss itshape sffamily ttfamily rmfamily normalfont upshape mdseries insert DeclareFontFamily DeclareFontShape DeclareSymbolFont DeclareMathSymbol textunderscore textbar textless textgreater textbraceleft textbraceright textdollar textquotedbl textquotesingle textasciigrave textquoteleft textquoteright textquotedblleft textquotedblright quotedblbase quotesinglbase guillemotleft guillemotright guilsinglleft guilsinglright textendash textemdash textellipsis textbullet textperiodcentered textvisiblespace textexclamdown textquestiondown textsection textparagraph textdagger textdaggerdbl texttrademark textservicemark textsterling ae AE oe OE IJ ij DH dh DJ dj NG ng textdegree textcelsius textohm textmu texteuro textcent textyen textbaht textcolonmonetary textcurrency textdong textflorin textlira textnaira textpeso textwon textguarani textperthousand textpertenthousand textonehalf textthreequarters textonequarter textfractionsolidus textdiv texttimes textminus textpm textsurd textlnot textasteriskcentered textonesuperior texttwosuperior textthreesuperior textleftarrow textuparrow textrightarrow textdownarrow textreferencemark textordfeminine textordmasculine textmarried textdivorced textbardbl textbrokenbar textbigcircle textcircledP textnumero textrecipe textestimated textmusicalnote textdiscount textinterrobang textlangle textrangle textzerooldstyle textoneoldstyle texttwooldstyle textthreeoldstyle textfouroldstyle textfiveoldstyle textsixoldstyle textsevenoldstyle texteightoldstyle textnineoldstyle slash hss newblock textsuperscript subitem subsubitem labelenumi labelenumii labelenumiii labelenumiv labelitemi labelitemii labelitemiii labelitemiv filecontents crcr shortstack raisebox sbox savebox language endline muskip makeindex obeyspaces special raise kern dp textsc accent hspace hskip mathalpha tabcolsep fboxsep fboxrule arrayrulewidth lineskip parfillskip abovedisplayskip belowdisplayskip abovedisplayshortskip belowdisplayshortskip abovecaptionskip belowcaptionskip topsep partopsep itemsep parsep floatsep textfloatsep intextsep dblfloatsep dbltextfloatsep medskipamount bigskipamount glueexpr endcsname UseName ExpandArgs NoCaseChange vspace textsl textsubscript locale iterate contentsname figurename tablename partname appendixname abstractname listfigurename listtablename indexname selectlanguage otherlanguage foreignlanguage newpage sloppy fussy frenchspacing nonfrenchspacing ignorespaces leavevmode vfil nopagebreak nolinebreak makeglossary selectfont flushbottom raggedbottom unskip hfilneg filbreak goodbreak centerline boldmath unboldmath vss smallskipamount ifhmode vsize arraycolsep doublerulesep columnseprule labelwidth labelsep leftmargin rightmargin itemindent listparindent footnotesep emergencystretch jot lineskiplimit hoffset voffset maxdepth marginparpush mathsurround nulldelimiterspace scriptspace delimitershortfall tabbingsep markboth markright pagestyle thispagestyle hyphenation linespread enlargethispage includeonly newsavebox DeclareUnicodeCharacter lrbox scshape settowidth newdimen slshape linebreak LaTeXe usebox vskip bigskip medskip smallskip bigbreak medbreak smallbreak hrule clearpage cleardoublepage pagebreak settoheight settodepth newlength newskip addtolength parindent parskip textwidth linewidth columnwidth textheight baselineskip item title author date thanks tableofcontents listoffigures listoftables itemize enumerate description equation eqnarray displaymath math figure table tabular array center flushleft flushright quote quotation verse verbatim minipage picture theindex thebibliography document titlepage abstract list trivlist tabbing sloppypar"));
const defined = (m, t) => {
  if (t === undefined || !isCs(t)) return false;
  const n = m.intern.name(t), x = m.mean(t);
  // (\chapter: this machine has it for every class)
  if (/^(the|c@)?chapter$/.test(n) && !(n !== "chapter" && m.getS("sb:ownch")) && (n === "thechapter" ? x === undefined || x === m.getS("fmtbase:" + n) : !/^l?macro$/.test(x?.type))) return BOOKS.test(m.getS("sb:cls") ?? "");
  // (the AMS classes and beamer have both names, a letter neither)
  const cls = m.getS("sb:cls") ?? "", both = /^(ams(art|book|proc)|beamer)$/.test(cls);
  if (/^(ref|bib)name$/.test(n) && x === undefined && cls !== "letter" && (both || BOOKS.test(cls) === (n[0] === "b"))) return true;
  if (x === undefined && (n === "chaptermark" && BOOKS.test(cls) || n === "chaptername" && (cls === "beamer" || cls === "amsbook"))) return true;
  if (x !== undefined) return true;
  const env = n.startsWith("end") ? n.slice(3) : n;
  if (env !== n && /^(matrix|pmatrix|cases)$/.test(env)) return m.loaded("pkg", "amsmath");   // (plain TeX's, no environments)
  if (Object.hasOwn(OWNERS, env)) return OWNERS[env].some((p) => m.loaded("pkg", p) && (m.inBody || !LATE[p]?.has(env)));
  return KERNEL.has(env) || m.getS("thm:" + env) !== undefined || (!OWN.has(n) && !COLOR.test(n) && m.extMean(t) !== undefined);
};
// (LaTeX's \empty, a name this machine leaves to KaTeX, whose sign it is: nothing, in a test)
// (or a name \let to it)
const isEmpty = (m, t) => { const x = isCs(t) ? m.mean(t) : null; return x === undefined ? nameOf(m, t) === "empty" : x?.type === "ext" && nameOf(m, x.tok) === "empty"; };
const trim = (l) => { let a = 0, b = l.length; while (a < b && l[a] === SPACE_TOK) a++; while (b > a && l[b - 1] === SPACE_TOK) b--; return l.slice(a, b); };
const same = (a, b) => a.length === b.length && a.every((t, i) => t === b[i]);
// (a character's other case: one character for one, as TeX's \uccode; \MakeUppercase's ß is SS)
const caseOf = (t, up, text, lang) => {
  if (isCs(t) || (catOf(t) !== CAT.LETTER && catOf(t) !== CAT.OTHER)) return [t];
  const c = String.fromCodePoint(codeOf(t)), u = up ? c.toLocaleUpperCase(lang ?? "en") : c.toLocaleLowerCase(lang ?? "en");
  return u === c || (!text && [...u].length > 1) ? [t] : [...u].map((x) => mkChar(CAT.LETTER, x.codePointAt(0)));
};
const PAIRS = { ae: "AE", oe: "OE", o: "O", l: "L", aa: "AA", ss: "SS", i: "I", j: "J", dh: "DH", dj: "DJ", ng: "NG", th: "TH" };
const LOWER = Object.fromEntries(Object.entries(PAIRS).filter(([k]) => !/^[ij]$/.test(k)).map(([a, b]) => [b, a]));
// (what \MakeUppercase leaves as it is: math, and the arguments of commands that name something)
const KEPT = new Set(["ref", "eqref", "pageref", "autoref", "cref", "Cref", "label", "cite", "citep", "citet", "begin", "end", "NoCaseChange", "url", "ensuremath", "includegraphics", "hspace", "vspace", "footnotemark", "color", "textcolor"]);

// ---- \ifmmode: read off the groups the machine keeps (demo-machine.mjs: a formula is one, a cell, a heading's text)
// (commands whose argument is text, in a formula too: how many arguments come before it)
const TEXT = new Map([..."mbox makebox fbox framebox hbox vbox vcenter shortstack makecell thead reflectbox llap rlap clap emph intertext shortintertext tag text textrm textbf textit textsf texttt textsc textup textmd textsl textnormal textsuperscript textsubscript"
  .split(" ").map((n) => [n, 0]), ..."parbox raisebox colorbox scalebox rotatebox".split(" ").map((n) => [n, 1]), ["fcolorbox", 2], ["resizebox", 2]]);
const ENSURE = new Map([["ensuremath", 0]]), SUBSTACK = new Map([["substack", 0]]), RULES = /^([hc]line|(top|mid|bottom)rule|hdashline)$/;
const MATH_ENV = /^((display)?math|IEEEeqnarray|equation|x+alignat|multline)\*?$/;
// (what takes the \ensuremath after it whole, as LaTeX's macros do; TeX's own \hat and ^ take its first token; a group is 0)
const ARG_DUE = /\\(sqrt *(\[[^\]]*\])?|overline|underline|(over|under)(brace|left(right)?arrow|rightarrow)|[hv]?phantom|smash|boxed|boldsymbol|pmb|bm|math(bf|rm|cal|bb|frak|sf|it|tt|scr)|([dtc]?frac|[dt]?binom|overset|underset|stackrel)( *(\w|\\[A-Za-z]+))?) *$/;
const MATH = mkChar(CAT.MATH, 36), LB = other("["), RB = other("]");
function mathMode(M) {
  if (M.inMath) return;
  const { oneLine, mathTok } = M;
  // (what one group says: math, text, or undefined, what is around it)
  M.groupMath = function (g) {
    if (g.kind === "math") return true;
    if (g.kind === "cell") return !/^(tabular|longtable)/.test(g.env);
    if (g.kind === "arg") return false;
    if (g.kind === "brace") return this.argOwner(g, TEXT) || this.starTag(g) ? false : this.argOwner(g, ENSURE) || undefined;
    if (g.env === "minipage" || g.env === "tikzpicture") return false;
    return MATH_ENV.test(g.env) && this.getS("m:" + g.env) === undefined ? true : undefined;
  };
  // (at the very start of a cell or a row TeX expands what comes before it puts the formula in, looking for \omit: \ifmmode is
  //  false there, until something that doesn't expand, a protected command among it, or one with an optional argument (cellIn))
  M.cellStart = function () {
    const g = this.groups.at(-1), sub = g?.kind === "brace" && this.argOwner(g, SUBSTACK), lines = /^multline\*?$/.test(g?.env), first = !lines && g?.kind === "cell" || sub;
    if (!first && !lines) return false;
    let i = this.ev.length - 1; const skip = () => { while (i >= 0 && (this.ev[i] === SPACE_TOK || /pos$/.test(this.ev[i]?.k))) i--; };
    skip(); if (this.cellIn?.g === g && this.cellIn.n > i) return false;
    const e = this.ev[i];
    if (typeof e === "number" && (isCs(e) ? RULES.test(nameOf(this, e)) : catOf(e) === CAT.ALIGN)) return true;
    if (typeof e === "number" && /^(cr|crcr|tabularnewline)$/.test(nameOf(this, e))) return true;
    // (after \\, its * and its [2pt])
    let k = i; if (this.ev[k] === RB) { while (k > 0 && this.ev[k] !== LB) k--; k--; } if (this.ev[k] === other("*")) k--;
    if (typeof this.ev[k] === "number" && nameOf(this, this.ev[k]) === "\\") return true;
    if (!first) return false;
    // (the first cell: nothing but the environment's own arguments before it)
    if (sub) return this.ev[i]?.k === "o";
    let args = { alignat: 1, xalignat: 1, alignedat: 1, array: 1, subarray: 1 }[g.env.replace(/\*$/, "")] ?? 0;
    i = g.at; const to = this.ev.length, pass = () => { while (i < to && (this.ev[i] === SPACE_TOK || /pos$/.test(this.ev[i]?.k))) i++; };
    pass(); if (this.ev[i] === LB && /^(array|aligned(at)?|gathered|multlined|.*matrix\*)$/.test(g.env)) { while (i < to && this.ev[i] !== RB) i++; i++; pass(); }
    for (; args-- && i < to; pass()) if (this.ev[i]?.k === "o") { let d = 0; do { const x = this.ev[i++]; d += x?.k === "o" ? 1 : x?.k === "c" ? -1 : 0; } while (i < to && d); }
    return i >= to;
  };
  M.inCell = function () { this.cellIn = { g: this.groups.at(-1), n: this.ev.length }; };
  for (const f of ["callMacro", "callLMacro"]) { const call = M[f]; M[f] = function (cs, m) { if (m.prot || m.robust || m.dflt != null) this.inCell(); return call.call(this, cs, m); }; }
  const fin = M.finishAssignment; M.finishAssignment = function () { this.inCell(); return fin.call(this); };
  // (what \linewidth and \textwidth are to each other: the columns, by \twocolumn and \onecolumn too, and whether the text sets one)
  const put = M.put; M.put = function (t) {
    const n = isCs(t) && this.inBody ? this.intern.name(t) : "";
    if (/^(one|two)column$/.test(n)) this.setS("sb:cols", n, true);
    else if (/^((line|text|column)width|hsize)$/.test(n)) {
      let i = this.ev.length - 1; const back = () => { while (i >= 0 && (this.ev[i] === SPACE_TOK || /pos$/.test(this.ev[i]?.k))) i--; return this.ev[i]; };
      let e = back(); if (e?.k === "o") { i--; e = back(); if (!/^(setlength|addtolength|setto(width|height|depth))$/.test(nameOf(this, e ?? null))) e = 0; }
      if (e !== 0 && (typeof e !== "number" || isCs(e) || catOf(e) !== CAT.OTHER)) this.setS("sb:wset", 1, true);
    }
    return put.call(this, t);
  };
  M.oneWidth = function () { return !this.getS("sb:wset") && !this.groups.some((g) => g.kind === "brace" && this.argOwner(g, TEXT)) && classFlag(this, "@twocolumn") === false && !this.getS("opt:cls")?.data.some((o) => this.toks2str(o).trim() === "twocolumn"); };
  const nc = M.newCounter; M.newCounter = function (name, w) { if (name === "chapter" && this.getS("sb:cls")) this.setS("sb:ownch", 1, true); return nc.call(this, name, w); };
  // (\tag*{...}: the star is no argument)
  M.starTag = function (g) { const { e, i, n } = this.argsBefore(g); return e === other("*") && !n && nameOf(this, this.ev[i - 1] ?? null) === "tag"; };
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
  for (const [n, k] of TEXT) if (!k && !/^([hv]|reflect)box$|stack|cell|head/.test(n)) P.mathToks.set(P.csTok(n), "text");
  P.xprim("ifmmode", function () { this.condResult(this.inMath() && !this.cellStart()); }, true);
  P.prim("protect", function () { this.inCell(); });
  // \ensuremath: in a formula, its argument alone, in braces where it is a command's; in text, a formula (the spaces: no
  // $$ with a $ of the argument's). Half typed, no } before the paragraph's end: as it stands, for the renderer
  P.prim("ensuremath", function (t) {
    this.inCell();
    let a; try { a = this.readArgShortRaw(); } catch (e) { if (e.text === undefined) throw e; this.put(t); this.pushList(this.tokenizeString(e.text)); return; }
    if (!this.inMath()) { this.pushList([MATH, SPACE_TOK, ...a, SPACE_TOK, MATH]); return; }
    let s = this.ev.slice(-99).map((e) => (e.k ? { o: "{", c: "}" }[e.k] ?? "" : this.toks2str([e]))).join("");
    for (let w; w !== s; ) { w = s; s = s.replace(/\{[^{}]*\}/g, "0"); }
    this.pushList(ARG_DUE.test(s) ? [B, ...a, E] : a);
  });
}

export function install(M) {
  mathMode(M);
  // (its option, [lang=...] or [locale=...]: the languages whose letters have other cases)
  M.changeCase = function (up) {
    const lang = /\b(?:lang|locale)\s*=\s*(tr|az|lt)\b/.exec(this.toks2str(this.readOptRaw() ?? []))?.[1];
    const l = expandedText(this, this.readArgRaw()), out = [];
    for (let i = 0, math = null; i < l.length; i++) {
      const t = l[i], n = nameOf(this, t);
      if (n === "(") math = ")"; else if (n !== null && n === math) math = null;
      if (!isCs(t) && catOf(t) === CAT.MATH) math = math === "$" ? null : math ?? "$";
      if (math) { out.push(t); continue; }
      if (n === null) { out.push(...caseOf(t, up, true, lang)); continue; }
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
  M.alone = function (l, f) { const s = this.stack, c = this.cut; this.stack = [{ kind: "list", toks: l, i: 0 }]; try { return f(); } finally { this.stack = s; this.cut = c; } };
  // (an argument; `cut` when the document ends inside it or before it, half typed: then nothing of it is dropped)
  M.argCut = function () {
    const t = this.skipSpacesRaw(); if (t === null || t === E) { if (t) this.back(t); this.cut = true; return []; }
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
    const unknown = (l) => unknownIn(this, l);
    const int = () => { const t = this.numeric(() => this.skipSpacesX()); if (t === null) return 0; if (unknown([t])) { this.readArgRaw(); return 0; } this.back(t); return this.scanInt(); };
    const one = (d) => {
      const t = this.skipSpacesRaw(), n = nameOf(this, t);
      if (t === null || d > 100) return false;
      if (isB(t)) { const g = this.readGroupRaw(); return this.alone(g, () => all(d + 1)); }
      if (is(t, /^(not|NOT)$/)) return !one(d + 1);
      if (n === "(") { const v = all(d + 1), c = this.skipSpacesRaw(); if (!is(c, /^\)$/) && c !== null) this.back(c); return v; }
      if (n === "equal") { const a = withValue(this, this.readArgRaw()), b = withValue(this, this.readArgRaw()); return !unknown([...a, ...b]) && same(a, b); }
      if (n === "isundefined") { const x = trim(this.readArgRaw())[0]; return x !== undefined && isCs(x) && !defined(this, x) && !/^(equal|isodd|isundefined|lengthtest|boolean)$/.test(nameOf(this, x)); }
      if (n === "boolean") return isTrue(this, this.nameArg());
      if (n === "isodd") { 
        // (ifthen's reads digits, a - before them, off the expanded text: a \value is its digits there, a register, +3 or '3 is even)
        const l = withValue(this, this.readArgRaw());
        return !unknown(l) && (+/^[\s{]*-?(\d+)/.exec(this.toks2str(l))?.[1].slice(-1) & 1) === 1;
      }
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
  // (id: this run of the loop, its own count: another, or the same loop run again, begins afresh. A loop's end isn't always
  //  seen, so only the latest are kept)
  M.stuck = function (name, id) {
    const all = this.passes ??= new Map(), now = this.stateKey(), was = all.get(id), k = was?.[0] === now ? was[1] + 1 : 0;
    all.delete(id); if (k > 1) { this.said(name); return true; }
    all.set(id, [now, k]); if (all.size > 4096) all.delete(all.keys().next().value);
    return false;
  };
  M.loopId = function () { this.loops = (this.loops ?? 0) + 1; return [B, ...this.str2toks(String(this.loops)), E]; };
  M.whilePass = function (id, t, body) {
    // (a test that can't be decided here, said: once, not for ever)
    const v = this.ifthenTest(t); if (this.undecided) this.pushList(body);
    else if (v && !this.stuck("whiledo", this.toks2str(id))) this.pushList([...body, this.csTok("sb@while"), ...id, B, ...t, E, B, ...body, E]);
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
      const cs = this.nextRaw(), n = nameOf(this, cs); if (n === null || n === "par") { if (cs !== null) this.back(cs); return; }
      const id = nm + "@" + n, again = +(this.getS("sb:reg:" + id) ?? 0);   // (made again: another register, as \let\a\n keeps the first)
      this.setS("sb:reg:" + id, String(again + 1), true); this.setS("m:" + n, meaning(type, { n: again ? id + "@" + again : id }), true);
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
        // (no \repeat, half typed: the body as it stands, once, or what follows its paragraph, which an unfinished \if... would take)
        if (t === null || (isE(t) && d === 0)) { const p = body.findIndex((x) => nameOf(this, x) === "par"); this.said("loop"); if (t !== null) body.push(t); this.pushList(p < 0 ? body : body.slice(p)); return; }
        if (isB(t)) d++; else if (isE(t)) d--; else if (d === 0 && n === "repeat") break;
        else if (d === 0 && /^if(num|dim|odd)$/.test(n)) test = body.length;
        body.push(t); this.charge(1);
      }
      // (a number or a length this machine doesn't have would keep it going for ever: once, and said)
      const x = test < 0 ? undefined : body.slice(test + 1).find((t) => t !== SPACE_TOK), fi = this.csTok("fi");
      if (x !== undefined && isCs(x) && this.numeric(() => this.mean(x)) === undefined) { this.said("loop"); this.pushList([...body, fi]); return; }
      this.setS("m:sb@iterate", macro([...body, this.csTok("sb@again"), ...this.loopId(), fi]), false);
      this.pushList([this.csTok("sb@iterate")]);
    });
    P.prim("sb@while", function () { const id = this.readArgRaw(), t = this.readArgRaw(); this.whilePass([B, ...id, E], t, this.readArgRaw()); });
    P.prim("sb@again", function () { const id = this.readArgString(), fi = this.nextRaw(); this.pushList(this.stuck("loop", "{" + id + "}") ? [fi] : [fi, this.csTok("sb@iterate")]); });
    for (const [nm, up] of [["uppercase", true], ["lowercase", false]]) P.prim(nm, function () {
      // (what is before the brace is expanded, \uppercase\expandafter{\x})
      const b = this.skipSpacesX(); if (b === null) return; this.back(b);
      this.pushList(this.readArgRaw().flatMap((t) => caseOf(t, up, false)));
    });
    for (const [nm, up] of [["MakeUppercase", true], ["MakeLowercase", false]]) P.prim(nm, function () { this.changeCase(up); });
  };
}

// (the class's own flags, \boolean{@twocolumn}: its options', as pdflatex has them; undefined for one the class doesn't have, or
//  a class not listed. KOMA's and memoir's last option counts, elsewhere twocolumn, twoside, notitlepage and openany do)
const classFlag = (m, n) => {
  const cls = m.getS("sb:cls") ?? "", koma = /^scr(artcl|reprt|book)$/.test(cls), book = /^(book|amsbook|scrbook|memoir)$/.test(cls), last = koma || cls === "memoir";
  const o = (m.getS("opt:cls")?.data ?? []).map((x) => {
    const s = m.toks2str(x).trim(), [, k, v] = koma && /^(\w+)\s*=\s*(\w+)$/.exec(s) || [];
    return !k ? s : k === "open" ? (v === "any" ? "openany" : "openright") : /^(false|off|no)$/.test(v) ? { twoside: "oneside", twocolumn: "onecolumn", titlepage: "notitlepage" }[k] : /^(two|titlep)/.test(k) ? k : "";
  });
  const pick = (on, off, dflt, wins) => { const a = o.lastIndexOf(on), b = o.lastIndexOf(off); return a < 0 && b < 0 ? dflt : last ? a > b : wins === off ? b < 0 : a >= 0; };
  if (!koma && !/^(article|report|book|ams(art|book|proc)|memoir|letter|IEEEtran|revtex4-[12]|exam|beamer)$/.test(cls)) return undefined;
  if (n === "@twocolumn") return m.getS("sb:cols") ? m.getS("sb:cols") === "twocolumn" : !/^(letter|revtex|beamer)/.test(cls) && pick("twocolumn", "onecolumn", cls === "IEEEtran");
  if (n === "@twoside") return cls !== "letter" && pick("twoside", "oneside", book || /^ams/.test(cls));
  if (n === "@titlepage" && !/^(letter|revtex|beamer|memoir)/.test(cls)) return cls !== "IEEEtran" && pick("titlepage", "notitlepage", /^(report|book|scrreprt|scrbook)$/.test(cls), "notitlepage");
  if (n === "@openright" && (book || /rep/.test(cls))) return pick("openright", "openany", book, "openany");
};
const isTrue = (m, n) => {
  if (n === "mmode") return m.inMath();
  if (m.getS("m:if" + n) !== undefined) return m.sameMeaning(m.csTok("if" + n), m.csTok("iftrue"));
  return classFlag(m, n) ?? !!m.said("if" + n);
};
const newFlag = function () { const n = this.nameArg(); if (this.getS("m:if" + n) === undefined) this.pushList([this.csTok("newif"), this.csTok("if" + n), ...(classFlag(this, n) ? [this.csTok(n + "true")] : [])]); };
const tests = {
  ifthenelse() { this.cut = false; const t = this.argCut(); if (this.cut) { this.pushList(t); return; } this.choose(this.ifthenTest(t)); },
  whiledo() {
    this.cut = false; const t = this.argCut(), body = this.argCut(); if (this.cut) { this.pushList([...t, ...body]); return; }
    this.whilePass(this.loopId(), t, body);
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
const cond = (name, f, x = true) => { const g = function () {
  // (its arguments read by argCut: cut off by the document's end, half typed, they are its text)
  const took = [], own = Object.hasOwn(this, "readArgRaw") ? this.readArgRaw : null; let v;
  this.cut = false; this.readArgRaw = () => { const a = this.argCut(); took.push(...a); return a; };
  try { v = f.call(this); } finally { if (own) this.readArgRaw = own; else delete this.readArgRaw; }
  if (this.cut) this.pushList(took); else this.choose(v);
}; if (x) xp(name, g); else eto[name] = g; };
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
cond("ifstrequal", function () { const a = this.readArgRaw(); return same(a, this.readArgRaw()); }, false);   // (robust, as \ifdefstring: \edef expands its arguments and keeps it)
cond("ifstrempty", function () { return !this.readArgRaw().length; });
cond("ifblank", function () { return !trim(this.readArgRaw()).length; });
cond("notblank", function () { return !!trim(this.readArgRaw()).length; });
// (a name's meaning: the machine's, {} for one only the renderer knows, undefined)
const has = (m, t) => (t !== undefined && isEmpty(m, t) ? macro([]) : defined(m, t) ? m.mean(t) ?? {} : undefined);
const argMeaning = (m) => has(m, trim(m.readArgRaw())[0]), csMeaning = (m) => has(m, m.csTok(m.nameArg()));
const relax = (x) => x?.type === "prim" && x.name === "relax";
for (const [p, get] of [["ifdef", argMeaning], ["ifcs", csMeaning]]) {
  const q = p === "ifdef" ? "ifdef" : "ifcs", none = (x) => x === undefined || (p === "ifcs" && relax(x));
  if (p === "ifdef") { cond("ifdef", function () { return !none(get(this)); }); cond("ifundef", function () { const x = get(this); return x === undefined || relax(x); }); }
  else { cond("ifcsdef", function () { return get(this) !== undefined; }); cond("ifcsundef", function () { return none(get(this)); }); }
  cond(q + "empty", function () { return plainBody(get(this))?.length === 0; });
  cond(q + "void", function () { const x = get(this); return x === undefined || relax(x) || plainBody(x)?.length === 0; });
  cond(q + "string", function () { const x = get(this), s = this.toks2str(this.readArgRaw()); return /^l?macro$/.test(x?.type) && x.dflt == null && !x.body.some((t) => !isCs(t) && catOf(t) === PMARK) && this.toks2str(x.body) === s; }, false);
}
// (a number, or an expression as \numexpr reads it: engine/lists.mjs's)
const num = (m) => { const l = withValue(m, m.readArgRaw()); return unknownIn(m, l) ? 0 : m.alone(l.some((t) => !isCs(t) && /[-+*/(]/.test(String.fromCodePoint(codeOf(t)))) ? [m.csTok("numexpr"), ...l, m.csTok("relax")] : l, () => m.scanInt()); };
cond("ifnumcomp", function () { const a = num(this), r = this.toks2str(expanded(this, this.readArgRaw())).trim(), b = num(this); return r === "<" ? a < b : r === ">" ? a > b : a === b; });
for (const [n, f] of [["equal", (a, b) => a === b], ["greater", (a, b) => a > b], ["less", (a, b) => a < b]]) cond("ifnum" + n, function () { const a = num(this); return f(a, num(this)); });
cond("ifnumodd", function () { return (num(this) & 1) === 1; });
for (const [n, front, global] of [["appto", false, false], ["gappto", false, true], ["preto", true, false], ["gpreto", true, true]]) for (const cs of [false, true]) eto[(cs ? "cs" : "") + n] = function () {
  const nm = cs ? this.nameArg() : nameOf(this, trim(this.readArgRaw())[0] ?? null), a = this.readArgRaw(); if (nm === null) return;
  const m = this.getS("m:" + nm), old = m && !relax(m) ? m.body ?? [] : [];
  this.setS("m:" + nm, m?.body ? meaning(m.type, { ...m, body: front ? [...a, ...old] : [...old, ...a] }) : macro(a), global);
};
xp("csuse", function () { const t = this.csTok(this.nameArg()); if (defined(this, t)) this.back(t); });
for (const [n, d] of [["csdef", "def"], ["csgdef", "gdef"], ["csedef", "edef"], ["csxdef", "xdef"]]) eto[n] = function () { this.pushList([this.csTok(d), this.csTok(this.nameArg())]); };
// (protected: \edef keeps the name)
for (const [n, d] of [["newrobustcmd", "newcommand"], ["renewrobustcmd", "renewcommand"], ["providerobustcmd", "providecommand"]]) eto[n] = function (t) {
  const star = this.skipSpacesRaw(); if (star !== other("*") && star !== null) this.back(star);
  const cs = this.csArg(); if (cs === null || nameOf(this, cs) === "par") { if (cs !== null) this.back(cs); return; }
  const k = "m:" + this.intern.name(cs), was = this.getS(k); this.back(cs); this.mean(this.csTok(d)).fn.call(this, t);
  const m = this.getS(k); if (m !== was && m?.type === "lmacro") this.setS(k, meaning("lmacro", { ...m, prot: true }), false);
};
// (a comma list's items, spaces before each and the braces around one dropped, an empty one skipped; each given to the command)
const bare = (m, x) => (x.length && isB(x[0]) ? m.alone(x, () => { const g = m.readArgRaw(); return m.nextRaw() === null ? g : x; }) : x);
const items = (l) => { const out = [[]]; let d = 0; for (const t of l) { if (isB(t)) d++; else if (isE(t)) d--; if (!d && t === other(",")) out.push([]); else out.at(-1).push(t); } return out.map((x) => { let a = 0; while (x[a] === SPACE_TOK) a++; return x.slice(a); }).filter((x) => x.length); };
// (\listbreak drops what is left of the innermost list)
const list = (m, head) => m.pushList([...items(m.readArgRaw()).flatMap((x) => [...head, B, ...bare(m, x), E]), m.csTok("sb@listend")]);
eto.forcsvlist = function () { list(this, this.readArgRaw()); };
eto.docsvlist = function () { list(this, [this.csTok("do")]); };
eto["sb@listend"] = function () {};
eto.listbreak = function () {
  const end = this.csTok("sb@listend"); if (!this.stack.some((f) => f.kind === "list" && f.toks.indexOf(end, f.i) >= 0)) return;
  for (let t; (t = this.nextRaw()) !== null && t !== end;) this.charge(1);
};
packageCommands({ packages: ["etoolbox"], commands: eto });
