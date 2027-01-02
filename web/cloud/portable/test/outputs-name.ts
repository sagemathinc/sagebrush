// The outputs' own hostname (web/cloud/portable/outputs-listener.ts, and the config's outputs_url): off unless it's set; which
// names are taken and which refused; and what the listener answers: the frame's page with its policy, a bare 404 for
// anything else, nothing at all under another name, and no cookie.
//   bun web/cloud/portable/test/outputs-name.ts <run-dir>
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { originProblems, type SiteConfig } from "../cli.ts";
import { listenOutputs, outputsProblems, PAGE_HASH } from "../outputs-listener.ts";
import { freePort } from "./free-port.ts";

const root = process.argv[2];
if (!root) throw new Error("usage: outputs-name.ts <run-dir>");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
const CLI = join(import.meta.dir, "..", "cli.ts"), LISTENER = join(import.meta.dir, "..", "outputs-listener.ts");
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => { count++; if (!c) { failures++; console.log("FAIL", what); } };
const children = new Set<ChildProcess>();
process.on("exit", () => { for (const p of children) p.kill("SIGKILL"); });
const run = (...a: string[]) => spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8", timeout: 120_000, killSignal: "SIGKILL" });
/** An answer, asked for by `host`; the headers as they came */
const get = (port: number, path: string, host: string, more: Record<string, string> = {}, method = "GET") => new Promise<{ status: number; headers: Record<string, string>; body: string }>((res, rej) => {
  const q = request({ host: "127.0.0.1", port, path, method, headers: { host, ...more } }, (r) => { let body = ""; r.on("data", (d) => (body += d)); r.on("end", () => res({ status: r.statusCode!, headers: r.headers as Record<string, string>, body })); });
  q.on("error", rej); q.end();
});
const CHROME = { "sec-ch-ua": '"Google Chrome";v="160", "Chromium";v="160", "Not?A_Brand";v="24"', "sec-ch-ua-mobile": "?0", "sec-ch-ua-platform": '"Linux"' };

