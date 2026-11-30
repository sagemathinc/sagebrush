// The site's static assets on a self-hosted server: the ASSETS binding, as Cloudflare's asset worker answers it for
// the configuration the site deploys with (html_handling "auto-trailing-slash", not_found_handling "404-page", the
// `_headers` file), so that the self-hosted site and sagebrush.space answer the same requests the same way.  Behaviour
// follows Cloudflare's workers-shared asset worker; test/assets-differential.ts compares every case with Miniflare's.
//
// What exists is the build's asset manifest (its path, sha256, size and content type for each file), as on Cloudflare,
// never a directory listing; and a file is read only through the one confinement check (resolveConfined), so no
// request reaches a path outside the root, a dotfile it doesn't list, or a symlink.  Bodies stream from disk.
import { lstatSync, readFileSync } from "node:fs";
import { resolve, sep } from "node:path";

export interface AssetEntry { sha256: string; size: number; contentType?: string }
/** The build's asset manifest: decoded path ("/docs/index.html") to its entry */
export type AssetManifest = Record<string, AssetEntry>;
export interface AssetsConfig { htmlHandling: "auto-trailing-slash" | "none"; notFoundHandling: "404-page" | "none" }

// ---------------------------------------------------------------- confinement (a reviewer's rules, one resolver)

/**
 * The file a decoded asset path names under `root`, or null.  Refused: a NUL, a backslash, a `%` (a path decoded once
 * that still holds an escape: a second decoding is never done), a `.` or `../..` component, an empty component (`//`, which
 * also covers host-absolute forms), anything not starting with `/`; then the joined path must be the root or lie under
 * root + separator (never a bare string prefix), and no component from the root down may be a symlink.
 */
export function resolveConfined(root: string, decoded: string): string | null {
  if (!decoded.startsWith("/") || /[\0\\%]/.test(decoded)) return null;
  const parts = decoded.slice(1).split("/");
  // (a trailing "/" names a directory, which is never a file here)
  for (const p of parts) if (p === "" || p === "." || p === "../..") return null;
  const base = resolve(root);
  const full = resolve(base, ...parts);
  if (full !== base && !full.startsWith(base + sep)) return null;
  let at = base;
  for (const p of parts) {
    at = at + sep + p;
    try {
      if (lstatSync(at).isSymbolicLink()) return null;
    } catch {
      return null;
    }
  }
  return full;
}

// ---------------------------------------------------------------- the `_headers` file (Cloudflare's format)

type HeaderRule = { set?: Record<string, string>; unset?: string[] };
const URL_REGEX = /^https:\/\/+(?<host>[^/]+)\/?(?<path>.*)/;
const LINE_IS_PATH = /^([^\s]+:\/\/|^\/)/;
const extractPathname = (path = "/") => new URL(`//${path.startsWith("/") ? path : "/" + path}`, "relative://").pathname;

/** Parse `_headers` as Cloudflare does: at most 100 rules and 2,000 characters a line; a header set twice in one rule is
 * joined with ", "; `! Name` unsets; an invalid rule or line is skipped.  The rules in file order, keyed by path. */
export function parseHeaders(input: string): Map<string, HeaderRule> {
  const rules: { path: string; headers: Record<string, string>; unset: string[] }[] = [];
  let rule: { path: string; headers: Record<string, string>; unset: string[] } | undefined;
  let skip = false;
  const valid = (r: typeof rule) => !!r && (Object.keys(r.headers).length > 0 || r.unset.length > 0);
  const lines = input.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] || "").trim();
    if (line.length === 0 || line.startsWith("#") || line.length > 2000) continue;
    if (LINE_IS_PATH.test(line)) {
      skip = false;
      if (rules.length >= 100) break;
      if (rule && valid(rule)) rules.push(rule);
      const host = URL_REGEX.exec(line);
      let path: string | undefined;
      if (host?.groups?.host) path = /.*:\d+$/.test(host.groups.host) ? undefined : `https://${host.groups.host}${extractPathname(host.groups.path)}`;
      else if (line.startsWith("/")) {
        try {
          path = extractPathname(line);
        } catch {
          path = undefined;
        }
      }
      const stars = (path?.match(/\*/g) ?? []).length;
      if (!path || stars > 1 || (stars > 0 && /:splat(?!\w)/.test(path))) {
        rule = undefined;
        skip = true;
        continue;
      }
      rule = { path, headers: {}, unset: [] };
      continue;
    }
    if (skip) continue;
    if (!line.includes(":")) {
      if (rule && line.startsWith("! ")) rule.unset.push(line.replace("! ", ""));
      continue;
    }
    const [rawName, ...rawValue] = line.split(":");
    const name = (rawName || "").trim().toLowerCase();
    const value = rawValue.join(":").trim();
    if (name.includes(" ") || name === "" || value === "" || !rule) continue;
    rule.headers[name] = rule.headers[name] ? `${rule.headers[name]}, ${value}` : value;
  }
  if (rule && valid(rule)) rules.push(rule);
  // (keyed by path, as Cloudflare's configuration is: a later rule for the same path replaces an earlier one)
  const out = new Map<string, HeaderRule>();
  for (const r of rules) {
    const c: HeaderRule = {};
    if (Object.keys(r.headers).length) c.set = r.headers;
    if (r.unset.length) c.unset = r.unset;
    out.delete(r.path);
    out.set(r.path, c);
  }
  return out;
}

