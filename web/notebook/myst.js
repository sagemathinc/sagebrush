// Jupytext's MyST Markdown notebooks (a `.md` file, `format_name: myst` in its
// front matter, as jupyter-book's chapters are): read into a notebook document,
// for "Open as a notebook" (a converted copy beside the file; the .md is only
// read, never written: plan-myst-notebooks r3 §2.2, §8.4, §8.5).
//
// Which files are MyST (isMystHead, the 4 KiB rule) and the front matter's closed
// grammar are in web/notebook/myst-head.ts, re-exported here.
//
// Cells (jupytext's MyST format): ```{code-cell} <lang> fences (or ~~~) are code
// cells (option lines ":key: value" or a "---" block at their start: the cell's
// metadata, its values YAML's: booleans, numbers, lists), ```{raw-cell} raw cells, a "+++" line (with optional JSON: the
// next Markdown cell's metadata) starts a Markdown cell, and the text between
// is Markdown.  A fence inside another (a directive's body) is not a boundary.
// What lies between cells (marker lines, blank lines) is kept in
// metadata.sagebrush.myst.seps, so the cells and seps give the body back byte
// for byte (mystBody): nothing read is lost.

import { HEAD_BYTES, TEXT, isMystHead, lf, frontMatter } from "./myst-head.js";
export { HEAD_BYTES, TEXT, isMystHead };
// a plain object copy (for metadata: JSON, no null prototype)
const plain = (o) => JSON.parse(JSON.stringify(o ?? {}));

