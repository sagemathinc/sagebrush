// Basic tcolorbox and framed, installed by the worker on first use. Only colorOf and cssDim supply
// document values to CSS. Titles and font switches go through the same renderer as the box's text.

// Take token helpers from the worker so this chunk carries no copy of the expander.
export function definitions({ CAT, mkChar, catOf, SPACE_TOK }) {
  const open = mkChar(CAT.BGROUP, 123), close = mkChar(CAT.EGROUP, 125);
  const group = (a) => [open].concat(a, close);
  const bracket = (a) => a ? [mkChar(CAT.OTHER, 91)].concat(a, mkChar(CAT.OTHER, 93)) : [];

  // Split before expansion, once the environment has substituted its parameters. A comma
  // or closing bracket produced by a macro in a title is text, never a delimiter.
  function* entries(tokens) {
    let start = 0, eq = -1, depth = 0;
    for (let i = 0; i <= tokens.length; i++) {
      const t = tokens[i];
      if (i < tokens.length) {
        if (catOf(t) === CAT.BGROUP) depth++;
        if (catOf(t) === CAT.EGROUP) depth--;
        if (depth) continue;
        if (eq < 0 && t === mkChar(CAT.OTHER, 61)) eq = i;
        if (t !== mkChar(CAT.OTHER, 44)) continue;
      }
      let a = eq < 0 ? i : eq + 1, b = i;
      while (a < b && tokens[a] === SPACE_TOK) a++;
      while (b > a && tokens[b - 1] === SPACE_TOK) b--;
      if (i > start) yield [tokens.slice(start, eq < 0 ? i : eq), tokens.slice(a, b)];
      start = i + 1; eq = -1;
    }
  }
  // A value that is already one group from its first token to its last ({\\bfseries}, {yellow}) is kept as it is.
  function whole(v) {
    if (catOf(v[0]) !== CAT.BGROUP) return false;
    let d = 0;
    for (let i = 0; i < v.length; i++) {
      if (catOf(v[i]) === CAT.BGROUP) d++;
      else if (catOf(v[i]) === CAT.EGROUP && --d === 0) return i === v.length - 1;
    }
    return false;
  }
  function report(m, kind, name) { m.mark({ k: "box", cmd: "problem", kind, name }); }
  function ignored(m, opts) {
    for (const [key] of entries(opts || [])) {
      const name = m.toks2str(key).trim();
      if (name) report(m, "unsupported-option", "tcolorbox " + name);
    }
  }
  function boxArgs(m, small) {
    const args = [];
    for (const [key, value] of entries(m.readOptRaw() || [])) {
      args.push(open);
      for (const t of key) args.push(t);
      args.push(close, open);
      for (const t of value) args.push(t);
      args.push(close);
    }
    // Reinsert groups for the normal bounded expansion pass, including a one-token argument.
    if (small) m.pushList(group(m.readArgRaw()));
    m.pushList(group(args));
  }
  function newBox() {
    const init = this.readOptRaw(), name = this.readArgRaw(), n = this.readOptRaw(), d = n && this.readOptRaw(), opts = this.readArgRaw();
    ignored(this, init);
    const env = this.toks2str(name).trim();
    if (this.getS("m:" + env) !== undefined) { report(this, "redefined", env); return; }
    if (n && !/^\d$/.test(this.toks2str(n).trim())) { this.d("E-ILLEGAL-PARAMETER"); return; }
    // Each value braced, so a bracket in it (title=Problem [#1 points]) can't end the options.
    const braced = [];
    for (const [key, value] of entries(opts)) braced.push(...key, ...(value.length ? [mkChar(CAT.OTHER, 61), ...(whole(value) ? value : group(value))] : []), mkChar(CAT.OTHER, 44));
    this.pushList(this.tokenizeString("\\newenvironment{").concat(name, close, bracket(n), bracket(d),
      this.tokenizeString("{\\begin{tcolorbox}["), braced, this.tokenizeString("]}{\\end{tcolorbox}}")));
  }

  // Like \providecommand, only at an actual package load. Only these meanings emit
  // box markers, so a document's own commands and environments keep their normal path.
  return function provide(pkg, opts) {
    const add = (name, fn) => { if (this.getS("m:" + name) === undefined) this.prim(name, fn); };
    if (pkg === "framed") {
      for (const env of ["framed", "shaded", "snugshade", "leftbar"]) add(env, function () { this.mark({ k: "box", env }); });
      return;
    }
    ignored(this, opts);
    add("tcolorbox", function () { this.mark({ k: "box", env: "tcolorbox" }); boxArgs(this, false); });
    add("tcbox", function () { this.mark({ k: "box", cmd: "tcbox" }); boxArgs(this, true); });
    add("newtcolorbox", newBox);
    add("tcbset", function () { ignored(this, this.readArgRaw()); });
    // (\tcbuselibrary is the machine's own, which loads what a library brings and hands the command on: said below)
    this.mark({ k: "box", cmd: "library" });
  };
}

const corners = ["northwest", "northeast", "southeast", "southwest"];

