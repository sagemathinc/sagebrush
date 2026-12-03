// The desktop app's pages' Content-Security-Policy (app/build-frontend.mjs runs this with Bun on app/dist): for each
// page the app's server answers with (every .html but the approvals window's, signer/, which it never serves), the
// site's page policy for the app (web/csp-policy.mts appPolicy: Tauri's IPC added) with that page's own inline
// scripts' hashes (web/csp.ts scriptHashes, as the site's _headers have them), into page-csp.json, which the app's
// server sends with each page (app/src-tauri/src/lib.rs serve_page); and "*", the policy with no hash, for a page it
// has no entry for (its own 404 page).
//   bun app/page-csp.ts DIR          write DIR/page-csp.json
//   bun app/page-csp.ts --check DIR  exit 1 unless DIR/page-csp.json is exactly that
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appPolicy } from "../web/csp-policy.mts";
import { scriptHashes } from "../web/csp.ts";

/** Each page's policy, by its path in DIR ("index.html", "board/index.html"), and "*". */
export function pagePolicies(dir: string): Record<string, string> {
  const base = appPolicy();
  const out: Record<string, string> = { "*": base };
  const walk = (rel: string) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (p !== "signer") walk(p); }
      else if (e.name.endsWith(".html")) {
        const hashes = scriptHashes(readFileSync(join(dir, p), "utf8")).sort();
        out[p] = hashes.length ? base.replace("script-src 'self' 'wasm-unsafe-eval'", ["script-src 'self' 'wasm-unsafe-eval'", ...hashes].join(" ")) : base;
      }
    }
  };
  walk("");
  return out;
}

if (import.meta.main) {
  const check = process.argv[2] === "--check";
  const dir = process.argv[check ? 3 : 2];
  if (!dir) throw new Error("usage: bun app/page-csp.ts [--check] DIR");
  const want = JSON.stringify(pagePolicies(dir), null, 1) + "\n";
  const file = join(dir, "page-csp.json");
  if (!check) {
    writeFileSync(file, want);
    console.log(`app pages' policies: ${Object.keys(JSON.parse(want)).length - 1} pages`);
  } else if (!existsSync(file) || readFileSync(file, "utf8") !== want) {
    console.error(`${file}: not the pages' policies (bun app/page-csp.ts ${dir} writes them)`);
    process.exit(1);
  }
}
