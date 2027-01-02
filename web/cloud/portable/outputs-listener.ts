// The frame that notebooks' outputs are drawn in (web/sealed/index.html), on a hostname of its own: a listener that answers with
// that one page and nothing else.  It reads no file, no database and no cookie, and keeps nothing.  Which policy the page
// comes with is web/sealed/host.mjs's to say.
//
// A self-hosted site starts it when its config names the hostname (cli.ts, outputs_url).  For a site that is started in another way,
// by itself:
//   bun web/cloud/portable/outputs-listener.ts --url https://outputs.example.net --site https://math.example.edu --listen 127.0.0.1:8789 [--files https://files.example.net]
import { createHash } from "node:crypto";
import { sealedResponse } from "../../sealed/host.mjs";
import page from "../../sealed/index.html" with { type: "text" };

const html = page as unknown as string;
const script = /<script>([^]*?)<\/script>/.exec(html)?.[1] ?? "";
/** The page's one script, as its policy names it */
export const PAGE_HASH = `'sha256-${createHash("sha256").update(script).digest("base64")}'`;

const isLocal = (h: string) => h === "localhost" || h.endsWith(".localhost") || h === "127.0.0.1" || h === "[::1]";
/** What's wrong with a config's address, if anything: an origin only, and https unless it's a name of this computer's */
export function originProblem(what: string, raw: string): string[] {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return [`${what} isn't a URL`];
  }
  const out: string[] = [];
  if (u.protocol !== "https:" && u.protocol !== "http:") out.push(`${what} must be https:// (or http:// for a local loopback name)`);
  // (any spelling URL normalization makes the same origin is accepted, e.g. https://Host:443; init stores the normalized
  // origin)
  if (u.username || u.password || u.search || u.hash || u.pathname !== "/" || /[?#@]/.test(raw) || !/^[a-z][a-z0-9+.-]*:\/\/[^/]+\/?$/i.test(raw)) out.push(`${what} must be an origin only (scheme, host, port): no credentials, path, query or fragment`);
  if (u.protocol !== "https:" && !isLocal(u.hostname)) out.push(`${what} must be https:// (http:// only for local testing on localhost, *.localhost or loopback): put a TLS proxy in front`);
  return out;
}

/** What's wrong with the outputs' address beside the site's others: its hostname is none of theirs, nor above or below one */
export function outputsProblems(url: string, others: Record<string, string>): string[] {
  const out = originProblem("outputs_url", url);
  if (out.length) return out;
  const h = new URL(url).hostname;
  if (/^[\d.]+$|^\[/.test(h)) return ["outputs_url needs a hostname, not an address"];
  if (h.endsWith(".")) return ["outputs_url: the hostname without a dot at its end"];
  for (const [what, raw] of Object.entries(others)) {
    let o: string;
    try { o = new URL(raw).hostname.replace(/\.$/, ""); } catch { continue; }
    if (h === o) out.push(`outputs_url and ${what} share the hostname ${h}: the outputs need one of their own`);
    else if (h.endsWith(`.${o}`) || o.endsWith(`.${h}`)) out.push(`outputs_url (${h}) and ${what} (${o}): neither may be below the other; take a name beside it, e.g. outputs.example.net`);
  }
  return out;
}

/** HOST:PORT, or null */
export function listenAt(s: string): { hostname: string; port: number } | null {
  const m = /^(\[[0-9a-f:]+\]|[a-z0-9.-]+):(\d{1,5})$/i.exec(s);
  return m && Number(m[2]) < 65536 ? { hostname: m[1].replace(/^\[|\]$/g, ""), port: Number(m[2]) } : null;
}

/** `url`: the address this listener answers at; `site`: the site whose pages may show the frame.  `scripts` false: outputs'
 * scripts run for nobody. */
export function listenOutputs(o: { hostname: string; port: number; url: string; site: string; scripts?: boolean }) {
  const own = new URL(o.url), ancestors = [new URL(o.site).origin];
  return Bun.serve({
    hostname: o.hostname, port: o.port, maxRequestBodySize: 1024, idleTimeout: 30,
    fetch(req) {
      // (its own name only, as the site's other two listeners: any other Host is never served as an alias)
      if (req.headers.get("host")?.toLowerCase() !== own.host) return new Response("misdirected request", { status: 421 });
      return sealedResponse(req, { html, hash: PAGE_HASH, ancestors, scripts: o.scripts !== false });
    },
    error: () => new Response(null, { status: 500 }),
  });
}

if (import.meta.main) {
  const given: Record<string, string> = {}, a = process.argv.slice(2);
  const die = (why: string): never => { console.error(`outputs-listener: ${why}`); process.exit(2); };
  for (let i = 0; i < a.length; i += 2) {
    const k = /^--(url|site|files|listen)$/.exec(a[i])?.[1];
    if (!k || k in given || !a[i + 1]) die(`${a[i]}: not understood. --url URL --site URL --listen HOST:PORT [--files URL]`);
    given[k!] = a[i + 1];
  }
  const { url, site, files, listen } = given, at = listenAt(listen ?? "");
  if (!url || !site || !at) die("--url URL --site URL --listen HOST:PORT [--files URL]");
  const bad = [...originProblem("the site", site), ...outputsProblems(url, { "the site": site, ...(files ? { "the files": files } : {}) })];
  if (bad.length) die(bad.join("; "));
  const s = listenOutputs({ ...at!, url, site });
  console.log(`Outputs' frame at ${new URL(url).origin} (listening on ${s.hostname}:${s.port}), for ${new URL(site).origin}.`);
}
