// The exam class (examdoc, sections 3.1, 4 and 7). Work on the expanded tree, including macros
// and inputs. Only this render's tree holds the item boundaries and totals, never an incremental unit.
const levels = ["questions", "parts", "subparts", "subsubparts"];
const greek = "αβγδϵζηθικλµνξoπρστυϕχψω";
const line = "repeating-linear-gradient(transparent 0,transparent .24in,currentColor .25in)";
const grid = "#aaa 0,#aaa 1px,transparent 1px,transparent 5mm";
const spaces = {
  makeemptybox: "border:1px solid currentColor",
  fillwithlines: "background:" + line,
  fillwithdottedlines: "background:repeating-linear-gradient(90deg,transparent 0,transparent 1px,white 1px,white 4px)," + line,
  fillwithgrid: "background:repeating-linear-gradient(" + grid + "),repeating-linear-gradient(90deg," + grid + ")",
};

// exam writes halves as \half. Also accept decimal point values in the preview.
function value(s) {
  const half = /^(\d*)\s*\\half$/.exec(s);
  if (half) return Number(half[1]) + 0.5;
  return /^(?:\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

// (examdoc 7: answers are printed with the option answers or \printanswers, which \ifprintanswers tells: the machine's
//  test, and the renderer's switch, each local to its group)
const print = (on) => function () { this.letTo(this.csTok("ifprintanswers"), this.csTok(on ? "iftrue" : "iffalse")); this.emit(this.csTok(on ? "printanswers" : "noprintanswers")); };
export const CLASS_COMMANDS = [[/^exam$/, [["printanswers", print(true)], ["printanswerstrue", print(true)], ["noprintanswers", print(false)], ["printanswersfalse", print(false)],
  "solutiontitle", "framedsolutions", "unframedsolutions", "shadedsolutions"], (m, opt) => { m.letTo(m.csTok("ifprintanswers"), m.csTok(/(^|[[,\s])answers\s*($|[\],])/.test(opt) ? "iftrue" : "iffalse"), true); m.setS("own:question", 1, true); }]];
// (what an answer leaves when it isn't printed)
const blanks = { solution: null, solutionorbox: "makeemptybox", solutionorlines: "fillwithlines", solutionordottedlines: "fillwithdottedlines", solutionorgrid: "fillwithgrid" };

function collect(R, root) {
  const totals = { numquestions: 0, numparts: 0, numsubparts: 0, numsubsubparts: 0, numbonusquestions: 0, numpoints: 0, numbonuspoints: 0 };
  const questions = new Map();
  // The switches also affect the questions after a parts environment ends.
  let add = false, decimals = false, answers = false, count = 0;
  // (count: the counter question, which a step inside a group, a part or an answer moves too)
  function scan(nodes, question, list, number = 0) {
    let start = 0, item;
    const end = (i) => {
      const body = nodes.slice(start, i);
      if (item) item.body = body;
      else list.lead = body;
    };
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], name = R.csName(n);
      if (n.t === "cls") { const o = (n.opt || "").split(",").map((x) => x.trim()); add = o.includes("addpoints"); answers = o.includes("answers"); }
      if (name === "addpoints" || name === "noaddpoints") add = name === "addpoints";
      if (n.t === "C" && n.name === "question") count = n.add ? count + n.v : n.v;
      // A brace group can contain whole items. Share the enclosing list's numbering,
      // but keep the group intact for rendering local styles and unit names.
      if (list && n.t === "g") {
        const group = { depth: list.depth, items: [] };
        [number, question] = scan(n.kids, question, group, number);
        if (group.items.length) {
          end(i);
          item = { exam: group };
          list.items.push(item);
          start = i + 1;
        }
        continue;
      }
      if (n.kids) {
        const depth = n.t === "e" && !n.user ? levels.indexOf(n.env) : -1;
        if (depth === 0 || (depth > 0 && question)) n.exam = { depth, items: [] };
        if (!depth) count = 0;
        scan(n.kids, question, n.exam);
      }
      if (!list || !name) continue;
      const d = list.depth, unit = levels[d].slice(0, -1);
      const bonus = d < 3 && name === "bonus" + unit, titled = !d && name === "titledquestion";
      if (name !== unit && !bonus && !titled) continue;
      end(i);
      let title = null;
      if (titled) [title, i] = R.arg(nodes, i);
      const [opt, j] = R.opt(nodes, i);
      i = j;
      start = j + 1;
      item = { number: d ? ++number : ++count, title, bonus, total: 0, pos: n.p, file: n.fp };
      list.items.push(item);
      totals["num" + levels[d]]++;
      if (!d) {
        question = item;
        questions.set(count, item);
        if (bonus) totals.numbonusquestions++;
      }
      // (the label shows with or without addpoints, as pdflatex prints it; addpoints only decides what the totals count)
      if (opt) {
        const label = R.str(opt), raw = label.trim(), points = value(raw);
        if (!Number.isFinite(points)) {
          if (add && raw) item.invalid = opt;
          else item.points = opt; // render as inline material, never raw HTML
          continue;
        }
        item.points = raw.replace(/\\half$/, "½");
        item.one = label === "1" || (opt.length === 1 && R.csName(opt[0]) === "half");
        if (raw.includes(".")) decimals = true;
        if (!add) continue;
        if (bonus) totals.numbonuspoints += points;
        else { totals.numpoints += points; question.total += points; }
      }
    }
    if (list) end(nodes.length);
    return [number, question];
  }
  scan(root);
  function amount(n) {
    if (!decimals && n % 1 === 0.5) return (Math.floor(n) || "") + "½";
    return String(Number(n.toPrecision(15)));
  }
  return { totals, questions, amount, answers };
}

