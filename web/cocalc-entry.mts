// The per-project CoCalc entry's site (plan v3.24 §0, §5, S5): `https://p-<k>.cocalc.sagebrush.space/`, one origin
// per CoCalc project, serving the notebook page and nothing else. Made from the built site (web/dist, after
// `bun web/build.ts`) into web/dist-cocalc, which the p-* Worker route serves with this directory's _headers (the
// single source of its headers):
//   - every page the site has besides the notebook page and its code runner is left out (the agents page, shared
//     collections, GitHub pages, the 3D view, boards and their embeddable frames, the atlas): on this origin a page
//     sits inside the page token's trust boundary, and an embeddable one would let another site frame it. A built page
//     this list doesn't know stops the build, so a new page is never served here unseen;
//   - the notebook page may be framed by no site at all (`frame-ancestors 'none'`, X-Frame-Options DENY: plan §5,
//     clickjacking); the runner keeps `'self'`, as the notebook page frames it;
//   - the rest of the site's headers are kept as they are: cross-origin isolation (COOP same-origin, COEP
//     require-corp, so Stop and input() work), nosniff, and the page policy, whose img-src and connect-src (https:)
//     already admit CoCalc's /blobs/ pictures and the project host's sockets (plan §5 CSP);
//   - the service worker's own copy of the notebook page's response (web/sw.js DIGESTS "./": its SHA-256, size and
//     headers, which it serves a kept copy with) is made the entry's, so a kept page is this page, with these headers;
//   - the notebook page says it is the entry (`<meta name="sagebrush-entry" content="cocalc">`, no script, so no
//     hash changes): the page reads it to show the trust bar and CoCalc's pictures.
//   bun web/cocalc-entry.mts [DIST [OUT]]      (default web/dist, web/dist-cocalc)
import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** The site's top-level directories that serve pages other than the notebook's: never on the entry. */
export const LEFT_OUT = ["agents", "s", "gh", "space", "frame", "embed", "board", "atlas", "badge"];
/** The pages the entry serves: the notebook page and its code runner (the site's and each engine's). */
export const PAGES = [/^index\.html$/, /^runner\/index\.html$/, /^engine\/[0-9a-f]{20}\/runner\/index\.html$/];
export const ENTRY_META = '<meta name="sagebrush-entry" content="cocalc">';

type Rule = { lead: string[]; path: string; headers: string[] };
// (the Pages format: comment lines, a path at the start of a line, its headers indented below it)
export function parseHeaders(text: string): { rules: Rule[]; tail: string[] } {
  const rules: Rule[] = [];
  let lead: string[] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("#") || line.trim() === "") lead.push(line);
    else if (/^\s/.test(line)) {
      if (!rules.length) throw new Error(`_headers: a header before any path: ${line}`);
      rules.at(-1)!.headers.push(line);
    } else { rules.push({ lead, path: line.trim(), headers: [] }); lead = []; }
  }
  return { rules, tail: lead };
}
const leftOut = (path: string) => LEFT_OUT.some((d) => path === `/${d}` || path.startsWith(`/${d}/`));

/** The entry's _headers, from the site's: the left-out pages' rules dropped, the notebook page unframeable. */
export function entryHeaders(site: string): string {
  const { rules, tail } = parseHeaders(site);
  const out: string[] = ["# The per-project CoCalc entry's headers (web/cocalc-entry.mts, from the site's: web/_headers, web/csp.ts)"];
  let pages = 0;
  for (const r of rules) {
    if (leftOut(r.path)) continue;
    let headers = r.headers;
    if (r.path === "/" || r.path === "/index.html") {
      const csp = headers.filter((h) => /^\s+Content-Security-Policy:/.test(h));
      if (csp.length !== 1 || (csp[0].match(/frame-ancestors 'self'/g) ?? []).length !== 1) throw new Error(`_headers ${r.path}: not one policy with frame-ancestors 'self'`);
      if (headers.filter((h) => /^\s+X-Frame-Options: SAMEORIGIN$/.test(h)).length !== 1) throw new Error(`_headers ${r.path}: not one X-Frame-Options: SAMEORIGIN`);
      headers = headers.map((h) => h.replace("frame-ancestors 'self'", "frame-ancestors 'none'").replace(/^(\s+X-Frame-Options:) SAMEORIGIN$/, "$1 DENY"));
      pages++;
    }
    out.push(...r.lead, r.path, ...headers);
  }
  if (pages !== 2) throw new Error(`_headers: the notebook page's rules (/ and /index.html) not both there (${pages})`);
  return out.concat(tail).join("\n");
}

