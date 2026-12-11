// The per-project CoCalc entry's site (plan v3.24 §0, §5, S5): `https://p-<k>.sagebrushusercontent.com/` (DEV and
// staging: `.sagebrushusercontent.dev`), one origin per CoCalc project, serving the notebook page and nothing else. Made from the built site (web/dist, after
// `bun web/build.ts`) into web/dist-cocalc, which the p-* Worker route serves with this directory's _headers (the
// single source of its headers):
//   - every page the site has besides the notebook page and its code runner is left out (the agents page, shared
//     collections, GitHub pages, the 3D view, boards and their embeddable frames, the atlas): on this origin a page
//     sits inside the page token's trust boundary, and an embeddable one would let another site frame it. Every other
//     file served is of a kind no browser runs script in as a page (SERVED: scripts, data, fonts, PNG, text, with
//     nosniff); any other built file (a page, SVG, XML, or a kind not seen before) stops the build, so a new one is
//     never served here unseen, with no policy (the /* rule carries none);
//   - the notebook page's policy: script-src only 'self', 'wasm-unsafe-eval' and the page's own script hashes (never
//     'unsafe-inline', an eval or another site), worker-src exactly 'self' blob: (the kernel's page Web Worker),
//     object-src and base-uri exactly 'none' (each of these three added when missing), and the page sends no Referer
//     (Referrer-Policy: no-referrer; B v4.4 §4.5, §6.6); anything else refused; no Service-Worker-Allowed anywhere;
//   - the notebook page may be framed by no site at all (`frame-ancestors 'none'`, X-Frame-Options DENY: plan §5,
//     clickjacking); the runner keeps `'self'`, as the notebook page frames it;
//   - the page policy's connect-src also admits wss: (the project host's socket: Chromium doesn't count it under
//     https:); its img-src (https:) already admits CoCalc's /blobs/ pictures (plan §5 CSP). The rest of the site's
//     headers are kept as they are: cross-origin isolation (COOP same-origin, COEP require-corp, so Stop and input()
//     work), nosniff;
//   - the service worker's own copy of the notebook page's response (web/sw.js DIGESTS "./": its SHA-256, size and
//     headers, which it serves a kept copy with) is made the entry's, so a kept page is this page, with these headers;
//   - the notebook page says it is the entry (`<meta name="sagebrush-entry" content="cocalc">`, no script, so no
//     hash changes): the page reads it to show the trust bar and CoCalc's pictures.
// The entry is made in a new directory beside OUT and put in its place only once whole, so a refused build leaves the
// last one as it was; OUT may be neither DIST nor inside it, nor hold it, as the file system resolves them (symbolic
// links followed).
//   bun web/cocalc-entry.mts [DIST [OUT]]      (default web/dist, web/dist-cocalc)
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The site's top-level directories that serve pages other than the notebook's: never on the entry. */
export const LEFT_OUT = ["agents", "s", "gh", "space", "frame", "embed", "board", "atlas", "badge"];
/** The pages the entry serves: the notebook page and its code runner (the site's and each engine's). */
export const PAGES = [/^index\.html$/, /^runner\/index\.html$/, /^engine\/[0-9a-f]{20}\/runner\/index\.html$/];
/** The other files the entry serves, by kind: none is a page a browser runs script in (served with its type and
 * nosniff). A built file that is neither this nor one of PAGES (nor _headers) stops the build. */
