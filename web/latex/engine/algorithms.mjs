// Ordinary ruled floats and the two built-in pseudocode dialects. Clean-room references:
// algorithms §§3–5, algorithmicx §§2–3 and the package fixtures' TeX output.
// Installed by the worker on first use. All document state belongs to this render.

import { packageCommands } from "./implied.mjs";

const algorithmPackages = new Map();
function register(pkg, env, names) {
  const commands = {
    [env]: function (t) {
      // A package-defined environment runs this primitive just inside its group.
      // A document's own begin macro runs instead and never emits the marker.
      if (this.groups.at(-1)?.env === env) this.mark({ k: "algEnv", env });
      else this.emit(t);
    },
    ["end" + env]: function (t) { if (this.groups.at(-1)?.env !== env) this.emit(t); },
  };
  for (const name of names) {
    // Keep the command name for ordinary diagnostics outside a supported list.
    const cs = pkg === "algorithmic" ? name.toUpperCase() : name;
    commands[cs] = function () { this.mark({ k: "algCmd", v: this.csTok(cs), cmd: name }); };
  }
  algorithmPackages.set(pkg, commands);
  packageCommands({ packages: [pkg], commands });
}

const keywords = ["Require", "Ensure", "State", "If", "ElsIf", "Else", "EndIf", "For", "EndFor", "While", "EndWhile", "Return"];
register("algorithm", "algorithm", []);
register("algorithmic", "algorithmic", keywords);
register("algpseudocode", "algorithmic", keywords);

export function ownsCommand(r, name) {
  for (const [pkg, commands] of algorithmPackages) if (r.loaded("pkg", pkg) && Object.hasOwn(commands, name)) return true;
  return false;
}

// (effective package/class options and counter requests come from expansion, including inputs and taken branches;
//  these bounded flags decline unsupported layout and never install a command)
export function exclusions(source, events = []) {
  const excluded = new Set();
  for (const e of events) {
    if ((e.k === "pkg" || e.k === "pkgopt") && e.opt?.trim()) {
      for (const name of e.names || []) if (algorithmPackages.has(name)) excluded.add(name);
    }
    if (e.k === "ctrset" && e.name === "algorithm") return new Set(algorithmPackages.keys());
    if (e.k === "cls" && /(?:^|,)\s*(?:noend|end|section|subsection|chapter|part|plain|ruled|boxed)\s*(?:,|$)|\\/.test(e.opt || "")) {
      for (const name of algorithmPackages.keys()) excluded.add(name);
    }
  }
  const options = /%[^\n]*|\\(?:usepackage|RequirePackage)\s*\[[^\]\\]*\]\s*\{([^{}]*)\}|\\PassOptionsToPackage\s*\{[^{}]*\}\s*\{([^{}]*)\}/g;
  for (const m of source.matchAll(options)) {
    if (m[0][0] !== "%") for (const name of (m[1] || m[2]).split(",")) if (algorithmPackages.has(name.trim())) excluded.add(name.trim());
  }
  const custom = /%[^\n]*|\\(?:alg(?:new|renew|def|language)|floatname|floatstyle|restylefloat)|\\(?:renewcommand\*?\s*(?:\{\s*)?|def\s*)\\(?:algorithmic[a-z]+|thealgorithm)|\\(?:setcounter|addtocounter|stepcounter|refstepcounter)\s*\{algorithm\}/g;
  for (const m of source.matchAll(custom)) if (m[0][0] !== "%") return new Set(["algorithm", "algorithmic", "algpseudocode"]);
  return excluded;
}

const conflicting = (r) => r.loaded("pkg", "algorithmic") && r.loaded("pkg", "algpseudocode");

export function declare(r, name) {
  if (!r.inPreamble || r.cls !== "article") return false;
  const excluded = r.opts.algorithmExcluded;
  if (excluded?.has(name)) return false;
  if (name !== "algorithm" && conflicting(r)) return false;
  if (name === "algorithm") r.ctr.algorithm ??= 0;
  else r.dialect = name;
  return true;
}

// A caption steps its own counter in source order. Place only the resulting HTML
// above the body, even when the caption was written last.
function float(r, kids, ctx, flow, noHt) {
  const at = kids.findIndex((n) => n.cmd === "caption");
  if (at >= 0 && (kids[at].star || kids.some((n, i) => i > at && n.cmd === "caption"))) return false;
  const box = flow.open("div", ' class="algorithm" style="margin:1em 0;border-top:0.08em solid;border-bottom:0.08em solid"');
  if (at < 0) r.walk(kids, ctx, flow);
  else {
    r.walk1(kids.slice(0, at), ctx, flow);
    if (kids[at].p !== undefined) r.lastPos = kids[at].p;
    if (kids[at].fp !== undefined) r.lastFile = kids[at].fp;
    const num = ++r.ctr.algorithm, id = r.nid("algorithm");
    r.setTarget(num, id, "algorithm");
    const text = r.inline(kids[at].kids, ctx);
    r.labelName = noHt(text);
    box.head = '<div id="' + id + '" style="border-bottom:0.04em solid;padding:0.2em 0"><b>Algorithm ' + num + '</b> ' + text + '</div>';
    r.walk(kids.slice(at + 1), ctx, flow);
  }
  flow.close(box);
  return true;
}

