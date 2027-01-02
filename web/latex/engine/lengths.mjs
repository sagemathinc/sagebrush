// The lengths' code, a chunk of its own (dist/sagebrush-latex-lengths.js, web/build.ts): the document's own lengths
// (\newlength, \newdimen, \newskip, and some of LaTeX's), \setlength and TeX's assignments, \advance, \multiply and
// \divide, sums and \dimexpr, and \kern's, \hskip's and \vskip's amounts; and the boxes with a width or a place of their
// own (\makebox, \parbox, \raisebox), saved boxes and \char. Fetched by the worker only for a document that needs it (a render met
// one, or its text declares one: pipeline.mjs declaresLengths), installed by the host (render.mjs installLengths) and
// then rendered again; the CLI and the tests install it at once.

// (a document's lengths, kept in the context, so a \setlength ends with its group: the sum of a length's parts, pt, em, ex,
//  and the outermost line's and the page height's shares; bad: one the preview can't measure, with the command to say)
const addLen = (x, y, k) => { if (x.bad || y.bad) return x.bad ? x : y; const o = { ...x }; for (const u of Object.keys(y)) o[u] = (o[u] || 0) + k * y[u]; return o; };
// (LaTeX's own lengths a width is often reckoned with, as the standard classes set them)
const LENS = Object.assign(Object.create(null), { "\\tabcolsep": { pt: 6 }, "\\fboxsep": { pt: 3 }, "\\fboxrule": { pt: 0.4 }, "\\arrayrulewidth": { pt: 0.4 }, "\\columnsep": { pt: 10 }, "\\baselineskip": { em: 1.2 } });
// (a \dimexpr or \glueexpr's nesting in an assignment, its parentheses and the expressions inside it together: past
//  this, the assignment isn't read (the text after the register shows) and that is said)
export const EXPR_DEPTH = 32;
// (the lengths of a document looked up in its text for its headings' afterskips; a heading by any further one, as before)
const SET_NAMES = 16;
// (those of them that are glue, TeX's \skip registers and LaTeX's \newskip and \newlength ones, so an assignment to one
//  reads "plus" and "minus" parts; the rest are \dimen's, and \textwidth=300pt Plus 1pt shows "Plus 1pt", as in TeX)
const SKIPS = new Set(["baselineskip", "parskip", "lineskip", "topskip", "parfillskip", "abovedisplayskip", "belowdisplayskip",
  "abovedisplayshortskip", "belowdisplayshortskip", "abovecaptionskip", "belowcaptionskip", "topsep", "partopsep", "itemsep", "parsep",
  "floatsep", "textfloatsep", "intextsep", "dblfloatsep", "dbltextfloatsep", "medskipamount", "bigskipamount", "multicolsep", "headwidth"]);
const TRUE_UNITS = ["pt", "mm", "cm", "in", "bp", "pc", "sp", "dd", "cc", "px"], UNITS = ["true", "em", "ex", ...TRUE_UNITS, "mu"], FILS = ["filll", "fill", "fil"];
const LINE = /^\\(?:textwidth|linewidth|columnwidth|hsize)$/;
// (points in TeX's 65536ths: a decimal rounded to one, a product or a quotient cut)
const inSp = (v, r) => Math.trunc(v * 65536 + Math.sign(v) * r) / 65536;

