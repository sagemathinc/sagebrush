// Code colours without touching the page's elements: Sagebrush's own highlighter says what each piece is, and CSS
// Custom Highlights paint it over the one text node the code is. So a key in a code block changes one text node.
import { highlight, highlightMarkdown } from "../notebook/highlight.js";
import { highlightR } from "../notebook/highlight-r.js";

const CLS = ["hk", "hb", "hs", "hn", "hc", "hd", "hf", "hp"], reg = globalThis.CSS?.highlights, sets = {};
if (reg) for (const c of CLS) reg.set("me-" + c, (sets[c] = new Highlight()));
const KW = /\b(?:abstract|as|async|await|break|case|catch|class|const|continue|default|defer|delete|do|done|elif|else|end|enum|esac|export|extends|fi|final|finally|fn|for|from|func|function|go|if|impl|implements|import|in|interface|let|local|loop|match|mod|mut|namespace|new|null|of|package|private|protected|pub|public|return|select|self|static|struct|super|switch|then|this|throw|trait|try|type|typeof|union|unsafe|use|using|var|void|where|while|with|yield|true|false|nil|None|True|False|SELECT|FROM|WHERE|JOIN|GROUP|ORDER|BY|INSERT|UPDATE|int|char|float|double|bool|string)\b/.source;
const C = /(\/\/.*|\/\*[\s\S]*?(?:\*\/|$(?![\s\S])))/.source, H = /((?<![\w$])#.*)/.source, S = /("(?:\\.|[^"\\\n])*(?:"|$)|'(?:\\.|[^'\\\n])*(?:'|$)|`(?:\\.|[^`\\])*(?:`|$(?![\s\S])))/.source, N = /(\b\d[\w.]*)/.source;
const rest = { c: new RegExp([C, S, N, `(${KW})`].join("|"), "gm"), h: new RegExp([H, S, N, `(${KW})`].join("|"), "gm") };
const generic = (re) => (src) => { const o = []; for (const m of src.matchAll(re)) o.push([m.index, m.index + m[0].length, m[1] ? "hc" : m[2] ? "hs" : m[3] ? "hn" : "hk"]); return o; };
// (the highlighters give HTML: read back as [start, end, class])
const spans = (html) => { const o = []; let at = 0, open = null; for (const m of html.matchAll(/<span class="(\w+)">|<\/span>|&(?:amp|lt|gt|quot);|[^<&]+/g)) { if (m[1]) open = [at, 0, m[1]]; else if (m[0] === "</span>") { open[1] = at; o.push(open); } else at += m[0][0] === "&" ? 1 : m[0].length; } return o; };
const pick = (l) => (l === "\0source" ? (s) => spans(highlightMarkdown(s)) : /^(py|python|python3|ipython|sage|)$/i.test(l) ? (s) => spans(highlight(s, true)) : /^r$/i.test(l) ? (s) => spans(highlightR(s)) : /^(sh|bash|zsh|shell|yaml|yml|toml|ruby|rb|julia|jl|make|perl|console|dockerfile)$/i.test(l) ? generic(rest.h) : /^(text|txt|plain|output|log)$/i.test(l) ? () => [] : generic(rest.c));

export function colours(v, lang, small = true) {
  if (!reg) return;
  for (const [c, r] of v.hl ?? []) sets[c].delete(r);
  v.hl = null;
  if (lang === null || !small) return;
  const ts = v.map.filter((e) => e.k !== "z");
  if (!ts.length) return;
  const src = ts.map((e) => e.d.data).join("");
  if (!lang && !/[=(){}]|^[ \t]*(def|import|from|for|if)\b/m.test(src)) return; // (no language, and nothing like code)
  v.hl = [];
  let i = 0, at = 0;
  for (let [s, e, c] of pick(lang ?? "")(src)) {
    if (!sets[c]) continue;
    while (s < e) {
      while (i < ts.length && at + ts[i].d.length <= s) at += ts[i++].d.length;
      if (i >= ts.length) break;
      const to = Math.min(e, at + ts[i].d.length), r = new StaticRange({ startContainer: ts[i].d, startOffset: s - at, endContainer: ts[i].d, endOffset: to - at });
      sets[c].add(r); v.hl.push([c, r]);
      s = to;
    }
  }
}
