// The optional renderer's notices, for the package's notices file (scripts/third-party-notices.mjs).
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