const OPEN = /^ {0,3}(`{3,}|~{3,}|:{3,})(.*)$/;

/** A Jupytext MyST notebook's document (as fromFile's), from its text. */
export function fromMyst(name, text, cellId) {
  if (!isMystHead(text)) throw new Error(`${name} is not a Jupytext MyST notebook`);
  const t = lf(String(text));
  const fm = frontMatter(t);
  const body = t.slice(fm.end);
  const lines = body.split("\n");
  // (line i starts at offset at[i])
  const at = [0];
  for (const l of lines) at.push(at[at.length - 1] + l.length + 1);
  const cells = [], seps = [];
  // (cell index -> its text as read, for a cell whose code was dedented: mystBody gives the body back)
  const raw = {};
  let cur = null, sepFrom = 0;
  // a cell's content [from, to) in body offsets; its text is that, leading/trailing newlines moved into the seps
  const push = (c, from, to) => {
    let a = from, b = Math.min(to, body.length);
    while (a < b && body[a] === "\n") a++;
    while (b > a && body[b - 1] === "\n") b--;
    seps.push(body.slice(sepFrom, a));
    c.code = body.slice(a, b);
    c.id = cellId();
    cells.push(c);
    sepFrom = b;
  };
  let mdFrom = 0, mdMeta = null;
  // (a Markdown cell only if it has text, or "+++" gave it metadata: blank lines between cells are seps)
  const closeMd = (to) => {
    const c = { type: "markdown", code: "" };
    if (mdMeta) c.metadata = mdMeta;
    if (body.slice(mdFrom, to).trim() || mdMeta) push(c, mdFrom, to);
    mdMeta = null;
  };
  const fences = []; // the Markdown's open fences: [char, count]
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fences.length) {
      const [ch, n] = fences[fences.length - 1];
      const close = new RegExp(`^ {0,3}\\${ch}{${n},}[ \\t]*$`);
      if (close.test(line)) { fences.pop(); continue; }
      // (inside a directive (a colon fence) another may open; inside a code fence nothing does)
      if (ch === ":") { const o = OPEN.exec(line); if (o && (o[1][0] !== ":" || o[2].startsWith("{"))) fences.push([o[1][0], o[1].length]); }
      continue;
    }
    // (its fence indented up to three spaces, as Jupytext reads it)
    const cc = /^ {0,3}(`{3,}|~{3,})\{(code-cell|raw-cell)\}(.*)$/.exec(line);
    if (cc) {
      closeMd(at[i]);
      // (an indented fence: its options and body lose up to as many spaces, as Jupytext reads them)
      const ind = line.length - line.trimStart().length;
      const dedent = (l) => (ind ? l.replace(new RegExp(`^ {0,${ind}}`), "") : l);
      // its options: ":key: value" lines, or a "---" block, right after the fence line
      let j = i + 1;
      const meta = {};
      if (j < lines.length && dedent(lines[j]) === "---") {
        let k = j + 1;
        while (k < lines.length && dedent(lines[k]) !== "---") k++;
        if (k < lines.length) { Object.assign(meta, cellYaml(lines.slice(j + 1, k).map(dedent))); j = k + 1; }
      } else {
        while (j < lines.length && /^:[A-Za-z0-9_.-]+:/.test(dedent(lines[j]))) {
          const m = /^:([A-Za-z0-9_.-]+):[ \t]*(.*)$/.exec(dedent(lines[j]));
          meta[m[1]] = optionValue(m[2]);
          j++;
        }
      }
      const fence = cc[1], closeRe = new RegExp(`^ {0,3}${fence}${fence[0] === "~" ? "~" : "\`"}*[ \\t]*$`);
      let k = j;
      while (k < lines.length && !closeRe.test(lines[k])) k++;
      const c = cc[2] === "raw-cell" ? { type: "raw", code: "" } : { code: "" };
      if (Object.keys(meta).length) c.metadata = meta;
      // (the fence and option lines go into this cell's sep)
      push(c, at[j], k < lines.length ? at[k] : body.length);
      // (its code dedented; the text as read kept, for mystBody)
      const code = c.code.split("\n").map(dedent).join("\n");
      if (code !== c.code) { raw[cells.length - 1] = c.code; c.code = code; }
      // (the closing fence line: into the next sep)
      i = k;
      mdFrom = k < lines.length ? at[k + 1] ?? body.length : body.length;
      if (mdFrom > body.length) mdFrom = body.length;
      continue;
    }
    const plus = /^\+\+\+[ \t]*(.*)$/.exec(line);
    if (plus) {
      closeMd(at[i]);
      mdFrom = Math.min(at[i + 1] ?? body.length, body.length);
      const j = plus[1].trim();
      if (j) { try { const v = JSON.parse(j); if (v && typeof v === "object" && !Array.isArray(v)) mdMeta = v; } catch {} }
      continue;
    }
    // (a colon fence is a directive only with its {name})
    const o = OPEN.exec(line);
    if (o && (o[1][0] !== ":" || o[2].startsWith("{"))) fences.push([o[1][0], o[1].length]);
  }
  closeMd(body.length);
  const tail = body.slice(sepFrom);
  const kernelspec = fm.data?.kernelspec ? plain(fm.data.kernelspec) : null;
  // (as nbformat.js modeOf: an explicit language, the kernelspec's or language_info's (front matter keeps a notebook's
  // metadata, Jupytext's too), wins over the kernel's name, which is read only without one: a "sagebrush-r" kernel whose
  // language is Python is Python; between two, Magma, MATLAB, R and Sage win over Python, but R with Python is Python)
  const langMode = (v) => {
    const l = typeof v === "string" ? v.trim().toLowerCase() : "";
    return /magma/.test(l) ? "magma" : /matlab|octave/.test(l) ? "matlab" : l === "r" ? "r" : /sage/.test(l) ? "sage" : /^python\d*$/.test(l) ? "python" : null;
  };
  const langs = [kernelspec?.language, fm.data?.language_info?.name].map(langMode);
  const kn = typeof kernelspec?.name === "string" ? kernelspec.name : "";
  const mode = langs.some((m) => m !== null)
    ? ["magma", "matlab", "r", "sage"].find((m) => langs.includes(m) && !(m === "r" && langs.includes("python"))) ?? "python"
    : /magma/i.test(kn) ? "magma" : /matlab|octave/i.test(kn) ? "matlab" : kn === "ir" || kn === "sagebrush-r" ? "r" : /sage/i.test(kn) ? "sage" : "python";
  // (its chapter number, from a name like "09-Improving_DL.md"; 0, a book's unnumbered intro, is none)
  const chapter = +(/^(\d{1,3})[-_ ]/.exec(name)?.[1] ?? 0);
  const metadata = {
    jupytext: plain(fm.data.jupytext),
    ...(kernelspec ? { kernelspec } : {}),
    sagebrush: { myst: { frontMatter: fm.yaml, seps, tail, ...(Object.keys(raw).length ? { raw } : {}), ...(chapter > 0 ? { chapter } : {}) } },
  };
  return { name: name.replace(/\.[^.]*$/, ""), mode, cells: cells.length ? cells : [{ type: "markdown", code: "", id: cellId() }], metadata };
}

