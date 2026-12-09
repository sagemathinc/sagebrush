// The desktop app's pages' Content-Security-Policy (app/build-frontend.mjs runs this with Bun on app/dist): for each
// page the app's server answers with (every .html but the approvals window's, signer/, which it never serves), the
// site's page policy for the app (web/csp-policy.mts appPolicy: Tauri's IPC added) with that page's own inline
// scripts' hashes (web/csp.ts scriptHashes, as the site's _headers have them), into page-csp.json, which the app's
// server sends with each page (app/src-tauri/src/lib.rs serve_page); and "*", the policy with no hash, for a page it
// has no entry for (its own 404 page). When the site's build has packaged the output shell, its script's hash too, on
// every page as the site's policies list it (web/csp.ts headersFor's shellHashes): a srcdoc frame keeps its parent
// page's policy as well as its own, so without it the shell never runs in the app's outputs.
//   bun app/page-csp.ts DIR          write DIR/page-csp.json
//   bun app/page-csp.ts --check DIR  exit 1 unless DIR/page-csp.json is exactly that
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { appPolicy } from "../web/csp-policy.mts";
import { scriptHashes } from "../web/csp.ts";

/** The packaged output shell's script hash, as web/build.ts leaves it in web/dist-output-shell (never deployed), else none. */
export function outputShellHashes(file = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "dist-output-shell", "shell-script-hash")): string[] {
  if (!existsSync(file)) return [];
  // (one hash a line: the shell's script, then the math assets' script that a math frame runs, issue #3601)
  const hs = readFileSync(file, "utf8").trim().split("\n");
  for (const h of hs) if (!/^'sha256-[A-Za-z0-9+/]{43}='$/.test(h)) throw new Error(`${file}: not a script hash: ${h}`);
  return hs;
}

/** Each page's policy, by its path in DIR ("index.html", "board/index.html"), and "*". */
export function pagePolicies(dir: string, shellHashes: string[] = outputShellHashes()): Record<string, string> {
  const base = appPolicy();
  const out: Record<string, string> = { "*": base };
  const walk = (rel: string) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (p !== "signer") walk(p); }
      else if (e.name.endsWith(".html")) {
        // (merged and sorted as web/csp.ts headersFor does, so the notebook page's policy is the site's "/" with the IPC)
        const hashes = [...new Set([...scriptHashes(readFileSync(join(dir, p), "utf8")), ...shellHashes])].sort();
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
