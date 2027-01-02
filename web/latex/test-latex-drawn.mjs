// ci: web-browser/latex order=52 runner=bun chrome
// The same preview as a long document, with the threshold lowered so a few paragraphs will do.
//   CHROME=google-chrome bun web/latex/test-latex-drawn.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir = mkdtempSync(join(tmpdir(), "latex-drawn-"));
try {
  const entry = join(dir, "probe.js");
  writeFileSync(entry, `
    import { drawnList, DRAW, PATCH_BUDGET } from ${JSON.stringify(join(import.meta.dir, "drawn.ts"))};
    import { links } from ${JSON.stringify(join(import.meta.dir, "reader.ts"))};
    import { asWords } from ${JSON.stringify(join(import.meta.dir, "diff.ts"))};
    import { safePreviewHtml } from ${JSON.stringify(join(import.meta.dir, "../safe-preview.ts"))};
    DRAW.all = 1; PATCH_BUDGET.ms = Infinity;
    const right = document.querySelector("main"), preview = right.firstChild;
    const v = drawnList({ right, preview, safe: safePreviewHtml, drew() {} }), out = {};
    const add = Array.from({ length: 60 }, (_, i) => {
      const h = '<div>First   words</div><div>See <b>part ' + i + '</b> now</div>';
      return { ps: [h], bs: [h.length], ...asWords(h) };
    });
    v.change([{ from: 0, drop: 0, add }], null, false);
    v.patch(() => {
      const s = getSelection(), els = v.els(), a = els[40].firstChild, b = els[44].firstChild;
      const start = a.data.indexOf("part"), end = b.data.indexOf(" now");
      s.setBaseAndExtent(b, end, a, start);
      v.at(40); v.at(44);
      out.backwards = s.anchorNode?.parentElement === els[44].querySelector("b") &&
        s.focusNode?.parentElement === els[40].querySelector("b") && s.toString().startsWith("part 40") && s.toString().endsWith("part 44");
      preview.style.zoom = "2";
      const reader = links({ ...v, preview, right }, () => {}, new AbortController().signal);
      right.scrollTop = els[1].getBoundingClientRect().top - right.getBoundingClientRect().top + 1.5 * els[1].offsetHeight;
      out.place = reader.place()?.[0];
      const rect = right.getBoundingClientRect.bind(right);
      out.measures = 0;
      right.getBoundingClientRect = () => { out.measures++; return rect(); };
      v.printMode(true);
      out.printed = preview.querySelectorAll("b").length;
      // Put away again: what the page asks of its layout after a change to it makes the browser lay it out again.
      delete right.getBoundingClientRect;
      DRAW.keep = 1; preview.style.zoom = "";
      s.removeAllRanges();
      let wrote = false, layouts = 0;
      const of = (o, k, f) => { const d = Object.getOwnPropertyDescriptor(o, k); Object.defineProperty(o, k, { ...d, ...f(d) }); };
      const ask = () => { if (wrote) { wrote = false; layouts++; } };
      for (const [o, k] of [[HTMLElement.prototype, "offsetHeight"], [Selection.prototype, "type"]]) of(o, k, (d) => ({ get() { ask(); return d.get.call(this); } }));
      of(Element.prototype, "getBoundingClientRect", (d) => ({ value() { ask(); return d.value.call(this); } }));
      of(Node.prototype, "textContent", (d) => ({ set(x) { wrote = true; d.set.call(this, x); } }));
      v.printMode(false);
      void Promise.resolve().then(() => {}).then(() => {}).then(() => {
        out.left = preview.querySelectorAll("b").length; out.layouts = layouts;
        document.querySelector("pre").textContent = JSON.stringify(out);
        v.stop();
      });
    });
  `);
  const build = await Bun.build({ entrypoints: [entry], outdir: dir, naming: "bundle.js" });
  if (!build.success) throw new AggregateError(build.logs);
  const html = join(dir, "test.html");
  writeFileSync(html, '<!doctype html><main style="height:120px;overflow:auto"><div></div></main><pre></pre><script src="bundle.js"></script>');
  const dom = execFileSync(process.env.CHROME || "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--user-data-dir=" + join(dir, "profile"), "--dump-dom", "file://" + html], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const out = JSON.parse(/<pre>([^<]+)<\/pre>/.exec(dom)[1]);
  assert.ok(out.backwards, "a backwards selection across two placeholders survives drawing both ends");
  assert.equal(out.place, 1, "at 200% zoom, history records the paragraph still visible at the top");
  assert.equal(out.printed, 60, "print mode draws every paragraph synchronously");
  assert.equal(out.measures, 1, "the print layout keeps the reading position once for the whole batch");
  assert.ok(out.left > 0 && out.left < 40, "what is far away is put away after printing: " + out.left);
  assert.ok(out.layouts <= 3, "it is put away with the page laid out once, not once for each paragraph: " + out.layouts);
  console.log("ok: drawing the LaTeX preview");
} finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
