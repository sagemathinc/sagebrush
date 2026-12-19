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

/** Called once by render.mjs installTables. */
export function install(proto, CMDS, deps) {
  const { cssDim } = deps;
  // (\multirow[vpos]{rows}[bigstruts]{width}[vmove]{text}: its text, in the cell where it is written; the cells below
  //  it stay as the document leaves them (empty), as TeX's output has them)
  CMDS.multirow = function (nodes, i, ctx, flow) {
    let [, j] = this.opt(nodes, i); [, j] = this.arg(nodes, j); [, j] = this.opt(nodes, j); [, j] = this.arg(nodes, j); [, j] = this.opt(nodes, j);
    const [t, k] = this.arg(nodes, j);
    // (the cell's size and style are the flow's: the text inside isn't sized again)
    flow.html(this.inline(t, this.innerCtx(ctx)), ctx.st);
    return k;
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
