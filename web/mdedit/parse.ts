// Markdown read with exact positions. Nothing here makes or changes text: every node says where it is in the source
// (s, e), so a wrong reading can only draw something wrong, never save it wrong.
//
// Blocks: parse(T) -> {kids, leaves}. A leaf is a block with text to edit: p, h, code, math, html, cell, hr, def. Its
// text is `segs`, one [s, e] per source line (a quote's "> " and an item's indent lie between them, hidden).
// Inline: inline(T, leaf) -> a tree of text, marks, atoms and line breaks, each with s and e.

/** A block. Leaves (blocks with text) have `segs`; lists, items, quotes, tables and rows have `kids`. */
export interface Block {
  type: string; s: number; e: number; parent: Block | null; index: number;
  kids?: Block[]; segs?: [number, number][]; leaf?: number; closeAt?: number;
  level?: number; ordered?: boolean; loose?: boolean; start?: number; marker?: string; task?: number; done?: boolean;
  head?: boolean; align?: string[];
  [more: string]: any;
}
/** A piece of a leaf's text: plain text, a mark (bold, a link) with `kids`, a formula, a picture, a line's end. */
export interface Inline { t: string; s: number; e: number; kids?: Inline[]; tag?: string; os?: number; cs?: number; [more: string]: any }

const ITEM = /^([-*+]|\d{1,9}[.)])(?=[ \t])[ \t]*/;
const FENCE = /^(`{3,}(?=[^`]*$)|~{3,})[ \t]*([^ \t].*)?$/;
const HEAD = /^(#{1,6})[ \t]+/; // (a "#" alone is still being typed)
const HR = /^(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const HTML = /^<(?:!--|\/?(?:address|article|aside|blockquote|center|details|dialog|div|dl|dt|dd|fieldset|figure|figcaption|footer|form|h[1-6]|header|hr|iframe|li|link|main|menu|nav|ol|p|pre|script|section|style|summary|table|tbody|td|tfoot|th|thead|title|tr|ul|video)(?=[\s>/]|$))/i;
// (words after a reference destination have to be a title: a footnote with a sentence is ordinary text)
const DEF = /^\[((?:[^\]\\]|\\.)+)\]:[ \t]*(\S+)(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/;
const DELIM = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

// (columns of leading white space, tabs to the next multiple of four)
function indentOf(T, s, e) {
  let i = s, w = 0;
  for (; i < e; i++) { const c = T.charCodeAt(i); if (c === 32) w++; else if (c === 9) w += 4 - (w % 4); else break; }
  return { w, i, blank: i >= e };
}
// (where a line starts once n columns of white space are taken off)
function strip(T, s, e, n) {
  let i = s, w = 0;
  while (i < e && w < n) { const c = T.charCodeAt(i); if (c === 32) w++; else if (c === 9) w += 4 - (w % 4); else break; i++; }
  return i;
}

export function parse(T) {
  const lines = [], leaves = [], refs = new Map();
  for (let i = 0; ;) {
    let j = T.indexOf("\n", i);
    const e = j < 0 ? T.length : j;
    lines.push({ s: i, e: e > i && T.charCodeAt(e - 1) === 13 ? e - 1 : e });
    if (j < 0) break;
    i = j + 1;
  }
  const doc = { type: "doc", s: 0, e: T.length, kids: null, leaves, refs, parent: null };
  doc.kids = blocks(lines, doc, 0);
  return doc;

  function blocks(ls, parent, depth) {
    const out = [], N = ls.length, far: Record<string, any> = {};
    const add = (n) => { n.parent = parent; n.index = out.length; out.push(n); return n; };
    const leaf = (n) => { add(n); n.leaf = leaves.length; leaves.push(n); return n; };
    const info = (k) => ls[k].ind ?? (ls[k].ind = indentOf(T, ls[k].s, ls[k].e));
    // blank lines: one between two blocks is Markdown's own; every two more are an empty paragraph
    const empties = (from, to, end) => {
      const M = to - from, first = out.length === 0;
      for (let k = first ? 0 : 1; k < M; k += 2) if (end || k < M - 1 || (k === 0 && parent.type === "item")) {
        const l = ls[from + k];
        leaf({ type: "p", empty: true, s: l.s, e: l.e, segs: [[l.e, l.e]] });
      }
    };
    let i = 0;
    while (i < N) {
      let b = i;
      while (i < N && info(i).blank) i++;
      if (i > b) empties(b, i, i === N);
      if (i >= N) break;
      const l = ls[i], ind = info(i), txt = T.slice(ind.i, l.e);
      let j = i, m;
      if (ind.w >= 4) { // indented code
        while (j + 1 < N && (info(j + 1).blank || info(j + 1).w >= 4)) j++;
        while (info(j).blank) j--;
        leaf({ type: "code", indented: true, lang: "", s: l.s, e: ls[j].e, segs: ls.slice(i, j + 1).map((x) => [strip(T, x.s, x.e, 4), x.e]) });
      } else if ((m = FENCE.exec(txt))) {
        const f = m[1], says = (m[2] ?? "").trimEnd();
        if (closes(i)) {
          for (j = i + 1; shuts(j, f[0]) < f.length; j++);
          const at = says ? l.e - m[2].length : ind.i + f.length;
          leaf({ type: "code", fence: f, lang: says.split(/\s/)[0], infoAt: [at, says ? at + says.length : l.e], s: l.s, e: ls[j].e, closeAt: ls[j].s, openAt: ind.i, pad: ind.w,
            segs: ls.slice(i + 1, j).map((x) => [strip(T, x.s, x.e, ind.w), x.e]) });
        } else { j = para(i, true); } // (not closed yet: its text, as it is typed)
      } else if ((m = /^(\$\$|\\\[)/.exec(txt)) && (j = mathEnd(i, ind.i, m[1])) >= 0) {
        leaf({ type: "math", s: l.s, e: ls[j].e, segs: ls.slice(i, j + 1).map((x, k) => [k ? x.s : ind.i, x.e]) });
      } else if ((m = HEAD.exec(txt))) {
        j = i;
        // (closing #s are shown: "# Issue #" is on its way to "# Issue #12")
        leaf({ type: "h", level: m[1].length, s: l.s, e: l.e, mark: ind.i, segs: [[ind.i + m[0].length, l.e]] });
      } else if (HR.test(txt)) {
        j = i;
        leaf({ type: "hr", s: l.s, e: l.e, segs: [[l.e, l.e]] });
      } else if (txt[0] === ">" && depth < 40) {
        const sub = [];
        for (j = i; j < N; j++) {
          const x = info(j);
          if (!x.blank && x.w < 4 && T[x.i] === ">") sub.push({ s: x.i + 1 + (T[x.i + 1] === " " || T[x.i + 1] === "\t" ? 1 : 0), e: ls[j].e });
          else if (!x.blank && j > i && lazy(sub[sub.length - 1], j)) sub.push({ s: x.i, e: ls[j].e, lazy: true });
          else break;
        }
        j--;
        for (const x of sub) if (x.s > x.e) x.s = x.e;
        const q = add({ type: "quote", s: l.s, e: ls[j].e, mark: ind.i });
        q.kids = blocks(sub, q, depth + 1);
      } else if ((m = ITEM.exec(txt)) && depth < 40) {
        j = list(i, m);
      } else if (HTML.test(txt)) {
        while (j + 1 < N && !info(j + 1).blank) j++;
        // (a plain container: edit just its text, retaining both tags in the source. Other HTML stays verbatim.)
        const wrap = i === j && /^<(div|p)>([^<&]*)<\/\1>$/i.exec(txt);
        if (wrap) {
          const start = ind.i + wrap[1].length + 2;
          leaf({ type: "html", container: wrap[1].toLowerCase(), s: l.s, e: l.e, segs: [[start, start + wrap[2].length]] });
        } else leaf({ type: "html", s: l.s, e: ls[j].e, segs: ls.slice(i, j + 1).map((x) => [x.s, x.e]) });
      } else if ((m = DEF.exec(txt))) {
        j = i;
        const k = m[1].trim().toLowerCase();
        if (!refs.has(k)) refs.set(k, m[2].replace(/^<|>$/g, ""));
        leaf({ type: "def", s: l.s, e: l.e, segs: [[ind.i, l.e]] });
      } else if (i + 1 < N && txt.includes("|") && !info(i + 1).blank && ls[i + 1].e - ls[i + 1].s < 5000 && DELIM.test(T.slice(info(i + 1).i, ls[i + 1].e)) && cells(ind.i, l.e).length === cells(info(i + 1).i, ls[i + 1].e).length) {
        const al = cells(info(i + 1).i, ls[i + 1].e).map(([a, b]) => { const c = T.slice(a, b); return c[0] === ":" ? (c.endsWith(":") && c.length > 1 ? "center" : "left") : c.endsWith(":") ? "right" : ""; });
        for (j = i + 1; j + 1 < N && !info(j + 1).blank && !starts(j + 1); j++);
        const t = add({ type: "table", align: al, s: l.s, e: ls[j].e, kids: [], delim: i + 1 });
        for (let r = i; r <= j; r++) {
          if (r === i + 1) continue;
          const row = { type: "row", s: ls[r].s, e: ls[r].e, parent: t, index: t.kids.length, kids: [] };
          const cs = cells(info(r).i, ls[r].e).slice(0, al.length);
          cs.forEach(([a, b], c) => { const x = { type: "cell", s: a, e: b, segs: [[a, b]], parent: row, index: c, head: r === i, leaf: leaves.length }; row.kids.push(x); leaves.push(x); });
          t.kids.push(row);
        }
      } else j = para(i, false);
      i = j + 1;
    }
    if (!out.length) { const l = ls[0]; leaf({ type: "p", empty: true, s: l.s, e: l.e, segs: [[l.e, l.e]] }); }
    return out;

    function starts(k) {
      const x = info(k), t = T.slice(x.i, ls[k].e);
      if (x.w >= 4) return false;
      const m = ITEM.exec(t);
      return HEAD.test(t) || HR.test(t) || t[0] === ">" || (FENCE.test(t) && closes(k)) || (m && (m[0].length < t.length || parent.type === "item") && (parent.type === "item" || /^[-*+]/.test(m[1]) || +m[1].slice(0, -1) === 1)) || HTML.test(t) || (/^(\$\$|\\\[)/.test(t) && mathEnd(k, x.i, t.slice(0, 2)) >= 0);
    }
    function closes(k) {
      const f = FENCE.exec(T.slice(info(k).i, ls[k].e))[1];
      // (the longest such line after each line, found once: a text full of fences without an end stays quick)
      if (!far[f[0]]) { const o = (far[f[0]] = new Uint32Array(N + 1)); for (let q = N - 1; q > 0; q--) o[q] = Math.max(o[q + 1], shuts(q, f[0])); }
      return far[f[0]][k + 1] >= f.length;
    }
    // (a line that can end a fence of this kind: how long it is; else 0)
    function shuts(k, c) {
      const x = info(k);
      if (x.w >= 4 || T[x.i] !== c) return 0;
      let n = x.i, e = ls[k].e;
      while (n < e && T[n] === c) n++;
      const to = n - x.i;
      while (n < e && (T[n] === " " || T[n] === "\t")) n++;
      return n === e && to > 2 ? to : 0;
    }
    // (a line with no marker goes on with the paragraph above it)
    function lazy(prev, k) {
      if (!prev || starts(k) || (info(k).w < 4 && ITEM.test(T.slice(info(k).i, ls[k].e)))) return false;
      const x = indentOf(T, prev.s, prev.e), t = T.slice(x.i, prev.e);
      return !x.blank && x.w < 4 && !HEAD.test(t) && !HR.test(t) && !FENCE.test(t);
    }
    function mathEnd(k, at, open) {
      const end = open === "$$" ? "$$" : "\\]";
      // (for each line the first one from it on with the end in it, before a blank one: found once)
      const has = (q) => T.slice(ls[q].s, ls[q].e).indexOf(end);
      if (!far[end]) { const o = (far[end] = new Int32Array(N + 1).fill(-1)); for (let q = N - 1; q > 0; q--) o[q] = info(q).blank ? -1 : has(q) >= 0 ? q : o[q + 1]; }
      const c = T.slice(at + 2, ls[k].e), p = c.indexOf(end);
      if (p >= 0) return c.slice(p + 2).trim() || !c.slice(0, p).trim() ? -1 : k;
      const q = k + 1 < N ? far[end][k + 1] : -1;
      return q < 0 || T.slice(ls[q].s + has(q) + 2, ls[q].e).trim() ? -1 : q;
    }
    function para(k, first) {
      let j = k, m;
      while (j + 1 < N && !info(j + 1).blank) {
        const t = T.slice(info(j + 1).i, ls[j + 1].e);
        if (info(j + 1).w < 4 && (m = /^(={2,}|-{3,})[ \t]*$/.exec(t)) && !(first && j === k)) {
          leaf({ type: "h", level: m[1][0] === "=" ? 1 : 2, setext: ls[j + 1].s, s: ls[k].s, e: ls[j + 1].e, segs: seg(k, j) });
          return j + 1;
        }
        if (starts(j + 1)) break;
        j++;
      }
      // (a backslash break at the very end: the new line is there to type in)
      if (/(^|[^\\])(\\\\)*\\$/.test(T.slice(ls[j].s, ls[j].e)) && j + 1 < N && info(j + 1).blank && (j + 2 >= N || info(j + 2).blank)) j++;
      leaf({ type: "p", s: ls[k].s, e: ls[j].e, segs: seg(k, j) });
      return j;
    }
    function seg(k, j) { const o = []; for (; k <= j; k++) o.push([info(k).i, ls[k].e]); return o; }
    function list(k, m) {
      const kind = /\d/.test(m[1]) ? m[1].slice(-1) : m[1];
      const L = add({ type: "list", ordered: /\d/.test(m[1]), start: parseInt(m[1]) || 0, s: ls[k].s, e: 0, kids: [], loose: false });
      let j = k, last = k;
      while (j < N) {
        const x = info(j), t = T.slice(x.i, ls[j].e), mm = x.w < 4 && !HR.test(t) && ITEM.exec(t);
        if (!mm || (/\d/.test(mm[1]) ? mm[1].slice(-1) : mm[1]) !== kind) break;
        const pad = mm[0].length - mm[1].length, rest = mm[0].length < t.length;
        const mw = mm[1].length + (rest && pad <= 4 ? pad : 1); // (the item's text starts here, columns after its marker)
        const w = x.w + mw;
        const it: Block = { type: "item", s: ls[j].s, e: 0, mark: x.i, marker: mm[1], col: x.w, w, parent: L, index: L.kids.length };
        const sub: { s: number; e: number; lazy?: boolean }[] = [{ s: Math.min(x.i + mw, ls[j].e), e: ls[j].e }];
        const tk = /^\[([ xX])\][ \t]/.exec(T.slice(sub[0].s, sub[0].e));
        if (tk) { it.task = sub[0].s; it.done = tk[1] !== " "; sub[0].s += 4; }
        let blankIn = false, q = j + 1, end = j;
        for (; q < N; q++) {
          const y = info(q);
          if (y.blank) { if (y.w >= w) end = q; sub.push({ s: strip(T, ls[q].s, ls[q].e, w), e: ls[q].e }); continue; }
          if (y.w >= w) { if (q > end + 1) blankIn = true; sub.push({ s: strip(T, ls[q].s, ls[q].e, w), e: ls[q].e }); end = q; continue; }
          if (q === end + 1 && lazy(sub[sub.length - 1], q)) { sub.push({ s: y.i, e: ls[q].e, lazy: true }); end = q; continue; }
          break;
        }
        sub.length = end - j + 1;
        it.e = ls[end].e;
        L.kids.push(it);
        it.kids = blocks(sub, it, depth + 1);
        if (blankIn && it.kids.filter((c) => c.type !== "list").length > 1) L.loose = true;
        last = end;
        j = end + 1;
        const g = j;
        while (j < N && info(j).blank) j++;
        if (j < N && j > g) {
          const t2 = T.slice(info(j).i, ls[j].e), m2 = info(j).w < 4 && !HR.test(t2) && ITEM.exec(t2);
          // (two blank lines or more, an empty paragraph: the list ends there)
          if (m2 && j - g < 3 && (/\d/.test(m2[1]) ? m2[1].slice(-1) : m2[1]) === kind) L.loose = true; else break;
        }
      }
      L.e = ls[last].e;
      return last;
    }
    function cells(a, e) {
      while (e > a && /[ \t]/.test(T[e - 1])) e--;
      if (T[a] === "|") a++;
      if (e > a && T[e - 1] === "|") { let k = e - 1; while (k > a && T[k - 1] === "\\") k--; if ((e - 1 - k) % 2 === 0) e--; }
      const o = [];
      let s = a;
      for (let k = a; k <= e; k++) {
        if (k < e - 1 && T[k] === "\\") { k++; continue; }
        if (k === e || T[k] === "|") {
          let x = s, y = k;
          while (x < y && /[ \t]/.test(T[x])) x++;
          while (y > x && /[ \t]/.test(T[y - 1])) y--;
          if (y > x && k - y > 1 && k - y < 4) y = k - 1; // (a space just typed at its end)
          if (x === y) x = y = Math.min(s + 1, k); // (an empty cell: after its first space)
          o.push([x, y]);
          s = k + 1;
        }
      }
      return o;
    }
  }
}

/* ---- inline ---- */

const PUNCT = /[\p{P}\p{S}]/u, SPACE = /\s/;
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0", copy: "©", reg: "®", hellip: "…", mdash: "—", ndash: "–", times: "×", rarr: "→", larr: "←", le: "≤", ge: "≥", ne: "≠", deg: "°", pi: "π" };
const MARKS = new Set(["b", "strong", "i", "em", "u", "s", "del", "sub", "sup", "kbd", "mark", "small"]);
const DEST = /^\([ \t\n]*(<(?:[^<>\n\\]|\\.)*>|(?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))*)(?:[ \t\n]+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?[ \t\n]*\)/;
const TAG = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/;
const MATH1 = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])/, MATH2 = /^(?:\$(?!\s)((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)|\\\(([\s\S]+?)\\\))/;
const URL1 = /^(?:https?:\/\/|www\.)[^\s<]*[^\s<?!.,:*_~'")\]]/;
const LONG = 20000; // (a paragraph longer than this is shown as plain text)
export { FENCE };
export const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, "i").exec(tag); return m ? (m[1] ?? m[2] ?? m[3]).replace(/&quot;/g, '"').replace(/&amp;/g, "&") : null; };

/** A leaf's text as a tree; positions are the source's. (kept on the leaf: a parse is never changed) */
export function inline(T, L, refs, names) {
  if (L.tree) return L.tree;
  if (L.type === "code" || L.type === "math" || L.type === "html" || L.type === "def" || L.type === "hr") {
    const o = [];
    L.segs.forEach(([s, e], k) => {
      if (k && s === L.segs[k - 1][1] + 1) { // (lines one after another in the source: one piece)
        const p = o[o.length - 1];
        if (p?.t === "text") p.e = e; else o.push({ t: "text", s: s - 1, e });
        return;
      }
      if (k) o.push({ t: "nl", s: L.segs[k - 1][1], e: s });
      if (e > s) o.push({ t: "text", s, e });
    });
    return (L.tree = o);
  }
  let str = "";
  const at = [];
  for (const [s, e] of L.segs) { if (at.length) str += "\n"; at.push([str.length, s]); str += T.slice(s, e); }
  // (from an offset in the text to the source; a line's end is before the hidden part that follows)
  let hint = 0;
  const pos = (i) => {
    if (at[hint][0] > i) hint = 0;
    while (hint + 1 < at.length && at[hint + 1][0] <= i) hint++;
    return at[hint][1] + i - at[hint][0];
  };
  const tree = str.length > LONG ? plain(str) : tokens(str, refs, names);
  const place = (ns) => { for (const n of ns) {
    if (n.kids) place(n.kids);
    n.s = pos(n.s);
    if (n.os !== undefined) { n.os = pos(n.os); n.cs = pos(n.cs); }
    n.e = pos(n.e);
  } };
  place(tree);
  return (L.tree = tree);
}

function plain(str) {
  const o = [];
  let i = 0;
  for (const l of str.split("\n")) { if (i) o.push({ t: "nl", s: i - 1, e: i }); if (l) o.push({ t: "text", s: i, e: i + l.length }); i += l.length + 1; }
  return o;
}

function tokens(str, refs, names) {
  const out = [], br = [], N = str.length;
  let i = 0, from = 0;
  const flush = (to) => { if (to > from) out.push({ t: "text", s: from, e: to }); };
  const put = (n) => { flush(n.s); out.push(n); i = from = n.e; };
  while (i < N) {
    const c = str[i];
    let m;
    if (c === "\\") {
      const d = str[i + 1];
      if (d === "\n") { put({ t: "nl", s: i, e: i + 2, hard: true }); continue; }
      if (d === "(" && (m = MATH2.exec(str.slice(i)))) { put({ t: "math", s: i, e: i + m[0].length, tex: m[2] }); continue; }
      if (d === "[" && (m = MATH1.exec(str.slice(i)))) { put({ t: "math", s: i, e: i + m[0].length, tex: m[2], display: true }); continue; }
      if (d && /[!-/:-@[-`{-~]/.test(d)) { put({ t: "text", s: i, e: i + 2, text: d }); continue; }
    } else if (c === "\n") {
      const sp = /(?: {2,})$/.exec(str.slice(from, i));
      // (the spaces of a hard break stay text: whoever types two after a full stop goes on typing behind them)
      put({ t: "nl", s: i, e: i + 1, hard: !!sp });
      continue;
    } else if (c === "`") {
      const run = /^`+/.exec(str.slice(i))[0], re = new RegExp(`(?<!\`)${run}(?!\`)`, "g");
      re.lastIndex = i + run.length;
      if ((m = re.exec(str))) {
        const os = i + run.length, cs = m.index, inner = plain(str.slice(os, cs));
        for (const n of inner) { n.s += os; n.e += os; }
        put({ t: "mark", tag: "code", s: i, e: cs + run.length, os, cs, kids: inner });
      } else i += run.length;
      continue;
    } else if (c === "$") {
      const r = str.slice(i);
      if ((m = MATH1.exec(r))) { put({ t: "math", s: i, e: i + m[0].length, tex: m[1], display: true }); continue; }
      if ((m = MATH2.exec(r))) { put({ t: "math", s: i, e: i + m[0].length, tex: m[1] }); continue; }
      if (r[1] === "$") { i += 2; continue; }
    } else if (c === "<") {
      const r = str.slice(i);
      if ((m = /^<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)>/.exec(r))) {
        put({ t: "mark", tag: "a", auto: true, href: (/^[\w.+-]+@/.test(m[1]) ? "mailto:" : "") + m[1], s: i, e: i + m[0].length, os: i + 1, cs: i + m[0].length - 1, kids: [{ t: "text", s: i + 1, e: i + m[0].length - 1 }] });
        continue;
      }
      if ((m = TAG.exec(r))) {
        const name = m[2].toLowerCase();
        if (name === "br" && !m[1]) put({ t: "nl", s: i, e: i + m[0].length, hard: true });
        else if (name === "img" && !m[1]) put({ t: "img", s: i, e: i + m[0].length, src: attr(m[0], "src") ?? "", alt: attr(m[0], "alt") ?? "", width: attr(m[0], "width"), html: true });
        else put({ t: "tag", s: i, e: i + m[0].length, name, close: !!m[1], self: !!m[4], raw: m[0] });
        continue;
      }
    } else if (c === "&") {
      if ((m = /^&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|(\w+));/.exec(str.slice(i, i + 40)))) {
        const ch = m[3] ? (Object.hasOwn(ENT, m[3]) ? ENT[m[3]] : null) : String.fromCodePoint(Math.min(m[1] ? +m[1] : parseInt(m[2], 16), 0x10ffff) || 0xfffd);
        if (ch) { put({ t: "text", s: i, e: i + m[0].length, text: ch }); continue; }
      }
    } else if (c === "[" || (c === "!" && str[i + 1] === "[")) {
      const e = i + (c === "!" ? 2 : 1), n = { t: "text", s: i, e };
      put(n);
      br.push({ n, k: out.length - 1, img: c === "!", on: true, at: e });
      continue;
    } else if (c === "]") {
      flush(i); from = i;
      const o = br.pop();
      if (o && o.on) {
        let href = null, end = 0, title;
        if ((m = DEST.exec(str.slice(i + 1)))) { href = m[1].replace(/^<|>$/g, "").replace(/\\([!-/:-@[-`{-~])/g, "$1"); title = m[2]; end = i + 1 + m[0].length; }
        else {
          m = /^\[((?:[^\]\\]|\\.)*)\]/.exec(str.slice(i + 1));
          const k = (m && m[1] ? m[1] : str.slice(o.at, i)).trim().toLowerCase();
          if (refs?.has(k)) { href = refs.get(k); end = i + 1 + (m ? m[0].length : 0); }
        }
        if (href !== null) {
          const kids = out.splice(o.k + 1);
          out.pop();
          if (o.img) out.push({ t: "img", s: o.n.s, e: end, src: href, title, alt: str.slice(o.at, i) });
          else if (/^attachment:/.test(href)) out.push({ t: "file", s: o.n.s, e: end, src: href, name: str.slice(o.at, i) });
          else { out.push({ t: "mark", tag: "a", href, title, s: o.n.s, e: end, os: o.at, cs: i, kids: finish(kids) }); for (const b of br) if (!b.img) b.on = false; }
          i = from = end;
          continue;
        }
      }
    } else if (c === "*" || c === "_" || c === "~") {
      const run = str.slice(i).match(c === "*" ? /^\*+/ : c === "_" ? /^_+/ : /^~+/)[0], e = i + run.length;
      if (c !== "~" || run.length === 2) {
        const a = i ? before(str, i) : " ", b = e < N ? String.fromCodePoint(str.codePointAt(e)) : " ";
        const sa = SPACE.test(a), sb = SPACE.test(b), pa = PUNCT.test(a), pb = PUNCT.test(b);
        const left = !sb && (!pb || sa || pa), right = !sa && (!pa || sb || pb);
        put({ t: "text", s: i, e, d: { c, n: run.length, len: run.length, open: c === "_" ? left && (!right || pa) : left, close: c === "_" ? right && (!left || pb) : right } });
      } else i = e;
      continue;
    } else if ((c === "h" || c === "w") && (i === 0 || /[\s(*_~]/.test(str[i - 1])) && (m = URL1.exec(str.slice(i)))) {
      put({ t: "mark", tag: "a", auto: true, href: (c === "w" ? "http://" : "") + m[0], s: i, e: i + m[0].length, os: i, cs: i + m[0].length, kids: [{ t: "text", s: i, e: i + m[0].length }] });
      continue;
    } else if (c === "@" && names && (i === 0 || /[\s(]/.test(str[i - 1])) && (m = /^@[\w-]+/.exec(str.slice(i))) && names.has(m[0].slice(1))) {
      put({ t: "mark", tag: "mention", auto: true, s: i, e: i + m[0].length, os: i, cs: i + m[0].length, kids: [{ t: "text", s: i, e: i + m[0].length }] });
      continue;
    }
    i++;
  }
  flush(N);
  return finish(out);
}
const before = (str, i) => { const c = str.charCodeAt(i - 1); return c >= 0xdc00 && c < 0xe000 && i > 1 ? str.slice(i - 2, i) : str[i - 1]; };

// (emphasis, CommonMark's delimiter rules; then HTML's paired formatting tags; then neighbours joined)
function finish(ns) {
  for (let c = 0; c < ns.length; c++) {
    const C = ns[c].d;
    if (!C || !C.close || !C.n) continue;
    let o = c - 1;
    for (; o >= 0; o--) {
      const O = ns[o].d;
      if (!O || !O.open || !O.n || O.c !== C.c) continue;
      if (C.c !== "~" && (O.close || C.open) && (O.len + C.len) % 3 === 0 && (O.len % 3 || C.len % 3)) continue;
      break;
    }
    if (o < 0) continue;
    const O = ns[o], n = O.d.n >= 2 && C.n >= 2 ? 2 : 1;
    const mk = { t: "mark", tag: C.c === "~" ? "del" : n === 2 ? "strong" : "em", s: O.e - n, os: O.e, cs: ns[c].s, e: ns[c].s + n, kids: pair(join(ns.slice(o + 1, c))) };
    O.e -= n; O.d.n -= n; ns[c].s += n; C.n -= n;
    const keep = [];
    if (O.d.n) keep.push(O);
    keep.push(mk);
    if (C.n) keep.push(ns[c]);
    ns.splice(o, c - o + 1, ...keep);
    c = o + keep.length - 1 - (C.n ? 1 : 0); // (what is left of the closer is looked at again)
  }
  return pair(join(ns));
}
// (coloured text: <span style="color: darkred">, as in CoCalc and Jupyter; nothing else of a style is used)
const COLOR = /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d\s.,%/deg]+\))$/i;
function colours(raw) {
  const st = attr(raw, "style") ?? "", get = (k) => { const v = new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([^;]+)`, "i").exec(st)?.[1].trim(); return v && COLOR.test(v) ? v : null; };
  const f = attr(raw, "color"), color = get("color") ?? (f && COLOR.test(f) ? f : null), bg = get("background(?:-color)?");
  return color || bg ? { color, bg } : null;
}
function pair(ns) {
  for (let c = 0; c < ns.length; c++) {
    const C = ns[c];
    const paint = C.name === "span" || C.name === "font";
    if (C.t !== "tag" || !C.close || C.used || !(paint || MARKS.has(C.name))) continue;
    let o = c - 1;
    while (o >= 0 && !(ns[o].t === "tag" && !ns[o].close && !ns[o].self && !ns[o].used && ns[o].name === C.name)) o--;
    if (o < 0) continue;
    const col = paint ? colours(ns[o].raw) : {};
    if (!col) { ns[o].used = C.used = true; continue; } // (a span for something else: its tags are shown)
    const tag = paint ? "color" : { b: "strong", i: "em", s: "del" }[C.name] ?? C.name;
    ns.splice(o, c - o + 1, { t: "mark", tag, ...col, html: true, s: ns[o].s, os: ns[o].e, cs: C.s, e: C.e, kids: ns.slice(o + 1, c) });
    c = o;
  }
  return ns;
}
function join(ns) {
  const o = [];
  for (const n of ns) {
    const p = o[o.length - 1];
    if (n.t === "text" && n.e === n.s) continue;
    if (n.t === "text" && p?.t === "text" && n.text === undefined && p.text === undefined && p.e === n.s) p.e = n.e;
    else o.push(n.t === "text" ? { t: "text", s: n.s, e: n.e, ...(n.text !== undefined && { text: n.text }) } : n);
  }
  return o;
}
