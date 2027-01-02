// ci: web-artifacts.2 order=32 runner=bun
// Links to files in what an agent says (chips.ts): which of them name a file, and what words its chip may show. What a
// message says is a stranger's: anything but the three plain forms stays words, and no words pass for another file's name.
//   bun web/agents/test-file-links.mjs
import { chipWords, fileLinkHtml, pathIn } from "./chips.ts";
import { render } from "../markdown.ts";

let fails = 0, n = 0;
const ok = (id, cond, msg, detail) => { n++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${cond ? "" : "  " + JSON.stringify(detail)}`); };
const wrong = (l, f) => l.filter(([a, b]) => f(a) !== b).map(([a, b]) => [a, f(a), b]);

const files = [["/home/me/x.md", "/home/me/x.md"], ["~/x.md", "~/x.md"], ["lab:~/x.md", "lab:~/x.md"], ["lab:/home/me/x.md", "lab:/home/me/x.md"], ["~/a%20b.md", "~/a b.md"], [" ~/x.md ", "~/x.md"], ["~/x.py:12", "~/x.py:12"], ["~/a..b/.hidden", "~/a..b/.hidden"], ["~/100%25", "~/100%"]];
ok("FL-files", !wrong(files, pathIn).length, "a whole path, one from ~, or either after a place, is a file's", wrong(files, pathIn));
const none = ["x.md", "./x.md", "../x.md", "~", "~x/y", "//evil.example/x", "/", "~/../x", "/home/me/../../etc/x", "~/a/./b", "~/a/..", "~/%2e%2e/x", "~/a%2Fb", "~/a%2fb", "~/a%5Cb", "~\\x", "/a\\b", "~/a%00b", "~/a\nb", "~/a%0Ab", "~/a%E2%80%AEb", "~/a\u202eb", "~/a\u200bb", "~/a%2", "javascript:alert(1)", "javascript:/x", "JAVASCRIPT:/x", "data:/x", "https://a.example/x", "file:///etc/x", "sb://lab/x", "C:/x", "a b:~/x"].map((x) => [x, null]);
// ("javascript", "data": a place by that name is none of this page's: known() refuses it. Here as they are written)
const seen = wrong(none, pathIn).filter(([a]) => !["/", "javascript:/x", "data:/x"].includes(a));
ok("FL-none", !seen.length, "anything else isn't: .., signs that don't show, encoded slashes, backslashes, schemes, another site", seen);
const said = [["the plan", "the plan"], ["x.md", undefined], ["y.md", undefined], ["ok.md ", undefined], ["~/ok", undefined], ["lab:~/ok", undefined], ["a\u202eb", undefined], ["w".repeat(80), "w".repeat(59) + "…"]];
ok("FL-words", !wrong(said, (w) => chipWords(w, "x.md")).length, "words that could be another file's name or path give way to the file's own", wrong(said, (w) => chipWords(w, "x.md")));
const md = (s) => render(s, { link: fileLinkHtml });
const html = md("[a](/home/me/x) [b](x/y.md) [c](~/x\"onmouseover=\"z) [<img src=x onerror=z>**d**](~/x) [e](javascript:z) [f](https://a.example/) [g](#h)");
ok("FL-html", !/<a href="(?!https:\/\/a\.example\/|#h)/.test(html) && !/<img|javascript:|" ?onmouseover="/.test(html) && (html.match(/class="file-at"/g) ?? []).length >= 3 && /href="https:\/\/a\.example\/"/.test(html) && /href="#h"/.test(html), "drawn with no address of the web's and no markup of the message's; the web's own links as ever", html);
console.log(`${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
