// The tables' code, a chunk of its own (dist/sagebrush-latex-tables.js, web/build.ts): tabular, tabular*, tabularx and
// longtable, their preambles (array's >{..}, <{..}, @{..} and !{..} too) and \multicolumn, fetched by the worker only for
// a document that needs it (a table met by a render, or declared in its text: pipeline.mjs declaresTables), installed by
// the host (render.mjs installTables) and then rendered again; the CLI and the tests install it at once. Until it is, a
// table is the placeholder [table]. A math array is KaTeX's, and render.mjs's own (arrayEnv).

// (a preamble as LaTeX reads it: the spaces between its entries dropped (inside braces they are the entries' own),
//  then each *{n}{cols} at brace depth 0 repeated, nested ones too, n at most 50, in at most 4,000 characters)
function expandStars(s) {
  let t = "";
  for (let d = 0, k = 0; k < s.length; k++) { const c = s[k]; if (c === "{") d++; else if (c === "}") d--; if (d > 0 || !/\s/.test(c)) t += c; }
  for (let guard = 0; guard < 400; guard++) {
    let i = -1;
    for (let d = 0, k = 0; k < t.length - 1; k++) { if (t[k] === "{") d++; else if (t[k] === "}") d--; else if (d === 0 && t[k] === "*" && t[k + 1] === "{") { i = k; break; } }
    if (i < 0) break;
    const e1 = braceEnd(t, i + 1);
    if (e1 < 0 || t[e1 + 1] !== "{") break;
    const e2 = braceEnd(t, e1 + 1);
    if (e2 < 0) break;
    const rep = t.slice(e1 + 2, e2).repeat(Math.max(0, Math.min(50, texCount(t.slice(i + 2, e1)) || 0)));
    if (t.length - (e2 + 1 - i) + rep.length > 4000) break;
    t = t.slice(0, i) + rep + t.slice(e2 + 1);
    // (a repeated part's own spaces are the preamble's too)
    let u = ""; for (let d = 0, k = 0; k < t.length; k++) { const c = t[k]; if (c === "{") d++; else if (c === "}") d--; if (d > 0 || !/\s/.test(c)) u += c; } t = u;
  }
  return t;
}
// (the index of the brace closing the one at i, or -1)
function braceEnd(s, i) { for (let d = 0, q = i; q < s.length; q++) { if (s[q] === "{") d++; else if (s[q] === "}" && --d === 0) return q; } return -1; }
// (a TeX <number> as written: decimal, 'octal, "hex, or a \numexpr (nested ones too: each opens a parenthesis, its
//  \relax closes it) of such numbers with + - * / and parentheses; TeX rounds a division half away from zero); else NaN
function texCount(t) {
  t = String(t).trim();
  const num = (x) => (x[0] === "'" ? parseInt(x.slice(1), 8) : x[0] === '"' ? parseInt(x.slice(1), 16) : parseInt(x, 10));
  if (!/^\\numexpr/.test(t)) { const m = /^([-+]?)\s*('[0-7]+|"[0-9A-F]+|\d+)/.exec(t); return m ? (m[1] === "-" ? -1 : 1) * num(m[2]) : NaN; }
  const src = t.replace(/\\numexpr/g, "(").replace(/\\relax/g, ")");
  if (/[^-+*/()0-9A-F'"\s]/.test(src)) return NaN;
  const tok = src.match(/'[0-7]+|"[0-9A-F]+|\d+|[-+*/()]/g) ?? []; let k = 0;
  const atom = () => { const x = tok[k++]; if (x === undefined) return NaN; if (x === "(") { const v = sum(); if (tok[k] === ")") k++; return v; } if (x === "-") return -atom(); if (x === "+") return atom(); return num(x); };
  const prod = () => { let v = atom(); while (tok[k] === "*" || tok[k] === "/") { const o = tok[k++], r = atom(); if (o === "*") v *= r; else { const q = v / r; v = Math.sign(q) * Math.round(Math.abs(q)); } } return v; };
  const sum = () => { let v = prod(); while (tok[k] === "+" || tok[k] === "-") { const o = tok[k++], r = prod(); v = o === "+" ? v + r : v - r; } return v; };
  const v = sum(); return Number.isFinite(v) ? v : NaN;
}

/** Called once by render.mjs installTables: the renderer's drawing of a table; host: what it uses of render.mjs. */
export function install(proto, { esc, Flow, CAT, isCs, catOf }) {
  proto.tabularHtml = function (n, ctx, flow) {
    let kids = n.kids; let j = -1;
    // (tabularx's width: the table's, its X columns sharing what the others leave, each as wide as the others (a
    //  sign read, a share of the line over 1 kept); without an X column, the width only where \extracolsep{\fill}
    //  spreads the columns over it; tabular*'s read and dropped)
    let tw = null, tb = null;
    // (a p, m or b column's width: for CSS, and for the lengths used in its cells)
    const colBox = (w) => ({ w: this.dim(w, ctx), bw: this.boxw(w, ctx) });
    if (n.env === "tabular*" || n.env === "tabularx") {
      let wa; [wa, j] = this.arg(kids, j);
      const t = this.str(wa).trim().replace(/^\+\s*/, ""), m = /^(\d*\.?\d*)\s*\\(?:textwidth|linewidth|columnwidth|hsize)\s*$/.exec(t);
      if (n.env === "tabularx") tw = m ? Math.min(1000, m[1] === "" ? 100 : parseFloat(m[1]) * 100).toFixed(2) + "%" : this.dim(t, ctx);
      if (n.env === "tabularx") tb = this.boxw(t, ctx);
    }
    let o; [o, j] = this.opt(kids, j); void o;
    const [specN, j2] = this.arg(kids, j);
    kids = kids.slice(j2 + 1);
    // column spec
    // (the preamble as LaTeX reads it (expandStars): its columns and, between them, @{...} material, each a slot of
    //  its own (a cell of its own in every row, so it lines up down the table, as LaTeX's does), | rules counted on the
    //  slot before them (|| a double rule), a p/m/b width with its sign; a column next to @ material has no padding on
    //  that side)
    // Keep array's declarations as expanded nodes, including their source positions. The compact placeholders
    // survive *{n}{...} expansion; their braces contain an index, never document text to parse or execute again.
    const material = [];
    let stateful = false;
    const hasCounter = (ns) => ns.some((x) => x.counter || (x.t === "g" && hasCounter(x.kids)));
    const specText = (ns) => {
      let out = "", last = "";
      for (const x of ns) {
        if (x.t !== "g") { const t = this.str([x]); out += t; for (const c of t) if (!/\s/.test(c)) last = c; }
        else {
          if (last === ">" || last === "<" || last === "!") { const counter = x.counter || hasCounter(x.kids); stateful ||= counter; const nodes = counter ? [] : x.kids; nodes.unsupported = !!counter; material.push(nodes); out += "{" + (material.length - 1) + "}"; }
          else out += "{" + (last === "@" ? this.str(x.kids) : specText(x.kids)) + "}";
          last = "}";
        }
      }
      return out;
    };
    const spec = this.str(specN), slots = [], cols = [];
    let borderL = 0, before = [], beforeBad = false;
    for (let s = expandStars(specText(specN)), p = 0; p < s.length; p++) {
      const ch = s[p], q = s[p + 1] === "{" ? braceEnd(s, p + 1) : -1;
      if (ch === "|") { if (slots.length) slots[slots.length - 1].br = (slots[slots.length - 1].br || 0) + 1; else borderL++; continue; }
      if ("lcrX".includes(ch)) { const c = { col: true, al: ch === "X" ? "l" : ch, x: ch === "X", para: ch === "X", before, bad: beforeBad }; slots.push(c); cols.push(c); before = []; beforeBad = false; continue; }
      if ("pmb".includes(ch) && q > 0) { const c = { col: true, al: "l", ...colBox(s.slice(p + 2, q).trim()), para: true, before, bad: beforeBad }; slots.push(c); cols.push(c); before = []; beforeBad = false; p = q; continue; }
      if (ch === "@" && q > 0) { slots.push({ sep: s.slice(p + 2, q) }); p = q; continue; }
      if ("><!".includes(ch) && q > 0) {
        const ns = material[Number(s.slice(p + 2, q))] || [];
        if (ch === ">") { before = ns.concat(before); beforeBad ||= ns.unsupported; }
        else if (ch === "<" && cols.length) { const c = cols[cols.length - 1]; c.after = ns.concat(c.after || []); c.bad ||= ns.unsupported; }
        else if (ch === "!") slots.push({ sep: "", nodes: ns });
        p = q; continue;
      }
    }
    slots.forEach((sl, k) => { if (!sl.col) return; if (slots[k - 1]?.sep !== undefined && !slots[k - 1].nodes) sl.padL = true; if (slots[k + 1]?.sep !== undefined && !slots[k + 1].nodes) sl.padR = true; });
    // (@ material's text: plain text, a braced group's, $math$, \textbf / \textit / \emph of text; anything else, its
    //  room only)
    const atText = (t) => {
      if (/^\s+$/.test(t)) return "&nbsp;";   // (@{ }: a space between the columns)
      // (spaces around the material are its own: @{ to } is " to ")
      const lead = /^\s/.test(t) ? "&nbsp;" : "", trail = /\s$/.test(t) && t.trim() ? "&nbsp;" : "";
      const inner = (() => {
      t = String(t).trim();
      let m;
      if ((m = /^\{([^{}]*)\}$/.exec(t))) t = m[1];
      if ((m = /^\$([^$]*)\$$/.exec(t))) return this.math(m[1], false);
      if ((m = /^\\(textbf|textit|emph)\s*\{([^{}\\$]*)\}$/.exec(t))) return "<span class=\"" + (m[1] === "textbf" ? "b" : "it") + "\">" + esc(m[2]) + "</span>";
      return /[\\{}$]/.test(t) ? "" : esc(t);
      })();
      return inner ? lead + inner + trail : "";
    };
    const rows = [{ cells: [[]], top: false }];
    for (let k = 0; k < kids.length; k++) {
      const x = kids[k];
      if (x.t === "x" && !isCs(x.v) && catOf(x.v) === CAT.ALIGN) { rows[rows.length - 1].cells.push([]); continue; }
      const nm = this.csName(x);
      if (nm === "\\" || nm === "tabularnewline") { const [, k2] = this.opt(kids, k); k = k2; rows.push({ cells: [[]], top: false }); continue; }
      if (nm === "hline" || nm === "toprule" || nm === "midrule" || nm === "bottomrule") { const r = rows[rows.length - 1]; if (r.cells.length === 1 && r.cells[0].every((y) => this.isSp(y))) r.top = true; else r.bottom = true; continue; }
      if (nm === "cline" || nm === "cmidrule") { const [, k2] = this.arg(kids, k); k = k2; continue; }
      rows[rows.length - 1].cells[rows[rows.length - 1].cells.length - 1].push(x);
    }
    if (rows.length && rows[rows.length - 1].cells.length === 1 && rows[rows.length - 1].cells[0].every((y) => this.isSp(y))) {
      const last = rows.pop(); if (last.top && rows.length) rows[rows.length - 1].bottom = true;
    }
    const nX = cols.filter((c) => c.x).length;
    // (the cells' widths, for the lengths used in them: an X column's, its part of what the p columns and the padding, .5em
    //  on each side, leave; beside a column as wide as its text not known, { own: 1 })
    const em = this.fontEm?.(ctx) ?? 1, pad = (c) => (c.padL ? 0 : 0.5 * em) + (c.padR ? 0 : 0.5 * em), all = (cs, k) => cs.reduce((a, c) => a + (c.bw?.[k] || 0), 0);
    const ps = cols.filter((c) => !c.x), known = ps.every((c) => c.w && c.bw) && slots.every((s) => s.col || (s.sep === "" && !s.nodes)), padP = ps.reduce((a, c) => a + pad(c), 0);
    const lineW = this.textPt?.() ?? 345, pts = (x, e = 0) => lineW * (x.line || x.own || 0) + (x.pt || 0) + 12 * ((x.em || 0) + e);
    // (a column's part of a table W wide, exact on article's 345pt line or a slide's, and the width left in it)
    const part = (c, W) => { const q = pts(c.bw, pad(c)) / pts(W); c.w = (100 * q).toFixed(2) + "%"; c.bw = { line: q * (W.line || 0), own: q * (W.own || 0), pt: q * (W.pt || 0), em: q * (W.em || 0) - pad(c) }; c.part = true; };
    // (the lengths' code asked for, so the table is the same whether or not an earlier document brought it)
    if (this.lenNames.size && !this.fontEm && cols.some((c) => c.w)) this.needLengths = true;
    let fit = null;
    if (tb && nX) {
      const l = ((tb.line || 0) - all(ps, "line")) / nX, own = tb.own || !known || all(ps, "own");
      for (const c of cols) if (c.x) c.bw = own ? { own: 1 } : { line: l, pt: ((tb.pt || 0) - all(ps, "pt")) / nX, em: ((tb.em || 0) - all(ps, "em") - padP) / nX - pad(c) };
      if (this.lenNames.size && !own && ps.some((c) => c.bw.line) && cols.every((c) => pts(c.bw) > 0)) for (const c of cols) part(c, tb);
      else if (l < 0) for (const c of cols) if (c.x) c.bw = { own: 1 };
    } else if (n.env === "tabular" && this.lenNames.size && cols.length && known && !ctx.pctw) {
      // (a tabular of columns that are all shares of the line, in a document with lengths of its own: the table its width,
      //  so the shares don't stretch it over the line. Not one with a word or a box wider than its column, whose room the
      //  browser would take from the others)
      const k = ps.every((c) => c.bw.line > 0 && !c.bw.own) ? "line" : ps.every((c) => c.bw.own > 0 && !c.bw.line) ? "own" : "", W = { [k]: all(ps, k), pt: all(ps, "pt") + 0.75 * slots.reduce((a, s) => a + (s.br || 0), borderL), em: all(ps, "em") + padP };
      let at = 0;
      const wide = (c, k) => {
        if (!k) at = 0;
        const t = this.str(c), m = /\\multicolumn\s*\{?(\d*)/.exec(t), x = t.replace(/\\[A-Za-z@]+|[{}]/g, ""), room = ps.slice(at, at += m ? +m[1] || 1 : 1).reduce((a, c) => a + pts(c.bw), 0);
        return 6 * em * (m || /\\[mf]?(?:make)?box/.test(t) ? x.length : Math.max(0, ...x.split(/\s+/).map((w) => w.length))) > room
          || [...t.matchAll(/(?:\\rule\s*\{?|width\s*=\s*|\{[|\s]*[pmb]\s*\{)([^{},\]]*)/g)].some((a) => !/\\(?:line|column|h)/.test(a[1]) && pts(this.len(a[1], ctx) ?? {}) > room + 1);
      };
      if (k && ps.every((c) => pts(c.bw) > 0) && (W[k] <= 1 || W.em) && !rows.some((r) => r.cells.some(wide))) { fit = this.css(W, ctx); for (const c of ps) part(c, W); }
    }
    // (the cells' text: the table's size and colour are the span's around it (flow.html below), not set again inside each
    //  cell: a table in \footnotesize text as small as that text, not .8 of it)
    const cctx = this.innerCtx(ctx);
    // (without an X column the width only for l, c and r columns spread by \extracolsep{\fill}: p columns keep their
    //  widths, the extra space between them, which a table can't draw, so not taken)
    const spread = tw && (nX || (/\\extracolsep\s*\{\s*\\fill/.test(spec) && !cols.some((c) => c.w)));
    let h = '<table class="tabular' + (borderL === 1 ? " bl" : "") + '"' + (spread || fit ? ' style="width:' + (fit ?? tw) + '"' : "") + "><tbody>";
    const rule = (k) => (k > 1 ? "3px double currentColor" : "1px solid currentColor");
    // (an @ slot's cell; blank (its room only) where a \multicolumn replaced the template it belongs to)
    // These declarations affect the cell's box rather than its inline text. Parse them once per template,
    // consuming columncolor's model, colour and optional overhangs so none of its arguments becomes cell text.
    const declCache = new Map(), emptyDecl = { nodes: [] }, saidDecls = new Set();
    const alignment = { centering: "c", raggedleft: "r", raggedright: "l", Centering: "c", RaggedLeft: "r", RaggedRight: "l" };
    // Check whole templates before running either half. An unsupported command must not leave a suffix
    // (especially a closing math shift) attached to otherwise plain cell text.
    const unsupported = (ns, mode = { math: false }) => ns.some((x) => {
      const name = this.csName(x);
      if (this.isMathTok(x) || ["(", ")", "[", "]"].includes(name)) { mode.math = !mode.math; return false; }
      if (x.t === "g") return unsupported(x.kids, { ...mode });
      return name && !mode.math && !this.draws(name) && !Object.hasOwn(alignment, name) && name !== "columncolor";
    });
    const declarations = (ns) => {
      if (!ns.length) return emptyDecl;
      if (declCache.has(ns)) return declCache.get(ns);
      const d = { nodes: [] };
      for (let k = 0; k < ns.length; k++) {
        const name = this.csName(ns[k]);
        if (name === "arraybackslash") continue; // row splitting has already read \\ and \tabularnewline
        if (Object.hasOwn(alignment, name)) { d.al = alignment[name]; continue; }
        if (name === "columncolor") {
          const [o, j] = this.opt(ns, k), [a, j2] = this.arg(ns, j);
          d.bg = this.colorOf(this.str(a).trim(), o ? this.str(o) : null);
          k = this.opt(ns, this.opt(ns, j2)[1])[1]; continue;
        }
        d.nodes.push(ns[k]);
      }
      declCache.set(ns, d); return d;
    };
    const stripRules = (ns) => {
      const out = [];
      for (let k = 0; k < ns.length; k++) {
        const x = ns[k], name = this.csName(x);
        if (x.t === "g") { const kids = stripRules(x.kids); if (!kids) return null; out.push({ ...x, kids }); continue; }
        if (name === "vline") continue;
        if (name !== "vrule") { out.push(x); continue; }
        // Keep neighbouring text. A rule may consume width, height and depth dimensions in any order.
        for (;;) {
          let q = k + 1; while (this.isSp(ns[q])) q++;
          const word = ["width", "height", "depth"].find((w) => [...w].every((c, j) => this.isChar(ns[q + j], c.charCodeAt(0)) || this.isChar(ns[q + j], c.toUpperCase().charCodeAt(0))));
          if (!word) break;
          const [, end] = this.dimen(ns, q + word.length - 1, undefined, false);
          if (end < q + word.length) { if (!saidDecls.has("rule dimension")) { saidDecls.add("rule dimension"); this.problem("not-rendered", "array insertion with an unsupported rule dimension"); } return null; }
          k = end; if (this.isSp(ns[k + 1])) k++;
        }
      }
      return out;
    };
    const insertHtml = (ns) => {
      // Raw sentinels keep Flow from discarding explicit insertion spaces. The comments cannot come from TeX
      // text (it is escaped), and disappear before the HTML leaves this helper.
      const c = Object.assign({}, cctx, { st: Object.assign({}, cctx.st) }), f = new Flow(true), mark = "<!--tabular-insertion-->";
      const nodes = stripRules(grouped(ns));
      if (!nodes) return "";
      if (unsupported(nodes)) { if (!saidDecls.has("unsupported insertion")) { saidDecls.add("unsupported insertion"); this.problem("not-rendered", "unsupported array insertion"); } return ""; }
      f.html(mark, c.st); this.walk(nodes, c, f); f.html(mark, c.st);
      const h = f.inlineHtml().split(mark).join("");
      return /\s/.test(h.replace(/<[^>]*>/g, "")) ? '<span style="white-space:pre">' + h + "</span>" : h;
    };
    const trimCell = (ns) => { let a = 0, b = ns.length; while (a < b && this.isSp(ns[a])) a++; while (b > a && this.isSp(ns[b - 1])) b--; return ns.slice(a, b); };
    const grouped = (ns) => {
      if (!ns.some((x) => this.csName(x) === "bgroup" || this.csName(x) === "egroup")) return ns;
      const root = [], stack = [root];
      for (const x of ns) {
        const name = this.csName(x);
        if (name === "bgroup") { const g = { t: "g", kids: [] }; stack[stack.length - 1].push(g); stack.push(g.kids); }
        else if (name === "egroup" && stack.length > 1) stack.pop();
        else stack[stack.length - 1].push(x);
      }
      return root;
    };
    const sepTd = (sl, blank) => '<td class="tsep" style="padding:0;' + (sl.br && !blank ? "border-right:" + rule(sl.br) + ";" : "") + '">' + (blank ? "" : sl.nodes ? insertHtml(sl.nodes) : atText(sl.sep)) + "</td>";
    // (the @ material between column k's slot and the next column's (or the end): column k's own, as LaTeX's
    //  template has it; the leading material, before the first column, the first column's)
    const sepsAfter = (k, blank) => { let o = ""; for (let q = colAt[k] + 1; q < slots.length && !slots[q].col; q++) if (slots[q].sep !== undefined) o += sepTd(slots[q], blank); return o; };
    const sepsLead = (blank) => { let o = ""; for (let q = 0; q < slots.length && !slots[q].col; q++) if (slots[q].sep !== undefined) o += sepTd(slots[q], blank); return o; };
    const colAt = cols.map((c) => slots.indexOf(c));
    for (const r of rows) {
      h += "<tr" + (r.top ? ' class="ht"' : "") + (r.bottom ? ' style="border-bottom:1px solid currentColor"' : "") + ">";
      let ci = 0, at = 0;   // (the next column, and the next slot to draw)
      for (const cell of r.cells) {
        let bad = !!cols[ci]?.bad;
        let span = 1, al = (cols[ci] || {}).al || "l", content = trimCell(cell), mc = null, tail = [];
        const mcLead = [], mcTrail = [];
        let pre = (cols[ci] || {}).before || [], post = (cols[ci] || {}).after || [];
        // \multicolumn{n}{spec}{text}, then what follows it in the cell (its text a group: the span's \bfseries not the
        // rest's); n a TeX number (texCount); a blank line before it skipped, as TeX skips it there; its spec's rules
        // (its @ material dropped first) and width in place of the columns'
        const first = cell.findIndex((y) => !this.isSp(y) && this.csName(y) !== "par");
        if (first >= 0 && this.csName(cell[first]) === "multicolumn") {
          const [a1, q1] = this.arg(cell, first); const [a2, q2] = this.arg(cell, q1); const [a3, q3] = this.arg(cell, q2);
          span = Math.max(1, Math.min(50, texCount(this.str(a1)) || 1));
          // (its own @ material kept: before its column's letter, drawn before the text; after it, after the text, with no
          //  padding on that side (an r@{\%} span's 100 is 100%); ! keeps the padding, > and < wrap the cell)
          const raw = expandStars(specText(a2)); let sp = "", seen = false; pre = []; post = []; bad = false;
          for (let p = 0; p < raw.length; p++) {
            const ch = raw[p], q = "@><!".includes(ch) && raw[p + 1] === "{" ? braceEnd(raw, p + 1) : -1;
            if (q > 0) {
              const text = raw.slice(p + 2, q), ns = material[Number(text)] || [];
              if (ch === "@" || ch === "!") (seen ? mcTrail : mcLead).push(ch === "@" ? { text } : { nodes: ns });
              else { bad ||= ns.unsupported; if (ch === ">") pre = ns.concat(pre); else post = ns.concat(post); }
              p = q; continue;
            }
            if ("lcrpmbX".includes(ch)) seen = true;
            sp += ch;
          }
          al = /c/.test(sp) ? "c" : /r/.test(sp) ? "r" : "l";
          content = trimCell(a3); tail = cell.slice(q3 + 1);
          const pm = /[pmb]\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(sp);
          mc = { para: !!pm || /X/.test(sp), l: (/^\|+/.exec(sp) ?? [""])[0].length, r: (/\|+$/.exec(sp) ?? [""])[0].length, ...(pm ? colBox(pm[1]) : { w: null }) };
        }
        const mode = { math: false };
        if (unsupported(grouped(pre), mode) || unsupported(grouped(post), mode)) {
          bad = true;
          if (!saidDecls.has("unsupported template")) { saidDecls.add("unsupported template"); this.problem("not-rendered", (this.str(pre.concat(post)).includes("\\collectcell") ? "collectcell: " : "") + "unsupported array column declaration and its paired template"); }
        }
        let preDecl = bad ? emptyDecl : declarations(pre), postDecl = bad ? emptyDecl : declarations(post);
        if (preDecl.bad || postDecl.bad) preDecl = postDecl = emptyDecl;
        const para = mc ? mc.para : cols[ci]?.para;
        const ownAlign = grouped(content).reduce((a, x) => { const name = this.csName(x); return Object.hasOwn(alignment, name) ? alignment[name] : a; }, null);
        if (para) al = postDecl.al || ownAlign || preDecl.al || al;
        const bg = postDecl.bg || preDecl.bg;
        // (the row's leading @ material, before its first cell: blank under a \multicolumn there, whose own template
        //  replaces the first column's)
        const s0 = ci < cols.length ? colAt[ci] : slots.length;
        if (ci === 0) h += sepsLead(!!mc);
        const lastCol = Math.min(cols.length, ci + span) - 1, s1 = lastCol >= ci ? colAt[lastCol] : s0;
        const col = mc ? {} : cols[ci] || {}, last = slots[s1] || {};
        const w = mc ? (fit ? null : mc.w) : col.w, bw = mc ? mc.bw : col.bw, br = mc ? mc.r : last.br, bl = mc ? mc.l : ci === 0 && borderL > 1 ? borderL : 0;
        // (an X column: its share of the width; never narrower than what it holds can't break into (a word, an \mbox, a
        //  spanning heading), so no entry is drawn over the next one: when the shares can't all be kept, the browser
        //  widens the column that needs it, as TeX widens an overfull one)
        const padL = mc && mcLead.some((x) => x.nodes) && !mcLead.some((x) => x.text !== undefined);
        const padR = mc && mcTrail.some((x) => x.nodes) && !mcTrail.some((x) => x.text !== undefined);
        const style = (bg ? "background:" + bg + ";" : "") + (tw && nX && span === 1 && !mc ? (col.x ? "width:" + (w ?? (100 / nX).toFixed(2) + "%") + ";" : w ? "width:" + w + ";min-width:" + w + ";" : "width:0;white-space:nowrap;") : w ? "width:" + w + ";" : "")
          + (bl ? "border-left:" + rule(bl) + ";" : mc && ci === 0 && borderL === 1 ? "border-left:none;" : "") + (br ? "border-right:" + rule(br) + ";" : "")
          + (mc ? (mcLead.length ? "padding-left:0;" : "") + (mcTrail.length ? "padding-right:0;" : "") : (col.padL ? "padding-left:0;" : "") + ((span === 1 ? col.padR : last.padR) ? "padding-right:0;" : ""));
        // (a span takes every slot it covers: its columns and the material between them)
        const cs = Math.max(1, s1 - s0 + 1);
        // Array opens and closes inline math around an empty cell too; adjacent template shifts are not $$.
        const emptyMath = content.every((x) => this.isSp(x)) && preDecl.nodes.length === 1 && postDecl.nodes.length === 1
          && this.isMathTok(preDecl.nodes[0]) && this.isMathTok(postDecl.nodes[0]);
        const cc = bw ? { ...cctx, boxw: bw, pctw: col.x || (col.part && !mc) ? undefined : "cell" } : this.lenNames.size ? { ...cctx, pctw: "cell" } : cctx;
        let body = emptyMath ? "" : this.inline(grouped(preDecl.nodes.length || postDecl.nodes.length ? preDecl.nodes.concat(content.length ? content : [{ t: "g", kids: [] }], postDecl.nodes) : content), cc);
        if (padL || padR) body = '<span style="' + (padL ? "padding-left:.5em;" : "") + (padR ? "padding-right:.5em;" : "") + '">' + body + "</span>";
        let cellHtml = mcLead.map((x) => x.nodes ? insertHtml(x.nodes) : atText(x.text)).join("") + body + mcTrail.map((x) => x.nodes ? insertHtml(x.nodes) : atText(x.text)).join("");
        if (tail.length) { const f = new Flow(true), c = { ...cc, st: { ...cc.st } }; f.html(cellHtml, c.st); this.walk(tail, c, f); cellHtml = f.inlineHtml(); }
        h += "<td" + (cs > 1 ? ' colspan="' + cs + '"' : "") + ' class="al-' + al + '"' + (style ? ' style="' + style + '"' : "") + ">" + cellHtml + "</td>";
        // (the @ material after the cell's last column, its template's: blank under a \multicolumn, whose own spec
        //  replaces it (an r@{\%} column's \multicolumn{1}{r}{250} is 250, not 250%); there even when the row stops here)
        if (lastCol >= ci && lastCol < cols.length) h += sepsAfter(lastCol, !!mc);
        ci += span; at = s1 + 1;
      }
      h += "</tr>";
    }
    h += "</tbody></table>";
    if (stateful) this.problem("not-rendered", "counter-dependent array column declarations");
    flow.html(h, ctx.st);
  };
}