const escapeRegex = (s: string) => s.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
function ruleRegExp(rule: string): RegExp {
  let r = rule.split("*").map(escapeRegex).join("(?<splat>.*)");
  for (const m of [...r.matchAll(/(?<=^https:\\\/\\\/[^/]*?):([A-Za-z]\w*)(?=\\)/g)]) r = r.split(m[0]).join(`(?<${m[1]}>[^/.]+)`);
  for (const m of [...r.matchAll(/:([A-Za-z]\w*)/g)]) r = r.split(m[0]).join(`(?<${m[1]}>[^/]+)`);
  return new RegExp("^" + r + "$");
}
const replacer = (s: string, groups: Record<string, string>) => {
  for (const [k, v] of Object.entries(groups)) s = s.replaceAll(`:${k}`, v);
  return s;
};

/** The headers every matching rule adds or removes, applied in file order to `h` (Cloudflare's attachCustomHeaders) */
function applyHeaders(compiled: { crossHost: boolean; re: RegExp; rule: HeaderRule }[], url: URL, h: Headers) {
  const setOnce = new Set<string>();
  for (const { crossHost, re, rule } of compiled) {
    const m = re.exec(crossHost ? `https://${url.hostname}${url.pathname}` : url.pathname);
    if (!m) continue;
    const groups = m.groups ?? {};
    for (const k of rule.unset ?? []) h.delete(k);
    for (const [k, v] of Object.entries(rule.set ?? {})) {
      const value = replacer(v, groups);
      if (setOnce.has(k.toLowerCase())) h.append(k, value);
      else {
        h.set(k, value);
        setOnce.add(k.toLowerCase());
      }
    }
  }
}

// ---------------------------------------------------------------- paths, as the asset worker decodes and encodes them

/** Each component decoded once (a malformed escape left as it is, which then exists nowhere), runs of "/" collapsed */
export const decodePath = (p: string) => p.split("/").map((x) => {
  try {
    return decodeURIComponent(x);
  } catch {
    return x;
  }
}).join("/").replace(/\/+/g, "/");
const encodePath = (p: string) => p.split("/").map((x) => encodeURIComponent(x)).join("/");

type Intent = { asset: { eTag: string; status: 200 | 404; path: string } | null; redirect: string | null } | null;

export class PortableAssets {
  private readonly headers: { crossHost: boolean; re: RegExp; rule: HeaderRule }[];
  constructor(
    private readonly root: string,
    private readonly manifest: AssetManifest,
    private readonly config: AssetsConfig = { htmlHandling: "auto-trailing-slash", notFoundHandling: "404-page" },
    headersFile?: string,
  ) {
    let text = "";
    try {
      text = readFileSync(headersFile ?? resolve(root, "_headers"), "utf8");
    } catch {}
    this.headers = [...parseHeaders(text)].flatMap(([path, rule]) => {
      try {
        return [{ crossHost: path.startsWith("https://"), re: ruleRegExp(path), rule }];
      } catch {
        return [];
      }
    });
  }

  /** The manifest's entry for a decoded path, if the file is there under the confinement check; its ETag */
  private exists(p: string): string | null {
    if (p === "/_headers" || p === "/_redirects" || p === "/.assetsignore") return null;
    const e = this.manifest[p];
    if (!e || !resolveConfined(this.root, p)) return null;
    return e.sha256.slice(0, 32);
  }

  private notFound(pathname: string): Intent {
    if (this.config.notFoundHandling !== "404-page") return null;
    let cwd = pathname;
    while (cwd) {
      cwd = cwd.slice(0, cwd.lastIndexOf("/"));
      const eTag = this.exists(`${cwd}/404.html`);
      if (eTag) return { asset: { eTag, status: 404, path: `${cwd}/404.html` }, redirect: null };
    }
    return null;
  }

  /** A redirect to `destination` when it doesn't exist itself but resolves to the same file as `file` */
  private safeRedirect(file: string, destination: string, skip: boolean): Intent {
    if (skip || this.exists(destination)) return null;
    const intent = this.intent(destination, true);
    if (intent?.asset && intent.asset.eTag === this.exists(file)) return { asset: null, redirect: destination };
    return null;
  }

