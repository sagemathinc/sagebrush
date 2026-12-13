// ci: checks.3 order=151
// The questions preview's text with math (web/questions/index.html, mathSegments and setMath): a
// prompt, feedback, Sage's latex() of an answer, or another student's stored attempt in the instructor's
// view is never parsed as HTML. mathSegments splits text into text, $math$, $$display$$ and `code`
// parts, and setMath builds each part as a node; no innerHTML is left on the way.
//   node web/test-questions-math.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const page = readFileSync(join(here, "questions", "index.html"), "utf8");
const src = /\/\/ <math-segments>\n([\s\S]*?)\/\/ <\/math-segments>/.exec(page)?.[1];
ok(!!src, "the page marks mathSegments for this test");
const mathSegments = new Function(`${src}; return mathSegments;`)();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok(same(mathSegments("Find $x^2$ now."), [{ kind: "text", text: "Find " }, { kind: "math", text: "x^2" }, { kind: "text", text: " now." }]), "inline math between text");
ok(same(mathSegments("$$a+b$$"), [{ kind: "display", text: "a+b" }]), "display math");
ok(same(mathSegments("Use `*` for products"), [{ kind: "text", text: "Use " }, { kind: "code", text: "*" }, { kind: "text", text: " for products" }]), "code");
// a student's answer carrying markup: it stays text, in every place it can appear
for (const evil of ['<img src=x onerror="alert(1)">', "<script>alert(1)</script>", "</code><b>x</b>", "&lt;b&gt;"]) {
  const parts = [...mathSegments(`Last answer: \`${evil}\`, not quite.`), ...mathSegments(`You entered $${evil}$`), ...mathSegments(evil)];
  ok(parts.every((p) => ["text", "code", "math", "display"].includes(p.kind)) && parts.map((p) => p.text).join("").includes(evil), `markup stays text: ${evil}`);
}
ok(same(mathSegments("a $ b"), [{ kind: "text", text: "a $ b" }]), "a lone $ is text");
ok(same(mathSegments(""), []), "empty text: no parts");

// the whole page module parses (a backtick in a prompt's template literal once broke it)
const mod = /<script type="module">\n([\s\S]*?)<\/script>/.exec(page)?.[1] ?? "";
const dir = mkdtempSync(join(tmpdir(), "sb-qmath-"));
try {
  writeFileSync(join(dir, "page.mjs"), mod);
  let parsed = true;
  try { execFileSync(process.execPath, ["--check", join(dir, "page.mjs")], { stdio: "pipe" }); } catch { parsed = false; }
  ok(mod.length > 1000 && parsed, "the page's module parses");
} finally { rmSync(dir, { recursive: true, force: true }); }

// setMath with a minimal DOM: parts given as {code}, {tex} and {text} are never split, so a stored
// answer keeps every character (backticks, dollars, markup) in one node
const setMathSrc = /function setMath\(el, s\) \{[\s\S]*?\n\}/.exec(page)?.[0] ?? "";
const document = {
  createTextNode: (text) => ({ kind: "text", text }),
  createElement: (tag) => ({ kind: tag, textContent: "", className: "", dataset: {} }),
};
const run = new Function("document", "typeset", `${src}; ${setMathSrc}; return setMath;`)(document, () => {});
const shown = (s) => { const el = { replaceChildren(...k) { this.kids = k; } }; run(el, s); return el.kids; };
for (const answer of ["x`y", "a $b$ c", "<b>x</b>", "`", "$"]) {
  const k = shown(["Last answer: ", { code: answer }, ", not quite."]);
  ok(k.length === 3 && k[1].kind === "code" && k[1].textContent === answer && k[0].text === "Last answer: ", `a stored answer stays whole in one code node: ${answer}`);
}
const t = shown(["You entered ", { tex: "x^{2} $" }]);
ok(t[1].kind === "span" && t[1].dataset.tex === "x^{2} $" && t[1].className === "math", "Sage's latex() stays one math node");
const e = shown(["The check didn't run (", { text: "`$<i>`" }, ")."]);
ok(e.length === 3 && e[1].kind === "text" && e[1].text === "`$<i>`", "an error message stays text");
const pr = shown("Type $x$, such as `3*x`.");
ok(pr.map((n) => n.kind).join() === "text,span,text,code,text" && pr[3].textContent === "3*x", "a prompt's math and code");

// the census: the page puts no math text through innerHTML (setMath and feedback build nodes)
ok(!/mathHtml/.test(page), "no mathHtml left");
const setMath = /function setMath\(el, s\) \{[\s\S]*?\n\}/.exec(page)?.[0] ?? "";
ok(setMath.includes("replaceChildren") && !setMath.includes("innerHTML"), "setMath builds nodes");
ok(/function feedback\(el, kind, text\) \{[^\n]*setMath\(el, text\)/.test(page), "feedback goes through setMath");
ok(!/<code>\$\{/.test(page), "no answer spliced into <code> markup");
ok(!/`[^`\n]*\\`\$\{[^}]*answer/.test(page) && !/\$\$\{t\.tex\}\$|\$\$\{res\.tex\}\$/.test(page), "no answer or latex() spliced into text that would be split");