// a ":key: value" option's value, or a "key: value" line's, as PyYAML reads it (Jupytext's options are YAML 1.1):
// true, false, yes, no, on, off; null, ~; integers (0-led octal, 0x, 0b); floats; quoted strings (a comment after
// them dropped); [a, b] flow lists of those (quoted items may hold commas); else the text, without its comment.
// Linear: scans, no regex that backtracks.
function optionValue(v) {
  const t = v.trim();
  if (t[0] === "[") {
    const r = flowList(t);
    if (r) return r;
  }
  return yamlScalar(t);
}
// a quoted scalar at the start of t: [text, the index after its closing quote], or null
function quoted(t) {
  const q = t[0];
  if (q !== '"' && q !== "'") return null;
  let out = "";
  for (let i = 1; i < t.length; i++) {
    const c = t[i];
    if (q === "'" && c === "'") { if (t[i + 1] === "'") { out += "'"; i++; continue; } return [out, i + 1]; }
    if (q === '"' && c === '"') return [out, i + 1];
    if (q === '"' && c === "\\") {
      const e = t[i + 1], n = e === "x" ? 2 : e === "u" ? 4 : e === "U" ? 8 : 0;
      if (n && /^[0-9a-fA-F]+$/.test(t.slice(i + 2, i + 2 + n)) && t.slice(i + 2, i + 2 + n).length === n) { out += String.fromCodePoint(parseInt(t.slice(i + 2, i + 2 + n), 16)); i += 1 + n; continue; }
      const m = { n: "\n", t: "\t", r: "\r", "0": "\0", a: "\x07", b: "\b", e: "\x1b", f: "\f", v: "\v", " ": " ", "/": "/", "\\": "\\", '"': '"', _: "\u00a0", N: "\u0085", L: "\u2028", P: "\u2029" }[e];
      if (m !== undefined) { out += m; i++; continue; }
    }
    out += c;
  }
  return null;
}
// what follows a value: nothing, or a comment
const done = (rest) => /^\s*(?:#|$)/.test(rest);
function flowList(t) {
  const out = [];
  let i = 1;
  for (;;) {
    while (t[i] === " " || t[i] === "\t") i++;
    if (t[i] === "]" && out.length === 0) return done(t.slice(i + 1)) ? out : null;
    let item;
    const q = quoted(t.slice(i));
    if (q) { item = q[0]; i += q[1]; }
    else {
      let k = i;
      while (k < t.length && t[k] !== "," && t[k] !== "]") k++;
      if (k >= t.length) return null;
      item = yamlScalar(t.slice(i, k).trim());
      i = k;
    }
    out.push(item);
    while (t[i] === " " || t[i] === "\t") i++;
    // (a comma, then the end: a trailing comma adds nothing)
    if (t[i] === ",") { i++; while (t[i] === " " || t[i] === "\t") i++; if (t[i] === "]") return done(t.slice(i + 1)) ? out : null; continue; }
    if (t[i] === "]") return done(t.slice(i + 1)) ? out : null;
    return null;
  }
}
function yamlScalar(v) {
  const q = quoted(v);
  if (q && done(v.slice(q[1]))) return q[0];
  const c = v.search(/[ \t]#/);
  if (c >= 0) v = v.slice(0, c).trimEnd();
  if (/^(?:true|True|TRUE|yes|Yes|YES|on|On|ON)$/.test(v)) return true;
  if (/^(?:false|False|FALSE|no|No|NO|off|Off|OFF)$/.test(v)) return false;
  if (/^(?:null|Null|NULL|~)?$/.test(v)) return null;
  const sign = v[0] === "-" ? -1 : 1, u = v.replace(/^[-+]/, "").replace(/_/g, "");
  if (/^0b[01]+$/.test(u)) return sign * parseInt(u.slice(2), 2);
  if (/^0x[0-9a-fA-F]+$/.test(u)) return sign * parseInt(u.slice(2), 16);
  if (/^0[0-7]+$/.test(u)) return sign * parseInt(u, 8);
  if (/^(?:0|[1-9][0-9]*)$/.test(u) && /^[-+]?[0-9][0-9_]*$/.test(v)) return sign * Number(u);
  if (/^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*(?:[eE][-+][0-9]+)?$/.test(v) && /[0-9]/.test(v)) return Number(v.replace(/_/g, ""));
  if (/^[-+]?\.(?:inf|Inf|INF)$/.test(v)) return v[0] === "-" ? -Infinity : Infinity;
  if (/^\.(?:nan|NaN|NAN)$/.test(v)) return NaN;
  return v;
}
// a code cell's "---" block, as PyYAML reads it: maps by indentation, block lists ("- item"), scalars and flow lists
// as optionValue reads them; nested at most 32 levels (deeper: null), so a block of any depth never recurses deeper
function cellYaml(lines) {
  const raw = lines;
  const L = [];
  lines.forEach((l, row) => { if (l.trim() && !/^\s*#/.test(l)) L.push({ indent: l.length - l.trimStart().length, text: l.trim(), row }); });
  // (r: the raw line a block scalar reads next, set from the parsed line it follows)
  let r = 0;
  const item = (t) => t === "-" || t.startsWith("- ");
  let i = 0;
  const map = (indent, depth) => {
    const obj = Object.create(null);
    while (i < L.length && L[i].indent >= indent) {
      if (L[i].indent > indent || item(L[i].text)) { i++; continue; }
      const m = /^([A-Za-z0-9_.-]+):(?:[ \t]+(.*))?$/.exec(L[i].text);
      i++;
      if (!m) continue;
      // (a comment after the key: no value on its line)
      const v = m[2] === undefined || /^#/.test(m[2].trim()) ? "" : m[2].trim();
      // (a block scalar: | literal, > folded, with its chomping: the lines below it, more indented)
      const bs = /^([|>])([+-]?)[1-9]?[+-]?(?:\s+#.*)?$/.exec(v);
      if (bs) { r = L[i - 1].row + 1; obj[m[1]] = blockScalar(indent, bs[1], /[+-]/.exec(v.slice(1))?.[0] ?? ""); continue; }
      if (v) { obj[m[1]] = optionValue(v); continue; }
      const nx = L[i];
      if (nx && (nx.indent > indent || (nx.indent === indent && item(nx.text)))) obj[m[1]] = depth < 32 ? (item(nx.text) ? list(nx.indent) : map(nx.indent, depth + 1)) : null;
      else obj[m[1]] = null;
    }
    return obj;
  };
  // (a block scalar's text: the raw lines below the key (blank ones too) more indented than it, their common indent
  // dropped; folded: lines joined by spaces, a blank line a line end; chomping: clip one final line end, - none, + all)
  const blockScalar = (indent, style, chomp) => {
    const out = [];
    let at = -1;
    while (r < raw.length) {
      const l = raw[r];
      const n = l.length - l.trimStart().length;
      if (l.trim() && n <= indent) break;
      if (l.trim() && at < 0) at = n;
      out.push(l.trim() ? l.slice(at) : "");
      r++;
    }
    // (the parsed lines it took are passed over)
    while (i < L.length && L[i].row < r) i++;
    let end = out.length;
    while (end > 0 && out[end - 1] === "") end--;
    const body = out.slice(0, end), tail = out.length - end;
    let text = style === "|" ? body.join("\n") : body.reduce((acc, l, k) => (k === 0 ? l : l === "" ? acc + "\n" : body[k - 1] === "" ? acc + l : acc + " " + l), "");
    if (body.length && chomp !== "-") text += "\n" + (chomp === "+" ? "\n".repeat(tail) : "");
    return text;
  };
  const list = (indent) => {
    const out = [];
    while (i < L.length && L[i].indent === indent && item(L[i].text)) out.push(optionValue(L[i++].text.slice(1)));
    return out;
  };
  // (a loop, not a spread: a block may have any number of lines)
  let at = Infinity;
  for (const l of L) at = Math.min(at, l.indent);
  return plain(L.length ? map(at, 0) : {});
}

/** The body (the text after the front matter) the cells came from, with the seps
 * fromMyst kept: equal to the LF-normalized body as read, byte for byte, while
 * the cells are as read (R-1's no-loss invariant). */
export function mystBody(doc) {
  const m = doc?.metadata?.sagebrush?.myst;
  if (!m || !Array.isArray(m.seps) || m.seps.length !== doc.cells.length) return null;
  return doc.cells.map((c, i) => m.seps[i] + (typeof m.raw?.[i] === "string" ? m.raw[i] : c.code)).join("") + m.tail;
}
