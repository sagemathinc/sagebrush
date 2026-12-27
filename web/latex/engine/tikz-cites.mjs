// The references of a TikZ picture the preview can't draw, counted as pdflatex meets them (measured, pgf 3.1.11a): a part of
// the figures chunk. The picture's structure is read (scopes and groups, paths, nodes, \foreach passes, styles where they
// are used), nothing is drawn. Until the chunk is there, render.mjs's own tikzCount stands in.
import { expandList, evalMath } from "./tikz.mjs";

const PATHS = /^(?:path|draw|fill|filldraw|clip|shade|shadedraw|pattern|useasboundingbox|node|coordinate|matrix|pic|graph|spy|addplot3?)$/;
const NODE = /^(?:node|coordinate|matrix|pic)$/, STOP = {}, CODE = "\ue010", ARGS = "\ue011", CHOICE = "\ue012", DEPTH = 40;
// (a value without the braces around it)
const bare = (v) => { v = v.trim(); return v[0] === "{" && close(v, 1, "}") === v.length - 1 ? v.slice(1, -1) : v; };
// (where what opened before i ends: braces hide everything, and coordinates nest)
function close(s, i, c, nest) {
  for (let d = 0, p = 0; i < s.length; i++) {
    const x = s[i];
    if (x === "\\") i++;
    else if (!d && x === c && !p) return i;
    else if (x === "{") d++; else if (x === "}") { if (!d--) return i; }
    else if (!d && nest) p += x === "(" ? 1 : x === ")" ? -1 : 0;
  }
  return s.length;
}
const split = (s, re) => { const out = []; let d = 0, p = 0; for (const m of s.matchAll(re)) { if (m[0] === "{") d++; else if (m[0] === "}") d--; else if (!d && !(m[0] !== "\\\\" && m[0][0] === "\\")) { out.push(s.slice(p, m.index)); p = m.index + m[0].length; } } out.push(s.slice(p)); return out; };
const parts = (s) => split(s, /\\[^]|[{},]/g), groups = (s) => { const a = []; for (let i = s.indexOf("{"); i >= 0; i = s.indexOf("{", i)) { const j = close(s, i + 1, "}"); a.push(s.slice(i + 1, j)); i = j; } return a; };
// (TeX's arguments: each a group or one letter, or in a pattern up to what stands after it there)
const args = (s, pat) => {
  const a = [], n = pat ? pat.length - 1 : 9; let i = pat ? pat[0].length : 0;
  while (i < s.length && a.length < n) {
    const end = pat?.[a.length + 1];
    if (pat && (end || a.length === n - 1)) { let j = i; if (end) while (j < s.length && !s.startsWith(end, j)) j = s[j] === "{" ? close(s, j + 1, "}") + 1 : j + 1; else j = s.length; a.push(bare(s.slice(i, j))); i = j + (end?.length ?? 0); }
    else if (/\s/.test(s[i])) i++;
    else if (s[i] === "{") { const j = close(s, i + 1, "}"); a.push(s.slice(i + 1, j)); i = j + 1; } else a.push(s[i++]);
  }
  return a;
};

// (a number computed as pgf writes it: 2.0, with int() 2; one written there as it is)
const number = (x) => { const q = /^\s*int\s*\(([^]*)\)\s*$/.exec(x); if (/^\s*[-\d.]+\s*$/.test(x)) return x.trim(); try { const v = +evalMath(q ? q[1] : x).v.toFixed(5); return q ? String(Math.trunc(v)) : Number.isInteger(v) ? v + ".0" : String(v); } catch { return x; } };

