// Table packages beyond the common tabular, a chunk of its own (dist/sagebrush-latex-tables.js, web/build.ts):
// multirow's \multirow, \shortstack, makecell's \makecell and \thead, longtable's head and foot parts, booktabs'
// \addlinespace, judged on TeX Live's output (these packages are LPPL: their documentation and output only).
// Fetched by the worker when a render meets one of their commands (render.mjs TABLE_CMDS: needTables) or the text loads
// one of their packages (pipeline.mjs declaresTables), installed by the host (render.mjs installTables), and the
// document rendered again; the CLI and the tests install it at once. Nothing here depends on the document's class.

// (longtable's part markers: the rows before each one are that part)
const LT_ENDS = new Set(["endfirsthead", "endhead", "endfoot", "endlastfoot"]);

// Add to the regular cell padding, combining consecutive skips by CSS unit.
const rowPad = (side, sums) => sums ? "padding-" + side + ":calc(.15em + " +
  Object.entries(sums).map(([u, v]) => v.toFixed(u === "pt" ? 2 : 3) + u).join(" + ") + ");" : "";

function multirowArgs(R, nodes, i) {
  const [pos, p] = R.opt(nodes, i), [count, q] = R.arg(nodes, p);
  const [struts, s] = R.opt(nodes, q), [width, w] = R.arg(nodes, s);
  const [move, m] = R.opt(nodes, w), [text, end] = R.arg(nodes, m);
  return { pos, count, struts, width, move, text, end: end === m ? null : end };
}

// Ordinary table cells, multirow manual §3. The tabular reader has already resolved
// each \multicolumn, so columns here are logical columns, without the @ slots.
function readMultirow(R, nodes, column, cssDim) {
  // A multicolumn's text is a group. Only claim a complete cell, leaving other
  // uses and unsupported arguments to the usual visible unknown-command path.
  const start = (ns) => ns.findIndex((n) => !R.isSp(n));
  const ends = (ns, i) => ns.slice(i + 1).every((n) => R.isSp(n));
  let i = start(nodes);
  while (nodes[i]?.t === "g" && ends(nodes, i)) { nodes = nodes[i].kids; i = start(nodes); }
  if (R.csName(nodes[i]) !== "multirow") return;
  const { pos, count, struts, width, move, text, end } = multirowArgs(R, nodes, i);
  if (struts || move || end == null || !ends(nodes, end)) return;
  const v = pos ? R.str(pos).trim() : "c", n = R.str(count).trim(), size = R.str(width).trim();
  if (!/^[tcb]$/.test(v) || !/^[+-]?\d+$/.test(n) || !Number.isSafeInteger(+n) || !+n) return;
  let dim = null;
  if (size === "=") dim = column?.w;
  else if (/^\+?(?:\d+\.?\d*|\.\d+)\s*(?:pt|bp|pc|mm|cm|in|em|ex|sp)$/.test(size)) dim = cssDim(size.replace(/^\+/, ""));
  if (size !== "*" && !dim) return;
  return { n: +n, text, dim, align: { t: "top", c: "middle", b: "bottom" }[v] };
}

