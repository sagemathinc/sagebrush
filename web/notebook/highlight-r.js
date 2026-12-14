// Highlighting R, for the notebook's editor (the classes of highlight.js: hc
// comment, hs string, hn number, hk keyword, hf a function's name where it is
// called).  A small scanner, no dependency.  # starts a comment to the end of
// the line; "..." and '...' (with \ escapes) and raw strings r"(...)" (any of
// ( [ {, with dashes: r"-[...]-") are strings and may span lines; a number may
// end in L (integer) or i (complex); `...` is a name; the assignment and pipe
// operators (<- <<- -> ->> |>) and any %op% are drawn as keywords.
import { esc } from "./highlight.js";

const KW = new Set(("if else repeat while function for in next break TRUE FALSE NULL Inf NaN NA " +
  "NA_integer_ NA_real_ NA_character_ NA_complex_").split(" "));
const CLOSE = { "(": ")", "[": "]", "{": "}" };

function scan(src) {
  // [start, end, class] spans, in order
  const out = [];
  const n = src.length;
  // (the end of a string starting at i whose body starts at j; unterminated: the end of the source)
  const quoted = (j, q) => {
    while (j < n && src[j] !== q) j += src[j] === "\\" ? 2 : 1;
    return Math.min(j + 1, n);
  };
  // (a name followed by "(" is a call: its name is drawn as a function's)
  const called = (e) => /^[ \t]*\(/.test(src.slice(e, e + 64));
  let i = 0;
  while (i < n) {
    const c = src[i];
    const prev = i ? src[i - 1] : "";
    if (c === "#") {
      const e = src.indexOf("\n", i);
      out.push([i, e < 0 ? n : e, "hc"]);
      i = e < 0 ? n : e;
      continue;
    }
    const raw = (c === "r" || c === "R") && !/[\w.]/.test(prev) ? /^["'](-*)([([{])/.exec(src.slice(i + 1, i + 256)) : null;
    if (raw) {
      const end = CLOSE[raw[2]] + raw[1] + raw[0][0];
      const k = src.indexOf(end, i + 1 + raw[0].length);
      const e = k < 0 ? n : k + end.length;
      out.push([i, e, "hs"]);
      i = e;
      continue;
    }
    if (c === '"' || c === "'") {
      const e = quoted(i + 1, c);
      out.push([i, e, "hs"]);
      i = e;
      continue;
    }
    if (c === "`") {
      const e = quoted(i + 1, c);
      if (called(e)) out.push([i, e, "hf"]);
      i = e;
      continue;
    }
    if (!/[\w.]/.test(prev)) {
      const num = /^(?:0[xX][\da-fA-F]*(?:\.[\da-fA-F]*)?(?:[pP][+-]?\d+)?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[Li]?(?![\w.])/.exec(src.slice(i, i + 64));
      if (num && /\d/.test(c + src[i + 1])) {
        out.push([i, i + num[0].length, "hn"]);
        i += num[0].length;
        continue;
      }
    }
    const w = /^[\p{L}.][\p{L}\p{N}._]*/u.exec(src.slice(i, i + 256));
    if (w && !/[\w.]/.test(prev)) {
      const word = w[0], e = i + word.length;
      const cls = KW.has(word) ? "hk" : called(e) ? "hf" : "";
      if (cls) out.push([i, e, cls]);
      i = e;
      continue;
    }
    const op = /^(?:<<-|<-|->>|->|\|>|%[^%\n]*%|\\(?=[ \t]*\())/.exec(src.slice(i, i + 64));
    if (op) {
      out.push([i, i + op[0].length, "hk"]);
      i += op[0].length;
      continue;
    }
    i++;
  }
  return out;
}

export function highlightR(src) {
  let html = "", last = 0;
  for (const [s, e, cls] of scan(src)) {
    html += esc(src.slice(last, s)) + `<span class="${cls}">${esc(src.slice(s, e))}</span>`;
    last = e;
  }
  return html + esc(src.slice(last)) + "\n"; // a final newline keeps the last line's height
}
