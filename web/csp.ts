// The _headers of the site (web/site/public) and of web/dist (web/serve.py):
// web/_headers, then every HTML page's Content-Security-Policy
// (web/csp-policy.mts).  Run by web/build.ts and web/demo/jfm/build.sh after
// they write pages, or `bun web/csp.ts`.  The pages under one top-level
// directory share a rule (/board/*) allowing all their inline scripts by
// hash; rules never overlap (two matching rules would be two policies, both
// enforced).  The runner's pages (web/runner, and its copies in the engines
// under engine/) get the runner's policy; the examples gallery's, which have
// no scripts, a rule for each place (examplesRules).  Fails if a page is left without a
// policy that allows its own scripts.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { hasSite, siteDir } from "./site-dir.mts";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { agentsPagePolicy, examplesDocumentPolicy, examplesFilePolicy, examplesPolicy, fallbackPolicy, frameOptions, framePolicy, ghPolicy, inlineScripts, machinePagePolicy, pagePolicy, runnerPolicy, shellWorkerPolicy, spacePolicy, pageFramePolicy } from "./csp-policy.mts";
import { FILES_RUNNER_SCRIPT } from "./notebook/files-runner.js";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function pages(dir: string, rel = ""): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...pages(dir, p));
    else if (e.name.endsWith(".html")) out.push(p);
  }
  return out;
}