/** The renderer's methods; the second argument is what they use of render.mjs. */
export function install(proto, { CMDS, LENGTHS, SIZE_EM, PT, CAT, isCs, catOf, codeOf, cssDim, esc, Flow, boxCost, fitsBoxes }) {
  // (the boxes with a width or a place of their own, fancybox's frames, saved boxes and \char: CMDS's go through R.boxed, so what another
  //  chunk wraps around one holds in either order)
  const framed = (cls) => function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-fbox ' + cls + '">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; };
  const BOXED = {
    makebox(nodes, i, ctx, flow) { return this.makebox(nodes, i, ctx, flow, false); },
    framebox(nodes, i, ctx, flow) { return this.makebox(nodes, i, ctx, flow, true); },
    shadowbox: framed("shadow"), doublebox: framed("double"), ovalbox: framed("oval"), Ovalbox: framed("oval"),
    parbox(nodes, i, ctx, flow) {
      let j = i, o, pos = "c", h = null, ipos = null;
      [o, j] = this.opt(nodes, j); if (o) pos = this.str(o).trim()[0] || "c";
      [o, j] = this.opt(nodes, j); if (o) h = this.dim(o, ctx);
      [o, j] = this.opt(nodes, j); if (o) ipos = this.str(o).trim()[0] || null;
      const [w, j2] = this.arg(nodes, j); const [a, j3] = this.arg(nodes, j2);
      const width = this.dim(w, ctx) || "auto";
      const f = new Flow(false); this.group(a, Object.assign({}, ctx, { boxw: this.boxw(w, ctx), pctw: undefined, st: Object.assign({}, ctx.st, { al: "" }) }), f);
      const inner = f.finish().join("");
      const ip = ipos || pos;
      flow.html('<span class="parbox va-' + esc(pos === "m" ? "c" : pos) + '" style="width:' + width + (h ? ";height:" + h : "") + '"><span class="pbin ip-' + esc(ip === "m" ? "c" : ip) + '">' + inner + "</span></span>", ctx.st);
      return j3;
    },
    raisebox(nodes, i, ctx, flow) { const [d, j] = this.arg(nodes, i); let j2 = j, o; [o, j2] = this.opt(nodes, j2); [o, j2] = this.opt(nodes, j2); void o; const [a, j3] = this.arg(nodes, j2); flow.html('<span style="display:inline-block;position:relative;bottom:' + (this.dim(d, ctx, true) || "0") + '">' + this.inline(a, this.inBox(ctx)) + "</span>", ctx.st); return j3; },
    // saved boxes (the correctness review's digest, gap 3: they were dropped, silently): \sbox{\name}{text}, \savebox{\name}[width][pos]{text}
    // (as \makebox), and lrbox (the environments) kept, and \usebox{\name} shows the box; one never saved shows nothing,
    // as TeX's empty box, and check says so
    sbox(nodes, i, ctx) { const [a, j0] = this.arg(nodes, i), [b, j] = this.arg(nodes, j0); this.saveBox(a, () => this.inline(b, ctx)); return j; },
    savebox(nodes, i, ctx) { const [a, j0] = this.arg(nodes, i); let j = j0; this.saveBox(a, () => { const f = new Flow(true); j = this.makebox(nodes, j0, ctx, f, false); return f.inlineHtml(); }); return j; },
    usebox(nodes, i, ctx, flow) {
      const [a, j] = this.arg(nodes, i), b = this.boxes.get(this.boxName(a));
      if (!b) { this.problem("box", "\\usebox of a box not saved: " + this.boxName(a)); return j; }
      // (every copy within one budget, BOX_MAX, checked before it's made: a box copied into a box, again and again, would
      //  double each time (the correctness review, BOX653-EXPAND-1); its SageTeX items too, each once in the box (a box doubled into itself
      //  with no HTML still doubled them, BOX653-EXPAND-1's residual); past it, left out, said once)
      const cost = boxCost(b);
      if (!fitsBoxes(this.boxUsed, cost)) { if (!this.boxOver) { this.boxOver = true; this.problems.push({ kind: "box", name: "saved boxes left out from here on: over the budget for their copies", at: this.lastPos }); } return j; }
      this.boxUsed += cost;
      // (its SageTeX seen as where it's used is: shown in the body, held in a field or another box until those are, never
      //  in the preamble (the hardening review, BOX653-SAGE-CAPTURE-1))
      for (const k of b.keys) this.sageSeen(k);
      flow.html(b.h, ctx.st); return j;
    },
    symbol(nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const c = this.charCode(this.str(a)); if (c !== null) flow.text(String.fromCodePoint(c), ctx.st); return j; },
    char(nodes, i, ctx, flow) { let s = "", j = i + 1; while (j < nodes.length && nodes[j].t === "x" && !isCs(nodes[j].v) && catOf(nodes[j].v) !== CAT.SPACE && /["'`0-9A-Fa-f]/.test(String.fromCodePoint(codeOf(nodes[j].v)))) { s += String.fromCodePoint(codeOf(nodes[j].v)); j++; } if (this.isSp(nodes[j])) j++; const c = this.charCode(s); if (c !== null) flow.text(String.fromCodePoint(c), ctx.st); return j - 1; },
  };
  proto.boxed = function (nm, ...a) { return BOXED[nm].apply(this, a); };
  proto.charCode = function (s) {
    s = s.trim(); let m;
    if ((m = /^"([0-9A-Fa-f]+)$/.exec(s))) return parseInt(m[1], 16) <= 0x10ffff ? parseInt(m[1], 16) : null;
    if ((m = /^'([0-7]+)$/.exec(s))) return parseInt(m[1], 8);
    if ((m = /^`\\?(.)$/u.exec(s))) return m[1].codePointAt(0);
    if ((m = /^([0-9]+)$/.exec(s))) return parseInt(m[1], 10) <= 0x10ffff ? parseInt(m[1], 10) : null;
    return null;
  };
  proto.makebox = function (nodes, i, ctx, flow, framed) {
    let j = i, o, w = null, pos = "c";
    [o, j] = this.opt(nodes, j); if (o) w = this.dim(o, ctx); const wide = w && o;
    if (o) { const [p, j2] = this.opt(nodes, j); if (p) { pos = this.str(p).trim()[0] || "c"; j = j2; } }
    const [a, j3] = this.arg(nodes, j);
    const al = pos === "l" ? "left" : pos === "r" ? "right" : pos === "s" ? "justify" : "center";
    flow.html('<span class="' + (framed ? "tex-fbox mkbox" : "mkbox") + '" style="' + (w ? "width:" + w + ";" : "") + "text-align:" + al + '">' + this.inline(a, this.inBox(ctx, wide)) + "</span>", ctx.st);
    return j3;
  };
  // (a length register given as an amount, \kern\parindent or \hspace{\parindent}: the preview doesn't keep registers'
  //  values, so the register is said, as it was before such registers went quiet in the text, and the space is none)
  // (\hspace{\parindent}, \vspace{-\baselineskip}: an amount the preview can't size, a register other than the widths
  //  cssDim knows, said; a written amount it can't read stays as before)
  proto.unknownLength = function (a, css) {
    if (css) return;
    const m = /^[-+\s]*(?:[0-9.]+\s*|\\numexpr[-\s\d]+\\relax\s*)?\\([A-Za-z@]+)\s*(?:(?:\\relax|plus|minus)[^]*)?$/i.exec(typeof a === "string" ? a : this.str(a));
    if (m && LENGTHS.has(m[1])) this.problem("command", m[1]);
  };
  // (\addvspace: the larger of it and the space before it)
  CMDS.addvspace = function (nodes, i, ctx, flow) {
    const k = CMDS.vspace.call(this, nodes, i, ctx, flow), it = flow.cur().items, [b, a] = [1, 2].map((n) => /^<div class="vsp" style="height:([^"]*)"><\/div>$/.exec(it[it.length - n])?.[1]);
    if (a && b) it.splice(-2, 2, '<div class="vsp" style="height:max(' + a + "," + b + ')"></div>');
    return k;
  };
  // (\hangindent: every line of its paragraph but the first further in, or, \hangafter 0, all; another number of lines, or a
  //  length from the right: not drawn)
  const hang = (flow, w, n) => { flow.hang = Object.assign((f) => (!w || n === "no" ? "" : ' style="padding-left:' + w + (n ? "" : ";text-indent:" + (f.pni ? "calc(0em - " : "calc(1.5em - ") + w + ")") + '"'), { w, n }); };
  CMDS.hangindent = function (nodes, i, ctx, flow) { const tok = this.toks(nodes); let k = i + 1; while (tok(k) === " ") k++; const [d, j] = this.dimen(nodes, tok(k) === "=" ? k : i, ctx, false, true); hang(flow, /-/.test(d) ? "" : d, flow.hang?.n); return j; };
  for (const [name, n] of [["all", "all"], ["no", "no"], ["one", ""]]) CMDS["sb@hang" + name] = (nodes, i, ctx, flow) => { hang(flow, flow.hang?.w, n); return i; };
  // (TeX's <dimen>, <glue> and number, read as TeX reads them, for every length: an argument's text, an assignment, \kern's
  //  amount. tok(k): the k-th token, a character, "\\name" or " ". A sign or several, then digits with a point or comma and
  //  one unit in either case (true allowed), or a register or an expression with or without a number before it; one space
  //  after a unit is the amount's. A length is the sum of its parts, pt, em (of the text's own size, so it stays as long in
  //  another), and the line's and the page height's shares; { bad } what the preview doesn't keep, with the command to say)
  proto.scan = function (tok, ctx) {
    const at = { deep: false, open: false }, R = this;
    const sp = (k) => { while (tok(k) === " ") k++; return k; };
    const word = (k, w) => { k = sp(k); for (const c of w) if ((tok(k++) ?? "").toLowerCase() !== c) return -1; return k; };
    const signs = (k) => { let g = 1; for (k = sp(k); tok(k) === "-" || tok(k) === "+"; k = sp(k + 1)) if (tok(k) === "-") g = -g; return [k, g]; };
    const digits = (k) => { let s = "", dot = false; for (; ; k++) { const c = tok(k); if (c && /^\d$/.test(c)) s += c; else if (!dot && (c === "." || c === ",")) { dot = true; s += "."; } else break; } return [k, s === "" ? null : Math.min(2147483647, parseFloat(s) || 0)]; };
    // ([the index after it, its sign, the number or null]: digits, or a \numexpr, its value worked out by the machine, "-5\relax")
    const number = (k0) => {
      let [k, g] = signs(k0), n; const x = tok(k) === "\\numexpr"; if (x) { const [j, s] = signs(k + 1); k = j; g *= s; }
      [k, n] = digits(k); return [x && tok(k) === "\\relax" ? k + 1 : k, g, n];
    };
    const value = (nm) => {
      if (nm === "\\textheight") return { page: 1 };
      const x = LINE.test(nm) ? ctx?.boxw ?? { line: 1 } : R.paperLen?.(nm) ?? R.lenOf(nm, ctx);
      return x ?? (LENGTHS.has(nm.slice(1)) ? { bad: nm.slice(1), reg: true } : null);
    };
    // (each: [the index after it, its value], or null where there is none)
    const amount = (k0, fil, d) => {
      let [k, g, n] = number(k0); k = n === null ? k : sp(k); g *= n ?? 1;
      const c = tok(k) ?? "";
      if (c === "\\dimexpr" || c === "\\glueexpr") {
        const e = expr(k + 1, c === "\\glueexpr", d + 1); if (!e) return null;
        const r = sp(e[0]); if (tok(r) === "\\relax") return [r + 1, addLen({}, e[1], g)]; at.open = true; return [e[0], addLen({}, e[1], g)];
      }
      if (n !== null && c === "\\sb@zpt") return [k + 1, { pt: g }];
      if (c[0] === "\\" && c.length > 1) { const v = value(c); return v && [k + 1, addLen({}, v, g)]; }
      if (n === null) return null;
      for (let u of fil ? FILS.concat(UNITS) : UNITS) {
        let e = word(k, u); if (e < 0) continue;
        if (u === "true") { for (u of TRUE_UNITS) if ((e = word(k + 4, u)) >= 0) break; if (e < 0) return null; }
        const v = FILS.includes(u) ? {} : u === "em" || u === "ex" || u === "mu" ? { em: g * { em: 1, ex: 0.43, mu: 1 / 18 }[u] * R.fontEm(ctx) } : { pt: inSp(g * PT[u], u === "pt" ? 0.5 : 1e-4) };
        return [tok(e) === " " ? e + 1 : e, v];
      }
      return null;
    };
    // (a glue register, or a \glueexpr, alone or signed at k is the whole of a glue, as TeX reads it: "\hskip\parskip plus
    //  1 inch" prints "plus 1 inch"; a dimension's, or a multiple of either, goes on (#13760))
    const whole = (k) => { const c = tok(signs(k)[0]) ?? ""; return c === "\\glueexpr" || c[0] === "\\" && (SKIPS.has(c.slice(1)) || !!R.lenNames.get(c)); };
    const stretch = (e, d) => { for (const w of ["plus", "minus"]) { const k = word(e[0], w), s = k < 0 ? null : amount(k, true, d); if (s) e = [s[0], addLen(e[1], { flex: 1 }, 1)]; } return e; };
    // (a whole number, calc's \real{0.5}, or a decimal as calc allows)
    const num = (k) => {
      k = sp(k); const real = tok(k) === "\\real"; if (real) { k = sp(k + 1); if (tok(k) !== "{") return null; k++; }
      const [e, g, n] = number(k); if (n === null) return null;
      if (real && tok(sp(e)) !== "}") return null;
      return [real ? sp(e) + 1 : e, g * n];
    };
    const expr = (k, glue, d) => {
      if (d > EXPR_DEPTH) { at.deep = true; return null; }
      let sum = null, g = 1;
      for (;;) {
        let [q, s] = signs(k), e;
        if (tok(q) === "(") { e = expr(q + 1, glue, d + 1); if (!e || tok(sp(e[0])) !== ")") return null; e = [sp(e[0]) + 1, addLen({}, e[1], s)]; }
        else { e = amount(k, false, d); if (!e) return null; if (glue) e = stretch(e, d); }
        for (q = sp(e[0]); tok(q) === "*" || tok(q) === "/"; q = sp(e[0])) { const n = num(q + 1); if (!n || (tok(q) === "/" && !n[1])) return null; e = [n[0], addLen({}, e[1], tok(q) === "/" ? 1 / n[1] : n[1])]; }
        sum = sum ? addLen(sum, e[1], g) : addLen({}, e[1], g);
        if (tok(q) !== "+" && tok(q) !== "-") return [e[0], sum];
        g = tok(q) === "-" ? -1 : 1; k = q + 1;
      }
    };
    return { at, sp, word, amount, stretch, whole, expr, num };
  };
  // (the nodes' tokens for scan; a group is none)
  proto.toks = function (nodes) { return (k) => { const n = nodes[k]; return !n || n.t !== "x" ? undefined : isCs(n.v) ? "\\" + this.I.name(n.v) : catOf(n.v) === CAT.SPACE ? " " : String.fromCodePoint(codeOf(n.v)); }; };
  // (an expression not ended by its \relax, read by the grammar to where it stops, is said, as where TeX ends it may
  //  differ; so is one nested too deep to read)
  proto.sayScan = function (at, nm) {
    if (at.deep) this.problem("expansion", nm + ": a \\dimexpr or \\glueexpr nested more than " + EXPR_DEPTH + " deep, not read");
    else if (at.open) this.problem("lengthexpr", nm.slice(1));
  };
  // (the text's size against the document's: a length's em is the size's where it is set)
  proto.fontEm = function (ctx) { const s = ctx?.st; return SIZE_EM[(s?.size === "=" ? s.inh : s?.size) || ""] ?? 1; };
  // (a length register met in the text: an assignment, \textwidth=10pt or \parskip 4pt plus 1pt or \textwidth=\linewidth,
  //  read whole and shown as nothing, as TeX shows nothing; a register alone, a command's argument the preview didn't
  //  read, shows nothing too)
  // (op: \advance's, \multiply's and \divide's, "by" and an amount or a number after the length; the number the machine's)
  proto.lengthAssign = function (nodes, i, ctx, op) {
    const tok = this.toks(nodes), s = this.scan(tok, ctx), nm = this.I.name(nodes[i].v), own = "\\" + nm, glue = SKIPS.has(nm) || this.lenNames.get(own);
    let j = s.sp(i + 1), e;
    const eq = !op && tok(j) === "="; if (eq) j++;
    if (op) { const w = s.word(j, "by"); if (w >= 0) j = w; }
    if (op && op !== "advance") {
      e = s.num(j); if (!e) return i;
      const x = this.lenOf(own, ctx); if (x && (e[1] || op !== "divide")) { const y = addLen({}, x, op === "divide" ? 1 / e[1] : e[1]); if (y.pt) y.pt = inSp(y.pt, 1e-4); this.setLen(ctx, own, y); }
      return tok(e[0]) === "\\relax" ? e[0] : e[0] - 1;
    }
    e = s.amount(j, false, 0); if (e && glue && !s.whole(j)) e = s.stretch(e, 0);
    this.sayScan(s.at, own);
    if (!e) { if (this.lenNames.has(own)) { this.problem("command", nm); this.setLen(ctx, own, { bad: nm }); } return eq ? j - 1 : i; }
    this.setLen(ctx, own, e[1], op === "advance");
    return e[0] - 1;
  };
  // (a length of the document's own, or one of LENS, set to the length x, or added to it with plus. Others as before)
  proto.setLen = function (ctx, nm, v, plus) {
    const y = this.lenOf(nm, ctx); if (!y) return;
    const x = Array.isArray(v) ? this.len(this.str(v), ctx) : v;
    const e = { x: !x || x.reg ? { bad: "setlength" } : plus ? addLen(y, x, 1) : x, n: this.lenSet = (this.lenSet || 0) + 1 };
    if (this.glob) this.lensG = Object.assign(Object.create(null), this.lensG, { [nm]: e });
    ctx.lens = Object.assign(Object.create(null), ctx.lens, { [nm]: e });
  };
  // (the last one set of the group's and \global's)
  proto.lenOf = function (nm, ctx) { const l = ctx?.lens?.[nm], g = this.lensG?.[nm]; return (g && !(l?.n > g.n) ? g : l)?.x ?? (this.lenNames.has(nm) ? {} : LENS[nm]); };
  // (an argument's text as a length, a sum of amounts too, calc's and \dimexpr's; null for what isn't read)
  proto.len = function (t, ctx) {
    if (t.length > 200) return null;
    const T = t.match(/\\[A-Za-z@]+|\s+|[^]/gu) ?? [], s = this.scan((k) => (/^\s/.test(T[k] ?? "") ? " " : T[k]), ctx), e = s.expr(0, true, 1);
    let k = e && s.sp(e[0]); if (e && T[k] === "\\relax") k = s.sp(k + 1);
    return e && k >= T.length ? e[1] : null;
  };
  // (a heading's afterskip given by a length of the document's, \gap, -\gap or .5\gap: run in where it isn't above zero.
  //  Only where nothing can have made it another than the one read: its text names it in its declaration, in one \setlength
  //  to a number and a unit, met by now, and in \@startsection's arguments, and nowhere else. Any other, as before)
  proto.gapRunin = function (s, ctx, was) {
    const [, g, f, nm, glue] = /^\s*([-+\s]*)(\d*\.?\d*)\s*(\\[A-Za-z@]+)\s*(?:\\relax\s*|((?:plus|minus)\b[^\\]*))?$/.exec(s) ?? [];
    if (!this.lenNames.has(nm) || !(ctx.lens?.[nm] || this.lensG?.[nm]) || (glue && !f)) return was;
    const set = this.onlySet(nm); if (!set) return was;
    // (an amount TeX may round to nothing isn't decided here)
    const x = +set[2].replace(",", ".") * (f ? +f : 1);
    return x && !(x > (/^sp$/i.test(set[3]) ? 1 : 0.001)) ? was : x === 0 || (set[1] === "-") !== (g.split("-").length % 2 === 0);
  };
  // (a length's one \setlength in the text, its sign, number and unit; null where the text names it anywhere else, as
  //  \gap or by a name put together, \csname gap\endcsname. The word alone, or one in a comment, is none. The text is
  //  searched once for each length in a render, whatever the number of headings, and for the first SET_NAMES lengths only)
  proto.onlySet = function (nm) {
    const memo = (this.setOnce ??= new Map()); if (memo.has(nm)) return memo.get(nm);
    if (memo.size >= SET_NAMES) return null;
    // (a line whose % may not start a comment is kept whole)
    const code = (this.srcCode ??= (this.opts.src?.() ?? "").replace(/^.*%.*\n?/gm, (l) => (/\\(?:url|href|path|verb|lstinline|catcode)/.test(l) ? l : l.replace(/(?<!\\)%[^]*$/, ""))));
    // (the names the text puts together: [the name as a pattern, whether any part of it is known])
    const made = (this.srcMade ??= [...code.matchAll(/\\csname\b(.*?)\\endcsname|\\(?:@name(?:use|def)|cs[a-z]+|letcs|ifcs[a-z]*|UseName|ExpandArgs)\b\s*(?:\{([^{}]*)\})?/g)].map((m) => {
      const parts = (m[1] ?? m[2] ?? "#1").trim().split(/#+\d|\\[A-Za-z@]+\s*|[^A-Za-z@]+/); return [new RegExp("^" + parts.join(".*") + "$"), parts.some(Boolean)];
    }));
    const w = nm.slice(1), N = "(?<!\\\\)(?:\\\\\\\\)*\\\\" + w + "(?![A-Za-z@])", A = "\\s*\\{(?:[^{}]|\\{[^{}]*\\})*\\}", all = (re) => [...code.matchAll(new RegExp(re, "g"))];
    const set = [...code.matchAll(new RegExp("\\\\setlength\\s*(?:\\{\\s*\\\\" + w + "\\s*\\}|\\\\" + w + "(?![A-Za-z@]))\\s*\\{\\s*([-+]?)\\s*(\\d+[.,]?\\d*|[.,]\\d+)\\s*(?:true\\s*)?(pt|em|ex|mm|cm|in|bp|pc|dd|cc|sp)(?![a-z])(?:\\s*(?:plus|minus)[^{}\\\\]*)?\\s*\\}", "gi"))].filter((m) => m[0].startsWith("\\setlength") && m[0].includes(nm));
    const known = all("\\\\new(?:length|dimen|skip)\\s*\\{?\\s*\\\\" + w + "(?![A-Za-z@])").length + all("\\\\@startsection(?:" + A + "){4}\\s*\\{[^{}]*\\\\" + w + "(?![A-Za-z@])").length;
    const built = made.some(([re, part]) => part && re.test(w)) || (made.some(([, part]) => !part) && all("[{,=]\\s*" + w + "\\s*[},=\\\\]").length > 0);
    const r = set.length === 1 && all(N).length === known + 1 && !built ? set[0] : null;
    memo.set(nm, r); return r;
  };
  // (an argument's text for CSS: of a named length or a sum, its parts')
  proto.dimText = function (s, ctx, abs) {
    const x = this.len(s, ctx);
    if (x && !x.bad) return this.css(x, ctx, abs);
    if (x && !x.reg) this.problem("command", x.bad);
    // (half of a length that isn't known isn't half a point; a known one's share, less something not read, is kept)
    return /^\s*[-+]?[\d.]+\s*\\(?!(?:textwidth|linewidth|columnwidth|hsize|textheight)(?![A-Za-z@]))/.test(s) ? null : cssDim(s);
  };
  // (a line's share: of the box the text is in, whose width is boxw, or pctw for a box that isn't the line (\makebox's);
  //  boxes as wide as their text (pctw "none"), where CSS has no share, and heights: against article's 345pt, or a slide's text)
  //  (a box in a column whose width isn't known, beside columns as wide as their text: its part of that column, own; the
  //   outermost line's share there is against 345pt)
  proto.css = function (x, ctx, abs) {
    const W = this.textPt?.() ?? 345;
    let line = x.line || 0, pt = x.pt || 0, em = x.em || 0; const b = ctx?.pctw ?? ctx?.boxw ?? { line: 1 }, own = x.own && b.own && !abs, q = own ? x.own / b.own : line / b.line;
    if (own) { pt += W * line; line = 0; } else if ((x.own || line) && (abs || typeof b === "string" || !b.line)) { pt += W * (line + (x.own || 0)); line = 0; }
    if (own || line) { pt -= q * (b.pt || 0); em -= q * (b.em || 0); line = q; }
    em /= this.fontEm(ctx); if (Math.abs(em) < 5e-4) em = 0;
    const lone = Math.abs(pt) < 0.005 && !em && !x.page, at = (v, m) => Math.max(-m, Math.min(m, v));
    const parts = [line && at(line * 100, lone ? 100 : 1000).toFixed(2) + "%", x.page && cssDim(x.page + "\\textheight"), Math.abs(pt) >= 0.005 && at(pt, 2000).toFixed(2) + "pt", em && at(em, 200).toFixed(3) + "em"].filter(Boolean);
    return parts.length > 1 ? "calc(" + parts.join(" + ") + ")" : parts[0] ?? "0.00pt";
  };
  // (the width of a box, for the lengths used in it: the outermost line's share and a fixed part)
  proto.boxw = function (a, ctx) {
    const s = typeof a === "string" ? a : this.str(a), x = this.len(/^\s*[\d.]+\s*$/.test(s) ? s + "\\linewidth" : s, ctx);
    return x && !x.bad && (x.own || x.line > 0 || x.pt > 0 || x.em > 0) ? { line: x.line || 0, own: x.own, pt: x.pt || 0, em: x.em || 0 } : ctx.boxw;
  };
  // (\the of a length of the document's, as TeX writes a dimension; one whose value here isn't only points, or with a
  //  stretch, is said)
  proto.theLen = function (nm, ctx) {
    const x = this.lenOf("\\" + nm, ctx);
    if (Object.keys(x).some((k) => k !== "pt" && x[k])) { this.problem("command", nm); return ""; }
    const v = Math.round((x.pt || 0) * 65536), a = Math.abs(v); let s = 10 * (a % 65536) + 5, d = 10, r = "";
    do { if (d > 65536) s += 32768 - 50000; r += Math.floor(s / 65536); s = 10 * (s % 65536); d *= 10; } while (s > d);
    return (v < 0 ? "-" : "") + Math.floor(a / 65536) + "." + r + "pt";
  };
  // (\kern's, \hskip's and \vskip's amount after i, with its stretch and shrink for glue: [the amount for CSS or "", the
  //  index of its last node]. What follows is text: \vskip\z@ B (#13720), \kern0pt plus2 (a kern takes no stretch) and a
  //  second plus after a skip's. A register the preview doesn't keep is said, its amount "")
  proto.dimen = function (nodes, i, ctx, glue = true, abs = false) {
    const s = this.scan(this.toks(nodes), ctx); let d = s.amount(i + 1, false, 0);
    this.sayScan(s.at, "\\" + (this.csName(nodes[i]) ?? ""));
    if (!d) return ["", i];
    if (glue && !s.whole(i + 1)) d = s.stretch(d, 0);
    if (d[1].bad) this.problem("command", d[1].bad);
    return [d[1].bad ? "" : this.css(d[1], ctx, abs), d[0] - 1];
  };
}