  private intent(pathname: string, skipRedirects = false): Intent {
    if (this.config.htmlHandling === "none") {
      const e = this.exists(pathname);
      return e ? { asset: { eTag: e, status: 200, path: pathname }, redirect: null } : this.notFound(pathname);
    }
    const ok = (eTag: string, path: string): Intent => ({ asset: { eTag, status: 200, path }, redirect: null });
    const exact = this.exists(pathname);
    let r: Intent;
    if (pathname.endsWith("/index")) {
      if (exact) return ok(exact, pathname);
      if ((r = this.safeRedirect(`${pathname}.html`, pathname.slice(0, -5), skipRedirects))) return r;
      if ((r = this.safeRedirect(`${pathname.slice(0, -6)}.html`, pathname.slice(0, -6), skipRedirects))) return r;
    } else if (pathname.endsWith("/index.html")) {
      if ((r = this.safeRedirect(pathname, pathname.slice(0, -10), skipRedirects))) return r;
      if ((r = this.safeRedirect(`${pathname.slice(0, -11)}.html`, pathname.slice(0, -11), skipRedirects))) return r;
    } else if (pathname.endsWith("/")) {
      const e = this.exists(`${pathname}index.html`);
      if (e) return ok(e, `${pathname}index.html`);
      if ((r = this.safeRedirect(`${pathname.slice(0, -1)}.html`, pathname.slice(0, -1), skipRedirects))) return r;
    } else if (pathname.endsWith(".html")) {
      if ((r = this.safeRedirect(pathname, pathname.slice(0, -5), skipRedirects))) return r;
      if ((r = this.safeRedirect(`${pathname.slice(0, -5)}/index.html`, `${pathname.slice(0, -5)}/`, skipRedirects))) return r;
    }
    if (exact) return ok(exact, pathname);
    const html = this.exists(`${pathname}.html`);
    if (html) return ok(html, `${pathname}.html`);
    if ((r = this.safeRedirect(`${pathname}/index.html`, `${pathname}/`, skipRedirects))) return r;
    return this.notFound(pathname);
  }

  /**
   * Whether the asset worker answers this request itself, before the site's Worker runs (Cloudflare's router, for a
   * Worker with assets and no run_worker_first): an asset or an html-handling redirect for it, not counting the 404 page
   */
  canFetch(request: Request): boolean {
    const saved = this.config.notFoundHandling;
    (this.config as { notFoundHandling: string }).notFoundHandling = "none";
    try {
      return this.intent(decodePath(new URL(request.url).pathname)) !== null;
    } finally {
      (this.config as { notFoundHandling: string }).notFoundHandling = saved;
    }
  }

  /** The ASSETS binding's fetch */
  async fetch(input: Request | URL | string): Promise<Response> {
    const request = input instanceof Request ? input : new Request(input);
    const url = new URL(request.url);
    const decoded = decodePath(url.pathname);
    const intent = this.intent(decoded);
    let response: Response;
    if (!intent) response = new Response(null, { status: 404, statusText: "Not Found" });
    else if (!["GET", "HEAD"].includes(request.method.toUpperCase())) response = new Response(null, { status: 405, statusText: "Method Not Allowed" });
    else {
      const destination = encodePath(intent.redirect ?? decoded);
      if ((destination !== url.pathname && intent.asset) || intent.redirect !== null) {
        response = new Response(null, { status: 307, statusText: "Temporary Redirect", headers: { Location: destination + url.search } });
      } else {
        const asset = intent.asset!;
        const entry = this.manifest[asset.path];
        const file = resolveConfined(this.root, asset.path);
        if (!entry || !file) response = new Response(null, { status: 404, statusText: "Not Found" });
        else {
          const h = new Headers({ ETag: `"${asset.eTag}"` });
          if (entry.contentType !== undefined) h.append("Content-Type", entry.contentType);
          if (!request.headers.has("Authorization") && !request.headers.has("Range")) h.append("Cache-Control", "public, max-age=0, must-revalidate");
          const inm = request.headers.get("If-None-Match") || "";
          if (inm === `"${asset.eTag}"` || inm === `W/"${asset.eTag}"`) response = new Response(null, { status: 304, statusText: "Not Modified", headers: h });
          else response = new Response(request.method.toUpperCase() === "HEAD" ? null : Bun.file(file).stream(), { status: asset.status, statusText: asset.status === 404 ? "Not Found" : "OK", headers: h });
        }
      }
    }
    applyHeaders(this.headers, url, response.headers);
    return response;
  }
}
