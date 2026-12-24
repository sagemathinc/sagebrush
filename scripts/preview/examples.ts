// The examples gallery in a preview, as production has it (William, Nov 12: a preview like production): its pages and
// catalog built into web/dist/examples/ (web/build-examples.ts, which the site's build runs for sagebrush.space), and
// their rules added to web/dist/_headers with the site's policies for them (web/csp.ts examplesRules, which production
// gives /examples/), so the publisher finds exactly one policy for each of their pages. Run by scripts/preview/publish.mjs
// after web/build.ts, under the same build wrapper; it writes only under web/dist.
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildExamplesInto } from "../../web/build-examples";
import { EXAMPLES_NOSNIFF, examplesRules } from "../../web/csp.ts";
import { frameOptions } from "../../web/csp-policy.mts";

// (the output directory: web/dist, or the one given, for the preview test)
const dist = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "dist");
const urls = await buildExamplesInto(dist);
if (!urls.length) throw new Error("preview examples: the corpus gave no examples");
if (/^\/examples\//m.test(readFileSync(join(dist, "_headers"), "utf8"))) throw new Error("preview examples: _headers already has an /examples/ rule");
const rules = examplesRules(dist).map(([p, csp]) => `${p}\n  Content-Security-Policy: ${csp}${frameOptions(csp) ? `\n  X-Frame-Options: ${frameOptions(csp)}` : ""}${EXAMPLES_NOSNIFF}\n`);
appendFileSync(join(dist, "_headers"), `# the examples gallery (scripts/preview/examples.ts): the site's policies, as production gives them\n${rules.join("")}`);
console.log(`preview examples: ${urls.length} pages`);
