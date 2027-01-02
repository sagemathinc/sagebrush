// Packages for lists and counters, a lazy chunk (dist/sagebrush-latex-lists.js): enumitem's options on a list (label=,
// ref=, start=, resume, series=, short labels), its \setlist and \newlist, the enumerate package's (and beamer's)
// \begin{enumerate}[(a)], and calc's expressions in \setcounter. The main group asks for it when a document needs it
// (render.mjs needLists; pipeline.mjs declaresLists preloads it); the CLI and the tests install it at once. Each rule was
// fitted to TeX Live's output (enumitem is MIT, enumerate and calc LPPL: documentation and output only).
export function install(R, M, CMDS, { mayLoadAms, labelFill, CAT, mkChar, isCs, meaning, TAG_MARK, SEC_LEVEL, CAPS, ARABIC_PART }) {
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
      if (m && /^resume\*?$/.test(m[1])) { o.res = m[1]; o.of = (m[2] ?? "").trim().replace(/^\{|\}$/g, ""); if (m[1] === "resume" && o.start !== undefined) { o.start0 = o.start; delete o.start; } continue; }
      // (the number the machine found for a start= it had to work out: startat= has the last word, startdefault= only
      //  where a resume has no list to go on from: enumArgs)
      if (m && /^start(at|default)$/.test(m[1])) { o[m[1]] = m[2]; continue; }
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
    if (b.res === "resume" && b.start === undefined) { o.start0 = b.start0 ?? o.start ?? a.start0; delete o.start; }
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
  const preOf = (X) => "p@" + (X.fam === X.kind ? "enum" : X.env) + (["i", "ii", "iii", "iv"][X.depth - 1] ?? "");
  R.listOpts = function (X, s) {
    const at = this.listSt, set = at.set ?? {}, em = this.loaded("pkg", "enumitem"), mini = !em && (this.loaded("pkg", "enumerate") || this.cls === "beamer");
    let own = {}, read = false;
    if (s !== null && mini && X.kind === "enum") { const { label, one } = short(s, true); own = { label }; read = true; X.ref = one ?? "?"; X.within = this.cls !== "beamer"; }
    else if (s !== null) { const o = options(s, em && this.loads.has("opt:shortlabels")); if (o) { own = o; read = true; } }
    // (resume: on from the last such list ended in this group, or from the series named, at the same depth; resume* with
    //  its options too)
    let eo = {};
    for (const k of ["", String(this.lists.length), X.env, X.env + "," + X.depth]) if (Object.hasOwn(set, k)) eo = over(eo, set[k]);
    const all = own.res === "resume*", res = own.res ?? eo.res, of = own.res ? own.of : eo.of;
    const from = X.kind === "enum" && res ? (of ? this.series.get(of) : at.last?.[X.fam]) : null;
    if (from && all) { eo = over(eo, from.opts ?? {}); if (eo.start !== undefined) { eo.start0 = eo.start; delete eo.start; } }
    eo = over(eo, own);
    // (the last list at another depth: nothing to go on from, so a start= before the resume holds)
    const on = from && from.fam === X.fam && from.depth === X.depth; if (on) X.n = from.n;
    const NUM = /^\s*[-+]?\d+\s*$/, st = eo.start ?? (on ? undefined : eo.start0), v = own.startat ?? (on ? st : own.startdefault ?? st);
    if (X.kind === "enum" && NUM.test(v)) X.n = parseInt(v, 10) - 1;
    // (label*: the enclosing list's label first)
    const up = eo["label*"] === undefined ? null : this.lists.filter((x) => x.kind === "enum").at(-2), tpl = eo.label ?? eo["label*"];
    const upText = () => (!up ? "" : up.label ? up.label() : up.depth === 2 ? "(" + this.theOf(up) + ")" : this.theOf(up) + ".");
    if (tpl !== undefined) X.label = () => upText() + this.listFill(tpl, X);
    const ref = X.ref ?? eo.ref;
    X.ref = ref !== undefined ? () => this.listFill(ref, X) : X.label;
    // (\p@enumii as it is here: a label= or ref= below the first level goes without it, until it is given anew)
    X.pre = X.ref && !X.within && X.depth > 1 ? this.fmt[preOf(X)] ?? null : undefined;
    X.end = { own, all, of, from };
    return read;
  };
  // the list X ended: what a later resume reads (the options of a resume* are still those of the list it resumed, a resume*=series's its own)
  R.listEnd = function (X) {
    if (X.kind !== "enum" || !X.end) return;
    const { own, all, of, from } = X.end, { res, of: _, series, startat, startdefault, start0, ...opts } = own, end = { n: X.n, depth: X.depth, fam: X.fam }, last = this.listSt.last;
    opts.start ??= start0; if (opts.start === undefined) delete opts.start;
    this.listSt = { ...this.listSt, last: { ...last, [X.fam]: { ...end, opts: all && !of ? last?.[X.fam]?.opts : opts } } };
    if (of) this.series.set(of, { ...end, opts: from?.opts });
    if (series && !res) this.series.set(series, { ...end, opts });
  };
  // \setlist[names,levels]{options}, local to its group; each gives its lists' options anew
  const setlist = function (nodes, i) {
    const [star, j0] = this.star(nodes, i), [o, j] = this.opt(nodes, j0), [a, j2] = this.arg(nodes, j), eo = options(this.str(a), this.loads.has("opt:shortlabels"));
    if (!eo || !this.loaded("pkg", "enumitem")) return j2;
    const ks = (o ? this.str(o).split(",") : []).map((x) => x.trim()).filter(Boolean), lv = ks.filter((k) => /^\d+$/.test(k)), nm = ks.filter((k) => !/^\d+$/.test(k));
    const set = { ...this.listSt.set };
    for (const k of !ks.length ? [""] : !nm.length ? lv : !lv.length ? nm : nm.flatMap((n) => lv.map((l) => n + "," + +l))) {
      // (\setlist* adds to the options given for the same lists: a ref= among them stays, whatever label= comes)
      const was = star ? set[k] ?? {} : {}, ref = eo.ref ?? was.ref;
      set[k] = { ...over(was, eo), ...(ref === undefined ? {} : { ref }) };
    }
    this.listSt = { ...this.listSt, set };
    return j2;
  };
  Object.assign(CMDS, { setlist });
  // \newlist{name}{type}{depth}: a list of that type, its counters its own
  CMDS.newlist = function (nodes, i) {
    const [a, j] = this.arg(nodes, i), [b, j2] = this.arg(nodes, j), [, j3] = this.arg(nodes, j2), t = this.str(b).trim().replace(/\*$/, "");
    if (this.loaded("pkg", "enumitem") && ["enumerate", "itemize", "description"].includes(t)) {
      const nm = this.str(a).trim(); (this.newLists ??= new Map()).set(nm, t);
      if (t === "enumerate") for (const r of ["i", "ii", "iii", "iv"]) (this.savedCtr ??= Object.create(null))[nm + r] = 0;
    }
    return j3;
  };
  // ---- the counters' values, for the numbers TeX reads (\ifnum\value{equation}>3, \setcounter{n}{\numexpr2*\value{thm}}).
  //  The renderer numbers equations, floats, items and theorems; here each step is followed as the machine passes it. A
  //  counter with a register keeps its value there; one without, a theorem's or a \newlist's, in "kv:<name>", where "?"
  //  stands for a value that isn't known (an environment that numbers in a way not followed): never read as a number, said
  if (!M.ctrNow) {
    const CORE = Object.getPrototypeOf(M), wrap = (k, f) => { const g = M[k]; M[k] = function (...a) { return f.call(this, g, ...a); }; };
    const ROM = ["i", "ii", "iii", "iv"], OTHER = (s) => mkChar(CAT.OTHER, s.charCodeAt(0)), OPEN = OTHER("["), CLOSE = OTHER("]"), LB = mkChar(CAT.BGROUP, 123), RB = mkChar(CAT.EGROUP, 125);
    const group = (l) => [LB, ...l, RB];
    // (the forms of a counter, whose own names stay as they stand in a list's label)
    const NAMED = /^the[A-Za-z]|^(arabic|roman|Roman|alph|Alph)$/;
    // (environments that number equations by rules of their own, or a table as they please)
    const EQ_UNKNOWN = /^(?:IEEEeqnarray|dmath|dgroup|dseries|darray|empheq|numcases|subnumcases|x?xalignat|resizealign)$/, TABLE_UNKNOWN = /^(?:xltabular|longtabu|(?:mp)?supertabular|(?:mp)?xtabular|longtblr|talltblr)\*?$/;
    const ENUMS = /^(?:enumerate\*?|(?:inpara|aspara|compact)enum)$/, ITEMS = /^(?:itemize\*?|description\*?|(?:inpara|aspara|compact)(?:item|desc)|list|trivlist|thebibliography)$/;
    const FLOAT = /^(?:wrap|sideways|margin|SC|floating)?(figure|table)\*?$/;
    M.ctrNow = function (c) {
      const k = this.getS("kv:" + c), r = this.counterReg(c);
      return c === "page" || k === "?" || (c === "equation" && this.getS("sb:eqoff")) ? null : r >= 0 ? this.getS("r:" + r) ?? 0 : k ?? null;
    };
    M.ctrPut = function (c, v) {
      const k = "kv:" + c, r = this.counterReg(c), had = this.getS(k);
      if (this.getS("tp:" + c)) this.setS("tp:" + c, undefined, true);
      if (this.backs && !this.isLocal) for (const g of this.groups) g.ctrBack?.delete(c);
      if (r < 0) { if (had !== undefined) this.setS(k, v ?? "?", true); return; }
      if (v !== null) this.setS("r:" + r, v | 0, true);
      if (v === null ? had !== "?" : had !== undefined) this.setS(k, v === null ? "?" : undefined, true);
    };
    M.ctrStep = function (c) { const v = this.ctrNow(c); this.ctrPut(c, v === null ? null : v + 1); this.resetSubs(c, new Set([c])); };
    // (the counters reset within c, and those within them; a book's equations and floats with its chapters. One that was
    //  given another's value is its own number again)
    M.resetSubs = function (c, seen) {
      const own = this.getS("cl:" + c)?.data ?? [], book = c === "chapter" && own.includes("section") ? ["equation", "figure", "table"].filter((x) => !this.getS("sb:cut:" + x) && !(x === "equation" && this.getS("sb:cls") === "amsbook")) : [];
      for (const x of [...own, ...book]) if (!seen.has(x)) { seen.add(x); this.ctrPut(x, 0); if (this.getS("thc:" + x) === "1") this.setS("thc:" + x, "", true); this.resetSubs(x, seen); }
    };
    wrap("resetWithin", function (g, c, p, off) { if (p === "chapter") this.setS("sb:cut:" + c, off ? 1 : undefined, true); g.call(this, c, p, off); });
    // (\newtheorem{c}[shared]{..}[within])
    M.thmMade = function (c, shared, within) {
      this.setS("sb:tc:" + c, shared || c, true);
      if (shared) return;
      this.setS("kv:" + c, 0, true);
      if (within) this.setS("cl:" + within, meaning("data", { data: [...(this.getS("cl:" + within)?.data ?? []), c] }), true);
    };
    M.said = function (name) { this.mark({ k: "own", kind: "command", name }); };
    // (the page: its register's number, which every command that sets the page writes, and not known elsewhere (ctrNow): the
    //  preview has no pages, so one may have ended since. Where a test or a sum reads it, or a counter it was copied to
    //  ("tp:"), the number is used, and said)
    M.ofPage = function (c) { return c === "page" || this.getS("tp:" + c) === 1; };
    M.ctrRead = function (c) { return c === "page" ? this.regGet(this.counterReg(c)) : this.ctrNow(c); };
    // a number read: the value, in the form f where one is asked for (else as a register, which ends the number)
    M.noNumber = function (c, f) {
      const v = this.ctrRead(c), s = v === null ? null : f ? f(v) : String(v);
      if (s === null || this.ofPage(c)) this.said("value");
      this.pushList([...this.str2toks(s ?? "0"), ...(f ? [] : [mkChar(CAT.SPACE, 32)])]);
    };
    // (\advance\value{c} by 3: local, as TeX has it, so the value before is put back where the group ends)
    M.keep = function (c, v) { const g = this.top(); if (g && this.groups.length > (this.docLevel || 0)) { this.backs = true; const m = (g.ctrBack ??= new Map()); if (!m.has(c)) m.set(c, v); } };
    M.putHere = function (c, v) { this.keep(c, this.ctrNow(c)); this.isLocal = true; this.ctrPut(c, v); this.isLocal = false; };
    // (stepped, for good)
    M.stepCounter = function (c) { const v = this.ctrNow(c); CORE.stepCounter.call(this, c); if (this.backs && v !== null) this.ctrPut(c, this.ctrNow(c)); };
    M.advanceOwn = function (c, nm) {
      this.scanKeyword("by");
      const glob = this.prefix & 1, k = this.scanInt(), v = this.ctrRead(c);
      const w = v === null ? null : nm === "advance" ? v + k : nm === "multiply" ? v * k : k ? Math.trunc(v / k) : v;
      if (w === null) this.said(nm);
      else {
        this.isLocal = !glob; this.mark({ k: "ctr", name: c, v: w, add: false }); this.isLocal = false;
        if (!glob) this.keep(c, v);
      }
      this.finishAssignment();
    };
    // (\edef\x{\theequation}, whose number the renderer keeps, read as one; \theenumi in it is enumitem's label, told by the
    //  space before its name)
    M.snapshot = function (t, c, arg) {
      if (!this.inEdef || !this.owned(c)) return false;
      const id = String((this.getS("sb:snap") ?? 0) + 1), v = this.ctrRead(c), item = /^\s/.test(this.toks2str(arg ?? [])); this.setS("sb:snap", +id, true);
      this.mark({ k: "snap", id, text: (item ? "\u0003" + c + "\u0003" : "") + "\u0001" + this.intern.name(t) + ":@" + c + "\u0002" });
      this.pushList([this.csTok("sb@snap"), ...group(this.str2toks(id))], "back", { noexpand: true });
      if (this.ofPage(c)) this.setS("tp:" + id, 1, true);
      if (v !== null) { this.setS("snv:" + id, v, true); if (this.intern.name(t) !== "arabic") this.setS("snf:" + id, this.intern.name(t), true); }
      return true;
    };
    const SNAP = meaning("xprim", { name: "sb@snap", cond: false, fn: function () {
      const id = this.toks2str(this.readArgRaw()).trim(), v = this.getS("snf:" + id) === undefined ? this.getS("snv:" + id) : undefined;
      if (v === undefined || this.ofPage(id)) this.said("value"); this.pushList(this.str2toks(String(v ?? 0)));
    } });
    M.numCs = function (t) { return isCs(t) && this.intern.name(t) === "sb@snap" ? SNAP : undefined; };
    // ---- what steps a counter
    const real = (m, env) => m.getS("m:" + env) === undefined, isEnum = (m, env) => (ENUMS.test(env) ? real(m, env) && "enum" : m.getS("sb:nl:" + env) === "enumerate" && env);
    const fam = (m) => { let n = 0; return (env) => { const f = isEnum(m, env); if (!f) return null; for (const g of m.groups) if (g.kind === "env" && isEnum(m, g.env) === f) n++; return [f, n]; }; };
    // (the counter of the innermost list of the family f)
    const here = (m, f) => { let n = -1; for (const g of m.groups) if (g.kind === "env" && isEnum(m, g.env) === f) n++; return f + (ROM[n] ?? ""); };
    const eqState = (m, s) => m.setS("sb:eqs", s, true);
    // (the state of the display the machine is in: e, one number, given; r a row to be numbered at its end, n one that isn't;
    //  q and Q the same for eqnarray, whose first number is taken where it begins; x: no number after all)
    const ON = {
      pkg(o) { if (mayLoadAms("pkg", o.names)) this.setS("sb:ams", 1, true); },
      cls(o) { if (mayLoadAms("cls", o.cls, o.opt)) this.setS("sb:ams", 1, true); },
      ctr(o) {
        let v = o.from === undefined ? o.v : this.ctrRead(o.from);
        if (o.name === "page") { if (v !== null) this.regSet(this.counterReg("page"), o.add ? this.ctrRead("page") + v : v, !this.isLocal); return; }
        const page = (o.from !== undefined && this.ofPage(o.from)) || (o.add && this.ofPage(o.name));
        if (o.add) { const w = this.ctrNow(o.name); v = v === null || w === null ? null : v + w; }
        // (one the machine has just set, or passes on as it is in a group, as it is)
        if (o.add || o.from !== undefined || v !== this.ctrNow(o.name)) { this.ctrPut(o.name, v); if (page) this.setS("tp:" + o.name, 1, true); }
        else if (this.backs && !this.isLocal) for (const g of this.groups) g.ctrBack?.delete(o.name);
        if (o.name === "equation" && !o.add && this.getS("sb:eqs") === "l") eqState(this, "x");
      },
      ctrstep(o) { if (this.counterReg(o.name) < 0) this.ctrStep(o.name); },
      rsc(o) { if (this.counterReg(o.name) < 0) this.ctrStep(o.name); },
      be(o) {
        const env = o.env, base = env.replace(/\*$/, ""), thm = this.getS("sb:tc:" + env);
        if (thm) { this.ctrStep(thm); return; }
        if (o.user) return;
        // (amsmath sets every counter again, globally, once it has measured a display: a local \advance stays)
        if (/^(?:align|gather|flalign|alignat|multline)$/.test(base)) for (const g of this.groups) { g.ctrBack?.clear(); for (const k of [...g.saved.keys()]) if (k.startsWith("r:") && this.getS("ccreg:" + k.slice(2))) this.setS(k, this.getS(k), true); }
        if (env === "equation") { this.ctrStep("equation"); eqState(this, "e"); return; }
        // (with the numbers on the left it is stepped first; l: until the number is set)
        if (env === "multline") { const l = this.getS("sb:leq"); if (l) this.ctrStep("equation"); eqState(this, l ? "l" : "m"); return; }
        if (/^(?:align|gather|flalign|alignat)$/.test(env)) { eqState(this, "r"); return; }
        if (base === "eqnarray") { this.ctrStep("equation"); eqState(this, env === base ? "q" : "S"); return; }
        if (EQ_UNKNOWN.test(env)) { this.ctrPut("equation", null); return; }
        if (env === "subequations") {
          this.ctrStep("equation");
          if (this.counterReg("parentequation") < 0) this.newCounter("parentequation", null);
          this.ctrPut("parentequation", this.ctrNow("equation")); this.ctrPut("equation", 0); return;
        }
        if (base === "longtable") { this.ctrStep("table"); return; }
        if (TABLE_UNKNOWN.test(env)) { this.ctrPut("table", null); return; }
        const f = fam(this)(env); if (f) this.ctrPut(f[0] + (ROM[f[1]] ?? ""), this.getS("sb:setl") ? null : 0);
      },
      ee(o) {
        const s = this.getS("sb:eqs");
        if (o.env === "subequations") { if (this.counterReg("parentequation") >= 0 && real(this, o.env)) this.ctrPut("equation", this.ctrNow("parentequation")); return; }
        if (!s || !/^(?:equation|multline|align|gather|flalign|alignat|eqnarray\*?)$/.test(o.env)) return;
        eqState(this, undefined);
        const v = this.ctrNow("equation");
        if (/[rmqQ]/.test(s)) this.ctrStep("equation"); if (/[qQS]/.test(s) && v !== null) this.ctrPut("equation", s === "q" ? v : v - 1);
      },
      // (a caption's number is its float's; the caption packages' \caption* has none)
      sec(o) {
        if (o.cmd !== "caption") return;
        let kind = null, g = null;
        for (let k = this.groups.length - 1; k >= 0 && !g; k--) { const e = this.groups[k].env ?? ""; if (e === "longtable" || /^sub(?:figure|table)$|^(?:algorithm|algorithm2e|listing)\*?$/.test(e)) return; g = FLOAT.exec(e); }
        // (one inside a float after a \captionof: that one's kind, to the end of its group)
        const of = this.getS("sb:capof"), at = of?.indexOf(","); kind = of && this.groups.findLastIndex((x) => FLOAT.test(x.env ?? "")) < +of.slice(at + 1) ? of.slice(0, at) : g?.[1];
        if (o.star && (/^(?:acmart|achemso|beamer)$/.test(this.getS("sb:cls")) || ["caption", "subcaption", "subfig"].some((p) => this.loaded("pkg", p)))) return;
        if (!kind) { this.ctrPut("figure", null); this.ctrPut("table", null); return; }
        const contd = this.getS("sb:contd"); if (contd) this.setS("sb:contd", undefined, true);
        if (!contd || !this.ctrNow(kind)) this.ctrStep(kind);
      },
    };
    wrap("mark", function (g, o) { g.call(this, o); if (Object.hasOwn(ON, o.k)) ON[o.k].call(this, o); });
    // (tokens looked at after a command, then given back)
    const peek = (m, f) => { const got = [], next = () => { const t = m.nextRaw(); if (t !== null) got.push(t); return t; }; f(next); m.pushList(got); };
    const arg = (m) => { const a = m.readArgRaw(); return [m.toks2str(a).trim(), group(a)]; };
    const theItem = (m, c) => meaning("macro", { pre: [], delims: [], body: [m.csTok("arabic"), ...group(m.str2toks(" " + c))], long: false, prot: false });
    const CMD = {
      // (an item without a label of its own steps its list's counter)
      item() {
        let c = null;
        for (let k = this.groups.length - 1; k >= 0; k--) {
          const env = this.groups[k].kind === "env" ? this.groups[k].env : null; if (env === null) continue;
          const f = isEnum(this, env); if (f) { let n = -1; for (let q = 0; q <= k; q++) if (this.groups[q].kind === "env" && isEnum(this, this.groups[q].env) === f) n++; c = f + (ROM[n] ?? ""); break; }
          if (ITEMS.test(env) || this.getS("sb:nl:" + env)) break;
        }
        if (!c) return;
        let own = false;
        peek(this, (next) => {
          let t = next(); while (t === SPACE) t = next();
          if (t === OTHER("<") && this.getS("sb:cls") === "beamer") { for (let k = 0; k < 60 && t !== null && t !== OTHER(">"); k++) t = next(); t = next(); while (t === SPACE) t = next(); }
          own = t === OPEN;
        });
        if (!own) this.ctrStep(c);
      },
      "\\"() {
        const s = this.getS("sb:eqs"); if (!s || /[emxl]/.test(s)) return;
        if (s === "r" || s === "q") this.ctrStep("equation"); eqState(this, s === "n" ? "r" : s === "Q" ? "q" : s);
      },
      notag() {
        const s = this.getS("sb:eqs"), v = this.ctrNow("equation");
        if (s === "e" || s === "l") { if (v !== null) this.ctrPut("equation", v - 1); eqState(this, "x"); } else if (s === "m") eqState(this, "x"); else if (s === "r" || s === "q") eqState(this, s === "r" ? "n" : "Q");
      },
      mathtoolsset() { this.setS("sb:eqoff", 1, true); },
      ContinuedFloat() { let star = false; peek(this, (next) => { star = next() === OTHER("*"); }); if (!star) this.setS("sb:contd", 1, true); },
      captionof() {
        const s = this.nextRaw(), star = s === OTHER("*"); if (s !== null && !star) this.back(s);
        const [kind, toks] = arg(this); if (/^(?:figure|table)$/.test(kind)) { if (!star) this.ctrStep(kind); this.setS("sb:capof", kind + "," + this.groups.length, false); }
        this.pushList(star ? [s, ...toks] : toks);
      },
      // (\newlist{hyp}{enumerate}{2}: the counters hypi and hypii)
      newlist() {
        const a = arg(this), b = arg(this), c = arg(this), type = b[0].replace(/\*$/, "");
        this.setS("sb:nl:" + a[0], type, true);
        // (\thehypi: the item's label, told by the space as \theenumi is)
        if (type === "enumerate") for (const r of ROM.slice(0, parseInt(c[0], 10) || 4)) { const c = a[0] + r; this.setS("kv:" + c, 0, true); this.setS("own:" + c, 1, true); this.setS("m:the" + c, theItem(this, c), true); }
        this.pushList([...a[1], ...b[1], ...c[1]]);
      },
    };
    CMD.tag = CMD.notag; CMD.nonumber = function () { if (this.getS("sb:eqs") !== "e" || this.getS("sb:ams")) CMD.notag.call(this); }; const SPACE = mkChar(CAT.SPACE, 32), ROWS = /^(?:align|gather|flalign|alignat|eqnarray)$/;
    wrap("emit", function (g, t) {
      const nm = isCs(t) ? this.nameOf(t) : null, f = nm !== null && Object.hasOwn(CMD, nm) ? CMD[nm] : null;
      // (a row's end is the display's own, not one of a matrix or an argument in it)
      const at = this.top(), row = nm !== "\\" || (ROWS.test(at?.env) && (at.kind === "cell" || at.kind === "env"));
      g.call(this, t);
      if (f && row) f.call(this);
    });
    wrap("endGroup", function (g, ...a) {
      // (a macro a number's format was read through, given back its meaning)
      const at = this.top(), end = at?.kind === "env" && this.loaded("pkg", "enumitem") && this.enumEnd(at.env), fd = this.getS("sb:fd")?.data, was = fd && fd.map(([m]) => this.getS("m:" + m));
      g.call(this, ...a);
      if (end) end();
      if (fd) fd.forEach(([m], k) => { if (this.getS("m:" + m) !== was[k]) this.markFormat(m); });
      if (at?.ctrBack?.size && !this.groups.includes(at)) { this.isLocal = true; for (const [c, v] of at.ctrBack) this.mark({ k: "ctr", name: c, v, add: false }); this.isLocal = false; }
    });
    // (a macro read through into a format, \newcommand\pre{A}\renewcommand\thesection{\pre\arabic{section}}, defined anew: the
    //  formats that named it are given again)
    wrap("markFormat", function (g, name, before) {
      // (beamer's own enumerate gives \theenumi anew, whatever the document made it)
      if (/^theenum/.test(name) && this.getS("sb:cls") === "beamer" && !this.loaded("pkg", "enumitem")) { this.setS("m:" + name, before ?? this.getS("fmtbase:" + name), false); return; }
      if (this.isFormat(name)) { g.call(this, name, before); return; }
      for (const [m, n] of this.getS("sb:fd")?.data ?? []) if (m === name && this.getS("m:" + n)) this.markFmt(n, this.getS("m:" + n));
    });
    // ---- a list's options: the counters its labels name stay as they stand, and are counted by the renderer; a start= that
    //  isn't a number as written is worked out here
    //  (they are marked after the options, which come right after the list's name)
    const MIRROR = meaning("prim", { name: "sb@mirror", fn: function () { for (const c of this.toks2str(this.readArgRaw()).split(",")) this.mirror(c); } });
    const mirrors = (m, toks) => {
      const l = [...m.toks2str(toks).matchAll(/\\the([A-Za-z]+)|\{ *([^{}\\*]+?) *\}/g)].map((x) => x[1] ?? x[2]).filter((c) => m.counterReg(c) >= 0);
      if (!l.length) return [];
      m.setS("m:sb@mirror", MIRROR, true); return [m.csTok("sb@mirror"), ...group(m.str2toks(l.join(",")))];
    };
    //  (a macro of the document's own whose name begins with the, \theproblem without a counter, is none of them: expanded)
    const formats = (m, t) => { const n = m.intern.name(t), c = n.slice(3); return NAMED.test(n) && (n.slice(0, 3) !== "the" || m.mean(t) === undefined || m.isFormat(n) || m.counterReg(c) >= 0 || m.ctrNow(c) !== null); };
    //  (and a macro without arguments that has one of them in its text, P\thesection, is that text: \thesection is the list's)
    const named = (m, toks, d = 0) => toks.flatMap((t) => {
      if (!isCs(t)) return [t];
      m.charge(1); if (formats(m, t)) return [m.csTok("noexpand"), t];
      const x = m.mean(t); if (d > 20 || !(x?.type === "macro" ? !x.pre.length && !x.delims.length : x?.type === "lmacro" && x.n === 0)) return [t];
      const l = named(m, x.body, d + 1); return l.includes(m.csTok("noexpand")) ? l : [t];
    });
    // (a value's own braces off)
    const bare = (l) => { while (l[0] === SPACE) l = l.slice(1); let d = 0; const n = l.findIndex((t) => (t === LB ? ++d : t === RB ? --d : d) === 0); return l[0] === LB && n === l.length - 1 ? l.slice(1, -1) : l; };
    // (an option's name and value, its parts: start=, resume)
    const optOf = (m, part) => { const x = /^\s*(start|series|resume\*?)\s*(?:=\s*([^]*))?$/.exec(m.toks2str(part)); return x && { key: x[1], text: x[2], toks: bare(part.slice(part.indexOf(OTHER("=")) + 1)) }; };
    const parts = (l) => { const out = [[]]; let d = 0; for (const t of l) { if (t === LB) d++; else if (t === RB) d--; if (d === 0 && t === OTHER(",")) out.push([]); else out.at(-1).push(t); } return out; };
    const literal = (l, m) => /^\s*[-+]?\d+\s*$/.test(m.toks2str(l));
    // (a series's name, a macro in it as what it stands for: resume=\mine)
    const seriesOf = (m, x) => (x.text === undefined ? "" : m.toks2str(m.expanded(x.toks)).trim().replace(/^\{|\}$/g, "").trim());
    // (a start's number, an expression worked out where its list begins)
    const startOf = (m, x) => {
      if (/^[-+]?\d+\s*$/.test(x.text)) return parseInt(x.text, 10);
      const calc = m.loaded("pkg", "calc") || m.loaded("pkg", "mathtools"), stop = m.csTok("sb@calcend");
      m.pushList(calc ? group(x.toks) : [...x.toks, m.csTok("relax"), stop]);
      const v = calc ? m.calcInt() : m.scanInt();
      if (!calc) for (let t = m.nextRaw(); t !== null && t !== stop;) t = m.nextRaw();
      return v;
    };
    // (what \setlist gives as start= or resume, by the lists it names, as the renderer keeps them: R.listOpts)
    const keep = (m, star, o, a) => {
      const ks = m.toks2str(o ?? []).split(",").map((x) => x.trim()).filter(Boolean), lv = ks.filter((k) => /^\d+$/.test(k)), nm = ks.filter((k) => !/^\d+$/.test(k));
      const got = parts(a).map((p) => optOf(m, p)).filter((x) => x && x.key !== "series"), start = got.findLast((x) => x.key === "start" && x.text), res = got.findLast((x) => x.key !== "start");
      // (which of the two comes last, and so has the last word: a start= "s", a resume "r"; then the
      //  resume's series as written, for a list to read when it begins: resume=sec\thesection)
      const both = res && [start && got.indexOf(start) > got.indexOf(res) ? "s" : "r", ...(res.text === undefined ? [] : res.toks)];
      for (const k of !ks.length ? [""] : !nm.length ? lv : !lv.length ? nm : nm.flatMap((n) => lv.map((l) => n + "," + +l))) {
        if (start || !star) m.setS("sb:sls:" + k, start && meaning("data", { data: [...m.str2toks("start="), ...group(start.toks)] }), false);
        const was = star && m.getS("sb:slr:" + k); if (res || !star || start) { const d = both || was && ["s", ...was.data.slice(1)]; m.setS("sb:slr:" + k, d ? meaning("data", { data: d }) : undefined, false); }
      }
    };
    M.setlArgs = function () {
      let s = this.nextRaw(); if (s !== OTHER("*")) { if (s !== null) this.back(s); s = null; }
      const o = this.readOptRaw(), a = this.readArgRaw();
      if (this.getS("sb:setl") || /\b(?:start|resume)\b/.test(this.toks2str(a))) { this.setS("sb:setl", 1, false); keep(this, !!s, o, a); }
      this.pushList([...(s ? [s] : []), ...(o ? [OPEN, ...o, CLOSE] : []), ...group(named(this, a)), ...mirrors(this, a)]);
    };
    // (\setenumerate[1]{..}, \setitemize and \setdescription, enumitem's: \setlist[enumerate,1]{..})
    wrap("loadOwner", function (g, kind, name, opts) {
      g.call(this, kind, name, opts);
      if (name === "enumitem") for (const l of ["enumerate", "itemize", "description"]) if (this.unset("set" + l)) this.setS("m:set" + l, meaning("prim", { name: "set" + l, pkg: true, fn: function () {
        const s = this.nextRaw(), star = s === OTHER("*"); if (!star && s !== null) this.back(s);
        const o = this.readOptRaw(), a = this.readArgRaw();
        this.pushList([this.csTok("sb@setlist"), ...(star ? [s] : []), OPEN, ...this.str2toks(l), ...(o ? [OTHER(","), ...o] : []), CLOSE, ...group(a)]);
      } }), false);
    });
    const LATE = meaning("prim", { name: "sb@late", fn: function () { this.said("value"); } });
    // (the list that ends: its number and its own start= as written, for a later resume (R.listEnd): of its kind, in this
    //  group, and of its series)
    M.enumEnd = function (env) {
      const f = isEnum(this, env), c = f && here(this, f), own = f && this.getS("sb:own:" + c)?.data; if (!own) return null;
      const [all, of, series, nm, ...toks] = own, n = String(this.ctrNow(c) ?? "?"), old = (k) => this.getS(k)?.data.slice(2) ?? [""];
      const data = (l) => meaning("data", { data: [n, c, ...l] });
      return () => {
        const last = "sb:last:" + f, was = of && old("sb:ser:" + of);
        this.setS(last, data(all ? old(last) : [nm, ...toks]), false);
        if (of) this.setS("sb:ser:" + of, data(was), true); else if (series) this.setS("sb:ser:" + series, data([nm, ...toks]), true);
      };
    };
    M.enumArgs = function (env) {
      const f = isEnum(this, env); if (!f) return;
      // (half typed, no ] before the paragraph's end: given back as it stands, so the items still show)
      let o; try { o = this.readOptRaw(); } catch (e) { if (typeof e?.text !== "string") throw e; this.pushList(this.tokenizeString(e.text)); }
      const c = here(this, f); if (f !== "enum" && this.getS("own:" + c)) this.setS("m:the" + c, theItem(this, c), false);
      const out = [], evs = [], own = []; let late = false, all = null, of, series = "", st = null, on = null, start;
      // (what isn't known is said after the options, which come right after the list's name)
      const num = (x) => { const at = this.ev.length, v = startOf(this, x); if (this.ev.length > at) { this.ev.length = at; late = true; } return v; };
      for (const part of o ? parts(o) : []) {
        const x = optOf(this, part), v = x && x.key !== "start" ? seriesOf(this, x) : "";
        if (x?.key === "start" && x.text) { x.v = num(x); own.push(x); out.push(this.str2toks("start=" + x.v)); continue; }
        if (x?.key === "resume*") all = v; else if (x && x.key !== "start") own.push({ r: v, series: x.key === "series" });
        out.push(v ? this.str2toks(x.key + "={" + v + "}") : part);
      }
      // (the start=s and resumes in the order enumitem reads them: the \setlist of any list, of this level, of this
      //  kind, and of its level; a resume*, wherever it is written, with those of the list it repeats; its own)
      if (this.getS("sb:setl")) {
        let n = 0, k = 0; for (const g of this.groups) if (g.kind === "env") { if (isEnum(this, g.env) === f) n++; if (isEnum(this, g.env) || ITEMS.test(g.env) || this.getS("sb:nl:" + g.env)) k++; }
        for (const q of ["", k, env, env + "," + n]) { const x = this.getS("sb:sls:" + q), [re, ...toks] = this.getS("sb:slr:" + q)?.data ?? [], r = re && { r: seriesOf(this, { text: "", toks }) }; if (re === "s") evs.push(r); if (x) evs.push(optOf(this, x.data)); if (re === "r") evs.push(r); }
      }
      const saved = (r) => this.getS(r ? "sb:ser:" + r : "sb:last:" + f)?.data;
      if (all !== null) { if (saved(all)?.length > 3) evs.push({ toks: saved(all).slice(3) }); if (saved(all)?.[2]) evs.push({ r: saved(all)[2], name: true }); evs.push({ r: all }); }
      // (each has the last word over those before it, a resume only with a list of this level to go on from; the list's
      //  own series is the last one named, and one named by series= begins afresh)
      for (const x of [...evs, ...own]) {
        if (x.r === undefined) { st = x; on = null; continue; }
        if (x.r) [of, series] = x.series ? ["", x.r] : [x.r, ""];
        const from = x.series || x.name ? null : saved(x.r); if (from?.[1] === c) on = from[0];
      }
      // (what a later resume* repeats: the series it goes on, and its start=)
      const mine = own.findLast((x) => x.r === undefined); this.setS("sb:own:" + c, meaning("data", { data: [all === "", of ?? "", series, own.findLast((x) => x.r && !x.series)?.r ?? "", ...(mine?.toks ?? [])] }), false);
      if (st && on === null) start = st.v ?? num({ text: this.toks2str(st.toks), toks: st.toks });
      // (the number for the renderer, after them: a short label is the first)
      if (on !== "?" && (on !== null || own.some((x) => x.r !== undefined) || evs.some((x) => x.r !== undefined) || st && st.v === undefined && !literal(st.toks, this))) out.push(this.str2toks("startat=" + (on !== null ? +on + 1 : start ?? (st ? 0 : 1))));
      // (enumitem's start=5: the counter 5, and less one in the list's own group, so 5 again after a list whose items all have
      //  their own labels; a resumed list's is 0 then)
      if (on === "?") this.ctrPut(c, null); else { this.ctrPut(c, start ?? 0); if (on !== null || start !== undefined) this.putHere(c, on !== null ? +on : start - 1); }
      if (!out.length) return;
      if (late) this.setS("m:sb@late", LATE, true);
      const text = out.flatMap((p, i) => (i ? [OTHER(","), ...p] : p));
      this.pushList([OPEN, ...named(this, text), CLOSE, ...mirrors(this, text), ...(late ? [this.csTok("sb@late")] : [])]);
    };
  }
  // (what \linewidth and \textwidth are to each other: the columns, by \twocolumn and \onecolumn too, and whether the text sets one)
  const put = M.put, SP = mkChar(CAT.SPACE, 32); M.put = function (t) {
    const n = isCs(t) && this.inBody ? this.intern.name(t) : "", name = (e) => (typeof e === "number" && isCs(e) ? this.intern.name(e) : "");
    if (/^(one|two)column$/.test(n)) this.setS("sb:cols", n, true);
    else if (/^((line|text|column)width|hsize)$/.test(n)) {
      let i = this.ev.length; const back = () => { do i--; while (this.ev[i] === SP || /pos$/.test(this.ev[i]?.k)); return this.ev[i]; }, e = back();
      if (e?.k === "o" ? /^(setlength|addtolength|setto(width|height|depth))$/.test(name(back())) : typeof e !== "number" || !/^[^A-Za-z\s]$/.test(this.toks2str([e]))) this.setS("sb:wset", 1, true);
    }
    return put.call(this, t);
  };
  // ---- the calc package's integer expressions, \setcounter{n}{(\value{m}+1)*2}, read from the next argument: + - * /,
  //  parentheses, \maxof and \minof, and * or / by \real{x} or \ratio{len}{len}, whose factor TeX keeps in 65536ths;
  //  each division and factor cut to a whole number, as pdflatex does; what is left over, a mistake, is dropped
  M.calcInt = function (d = 0) {
    const end = this.csTok("sb@calcend"), NAME = (t) => (t !== null && isCs(t) ? this.intern.name(t) : ""), cut = (v) => Math.max(-2147483647, Math.min(2147483647, Math.trunc(v) || 0));
    const is = (t, ch) => t === mkChar(CAT.OTHER, ch.charCodeAt(0));
    // (a length: [its number, its unit], \linewidth and its like one unit where they are the same: in one column, outside every environment)
    const wide = () => !this.groups.some((g) => g.env && g.env !== "document" || /^(arg|cell|brace)$/.test(g.kind)) && !this.getS("sb:wset") && (this.getS("sb:cols") ?? (/^(article|report|book|ams(art|book|proc)|memoir|scr(artcl|reprt|book)|letter|exam)$/.test(this.getS("sb:cls")) && !this.getS("opt:cls")?.data.some((o) => /^twocolumn/.test(this.toks2str(o).trim())) ? "onecolumn" : "")) === "onecolumn";
// (in TeX's sp: the number to the nearest 65536th, then the unit, cut; em, ex and \linewidth as article's)
    const len = () => { const m = /^\s*([+-]?)((?:\d+\.?\d*|\.\d+)?)\s*([a-z]{2}|\\[A-Za-z]+)\s*$/.exec(this.toks2str(this.readArgRaw())); if (!m || (!m[2] && m[3][0] !== "\\")) return null; const v = Math.round((m[2] || 1) * 65536), s = m[1] === "-" ? -1 : 1, u = { pt: [1, 1], bp: [7227, 7200], in: [7227, 100], cm: [7227, 254], mm: [7227, 2540], pc: [12, 1], sp: [1, 65536] }[m[3]]; return u ? [s * Math.floor((v * u[0]) / u[1]), ""] : [s * Math.floor((v * ({ em: 655361, ex: 282168 }[m[3]] ?? 22609920)) / 65536), /^\\(line|text|column)width$|^\\hsize$/.test(m[3]) && wide() ? "w" : m[3]]; };
    // (a factor in 65536ths, to the nearest one; to divide by a ratio is to multiply by the other way round, and by \real by its inverse,
    //  so rounded too. A ratio of lengths of two kinds, 2em to 1cm, isn't known here: said, and left out)
    const ratio = (by) => { let a = len(), b = len(); if (by) [a, b] = [b, a]; if (!a || !b || !b[0] || (a[0] && a[1] !== b[1])) { this.mark({ k: "own", kind: "command", name: "ratio" }); return 65536; } return Math.round((a[0] / b[0]) * 65536); };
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
        if (n === "real" || n === "ratio") {
          if (n === "ratio") q = ratio(by); else { q = Math.round(parseFloat(this.readArgString()) * 65536); if (by && q) q = Math.round(2 ** 32 / q); }
          v = cut((v * q) / 65536); continue;
        }
        if (t !== null) this.back(t); q = one(k);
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
  // (\p@section's text before a number a \ref gives; \edef\x{\theenumi} of an item with enumitem's label: that label)
  if (!R.pRef) {
    const set = R.setTarget, text = R.counterText, ct = R.counterTarget, item = R.itemText;
    R.pRef = true;
    // (\p@enumii, the document's: before the item's own number, in the place of the levels around it, whose \theenumi in it
    //  is their own text)
    R.itemText = function (L) {
      const c = preOf(L), f = L.kind === "enum" && Object.hasOwn(this.fmt, c) ? this.fmt[c] : null; if (f === null || f === L.pre) return item.call(this, L);
      const up = this.lists.filter((x) => x.fam === L.fam), old = this.fmt; let p;
      this.fmt = { ...old, [c]: f.replace(/\\theenum(i{1,3}|iv)(?![A-Za-z@]) ?/g, (m, r) => { const k = ["i", "ii", "iii", "iv"].indexOf(r); return L.fam === "enum" && up[k]?.ref ? String.fromCharCode(0xe010 + k) : m; }) };
      try { p = this.evalFmt(c, this.enumVals(), true); } finally { this.fmt = old; }
      return p === null ? item.call(this, L) : p.replace(/[\ue010-\ue013]/g, (x) => this.theOf(up[x.charCodeAt(0) - 0xe010])) + this.theOf(L);
    };
    // (one the machine gives with its number has it already)
    R.counterTarget = function (n) { this.pHas = n.num !== undefined; try { ct.call(this, n); } finally { this.pHas = false; } };
    R.setTarget = function (t, id, kind, ...a) {
      const c = "p@" + this.thmKey(kind ?? ""), p = !this.pHas && !/^sub[ft]/.test(kind) && Object.hasOwn(this.fmt, c) && (kind !== "equation" || t === this.eqText()) ? this.evalFmt(c, {}, true) : null;
      return set.call(this, (p ?? "") + t, id, kind, ...a);
    };
    R.counterText = function (t) {
      const m = /^\u0003(\w+)\u0003/.exec(t), L = m && this.enumOf(m[1]);
      return L?.ref ? this.theOf(L) : text.call(this, m ? t.slice(m[0].length) : t);
    };
  }
  // ---- lines added to the contents and the lists of figures and tables, and captions outside a float
  Object.assign(CMDS, {
    captionof: function (nodes, i, ctx, flow) {
      const [star, j0] = this.star(nodes, i), [k, j1] = this.arg(nodes, j0), [o, j2] = this.opt(nodes, j1), [t, j3] = this.arg(nodes, o ? j2 : j1), kind = this.str(k).trim();
      this.floatKind = Object.hasOwn(CAPS, kind) ? kind : "figure";
      this.caption({ star, kids: o ? [{ t: "s", cmd: "short", kids: o }, ...t] : t }, ctx, flow); return j3;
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
  // ---- (amsmath's \theparentequation: the \theequation around the subequations, of the parent's number.
  //  Every other counter in it stands as it is there, LaTeX's \edef)
  M.parentFormat = function (m) {
    let t = m && this.noArgs(m) ? this.toks2str(m.body) : "\\arabic{equation}";
    const fixed = (c) => c !== "equation" && this.ctrNow(c) !== null && !(c in SEC_LEVEL);
    for (let k = 0, was = ""; k < 9 && t !== was && t.length < 2000; k++) { was = t; t = t.replace(/\\the([A-Za-z]+) ?/g, (x, c) => { const d = fixed(c) && this.getS("m:the" + c); return d && this.noArgs(d) ? this.toks2str(d.body) : x; }); }
    t = t.replace(/\\(arabic|roman|Roman|alph|Alph|fnsymbol) *\{ *([A-Za-z]+) *\}/g, (x, f, c) => (fixed(c) ? labelFill("\\" + f + "*", this.ctrNow(c)) : x));
    return t.replace(/\\@(\w+) *\\c@([a-zA-Z]+)/g, "\\$1{$2}").replace(/(\\(?:arabic|[rR]oman|[aA]lph|fnsymbol) *\{ *)equation\b/g, "$1parentequation");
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
    const known = (s) => s.replace(/(?:\\the *)?\\(?:value|arabic) *\{ *([^{}\\]+?) *\}/g, (m, c) => (this.ctrNow(c) !== null ? "" : m));
    if (!from && r < 0 && /\\(?:value|arabic|the)(?![A-Za-z])/.test(known(src))) { this.mark({ k: "own", kind: "command", name: nm }); return null; }
    return from ? this.str2toks(String(this.regGet(fr))) : raw;
  };
  // a format's text for the renderer, or null
  M.fmtText = function (d, name = "") {
    if (d?.type === "prim" && name.endsWith("footnote")) return "\\" + d.name + " ";   // (\let\thefootnote\relax: that command, the text)
    // (nm: the macros read through, for markFormat)
    const nm = new Set();
    const plain = d && ((d.type === "macro" && !d.delims.length) || (d.type === "lmacro" && d.n === 0));
    // (a macro of the document's in it, one without arguments, read through: \newcommand{\prefix}{A})
    const own = (c) => { const m = this.isFormat(c) || this.counterReg(c.replace(/^the/, "")) >= 0 ? null : this.getS("m:" + c); return (m?.type === "macro" && !m.delims.length) || (m?.type === "lmacro" && m.n === 0) ? m.body : null; };
    let tpl = plain ? this.toks2str(d.body) : null;
    for (let k = 0, was = ""; tpl && k < 9 && tpl !== was && tpl.length < 2000; k++) { was = tpl; tpl = tpl.replace(/\\([A-Za-z@]+) ?/g, (m, c) => { const b = own(c); if (b) nm.add(c); return b ? this.toks2str(b) : m; }); }
    if (nm.size) { const l = this.getS("sb:fd")?.data ?? [], more = [...nm].filter((c) => !l.some(([a, b]) => a === c && b === name)); if (more.length) this.setS("sb:fd", meaning("data", { data: [...l, ...more.map((c) => [c, name])] }), true); }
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