// The hashes of a page's inline scripts (data blocks, such as JSON-LD, never run).
export function scriptHashes(html: string): string[] {
  return inlineScripts(html).map((s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`);
}

// (the runner's files-mode frame's one script: a frame's policy allows it, files-runner.js)
const runnerScriptHash = `'sha256-${createHash("sha256").update(FILES_RUNNER_SCRIPT).digest("base64")}'`;

// The packaged output shell's script (web/output-shell/build.mts): a srcdoc frame keeps its parent page's policy as
// well as its own, so a page that shows outputs in it lists the shell's hash, or the shell never runs there. web/build.ts
// passes it, and keeps it in web/dist-output-shell (never deployed) for a later `bun web/csp.ts`.
export const SHELL_HASH_FILE = "shell-script-hash";
function builtShellHashes(): string[] {
  const p = join(here, "dist-output-shell", SHELL_HASH_FILE);
  if (!existsSync(p)) throw new Error(`csp: no ${p}: build first (web/build.ts), so the pages' policies list the output shell's script`);
  // (one hash a line: the shell's script, then the math assets' script, issue #3601)
  return readFileSync(p, "utf8").trim().split("\n");
}

// The URLs a page is served at.
const urls = (p: string) => (p === "index.html" ? ["/", "/index.html"] : p.endsWith("/index.html") ? ["/" + p.slice(0, -10), "/" + p] : ["/" + p, "/" + p.slice(0, -5)]);
// (Cloudflare's matching: a splat, *, is any characters, none too; a placeholder, :name, one or more but '/')
export const matches = (pattern: string, url: string) =>
  new RegExp("^" + pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/:[A-Za-z]\w*/g, "[^/]+")).join(".*") + "$").test(url);

// The examples gallery's rules (web/build-examples.ts; web/csp-policy.mts examplesPolicy): every page sandboxed but a
// LaTeX document's own, /examples/latex/<slug>/, which frames its rendered document (preview.html, which the host also
// serves as preview) and so has examplesDocumentPolicy. One rule a place, none overlapping; the catalog and a LaTeX
// document's files.json and ZIP, which no page's rule reaches, examplesFilePolicy (a notebook's or board's are under
// its kind's splat). Also the preview's (scripts/preview/examples.ts).
export function examplesRules(dir: string): [string, string][] {
  if (!existsSync(join(dir, "examples"))) return [];
  const sandboxed = examplesPolicy(), document = examplesDocumentPolicy(), file = examplesFilePolicy();
  const rules: [string, string][] = [["/examples/", sandboxed], ["/examples/index.html", sandboxed], ["/examples/index.json", file]];
  for (const sub of [...new Set(pages(join(dir, "examples")).filter((p) => p.includes("/")).map((p) => p.slice(0, p.indexOf("/"))))].sort()) {
    if (sub !== "latex") rules.push([`/examples/${sub}/*`, sandboxed]);
    else
      for (const [p, csp] of [["", sandboxed], ["index.html", sandboxed], [":slug/", document], [":slug/index.html", document], [":slug/preview.html", sandboxed], [":slug/preview", sandboxed], [":slug/files.json", file], [":slug/:name.zip", file]])
        rules.push([`/examples/latex/${p}`, csp]);
  }
  return rules;
}
// (and nosniff in each of the gallery's rules itself, not only through /*: the site-wide value detached first, as
// Cloudflare adds every matching rule's headers and two would be joined into one)
export const EXAMPLES_NOSNIFF = "\n  ! X-Content-Type-Options\n  X-Content-Type-Options: nosniff";

// (shellHashes: listed in every policy but the runner's, whose pages show no outputs)
export function headersFor(dir: string, shellHashes: string[] = []): string {
  const groups = new Map<string, { patterns: string[]; hashes: Set<string>; files: string[] }>();
  for (const p of pages(dir)) {
    const top = p.includes("/") ? p.slice(0, p.indexOf("/")) : p;
    if (top === "examples") continue;
    const patterns = p.includes("/") ? [`/${top}/*`] : urls(p);
    const g = groups.get(top) ?? { patterns, hashes: new Set(), files: [] };
    for (const h of scriptHashes(readFileSync(join(dir, p), "utf8"))) g.hashes.add(h);
    g.files.push(p);
    groups.set(top, g);
  }
  const rules: [string, string][] = [];
  // (the site's folder: its first page is the Agents page, and the notebook page is /notebook (web/build.ts SITE_MOVED))
  const site = existsSync(join(dir, "notebook.html"));
  const gallery = examplesRules(dir);
  for (const g of [...groups.values()].sort((a, b) => a.patterns[0].localeCompare(b.patterns[0]))) {
    // (the gallery's, in their place by path)
    if (gallery.length && g.patterns[0].localeCompare(gallery[0][0]) > 0) rules.push(...gallery.splice(0));
    const runner = g.patterns[0] === "/runner/*" || g.patterns[0] === "/engine/*" || g.patterns[0] === "/fallback/*";
    const hashes = [...new Set([...g.hashes, ...(runner ? [] : shellHashes)])].sort();
    for (const pattern of g.patterns) rules.push([pattern, (g.patterns[0] === "/fallback/*" ? fallbackPolicy : runner ? runnerPolicy : g.patterns[0] === "/page-frame/*" ? pageFramePolicy : g.patterns[0] === "/frame/*" ? (h: string[]) => framePolicy(h, runnerScriptHash) : site && g.patterns[0] === "/" ? agentsPagePolicy : g.patterns[0] === "/agents/*" ? agentsPagePolicy : g.patterns[0] === "/space/*" ? spacePolicy : g.patterns[0] === (site ? "/notebook.html" : "/") ? machinePagePolicy : pagePolicy)(hashes)]);
  }
  rules.push(...gallery);
  // every page: exactly one policy, allowing each of its scripts
  for (const p of pages(dir)) {
    const need = scriptHashes(readFileSync(join(dir, p), "utf8"));
    for (const u of urls(p)) {
      const hit = rules.filter(([pattern]) => matches(pattern, u));
      if (hit.length !== 1) throw new Error(`csp: ${u} matches ${hit.length} policies`);
      // (the frame of a person's .html file: any inline script, its own among them; a hash beside that would undo it)
      if (hit[0][1] === pageFramePolicy()) continue;
      for (const h of need) if (!hit[0][1].includes(h)) throw new Error(`csp: ${u}'s policy does not allow its script ${h}`);
    }
  }
  // (the runner's page and the frame's exactly as built: no-transform keeps
  // Cloudflare from adding its analytics script to them, which the runner's
  // policy would refuse anyway, and which a frame in others' pages shouldn't
  // have; the frame may be embedded by any page, even a cross-origin isolated
  // one: CORP)
  // (a GitHub page, /gh/...: the /s/ page, with GitHub's three hosts to fetch from, csp-policy.mts ghPolicy; where the
  // site's Worker serves it, web/site/src/preview.ts handleGhPage gives it the same)
  const share = rules.find(([p]) => p === "/s/*");
  if (share) rules.push(["/gh/*", ghPolicy(share[1])]);
  // the shell worker's script: a worker's policy is its own response's (plan-bash-shell r3 §6)
  if (existsSync(join(dir, "shell", "worker-boot.js"))) rules.push(["/shell/worker-boot.js", shellWorkerPolicy()]);
  // (and the runner's page is embedded by a cross-origin isolated page as an opaque origin, so cross-origin to it:
  // Firefox loads it only with CORP, Chromium without; the engine's runner pages have theirs from web/_headers' /engine/*)
  // (a person's .html file in a process of its own: a script in it without an end would hold a notebook's frame and a board's)
  const extra = (pattern: string) => (pattern.startsWith("/examples/") ? EXAMPLES_NOSNIFF : "") + (pattern === "/runner/*" || pattern === "/frame/*" || pattern === "/page-frame/*" || pattern === "/fallback/*" ? "\n  Cache-Control: public, max-age=0, must-revalidate, no-transform" : "") + (pattern === "/frame/*" || pattern === "/page-frame/*" || pattern === "/runner/*" || pattern === "/fallback/*" ? "\n  Cross-Origin-Resource-Policy: cross-origin" : "") + (pattern === "/page-frame/*" ? "\n  X-DNS-Prefetch-Control: off\n  Referrer-Policy: no-referrer\n  Document-Isolation-Policy: isolate-and-require-corp" : "");
  // web/_headers, but a rule for a path a policy is written for goes into
  // that one rule: Cloudflare keeps only the last rule given for a path, so
  // the first's headers would be lost (HDR-A75-1); a path given twice is refused
  const own = new Map<string, string[]>();
  const base: string[] = [];
  let into: string[] | null = null;
  for (const line of readFileSync(join(here, "_headers"), "utf8").trimEnd().split("\n")) {
    if (line && !/^\s|^#/.test(line)) {
      into = rules.some(([p]) => p === line) ? (own.get(line) ?? own.set(line, []).get(line)!) : null;
      if (into) continue;
    } else if (into && /^\s/.test(line)) {
      into.push(line);
      continue;
    } else into = null;
    base.push(line);
  }
  // (each rule its policy's X-Frame-Options, for browsers without frame-ancestors: in the rule, never in /*,
  // as Cloudflare adds every matching rule's headers and the embeddable frame must have none)
  const xfo = (csp: string) => (frameOptions(csp) ? `\n  X-Frame-Options: ${frameOptions(csp)}` : "");
  const text = `${base.join("\n")}\n# every page's Content-Security-Policy (written by web/csp.ts)\n${rules.map(([pattern, csp]) => `${pattern}\n${(own.get(pattern) ?? []).map((l) => l + "\n").join("")}  Content-Security-Policy: ${csp}${xfo(csp)}${extra(pattern)}`).join("\n")}\n`;
  const paths = text.split("\n").filter((l) => l && !/^\s|^#/.test(l));
  const twice = paths.filter((p, i) => paths.indexOf(p) !== i);
  if (twice.length) throw new Error(`csp: _headers gives ${twice.join(", ")} more than one rule`);
  return text;
}

export function writeHeaders(shellHashes: string[] = builtShellHashes(), dirs?: string[]) {
  if (!shellHashes.length || shellHashes.some((h) => !/^'sha256-[A-Za-z0-9+/]{43}='$/.test(h))) throw new Error(`csp: not the output shell's script hash: ${shellHashes.join(" ")}`);
  // (web/site's only when it is here: web/site-dir.mts; or the dirs web/build.ts gives, its out dir's)
  for (const dir of dirs ?? [...(hasSite ? [join(siteDir, "public")] : []), join(here, "dist")]) if (existsSync(dir)) writeFileSync(join(dir, "_headers"), headersFor(dir, shellHashes));
}

if (import.meta.main) writeHeaders();
