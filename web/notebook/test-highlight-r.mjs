// ci: checks.3 order=107 runner=bun
// web/notebook/highlight-r.js: R cells' highlighting. Comments, strings (raw ones too, and strings that span lines),
// numbers (1L, 1e3, 0x.., 2i), keywords, the assignment and pipe operators and any %op%, `backticked` names and a
// called function's name; the HTML gives back the source exactly, whatever it is. No browser needed.
//   bun web/notebook/test-highlight-r.mjs
import { highlightR } from "./highlight-r.js";
import { highlightMarkdown } from "./highlight.js";
import { tokensFromHtml } from "../code/tokens.ts";

let checks = 0, failed = 0;
const check = (ok, what) => { checks++; if (!ok) { failed++; console.log("FAIL " + what); } };
// ([class, text] for each highlighted span, in order)
const spans = (src) => [...highlightR(src).matchAll(/<span class="(h[a-z])">([^<]*)<\/span>/g)].map((m) => [m[1], m[2].replace(/&lt;/g, "<").replace(/&amp;/g, "&")]);
const has = (src, cls, text) => spans(src).some(([c, t]) => c === cls && t === text);
const plain = (src, text) => !spans(src).some(([, t]) => t === text);

// comments
check(has("x <- 1  # one\n", "hc", "# one"), "# starts a comment to the end of the line");
check(has('s <- "a # b"', "hs", '"a # b"') && !spans('s <- "a # b"').some(([c]) => c === "hc"), "# in a string is the string's");
// strings
check(has("'it\\'s' + 1", "hs", "'it\\'s'"), "a single-quoted string with an escaped quote");
check(has('"a\\"b" x', "hs", '"a\\"b"'), "a double-quoted string with an escaped quote");
check(has('s <- "one\ntwo"\ny', "hs", '"one\ntwo"') && plain('s <- "one\ntwo"\ny', "y"), "a string may span lines");
check(has('r"(C:\\path)"', "hs", 'r"(C:\\path)"'), 'a raw string r"(...)"');
check(has('R"[a ")" b]"', "hs", 'R"[a ")" b]"'), 'a raw string with [ ]: a )" inside does not end it');
check(has("r'{x}'", "hs", "r'{x}'"), "a raw string with { } and single quotes");
check(has('r"-(a )" b)-" + 1', "hs", 'r"-(a )" b)-"'), "a raw string with dashes ends only at )-\"");
check(has('"open', "hs", '"open') && has('r"(open', "hs", 'r"(open'), "an unclosed string runs to the end");
check(!has('r <- "a"', "hs", 'r <- "a"') && has('r <- "a"', "hs", '"a"'), "r alone is a name, not a raw string's prefix");
// numbers
for (const n of ["1", "1L", "1e3", "1.5e-3", ".5", "0x1F", "0xFFL", "2i", "3.5i", "1e3L", "0x1p3"]) check(has(`y <- ${n} + z`, "hn", n), "a number: " + n);
check(plain("x1 <- a.5", "1") && plain("x1 <- a.5", "5") && plain("x1 <- a.5", ".5"), "digits in a name are the name's");
// keywords
for (const k of "if else repeat while function for in next break TRUE FALSE NULL Inf NaN NA NA_integer_ NA_real_ NA_character_ NA_complex_".split(" "))
  check(has(`z <- ${k} `, "hk", k), "a keyword: " + k);
