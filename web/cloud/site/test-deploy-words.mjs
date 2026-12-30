// ci: web-sync.12 order=11 runner=bun
// The words that a PROD deploy looks for in a release's Workers (web/cloud/deploy/prod.mjs: do the site and the files host
// know the states of shares, and when a private link closes; does the site say so) stand in both production entries as they
// are built, minified and not.  Red here: a query is written another way than prod.mjs has it, and the words there have to
// be changed with it.
//
//   bun web/cloud/site/test-deploy-words.mjs     (after the site build: src/build-id.ts exists)
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { KNOWS_LINKS, KNOWS_STATES, SAYS_HELD, SAYS_LINKS } from "../deploy/prod.mjs";

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0, count = 0;
const ok = (cond, what) => { count++; if (!cond) (failures++, console.log("FAIL", what)); };
for (const [name, entry, words] of [
  ["the site", join(here, "src/prod.ts"), { KNOWS_STATES, SAYS_HELD, KNOWS_LINKS, SAYS_LINKS }],
  ["the files host", join(here, "../files/src/prod.ts"), { KNOWS_STATES, KNOWS_LINKS }],
]) for (const minify of [false, true]) {
  const r = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", external: ["cloudflare:workers"], minify });
  if (!r.success) throw new Error(`bun build ${entry}: ${r.logs.map(String).join("\n")}`);
  const text = (await Promise.all(r.outputs.map((o) => o.text()))).join("\n");
  for (const [k, w] of Object.entries(words)) ok(typeof w === "string" && w.length > 9 && text.includes(w), `${name}${minify ? ", minified," : ""} has the words of ${k}: ${JSON.stringify(w)}`);
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
