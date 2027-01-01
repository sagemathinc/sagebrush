// ci: web-runner order=492 runner=bun chrome
// An iPhone enlarges the page for a field whose letters are under 16 px, and leaves it so: under a finger no field of the
// Agents page, of a notebook's, a code file's or a LaTeX document's own page is that small, and a code file's letters are as
// large read as edited, each letter over its coloured one. In headless Chrome on the built pages, as large as a phone.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-phone-letters.mjs
import { check } from "../../host/test/kit.mjs";
import { A, B, J, PANE, W, end, go, open, seen, sleep, write } from "../page/typed-back-kit.mjs";

const { ok, done } = check("agents-phone-letters");
const SMALL = `[...document.querySelectorAll('input, textarea, select, [contenteditable]:not([contenteditable="false"])')].filter((e) => e.getClientRects().length && !e.matches(".xterm-helper-textarea") && getComputedStyle(e).opacity !== "0" && !/^(checkbox|radio|range|color|file|button|submit)$/.test(e.type ?? "") && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.tagName + "#" + e.id + "." + e.className + " " + getComputedStyle(e).fontSize)`;
const fields = `document.querySelectorAll('input, textarea, select').length`;
const phone = async (P, w = 390) => {
  await P.send("Emulation.setDeviceMetricsOverride", { width: w, height: 780, deviceScaleFactor: 3, mobile: true });
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await P.send("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "coarse" }, { name: "any-pointer", value: "coarse" }, { name: "hover", value: "none" }] });
};
try {
  const P = await B.tab(); await phone(P);
  const texts = { "/a.txt": "first", "/a.md": "# first\n\ntext", "/a.py": "x = 1  # one\n" + "y = 2\n".repeat(200) + "first", "/a.html": "<p>first" };
  for (const [f, t] of Object.entries(texts)) await write(f, t);
  const ref = await A.ev(`${W}.create("/a.ipynb", { content: { name: "n", mode: "python", cells: [{ id: "c1", code: "1" }, { id: "c2", type: "markdown", code: "hi" }] } }).then((e) => e.ref)`), fid = await A.ev(`${W}.stat("/a.py").then((e) => e.fid)`);
  await write("/p.tex", "\\documentclass{article}\n\\begin{document}\nfirst\n\\end{document}\n"); const tex = await A.ev(`${W}.stat("/p.tex").then((e) => e.fid)`);
  const TA = `(${PANE}).querySelector("textarea.code-edit")`, size = (e) => P.ev(`getComputedStyle(${e}).fontSize`);
  for (const f of Object.keys(texts)) {
    await open(P, f); await seen(P, `!!(${PANE}).querySelector(".file-body :is(pre, .doc, iframe)")`);
    const code = !/md|html/.test(f), read = code ? await size(`(${PANE}).querySelector("pre.code-view")`) : "";
    const EDIT = `[...(${PANE}).querySelectorAll(".mode-toggle")].find((b) => b.getClientRects().length && !b.disabled && /Edit/.test(b.textContent))`;
    await P.until(`!!${EDIT}`, 15_000); await P.ev(`(${EDIT}.click(), 1)`);
    ok(await seen(P, `(${PANE}).querySelectorAll("textarea").length > 0`) && !(await P.ev(SMALL)).length, `a ${f.slice(2)} edited beside a chat: no field's letters are under 16 px`, await P.ev(SMALL));
    if (!code) continue;
    const look = await P.ev(`(() => { const t = ${TA}, h = (${PANE}).querySelector("pre.code-hl"), a = getComputedStyle(t), b = getComputedStyle(h), same = ["fontSize", "lineHeight", "fontFamily", "paddingTop", "paddingLeft", "letterSpacing", "tabSize"].filter((k) => a[k] !== b[k]); return { same, high: [t.scrollHeight, h.scrollHeight] }; })()`);
    ok(read === (await size(TA)) && !look.same.length && Math.abs(look.high[0] - look.high[1]) <= 1, `…as large as while it's read, and over its colours`, { read, ...look });
  }
  await open(P, "/a.ipynb"); await seen(P, `!!(${PANE}).querySelector(".nb-root .cell textarea")`);
  ok(!(await P.ev(SMALL)).length, "a notebook beside a chat: the same", await P.ev(SMALL));
  for (const [what, url, ready] of [["a notebook's own page", `/?nb=${ref}`, `!!document.querySelector("#cells .cell textarea")`], ["a code file's own page", `/?code=${fid}`, `!!document.querySelector(".code-page .code-src, .code-page .code-edit")`], ["a LaTeX document's own page", `/?tex=${tex}`, `!!document.querySelector(".tex-page textarea, .tex-page [contenteditable]")`]]) for (const w of [390, 320]) {
    await phone(P, w); await go(P, url, ready); await P.ev(`(document.querySelector(".code-page .code-toggle:not([disabled])")?.click(), 1)`); await sleep(500);
    ok((await P.ev(fields)) > 0 && !(await P.ev(SMALL)).length && (await P.ev(`document.documentElement.scrollWidth <= innerWidth`)), `${what}, ${w} px: the same, and nothing is past the edge`, [await P.ev(SMALL), await P.ev(`document.documentElement.scrollWidth`)]);
  }
} catch (e) { ok(false, "the run threw", String(e?.stack ?? e).slice(0, 900)); }
finally { await end(); }
done();
