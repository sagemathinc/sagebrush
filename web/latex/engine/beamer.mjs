// Beamer's slides and overlays for the renderer (render.mjs), as a lazy chunk of the worker's own
// (dist/sagebrush-latex-beamer.js, web/build.ts), fetched only by a document that needs it (the class beamer, or an
// overlay command): a document without slides never pays for it. The CLI and the tests install it at once.
// It imports nothing, so the chunk has no copy of the renderer: what it needs of render.mjs comes in install()'s
// arguments, the Renderer's prototype, its command table and {esc, OV_STEPS_MAX, labelFill, charNode}.
// a beamer slide's box (style.ts .slide): the class's aspectratio (beamer's paper sizes, in mm) and its type size as a share
// of the slide's width (--sfs, in cqw: the slide is a size container); 11pt and 4:3 (128 x 96 mm) unless given
const ASPECTS = { "1610": [160, 100], "169": [160, 90], "149": [140, 90], "141": [148.5, 105], "54": [125, 100], "43": [128, 96], "32": [135, 90] };
const slidePaper = (opt) => { const m = /aspectratio\s*=\s*(\d+)/.exec(opt || ""); return ASPECTS[m && Object.hasOwn(ASPECTS, m[1]) ? m[1] : "43"]; };
const slideType = (opt) => { const m = /(^|,)\s*(8|9|10|11|12|14|17|20)pt\s*(,|$)/.exec(opt || ""); return m ? +m[2] : 11; };
function slideStyle(opt) {
  const [w, h] = slidePaper(opt);
  const size = slideType(opt);
  // (--spx: one pixel of a plot as a share of the slide's width, in cqw (a plot's SVG is 100 px to the inch, figsize's
  //  unit): a plot in a slide is as wide, relative to the slide, as in the PDF, in the preview and in Present alike
  //  (William's L1, Nov 10; style.ts, page.ts))
  return "aspect-ratio:" + w + "/" + h + ";--sfs:" + (size * 0.3528 / w * 100).toFixed(3) + ";--spx:" + (25.4 / 100 / w * 100).toFixed(4);
}
// (a millimetre in points; and Computer Modern Sans's em, in points, at the sizes of each class option's \tiny ... \Huge, as
//  pdfLaTeX gives them: a hex digit of TYPE says which of EMS)
const MM = 2.84528, EMS = [5.313, 6.375, 7.438, 8.5, 9.25, 10, 10.95, 11.75, 14.1, 16.25, 19.5, 23.4, 28.08, 33.69, 40.43, 48.51];
const TYPE = { 8: "0012356789", 9: "0123456789", 10: "02345789ab", 11: "13456789ab", 12: "1356789abb", 14: "135789abcd", 17: "35789abcde", 20: "5789abcdef" };
let esc, OV_STEPS_MAX, colWidth, SIZE_EM, labelFill, charNode;
// (a number in a format: a letter or a Roman numeral below 1 is nothing)
const fill = (g, v) => (v < 1 && g !== "arabic" ? "" : labelFill("\\" + g + "*", v));
export function install(proto, CMDS, deps) {
  // (beamer's column alignments: the last of t, T, b, c in the options)
  const colAlign = (op) => { let a = ""; for (const x of op.split(",")) if (/^\s*[tTbc]\s*$/.test(x)) a = x.trim(); return a; };
  ({ esc, OV_STEPS_MAX, colWidth, SIZE_EM, labelFill, charNode } = deps);
  Object.assign(proto, {
    // a beamer frame as a slide: \begin{frame}<spec>[options]<spec>{title}{subtitle}, or \frametitle / \framesubtitle
    // at its top level. Its overlays are all shown (every step at once). The slide's size is the class's aspectratio
    // (4:3 unless given); its type scales with its width (style.ts)
    frame(kids, ctx, flow) {
      let j = this.spec(kids, -1), o;
      [o, j] = this.opt(kids, j); const fopts = o ? this.str(o) : "";
      j = this.spec(kids, j);
      const grp = (i) => { let k = i + 1; while (k < kids.length && this.isSp(kids[k])) k++; return kids[k] && kids[k].t === "g" ? k : -1; };
      let title = null, sub = null, g = grp(j);
      if (g >= 0) { title = kids[g].kids; j = g; g = grp(j); if (g >= 0) { sub = kids[g].kids; j = g; } }
      const body = [], rest = kids.slice(j + 1);
      for (let i = 0; i < rest.length; i++) {
        const nm = this.csName(rest[i]);
        if (nm === "frametitle" || nm === "framesubtitle") {
          const k0 = this.spec(rest, i); const [, k1] = this.opt(rest, k0); const [a, k2] = this.arg(rest, k1);
          if (nm === "frametitle") title = a; else sub = a;
          i = k2; continue;
        }
        body.push(rest[i]);
      }
      const n = this.frameList.length + 1;
      this.frameList.push({ n, title: title ? this.str(title).replace(/\s+/g, " ").trim() : "", at: this.lastPos });
      // (a frame option: a key of its own, or key=true (keyval's way); not a value: [label=standout] and
      //  [label={a,standout}] are no standout frame)
      const has = (k) => optList(fopts).some(([key, v]) => key === k && (v === null || v === "true"));
      const plain = has("plain"), S = this.bsec ?? [], M = this.bmetro, so = !!M && has("standout"), col = ctx.bcol, tpl = ctx.btpl ?? {};
      const fc = col?.frametitle, hs = fc && (fc.bg || fc.fg) ? ' style="' + (fc.bg ? "background:" + fc.bg + ";" : "") + (fc.fg ? "color:" + fc.fg : "") + '"' : "";
      // (the frame title, if it has text: a plain frame keeps it, as beamer's [plain] drops only the head, foot and
      //  sidebars; an empty one ({}) draws no title bar)
      const head = title && this.str(title).trim() ? '<header class="slide-title"' + hs + ">" + this.inline(title, ctx) + (sub ? '<div class="slide-subtitle">' + this.inline(sub, ctx) + "</div>" : "") + "</header>" : "";
      // (the theme's furniture: placeholders furnish() fills; the frame's section and subsection, as the headline marks)
      // (its number as the furniture shows it: beamer's frame counter, which [noframenumbering] doesn't step (the hardening review,
      //  FURN644-FRAME-NO-1); the frame's index, data-frame, stays the DOM's)
      // (metropolis: a standout frame isn't counted (its number not shown, its progress the frames so far); a frame
      //  after \appendix is counted in the total, its number and progress bar not shown)
      const app = !!M && this.appendix, num = so || has("noframenumbering") ? this.bnum ?? 0 : (this.bnum = (this.bnum ?? 0) + 1);
      (this.bfr ??= [])[n - 1] = { s: S.length - 1, u: S.length ? S[S.length - 1].subs.length - 1 : -1, num, plain, app, so, head: !!head, tpl };
      const va = /(^|,)\s*t\s*(,|$)/.test(fopts) ? " va-t" : /(^|,)\s*b\s*(,|$)/.test(fopts) ? " va-b" : "";
      const side = !plain && this.bth?.[0] === "sb" && !tpl["sidebar left"];
      const b = this.slideOpen(flow, n, va + (side ? " sbar" : "") + (so ? " mstand" : ""), head, col, so);
      b.tail = "\u0001Bf" + n + "\u0002";   // (filled from furnishShown's, none for a plain frame)
      const inner = flow.open("div", ' class="slide-body"');
      // (the frame's overlays: its specs' and pauses' highest step, and beamer's beamerpauses counter less one (plus), which
      //  + advances and uses and \pause advances: what follows a \pause is shown from plus + 1 on)
      const saved = this.ov; this.ov = { max: 1, plus: 0 };
      // (a standout frame's text: \Large, bold, as metropolis sets it; a \normalsize in it the slide's own size)
      // (the frame a group: a \setbeamercolor in it is its own; its furniture drawn in the colours at its end)
      const bctx = Object.assign({}, ctx, { slide: true, st: Object.assign({}, ctx.st, so ? { size: "sz-Large", b: true } : {}) });
      this.walk(body, bctx, flow);
      this.bfr[n - 1].col = bctx.bcol; this.bfr[n - 1].f = this.fields();
      const steps = Math.min(OV_STEPS_MAX, Math.max(1, this.ov.max));
      this.ov = saved;
      b.attrs += ' data-steps="' + steps + '"';
      this.frameList[n - 1].steps = steps;
      flow.close(inner); flow.close(b);
    },
    // a slide's section: its classes (the theme's too), the document's slide colours (\setbeamercolor{background canvas}
    // and {normal text}), the furniture's placeholders around its title
    // (metropolis: the canvas is normal text's bg unless set; a standout frame is drawn in its palette primary: normal
    //  text's fg as its background, its bg as its text)
    slideOpen(flow, n, cls, head, col, so) {
      const nt = col?.["normal text"], M = !!this.bmetro;
      let bg = col?.["background canvas"]?.bg ?? (M ? nt?.bg : undefined), fg = nt?.fg;
      if (so) { bg = nt?.fg; fg = nt?.bg; }
      return flow.open("section", ' class="slide' + (this.bmetro ? " th-metro" : "") + cls + '" data-frame="' + n + '" id="frame-' + n + '" style="' + slideStyle(this.clsOpt) + (bg ? ";background:" + bg : "") + (fg ? ";color:" + fg : "") + '"', "\u0001Bs" + n + "\u0002\u0001Bh" + n + "\u0002" + head + "\u0001Bp" + n + "\u0002");
    },
    // (a frame's furniture prints the fields as they are when its slide is done)
    fields() { return Object.fromEntries(["title", "author", "institute", "date"].map((k) => [k, this.bshort?.[k] ?? this.meta[k] ?? ""])); },
    // \maketitle outside a frame: a frame of its own, the title page (beamer's user guide); under metropolis not counted
    // and without furniture, as its title page is drawn
    titleFrame(flow, ctx) {
      const n = this.frameList.length + 1, S = this.bsec ?? [], M = !!this.bmetro, side = !M && this.bth?.[0] === "sb" && !ctx.btpl?.["sidebar left"];
      this.frameList.push({ n, title: "", at: this.lastPos, steps: 1 });
      const num = M ? this.bnum ?? 0 : (this.bnum = (this.bnum ?? 0) + 1);
      (this.bfr ??= [])[n - 1] = { s: S.length - 1, u: S.length ? S[S.length - 1].subs.length - 1 : -1, num, plain: M, tpl: ctx.btpl ?? {} };
      const b = this.slideOpen(flow, n, " titlesl" + (side ? " sbar" : ""), "", ctx.bcol); b.attrs += ' data-steps="1"';
      b.tail = "\u0001Bf" + n + "\u0002";
      const inner = flow.open("div", ' class="slide-body"');
      this.titleSeen = true; this.titleMark(flow); this.bfr[n - 1].f = this.fields();
      flow.close(inner); flow.close(b);
    },
    // (metropolis' title page: a rule between the title and the author, the progress bar's colour)
    // (its colour each title page's own: a marker, replaced in the order the title pages come (ruleCol))
    // (an enumerate's [template], \begin{enumerate}[(a)])
    enumOpt(lead, L) {
      const [o, j] = this.opt(lead, -1);
      if (!o || (o.length && this.isChar(o[0], 60))) return lead;
      L.mini = { o, f: o.map((n) => this.enumFmt(n)).findLast(Boolean) ?? null };
      const f = L.mini.f; if (f) L.ref = () => (L.n < 1 && f !== "arabic" ? "" : labelFill("\\" + f + "*", L.n));   // (\theenumi and what \ref gives)
      return lead.slice(j + 1);
    },
    // (a [template]'s token, 1, a, A, i or I outside braces: its counter's format. Every one of them is the number, in the
    //  last one's format, as beamer has it)
    enumFmt(n) { return { 1: "arabic", a: "alph", A: "Alph", i: "roman", I: "Roman" }[[..."1aAiI"].find((c) => this.isChar(n, c.codePointAt(0)))]; },
    // (a label's own nodes with the numbers in it filled in, drawn as any text is: \insertenumlabel and the levels above,
    //  \theenumi, \arabic{enumi}; a [template]'s tokens as n in the format f)
    enumNodes(nodes, Ls, f, n) {
      const lvl = { enumi: 0, enumii: 1, enumiii: 2, insertenumlabel: 0, insertsubenumlabel: 1, insertsubsubenumlabel: 2, theenumi: 0, theenumii: 1, theenumiii: 2 }, out = [];
      const put = (g, v) => { for (const c of fill(g, v)) out.push(charNode(c)); };
      // (under a [template] of the outer list: its template at every number, the item's; \theenumi in its format)
      const outer = (k) => k < Ls.length - 1 && Ls[k]?.mini;
      for (let i = 0; i < nodes.length; i++) {
        const x = nodes[i], c = this.csName(x), of = nodes[i + 1]?.t === "g" ? this.str(nodes[i + 1].kids).trim() : "";
        if (f && this.enumFmt(x)) put(f, n);
        else if (c && Object.hasOwn(lvl, c) && !c.startsWith("enum")) {
          const k = lvl[c], M = outer(k);
          if (M && c.startsWith("insert")) out.push({ t: "g", kids: this.enumNodes(M.o, [], "arabic", Ls[Ls.length - 1].n) }); else put(c.startsWith("the") && Ls[k]?.mini?.f || "arabic", Ls[k]?.n ?? 0);
        }
        else if (/^(arabic|alph|Alph|roman|Roman)$/.test(c ?? "") && /^enumi{1,3}$/.test(of)) { put(c, Ls[lvl[of]]?.n ?? 0); i++; }
        else out.push(x.t === "g" ? { ...x, kids: this.enumNodes(x.kids, Ls) } : x);
      }
      return out;
    },
    // (an item's number as beamer sets it: 1., 1.1, 1.1.1; the item's alone where the theme or \setbeamertemplate{enumerate
    //  items}[circle] draws it in a shape; a template of the document's own; under a [template], the item's number in
    //  that template: (1).1)
    enumLabel(ctx) {
      const Ls = this.lists.filter((x) => x.kind === "enum"), d = Ls.length, L = Ls[d - 1], T = ctx.btpl ?? {};
      const html = (nodes) => this.inline([{ t: "g", kids: nodes }], ctx), num = (x) => fill(x.mini?.f ?? "arabic", x.n);
      if (L.mini) return html(this.enumNodes(L.mini.o, Ls, L.mini.f, L.n));
      const own = T["enumerate " + ["item", "subitem", "subsubitem"][d - 1]] ?? T["enumerate items"];
      if (own?.code) return html(this.enumNodes(own.code, Ls));
      if (own ? own.opt !== "default" : this.enumOwn) return String(L.n);
      const M = Ls.findLast((x) => x.mini)?.mini;
      return d === 1 ? L.n + "." : Ls.map((x, k) => (k || !M ? esc(num(x)) : html(this.enumNodes(M.o, Ls, "arabic", L.n)))).join(".");
    },
    titleRule() { return this.cls === "beamer" && this.bmetro ? '<div class="mrule" style="background:\u0001RC\u0002"></div>' : ""; },
    ruleCol() { const k = (this.rcAt = (this.rcAt ?? -1) + 1); return (this.ruleCols ?? [])[k] ?? "#eb811b"; },
    // metropolis' furniture: its progress bar (under the frame title, at the head or the foot, as its progressbar=
    // says), the frame number at the foot's right (numbering=counter, fraction or none); none on a standout frame,
    // the bar on none after \appendix
    metroPart(w, n) {
      // (a template the document sets itself (\setbeamertemplate{headline} or {footline}) replaces that part: none of ours)
      const M = this.bmetro, fr = this.bfr[n - 1], N = this.bnum ?? 0, tpl = fr.tpl ?? {};
      if (w === "h" && tpl.headline) return "";
      const pc = fr.col?.["progress bar"] ?? {}, pb = () => (fr.app ? "" : '<div class="mprog" style="background:' + (pc.bg ?? "#d6c6b7") + '"><div style="width:' + (N ? Math.min(100, (fr.num / N) * 100) : 0).toFixed(2) + "%;background:" + (pc.fg ?? "#eb811b") + '"></div></div>');
      if (w === "p") return M.bar === "frametitle" && fr.head ? pb() : "";
      if (w === "h") return M.bar === "head" ? pb() : "";
      if (w !== "f") return "";
      const no = fr.app || fr.so || M.num === "none" ? "" : '<div class="mfoot">' + fr.num + (M.num === "fraction" ? "/" + N : "") + "</div>";
      return no + (M.bar === "foot" ? pb() : "");
    },
    // An alert can be the only action, or independent of visibility (<2-| alert@3>).
    overlaySpec(k, t) {
      const [show, alert] = t.split(/\|\s*alert@/), act = /^\s*([a-z]+)@/i.exec(show)?.[1];
      // Every "+" in one specification is the same step: the counter advances once for the whole of it.
      const once = {}, spec = this.ovNorm(show, once);
      return [k, spec, act, alert ? this.ovNorm(alert, once) : act === "alert" ? spec : null];
    },
    ovNorm(t, once) {
      const ov = this.ov;
      const parts = [];
      for (let p of String(t).replace(/\s+/g, "").replace(/^[a-z]+@/i, "").split(",")) {
        // (+ and . : the frame's counter, + advancing it first; +(d) and .(d) offset it)
        p = p.replace(/([+.])(?:\((-?\d+)\))?/g, (_, c, d) => { if (c === "+" && !once?.done) { ov.plus++; if (once) once.done = true; } return String(Math.max(1, Math.max(1, ov.plus) + (d ? +d : 0))); });
        const m = /^(\d*)(?:(-)(\d*))?$/.exec(p);
        if (!m || (!m[1] && !m[3])) continue;
        const a = m[1] ? Math.min(+m[1], OV_STEPS_MAX) : 1, z = m[2] ? (m[3] ? Math.min(+m[3], OV_STEPS_MAX) : null) : a;
        ov.max = Math.max(ov.max, a, z || 0);
        parts.push(m[2] ? a + "-" + (z ?? "") : String(a));
      }
      return parts.length ? parts.join(",") : null;
    },
    // A bare \label is written on step one. An only action skips the whole body on
    // excluded steps, whereas a covered theorem still executes its labels.
    overlayLabel(spec, ctx) {
      const steps = spec ? this.ovNorm(spec) : "1";
      if (!steps || !ctx.only) return !!steps;
      const only = ctx.only.split(",");
      return steps.split(",").some((part) => {
        const [a, b = a] = part.split("-");
        return only.some((p) => {
          const [x, y = x] = p.split("-");
          return +a <= +(y || OV_STEPS_MAX) && +x <= +(b || OV_STEPS_MAX);
        });
      });
    },
    // a frame's content shown on some steps only: mode only (no room otherwise), uncover (its room kept), invisible (hidden
    // on those steps), onlynot (shown on the others); a block's content in a div, an inline one in a span
    ovWrap(a, spec, mode, ctx, flow) {
      if (!spec) { if (mode === "invisible") flow.html('<span class="invisible">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); else if (mode !== "onlynot") this.walk(a, ctx, flow); return; }
      const attrs = ' class="ov" data-ov="' + esc(spec) + '" data-ovm="' + mode + '"';
      if (a.some((x) => x.t === "e" || this.csName(x) === "par" || x.t === "V")) { const b = flow.open("div", attrs); this.walk(a, ctx, flow); flow.close(b); }
      else flow.html("<span" + attrs + ">" + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st);
    },
    // (beamer: columns side by side, each a minipage of its width)
    //  [t] aligns their first lines' baselines, [T] their tops, [b] their last lines' baselines, [c] their middles (the
    //  last of these given wins; none: the class's [t], else [c]); an overlay spec and the row's width (onlytextwidth,
    //  totalwidth=) are beamer.mjs's, columnsRow. Each column a column environment or beamer's short
    //  form, \column<overlay>[pos]{width} to the next \column or the end, a group of its own (its \bfseries and
    //  \color not the next one's); a column's [pos] its own alignment, its overlay its content's (its room kept)
    columnEnv(n, c2, flow) {
      if (n.env === "column") { const [js, spec, act] = this.ovSpec(n.kids, -1), [po, j] = this.opt(n.kids, js), [w, j2] = this.arg(n.kids, j); this.column(n.kids.slice(j2 + 1), po, w, spec, act, c2, flow); return; }
      const [o, j0, attrs = ' class="bcols"'] = this.columnsRow ? this.columnsRow(n.kids, c2) : this.opt(n.kids, this.spec(n.kids, -1));
      const al = colAlign(o ? this.str(o) : "") || (/(^|,)\s*t\s*(,|$)/.test(this.clsOpt || "") ? "t" : "c");
      const b = flow.open("div", attrs);
      c2.colAl = al;
      const kids = n.kids.slice(j0 + 1), at = [];
      for (let k = 0; k < kids.length; k++) if (this.csName(kids[k]) === "column") at.push(k);
      if (!at.length) this.walk(kids, c2, flow);
      else {
        this.walk(kids.slice(0, at[0]), c2, flow);
        at.forEach((k, q) => {
          const [js, spec, act] = this.ovSpec(kids, k), [po, j] = this.opt(kids, js), [w, j2] = this.arg(kids, j);
          this.column(kids.slice(j2 + 1, q + 1 < at.length ? at[q + 1] : kids.length), po, w, spec, act, Object.assign({}, c2, { st: Object.assign({}, c2.st) }), flow);
        });
      }
      flow.close(b); return;
    },
    // a beamer column: a minipage of its width; its [pos], if given, its alignment in the row (else the row's)
    // (its alignment its [pos], else the row's (an inline block on a line: [t] its first line's baseline, [b] its last
    //  one's, so a [t] column beside a [b] one shares one baseline, as in beamer). An overlay spec: only@ takes the column
    //  (its room too) on those steps only; alert@ and structure@ leave it shown (their highlighting not drawn); invisible@
    //  hides its content then; any other uncovers its content, its room kept: a block of its own, so a \centering in it
    //  centres its lines)
    column(kids, po, w, spec, act, ctx, flow) {
      const al = (po ? colAlign(this.str(po)) : "") || ctx.colAl || "c", only = spec && act === "only";
      const bc = flow.open("div", ' class="minipage col-' + al + (only ? " ov" : "") + '"' + (only ? ' data-ov="' + esc(spec) + '" data-ovm="only"' : "") + ' style="' + (ctx.colCss ? ctx.colCss(this.str(w), ctx, flow) : "width:" + colWidth(this.str(w), (x) => this.dim(x, ctx))) + '"');
      ctx.boxw = this.boxw(w, ctx); ctx.pctw = undefined;
      if (spec && !only && act !== "alert" && act !== "structure") { const b = flow.open("div", ' class="ov" data-ov="' + esc(spec) + '" data-ovm="' + (act === "invisible" ? "invisible" : "uncover") + '"'); this.walk(kids, ctx, flow); flow.close(b); }
      else this.walk(kids, ctx, flow);
      flow.close(bc);
    },
    // a row of columns, \begin{columns}<spec>[options] (or the options first): [its options, their last index, the row's
    // attributes]. With a width (totalwidth=, or onlytextwidth: the text's; the last given) the row is that wide and the
    // columns shown on a step share its free width. An outer \centering is not the columns' own
    columnsRow(kids, ctx) {
      let [j, spec, act] = this.ovSpec(kids, -1), o, w = null;
      [o, j] = this.opt(kids, j);
      if (o && !spec) [j, spec, act] = this.ovSpec(kids, j);
      for (const [k, v] of optList(o ? this.str(o) : "")) if (k === "onlytextwidth") w = "\\textwidth"; else if (k === "totalwidth" && v) w = v;
      const row = this.columnCss(w, ctx);
      const mode = act === "only" || act === "invisible" ? act : "uncover", ov = spec && act !== "alert" && act !== "structure";
      if (ov && mode === "only") ctx.only = spec;
      ctx.st.al = "";
      return [o, j, ' class="bcols' + (row ? " spread" : "") + (ov ? ' ov" data-ov="' + esc(spec) + '" data-ovm="' + mode : "") + '"' + (row ? ' style="width:' + row + '"' : "")];
    },
    // the width of a slide's text, the paper less 1 cm a side, in points; another class's, article's
    textPt() { return this.cls === "beamer" ? (slidePaper(this.clsOpt)[0] - 20) * MM : 345; },
    // (\paperwidth and \paperheight in a sum, for lengths.mjs: shares of that text, so they scale with the slide; null of
    //  another length or class)
    paperLen(nm) { const i = ["\\paperwidth", "\\paperheight"].indexOf(nm); return i < 0 || this.cls !== "beamer" ? null : { line: slidePaper(this.clsOpt)[i] * MM / this.textPt() }; },
    // The lengths of columns and minipages, as pdfLaTeX has them: pt(s), the length s in points, a part of the text one of
    // ctx.box (the width of the column or minipage around, in points; none: the text's); part(s), that part, or null of
    // another length (a bare number a part too, colWidth's own rule; one that can't be read, all of it); css(x, of), x points
    // as a share of the slide's width (cqw), whatever they are in: the text is the slide less its padding (style.ts
    // .slide-body, 1.1em a side); outside a frame, with no slide, one of what it is in. A number and a unit or a register is
    // read here, as most are; the document's own lengths and sums by the lengths' code (lengths.mjs len), asked for if need be
    lengths(ctx) {
      const [pw, ph] = slidePaper(this.clsOpt).map((x) => x * MM), type = slideType(this.clsOpt), text = this.textPt();
      const ems = (size) => EMS[parseInt(TYPE[type][Object.keys(SIZE_EM).indexOf(size)] ?? TYPE[type][4], 16)], em = ems(ctx.st.size === "=" ? ctx.st.inh : ctx.st.size || "");
      const units = { __proto__: null, pt: 1, bp: 1.00375, px: 1.00375, pc: 12, dd: 1.07, cc: 12.84, sp: 1 / 65536, mm: MM, cm: 10 * MM, in: 72.27, em, ex: em * 0.444,
        "\\paperwidth": pw, "\\paperheight": ph, "\\textheight": ph - 4 };
      const line = ctx.box ?? text, seen = new Map();
      const read1 = (s) => {
        const m = /^([-+\s]*)(\d*[.,]?\d*)\s*(?:true\s*)?(\\[a-z]+|[a-z]{2})?\s*(?:\\relax\s*)?$/i.exec(s), k = units[m?.[3]?.replace(/^\w+/, (x) => x.toLowerCase())];
        if (m && (k || !m[3] || /^\\(textwidth|linewidth|columnwidth|hsize)$/.test(m[3]))) {
          const n = m[1].split("-").length % 2 ? m[2] ? parseFloat(m[2].replace(",", ".")) || 0 : 1 : 0;
          return k ? [null, Math.min(16384, n * k)] : [Math.min(100, n)];
        }
        const x = this.len?.(s, ctx);
        if (!x || x.bad) { this.dimText(s, ctx); return [1]; }
        const pts = Math.max(0, Math.min(16384, (x.line || 0) * text + (x.own || 0) * line + (x.pt || 0) + (x.em || 0) * ems("") + (x.page || 0) * (ph - 4)));
        return x.pt || x.em || x.page || !line ? [null, pts] : [pts / line];
      };
      const read = (s) => seen.get(s) ?? (seen.set(s, read1(s)), seen.get(s));
      return {
        line, part: (s) => read(s)[0], pt: (s) => { const [n, x] = read(s); return x ?? n * line; },
        css: (x, of) => ctx.slide ? (x / text * (100 - 220 * type * 0.3528 * MM / pw)).toFixed(3) + "cqw" : of ? (x / of * 100).toFixed(3) + "%" : x.toFixed(3) + "pt",
      };
    },
    // a minipage's width in a frame, or a column's in a row with none (outside a frame, as it was); ctx.box set to it for the
    // lengths in it. In a box as wide as its text (\fbox, ctx.pctw) no part is a %: the slide's share
    miniCss(s, ctx) {
      const { part, pt, css } = this.lengths(ctx), n = part(s); ctx.box = pt(s);
      return ctx.slide && (n == null || (ctx.pctw && ctx.pctw !== "cell") ? css(ctx.box) : (n * 100).toFixed(2) + "%");
    },
    // The width of a row given w, or null; ctx.colCss is then its columns' style: a part of the text a % of what the row is
    // in, and a column's of the row's. The space before a column has no width of its own: a justified line (style.ts
    // .spread) gives it its part of the free width, and none is left where a column is not shown
    columnCss(w, ctx) {
      const { line, part, pt, css } = this.lengths(ctx), row = w && part(w), least = ctx.slide ? 0 : 1; // (outside a frame, a width a % is of is not 0)
      const rowPt = Math.max(least, w ? pt(w) : 0), pc = (x) => (x * 100).toFixed(3) + "%";
      ctx.colCss = (s, c, flow) => {
        if (!w) return "width:" + (this.miniCss(s, c) || colWidth(s, (x) => this.dim(x, c)));
        const n = part(s), x = c.box = Math.max(least, pt(s));
        flow.block('<span style="font-size:0"> </span>');
        return "width:" + (row && n != null ? pc(n / row) : css(x, rowPt));
      };
      return w && (row ? pc(row) : css(rowPt, line));
    },
    // an overlay command's argument (after its <spec>): shown, as every step is; \invisible's takes its room, unseen
    overlayArg(nodes, i, ctx, flow, mode) {
      const [j0, spec] = this.ovSpec(nodes, i); const [a, j] = this.arg(nodes, j0);
      this.ovWrap(a, spec, mode, ctx, flow);
      return j;
    },
    // Beamer User Guide §12.4. The English environments share a counter even though the default
    // template omits it. Register them before the preamble's own \newtheorem declarations.
    beamerTheorems() {
      const opts = optList(this.clsOpt).map(([k]) => k);
      this.noamsthm = opts.includes("noamsthm");
      if (this.noamsthm || opts.includes("notheorems")) return;
      const within = opts.includes("envcountsect") ? "section" : null;
      if (within) (this.subs[within] ??= []).push("theorem");
      for (const name of ["theorem", "corollary", "fact", "lemma", "problem", "solution", "definition", "definitions", "example", "examples"]) {
        const style = name.startsWith("example") ? "example" : name.startsWith("definition") ? "definition" : "plain";
        this.thms[name] = { title: name[0].toUpperCase() + name.slice(1), style, shared: "theorem", within };
      }
    },
    // A block takes {title}, a theorem [additional text], a proof [replacement name]. A single overlay
    // can precede or follow the note and applies to the whole block (User Guide §§9.4, 12.4).
    bblock(n, ctx, flow, th) {
      let [j, spec, act, alert] = this.ovSpec(n.kids, -1);
      const [t, end] = th ? this.opt(n.kids, j) : this.arg(n.kids, j);
      if (j < 0 && t) [j, spec, act, alert] = this.ovSpec(n.kids, end);
      else j = end;
      const mode = act === "only" || act === "invisible" ? act : "uncover";
      const ov = spec && act !== "alert" && act !== "structure" ? ' data-ov="' + esc(spec) + '" data-ovm="' + mode + '"' : "";
      if (mode === "only" && spec) ctx.only = spec;
      // A \label in the note already belongs to this theorem.
      const target = th && !th.proof ? this.theoremTarget(n, th) : null;
      let title = t ? this.inline(t, ctx) : "", kind = th ? "block" : n.env, id = "";
      if (target) {
        if (th.style === "example") kind = "exampleblock";
        id = ' id="' + target.id + '"';
        const template = ctx.btpl?.theorems, ams = template === "ams style";
        const number = (ams || template === "numbered") && target.num ? " " + this.numHtml(target.num) : "";
        title = esc(th.title) + number + (title ? " (" + title + ")" : "") + (ams ? "." : "");
        ctx.st.i = th.style === "plain";
      } else if (th?.proof) {
        if (!t) title = this.name(n, "proof", "Proof");
        // TeX's space factor after a capital suppresses the punctuation's usual increase.
        if (!/(?<![A-Z])[.!?:;,]$/.test(title.replace(/<[^>]*>/g, ""))) title += ".";
      }
      const b = flow.open("div", ' class="bblock ' + kind + (ov ? " ov" : "") + '"' + ov + id, '<div class="bblock-title">' + title + "</div>");
      const attrs = alert ? ' class="bblock-body ov" data-ov="' + esc(alert) + '" data-ovm="alert"' : ' class="bblock-body"';
      const inner = flow.open("div", attrs), body = n.kids.slice(j + 1);
      if (th?.proof) this.proofBody(body, ctx, flow, '<span class="qed" style="float:right">□</span>', "\\square");
      else this.walk(body, ctx, flow);
      flow.close(inner); flow.close(b);
    },
    // the furniture of frame n: its sidebar (w "s"), headline ("h") or footline ("f"), as the theme draws it (THEMES),
    // from the short title, author, institute and date, the sections and the frame's number; none where the document
    // sets that template itself (a footline of [frame number] or [page number]: TeX's numbers). Nothing is built for a part
    // the theme doesn't draw; over the budget (furnBudget), a short form. used gets the fields it shows whole (their
    // SageTeX shown); a field cut in the short form is its text only
    furnishPart(w, n, used) {
      // (metropolis' own parts, unless the document set that template: then beamer's ([frame number]: n/N), or none)
      if (this.bmetro && !(w === "f" && this.bfr[n - 1].tpl?.footline)) return this.metroPart(w, n);
      if (w === "p") return "";
      const [hl, fl] = this.bmetro ? [] : this.bth ?? [], tpl = this.bfr[n - 1].tpl ?? {};
      if (w === "s" ? hl !== "sb" || tpl["sidebar left"] : w === "h" ? !hl || hl === "sb" || tpl.headline : !(tpl.footline ? /number/.test(tpl.footline) : fl)) return "";
      const fr = this.bfr[n - 1];
      // (a footline of [frame number]: TeX's "n/N", beamer's counter; of [page number]: the page among all of them, each
      //  overlay step a page, as the PDF's: on a frame of several steps, one number for each, an overlay of that step, so
      //  Present and each step's picture show its own (the hardening review, PAGE644-OVERLAY-1); the pages counted once a render)
      if (w === "f" && tpl.footline) {
        if (/frame/.test(tpl.footline)) return '<div class="slide-foot"><div class="fno">' + fr.num + "/" + (this.bnum ?? 0) + "</div></div>";
        const P = (this.bpages ??= this.frameList.reduce((a, x) => (a.start.push(a.total + 1), a.total += x.steps || 1, a), { start: [], total: 0 }));
        const k0 = P.start[n - 1], st = this.frameList[n - 1].steps || 1;
        return '<div class="slide-foot"><div class="fno">' + (st === 1 ? k0 + "/" + P.total : Array.from({ length: st }, (_, q) => '<span class="ov" data-ov="' + (q + 1) + '" data-ovm="only">' + (k0 + q) + "/" + P.total + "</span>").join(" ")) + "</div></div>";
      }
      const z = this.bz === undefined ? (this.bz = this.furnBudget()) : this.bz, S = this.bsec ?? [], cur = S[fr.s];
      // (in the short form: names and fields as their text, cut to z characters)
      const cut = (h) => { if (!z) return h; const t = h.replace(/<[^>]*>/g, "").replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[e]); return t.length > z ? esc(t.slice(0, z - 1) + "\u2026") : h; };
      const sh = (k) => { const h = (fr.f ?? this.fields())[k], c = cut(h); if (c === h) used.add(k); return c; }, now = cut(cur?.subs[fr.u] ?? "");
      const span = (t, on) => "<span" + (on ? ' class="cur"' : "") + ">" + t + "</span>", cells = (...c) => c.map((x) => "<div>" + x + "</div>").join("");
      // (the names spaced, not only apart: a reader, a copy, the page's text read them as words; in the short form, the
      //  frame's own section and subsection only)
      const list = (xs, k0) => (z ? xs.filter((x, k) => k === k0) : xs).map((x, k) => span(cut(x), z || k === k0)).join(" ");
      const secs = () => list(S.map((x) => x.t), fr.s), subs = () => (cur ? list(cur.subs, fr.u) : "");
      if (w === "s") return '<div class="slide-side">' + cells(span(sh("title"), 1), sh("author")) + (z ? cells(span(cut(cur?.t ?? ""), 1)) + cells(now) : S.map((x, k) => cells(span(x.t, k === fr.s)) + cells(x.subs.map((y, q) => span(y, k === fr.s && q === fr.u)).join(" "))).join("")) + "</div>";
      if (w === "h") {
        const c = hl === "s" ? [secs()] : hl === "ss" ? [secs(), now] : hl === "sp" ? [secs(), subs()] : hl === "il" ? [cut(cur?.t ?? ""), now] : [sh("title"), cut(cur?.t ?? ""), now];
        return '<div class="slide-head' + (hl === "ss" || hl === "tr" ? " rows" : "") + '">' + cells(...c) + "</div>";
      }
      const a = sh("author"), t = sh("title"), i = sh("institute");
      const c = { il: [a + (i ? " (" + i + ")" : ""), t, sh("date") + ' <span class="fno">' + fr.num + " / " + (this.bnum ?? 0) + "</span>"], ai: [a + " " + i, t], a: [a, t], ti: [t + " " + i] }[fl];
      return '<div class="slide-foot">' + cells(...c) + "</div>";
    },
    // (the furniture's size before any is built (the correctness review, BEAMER644-FURN-1): per frame, every section and subsection name
    //  and the fields, times the frames; within FURN_MAX, null (the furniture as the theme draws it); over it, the short
    //  form's cut, 80, and a problem says so)
    furnBudget() {
      const S = this.bsec ?? [], frames = this.bfr.length;
      const per = 400 + S.reduce((t, x) => t + x.t.length + 32 + x.subs.reduce((u, y) => u + y.length + 32, 0), 0)
        + this.bfr.reduce((m, fr) => Math.max(m, Object.values(fr.f ?? {}).reduce((t, x) => t + String(x).length, 0)), 0);
      if (fitsFurniture(per, frames)) return null;
      this.problems.push({ kind: "furniture", name: "the theme's headline, footline and sidebar shortened to each frame's own section (" + frames + " frames, " + S.length + " sections)", at: -1 });
      return 80;
    },
    // every frame's furniture, built before the core's SageTeX check (it calls this), within one budget for all of it,
    // the HTML as built (the correctness review, BEAMER644-FURN-1: the short form's escaping too): past FURN_MAX, the furniture of the
    // frames after is left out, and one problem says so. The fields shown whole have their SageTeX items shown; one cut,
    // or left out, keeps them hidden (the hardening review, FURN644-SAGE-1, -SAGE-CUT-1)
    furnishShown() {
      this.bcache = new Map();
      let total = 0;
      for (let n = 1; n <= (this.bfr?.length ?? 0) && !this.bover; n++) for (const w of "shpf") {
        if (this.bfr[n - 1].plain && w !== "p") continue;   // (a plain frame: no head, foot or sidebar; its title's progress bar kept)
        const used = new Set(), h = this.furnishPart(w, n, used);
        if (!h) continue;
        if (total + h.length > FURN_MAX) {
          this.bover = true;
          this.problems.push({ kind: "furniture", name: "the theme's headline, footline and sidebar left out from frame " + n + " on: over the budget for them", at: -1 });
          break;
        }
        total += h.length; this.bcache.set(w + n, h);
        for (const k of used) for (const x of this.bshort?.[k] !== undefined ? this.bshortSage[k] : this.metaSage[k]) this.sageShown.add(x);
      }
    },
    // (a title's or an author's \thanks mark: on the title page only, not in the furniture)
    // eslint-disable-next-line no-control-regex
    furnish(w, n) { return (this.bcache?.get(w + n) ?? "").replace(/<sup>\ufdd0-?\d+\ufdd0<\/sup>/g, ""); },
  });
  Object.assign(CMDS, {
    // (beamer's overlays: every step is shown, so \only, \uncover, \visible and \onslide show their content; \alt its first)
    only: function (nodes, i, ctx, flow) { return this.overlayArg(nodes, i, ctx, flow, "only"); },
    uncover: function (nodes, i, ctx, flow) { return this.overlayArg(nodes, i, ctx, flow, "uncover"); },
    visible: function (nodes, i, ctx, flow) { return this.overlayArg(nodes, i, ctx, flow, "uncover"); },
    invisible: function (nodes, i, ctx, flow) { return this.overlayArg(nodes, i, ctx, flow, "invisible"); },
    // (\pause: what follows in the frame is shown from the next step on: a marker the presenter hides after, overlay.ts)
    pause: function (nodes, i, ctx, flow) {
      if (!this.ov) return i;
      const k = Math.min(OV_STEPS_MAX - 1, ++this.ov.plus); this.ov.max = Math.max(this.ov.max, k + 1);
      flow.html('<span class="ovpause" data-pause="' + k + '"></span>', ctx.st); return this.opt(nodes, i)[1];
    },
    onslide: function (nodes, i) { return this.spec(nodes, i); },
    alt: function (nodes, i, ctx, flow) { const [j0, spec] = this.ovSpec(nodes, i); const [a, j] = this.arg(nodes, j0); const [b, j2] = this.arg(nodes, j); if (spec) { this.ovWrap(a, spec, "only", ctx, flow); this.ovWrap(b, spec, "onlynot", ctx, flow); } else this.walk(a, ctx, flow); return j2; },
  });
  // the sections and subsections, for beamer's headlines (starred ones too: beamer leaves them out of the contents only),
  // their short forms if given
  const sec = proto.sec;
  proto.sec = function (n, ctx, flow) {
    if (n.cmd === "section" || n.cmd === "subsection") {
      const S = (this.bsec ??= []), t = esc(String(n.short ?? this.str(n.kids)).replace(/\\[a-zA-Z@]+\*?\s*|[{}]/g, "").trim());
      if (n.cmd === "section") S.push({ t, subs: [] }); else if (S.length) S[S.length - 1].subs.push(t);
    }
    return sec.call(this, n, ctx, flow);
  };
  // \usetheme, \useoutertheme: the furniture they draw; \setbeamertemplate{headline|footline|sidebar left}: the
  // document's own (none of ours). In any class, their arguments as before (read and dropped)
  const theme = (table) => function (nodes, i) {
    const [, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0);
    for (const t of this.str(a).split(",")) if (Object.hasOwn(table, t.trim())) this.bth = table[t.trim()];
    return j;
  };
  // (metropolis (its manual's options): progressbar=none|head|frametitle|foot, numbering=counter|fraction|none)
  // (the themes whose enumerate numbers are the item's alone, in a circle, a square or a ball, as pdflatex sets each)
  const OWN = new Set("AnnArbor Antibes Bergen Berkeley Berlin Boadilla CambridgeUS Copenhagen Darmstadt EastLansing Frankfurt Hannover Ilmenau JuanLesPins Luebeck Madrid PaloAlto Pittsburgh Rochester Warsaw circles rectangles rounded".split(" "));
  const inner = (f) => function (nodes, i, ctx, flow) {
    const [, j0] = this.opt(nodes, i), [a] = this.arg(nodes, j0);
    // (a theme's templates replace the document's before it; one without its own, default, leaves what an earlier one set)
    if (this.str(a).split(",").some((t) => OWN.has(t.trim()))) {
      this.enumOwn = true;
      if (ctx.btpl) { ctx.btpl = Object.assign(Object.create(null), ctx.btpl); for (const k of ["items", "item", "subitem", "subsubitem"]) delete ctx.btpl["enumerate " + k]; }
    }
    return f.call(this, nodes, i, ctx, flow);
  };
  const metro = function (nodes, i) {
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0);
    if (this.str(a).split(",").some((t) => t.trim() === "metropolis")) {
      // (an option given twice: its last value, as keyval reads them)
      const op = (k, d) => [...(o ? this.str(o) : "").matchAll(new RegExp("(?:^|,)\\s*" + k + "\\s*=[\\s{]*([a-z]+)", "g"))].pop()?.[1] ?? d;
      this.bmetro = { bar: op("progressbar", "none"), num: op("numbering", "counter") };
      this.itemLbls = ["•", "•", "•", "•"];   // (its items' marks: a round bullet at every level)
      return j;
    }
    return th.call(this, nodes, i);
  };
  const th = theme(THEMES); CMDS.usetheme = inner(metro); CMDS.useinnertheme = inner(function (nodes, i) { const [, j0] = this.opt(nodes, i); return this.arg(nodes, j0)[1]; }); CMDS.useoutertheme = theme(OUTER);
  CMDS.setbeamertemplate = function (nodes, i, ctx) {
    const [a, j0] = this.arg(nodes, i), nm = this.str(a).trim().replace(/^items$/, "enumerate items");
    let [o, j] = this.opt(nodes, j0), code; if (!o) [code, j] = this.arg(nodes, j0);
    if (/^enumerate (items|item|subitem|subsubitem)$/.test(nm)) {
      const v = o ? { opt: this.str(o).trim() } : { code: code ?? [] }, B = ctx.btpl = Object.assign(Object.create(null), ctx.btpl, { [nm]: v });
      if (nm === "enumerate items") for (const k of ["item", "subitem", "subsubitem"]) delete B["enumerate " + k];
    }
    // (kept in the group's context, as colours are: a template set in a group or frame is its own)
    if (nm === "theorems" || nm === "headline" || nm === "footline" || nm === "sidebar left") ctx.btpl = Object.assign(Object.create(null), ctx.btpl, { [nm]: o ? this.str(o) : "own" });
    return j;
  };
  // \setbeamercolor*{name}{fg=..,bg=..}: kept for what the preview draws in those colours (the frame title, metropolis'
  // progress bar, \alert, the slide's text and background); the other keys (parent=, use=) and names dropped
  CMDS.setbeamercolor = function (nodes, i, ctx) {
    // (kept in the group's context, so it ends with its group or frame, as TeX's assignment does; maps without a
    //  prototype, so a colour named __proto__ is only a name; the starred form starts the colour afresh; a key given
    //  empty (bg=) removes it)
    const [star, i1] = this.star(nodes, i), [a, j0] = this.arg(nodes, i1), [b, j] = this.arg(nodes, j0), name = this.str(a).trim();
    // (a colour cleared (bg=, or the starred form, which starts it afresh): none, so the theme's own isn't drawn either)
    const all = Object.assign(Object.create(null), ctx.bcol), c = star ? Object.assign(Object.create(null), { bg: "transparent" }) : Object.assign(Object.create(null), all[name]);
    for (const kv of this.str(b).split(",")) {
      const m = /^\s*(fg|bg)\s*=\s*(.*?)\s*$/.exec(kv);
      if (!m) continue;
      m[2] = m[2].replace(/^\{\s*([^{}]*?)\s*\}$/, "$1");
      if (!m[2]) c[m[1]] = m[1] === "bg" ? "transparent" : "inherit";
      else { const v = this.colorOf(m[2], null); if (v) c[m[1]] = v; }
    }
    all[name] = c; ctx.bcol = all;
    return j;
  };
  // (\alert in the document's alerted text colour; its own otherwise)
  const alert = CMDS.alert;
  CMDS.alert = function (nodes, i, ctx, flow) {
    const c = ctx.bcol?.["alerted text"]?.fg;
    if (!c) return alert.call(this, nodes, i, ctx, flow);
    const [a, j] = this.arg(nodes, this.spec(nodes, i));
    flow.html('<span class="alert" style="color:' + c + '">' + this.inline(a, this.innerCtx(ctx, true)) + "</span>", ctx.st); return j;
  };
  // \maketitle outside a frame: its own frame; \subtitle[short]{...}: under the title
  const mk = CMDS.maketitle;
  const tp = CMDS.titlepage;
  CMDS.titlepage = function (nodes, i, ctx, flow) { if (this.cls === "beamer") (this.ruleCols ??= []).push(ctx.bcol?.["progress bar"]?.fg ?? "#eb811b"); return tp.call(this, nodes, i, ctx, flow); };
  CMDS.maketitle = function (nodes, i, ctx, flow) {
    if (this.cls === "beamer") (this.ruleCols ??= []).push(ctx.bcol?.["progress bar"]?.fg ?? "#eb811b");
    if (this.cls !== "beamer" || this.ov) return mk.call(this, nodes, i, ctx, flow);
    this.titleFrame(flow, ctx); return i;
  };
  CMDS.subtitle = function (nodes, i, ctx) {
    const [, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0);
    this.field("subtitle", a, ctx); return j;
  };
  // \title, \author, \institute and \date in beamer: a [short] form first, for the furniture; the long one as before
  for (const k of ["title", "author", "institute", "date"]) {
    const core = CMDS[k];
    CMDS[k] = function (nodes, i, ctx, flow) {
      if (this.cls !== "beamer") return core.call(this, nodes, i, ctx, flow);
      const [o, j] = this.opt(nodes, i);
      if (o) [(this.bshort ??= {})[k], (this.bshortSage ??= {})[k]] = this.captured(() => this.inline(o, ctx), "");
      else { delete this.bshort?.[k]; delete this.bshortSage?.[k]; }
      return core.call(this, nodes, j, ctx, flow);
    };
  }
}
// The furniture each theme draws (TeX Live's beamer, probed per theme, 2026-11-04): [headline, footline].
// Headline: s, every section (the frame's marked); ss, and its subsection under; sp, the sections | the section's
// subsections; il, section | subsection; tr, title / section / subsection; sb, a sidebar (title, author, the sections,
// each with its subsections). Footline: il, author (institute) | title | date n / N; ai, author institute | title;
// a, author | title; ti, title institute. Not here (default, Pittsburgh, Rochester, Bergen, ...): none.
const THEMES = { Madrid: [0, "il"], Boadilla: [0, "il"], AnnArbor: ["il", "il"], CambridgeUS: ["il", "il"], Antibes: ["tr"], JuanLesPins: ["tr"],
  Montpellier: ["tr"], Berkeley: ["sb"], PaloAlto: ["sb"], Goettingen: ["sb"], Marburg: ["sb"], Hannover: ["sb"], Berlin: ["ss", "ai"],
  Dresden: ["ss", "ai"], Ilmenau: ["ss", "ai"], Darmstadt: ["ss"], Szeged: ["ss", "ti"], Frankfurt: ["s"], Singapore: ["s"],
  Copenhagen: ["sp", "a"], Luebeck: ["sp", "a"], Malmoe: ["sp", "a"], Warsaw: ["sp", "a"], default: [] };
// The furniture's budget: its HTML for every frame within FURN_MAX bytes (about), or the short form (furnBudget)
export const FURN_MAX = 1 << 20;
export const fitsFurniture = (perFrame, frames) => perFrame * frames <= FURN_MAX;
const OUTER = { infolines: ["il", "il"], miniframes: ["ss"], smoothbars: ["ss"], split: ["sp", "a"], shadow: ["sp", "a"], tree: ["tr"], smoothtree: ["tr"], sidebar: ["sb"], default: [] };

// (keyval options as written: the comma-separated items at brace depth 0, each [key, value or null], braces around a
//  value removed)
function optList(t) {
  const out = []; let d = 0, cur = "";
  const push = () => { const m = /^\s*([^=]*?)\s*(?:=\s*([\s\S]*?))?\s*$/.exec(cur); if (m && m[1]) out.push([m[1], m[2] === undefined ? null : m[2].replace(/^\{([\s\S]*)\}$/, "$1")]); cur = ""; };
  for (const ch of String(t)) { if (ch === "{") d++; else if (ch === "}") d--; if (ch === "," && d === 0) push(); else cur += ch; }
  push();
  return out;
}