/** The notebook page, saying it is the entry. */
export function entryPage(html: string): string {
  if ((html.match(/<head>/g) ?? []).length !== 1) throw new Error("index.html: not one <head>");
  return html.replace("<head>", `<head>\n${ENTRY_META}`);
}

/** The service worker, its record of the notebook page ("./") made the entry's: the page's SHA-256 and size, and the
 * entry's page headers (the policy and X-Frame-Options of _headers' "/" rule), which it serves a kept copy with. */
export function entryServiceWorker(sw: string, page: Uint8Array, headers: string): string {
  const at = sw.indexOf("const DIGESTS = "), end = sw.indexOf(";\n", at);
  if (at < 0 || end < 0 || sw.indexOf("const DIGESTS = ", at + 1) >= 0) throw new Error("sw.js: not one DIGESTS");
  const digests = JSON.parse(sw.slice(at + 16, end));
  const rec = digests["./"];
  if (!rec?.headers?.["Content-Security-Policy"]) throw new Error("sw.js: no record of the notebook page");
  const rule = parseHeaders(headers).rules.find((r) => r.path === "/");
  const get = (name: string) => rule?.headers.map((h) => new RegExp(`^\\s+${name}: (.*)$`).exec(h)?.[1]).find((v) => v !== undefined);
  const csp = get("Content-Security-Policy"), xfo = get("X-Frame-Options");
  if (!csp || !xfo) throw new Error("_headers: no policy for /");
  digests["./"] = { ...rec, sha256: createHash("sha256").update(page).digest("hex"), size: page.length, headers: { ...rec.headers, "Content-Security-Policy": csp, "X-Frame-Options": xfo } };
  return sw.slice(0, at + 16) + JSON.stringify(digests) + sw.slice(end);
}

function htmlFiles(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((e) => {
    const p = join(dir, e);
    return statSync(p).isDirectory() ? htmlFiles(p, base) : e.endsWith(".html") ? [relative(base, p)] : [];
  });
}

/** web/dist-cocalc from web/dist. */
export function buildEntry(dist: string, out: string) {
  if (!existsSync(join(dist, "index.html")) || !existsSync(join(dist, "_headers"))) throw new Error(`${dist}: not a built site (run bun web/build.ts)`);
  rmSync(out, { recursive: true, force: true });
  cpSync(dist, out, { recursive: true, filter: (src) => { const r = relative(dist, src); return r === "" || !LEFT_OUT.includes(r.split(/[\\/]/)[0]); } });
  const stray = htmlFiles(out).filter((p) => !PAGES.some((re) => re.test(p.split("\\").join("/"))));
  if (stray.length) throw new Error(`pages the entry doesn't know (add them to LEFT_OUT, or to PAGES if the notebook page needs them): ${stray.join(", ")}`);
  const page = Buffer.from(entryPage(readFileSync(join(out, "index.html"), "utf8")));
  const headers = entryHeaders(readFileSync(join(out, "_headers"), "utf8"));
  writeFileSync(join(out, "index.html"), page);
  writeFileSync(join(out, "_headers"), headers);
  writeFileSync(join(out, "sw.js"), entryServiceWorker(readFileSync(join(out, "sw.js"), "utf8"), page, headers));
}

if (import.meta.main) {
  const here = dirname(fileURLToPath(import.meta.url));
  const dist = process.argv[2] ?? join(here, "dist"), out = process.argv[3] ?? join(here, "dist-cocalc");
  buildEntry(dist, out);
  console.log(`the CoCalc entry: ${out} (${htmlFiles(out).length} pages)`);
}
