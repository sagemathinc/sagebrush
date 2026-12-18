// Table packages beyond the common tabular, a chunk of its own (dist/sagebrush-latex-tables.js, web/build.ts):
// multirow's \multirow, \shortstack, makecell's \makecell and \thead, longtable's head and foot parts (booktabs'
// \addlinespace outside a table; in one the core reads it with the rows), judged on TeX Live's output (these packages are LPPL: their documentation and output only).
// Fetched by the worker when a render meets one of their commands (render.mjs TABLE_CMDS: needTables) or the text loads
// one of their packages (pipeline.mjs declaresTables), installed by the host (render.mjs installTables), and the
// document rendered again; the CLI and the tests install it at once. Nothing here depends on the document's class.
let Flow = null;

// (longtable's part markers: the rows before each one are that part)
const LT_ENDS = new Set(["endfirsthead", "endhead", "endfoot", "endlastfoot"]);

/** Called once by render.mjs installTables. */
export function install(proto, CMDS, deps) {
  ({ Flow } = deps);
  // (\multirow[vpos]{rows}[bigstruts]{width}[vmove]{text}: its text, in the cell where it is written; the cells below
  //  it stay as the document leaves them (empty), as TeX's output has them)
  CMDS.multirow = function (nodes, i, ctx, flow) {
    let [, j] = this.opt(nodes, i); [, j] = this.arg(nodes, j); [, j] = this.opt(nodes, j); [, j] = this.arg(nodes, j); [, j] = this.opt(nodes, j);
    const [t, k] = this.arg(nodes, j);
    // (the cell's size and style are the flow's: the text inside isn't sized again)
    flow.html(this.inline(t, this.innerCtx(ctx)), ctx.st);
    return k;
  };
  // (booktabs' \addlinespace[length]: a little space between rows, nothing to read)
  CMDS.addlinespace = function (nodes, i) { return this.opt(nodes, i)[1]; };
  // (lines stacked in one cell: \shortstack[pos]{a\\b}, makecell's \makecell[pos]{a\\b} (and \makecell*) and \thead{...},
  //  each line on its own, at \\ (its * and [space] read) or \tabularnewline; \shortstack's [pos] its alignment,
  //  makecell's the cell's (c by default))
  const stack = (al0) => function (nodes, i, ctx, flow) {
    let i0 = i; { let q = i + 1; while (q < nodes.length && this.isSp(nodes[q])) q++; if (nodes[q] && nodes[q].t === "x" && this.str([nodes[q]]) === "*") i0 = q; }
    const [o, j0] = this.opt(nodes, i0), [a, j] = this.arg(nodes, j0);
    const pos = o ? this.str(o) : "", al = /l/.test(pos) ? "left" : /r/.test(pos) ? "right" : al0;
    const lines = [[]];
    for (let k = 0; k < a.length; k++) {
      const nm = this.csName(a[k]);
      if (nm === "\\" || nm === "tabularnewline") {
        let q = k + 1; while (q < a.length && this.isSp(a[q])) q++;
        if (nm === "\\" && a[q] && a[q].t === "x" && this.str([a[q]]) === "*") k = q;
        const [, k2] = this.opt(a, k); k = k2; lines.push([]);
      } else lines[lines.length - 1].push(a[k]);
    }
    const ic = this.innerCtx(ctx);
    flow.html('<span style="display:inline-block;vertical-align:middle;text-align:' + al + '">' + lines.map((l) => this.inline(l, ic)).join("<br>") + "</span>", ctx.st);
    return j;
  };
  CMDS.shortstack = stack("center");
  CMDS.makecell = stack("center");
  CMDS.thead = stack("center");

  Object.assign(proto, {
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