export function tikzCount(src) {
  const refs = this.tikzNodes, own = refs?.length; if (!own) return;
  this.tikzFuel ??= 4e6;
  const charge = (n) => { if ((this.tikzFuel -= n + 1) < 0) throw STOP; };
  // (the variables of the \foreach passes around it as they are there, the innermost first)
  const vars = (t, st) => { for (let k = st.vars.length; k-- && t.includes("\\");) { const [re, f] = st.vars[k]; charge(t.length); t = t.replace(re, (...a) => { const v = f(...a); charge(v.length); return v; }); } return t; };
  const mark = (i, st) => { const r = refs[i - 1], all = vars(r.key, st), key = (/cite/.test(r.cmd) ? all.split(",") : [all]).filter((k) => !/[\\#]/.test(k)).join(); if (key) this.tikzRef({ ...r, key }); };
  // (a style's text with its arguments in their places, in its references' keys too)
  const put = (t, re, f) => {
    const g = (...a) => { const v = f(...a); charge(v.length); return v; }; charge(t.length);
    return t.replace(/\ue001(\d+):/g, (m, i) => { const r = refs[i - 1], key = r.key.replace(re, g); return key === r.key ? m : "\ue001" + refs.push({ ...r, key }) + ":"; }).replace(re, g);
  };
  // (what is typeset: its references in order, a \foreach's passes, a picture in it as a picture)
  const say = (t, st, n) => {
    if (st.vars.length) t = vars(t, st);
    if (!t.includes("\ue001") || n > DEPTH) return;
    charge(t.length);
    const re = /\ue001(\d+):|\\(foreach|tikz)(?![A-Za-z@])|\\begin\{tikzpicture\}/g;
    for (let m; (m = re.exec(t));) {
      if (m[1]) { mark(m[1], st); continue; }
      let j;
      if (m[2] === "foreach") { const l = loop(t, m.index, st); j = bodyEnd(t, l.i); const b = t.slice(l.i, j); passes(l, st, (st2) => say(b, st2, n + 1)); }
      else if (m[2]) { let i = spell(t, re.lastIndex), o = ""; if (t[i] === "[") { j = close(t, i + 1, "]"); o = t.slice(i, j + 1); i = spell(t, j + 1); } j = t[i] === "{" ? close(t, i + 1, "}") + 1 : close(t, i, ";") + 1; run("\\begin{tikzpicture}" + o + t.slice(i, j), st, n + 1); }
      else { j = t.indexOf("\\end{tikzpicture}", m.index); if (j < 0) j = t.length; run(t.slice(m.index, j), st, n + 1); }
      re.lastIndex = Math.max(j, re.lastIndex);
    }
  };
  const define = (st, k, v) => { charge(st.defs.size); st.defs = new Map(st.defs).set(k, v); };
  // ---- options, in order: what they define is st's; what they have typeset goes to `out` (null: nothing is). what: the
  //  kind of thing they are given to
  const options = (s, st, out, what, n) => {
    if (n > DEPTH) return;
    charge(s.length);
    for (const p of parts(s)) {
      if (/^\s*"/.test(p)) { const j = p.lastIndexOf('"'); if (out) out.q.push(["[" + bare(p.slice(j + 1).replace(/^'/, "")) + "]" + p.slice(p.indexOf('"') + 1, j), what === "node" ? "label quotes" : "edge quotes"]); continue; }
      // (a loop's variable in a key is its value)
      if (st.vars.length && /^[^=]*\\/.test(p)) { const k = p.indexOf("="), x = vars(k < 0 ? p : p.slice(0, k), st) + (k < 0 ? "" : p.slice(k)); if (x !== p) { options(x, st, out, what, n + 1); continue; } }
      const e = p.indexOf("="), v = e < 0 ? undefined : p.slice(e + 1), key = (e < 0 ? p : p.slice(0, e)).trim().replace(/^\/tikz\//, ""), h = /^(.*?)\/\.(.*)$/.exec(key);
      if (h && h[2] !== "try") {
        const [, name, how] = h, was = st.defs.get(name), b = bare(v ?? "");
        if (how === "default") define(st, name + "/d", b);
        else if (how === "style args") { const g = groups(v ?? ""); define(st, name, ARGS + (g[0] ?? "") + ARGS + (g[1] ?? "")); }
        else if (how === "code args") { const g = groups(v ?? ""); define(st, name, ARGS + (g[0] ?? "") + ARGS + CODE + "={" + (g[1] ?? "") + "}"); }
        else if (/^(?:style(?: 2 args| n args)?|code(?: 2 args| n args)?)$/.test(how)) { const x = / n args$/.test(how) ? groups(v ?? "").at(-1) ?? "" : b; define(st, name, (/args$/.test(how) ? ARGS + ARGS : "") + (how[0] === "c" ? CODE + "={" + x + "}" : x)); }
        else if (/^(?:append|prefix) (?:style|code)$/.test(how)) { const x = / code$/.test(how) ? CODE + "={" + b + "}" : b; define(st, name, !was ? x : how[0] === "a" ? was + "," + x : x + "," + was); }
        else if (how === "is choice") define(st, name, CHOICE);
        else if (how === "pic") define(st, "pics/" + name, "code={" + b + "}");
      } else if (key === "nodes") { const was = st.defs.get("every node"); define(st, "every node", (was ? was + "," : "") + bare(v ?? "")); }
      else if (key === "cells") { const was = st.defs.get("every cell"); define(st, "every cell", (was ? was + "," : "") + bare(v ?? "")); }
      else if (st.defs.has(h ? h[1] : key)) use(h ? h[1] : key, v, st, out, what, n);
      // (code: what it typesets, then its keys' own)
      else if (key === CODE) {
        let b = bare(v ?? ""), rest = "", i = 0; charge(b.length);
        const re = /\\(?:tikzset|pgfkeysalso) *\{/g, sets = [];
        for (let m; (m = re.exec(b));) { const j = close(b, re.lastIndex, "}"); rest += b.slice(i, m.index); sets.push(b.slice(re.lastIndex, j)); re.lastIndex = i = j + 1; }
        if (out) say(rest + b.slice(i), st, n + 1);
        for (const x of sets) options(x, st, out, what, n + 1);
      } else if (what === "pic" && /^(?:(?:background |foreground )?code)$/.test(key)) out.pic.push([key, bare(v ?? "")]);
      else if (key === "insert path") { if (what === "path") ops(bare(v ?? ""), st, out, n + 1); }
      else if (/^execute at (?:begin|end) to$/.test(key)) { const k = key[11] === "b" ? "tb" : "te"; st[k] = [...st[k], bare(v ?? "")]; }
      else if (key === "pic text") { const x = bare(v ?? ""); st.vars = [...st.vars, [/\\tikzpictext(?![A-Za-z@])/g, () => x]]; }
      else if (/^pics?[\s/]/.test(key)) continue;
      else if (key === "label" || key === "pin") { if (what === "node") out.q.push([bare(v ?? ""), key]); }
      else if (key === "node contents") { if (out) out.contents = bare(v ?? ""); }
      else if (key === "execute at begin node") st.nb = [...st.nb, bare(v ?? "")];
      else if (key === "execute at end node") st.ne = [...st.ne, bare(v ?? "")];
      else if (/^execute at (?:begin|end) (?:picture|scope)$/.test(key)) { if (what === "scope") out[key[11] === "b" ? "begin" : "end"].push(bare(v ?? "")); }
      else if (key === "decoration") st.deco = bare(v ?? "");
      else if (key === "decorate") { if (out) out.deco = true; }
      else if (out) {
        if (/^matrix of/.test(key)) out.cells = true;
        if (key === "nodes in empty cells") out.empty = true;
        if (key === "shape") out.shape = bare(v ?? ""); else if (v === undefined && (/^(?:circle|rectangle|coordinate)$/.test(key) || st.defs.has("every " + key + " node"))) out.shape = key;
        if (v?.includes("\ue001") || st.vars.length && v?.includes("\\")) out.q.push([v, /^edge label'?$/.test(key) ? "edge label" : /^(?:edge node|append after command)$/.test(key) ? "ops" : ""]);
      }
    }
  };
  // (a style used)
  const use = (name, v, st, out, what, n) => {
    let b = st.defs.get(name); if (b === undefined) return;
    if (b === CHOICE) return v === undefined || n > DEPTH ? undefined : use(name + "/" + bare(vars(v, st)), undefined, st, out, what, n + 1);
    const all = b.replace(/\ue001(\d+):/g, (_, i) => refs[i - 1].key);   // (an argument may be in a key alone)
    if (b[0] === ARGS || all.includes("#")) {
      let a = v === undefined ? st.defs.get(name + "/d") ?? "" : v;
      if (b[0] !== ARGS) a = [bare(a)];
      else {   // (its arguments: groups, or what a pattern says)
        const [, pat, ...body] = b.split(ARGS); b = body.join(ARGS);
        a = args(pat ? bare(a) : a, pat ? pat.trim().split(/#\d/) : null);
      }
      b = put(b, /#(\d)/g, (_, k) => a[k - 1] ?? "");
    }
    options(b, st, out, what, n + 1);
  };
  const sink = () => ({ q: [], begin: [], end: [], pic: [] }), spell = (s, i) => { while (i < s.length && /\s/.test(s[i])) i++; return i; };
  const flush = (o, st, n) => {
    if (n > DEPTH) return;
    for (const [v, l] of o.q) {
      if (l === "ops") ops(bare(v), { ...st }, sink(), n + 1); else if (!l) say(v, st, n);
      else node("node", [/^\s*\[/.test(v) ? v.slice(v.indexOf("[") + 1, close(v, v.indexOf("[") + 1, "]")) : ""], /^\s*\[/.test(v) ? v.slice(close(v, v.indexOf("[") + 1, "]") + 1) : v, st, n + 1, l);
      if (l === "pin") { const e = sink(), est = { ...st }; use("every edge", undefined, est, e, "path", n + 1); use("every pin edge", undefined, est, e, "path", n + 1); flush(e, est, n + 1); }   // (its line)
    }
    o.q = [];
  };
  // ---- a node: its hooks and text, then its labels, and what else its options name
  const node = (kind, opts, text, st0, n, label) => {
    if (n > DEPTH) return;
    const st = { ...st0 }, o = sink(); o.shape = kind === "coordinate" ? kind : "rectangle";
    if (kind === "pic") return pic(opts, text, st, n);
    use("every node", undefined, st, o, "node", n);
    if (st.level) use("every child node", undefined, st, o, "node", n);
    if (label) { if (label[0] !== "e") { o.q = []; use("every " + label.slice(0, 5).trim(), undefined, st, o, "node", n); } if (/quotes/.test(label)) use("every " + label, undefined, st, o, "node", n); }   // (every node's own labels on a label: TeX never ends)
    if (kind === "matrix") use("every matrix", undefined, st, o, "node", n);
    for (const s of opts) options(s, st, o, "node", n + 1);
    use("every " + o.shape + " node", undefined, st, o, "node", n);
    const t = o.contents ?? text;
    for (const h of st.nb) say(h, st, n);
    if (kind !== "matrix" && !o.cells) say(t, st, n);
    else cells(t, st, o, n);
    for (const h of st.ne) say(h, st, n);
    flush(o, st0, n);
  };
  // (a matrix's cells, each under its column's and its row's styles; an empty one has no node unless that is asked for)
  const cells = (t, st0, o, n) => {
    split(t, /\\[^]|[{}]/g).forEach((row, i, rows) => {
      if (i === rows.length - 1 && !row.trim()) return;
      split(row, /\\[^]|[{}&]/g).forEach((c, j) => {
        if (i || j) c = c.replace(/^\s*\[[^\]]*\]/, "");
        const m = o.cells ? /^\s*\|([^|]*)\|/.exec(c) : null, q = m ? /\[([^]*)\]/.exec(m[1]) : null, st = { ...st0 };
        if (m) c = c.slice(m[0].length);
        use("every cell", "{" + (i + 1) + "}{" + (j + 1) + "}", st, null, "", n);
        for (const k of ["column " + (j + 1), "every " + (j % 2 ? "even" : "odd") + " column", "row " + (i + 1), "every " + (i % 2 ? "even" : "odd") + " row", "row " + (i + 1) + " column " + (j + 1)]) use(k, undefined, st, null, "", n);
        if (!o.cells || PATHS.test(/^\s*\\([A-Za-z@]+)/.exec(c)?.[1])) run(c, st, n + 1); else if (c.trim() || m || o.empty) node("node", [q?.[1] ?? ""], c, st, n + 1);
      });
    });
  };
  // (a pic: its name's code, then what goes before and behind)
  const pic = (opts, text, st, n) => {
    const o = sink();
    use("every pic", undefined, st, o, "pic", n);
    for (const s of opts) options(s, st, o, "pic", n + 1);
    o.pic = [];
    for (const p of parts(vars(text, st))) { const e = p.indexOf("="), k = (e < 0 ? p : p.slice(0, e)).trim(); if (st.defs.has("pics/" + k)) use("pics/" + k, e < 0 ? undefined : p.slice(e + 1), st, o, "pic", n + 1); else options(p, st, o, "pic", n + 1); }
    for (const [, b] of o.pic.sort((a, b) => (a[0] !== "code") - (b[0] !== "code"))) run(b, st, n + 1);
    flush(o, st, n);
  };
  // (node ... at (..) [..] foreach .. {text}, from after its word; where it ends)
  const nodeAt = (kind, s, i, st, n) => {
    const opts = [], loops = []; let text = "";
    for (;;) {
      i = spell(s, i);
      if (s[i] === "(") i = close(s, i + 1, ")", true) + 1;
      else if (s[i] === "[") { const j = close(s, i + 1, "]"); opts.push(s.slice(i + 1, j)); i = j + 1; if (/node contents *=/.test(opts.at(-1))) break; }
      else if (s[i] === "{" && kind !== "coordinate") { const j = close(s, i + 1, "}"); text = s.slice(i + 1, j); i = j + 1; break; }
      else if (/^at(?![A-Za-z])/.test(s.slice(i, i + 3))) i += 2;
      else if (/^\\?foreach/.test(s.slice(i, i + 8))) { const l = loop(s, i, st); loops.push(l); i = l.i; }
      else break;
    }
    const each = (k, st) => { if (k === loops.length) node(kind, opts, text, st, n + 1); else passes(loops[k], st, (st2) => each(k + 1, st2)); };
    each(0, st);
    return i;
  };
  // ---- \foreach \a/\b [count=\c, evaluate=.., remember=..] in {list}, from its word: its passes' values, and where its body begins
  const loop = (s, i, st) => {
    const m = /^\\?foreach\s*((?:\\[A-Za-z@]+\s*\/?\s*|\[[^\]]*\]\s*)*)in(?![A-Za-z@])\s*/.exec(s.slice(i, i + 600)); if (!m) return { i: i + 7, names: [], items: [""], more: [] };
    i += m[0].length;
    const names = m[1].replace(/\[[^\]]*\]/g, "").match(/[A-Za-z@]+/g) ?? [], more = []; let items = null;
    for (const p of parts((/\[([^\]]*)\]/.exec(m[1]) ?? [])[1] ?? "")) {
      const c = /^\s*(?:count *= *\\([A-Za-z@]+)(?: *from +([-\d]+))?|evaluate *= *\\([A-Za-z@]+)(?: *as *\\([A-Za-z@]+))?(?: *using +([^]*))?|remember *= *\\([A-Za-z@]+)(?: *as *\\([A-Za-z@]+))?(?: *\(initially +([^]*)\))?)\s*$/.exec(p);
      if (!c) { if (/^\s*evaluate *= *\{/.test(p)) for (const [, w, x] of p.matchAll(/\\([A-Za-z@]+)\s*=\s*([^;]*);/g)) more.push([w, (k, get) => number(get(x))]); continue; }
      if (c[1]) more.push([c[1], (k) => String(+(c[2] ?? 1) + k)]);
      else if (c[3]) more.push([c[4] ?? c[3], (k, get) => number(get(c[5] ? bare(c[5]) : "\\" + c[3]))]);
      else { let was = c[8] ?? ""; more.push([c[7] ?? c[6], (k, get) => { const v = was; was = get("\\" + c[6]); return v; }]); }
    }
    if (s[i] === "{") { const j = close(s, i + 1, "}"); charge(j - i); if (st) try { items = expandList(vars(s.slice(i + 1, j), st)); } catch (e) { if (e === STOP) throw e; /* (a list this doesn't read: the body once, its variables unknown) */ } i = j + 1; }
    else { const w = /^(?:\\[A-Za-z@]+|[^\\{]*)/.exec(s.slice(i, i + 2000))[0]; i += w.length; if (st) try { const x = vars(w, st); if (x[0] !== "\\") items = expandList(bare(x)); } catch (e) { if (e === STOP) throw e; } }   // (a macro's list, in its place)
    return { i, names, items, more };
  };
  const passes = (l, st, f) => {
    if (!l.items) { f({ ...st }); return; }
    // (one variable takes its item whole, a / in it too)
    const names = [...l.names, ...l.more.map((m) => m[0])], re = new RegExp("\\\\(" + (names.join("|") || "$") + ")(?![A-Za-z@])[ \ue002]?", "g");
    l.items.forEach((x, k) => {
      const v = (l.names.length > 1 ? split(String(x), /\\[^]|[{}/]/g) : [String(x)]).map(bare), val = Object.create(null), g = (m, w) => val[w] ?? m;
      l.names.forEach((w, j) => { val[w] = v[Math.min(j, v.length - 1)]; });
      for (const [w, at] of l.more) val[w] = at(k, (t) => vars(t.replace(re, g), st));
      charge(20 * (1 + l.more.length)); f({ ...st, vars: [...st.vars, [re, g]] });
    });
  };
  // (where a \foreach's body ends: its group, or one command up to its ;)
  const bodyEnd = (s, i) => { i = spell(s, i); return s[i] === "{" ? close(s, i + 1, "}") + 1 : s.startsWith("\\foreach", i) ? bodyEnd(s, loop(s, i).i) : close(s, i, ";") + 1; };
  // ---- a path's operations
  const ops = (s, st, o, n) => {
    if (n > DEPTH) return;
    charge(s.length);
    let edge = null, est = st;   // (an edge's or a to's own labels, after its nodes and before its end, and its styles)
    const ended = () => { if (edge) { const e = edge; edge = null; flush(e, est, n); for (const h of est.te) say(h, est, n); est = st; } };
    for (let i = 0; i < s.length;) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      const w = /^\\?(edge|[A-Za-z@]+)/.exec(s.slice(i, i + 40));
      if (c === "[") {
        const j = close(s, i + 1, "]"); options(s.slice(i + 1, j), edge ? est : st, edge ?? o, "path", n + 1); i = j + 1;
      } else if (c === "(") { ended(); i = close(s, i + 1, ")", true) + 1; }
      else if (c === "{") { const j = close(s, i + 1, "}"); ops(s.slice(i + 1, j), { ...st }, o, n + 1); i = j + 1; }
      else if (c === "\ue001") { const m = /^\ue001(\d+):/.exec(s.slice(i, i + 20)); if (m) mark(m[1], st); i++; }
      else if (!w) i += c === "\\" ? 2 : 1;
      else if (NODE.test(w[1])) i = nodeAt(w[1], s, i + w[0].length, est, n);
      else if (w[1] === "child") i = child(s, i + w[0].length, st, o, n);
      else if (w[1] === "foreach") { const l = loop(s, i, st), j = s[spell(s, l.i)] === "{" ? bodyEnd(s, l.i) : s.length, b = s.slice(l.i, j); passes(l, st, (st2) => ops(b, st2, o, n + 1)); i = j; }
      else { if (/^(?:edge|to)$/.test(w[1])) { ended(); edge = sink(); est = { ...st }; use("every " + w[1], undefined, est, edge, "path", n); for (const h of st.tb) say(h, est, n); } i += w[0].length; }
    }
    ended();
  };
  // (child [..] foreach .. {node ..}: one level down)
  const child = (s, i, st0, o, n) => {
    const opts = [], loops = [];
    for (;;) {
      i = spell(s, i);
      if (s[i] === "[") { const j = close(s, i + 1, "]"); opts.push(s.slice(i + 1, j)); i = j + 1; }
      else if (/^\\?foreach/.test(s.slice(i, i + 8))) { const l = loop(s, i, st0); loops.push(l); i = l.i; }
      else break;
    }
    const j = s[i] === "{" ? close(s, i + 1, "}") + 1 : i;
    const each = (k, st) => {
      if (k < loops.length) return passes(loops[k], st, (st2) => each(k + 1, st2));
      st = { ...st, level: st.level + 1 };
      use("level", String(st.level), st, o, "path", n); use("level " + st.level, undefined, st, o, "path", n); use("every child", undefined, st, o, "path", n);
      for (const x of opts) options(x, st, o, "path", n + 1);
      ops(s.slice(i + 1, j - 1), st, o, n + 1);
    };
    each(0, st0);
    return j;
  };
  const path = (cmd, s, st0, n) => {
    const st = { ...st0 }, o = sink();
    use("every path", undefined, st, o, "path", n);
    if (NODE.test(cmd)) s = cmd + " " + s;
    ops(s, st, o, n + 1);
    if (o.deco) run(st.deco, st, n + 1);
    flush(o, st, n);
  };
  // ---- a picture's or a scope's commands, their styles st's until the group ends
  const run = (s, st, n) => {
    if (n > DEPTH) return;
    charge(s.length);
    const open = [];
    const enter = (i, what) => {   // (its options, from i on; what runs at its end)
      const o = sink(), was = st; st = { ...st }; i = spell(s, i);
      if (what) for (const e of what) use("every " + e, undefined, st, o, "scope", n);
      if (s[i] === "[") { const j = close(s, i + 1, "]"); options(s.slice(i + 1, j), st, o, "scope", n + 1); i = j + 1; }
      open.push([was, o]); for (const h of o.begin) run(h, st, n + 1);
      return i;
    };
    const leave = () => { const g = open.pop(); if (!g) return; for (const h of g[1].end) run(h, st, n + 1); flush(g[1], st, n); st = g[0]; };
    const PIC = ["scope", "picture"];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === "{") { const j = close(s, i + 1, "}"); run(s.slice(i + 1, j), { ...st }, n + 1); i = j + 1; continue; }
      if (c === "\ue001") { const m = /^\ue001(\d+):/.exec(s.slice(i, i + 20)); if (m) mark(m[1], st); i++; continue; }
      if (c !== "\\") { i++; continue; }
      const w = /^\\([A-Za-z@]+)\s*/.exec(s.slice(i, i + 80)); if (!w) { i += 2; continue; }
      const cmd = w[1]; i += w[0].length;
      if (cmd === "begin" || cmd === "end") { const j = s.indexOf("}", i), e = s.slice(i + 1, j); if (j < 0) break; i = cmd === "end" ? (leave(), j + 1) : enter(j + 1, e === "tikzpicture" ? PIC : e === "scope" ? ["scope"] : null); }
      else if (cmd === "scope") i = enter(i, ["scope"]);
      else if (cmd === "begingroup" || cmd === "bgroup") { open.push([st, sink()]); st = { ...st }; }
      else if (/^(?:endscope|endgroup|egroup)$/.test(cmd)) leave();
      else if (cmd === "tikzset") { if (s[i] === "{") { const j = close(s, i + 1, "}"); options(s.slice(i + 1, j), st, null, "", n + 1); i = j + 1; } }
      else if (cmd === "tikzstyle") {
        const m = /^(?:\{([^{}]*)\}|([^=+\[{]*?))\s*(\+?)=\s*\[/.exec(s.slice(i, i + 300));
        if (m) { const j = close(s, i + m[0].length, "]"); options((m[1] ?? m[2]).trim() + "/." + (m[3] ? "append " : "") + "style={" + s.slice(i + m[0].length, j) + "}", st, null, "", n + 1); i = j + 1; }
      } else if (/^pgfmath(?:set|truncate)macro$/.test(cmd)) {   // (as a loop's variable)
        const m = /^(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*\{/.exec(s.slice(i, i + 80)); if (!m) continue;
        const j = close(s, i + m[0].length, "}"), x = vars(s.slice(i + m[0].length, j), st); i = j + 1;
        const v = number(cmd.includes("trunc") ? "int(" + x + ")" : x);
        st.vars = [...st.vars, [new RegExp("\\\\" + (m[1] ?? m[2]) + "(?![A-Za-z@])[ \ue002]?", "g"), () => v]];
      } else if (cmd === "foreach") { const l = loop(s, i - w[0].length, st), j = bodyEnd(s, l.i), b = s.slice(l.i, j); passes(l, st, (st2) => run(b, st2, n + 1)); i = j; }
      else if (PATHS.test(cmd)) { const j = close(s, i, ";"); path(cmd, s.slice(i, j), st, n); i = j + 1; }
    }
    while (open.length) leave();
  };
  try {
    const st = { defs: new Map(), nb: [], ne: [], vars: [], deco: "", level: 0, tb: [], te: [] };
    options(this.tikzStyles || "", st, null, "", 0);
    run("\\begin{tikzpicture}" + src, st, 0);
  } catch (e) {
    if (e !== STOP) throw e;
    for (const m of src.matchAll(/\ue001(\d+):/g)) mark(m[1], { vars: [] });   // (past the document's bound: all those written in it)
  }
}
