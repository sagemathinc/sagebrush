// Ordinary ruled floats and the two built-in pseudocode dialects. Clean-room references:
// algorithms §§3–5, algorithmicx §§2–3 and the package fixtures' TeX output.
// Installed by the worker on first use. All document state belongs to this render.

import { packageCommands } from "./implied.mjs";

const algorithmPackages = new Map();
// ("{", "}" and a space as the machine's character tokens, category and code: this chunk doesn't carry the machine)
const token = (cat, code) => (cat << 21) | code, B = token(1, 123), E = token(2, 125), SP = token(10, 32);
// The words of a row, as \algorithmic... commands name them; two of them in one place as a list.
const WORDS = { Require: ["require"], Ensure: ["ensure"], If: ["if", "then"], ElsIf: [["else", "if"], "then"], Else: ["else"], EndIf: [["end", "if"]],
  For: ["for", "do"], EndFor: [["end", "for"]], While: ["while", "do"], EndWhile: [["end", "while"]] };
const CLASSIC = { ElsIf: ["elsif", "then"], EndIf: ["endif"], EndFor: ["endfor"], EndWhile: ["endwhile"], Return: ["return"] };
const COMPOUND = { elsif: ["else", "if"], endif: ["end", "if"], endfor: ["end", "for"], endwhile: ["end", "while"] };
const TEXT = { require: "Require:", ensure: "Ensure:", if: "", then: "", else: "", for: "", do: "", while: "", end: "", return: "", elsif: "", endif: "", endfor: "", endwhile: "" };
// (a word the document has given a meaning of its own, another word's with \let too, or one made of such words)
const ownWord = (m, w) => { const d = m.getS("m:algorithmic" + w); return !d?.pkg || !d.name.endsWith(":algorithmic" + w) || (COMPOUND[w] || []).some((x) => ownWord(m, x)); };
// (what a document may define that this layout doesn't follow: a number's form, the indent)
const UNFOLLOWED = { algorithm: ["thealgorithm"], algorithmic: ["alglinenumber", "algorithmicindent", "theALG@line", "theALC@line"] };
// (a setting the preview doesn't follow: shown as an unsupported command, and the package's layout declined)
const custom = (pkg) => function (t) { this.mark({ k: "algCustom", pkg }); this.emit(t); };
function register(pkg, env, names) {
  const commands = {
    [env]: function (t) {
      // A package-defined environment runs this primitive just inside its group.
      // A document's own begin macro runs instead and never emits the marker.
      if (this.groups.at(-1)?.env === env) {
        if (UNFOLLOWED[env].some((n) => !this.unset(n))) this.mark({ k: "algCustom", pkg });
        this.mark({ k: "algEnv", env });
      }
      else this.emit(t);
    },
    ["end" + env]: function (t) { if (this.groups.at(-1)?.env !== env) this.emit(t); },
  };
  for (const name of names) {
    // Keep the command name for ordinary diagnostics outside a supported list.
    const cs = pkg === "algorithmic" ? name.toUpperCase() : name;
    // (a document's own words (\renewcommand{\algorithmicrequire}{\textbf{Input:}}): each word of the row as a group
    //  after the marker, in the order the row prints them)
    commands[cs] = function () {
      const words = (pkg === "algorithmic" ? CLASSIC[name] : undefined) ?? WORDS[name] ?? [], set = words.flat().some((w) => ownWord(this, w));
      this.mark({ k: "algCmd", v: this.csTok(cs), cmd: name, own: set ? words.length : 0 });
      if (set) this.pushList(words.flatMap((w) => [B, ...[w].flat().flatMap((x, k) => [...(k ? [SP] : []), this.csTok("algorithmic" + x)]), E]));
    };
  }
  if (!names.length) commands.floatname = commands.floatstyle = commands.restylefloat = custom(pkg);
  else {
    for (const w of Object.keys(TEXT)) if (pkg === "algorithmic" || !/^(elsif|end.+)$/.test(w))
      commands["algorithmic" + w] = pkg === "algorithmic" && COMPOUND[w] ? function () { this.pushList(COMPOUND[w].flatMap((x, k) => [...(k ? [SP] : []), this.csTok("algorithmic" + x)])); }
        : function () { this.pushList([this.csTok("textbf"), B, ...this.str2toks(TEXT[w] || w), E]); };
    if (pkg === "algpseudocode") {
      // (\Return is text there, wherever it stands in a row: the word and a space)
      commands.Return = function () { this.pushList([this.csTok("algorithmicreturn"), SP]); };
      commands.algrenewcommand = function () { this.pushList([this.csTok("renewcommand")]); };
      for (const n of ["algnewcommand", "algdef", "algnewlanguage", "alglanguage", "algnewtext", "algrenewtext"]) commands[n] = custom(pkg);
    }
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
export function exclusions(events) {
  const excluded = new Set();
  for (const e of events) {
    if ((e.k === "pkg" || e.k === "pkgopt") && e.opt?.trim()) {
      for (const name of e.names || []) if (algorithmPackages.has(name)) excluded.add(name);
    }
    if (e.k === "algCustom") excluded.add(e.pkg);
    if (e.k === "ctrset") return new Set(algorithmPackages.keys());
    if (e.k === "cls" && /(?:^|,)\s*(?:noend|end|section|subsection|chapter|part|plain|ruled|boxed)\s*(?:,|$)|\\/.test(e.opt || "")) {
      for (const name of algorithmPackages.keys()) excluded.add(name);
    }
  }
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
    const had = r.labelKeys.length, text = r.inline(kids[at].kids, ctx);
    r.titled(text, had);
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
  const rows = [], stack = [], first = [];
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
    // (a counter set before the first row: walked before it)
    if (!row && (n.t === "C" || cs === "relax")) { first.push(n); continue; }
    const cmd = n.algCmd;
    if (!cmd) {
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
    // (a row's own words, the groups after its marker)
    row = { cmd, depth: stack.length - Number(branch), start: i + 1 + n.own, end: kids.length, node: n, words: n.own ? kids.slice(i + 1, i + 1 + n.own) : null };
    i += n.own;
    if (cmd === "If" || cmd === "For" || cmd === "While" || cmd === "ElsIf") {
      while (r.isSp(kids[i + 1])) i++;
      if (kids[++i]?.t !== "g") return null;
      row.condition = kids[i].kids;
      row.start = i + 1;
      if (!branch) stack.push(cmd);
    }
    rows.push(row);
  }
  return rows.length && !stack.length && !math ? { rows, first } : null;
}

function pseudocode(r, kids, ctx, flow, frequency) {
  const classic = r.dialect === "algorithmic";
  // Measured between enclosing and inner keywords in algorithms p.17 and algorithmicx p.7.
  const indent = classic ? 1 : 1.5;
  const list = lines(r, kids, classic);
  if (!list) return false;
  const box = flow.open("div", ' class="algorithmic" style="margin:0.4em 0;text-align:left"');
  // (the line's counter, which the document may set or add to between rows)
  const counter = classic ? "ALC@line" : "ALG@line";
  r.ctr[counter] = 0;
  // (every second row is numbered, say, by the rows themselves, not by the number they have come to)
  let count = 0;
  r.inline(list.first, ctx);
  for (const { cmd, depth, start, end, condition, node, words } of list.rows) {
    if (node.p !== undefined) r.lastPos = node.p;
    if (node.fp !== undefined) r.lastFile = node.fp;
    const given = cmd === "Require" || cmd === "Ensure";
    const id = r.nid("algline");
    let line = 0;
    if (!given) {
      r.setTarget(line = ++r.ctr[counter], id, "algline"); count++;
      r.target.local = true; // a label after the list again names the enclosing float
    }
    let prefix = "";
    const word = (k) => r.inline(words[k].kids, ctx) + " ";
    if (words) prefix = word(0) + (condition ? r.inline(condition, ctx) + " " + word(1) : "");
    else if (given) prefix = "<b>" + cmd + ":</b> ";
    else if (condition) {
      const test = cmd === "If" || cmd === "ElsIf";
      prefix = "<b>" + (cmd === "ElsIf" ? "else if" : cmd.toLowerCase()) + "</b> " + r.inline(condition, ctx) + (test ? " <b>then</b> " : " <b>do</b> ");
    } else if (cmd !== "State") prefix = "<b>" + cmd.replace(/^End/, "end ").toLowerCase() + "</b> ";
    const number = !given && frequency && count % frequency === 0 ? line + ":" : "";
    const gutter = frequency && !given ? '<span style="flex:0 0 1.5em;text-align:right;padding-right:0.625em;font-size:0.8em">' + number + '</span>' : "";
    flow.block('<div id="' + id + '" style="display:flex">' + gutter + '<div class="algline" style="padding-left:' + (indent * depth) + 'em">' + prefix + r.inline(kids.slice(start, end), ctx) + '</div></div>');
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
