// Packages for lists and counters, a lazy chunk (dist/sagebrush-latex-lists.js): enumitem's options on a list (label=,
// ref=, start=, resume, series=, short labels), its \setlist and \newlist, the enumerate package's (and beamer's)
// \begin{enumerate}[(a)], and calc's expressions in \setcounter. The main group asks for it when a document needs it
// (render.mjs needLists; pipeline.mjs declaresLists preloads it); the CLI and the tests install it at once. Each rule was
// fitted to TeX Live's output (enumitem is MIT, enumerate and calc LPPL: documentation and output only).
export function install(R, M, CMDS, { labelFill, CAT, mkChar, isCs, meaning, TAG_MARK, SEC_LEVEL, CAPS, ARABIC_PART }) {
  // ---- enumitem's key=value options. A part without "=" counts only if it is one of enumitem's own keys (nosep, wide,
  //  ...), or, first, with [shortlabels], a short label; otherwise (a beamer overlay) the argument isn't enumitem's: null
  const FLAGS = new Set(["nosep", "noitemsep", "nolistsep", "wide", "first", "first*", "before", "after"]);
  const splitTop = (s) => {
    const out = []; let d = 0, cur = "";
    for (const ch of s) { if (ch === "{") d++; else if (ch === "}") d--; if (ch === "," && d === 0) { out.push(cur); cur = ""; } else cur += ch; }
    out.push(cur);
    return out;
  };
  // (a short label's A, a, I, i and 1, outside braces and commands, the item's number; last, the enumerate package's:
  //  each prints what the last of them does, which is the reference's number too)
  const FORM = { A: "\\Alph*", a: "\\alph*", I: "\\Roman*", i: "\\roman*", 1: "\\arabic*" };
  const short = (s, last) => {
    const at = []; let d = 0;
    for (const m of s.matchAll(/\\[A-Za-z]+|\\.|[{}AaIi1]/g)) { if (m[0] === "{") d++; else if (m[0] === "}") d--; else if (!d && FORM[m[0]]) at.push(m); }
    const one = last && at.length ? FORM[at.at(-1)[0]] : null;
    let out = "", p = 0;
    for (const m of at) { out += s.slice(p, m.index) + (one ?? FORM[m[0]]); p = m.index + 1; }
    return { label: out + s.slice(p), one };
  };
  const options = (s, shorts) => {
    const o = {};
    for (const [k, part] of splitTop(s).entries()) {
      const m = /^\s*([A-Za-z]+\*?)\s*(?:=([\s\S]*))?$/.exec(part);
      // (a start= before a plain resume gives way to it, if there is a list to go on from: start0)
      if (m && /^resume\*?$/.test(m[1])) { o.res = m[1]; o.of = (m[2] ?? "").trim().replace(/^\{|\}$/g, ""); if (m[1] === "resume") { o.start0 = o.start; delete o.start; } continue; }
      if (!m || (m[2] === undefined && !FLAGS.has(m[1]))) { if (part.trim() === "") continue; if (k || !shorts) return null; o.label = short(part.trim(), false).label; continue; }
      if (m[2] === undefined) continue;
      let v = m[2].trim();
      if (v.startsWith("{") && v.endsWith("}")) v = v.slice(1, -1);
      o[m[1]] = v;
    }
    return o;
  };
  // (options over others: a label of its own is its reference too, whatever ref= the ones below gave)
  const over = (a, b) => {
    const o = { ...a, ...b }, own = b.label ?? b["label*"];
    if (own !== undefined && b.ref === undefined) delete o.ref;
    if (b.label !== undefined && b["label*"] === undefined) delete o["label*"]; else if (b["label*"] !== undefined) delete o.label;
    if (b.res === "resume" && b.start === undefined) { o.start0 = b.start0 ?? o.start; delete o.start; }
    return o;
  };
  // a template with the item's own number, and the other counters it names, filled in now: \theenumi is what a reference
  //  to that level gives, \thesection the section's number
  R.listFill = function (t, X) {
    return labelFill(t, X.n).replace(/\\the([A-Za-z]+) ?/g, (m, c) => {
      // (an enclosing list's only: a format that names its own list, or one in it, goes round)
      const N = this.newOf(c); if (N) return N === X ? String(X.n) : N.ref ? N.ref() : this.theOf(N);
      const k = ["enumi", "enumii", "enumiii", "enumiv"].indexOf(c), Y = this.lists.filter((x) => x.fam === "enum")[k];
      return k >= 0 ? (!Y ? "0" : this.lists.indexOf(Y) >= this.lists.indexOf(X) ? String(Y.n) : Y.ref ? Y.ref() : this.theOf(Y)) : this.evalFmt("the" + c, {}, true) ?? m;
    }).replace(/\\(arabic|alph|Alph|roman|Roman) *\{([A-Za-z]+)\}/g, (m, f, c) => { const v = this.newOf(c)?.n ?? this.ctrVal(c); return v === undefined ? m : labelFill("\\" + f + "*", v); });
  };
  // (the \newlist list a counter is of, hypi the outermost hyp's)
  R.newOf = function (c) {
    const m = /^(.+?)(iv|i{1,3})$/.exec(c);
    return m && this.newLists?.has(m[1]) ? this.lists.filter((x) => x.env === m[1])[{ i: 0, ii: 1, iii: 2, iv: 3 }[m[2]]] : undefined;
  };
  // the options for the list X just begun, s its own ([..], or null): what \setlist gives, for all lists, for its level
  //  among them all, for its kind, and for its level of that kind, each over the one before, then its own. read: s was
  //  options; X.label and X.ref: its items' label and the text a reference gives, alone or (the enumerate package's)
  //  after the enclosing levels'
  R.listOpts = function (X, s) {
    const at = this.listSt, set = at.set ?? {}, em = this.loaded("pkg", "enumitem"), mini = !em && (this.loaded("pkg", "enumerate") || this.cls === "beamer");
    let own = {}, read = false;
    if (s !== null && mini && X.kind === "enum") { const { label, one } = short(s, true); own = { label }; read = true; X.ref = one ?? "\\arabic*"; X.within = this.cls !== "beamer"; }
    else if (s !== null) { const o = options(s, em && this.loads.has("opt:shortlabels")); if (o) { own = o; read = true; } }
    // (resume: on from the last such list ended in this group, or from the series named, at the same depth; resume* with
    //  its options too)
    let eo = {};
    for (const k of ["", String(this.lists.length), X.env, X.env + "," + X.depth]) if (Object.hasOwn(set, k)) eo = over(eo, set[k]);
    const all = own.res === "resume*", res = own.res ?? eo.res, of = own.res ? own.of : eo.of;
    const from = X.kind === "enum" && res ? (of ? this.series.get(of) : at.last?.[X.fam]) : null;
    if (from && all) { eo = over(eo, from.opts ?? {}); delete eo.start; }
    eo = over(eo, own);
    if (from && from.fam === X.fam && from.depth === X.depth) X.n = from.n;
    const st = eo.start ?? (from ? "" : eo.start0 ?? "");
    if (X.kind === "enum" && /^\s*-?\d+\s*$/.test(st)) X.n = parseInt(st, 10) - 1;
    // (label*: the enclosing list's label first)
    const up = eo["label*"] === undefined ? null : this.lists.filter((x) => x.kind === "enum").at(-2), tpl = eo.label ?? eo["label*"];
    const upText = () => (!up ? "" : up.label ? up.label() : up.depth === 2 ? "(" + this.theOf(up) + ")" : this.theOf(up) + ".");
    if (tpl !== undefined) X.label = () => upText() + this.listFill(tpl, X);
    const ref = X.ref ?? eo.ref;
    X.ref = ref !== undefined ? () => this.listFill(ref, X) : X.label;
    X.end = { own, all, of, from };
    return read;
  };
  // the list X ended: what a later resume reads (the options of a resume* are still those of the list it resumed)
  R.listEnd = function (X) {
    if (X.kind !== "enum" || !X.end) return;
    const { own, all, of, from } = X.end, { res, of: _, series, ...opts } = own, end = { n: X.n, depth: X.depth, fam: X.fam }, last = this.listSt.last;
    this.listSt = { ...this.listSt, last: { ...last, [X.fam]: { ...end, opts: all ? last?.[X.fam]?.opts : opts } } };
    if (of) this.series.set(of, { ...end, opts: from?.opts });
    if (series && !res) this.series.set(series, { ...end, opts });
  };
  // \setlist[names,levels]{options}, local to its group; each gives its lists' options anew
  const setlist = (names) => function (nodes, i) {
    const [o, j] = this.opt(nodes, i), [a, j2] = this.arg(nodes, j), eo = options(this.str(a), this.loads.has("opt:shortlabels"));
    if (!eo || !this.loaded("pkg", "enumitem")) return j2;
    const ks = [...names, ...(o ? this.str(o).split(",") : [])].map((x) => x.trim()).filter(Boolean), lv = ks.filter((k) => /^\d+$/.test(k)), nm = ks.filter((k) => !/^\d+$/.test(k));
    const set = { ...this.listSt.set };
    for (const k of !ks.length ? [""] : !nm.length ? lv : !lv.length ? nm : nm.flatMap((n) => lv.map((l) => n + "," + +l))) set[k] = eo;
    this.listSt = { ...this.listSt, set };
    return j2;
  };
  Object.assign(CMDS, { setlist: setlist([]), setenumerate: setlist(["enumerate"]), setitemize: setlist(["itemize"]), setdescription: setlist(["description"]) });
  // \newlist{name}{type}{depth}: a list of that type, its counters its own
  CMDS.newlist = function (nodes, i) {
    const [a, j] = this.arg(nodes, i), [b, j2] = this.arg(nodes, j), [, j3] = this.arg(nodes, j2), t = this.str(b).trim().replace(/\*$/, "");
    if (this.loaded("pkg", "enumitem") && ["enumerate", "itemize", "description"].includes(t)) (this.newLists ??= new Map()).set(this.str(a).trim(), t);
    return j3;
  };
  // ---- the calc package's integer expressions, \setcounter{n}{(\value{m}+1)*2}, read from the next argument: + - * /,
  //  parentheses, \maxof and \minof, and * or / by \real{x} or \ratio{len}{len}, whose factor TeX keeps in 65536ths;
  //  each division and factor cut to a whole number, as pdflatex does; what is left over, a mistake, is dropped
  M.calcInt = function (d = 0) {
    const end = this.csTok("sb@calcend"), NAME = (t) => (t !== null && isCs(t) ? this.intern.name(t) : ""), cut = (v) => Math.max(-2147483647, Math.min(2147483647, Math.trunc(v) || 0));
    const is = (t, ch) => t === mkChar(CAT.OTHER, ch.charCodeAt(0));
    const len = () => { const m = /^\s*([+-]?\d*\.?\d+)\s*([a-z]{2})\s*$/.exec(this.toks2str(this.readArgRaw())), u = m && { pt: 1, bp: 1.00375, in: 72.27, cm: 28.45274, mm: 2.845274, pc: 12, sp: 1 / 65536 }[m[2]]; return u ? m[1] * u : 0; };
    const one = (k) => {
      const t = this.skipSpacesX(), n = NAME(t);
      if (is(t, "(") && k < 100) { const v = sum(k + 1), c = this.skipSpacesX(); if (c !== null && !is(c, ")")) this.back(c); return v; }
      if ((n === "maxof" || n === "minof") && k < 100) { const a = this.calcInt(k + 1), b = this.calcInt(k + 1); return n === "maxof" ? Math.max(a, b) : Math.min(a, b); }
      if (t !== null) this.back(t);
      return this.scanInt();
    };
    const product = (k) => {
      for (let v = one(k); ;) {
        const op = this.skipSpacesX(), by = is(op, "/");
        if (!by && !is(op, "*")) { if (op !== null) this.back(op); return v; }
        const t = this.skipSpacesX(), n = NAME(t);
        let q;
        if (n === "real") q = Math.round(parseFloat(this.readArgString()) * 65536) / 65536;
        else if (n === "ratio") { const a = len(); q = Math.trunc((a / len()) * 65536 + 1e-6) / 65536; }
        else { if (t !== null) this.back(t); q = one(k); }
        if (q || !by) v = cut(by ? v / q : v * q);
      }
    };
    const sum = (k) => {
      for (let v = product(k); ;) {
        const op = this.skipSpacesX(), minus = is(op, "-");
        if (!minus && !is(op, "+")) { if (op !== null) this.back(op); return v; }
        v = cut(minus ? v - product(k) : v + product(k));
      }
    };
    this.pushList(this.readArgRaw().concat([end]));
    const was = this.inCalc; this.inCalc = true;
    let v; try { v = this.numeric(() => sum(d)); } finally { this.inCalc = was; }
    for (let t = this.nextRaw(); t !== null && t !== end;) t = this.nextRaw();
    if (this.valLeft) { this.pushList(this.valLeft); this.valLeft = null; }
    return v;
  };
  // ---- a number in the document's own format (\renewcommand\thesection{\Roman{section}}), its \ref's text
  // (note: a note's mark, null too for a number LaTeX's format has no letter or symbol for, where LaTeX stops; 0 is none)
  R.fillFmt = function (name, vals = {}, note = false) {
    // (LaTeX's own; after \appendix, \thesection (a book's \thechapter) is \Alph, as \appendix sets it)
    const book = this.book, ap = this.appendix && this.cls !== "beamer", R = { part: ARABIC_PART.test(this.cls) ? "\\arabic{part}" : "\\Roman{part}", parentequation: "\\arabic{parentequation}", mpfootnote: "\\alph{mpfootnote}", sbch: this.ctr.chapter > 0 ? "\\thechapter." : "", chapter: book && ap ? "\\Alph{chapter}" : "\\arabic{chapter}", section: !this.secTop() ? "\\thechapter.\\arabic{section}" : ap && !book ? "\\Alph{section}" : "\\arabic{section}", subsection: (this.cls === "beamer" ? "" : "\\thesection.") + "\\arabic{subsection}",
      subsubsection: "\\thesubsection.\\arabic{subsubsection}", paragraph: "\\thesubsubsection.\\arabic{paragraph}", subparagraph: "\\theparagraph.\\arabic{subparagraph}",
      enumi: "\\arabic{enumi}", enumii: "\\alph{enumii}", enumiii: "\\roman{enumiii}", enumiv: "\\Alph{enumiv}" };
    if (this.cls === "beamer") for (const k of ["subsubsection", "enumii", "enumiii"]) R[k] = "\\arabic{" + k + "}";
    const L = { i: "\\theenumi.", ii: "(\\theenumii)", iii: "\\theenumiii.", iv: "\\theenumiv." };
    // (null, a format given back to LaTeX's own or one this can't read: LaTeX's own)
    // (a theorem's: its number within another's, or the one it shares)
    const thm = (k) => { const t = Object.hasOwn(this.thms, k) ? this.thms[k] : null; return t && (t.shared ? "\\the" + t.shared + " " : (t.within ? "\\the" + t.within + "." : "") + "\\arabic{" + k + "}"); };
    // (\@arabic\c@equation and \number\c@equation as \arabic{equation})
    const own = (s) => s.replace(/\\(?:@(arabic|roman|Roman|alph|Alph|fnsymbol)|number|the) *\\c@([\w@]+) ?/g, (m, f, c) => "\\" + (f || "arabic") + "{" + c + "}")
      // (and a number an \edef kept, \thethm as \saved$'$: a theorem stated again)
      .replace(/\\sb@snap *\{(\d+)\}/g, (m, id) => this.snaps?.get(id) ?? "");
    // (an equation's or a float's: what numPre begins it with, a heading's number; a heading's format that names it, asked
    //  for from there, goes round: none then)
    const flt = (c) => { if (this.inPre) return null; this.inPre = true; try { return this.numPre(c) + "\\arabic{" + c + "}"; } finally { this.inPre = false; } };
    const def = (k) => (Object.hasOwn(this.fmt, k) && this.fmt[k] !== null ? own(this.fmt[k]) : k.startsWith("labelenum") ? L[k.slice(9)] : Object.hasOwn(R, k.slice(3)) ? R[k.slice(3)] : /^the(equation|figure|table|footnote)$/.test(k) ? flt(k.slice(3)) : thm(k.slice(3)));
    // (a format naming itself, or two each other, grows without end, n copies n times a round; LaTeX stops with an error:
    //  past FMT_MAX characters, counted as each is put in, LaTeX's own number)
    const FMT_MAX = 2000;
    let s = def(name), bad = false;
    if (s == null || s.length > FMT_MAX) return null;
    for (let k = 0, len = s.length; k < 10 && !bad && /\\the[A-Za-z]/.test(s); k++) s = s.replace(/\\the([A-Za-z]+) ?/g, (m, c) => { const v = def("the" + c); if (bad || v == null || (len += v.length) > FMT_MAX) { bad = true; return ""; } return v; });
    if (bad) return null;
    s = s.replace(/\\(arabic|roman|Roman|alph|Alph|fnsymbol) *\{([^{}]*)\}/g, (m, f, c) => { c = c.trim(); const v = Object.hasOwn(vals, c) ? vals[c] : this.ctrVal(c); if (typeof v !== "number" || (note && f !== "arabic" && (/roman/i.test(f) ? v > 1e5 : v < 0 || v > (f === "fnsymbol" ? 9 : 26)))) { bad = true; return ""; } return labelFill("\\" + f + "*", v); });
    return bad ? null : s;
  };
  R.evalFmt = function (name, vals, tex = false) {
    let s = this.fillFmt(name, vals); if (s === null) return null;
    // (a \ref in it, \ref{a}$'$: that label's number, as in math)
    s = s.replace(/\\ref *\{([^{}]*)\}/g, (m, key) => this.mathRef({ cmd: "ref", key }).split(TAG_MARK).join(""));
    // (braces around plain text only group it)
    if (!/[\\$]/.test(s)) s = s.replace(/[{}]/g, "");
    const left = tex ? s.replace(/\$[^$]*\$/g, "").replace(/\\text(?:bf|it|rm|up|md|normal)(?![A-Za-z])|[{}]/g, "") : s;
    return s.length > 2000 || /[\\{}]/.test(left) ? null : s.trim().replace(/~/g, "\u00a0");
  };
  // ---- lines added to the contents and the lists of figures and tables, and captions outside a float
  Object.assign(CMDS, {
    captionof: function (nodes, i, ctx, flow) {
      const [star, j0] = this.star(nodes, i), [k, j1] = this.arg(nodes, j0), [o, j2] = this.opt(nodes, j1), [t, j3] = this.arg(nodes, o ? j2 : j1), save = this.floatKind, kind = this.str(k).trim();
      this.floatKind = Object.hasOwn(CAPS, kind) ? kind : "figure";
      this.caption({ star, kids: o ? [{ t: "s", cmd: "short", kids: o }, ...t] : t }, ctx, flow); this.floatKind = save; return j3;
    },
    // (the caption package's: the float goes on with the number before)
    ContinuedFloat: function (nodes, i) { const [star, j] = this.star(nodes, i); this.contd = !star; return j; },
    addcontentsline: function (nodes, i, ctx) {
      const [a, j] = this.arg(nodes, i), [b, j2] = this.arg(nodes, j), [t, j3] = this.arg(nodes, j2), lv = SEC_LEVEL[this.str(b).trim()];
      const to = this.str(a).trim(), lof = { lof: "figure", lot: "table" }[to], c = this.cites, m = new Map();
      // (its citations are the list's)
      this.citing([m], () => { if (!lof && (to !== "toc" || lv === undefined)) { this.citedIn(t); return; }
        const q = t.findIndex((x) => this.csName(x) === "numberline"), [nn, j4] = q < 0 ? [[], -1] : this.arg(t, q);
        const line = [this.str(nn).trim(), this.inline(t.slice(j4 + 1), ctx), this.lastSec ?? ""];
        if (lof) this.floatLine(lof, ...line); else this.tocAdd(lv, ...line);
      });
      if (m.size) ({ toc: c.toc, lof: c.figure, lot: c.table })[to]?.push([this.listLevel(this.str(b).trim()), m]);
      return j3;
    },
  });
  // ---- \numberwithin and \counterwithin: the counter's format
  M.formatWithin = function (f, c, p, off) {
    const n = "the" + c;
    if (this.counterReg(c) >= 0 || this.isFormat(n)) {
      const before = this.getS("m:" + n);
      const body = [...(off ? [] : [this.csTok("the" + p), mkChar(CAT.OTHER, 46)]), ...(f ?? [this.csTok("arabic")]), mkChar(CAT.BGROUP, 123), ...this.str2toks(c), mkChar(CAT.EGROUP, 125)];
      this.setS("m:" + n, meaning("macro", { pre: [], delims: [], body, long: false, prot: false }), true);
      this.markFormat(n, before);
    }
    this.resetWithin(c, p, off);
  };
  // ---- (amsmath's \theparentequation: the \theequation around the subequations, of the parent's number)
  M.parentFormat = function (m) {
    return (m && this.noArgs(m) ? this.toks2str(m.body) : "\\arabic{equation}").replace(/\\@(\w+) *\\c@([a-zA-Z]+)/g, "\\$1{$2}").replace(/(\\(?:arabic|[rR]oman|[aA]lph|fnsymbol) *\{ *)equation\b/g, "$1parentequation");
  };
  // ---- \setcounter's and \addtocounter's value where it isn't a number as written
  M.ctrValue = function (name, r, nm, raw, src) {
    const add = nm === "addtocounter";
    // (a value that is one counter's, \value{c}, \the\value{c}, \arabic{c} or \thec. A theorem's counter and an
    //  item's are the renderer's: such a value is passed by its name (from), and so is one kept from it,
    //  \setcounter{old}{\value{thm}})
    // (one such counter in a \numexpr's sum, \numexpr\value{thm}+1\relax: by its name, then the rest added)
    const q = /^\\numexpr *((?:\d+ *[-+] *)*)(\\(?:value|arabic) *\{[^{}\\]+\})((?: *[-+] *\d+)*) *(?:\\relax)?$/.exec(src), sum = q && !/- *$/.test(q[1]);
    const plus = sum ? (q[1] + "0" + q[3]).replace(/ /g, "").match(/[-+]?\d+/g).reduce((a, x) => a + +x, 0) : 0;
    const m = /^(?:\\the *)?\\value *\{ *([^{}\\]+?) *\}$|^\\arabic *\{ *([^{}\\]+?) *\}$|^\\the([A-Za-z]+)$/.exec(sum ? q[2] : src);
    let from = m && (m[1] ?? m[2] ?? m[3]);
    const fr = from ? this.counterReg(from) : -1, kept = from && (/^enumi{1,3}v?$/.test(from) || (this.owned(from) && (!m[3] || this.theText(from) === "\u0001arabic:@" + from + "\u0002")));
    if (m?.[3] && !kept && (fr >= 0 || this.getS("m:the" + from) !== undefined)) from = null;
    if (sum && !kept && fr >= 0) from = null;
    if (from && (kept || fr < 0)) {
      if (r >= 0) { this.mirror(name); this.setS("thc:" + name, "1", true); }
      this.mark({ k: "ctr", name, v: 0, from, add });
      if (plus) this.mark({ k: "ctr", name, v: plus, add: true });
      return null;
    }
    // (calc's: the value an expression, worked out by engine/lists.mjs, a lazy chunk; a renderer's own counter alone is
    //  passed by its name, above)
    if (!from && (this.loaded("pkg", "calc") || this.loaded("pkg", "mathtools"))) { this.pushList([mkChar(CAT.BGROUP, 123), ...raw, mkChar(CAT.EGROUP, 125)]); raw = this.str2toks(String(this.calcInt())); src = ""; }
    // (a value only LaTeX's arithmetic on a theorem's counter gives isn't read: said, and the numbering goes on as if it
    //  weren't set; -\value{c} and -\arabic{c} of a counter the machine has are read)
    const known = (s) => s.replace(/\\(?:value|arabic) *\{ *([^{}\\]+?) *\}/g, (m, c) => (this.counterReg(c) >= 0 && !this.owned(c) && !/^enum/.test(c) ? "" : m));
    if (!from && r < 0 && /\\(?:value|arabic|the)(?![A-Za-z])/.test(known(src))) { this.mark({ k: "own", kind: "command", name: nm }); return null; }
    return from ? this.str2toks(String(this.regGet(fr))) : raw;
  };
  // a format's text for the renderer, or null
  M.fmtText = function (d, name = "") {
    if (d?.type === "prim" && name.endsWith("footnote")) return "\\" + d.name + " ";   // (\let\thefootnote\relax: that command, the text)
    const plain = d && ((d.type === "macro" && !d.delims.length) || (d.type === "lmacro" && d.n === 0));
    // (a macro of the document's in it, one without arguments, read through: \newcommand{\prefix}{A})
    const own = (c) => { const m = this.isFormat(c) || this.counterReg(c.replace(/^the/, "")) >= 0 ? null : this.getS("m:" + c); return (m?.type === "macro" && !m.delims.length) || (m?.type === "lmacro" && m.n === 0) ? m.body : null; };
    let tpl = plain ? this.toks2str(d.body) : null;
    for (let k = 0, was = ""; tpl && k < 9 && tpl !== was && tpl.length < 2000; k++) { was = tpl; tpl = tpl.replace(/\\([A-Za-z@]+) ?/g, (m, c) => { const b = own(c); return b ? this.toks2str(b) : m; }); }
    // (the document's own counters in it, \thelecture.\arabic{equation}: counted by the renderer from here on)
    if (tpl) for (const m of tpl.matchAll(/\\the([A-Za-z]+)|\\c@([A-Za-z]+)|\{ *([^{}\\]+?) *\}/g)) this.mirror(m[1] ?? m[2] ?? m[3]);
    return tpl;
  };
  // ---- an itemize's own mark (\renewcommand\labelitemi{--}), one naming another level's read through; null: LaTeX's
  R.ownMark = function (t, d) {
    const R4 = ["i", "ii", "iii", "iv"], std = this.itemLbls ?? ["•", "–", "∗", "·"], own = (r) => this.fmt["labelitem" + r];
    for (let k = 0; k < 4; k++) t = t.replace(/\\labelitem(i{1,3}|iv)(?![A-Za-z]) ?/g, (m, r) => own(r) ?? std[R4.indexOf(r)]).slice(0, 2000);
    const h = this.labelHtml(t, false), left = /\\([A-Za-z]+)/.exec(this.labelHtml(t.replace(/\$[^$]*\$/g, ""), true));
    if (left) { this.problem("command", left[1]); return null; }
    return h;
  };
}
