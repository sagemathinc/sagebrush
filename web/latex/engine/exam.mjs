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

function collect(R, root) {
  const totals = { numquestions: 0, numparts: 0, numsubparts: 0, numsubsubparts: 0, numbonusquestions: 0, numpoints: 0, numbonuspoints: 0 };
  const questions = new Map();
  // The switches also affect the questions after a parts environment ends.
  let add = false, decimals = false;
  function scan(nodes, question, list) {
    let number = 0, start = 0, item;
    const end = (i) => {
      const body = nodes.slice(start, i);
      if (item) item.body = body;
      else list.lead = body;
    };
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], name = R.csName(n);
      if (n.t === "cls") add = (n.opt || "").split(",").some((x) => x.trim() === "addpoints");
      if (name === "addpoints" || name === "noaddpoints") add = name === "addpoints";
      if (list && n.t === "C" && n.name === "question" && !list.depth) number = n.v;
      if (n.kids) {
        const depth = n.t === "e" && !n.user ? levels.indexOf(n.env) : -1;
        if (depth === 0 || (depth > 0 && question)) n.exam = { depth, items: [] };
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
      item = { number: ++number, title, bonus, total: 0, pos: n.p, file: n.fp };
      list.items.push(item);
      totals["num" + levels[d]]++;
      if (!d) {
        question = item;
        questions.set(number, item);
        if (bonus) totals.numbonusquestions++;
      }
      // (the label shows with or without addpoints, as pdflatex prints it; addpoints only decides what the totals count)
      if (opt) {
        const raw = R.str(opt).trim(), points = value(raw);
        if (!Number.isFinite(points)) { item.invalid = opt; continue; }
        if (raw.includes(".")) decimals = true;
        item.points = points;
        item.text = raw.replace(/\\half$/, "½");
        if (!add) continue;
        if (bonus) totals.numbonuspoints += points;
        else { totals.numpoints += points; question.total += points; }
      }
    }
    if (list) end(nodes.length);
  }
  scan(root);
  function amount(n) {
    if (!decimals && n % 1 === 0.5) return (Math.floor(n) || "") + "½";
    return String(Number(n.toPrecision(15)));
  }
  return { totals, questions, amount };
}

export function install({ alph, roman, cssDim, fitsBoxes }) {
  return function prepare(R, nodes) {
    const { totals, questions, amount } = collect(R, nodes);
    // Margin, box and format switches persist across lists. Unit names are group-local.
    let margin, box, format;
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
      const one = item.points === 1 || item.points === 0.5;
      let text = item.text;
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
      // A separate block per question gives it its own source position and preview chunk.
      R.walk(lead, ctx, flow);
      for (const item of items) {
        if (item.pos !== undefined) R.lastPos = flow.pos = item.pos;
        if (item.file !== undefined) R.lastFile = item.file;
        if (!depth) ctx.question = item;
        if (item.points != null) ctx.lastPoints = item;
        const k = item.number;
        const fmt = !depth && !item.bonus && format;
        const ref = depth === 0 ? String(k) : depth === 1 ? alph(k) : depth === 2 ? roman(k) : greek[k - 1] || String(k);
        const label = depth === 1 ? "(" + ref + ")" : ref + (depth === 3 ? ")" : ".");
        const id = R.nid("it");
        R.setTarget(ref, id, "item");
        const p = fmt ? "" : points(item, ctx);
        const left = p && margin === "left", right = p && margin === "right";
        const indent = fmt ? "0" : left && item.bonus ? "5em" : "2em";
        const head = fmt ? '<div style="display:flex;align-items:baseline">' + template(fmt, { ...ctx, qformat: true }) + "</div>" :
          '<span style="position:absolute;right:100%;margin-right:.5em;white-space:nowrap">' + (left ? p + " " : "") + label + "</span>";
        const block = flow.open("div", ' class="exam-' + levels[depth].slice(0, -1) + '" id="' + id +
          '" style="position:relative;margin:.5em ' + (right ? "3em" : "0") + " 0 " + indent + '"', head);
        flow.noindent = true;
        if (item.invalid) {
          R.problem("not-rendered", "invalid exam points");
          R.walk(item.invalid, ctx, flow);
        }
        if (p && !left) flow.html(right ? '<span style="position:absolute;left:100%;margin-left:.5em;white-space:nowrap">' + p + "</span>" : p + " ", ctx.st);
        R.walk(item.body, ctx, flow);
        flow.close(block);
      }
    }

    function command(name, nodes, i, ctx, flow) {
      const style = ctx.exam || {}, q = ctx.question;
      if (Object.hasOwn(totals, name)) { flow.text(amount(totals[name]), ctx.st); return i; }
      if (Object.hasOwn(spaces, name)) {
        const [a, j] = R.arg(nodes, i), h = cssDim(R.str(a));
        R.unknownLength(a, h);
        flow.block('<div class="exam-space" style="height:' + (h && !h.startsWith("-") ? h : "0") + ";" + spaces[name] + '"></div>');
        return j;
      }
      switch (name) {
        case "addpoints": case "noaddpoints": return i;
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
          else flow.text(name === "totalpoints" ? amount(questions.get(q.number).total) : String(q.number), ctx.st);
          return i;
        case "dotfill": case "hfill":
          if (!ctx.qformat) return;
          flow.html('<span style="flex:1' + (name === "dotfill" ? ";border-bottom:1px dotted currentColor" : "") + '"></span>', ctx.st);
          return i;
      }
    }
    return { command, list };
  };
}
