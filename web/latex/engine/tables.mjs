// Table packages beyond the common tabular, a chunk of its own (dist/sagebrush-latex-tables.js, web/build.ts):
// multirow's \multirow, booktabs' \addlinespace, \shortstack, makecell's \makecell and \thead, and longtable's head and
// foot parts, judged on TeX Live's output (these packages are LPPL: their documentation and output only).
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
    flow.html(this.inline(t, ctx), ctx.st);
    return k;
  };
  // (booktabs' \addlinespace[length]: a little space between rows, nothing to read)
  CMDS.addlinespace = function (nodes, i) { return this.opt(nodes, i)[1]; };
  // (lines stacked in one cell: \shortstack[pos]{a\\b}, makecell's \makecell[pos]{a\\b} and \thead{...}, each line on
  //  its own; \shortstack's [pos] its alignment, makecell's the cell's (c by default))
  const stack = (al0) => function (nodes, i, ctx, flow) {
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0);
    const pos = o ? this.str(o) : "", al = /l/.test(pos) ? "left" : /r/.test(pos) ? "right" : al0;
    const lines = [[]];
    for (let k = 0; k < a.length; k++) { if (this.csName(a[k]) === "\\") { const [, k2] = this.opt(a, k); k = k2; lines.push([]); } else lines[lines.length - 1].push(a[k]); }
    flow.html('<span style="display:inline-block;vertical-align:middle;text-align:' + al + '">' + lines.map((l) => this.inline(l, ctx)).join("<br>") + "</span>", ctx.st);
    return j;
  };
  CMDS.shortstack = stack("center");
  CMDS.makecell = stack("center");
  CMDS.thead = stack("center");

  Object.assign(proto, {
    // (render.mjs tabular(), where it cuts rows: a longtable's part marker; false for anything else)
    // The rows given before \endfirsthead are the first page's head, those before \endhead the head repeated on later
    // pages (the first page's too when there is no \endfirsthead), those before \endfoot the foot of every page but the
    // last, those before \endlastfoot the last page's; a one-page table, as the PDF shows it: the first head, the rows,
    // then the last foot (else the foot)
    ltCut(nm, rows, env) {
      if (env !== "longtable" || !LT_ENDS.has(nm)) return false;
      const lt = (rows.lt ??= { at: 0, parts: {} });
      // (the rows of this part: from the last marker to the row being written, which the marker ends)
      const cur = rows[rows.length - 1], part = rows.slice(lt.at, rows.length);
      if (cur && cur.cells.length === 1 && cur.cells[0].every((y) => this.isSp(y))) part.pop();
      lt.parts[nm] = part;
      rows.splice(lt.at, rows.length - lt.at);
      rows.push({ cells: [[]], top: false });
      lt.at = rows.length - 1;
      return true;
    },
    // (render.mjs tabular(), after cutting: the parts put back in the order one page shows them)
    ltEnd(rows) {
      const p = rows.lt.parts, body = rows.slice(0);
      // (the row after the last \\, empty, ends the body, not the table: the foot follows the last row)
      const last = body[body.length - 1];
      if (last && last.cells.length === 1 && last.cells[0].every((y) => this.isSp(y))) body.pop();
      const head = p.endfirsthead ?? p.endhead ?? [], foot = p.endlastfoot ?? p.endfoot ?? [];
      rows.length = 0; rows.push(...head, ...body, ...foot);
      return rows;
    },
  });
}