export function install({ alph, roman, cssDim, fitsBoxes }) {
  return function prepare(R, nodes) {
    const { totals, questions, amount, answers } = collect(R, nodes);
    R.ctr.question = 0;
    // Margin, box and format switches persist across lists. Unit names are group-local.
    let margin, box, format, current;
    // A format, title or unit can be used repeatedly. Guard self-references and charge
    // repeated material to the renderer's existing budget for copied boxes.
    const active = new Set();
    function template(a, ctx) {
      if (active.has(a) || !fitsBoxes(R.boxUsed, a.length)) {
        R.problem("not-rendered", "recursive or oversized exam format");
        return "";
      }
      active.add(a);
      R.boxUsed += a.length;
      try {
        const html = R.inline(a, ctx);
        if (!fitsBoxes(R.boxUsed, html.length)) { R.problem("not-rendered", "oversized exam format"); return ""; }
        R.boxUsed += html.length;
        return html;
      } finally { active.delete(a); }
    }

    function points(item, ctx, bare = false) {
      if (item?.points == null) return "";
      const style = ctx.exam || {};
      const words = item.bonus ? style.bonuspointpoints : style.pointpoints;
      const one = item.one;
      let text = typeof item.points === "string" ? item.points : template(item.points, ctx);
      if (margin && !bare) {
        if (item.bonus) text += " (bonus)";
      } else {
        const unit = words ? template(words[one ? 0 : 1], ctx) : (one ? "point" : "points") + (item.bonus ? " (bonus)" : "");
        if (unit) text += " " + unit;
      }
      if (bare) return text;
      if (box === "boxedpoints") return '<span class="tex-fbox">' + text + "</span>";
      return box === "bracketedpoints" ? "[" + text + "]" : "(" + text + ")";
    }

    function list(n, ctx, flow) {
      const { depth, items, lead } = n.exam;
      if (!depth && n.env) R.ctr.question = 0;
      // A separate block per question gives it its own source position and preview chunk.
      R.walk(lead, ctx, flow);
      for (const item of items) {
        if (item.exam) {
          list(item, { ...ctx, st: { ...ctx.st } }, flow);
          R.walk(item.body, ctx, flow);
          continue;
        }
        if (item.pos !== undefined) R.lastPos = flow.pos = item.pos;
        if (item.file !== undefined) R.lastFile = item.file;
        if (!depth) { current = item; R.ctr.question = item.number; }
        if (item.points != null) ctx.lastPoints = item;
        const k = item.number;
        const fmt = !depth && !item.bonus && format;
        const ref = depth === 0 ? String(k) : depth === 1 ? alph(k) : depth === 2 ? roman(k) : greek[k - 1] || String(k);
        const label = depth === 1 ? "(" + ref + ")" : ref + (depth === 3 ? ")" : ".");
        const id = R.nid("it");
        R.setTarget(ref, id, "item");
        const p = fmt ? "" : points(item, ctx);
        const left = p && margin === "left", right = p && margin === "right";
        // Size both margins from their contents, inside the preview piece's paint boundary.
        const head = fmt ? '<div style="display:flex;align-items:baseline">' + template(fmt, { ...ctx, qformat: true }) + "</div>" :
          '<span style="flex:none;min-width:1.5em;text-align:right;white-space:nowrap">' + (left ? p + " " : "") + label + "</span>";
        const block = flow.open("div", ' class="exam-' + levels[depth].slice(0, -1) + '" id="' + id +
          '" style="margin-top:.5em' + (fmt ? "" : ";display:flex;gap:.5em") + '"', head);
        if (!fmt) flow.open("div", ' style="flex:1;min-width:0"');
        if (right) block.tail = '<span style="white-space:nowrap">' + p + "</span>";
        flow.noindent = true;
        if (item.invalid) {
          R.problem("not-rendered", "invalid exam points");
          R.walk(item.invalid, ctx, flow);
        }
        if (p && !margin) flow.html(p + " ", ctx.st);
        R.walk(item.body, ctx, flow);
        flow.close(block);
      }
    }

    // The space an answer or \makeemptybox and its kin leave. A percentage height would refer to the enclosing block's
    // height, not the exam text width (6.5in on letter paper). Flexible glue needs pagination.
    function room(length, kind, ctx, flow) {
      const width = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)?\s*\\textwidth$/.exec(length);
      const h = width ? cssDim((Number(width[1] + (width[2] || "1")) * 6.5).toFixed(6) + "in") : length.includes("\\") ? R.dim(length, ctx) : cssDim(length);
      if (!h || h.endsWith("%")) { R.problem("not-rendered", "unknown exam answer-space length"); return; }
      flow.block('<div class="exam-space" style="height:' + (h.startsWith("-") ? "0" : h) + (kind ? ";" + spaces[kind] : "") + '"></div>');
    }

    // An answer: in its frame with its title, else the space it leaves.
    function answer(n, ctx, flow) {
      if (!Object.hasOwn(blanks, n.env)) return false;
      const style = ctx.exam || {}, [title, ...rest] = n.kids, [size, j] = R.opt(rest, -1), kids = size ? rest.slice(j + 1) : rest;
      if (style.answers ?? answers) {
        const frame = style.frame ?? "framedsolutions";
        const b = flow.open("div", ' class="exam-solution" style="margin:.5em 0' + (frame === "framedsolutions" ? ";border:1px solid currentColor;padding:.4em" : frame === "shadedsolutions" ? ";background:rgba(128,128,128,.2);padding:.4em" : "") + '"');
        flow.noindent = true;
        R.walk([title, ...kids], ctx, flow); flow.close(b);
        return true;
      }
      if (size && R.str(size).trim()) room(R.str(size).trim(), blanks[n.env], ctx, flow);
      // (its numbers count, but nothing of it is printed: no text, no label, no note, no line in a list of contents)
      const keep = [new Map(R.labels), R.labelKeys.length, R.fnotes.length, R.target, R.toc.length, Object.entries(R.floatLines ?? {}).map(([k, v]) => [k, v.slice()])];
      R.walk(kids, ctx, new flow.constructor(false));
      R.labels = keep[0]; R.labelKeys.length = keep[1]; R.fnotes.length = keep[2]; R.target = keep[3]; R.toc.length = keep[4]; if (R.floatLines) R.floatLines = Object.fromEntries(keep[5]);
      return true;
    }

    function command(name, nodes, i, ctx, flow) {
      const style = ctx.exam || {}, q = current;
      if (Object.hasOwn(totals, name)) { flow.text(amount(totals[name]), ctx.st); return i; }
      if (Object.hasOwn(spaces, name)) {
        const [a, j] = R.arg(nodes, i); room(R.str(a).trim(), name, ctx, flow); return j;
      }
      switch (name) {
        case "addpoints": case "noaddpoints": return i;
        case "printanswers": case "noprintanswers": ctx.exam = { ...style, answers: name === "printanswers" }; return i;
        case "framedsolutions": case "unframedsolutions": case "shadedsolutions": ctx.exam = { ...style, frame: name }; return i;
        case "solutiontitle": flow.html("<b>Solution:</b> ", ctx.st); return i;
        case "pointsinmargin": case "pointsinrightmargin": case "nopointsinmargin":
          margin = name === "pointsinmargin" ? "left" : name === "pointsinrightmargin" ? "right" : null; return i;
        case "boxedpoints": case "bracketedpoints":
          box = name; return i;
        case "qformat": {
          const [a, j] = R.arg(nodes, i);
          format = a; return j;
        }
        case "pointpoints": case "bonuspointpoints": {
          const [a, j] = R.arg(nodes, i), [b, k] = R.arg(nodes, j);
          ctx.exam = { ...style, [name]: [a, b] }; return k;
        }
        case "pointsofquestion": {
          const [a, j] = R.arg(nodes, i);
          const item = questions.get(Number(R.str(a)));
          flow.text(item ? amount(item.total) : "??", ctx.st); return j;
        }
        case "droppoints":
          flow.html('<span style="float:right">' + points(ctx.lastPoints, ctx) + "</span>", ctx.st);
          flow.par(); return i;
        case "thequestion": case "thequestiontitle": case "totalpoints": case "thepoints":
          if (!q) return;
          if (name === "thepoints") { if (ctx.qformat) flow.html(points(q, ctx, true), ctx.st); }
          else if (name === "thequestiontitle" && q.title) flow.html(template(q.title, ctx), ctx.st);
          else flow.text(name === "totalpoints" ? amount(questions.get(q.number).total) : String(R.ctr.question), ctx.st);
          return i;
        case "dotfill": case "hfill":
          if (!ctx.qformat) return;
          // A neutral run splits the surrounding styled spans so the fill is a flex item.
          flow.html('<span style="flex:1' + (name === "dotfill" ? ";border-bottom:1px dotted currentColor" : "") + '"></span>', {});
          return i;
      }
    }
    return { command, list, answer };
  };
}
