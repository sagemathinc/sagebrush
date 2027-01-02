// The pages' rules as a site sends them, against the artifact's own _headers file: the home page's, the runner's and the
// embeddable board frame's Content-Security-Policy.  The stamp says which version answers; this says its pages came with their rules
// (a _headers file that wasn't taken leaves every page without any, and nothing else shows it).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// (addresses that have a page: web/build.ts writes each one's index.html; /frame/ itself has none)
export const RULE_PAGES = ["/", "/runner/", "/frame/board/"];
const FILE = "prod/output/v0/workers/default/assets/_headers";

/** The policy a _headers text gives `path`: that of the one rule that matches it (an exact path, or one that ends in *).
 * A subset of what Cloudflare reads: it also joins the values of several matching rules, and "! Name" takes an earlier one
 * away.  web/csp.ts writes one policy for a page and no such line, so two policies for a page, whatever "! Name" says, are
 * null here: refused before the site is asked, never guessed. */
export function policyFor(text, path) {
  const found = [];
  let at = null;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) at = line.trim();
    else if (at !== null && (at.endsWith("*") ? path.startsWith(at.slice(0, -1)) : path === at)) {
      const m = /^\s+content-security-policy:\s*(.*?)\s*$/i.exec(line);
      if (m) found.push(m[1]);
    }
  }
  return found.length === 1 && found[0] ? found[0] : null;
}

/** {ok, rules: [[page, policy], ...]} from the artifact, its file exactly the one the MANIFEST lists; else {ok: false, reason}. */
export function artifactRules(dir) {
  let text, entry;
  try {
    const bytes = readFileSync(join(dir, FILE));
    entry = JSON.parse(readFileSync(join(dir, "MANIFEST.json"), "utf8")).files?.[FILE];
    if (!entry || entry.size !== bytes.length || entry.sha256 !== createHash("sha256").update(bytes).digest("hex")) return { ok: false, reason: "_headers isn't the one the artifact's MANIFEST lists" };
    text = bytes.toString("utf8");
  } catch (e) { return { ok: false, reason: `the artifact's _headers can't be read: ${String(e?.message ?? e).slice(0, 120)}` }; }
  const rules = RULE_PAGES.map((p) => [p, policyFor(text, p)]), none = rules.filter(([, v]) => v === null).map(([p]) => p);
  if (none.length) return { ok: false, reason: `the artifact's _headers doesn't give ${none.join(" and ")} one policy` };
  return { ok: true, rules };
}

/** What is wrong with the rules `origin` sends now (none: right).  Each page is read whatever the others answer. */
export async function wrongRules(origin, rules, get) {
  const wrong = await Promise.all(rules.map(async ([path, want]) => {
    try {
      const r = await get(origin + path, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
      await r.body?.cancel();
      if (r.status !== 200) return `${path} answered ${r.status}`;
      const got = r.headers.get("content-security-policy");
      return got === want ? null : got === null ? `${path} came without its rules` : `${path} came with other rules than the artifact's: ${got.slice(0, 120)}`;
    } catch (e) { return `${path} can't be read: ${String(e?.message ?? e).slice(0, 120)}`; }
  }));
  return wrong.filter((w) => w !== null);
}