check(plain("TRUEx <- iff + NAx; is.na(x)", "TRUEx") && plain("TRUEx <- iff + NAx", "NAx") && plain("TRUEx <- iff", "iff"), "a name that starts with a keyword is a name");
check(has("f <- function(x) x", "hk", "function") && !has("f <- function(x) x", "hf", "function"), "function( is the keyword, not a call");
check(has("if (a) b else c", "hk", "if"), "if ( is the keyword");
check(has("sq <- \\(x) x^2", "hk", "\\"), "\\(x) is the lambda's keyword");
// operators
for (const op of ["<-", "<<-", "->", "->>", "|>", "%in%", "%%", "%o%", "%/%", "%myop%", "%>%"]) check(has(`a ${op} b`, "hk", op), "an operator: " + op);
check(has("x<-1", "hk", "<-") && has("x<-1", "hn", "1"), "x<-1 is an assignment");
check(plain("a < -1", "<") && has("a < -1", "hn", "1"), "a < -1 is no assignment");
check(plain("a <= b; a - b; a > b", "<=") && plain("a - b", "-"), "comparison and arithmetic are plain");
// names and calls
check(has("mean(x)", "hf", "mean") && plain("mean(x)", "x"), "a called function's name; its argument is a plain name");
check(has("sum (x)", "hf", "sum"), "a call with a space before (");
check(has("stats::median(x)", "hf", "median") && plain("stats::median(x)", "stats"), "pkg::f(: f is the call, pkg plain");
check(has("is.na(x)", "hf", "is.na") && has("as.data.frame(x)", "hf", "as.data.frame") && has(".f(1)", "hf", ".f"), "dotted names are one name");
check(has("`my f`(1)", "hf", "`my f`") && plain("`a # b` <- 1", "# b` <- 1") && plain("`a # b` <- 1", "`a # b`"), "a backticked name: # inside is no comment; called, it is the function's");
check(has("x |> head()", "hf", "head") && has("x |> head()", "hk", "|>"), "a pipe into a call");
check(plain("x[1]; y$z; l[[2]]", "y") && has("x[1]", "hn", "1"), "indexing and $ are plain");
check(has("café(1)", "hf", "café"), "a non-ASCII name");
// (no keyword, number or call is part of a longer name: the text either side of each such span is no name's)
const at = (src) => {
  // [class, start, end] for each span, read off the HTML
  const out = [];
  let k = 0;
  for (const m of highlightR(src).matchAll(/<span class="(h[a-z])">([^<]*)<\/span>|([^<]+)/g)) {
    const len = (m[2] ?? m[3]).replace(/&lt;/g, "<").replace(/&amp;/g, "&").length;
    if (m[1]) out.push([m[1], k, k + len]);
    k += len;
  }
  return out;
};
const NAMEC = /[\p{L}\p{N}._]/u;
for (const src of ["TRUEx <- iff + NAx", "is.na(x); x.if <- NA_real_x", "Inf2 + NaNa; NULL.x; .NA; for_ <- 1", "functionx(1); inx; elsey; repeat2",
  "x1if <- 2L; a2 <- 1e3x; f.TRUE(1)", "NA_integer_1 + FALSE_ + break.x; next1", "while.f(1); café_if <- TRUEé"]) {
  for (const [cls, s, e] of at(src)) {
    if (cls === "hk" && !NAMEC.test(src[s])) continue; // (<-, %op%, \: not names)
    check(!NAMEC.test(src[s - 1] ?? "") && !NAMEC.test(src[e] ?? ""), `no ${cls} span is part of a longer name: ${JSON.stringify(src.slice(s, e))} in ${JSON.stringify(src)}`);
  }
}