function multirows(R, rows, cols, cssDim, ctx) {
  let upward = false;
  // Index only rows reached by a span. Never allocate to the size of a
  // document-supplied count or assume that every row has every column.
  const at = (r, x) => (r.byColumn ??= new Map(r.cells.map((c) => [c.ci, c]))).get(x);
  for (const [y, row] of rows.entries()) for (const c of row.cells) {
    if (c.covered || c.rowspan) continue;
    const mr = readMultirow(R, c.content, c.mc || cols[c.ci], cssDim);
    if (!mr) continue;
    const top = mr.n < 0 ? y + mr.n + 1 : y, bottom = top + Math.abs(mr.n);
    const right = c.ci + c.span;
    if (top < 0 || bottom > rows.length || right > cols.length) continue;

    // Validate the entire rectangle before consuming any placeholders. A row
    // may have separate &'s or one empty multicolumn covering several of them.
    const blanks = [];
    let ok = true;
    for (let k = top; ok && k < bottom; k++) {
      if (k === y) continue;
      for (let x = c.ci; x < right;) {
        const b = at(rows[k], x);
        if (!b || b.covered || b.rowspan || x + b.span > right || b.mcLead.length || b.mcTrail.length
          || !b.content.every((t) => R.isSp(t) || (t.t === "g" && t.kids.every((n) => R.isSp(n))))) { ok = false; break; }
        blanks.push([k, b]);
        x += b.span;
      }
    }
    if (!ok) continue;
    // HTML spans always start at the top. Keep the source cell's template,
    // including its own multicolumn rules and alignment, for an upward span.
    const first = top === y ? c : at(rows[top], c.ci);
    const blankSeps = !!first.mc;
    for (const [k, b] of blanks) {
      b.covered = true;
      // An internal @ slot is already inside the spanning td's colspan.
      b.internal = k === top || b.ci + b.span < right;
    }
    const css = rowPad("top", rows[top].above) + rowPad("bottom", rows[bottom - 1].below)
      + "vertical-align:" + mr.align + ";" + (mr.dim ? "" : "white-space:nowrap;");
    const wrap = mr.dim ? (html) => '<span style="display:inline-block;text-align:left;white-space:normal;width:' + mr.dim + ';">' + html + "</span>" : null;
    Object.assign(first, c, { covered: false, internal: false, blankSeps, rowspan: bottom - top, content: mr.text, css, wrap });
    if (first !== c) {
      upward = first.moved = c.covered = true;
      c.destination = first;
    }
  }
  // Upward spans change the order of the HTML. Run the cells in source
  // order first so their counters, citations and notes stay in that order.
  if (upward) for (const row of rows) for (const cell of row.cells) {
    if (cell.moved || (cell.covered && !cell.destination)) continue;
    const dest = cell.destination || cell;
    dest.html = R.inline(dest.content, ctx);
  }
}

