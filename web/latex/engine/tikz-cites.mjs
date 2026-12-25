// The references of a TikZ picture the preview can't draw, counted as pdflatex meets them (measured, pgf 3.1.11a): a part of
// the figures chunk. The picture's structure is read (scopes and groups, paths, nodes, \foreach passes, styles where they
// are used), nothing is drawn. Until the chunk is there, render.mjs's own tikzCount stands in.
import { expandList } from "./tikz.mjs";

const PATHS = /^(?:path|draw|fill|filldraw|clip|shade|shadedraw|pattern|useasboundingbox|node|coordinate|matrix|pic|graph|spy|addplot3?)$/;
const NODE = /^(?:node|coordinate|matrix|pic)$/, STOP = {}, CODE = "\ue010", ARGS = "\ue011", DEPTH = 40;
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
  // (what is typeset: its references in order; a picture in it, as a picture)
  const say = (t, st, n) => {
    if (!t.includes("\ue001")) return;
    charge(t.length);
    if (t.includes("\\begin{tikzpicture}")) return run(t, st, n + 1);
    for (const m of t.matchAll(/\ue001(\d+):/g)) mark(m[1], st);
  };
  const define = (st, k, v) => { charge(st.defs.size); st.defs = new Map(st.defs).set(k, v); };
  // ---- options, in order: what they define is st's; what they have typeset goes to `out` (null: nothing is). what: the
  //  kind of thing they are given to
  const options = (s, st, out, what, n) => {
    if (n > DEPTH) return;
    charge(s.length);
    for (const p of parts(s)) {
      if (/^\s*"/.test(p)) { if (what === "node") out.q.push([p.slice(p.indexOf('"') + 1, p.lastIndexOf('"')), "label"]); else if (out) out.q.push([p]); continue; }
      const e = p.indexOf("="), v = e < 0 ? undefined : p.slice(e + 1), key = (e < 0 ? p : p.slice(0, e)).trim().replace(/^\/tikz\//, ""), h = /^(.*?)\/\.(.*)$/.exec(key);
      if (h && h[2] !== "try") {
        const [, name, how] = h, was = st.defs.get(name), b = bare(v ?? "");
        if (how === "default") define(st, name + "/d", b);
        else if (how === "style args") { const g = groups(v ?? ""); define(st, name, ARGS + (g[0] ?? "") + ARGS + (g[1] ?? "")); }
        else if (/^(?:style(?: 2 args| n args)?|code(?: 2 args)?)$/.test(how)) define(st, name, (how[0] === "c" ? CODE : "") + (how === "style n args" ? groups(v ?? "").at(-1) ?? "" : b));
        else if (/^(?:append|prefix) style$/.test(how)) define(st, name, !was ? b : how[0] === "a" ? was + "," + b : b + "," + was);
      } else if (key === "nodes") { const was = st.defs.get("every node"); define(st, "every node", (was ? was + "," : "") + bare(v ?? "")); }
      else if (st.defs.has(h ? h[1] : key)) use(h ? h[1] : key, v, st, out, what, n);
      else if (key === "label" || key === "pin") { if (what === "node") out.q.push([bare(v ?? ""), key]); }
      else if (key === "node contents") { if (out) out.contents = bare(v ?? ""); }
      else if (key === "execute at begin node") st.nb = [...st.nb, bare(v ?? "")];
      else if (key === "execute at end node") st.ne = [...st.ne, bare(v ?? "")];
      else if (/^execute at (?:begin|end) (?:picture|scope)$/.test(key)) { if (what === "scope") out[key[11] === "b" ? "begin" : "end"].push(bare(v ?? "")); }
      else if (key === "decoration") st.deco = bare(v ?? "");
      else if (key === "decorate") { if (out) out.deco = true; }
      else if (out) {
        if (/^matrix of/.test(key)) out.cells = true;
        if (key === "shape") out.shape = bare(v ?? ""); else if (v === undefined && (/^(?:circle|rectangle|coordinate)$/.test(key) || st.defs.has("every " + key + " node"))) out.shape = key;
        if (v?.includes("\ue001")) out.q.push([v]);
      }
    }
  };
  // (a style used)
  const use = (name, v, st, out, what, n) => {
    let b = st.defs.get(name); if (b === undefined) return;
    const all = b.replace(/\ue001(\d+):/g, (_, i) => refs[i - 1].key);   // (an argument may be in a key alone)
    if (all.includes("#")) {
      let a = v === undefined ? st.defs.get(name + "/d") ?? "" : v;
      if (b[0] === ARGS) { const [, pat, body] = b.split(ARGS); a = new RegExp("^\\s*" + pat.split(/#\d/).map((x) => x.replace(/[^\w\s]/g, "\\$&")).join("([^]*?)") + "\\s*$").exec(bare(a))?.slice(1) ?? []; b = body; }
      else a = all.includes("#2") ? groups(a) : [bare(a)];
      b = put(b, /#(\d)/g, (_, k) => a[k - 1] ?? "");
    }
    if (b[0] !== CODE) return options(b, st, out, what, n + 1);
    charge(b.length); for (const m of b.matchAll(/\\(?:tikzset|pgfkeysalso) *\{/g)) options(b.slice(m.index + m[0].length, close(b, m.index + m[0].length, "}")), st, out, what, n + 1);
    if (out) say(b.replace(/\\(?:tikzset|pgfkeysalso) *\{/g, "{"), st, n);
  };
  const sink = () => ({ q: [], begin: [], end: [] }), spell = (s, i) => { while (i < s.length && /\s/.test(s[i])) i++; return i; };
  const flush = (o, st, n) => { for (const [v, l] of o.q) if (l) node("node", [/^\s*\[/.test(v) ? v.slice(v.indexOf("[") + 1, close(v, v.indexOf("[") + 1, "]")) : ""], /^\s*\[/.test(v) ? v.slice(close(v, v.indexOf("[") + 1, "]") + 1) : v, st, n + 1, l); else say(v, st, n); o.q = []; };
  // ---- a node: its hooks and text, then its labels, and what else its options name
  const node = (kind, opts, text, st0, n, label) => {
    if (n > DEPTH) return;
    const st = { ...st0 }, o = sink(); o.shape = kind === "coordinate" ? kind : "rectangle";
    use("every node", undefined, st, o, "node", n);
    if (label) { o.q = []; use("every " + label, undefined, st, o, "node", n); }   // (every node's own labels on a label: TeX never ends)
    if (kind === "matrix") use("every matrix", undefined, st, o, "node", n);
    for (const s of opts) options(s, st, o, "node", n + 1);
    use("every " + o.shape + " node", undefined, st, o, "node", n);
    const t = o.contents ?? text;
    for (const h of st.nb) say(h, st, n);
    if (kind !== "matrix" && !o.cells) say(t, st, n);
    else if (!o.cells) run(t, st, n + 1);
    else for (const c of split(t, /\\[^]|[{}&]/g)) { const m = /^\s*\|([^|]*)\|/.exec(c), q = m ? /\[([^]*)\]/.exec(m[1]) : null; node("node", [q?.[1] ?? ""], m ? c.slice(m[0].length) : c, st, n + 1); }
    for (const h of st.ne) say(h, st, n);
    flush(o, st0, n);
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
  // ---- \foreach \a/\b [count=\c] in {list}, from its word: its passes' values, and where its body begins
  const loop = (s, i, st) => {
    const m = /^\\?foreach\s*((?:\\[A-Za-z@]+\s*\/?\s*)*)(?:\[([^\]]*)\])?\s*in\s*/.exec(s.slice(i, i + 400)); if (!m) return { i: i + 7, names: [], items: [""] };
    i += m[0].length;
    const names = m[1].match(/[A-Za-z@]+/g) ?? [], c = /count *= *\\([A-Za-z@]+)(?: +from +(\d+))?/.exec(m[2] ?? ""); let items = null;
    if (s[i] === "{") { const j = close(s, i + 1, "}"); charge(j - i); if (st) try { items = expandList(vars(s.slice(i + 1, j), st)); } catch (e) { if (e === STOP) throw e; /* (a list this doesn't read: the body once, its variables unknown) */ } i = j + 1; }
    else i += /^\\?[A-Za-z@]*/.exec(s.slice(i, i + 80))[0].length;
    return { i, names, items, count: c && [c[1], +(c[2] ?? 1)] };
  };
  const passes = (l, st, f) => {
    if (!l.items) { f({ ...st }); return; }
    const names = l.count ? [...l.names, l.count[0]] : l.names, re = new RegExp("\\\\(" + (names.join("|") || "$") + ")(?![A-Za-z@])[ \ue002]?", "g");
    l.items.forEach((x, k) => {
      const v = split(String(x), /\\[^]|[{}/]/g).map(bare), g = (_, w) => { const j = names.indexOf(w); return l.count && j === names.length - 1 ? String(l.count[1] + k) : v[Math.min(j, v.length - 1)]; };
      charge(20); f({ ...st, vars: [...st.vars, [re, g]] });
    });
  };
  // (where a \foreach's body ends: its group, or one command up to its ;)
  const bodyEnd = (s, i) => { i = spell(s, i); return s[i] === "{" ? close(s, i + 1, "}") + 1 : s.startsWith("\\foreach", i) ? bodyEnd(s, loop(s, i).i) : close(s, i, ";") + 1; };
  // ---- a path's operations
  const ops = (s, st, o, n) => {
    if (n > DEPTH) return;
    charge(s.length);
    let edge = null;   // (an edge's or a to's own labels: after its nodes, before its end)
    const ended = () => { if (edge) { const e = edge; edge = null; flush(e, st, n); } };
    for (let i = 0; i < s.length;) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      const w = /^\\?(edge|[A-Za-z@]+)/.exec(s.slice(i, i + 40));
      if (c === "[") {
        const j = close(s, i + 1, "]"); options(s.slice(i + 1, j), edge ? { ...st } : st, edge ?? o, "path", n + 1); i = j + 1;
      } else if (c === "(") { ended(); i = close(s, i + 1, ")", true) + 1; }
      else if (c === "{") { const j = close(s, i + 1, "}"); ops(s.slice(i + 1, j), { ...st }, o, n + 1); i = j + 1; }
      else if (c === "\ue001") { const m = /^\ue001(\d+):/.exec(s.slice(i, i + 20)); if (m) mark(m[1], st); i++; }
      else if (!w) i += c === "\\" ? 2 : 1;
      else if (NODE.test(w[1])) i = nodeAt(w[1], s, i + w[0].length, st, n);
      else if (w[1] === "foreach") { const l = loop(s, i, st), j = s[spell(s, l.i)] === "{" ? bodyEnd(s, l.i) : s.length, b = s.slice(l.i, j); passes(l, st, (st2) => ops(b, st2, o, n + 1)); i = j; }
      else { if (/^(?:edge|to)$/.test(w[1])) { ended(); edge = sink(); } i += w[0].length; }
    }
    ended();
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
      } else if (cmd === "foreach") { const l = loop(s, i - w[0].length, st), j = bodyEnd(s, l.i), b = s.slice(l.i, j); passes(l, st, (st2) => run(b, st2, n + 1)); i = j; }
      else if (PATHS.test(cmd)) { const j = close(s, i, ";"); path(cmd, s.slice(i, j), st, n); i = j + 1; }
    }
    while (open.length) leave();
  };
  try {
    const st = { defs: new Map(), nb: [], ne: [], vars: [], deco: "" };
    options(this.tikzStyles || "", st, null, "", 0);
    run("\\begin{tikzpicture}" + src, st, 0);
  } catch (e) {
    if (e !== STOP) throw e;
    for (const m of src.matchAll(/\ue001(\d+):/g)) mark(m[1], { vars: [] });   // (past the document's bound: all those written in it)
  }
}
