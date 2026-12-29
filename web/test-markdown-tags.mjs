// ci: checks.2 order=63 runner=bun
// Tags in a chat (web/markdown.ts): a person's are shown as they typed them, but the message box's own; an agent's formatting
// stays, and a tag that isn't HTML's is shown as written. Everywhere else (notebooks, files) nothing changes.
//   bun web/test-markdown-tags.mjs
import { render } from "./markdown";

let bad = 0;
const ok = (is, name, got) => { console.log(`${is ? "ok  " : "FAIL"} ${name}`, is ? "" : JSON.stringify(got)); if (!is) bad++; };
const person = { html: "typed", lines: true, texParens: true, remote: "click" }, agent = { unknown: true, texParens: true, remote: "click" };
const is = (s, o, want, name) => { const got = render(s, o).trim(); ok(got === want, name ?? JSON.stringify(s), got); };

is("read hilbert_<d>.txt", person, "<p>read hilbert_&lt;d&gt;.txt</p>");
is("<b>x</b> and **y**", person, "<p>&lt;b&gt;x&lt;/b&gt; and <strong>y</strong></p>");
is("the group <a> and <a, b | a^2>", person, "<p>the group &lt;a&gt; and &lt;a, b | a^2&gt;</p>");
is("<div>\n**b**\n</div>", person, "<p>&lt;div&gt;<br><strong>b</strong></p>\n<p>&lt;/div&gt;</p>", "a block of HTML: as typed, its Markdown read");
is("a <!-- note --> b", person, "<p>a &lt;!-- note --&gt; b</p>");
is("<script>alert(1)</script>", person, "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
is("<n>\n\n![p](https://x.org/p.png)", person, render("&lt;n>\n\n![p](https://x.org/p.png)", person).trim(), "a picture after one stays");
is("<u>under</u> a<br>b", person, "<p><u>under</u> a<br>b</p>");
is("<https://sagemath.org/x>", person, render("<https://sagemath.org/x>").trim());
is("`<d>` $a<b>c$", person, render("`<d>` $a<b>c$").trim(), "in code and in a formula: as ever");
for (const s of ['<img src=x onerror=alert(1)>', '<IMG SRC="javascript:alert(1)">', '<u onclick="alert(1)">x</u>', '<a href="javascript:alert(1)">x</a>', '<svg onload=alert(1)>', '<br onclick=x>', "<iframe src=//x.org></iframe>", "<x onclick='a'>", '<style>*{}</style>']) for (const o of [person, agent]) {
  const got = render(s, o);
  ok(!/<(?!\/?(?:p|u|br|a|b|img)\b)|<[a-z]+[^>]*\s(?:on\w+|href=.javascript)/i.test(got), `nothing that runs: ${s}`, got);
}
is("read hilbert_<d>.txt <b>now</b>", agent, "<p>read hilbert_&lt;d&gt;.txt <b>now</b></p>");
is("the <title> tag", agent, "<p>the &lt;title&gt; tag</p>");
is("a<sub>1</sub><br>b", agent, "<p>a<sub>1</sub><br>b</p>");
is("<details><summary>s</summary>x</details>", agent, "<details><summary>s</summary>x</details>");
is("read hilbert_<d>.txt <title>", {}, "<p>read hilbert_.txt </p>", "a notebook's Markdown: as before");
if (bad) process.exit(1);