/** Called once by render.mjs installTables. */
export function install(proto, CMDS, deps) {
  const { cssDim } = deps;
  // Only an unplanned span reaches inline rendering. Retain the draft's
  // text for advanced options, visibly flagged as an unsupported span.
  CMDS.multirow = function (nodes, i, ctx, flow) {
    const { struts, move, text, end } = multirowArgs(this, nodes, i);
    if ((!struts && !move) || !text.length) { this.unk("multirow", flow, ctx.st); return i; }
    this.problem("not-rendered", "\\multirow span");
    flow.html('<span class="unk" title="Unsupported \\multirow span">' + this.inline(text, this.innerCtx(ctx)) + "</span>", ctx.st);
    return end;
  };
  // A short stack takes its baseline from the last line. makecell and thead
  // keep their own centered box and normal line height.
  const stack = (short) => function (nodes, i, ctx, flow) {
    if (!short) [, i] = this.star(nodes, i);
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0);
    const pos = o ? this.str(o).trim() : "";
    const al = short ? (/^[lr]$/.test(pos) ? pos : "c") : /l/.test(pos) ? "l" : /r/.test(pos) ? "r" : "c";
    const ic = this.innerCtx(ctx);
    let h = short ? '<span class="mkbox al-' + al + '" style="line-height:1">'
      : '<span class="al-' + al + '" style="display:inline-block;vertical-align:middle">';
    for (let start = 0, k = 0; k <= a.length; k++) {
      const nm = this.csName(a[k]);
      if (k < a.length && nm !== "\\" && nm !== "tabularnewline") continue;
      const line = this.inline(a.slice(start, k), ic);
      if (nm === "\\") {
        let q = k + 1; while (this.isSp(a[q])) q++;
        if (this.isChar(a[q], 42)) k = q;
      }
      const [space, end] = this.opt(a, k);
      const gap = space && cssDim(this.str(space).replace(/^\s*\+\s*/, ""));
      if (space && !gap) this.unknownLength(space, gap);
      h += '<span style="display:block' + (gap ? ";margin-bottom:" + gap : "") + '">' + line + "</span>";
      k = end;
      start = k + 1;
    }
    flow.html(h + "</span>", ctx.st);
    return j;
  };
  CMDS.shortstack = stack(true);
  CMDS.makecell = CMDS.thead = stack(false);

  Object.assign(proto, {
    planMultirows(rows, cols, ctx) { multirows(this, rows, cols, cssDim, ctx); },
    // Before a rule, pad the preceding row. After a rule, pad the next
    // one. Leave unsupported uses to the visible unknown-command path.
    addLineSpace(kids, k, rows) {
      const row = rows.at(-1), prev = rows.at(-2);
      if (!this.booktabs || row.cells.length !== 1 || !row.cells[0].every((n) => this.isSp(n))) return;
      const [a, end] = this.opt(kids, k);
      let next = end + 1; while (this.isSp(kids[next])) next++;
      if (!a && this.isChar(kids[next], 91)) return;
      const above = row.top || !prev;
      if (above && (!kids[next] || /^(hline|toprule|midrule|bottomrule)$/.test(this.csName(kids[next])))) return;
      const s = a ? this.str(a).trim().replace(/^\+\s*/, "").replace(",", ".").toLowerCase() : ".5em";
      const gap = /^(?:\d+(?:\.\d*)?|\.\d+)\s*(?:pt|mm|cm|in|em|ex|bp|pc|sp)$/.test(s) && cssDim(s);
      if (!gap) return;
      const sums = above ? (row.above ??= {}) : (prev.below ??= {}), unit = gap.slice(-2);
      sums[unit] = (sums[unit] || 0) + parseFloat(gap);
      return end;
    },
    // Include grouped stacks, multicolumn contents and the row's @ material.
    tableRowStyle(r) {
      const hasStack = (n) => n.t === "g" ? n.kids.some(hasStack) : this.csName(n) === "shortstack";
      return rowPad("top", r.above) + rowPad("bottom", r.below)
        + (r.cells.some((cell) => cell.some(hasStack)) ? "vertical-align:baseline;" : "");
    },
    // (render.mjs tabular(), where it cuts rows: a longtable's part marker, read; false for anything else)
    // The rows before \endfirsthead are the first page's head, before \endhead the head of the pages after, before
    // \endfoot the foot of every page but the last, before \endlastfoot the last page's. Every part is kept and drawn
    // (what its rows do, their citations, counters, SageTeX items and notes, happens as in TeX, which typesets each
    // part): the heads first, the body, then the feet, as the table reads on its pages
    ltCut(nm, rows, env) {
      if (env !== "longtable" || !LT_ENDS.has(nm)) return false;
      const lt = (rows.lt ??= { at: 0, parts: [] });
      const cur = rows[rows.length - 1], part = rows.slice(lt.at, rows.length);
      // (the row the marker ends, empty: not a row; a rule above it (\midrule before the marker) the part's last row's)
      if (cur && cur.cells.length === 1 && cur.cells[0].every((y) => this.isSp(y))) { part.pop(); if (cur.top && part.length) part[part.length - 1].bottom = true; }
      lt.parts.push({ nm, rows: part });
      rows.splice(lt.at, rows.length - lt.at, { cells: [[]], top: false });
      return true;
    },
    // (render.mjs tabular(), after cutting: the heads, the body (its rules and last row as the core keeps them), the feet)
    ltEnd(rows) {
      const heads = rows.lt.parts.filter((p) => /head$/.test(p.nm)).flatMap((p) => p.rows), feet = rows.lt.parts.filter((p) => /foot$/.test(p.nm)).flatMap((p) => p.rows);
      if (!feet.length) { rows.unshift(...heads); return rows; }
      // (the feet before the body's empty last row, if there is one, so the core's handling of that row (a rule after the
      //  last \\) is as without them)
      const last = rows[rows.length - 1], empty = last && last.cells.length === 1 && last.cells[0].every((y) => this.isSp(y));
      const body = empty ? rows.slice(0, -1) : rows.slice(0);
      rows.length = 0; rows.push(...heads, ...body, ...feet, ...(empty ? [last] : []));
      return rows;
    },
  });
}