export const SERVED = /\.(?:js|mjs|json|wasm|css|woff2|png|tzif|bin|md|txt|webmanifest)$/;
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
  for (const p of ["/", "/index.html"]) {
    const n = rules.filter((r) => r.path === p).length;
    if (n !== 1) throw new Error(`_headers: not one rule for the notebook page's ${p} (${n})`);
  }
  for (const r of rules) {
    if (leftOut(r.path)) continue;
    let headers = r.headers;
    if (r.path === "/" || r.path === "/index.html") {
      const csp = headers.filter((h) => /^\s+Content-Security-Policy:/i.test(h));
      if (csp.length !== 1) throw new Error(`_headers ${r.path}: not one policy`);
      // (header names in any case, as HTTP reads them; each directive by its name, its sources exactly as required:
      // framing exactly 'self', connect-src once)
      const dirs = csp[0].replace(/^\s+Content-Security-Policy:\s*/i, "").split(";").map((d) => d.trim()).filter(Boolean);
      const name = (d: string) => d.split(/\s+/)[0].toLowerCase();
      const named = (n: string) => dirs.filter((d) => name(d) === n);
      if (named("frame-ancestors").length !== 1 || named("frame-ancestors")[0] !== "frame-ancestors 'self'") throw new Error(`_headers ${r.path}: framing not exactly frame-ancestors 'self'`);
      if (named("connect-src").length !== 1) throw new Error(`_headers ${r.path}: not one connect-src`);
      if (headers.filter((h) => /^\s+X-Frame-Options:/i.test(h)).length !== 1 || !headers.some((h) => /^\s+X-Frame-Options: SAMEORIGIN$/i.test(h))) throw new Error(`_headers ${r.path}: not one X-Frame-Options: SAMEORIGIN`);
      // (B v4.4 §6.6, §4.5: scripts only this site's and the page's own by hash, 'wasm-unsafe-eval' for the engine, never
      // 'unsafe-inline', an eval or another site; workers exactly 'self' and blob: (the kernel's page Web Worker), no
      // plugins and no <base> (object-src and base-uri 'none'), each added when the site's policy has none; and no
      // Referer sent from the page)
      const script = named("script-src");
      if (script.length !== 1 || script[0].split(/\s+/).slice(1).some((src) => !/^(?:'self'|'wasm-unsafe-eval'|'sha256-[A-Za-z0-9+/]+={0,2}')$/.test(src))) throw new Error(`_headers ${r.path}: script-src isn't only 'self', 'wasm-unsafe-eval' and hashes: ${script.join("; ")}`);
      const missing = [];
      for (const want of ["worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'"]) {
        const have = named(name(want));
        if (have.length > 1 || (have.length && have[0] !== want)) throw new Error(`_headers ${r.path}: ${name(want)} isn't exactly ${want.slice(name(want).length + 1)}: ${have.join("; ")}`);
        if (!have.length) missing.push(want);
      }
      const referrer = headers.filter((h) => /^\s+Referrer-Policy:/i.test(h));
      if (referrer.some((h) => !/^\s+Referrer-Policy: no-referrer$/i.test(h))) throw new Error(`_headers ${r.path}: a Referrer-Policy other than no-referrer`);
      const policy = dirs.flatMap((d) => {
        if (name(d) === "frame-ancestors") return ["frame-ancestors 'none'"];
        if (name(d) !== "connect-src") return [d];
        return [d.split(/\s+/).includes("wss:") ? d : `${d} wss:`, ...missing];
      }).join("; ");
      headers = headers.map((h) => (/^\s+Content-Security-Policy:/i.test(h) ? `  Content-Security-Policy: ${policy}` : h.replace(/^\s+X-Frame-Options: SAMEORIGIN$/i, "  X-Frame-Options: DENY")));
      if (!referrer.length) headers = [...headers, "  Referrer-Policy: no-referrer"];
    }
    out.push(...r.lead, r.path, ...headers);
  }
  const text = out.concat(tail).join("\n");
  // (sec2 U1: a project page sets no cookie; the assets binding applies these headers to every answer. Any line naming
  //  one is refused, indented or not: what the binding makes of a malformed one isn't this build's to guess)
  if (/^\s*Set-Cookie\s*:/im.test(text)) throw new Error("_headers: a Set-Cookie on the project entry (sec2 U1)");
  // (no persistence on a project origin, B v4.4 §6.5: the Worker refuses a service worker's script, and no header may widen
  // a service worker's scope)
  if (/^\s*Service-Worker-Allowed\s*:/im.test(text)) throw new Error("_headers: a Service-Worker-Allowed on the project entry");
  return text;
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
  const get = (name: string) => rule?.headers.map((h) => new RegExp(`^\\s+${name}: (.*)$`, "i").exec(h)?.[1]).find((v) => v !== undefined);
  const csp = get("Content-Security-Policy"), xfo = get("X-Frame-Options");
  if (!csp || !xfo) throw new Error("_headers: no policy for /");
  digests["./"] = { ...rec, sha256: createHash("sha256").update(page).digest("hex"), size: page.length, headers: { ...rec.headers, "Content-Security-Policy": csp, "X-Frame-Options": xfo } };
  return sw.slice(0, at + 16) + JSON.stringify(digests) + sw.slice(end);
}

function files(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((e) => {
    const p = join(dir, e);
    return statSync(p).isDirectory() ? files(p, base) : [relative(base, p).split(sep).join("/")];
  });
}
const pages = (dir: string) => files(dir).filter((p) => PAGES.some((re) => re.test(p)));
const inside = (a: string, b: string) => a === b || a.startsWith(b + sep);
// (a path as the file system resolves it, symbolic links followed; for one not there yet, its nearest existing parent's)
const real = (p: string): string => (existsSync(p) ? realpathSync(p) : join(real(dirname(p)), basename(p)));

/** web/dist-cocalc from web/dist. */
export function buildEntry(dist: string, out: string) {
  if (!existsSync(join(dist, "index.html")) || !existsSync(join(dist, "_headers"))) throw new Error(`${dist}: not a built site (run bun web/build.ts)`);
  const src = real(resolve(dist)), dst = real(resolve(out));
  if (inside(dst, src) || inside(src, dst)) throw new Error(`the entry's directory (${dst}) may be neither the site's (${src}) nor inside it, nor hold it`);
  // (made in a new directory beside OUT, then put in its place: a refused build never touches the last good one, and
  // nothing already there, the site included, is ever taken for the half-made one)
  const tmp = mkdtempSync(`${dst}.building-`);
  try {
    cpSync(src, tmp, { recursive: true, filter: (f) => { const r = relative(src, f); return r === "" || !LEFT_OUT.includes(r.split(sep)[0]); } });
    const stray = files(tmp).filter((p) => p !== "_headers" && !SERVED.test(p) && !PAGES.some((re) => re.test(p)));
    if (stray.length) throw new Error(`files the entry doesn't know (add their directory to LEFT_OUT, them to PAGES if the notebook page needs them, or their kind to SERVED if no browser runs script in it as a page): ${stray.join(", ")}`);
    const page = Buffer.from(entryPage(readFileSync(join(tmp, "index.html"), "utf8")));
    const headers = entryHeaders(readFileSync(join(tmp, "_headers"), "utf8"));
    writeFileSync(join(tmp, "index.html"), page);
    writeFileSync(join(tmp, "_headers"), headers);
    writeFileSync(join(tmp, "sw.js"), entryServiceWorker(readFileSync(join(tmp, "sw.js"), "utf8"), page, headers));
    rmSync(dst, { recursive: true, force: true });
    renameSync(tmp, dst);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const here = dirname(fileURLToPath(import.meta.url));
  const dist = process.argv[2] ?? join(here, "dist"), out = process.argv[3] ?? join(here, "dist-cocalc");
  buildEntry(dist, out);
  console.log(`the CoCalc entry: ${out} (${pages(out).length} pages)`);
}