// a Markdown cell's editor: given the notebook's fence highlighter (as its rendered fences are), an r fence is R, not
// one string; the highlighter is given the info string's first word ("" for none); a fence it doesn't highlight (null)
// is a string, and with none, Python and Sage fences are Python as before
{
  const asR = (code, lang) => (/^r$/i.test(lang) ? highlightR(code).replace(/\n$/, "") : null);
  const md = "```r\nx <- c(1L) # comment\n```\n";
  const html = highlightMarkdown(md, false, asR);
  check(html.includes('<span class="hk">&lt;-</span>') && html.includes('<span class="hf">c</span>') && html.includes('<span class="hn">1L</span>') &&
    html.includes('<span class="hc"># comment</span>') && !html.includes('<span class="hs">x'), "an r fence in a Markdown cell's editor is R: " + JSON.stringify(html));
  check(html.replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&amp;/g, "&") === md + "\n", "...and gives back the source exactly");
  const langs = [];
  highlightMarkdown("```R {.x}\na\n```\n\n~~~\nb\n~~~\n", false, (code, lang) => (langs.push(lang), null));
  check(JSON.stringify(langs) === '["R",""]', "the fence highlighter is given the info string's first word: " + JSON.stringify(langs));
  // (fences as CommonMark's, as the renderer reads them: longer ones, indented ones, a longer closer; not a ``` line whose
  // info string has a `, which is a paragraph)
  const isR = (src) => { const h = highlightMarkdown(src, false, asR); return h.includes('<span class="hk">&lt;-</span>') && h.includes('<span class="hn">1L</span>'); };
  for (const src of ["````r\nx <- c(1L)\n````\n", "  ```r\n  x <- c(1L)\n  ```\n", "~~~~r\nx <- c(1L)\n~~~~~\n", "````r\nx <- c(1L)\n```\n````\n"])
    check(isR(src), "an R fence as CommonMark has it is R in the editor: " + JSON.stringify(src) + " -> " + JSON.stringify(highlightMarkdown(src, false, asR)));
  const closed = highlightMarkdown("```r\nx <- c(1L)\n````\n# Heading\n", false, asR);
  check(closed.includes('<span class="hp">````</span>') && closed.includes('<span class="hf"># Heading</span>') && !closed.includes('class="hc"'), "a longer closer closes the fence; the heading after it is a heading: " + JSON.stringify(closed));
  const inner = highlightMarkdown("~~~~r\nx <- 1\n~~~\ny <- 2\n~~~~\n", false, asR);
  check(inner.endsWith('<span class="hp">~~~~</span>\n\n') && inner.split('<span class="hk">&lt;-</span>').length === 3, "a shorter ~~~ inside a ~~~~ fence is its code: " + JSON.stringify(inner));
  for (const src of ["```r `example`\nx <- c(1L)\n", "    ```r\n    x <- c(1L)\n    ```\n"])
    check(!isR(src), "not a fence, so not R: " + JSON.stringify(src) + " -> " + JSON.stringify(highlightMarkdown(src, false, asR)));
  for (const src of ["````r\nx <- c(1L)\n````\n", "  ```r\n  x <- c(1L)\n  ```\n", "```r `example`\nx <- c(1L)\n"])
    check(highlightMarkdown(src, false, asR).replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&amp;/g, "&") === src + "\n", "...and gives back the source exactly: " + JSON.stringify(src));
  check(highlightMarkdown("```matlab\nx = 1\n```\n", false, asR).includes('<span class="hs">x = 1\n</span>'), "a fence it doesn't highlight is a string");
  check(highlightMarkdown("```python\ndef f(): pass\n```\n").includes('<span class="hk">def</span>') &&
    highlightMarkdown(md).includes('<span class="hs">x &lt;- c(1L) # comment\n</span>'), "without one, Python fences are Python, others strings");
}

// the HTML: only & and < are escaped, and it gives back the source exactly (code/tokens.ts reads it back), whatever the text
const samples = [
  "", "x <- c(4, 8, 15)\nx * 2\n", "</script><img src=x onerror=alert(1)>", 'print("&amp; &lt; </span>")',
  "f <- function(a, b = 2L) {\n  # sum\n  a %+% b |> g()\n}\n", 'r"---(nested )--" )---"', "`unclosed", "'unclosed\nstill",
  "x <- 1e", "0x", "tabs\tand\r\nCRLF\r\n", "aé中😀b(1)", "%unclosed op\n", "\\", "r", "1L2", "...", "..1 + ..2",
];
for (let k = 0; k < 400; k++) {
  const chars = "ab1L.e0x_ \n\t#\"'`\\r()[]{}<-%|>&;:é";
  let s = "";
  for (let j = 0, len = 1 + ((k * 7919) % 40); j < len; j++) s += chars[(k * 31 + j * j * 17 + j) % chars.length];
  samples.push(s);
}
for (const src of samples) {
  const html = highlightR(src);
  check(html.endsWith("\n"), "the HTML ends with its own newline: " + JSON.stringify(src));
  check(tokensFromHtml(html, src) !== null, "the HTML gives back the source exactly: " + JSON.stringify(src) + " -> " + JSON.stringify(html));
}

console.log(`${checks - failed}/${checks} checks passed`);
if (failed) process.exit(1);