// Validate and split the sibling list before rendering anything. Groups, including
// conditions, stay whole. An invalid block takes the usual unknown-environment path
// with all its content, diagnostics and side effects still to be walked once.
function lines(r, kids, classic) {
  const rows = [], stack = [];
  let row, math;
  for (let i = 0; i < kids.length; i++) {
    const n = kids[i], cs = r.csName(n), token = r.isMathTok(n) ? "$" : cs;
    if (math) { if (token === math) math = null; continue; }
    if (token === "$" || token === "(") {
      if (!row) return null;
      math = token === "(" ? ")" : "$";
      continue;
    }
    if (token === "[" || n.t === "e" || n.cmd === "caption") return null;
    const cmd = n.algCmd;
    if (!cmd || (!classic && cmd === "Return")) {
      if (!row && !r.isSp(n)) return null;
      continue;
    }
    if (classic && /^(If|Else|ElsIf|For|While)$/.test(cmd) && r.isChar(kids[i + 1], 91)) return null;
    if (row) row.end = i;
    const branch = cmd === "Else" || cmd === "ElsIf";
    if (branch) {
      if (stack.at(-1) !== "If") return null;
      if (cmd === "Else") stack[stack.length - 1] = "Else";
    } else if (cmd.startsWith("End")) {
      const start = stack.pop();
      if (cmd.slice(3) !== (start === "Else" ? "If" : start)) return null;
    }
    row = { cmd, depth: stack.length - Number(branch), start: i + 1, end: kids.length, node: n };
    if (cmd === "If" || cmd === "For" || cmd === "While" || cmd === "ElsIf") {
      while (r.isSp(kids[i + 1])) i++;
      if (kids[++i]?.t !== "g") return null;
      row.condition = kids[i].kids;
      row.start = i + 1;
      if (!branch) stack.push(cmd);
    }
    rows.push(row);
  }
  return rows.length && !stack.length && !math ? rows : null;
}

function pseudocode(r, kids, ctx, flow, frequency) {
  const classic = r.dialect === "algorithmic";
  // Measured between enclosing and inner keywords in algorithms p.17 and algorithmicx p.7.
  const indent = classic ? 1 : 1.5;
  const rows = lines(r, kids, classic);
  if (!rows) return false;
  const box = flow.open("div", ' class="algorithmic" style="margin:0.4em 0;text-align:left"');
  let line = 0;
  for (const { cmd, depth, start, end, condition, node } of rows) {
    if (node.p !== undefined) r.lastPos = node.p;
    if (node.fp !== undefined) r.lastFile = node.fp;
    const given = cmd === "Require" || cmd === "Ensure";
    const id = r.nid("algline");
    if (!given) {
      r.setTarget(++line, id, "algline");
      r.target.local = true; // a label after the list again names the enclosing float
    }
    let prefix = "";
    if (given) prefix = "<b>" + cmd + ":</b> ";
    else if (condition) {
      const test = cmd === "If" || cmd === "ElsIf";
      prefix = "<b>" + (cmd === "ElsIf" ? "else if" : cmd.toLowerCase()) + "</b> " + r.inline(condition, ctx) + (test ? " <b>then</b> " : " <b>do</b> ");
    } else if (cmd !== "State") prefix = "<b>" + cmd.replace(/^End/, "end ").toLowerCase() + "</b> ";
    let from = start;
    if (!classic && cmd === "State") {
      // A saved PythonTeX result follows its item marker. Keep the marker in
      // the walk even when the result starts with the inline return keyword.
      let j = start;
      while (kids[j]?.t === "S" && kids[j].it.mode === "py") j++;
      if (kids[j]?.algCmd === "Return") {
        prefix = (j === start ? "" : r.inline(kids.slice(start, j), ctx)) + "<b>return</b> ";
        from = j + 1;
      }
    }
    const number = !given && frequency && line % frequency === 0 ? line + ":" : "";
    const gutter = frequency && !given ? '<span style="flex:0 0 1.5em;text-align:right;padding-right:0.625em;font-size:0.8em">' + number + '</span>' : "";
    flow.block('<div id="' + id + '" style="display:flex">' + gutter + '<div class="algline" style="padding-left:' + (indent * depth) + 'em">' + prefix + r.inline(kids.slice(from, end), ctx) + '</div></div>');
  }
  flow.close(box);
  return true;
}

export function environment(r, n, ctx, flow, noHt) {
  if (n.unended || !r.loaded("cls", "article")) return false;
  const isFloat = n.env === "algorithm";
  if (isFloat ? r.ctr.algorithm === undefined : !r.dialect || conflicting(r)) return false;
  if (!r.loaded("pkg", isFloat ? "algorithm" : r.dialect)) return false;
  const [opt, j] = r.opt(n.kids, -1);
  if (opt?.some((x) => x.t !== "x" || r.csName(x))) return false;
  if (!opt && r.isChar(n.kids.find((x) => !r.isSp(x)), 91)) return false;
  const arg = opt ? r.str(opt).trim() : null;
  const kids = n.kids.slice(j + 1);
  if (isFloat) return (arg === null || /^(?:H|[htbp!]+)$/.test(arg)) && float(r, kids, ctx, flow, noHt);
  if (arg !== null && (!/^\d+$/.test(arg) || !Number.isSafeInteger(+arg))) return false;
  return pseudocode(r, kids, ctx, flow, Number(arg));
}
