// The isolated output renderer's two forms (OUT-ISO plan r3, phase 1), built from one
// script (web/output-shell/shell.js):
// - hosted: dist/output-shell/index.html, served from its own cookie-free site with
//   outputShellPolicy() as its response header (web/csp.ts); its URL per environment
//   is pinned in web/output-shell/sites.mts, empty until that site exists;
// - packaged: the same page as a srcdoc (local server, desktop app, exported files),
//   the policy in a meta tag, the same script hash.  A srcdoc frame also inherits its
//   parent's policy; both apply.
// The script is inlined (no request, no file the frame could be pointed at instead) and
// the policy admits it by its sha-256 alone.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { outputShellPolicy } from "../csp-policy.mts";

const STYLE = `html,body{margin:0;padding:0;background:transparent;color:#111;font:14px/1.45 system-ui,sans-serif;overflow:hidden}
html[data-theme=dark]{color:#e8e8e8}html[data-theme=contrast]{color:#000;background:#fff}
#root{display:flow-root}section.out{overflow-x:auto}pre{margin:0;white-space:pre-wrap;font:13px/1.4 ui-monospace,monospace}
table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:2px 6px}img,svg{max-width:100%}
.math{max-height:30000px;overflow:auto}`;

const hash = (s: string) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;

// (`math`: the math assets' hashes (buildMathAssets), admitted by the shell's policy too, so a math frame's srcdoc (this
//  page with the assets inlined before </head>, notebook.js's mathFrames) runs under the same policy)
export async function buildOutputShell(build: (o: any) => Promise<any>, entry: string, math: { scriptHash: string; styleHash: string } | null = null): Promise<{ hosted: string; srcdoc: string; scriptHash: string; styleHash: string; scriptHashes: string[]; styleHashes: string[] }> {
  const r = await build({ entrypoints: [entry], target: "browser", format: "iife", minify: true, sourcemap: "none" });
  if (!r.success) throw new Error("the output shell didn't build:\n" + r.logs.join("\n"));
  const js = (await r.outputs[0].text()).replace(/<\/script/gi, "<\\/script");
  const scriptHash = hash(js), styleHash = hash(STYLE);
  const scriptHashes = [scriptHash, ...(math ? [math.scriptHash] : [])], styleHashes = [styleHash, ...(math ? [math.styleHash] : [])];
  const page = (meta: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">${meta}<title>output</title><style>${STYLE}</style></head><body><div id="root"></div><script>${js}</script></body></html>`;
  const policy = outputShellPolicy(scriptHashes, styleHashes);
  return {
    hosted: page(""),
    srcdoc: page(`<meta http-equiv="Content-Security-Policy" content="${policy.replace(/"/g, "&quot;")}">`),
    scriptHash,
    styleHash,
    scriptHashes,
    styleHashes,
  };
}

/**
 * Math for the output frame (issue #3601): KaTeX's script and stylesheet, for a frame that shows a remote kernel's math.
 * The page fetches them as text, with these hashes as the fetch's integrity, and inlines them only into such a frame's
 * srcdoc; the shell's policy (and every page's, for the script: a srcdoc frame keeps its parent's policy) admits them
 * by these hashes alone. The stylesheet's fonts are its woff2 files as data: URLs (the shell's font-src), each face
 * one source; the script is KaTeX's own build, unchanged (it sets self.katex).
 */
export function buildMathAssets(katexDir: string): { js: string; css: string; scriptHash: string; styleHash: string; jsIntegrity: string; cssIntegrity: string } {
  const js = readFileSync(join(katexDir, "katex.min.js"), "utf8");
  const css = readFileSync(join(katexDir, "katex.min.css"), "utf8").replace(/src:url\(fonts\/([A-Za-z0-9_-]+)\.woff2\) format\("woff2"\)[^;}]*/g,
    (_, f) => `src:url(data:font/woff2;base64,${readFileSync(join(katexDir, "fonts", f + ".woff2")).toString("base64")}) format("woff2")`);
  if (/url\(fonts\//.test(css) || /<\/(script|style)/i.test(js + css)) throw new Error("output shell math: KaTeX's files aren't in the form expected");
  const b64 = (s: string) => createHash("sha256").update(s).digest("base64");
  return { js, css, scriptHash: `'sha256-${b64(js)}'`, styleHash: `'sha256-${b64(css)}'`, jsIntegrity: `sha256-${b64(js)}`, cssIntegrity: `sha256-${b64(css)}` };
}

/**
 * The packaged page as a bundle's __SB_OUTPUT_SHELL__: each "<script" and "</script" with its "<" as a NUL, so the
 * bundle holding it (the notebook page's, inlined in index.html) never has a script tag in it, which would end its own
 * script early. output-frames.js puts each "<" back (PACKAGED_SHELL): the very page, its script's hash unchanged.
 */
export const packShell = (srcdoc: string): string => srcdoc.replace(/<(\/?script)/gi, "\u0000$1");

/** The hosted shell's files for one environment's site: its page and the response headers the site serves it with. */
export function hostedShellFiles(built: { hosted: string; scriptHashes: string[]; styleHashes: string[] }, ancestors: string[]): Record<string, string> {
  const policy = outputShellPolicy(built.scriptHashes, built.styleHashes, ancestors.length ? ancestors : ["'none'"]);
  return {
    "index.html": built.hosted,
    // (Cloudflare Pages-style headers: the shell page alone; the site serves nothing else, sets no cookie, never redirects)
    "_headers": [
      "/",
      `  Content-Security-Policy: ${policy}`,
      "  Cross-Origin-Embedder-Policy: require-corp",
      "  Cross-Origin-Resource-Policy: cross-origin",
      "  X-Content-Type-Options: nosniff",
      "  Referrer-Policy: no-referrer",
      "  Cache-Control: public, max-age=0, must-revalidate, no-transform",
      "/index.html",
      `  Content-Security-Policy: ${policy}`,
      "  Cross-Origin-Embedder-Policy: require-corp",
      "  Cross-Origin-Resource-Policy: cross-origin",
      "  X-Content-Type-Options: nosniff",
      "  Referrer-Policy: no-referrer",
      "  Cache-Control: public, max-age=0, must-revalidate, no-transform",
      "",
    ].join("\n"),
  };
}