// ---- the names
const base = { public_url: "https://math.example.edu", files_url: "https://math-files.example.net", listen: "127.0.0.1:8787", listen_files: "127.0.0.1:8788" } as SiteConfig;
const bad = (outputs_url?: string, listen_outputs?: string) => originProblems({ ...base, ...(outputs_url === undefined ? {} : { outputs_url }), ...(listen_outputs === undefined ? {} : { listen_outputs }) });
ok(bad().length === 0, "no outputs' name: nothing is asked for");
ok(bad("https://math-outputs.example.edu", "127.0.0.1:8789").length === 0, "a name beside the site's: accepted");
for (const [u, why] of [
  ["https://math.example.edu", /share the hostname/], ["https://math.example.edu:8443", /share the hostname/], ["https://MATH-files.example.net", /share the hostname/],
  ["https://outputs.math.example.edu", /neither may be below/], ["https://o.math-files.example.net", /neither may be below/], ["https://example.edu", /neither may be below/],
  ["http://math-outputs.example.edu", /must be https/], ["https://math-outputs.example.edu/x", /origin only/], ["https://a:b@math-outputs.example.edu", /origin only/], ["nope", /isn't a URL/], ["https://192.0.2.7", /needs a hostname/], ["https://[2001:db8::1]", /needs a hostname/], ["https://math.example.edu.", /without a dot/],
] as const) { const b = bad(u, "127.0.0.1:8789"); ok(b.length > 0 && b.every((x) => why.test(x)), `${u}: refused (${b.join("; ")})`); }
ok(bad("https://xmath.example.edu", "127.0.0.1:8789").length === 0, "a name that only ends with the same letters isn't below it");
ok(/share the hostname/.test(outputsProblems("https://math.example.edu", { "the site": "https://math.example.edu." }).join()), "the site's own with a dot at its end: the same hostname");
ok(/go together/.test(bad("https://math-outputs.example.edu").join()) && /go together/.test(bad(undefined, "127.0.0.1:8789").join()), "one of the two settings alone: refused");
ok(/another listener's/.test(bad("https://math-outputs.example.edu", "127.0.0.1:8788").join()) && /HOST:PORT/.test(bad("https://math-outputs.example.edu", "8789").join()), "a port of the site's own listeners, or none: refused");

// ---- the listener
const page = readFileSync(join(import.meta.dir, "../../../sealed/index.html"), "utf8");
{
  const scripts = [...page.matchAll(/<script[^>]*>([^]*?)<\/script>/g)];
  ok(scripts.length === 1 && PAGE_HASH === `'sha256-${createHash("sha256").update(scripts[0][1]).digest("base64")}'`, "the page has one script, and its policy names it");
  const s = listenOutputs({ hostname: "127.0.0.1", port: 0, url: "https://math-outputs.example.edu", site: "https://math.example.edu/" }), at = s.port!, own = "math-outputs.example.edu";
  const a = await get(at, "/", own, { ...CHROME, cookie: "sid=1" }), csp = a.headers["content-security-policy"] ?? "";
  ok(a.status === 200 && a.body === page && /^text\/html/.test(a.headers["content-type"]), "its name: the page");
  ok(/(^|; )sandbox allow-scripts(;|$)/.test(csp) && /(^|; )default-src 'none'(;|$)/.test(csp) && /(^|; )connect-src 'none'(;|$)/.test(csp) && /(^|; )frame-ancestors https:\/\/math\.example\.edu$/.test(csp), `…with its policy: scripts yes, its own origin no, no network, and only the site may show it (${csp})`);
  ok(a.headers["connection-allowlist"] === "(response-origin)" && a.headers["cache-control"].includes("no-store") && a.headers["cache-control"].includes("no-transform") && !("set-cookie" in a.headers), "…no other address, kept nowhere, no cookie");
  const plain = await get(at, "/", own);
  ok(plain.status === 200 && plain.headers["content-security-policy"].includes(`script-src ${PAGE_HASH};`), "a browser that wasn't tried: the page, and no script but its own");
  for (const p of ["/x", "/index.html", "/still/", "/?a=1", "/api/share/me", "/..%2f", "//"]) { const r = await get(at, p, own, CHROME); ok(r.status === 404 && r.body === "", `${p}: a bare 404 (${r.status})`); }
  for (const m of ["POST", "PUT", "DELETE", "OPTIONS"]) ok((await get(at, "/", own, CHROME, m)).status === 404, `${m}: 404`);
  const head = await get(at, "/", own, CHROME, "HEAD");
  ok(head.status === 200 && head.body === "" && head.headers["content-security-policy"] === csp, "HEAD: the same headers, no page");
  for (const h of ["math.example.edu", "127.0.0.1", `${own}:8789`, `x.${own}`]) { const r = await get(at, "/", h, CHROME); ok(r.status === 421 && !r.body.includes("<"), `under the name ${h}: not answered (${r.status})`); }
  s.stop(true);
  const off = listenOutputs({ hostname: "127.0.0.1", port: 0, url: "https://math-outputs.example.edu", site: "https://math.example.edu", scripts: false });
  ok((await get(off.port!, "/", own, CHROME)).headers["content-security-policy"].includes(`script-src ${PAGE_HASH};`), "outputs' scripts switched off: for every browser");
  off.stop(true);
}

// ---- the site's server, with and without it
const port = freePort(), fport = freePort(), oport = freePort(), dir = join(root, "site"), conf = join(dir, "config.json"), cfg = () => JSON.parse(readFileSync(conf, "utf8"));
const urls = { site: `http://site.localhost:${port}`, files: `http://files.localhost:${fport}`, outputs: `http://outputs.localhost:${oport}` };
ok(run("init", "--data", dir, "--admin-email", "a@example.org", "--listen", `127.0.0.1:${port}`, "--public-url", urls.site, "--listen-files", `127.0.0.1:${fport}`, "--files-url", urls.files).status === 0, "(a made-up site)");
const before = readFileSync(conf, "utf8");
ok(!before.includes("outputs"), "a new site has no such setting");
const set = (...a: string[]) => run("outputs", "--data", dir, ...a);
for (const a of [[], ["on"], ["maybe"], ["on", "--url"], ["on", "--url", urls.site], ["on", "--url", "http://o.site.localhost:1"], ["on", "--url", urls.outputs, "--listen", `127.0.0.1:${port}`], ["on", "--url", urls.outputs, "--lisen", "x"], ["off", "--url", urls.outputs]]) ok(set(...a).status === 2 && readFileSync(conf, "utf8") === before, `outputs ${a.join(" ")}: refused, the config as it was`);
const share = join(root, "share");
mkdirSync(join(share, "site"), { recursive: true });
{ const { PortableDiskBucket } = await import("../r2-disk.ts"); new PortableDiskBucket(join(share, "engines")).seal(); }
writeFileSync(join(share, "site", "index.html"), "<h1>home</h1>");
const { buildAssetManifest } = await import("../asset-manifest.ts");
writeFileSync(join(share, "site-manifest.json"), JSON.stringify(await buildAssetManifest(join(share, "site"))));
/** A program started, once it says `says`; `end` stops it as a service manager does, and gives its exit code */
const start = async (says: RegExp, ...a: string[]) => {
  const p = spawn(process.execPath, a, { stdio: ["ignore", "pipe", "pipe"] });
  children.add(p);
  let log = "";
  const gone = new Promise<number | null>((r) => p.on("exit", (c) => { children.delete(p); r(c); }));
  p.stdout.on("data", (d) => (log += d)); p.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 600 && !says.test(log) && children.has(p); i++) await new Promise((r) => setTimeout(r, 100));
  const end = () => { p.kill("SIGTERM"); return gone; };
  // (`refused`: it ended by itself, with 2; one that started after all is stopped)
  return { log: () => log, end, refused: async () => !says.test(log) && !children.has(p) ? (await gone) === 2 : (await end(), false) };
};
const serve = () => start(/Serving/, CLI, "serve", "--data", dir, "--share", share);
const three = async () => ({ site: await get(port, "/", `site.localhost:${port}`), files: await get(fport, "/nothing", `files.localhost:${fport}`), under: (await get(port, "/", `outputs.localhost:${oport}`)).status, outputs: await get(oport, "/", `outputs.localhost:${oport}`, CHROME).catch(() => null) });
const lean = (r: { status: number; headers: Record<string, string>; body: string }) => { const { date: _, ...h } = r.headers; return JSON.stringify([r.status, h, r.body]); };
const s1 = await serve();
if (!/Serving/.test(s1.log())) { console.log(`FAIL the server didn't start: ${s1.log()}`); process.exit(1); }
const t1 = await three(), ck1 = run("check", "--data", dir, "--share", share);
ok(/Serving/.test(s1.log()) && !/Outputs' frame/.test(s1.log()) && t1.site.body === "<h1>home</h1>" && t1.outputs === null, `without the setting: the site's two listeners, no third (${s1.log().trim()})`);
ok(ck1.status === 0 && !/notebooks' outputs/.test(ck1.stdout), "…and check has no word of it");
ok((await s1.end()) === 0, "…and it stops cleanly");
const on = set("on", "--url", `HTTP://Outputs.localhost:${oport}/`, "--listen", `127.0.0.1:${oport}`);
ok(on.status === 0 && cfg().outputs_url === urls.outputs && cfg().listen_outputs === `127.0.0.1:${oport}` && JSON.stringify({ ...cfg(), outputs_url: undefined, listen_outputs: undefined }) === JSON.stringify(JSON.parse(before)), "outputs on: the two settings, and nothing else of the config changed");
const s2 = await serve(), t2 = await three(), ck2 = run("check", "--data", dir, "--share", share);
ok(t2.outputs?.status === 200 && t2.outputs.body === page && t2.outputs.headers["content-security-policy"].endsWith(`frame-ancestors ${urls.site}`) && /Outputs' frame at/.test(s2.log()), "with it: the frame's page at its own name, for this site");
ok(lean(t1.site) === lean(t2.site) && lean(t1.files) === lean(t2.files) && t1.under === 421 && t2.under === 421, "…the site and the files answer exactly as before, and not under the outputs' name");
ok(ck2.status === 0 && ck2.stdout.includes(urls.outputs), "…and check names it");
ok((await s2.end()) === 0, "…and it stops cleanly with it on");
{
  const other = Bun.serve({ hostname: "127.0.0.1", port: oport, fetch: () => new Response("other") }), s = await serve();
  ok((await s.refused()) && /couldn't start/.test(s.log()), "its port taken: the server says so and doesn't start");
  other.stop(true);
  const again = await serve();
  ok(/Serving/.test(again.log()) && (await again.end()) === 0, "…and starts once it's free, with no reboot asked for");
}
ok(set("off").status === 0 && readFileSync(conf, "utf8") === before, "outputs off: the config is byte for byte what it was before");

// ---- by itself, beside a site that is started in another way
const alone = await start(/Outputs' frame/, LISTENER, "--url", urls.outputs, "--site", urls.site, "--files", urls.files, "--listen", `127.0.0.1:${oport}`);
ok((await get(oport, "/", `outputs.localhost:${oport}`, CHROME)).body === page && (await get(oport, "/", `site.localhost:${port}`, CHROME)).status === 421, `by itself: the same page, under its name only (${alone.log().trim()})`);
await alone.end();
for (const a of [[], ["--url", urls.site, "--site", urls.site, "--listen", "127.0.0.1:0"], ["--url", urls.outputs, "--site", urls.site], ["--url", urls.outputs, "--site", urls.site, "--files", urls.outputs, "--listen", "127.0.0.1:0"]]) ok(await (await start(/Outputs' frame/, LISTENER, ...a)).refused(), `by itself, ${a.join(" ") || "nothing said"}: refused`);
ok(outputsProblems("http://outputs.localhost:1", { "the site": "http://site.localhost:1" }).length === 0, "two names of this computer's: accepted, for a trial");

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
