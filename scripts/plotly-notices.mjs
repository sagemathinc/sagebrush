// The optional renderer's notices stay with its package and self-hosted asset.
// The browser worker's startup metadata must not embed the lazy vendor payload.
import { readFileSync } from "node:fs";
import { join } from "node:path";
// (with plotly.py's section: lib/plotly, the Python facade, is a lazy module too)
export function plotlyNotice(root) {
  const notice = readFileSync(join(root, "NOTICE.md"), "utf8");
  const section = (heading) => {
    const start = notice.indexOf("\n### " + heading);
    if (start < 0) throw new Error("NOTICE.md has no " + heading + " section");
    const end = notice.indexOf("\n#", start + 5);
    return notice.slice(start + 1, end < 0 ? undefined : end).trim();
  };
  return section("plotly.py") + "\n\n" + section("Plotly.js") + "\n\n" + readFileSync(join(root, "web/vendor/plotly/THIRD-PARTY-NOTICES.txt"), "utf8");
}
export function withoutPlotlyNotice(text, root) {
  // Match the canonical generator's whitespace normalization exactly.
  const block = plotlyNotice(root).replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trimEnd();
  if (text.split(block).length !== 2) throw new Error("Generated package notices must contain the exact Plotly block once");
  return text.replace(block, "");
}