// Each key and value now has its own group. Strip just the braces around a value.
function options(r, nodes, cssDim) {
  const o = { colframe: r.colorOf("black!75"), colback: r.colorOf("black!5"), coltitle: "#fff",
    boxrule: "0.5mm", arc: "1mm", left: "4mm", right: "4mm", top: "2mm", bottom: "2mm", sharp: new Set() };
  for (let i = 0; i + 1 < nodes.length; i += 2) {
    const key = r.str(nodes[i].kids || []).trim(), v = nodes[i + 1].kids || [];
    const value = v.length === 1 && v[0].t === "g" ? v[0].kids : v;
    if (!key) continue;
    if (key === "title" || key === "fonttitle") { o[key] = value; continue; }
    const s = r.str(value).trim();
    if (key === "sharp corners") {
      const side = /^(north|south|east|west)$/.test(s);
      const matched = corners.filter((c) => !s || s === "all" || c === s || (side && c.includes(s)));
      if (matched.length) { for (const c of matched) o.sharp.add(c); continue; }
    } else if (key === "halign" && /^(justify|(?:flush )?(left|right|center))$/.test(s)) {
      o.al = s === "justify" ? "" : s.replace(/^flush /, "")[0];
      continue;
    } else if (/^(colframe|colback|coltitle)$/.test(key)) {
      const color = r.colorOf(s);
      if (color) { o[key] = color; continue; }
    } else if (/^(width|height|arc|boxrule|left|right|top|bottom)$/.test(key)) {
      const dim = cssDim(s.replace(/^\\(textwidth|linewidth|columnwidth|hsize|textheight)$/, "1$&"), true);
      if (dim) { o[key] = dim; continue; }
    }
    r.problem("unsupported-option", "tcolorbox " + key);
  }
  return o;
}

// The outside radius includes the rule. The fixed 1mm box separation is additional to all four
// insets (tcolorbox manual, Geometry). Subtraction of a negative also works for mixed CSS units.
function plus(x, y) {
  if (x.endsWith("mm") && y.endsWith("mm")) return (parseFloat(x) + parseFloat(y)) + "mm";
  return "calc(" + x + " - -" + y + ")";
}
function tcolorbox(r, o, kids, ctx, flow, small) {
  const rule = o.boxrule, arc = plus(o.arc, rule);
  const radius = o.sharp.size === 4 ? "0" : o.sharp.size ? corners.map((c) => o.sharp.has(c) ? "0" : arc).join(" ") : arc;
  const style = "box-sizing:border-box;margin:0.6em 0;width:" + (small ? "fit-content" : o.width || "100%")
    + (o.height ? ";height:" + o.height : "") + ";border:" + rule + " solid " + o.colframe
    + ";border-radius:" + radius + ";background:" + o.colback;
  const left = plus(o.left, "1mm"), right = plus(o.right, "1mm");
  let head = "";
  if (o.title?.length) {
    const title = r.inline((o.fonttitle || []).concat(o.title), { ...ctx, st: { ...ctx.st, color: o.coltitle } });
    const top = corners.slice(0, 2).map((c) => o.sharp.has(c) ? "0" : o.arc).join(" ");
    head = '<div class="tcb-title" style="background:' + o.colframe + ";border-radius:" + top + " 0 0;padding:1mm " + right + " 1mm " + left
      + ";border-bottom:" + rule + " solid " + o.colframe + '">' + title + "</div>";
  }
  const box = flow.open("div", ' class="tcolorbox" style="' + style + '"', head);
  const body = flow.open("div", ' class="tcb-body" style="padding:' + plus(o.top, "1mm") + " " + right + " " + plus(o.bottom, "1mm") + " " + left + '"');
  flow.noindent = true;
  r.walk(kids, { ...ctx, st: { ...ctx.st, al: o.al || "" } }, flow);
  flow.close(body);
  flow.close(box);
  flow.noindent = true;
}

export function install(proto, cmds, cssDim, commands) {
  // Only once tcolorbox is loaded from TeX, not by the document's own file or not at all.
  cmds.library = function (nodes, i) { this.boxLibrary = true; return i; };
  commands.tcbuselibrary = function (nodes, i, ctx, flow) {
    if (!this.boxLibrary) { this.unk("tcbuselibrary", flow, ctx.st); return i; }
    const [a, j] = this.arg(nodes, i);
    this.prePush({ kind: "unsupported-library", name: "tcbuselibrary{" + this.str(a) + "}", ...this.where() });
    return j;
  };
  proto.boxEnv = function ({ env, kids }, ctx, flow) {
    if (env === "tcolorbox") {
      const [opt, j] = this.arg(kids, -1);
      return tcolorbox(this, options(this, opt, cssDim), kids.slice(j + 1), ctx, flow, false);
    }
    // A normal frame fits the line. The two backgrounds extend into the margins by their padding.
    let style;
    if (env === "framed") style = "border:0.4pt solid;padding:9pt;margin:0.8em 0";
    else if (env === "leftbar") style = "border-left:3pt solid;padding-left:10pt;margin:0.8em 0";
    else {
      const pad = env === "shaded" ? "9pt" : "3pt", color = this.colorOf("shadecolor");
      style = "padding:" + pad + ";margin:0.8em -" + pad;
      if (color) style += ";background:" + color;
      else this.problem("not-rendered", "undefined shadecolor");
    }
    const box = flow.open("div", ' class="' + env + '" style="' + style + '"');
    this.walk(kids, ctx, flow);
    flow.close(box);
  };
  cmds.tcbox = function (nodes, i, ctx, flow) {
    const [opt, j] = this.arg(nodes, i), [a, k] = this.arg(nodes, j);
    tcolorbox(this, options(this, opt, cssDim), a, ctx, flow, true);
    return k;
  };
  cmds.problem = function (nodes, i) {
    const { kind, name } = nodes[i];
    this.prePush({ kind, name, ...this.where() });
    return i;
  };
}
