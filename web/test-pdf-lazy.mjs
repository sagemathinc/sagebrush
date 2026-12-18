// ci: checks.3 order=135
// The PDF preview stays lazy (web/pdf/view.ts, web/vendor/pdfjs): on a built web/dist, the notebook page (index.html
// and its script, sagebrush-app.js) and the board page's bundles hold none of PDF.js; the chunk sagebrush-pdf.js does,
// and sagebrush-pdf-worker.js is the vendored worker byte for byte after web/pdf/polyfill.ts (in a function of its own),
// as its data are the vendored CMaps and decoders.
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
const prov = JSON.parse(readFileSync(join(here, "vendor", "pdfjs", "provenance.json"), "utf8")).files;
const same = (b, f) => b.length === prov[f].bytes && createHash("sha256").update(b).digest("hex") === prov[f].sha256;
const worker = dist("sagebrush-pdf-worker.js"), polyfill = worker.subarray(0, worker.length - prov["pdf.worker.min.mjs"].bytes);
ok(same(worker.subarray(polyfill.length), "pdf.worker.min.mjs"), "sagebrush-pdf-worker.js ends with the vendored worker, byte for byte");
ok(/^\(\(\)=>\{.*\}\)\(\);\n$/s.test(polyfill.toString("utf8")) && /getOrInsertComputed/.test(polyfill) && /sumPrecise/.test(polyfill) && polyfill.length < 4096, "…after the polyfill (web/pdf/polyfill.ts), a function of its own, under 4 KB: " + polyfill.length + " bytes");
// (its data: the two decoders byte for byte, and the CMaps' pack holding every vendored CMap, each byte for byte)
ok(same(dist("sagebrush-pdf-openjpeg.wasm"), "wasm/openjpeg.wasm") && same(dist("sagebrush-pdf-jbig2.wasm"), "wasm/jbig2.wasm"), "sagebrush-pdf-openjpeg.wasm and sagebrush-pdf-jbig2.wasm are the vendored decoders, byte for byte");
const pack = dist("sagebrush-pdf-cmaps.bin"), n = pack.readUInt32LE(0), index = JSON.parse(pack.subarray(4, 4 + n).toString("utf8")), body = pack.subarray(4 + n);
const cmaps = Object.keys(prov).filter((f) => f.startsWith("cmaps/") && f.endsWith(".bcmap")).map((f) => f.slice(6));
ok(cmaps.length === 168 && JSON.stringify(Object.keys(index).sort()) === JSON.stringify(cmaps.sort()) && cmaps.every((f) => same(body.subarray(index[f][0], index[f][0] + index[f][1]), "cmaps/" + f)), "sagebrush-pdf-cmaps.bin holds the 168 vendored CMaps, each byte for byte");
console.log(failures ? `${failures} failure(s)` : "the PDF preview is lazy: all checks pass");
process.exit(failures ? 1 : 0);
