// ci: checks.3 order=135
// The PDF preview stays lazy (web/pdf/view.ts, web/vendor/pdfjs): on a built web/dist, the notebook page (index.html
// and its script, sagebrush-app.js) and the board page's bundles hold none of PDF.js; the chunk sagebrush-pdf.js does,
// and sagebrush-pdf-worker.js is the vendored worker byte for byte.
//
//   bun web/build.ts && node web/test-pdf-lazy.mjs
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

let failures = 0;
const ok = (c, name) => (console.log((c ? "ok   " : "FAIL ") + name), c || failures++);
const here = new URL(".", import.meta.url).pathname;
const dist = (f) => readFileSync(join(here, "dist", f));
// (PDF.js's own names: its worker options and its internal ids; neither is in Sagebrush's own code)
const PDFJS = /GlobalWorkerOptions|pdfjs/;
for (const f of ["index.html", "sagebrush-app.js", "board/board.js", "board/board-nosync.js", "frame/board/index.html"]) {
  const m = PDFJS.exec(dist(f).toString("utf8"));
  ok(!m, `${f} holds none of PDF.js${m ? ` (it has ${JSON.stringify(m[0])})` : ""}`);
}
ok(dist("sagebrush-pdf.js").toString("utf8").includes("GlobalWorkerOptions"), "sagebrush-pdf.js holds PDF.js (the control)");
const want = JSON.parse(readFileSync(join(here, "vendor", "pdfjs", "provenance.json"), "utf8")).files["pdf.worker.min.mjs"];
const worker = dist("sagebrush-pdf-worker.js");
ok(worker.length === want.bytes && createHash("sha256").update(worker).digest("hex") === want.sha256, "sagebrush-pdf-worker.js is the vendored worker, byte for byte");
console.log(failures ? `${failures} failure(s)` : "the PDF preview is lazy: all checks pass");
process.exit(failures ? 1 : 0);
