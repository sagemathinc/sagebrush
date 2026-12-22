// Packages for lists and counters, a lazy chunk (dist/sagebrush-latex-lists.js): enumitem's options on a list (label=,
// ref=, start=, resume, series=, short labels), its \setlist and \newlist, the enumerate package's (and beamer's)
// \begin{enumerate}[(a)], and calc's expressions in \setcounter. The main group asks for it when a document needs it
// (render.mjs needLists; pipeline.mjs declaresLists preloads it); the CLI and the tests install it at once. Each rule was
// fitted to TeX Live's output (enumitem is MIT, enumerate and calc LPPL: documentation and output only).
export function install(R, M, CMDS, { labelFill, CAT, mkChar, isCs }) {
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
      // (a start= before a plain resume gives way to it)
      if (m && /^resume\*?$/.test(m[1])) { o.res = m[1]; o.of = (m[2] ?? "").trim().replace(/^\{|\}$/g, ""); if (m[1] === "resume") delete o.start; continue; }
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
    if (b.res === "resume" && b.start === undefined) delete o.start;
    return o;
  };
  // a template with the item's own number, and the other counters it names, filled in now: \theenumi is what a reference
  //  to that level gives, \thesection the section's number
  R.listFill = function (t, X) {
    return labelFill(t, X.n).replace(/\\the([A-Za-z]+) ?/g, (m, c) => {
      // (an enclosing list's only: a format that names its own list, or one in it, goes round)
      const k = ["enumi", "enumii", "enumiii", "enumiv"].indexOf(c), Y = this.lists.filter((x) => x.fam === "enum")[k];
      return k >= 0 ? (!Y ? "0" : this.lists.indexOf(Y) >= this.lists.indexOf(X) ? String(Y.n) : Y.ref ? Y.ref() : this.theOf(Y)) : this.evalFmt("the" + c, {}, true) ?? m;
    }).replace(/\\(arabic|alph|Alph|roman|Roman) *\{([A-Za-z]+)\}/g, (m, f, c) => { const v = this.ctrVal(c); return v === undefined ? m : labelFill("\\" + f + "*", v); });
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
    if (X.kind === "enum" && /^\s*-?\d+\s*$/.test(eo.start ?? "")) X.n = parseInt(eo.start, 10) - 1;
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
}
