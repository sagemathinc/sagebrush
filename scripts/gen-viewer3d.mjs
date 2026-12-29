// lib/_viewer3d.py from web/viewer3d.js: the 3D viewer's source as a Python
// string, embedded in the HTML that Jupyter shows for Graphics3d. Before that,
// its parts (web/material3d.js, solid3d.js, glow3d.js, move3d.js, copies3d.js, handle3d.js, each without
// its head comment) into their places in web/viewer3d.js, which stays one
// plain script for all that use it.
//   node scripts/gen-viewer3d.mjs           write it
//   node scripts/gen-viewer3d.mjs --check   fail if it is out of date (CI)
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// (its lines end in LF however it is checked out: a page is read so, and the hash is of what is read)
const lf = (file) => readFileSync(file, "utf8").replace(/\r\n?/g, "\n");
const check = process.argv.includes("--check");
const viewer = join(root, "web", "viewer3d.js");
let js = lf(viewer);
// (a tree with the viewer alone, as this script's test makes, has them in it already)
for (const name of ["material3d.js", "solid3d.js", "glow3d.js", "move3d.js", "copies3d.js", "handle3d.js"]) {
  const file = join(root, "web", name);
  if (!existsSync(file)) continue;
  const code = /^\(function[^]*/m.exec(lf(file))[0], at = name.replace(".", "\\.");
  const joined = js.replace(new RegExp(`^(// ---- web/${at}.*\\n)[^]*?^(?=// ---- the end of web/${at}$)`, "m"), (_, head) => head + code);
  if (!joined.includes(code)) throw new Error(`web/viewer3d.js has no place for web/${name} (the two lines "// ---- ")`);
  if (joined !== js && check) {
    console.error(`web/viewer3d.js doesn't hold web/${name} as it is (change that file, then run node scripts/gen-viewer3d.mjs)`);
    process.exit(1);
  }
  js = joined;
}
if (js !== lf(viewer)) writeFileSync(viewer, js);
if (js.includes("</")) throw new Error("web/viewer3d.js must not contain '</' (it is embedded in a <script>)");
// What a standalone page's script does after the viewer's source: each scene in the page (a block of JSON after its
// picture) is shown, once. (Python writes NaN and Infinity, which JSON doesn't have: 1e999 is as little finite, so the
// viewer says of such a scene what it says elsewhere.)
const page = `
for (const data of document.querySelectorAll("script.sb3d-scene")) {
  data.className = "";
  let scene;
  try {
    scene = JSON.parse(data.textContent);
  } catch {
    scene = JSON.parse(data.textContent.replace(/"(?:[^"\\\\]+|\\\\.)*"|NaN|Infinity/g, (m) => m[0] === '"' ? m : "1e999"));
  }
  window.SagebrushViewer3d.mount(data.previousElementSibling, scene);
}
`;
if (page.includes("</")) throw new Error("the page's script must not contain '</'");
const hash = "sha256-" + createHash("sha256").update(js + page).digest("base64");
const out = `"""The 3D viewer (generated from web/viewer3d.js by scripts/gen-viewer3d.mjs; do not edit)."""\n\nVIEWER_JS = ${JSON.stringify(js)}\n\n# a standalone page's script is VIEWER_JS + PAGE_JS, and its hash in the page's policy PAGE_HASH\nPAGE_JS = ${JSON.stringify(page)}\nPAGE_HASH = ${JSON.stringify(hash)}\n`;
const dest = join(root, "lib", "_viewer3d.py");
if (check) {
  if (!existsSync(dest) || lf(dest) !== out) {
    console.error("out of date: lib/_viewer3d.py (run node scripts/gen-viewer3d.mjs)");
    process.exit(1);
  }
} else writeFileSync(dest, out);
