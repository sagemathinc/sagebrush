// The self-hosted ASSETS (web/cloud/portable/assets.ts) against Cloudflare's asset worker as Miniflare runs it, request by
// request, on one fixture tree with a _headers file (the cases listed below, not the whole release): status,
// Location, Content-Type, every header _headers adds, Cache-Control, and the body's sha256.  Then what only the
// self-hosted side has to show: a reviewer's confinement rules (encoded parents, NUL, backslashes, host-absolute forms,
// malformed escapes, a symlink inside the root), and that bodies stream.
//   SAGEBRUSH_OVERLAY=worktree scripts/with-core.sh -- bun web/cloud/portable/test/assets-differential.ts <run dir>
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { buildAssetManifest } from "../asset-manifest.ts";
import { PortableAssets, resolveConfined } from "../assets.ts";

const run = process.argv[2];
if (!run) throw new Error("usage: assets-differential.ts <run dir>");
rmSync(run, { recursive: true, force: true });
mkdirSync(run, { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};

// ---- the fixture
const root = join(run, "assets");
const files: Record<string, string | Uint8Array> = {
  "/index.html": "<h1>home</h1>", "/404.html": "<h1>not here</h1>", "/file.html": "<p>file</p>", "/folder/index.html": "<p>folder</p>",
  "/docs/index.html": "<p>docs</p>", "/docs/page.html": "<p>page</p>", "/docs/404.html": "<p>docs 404</p>", "/a.txt": "plain text\n",
  "/app.js": "console.log(1)", "/style.css": "body{}", "/img.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), "/x.wasm": new Uint8Array([0, 0x61, 0x73, 0x6d]),
  "/deep/a/b/c.json": "{\"c\":1}", "/foo/index": "index without extension", "/both.html": "<p>both file</p>", "/both/index.html": "<p>both dir</p>",
  "/space name.txt": "spaced", "/ü.txt": "unicode", "/sw.js": "self", "/lib/chunk-abc.js": "chunk", "/engine/e1/manifest.json": "{}",
  "/s/og.png": new Uint8Array([1, 2, 3]), "/badge/b.svg": "<svg/>", "/version.json": "{\"v\":1}", "/same1.txt": "same", "/same2.html": "same",
  "/big.bin": new Uint8Array(3 * 1024 * 1024).fill(7),
  "/_headers": [
    "# a fixture covering the format",
    "/*", "  X-Content-Type-Options: nosniff", "  Cross-Origin-Opener-Policy: same-origin",
    "/sw.js", "  Cache-Control: no-cache",
    "/version.json", "  Cache-Control: no-store", "  Access-Control-Allow-Origin: *",
    "/lib/*", "  Access-Control-Allow-Origin: *", "  Cache-Control: public, max-age=31536000, immutable",
    "/engine/:id/*", "  X-Engine: :id", "  X-Rest: :splat",
    "/docs/*", "  X-Docs: one", "  X-Docs: two",
    "/docs/page", "  ! X-Content-Type-Options",
    "/", "  Content-Security-Policy: default-src 'self'",
    "https://:sub.site.example/*", "  X-Host: :sub",
    "/s/og.png", "  Cross-Origin-Resource-Policy: cross-origin",
  ].join("\n"),
};
for (const [p, body] of Object.entries(files)) {
  const f = join(root, ...p.slice(1).split("/"));
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, body);
}
const manifest = await buildAssetManifest(root);
const assets = new PortableAssets(root, manifest);
const serve = (r: Request) => (assets.canFetch(r) ? assets.fetch(r) : assets.fetch(r));

// ---- the requests, both sides
const paths = [
  "/", "/index.html", "/index", "/file", "/file.html", "/file/", "/folder", "/folder/", "/folder/index.html", "/folder/index",
  "/docs", "/docs/", "/docs/page", "/docs/page.html", "/docs/missing", "/docs/a/b/missing", "/missing", "/deep/a/b/c.json", "/deep/a/missing",
  "/foo/index", "/foo/", "/both", "/both/", "/both.html", "/a.txt", "/app.js", "/style.css", "/img.png", "/x.wasm", "/sw.js", "/version.json",
  "/lib/chunk-abc.js", "/engine/e1/manifest.json", "/s/og.png", "/badge/b.svg", "/same1.txt", "/same2", "/space%20name.txt", "/%C3%BC.txt",
  "/a.txt?x=1", "/file?y=2", "/_headers", "/A.TXT", "/a.txt/", "/%61.txt", "//a.txt", "/docs//page", "/big.bin",
  // (traversal and encoding attempts: Cloudflare finds no such asset; the self-hosted side must not either)
  "/%2e%2e/a.txt", "/..%2fa.txt", "/docs/%2e%2e/a.txt", "/docs/..%2f..%2fa.txt", "/a.txt%00", "/%00", "/a%5ctxt", "/docs%5c..%5ca.txt", "/%zz", "/%252e%252e/a.txt", "/%2fa.txt",
];
const requests: { path: string; method?: string; headers?: Record<string, string> }[] = [
  ...paths.map((path) => ({ path })),
  { path: "/a.txt", method: "HEAD" }, { path: "/a.txt", method: "POST" }, { path: "/missing", method: "POST" },
  { path: "/a.txt", headers: { Authorization: "Bearer x" } }, { path: "/a.txt", headers: { Range: "bytes=0-1" } },
];
writeFileSync(join(run, "requests.json"), JSON.stringify(requests));
const mfOut = spawnSync("node", [join(import.meta.dir, "assets-miniflare.mjs"), root, join(run, "requests.json")], { encoding: "utf8", maxBuffer: 1 << 26 });
if (mfOut.status !== 0) throw new Error("miniflare side failed: " + mfOut.stderr.slice(-2000));
const theirs = JSON.parse(mfOut.stdout.trim().split("\n").at(-1)!) as { status: number; headers: [string, string][]; sha256: string }[];

const observe = async (r: Response) => {
  const body = Buffer.from(await r.arrayBuffer());
  return { status: r.status, headers: [...r.headers].filter(([k]) => !["date", "content-length"].includes(k)), sha256: createHash("sha256").update(body).digest("hex") };
};
// (ETags are each side's own hash of the content: compared as present-or-absent here, and for 304 below)
const norm = (o: { status: number; headers: [string, string][]; sha256: string }) =>
  JSON.stringify({ status: o.status, sha256: o.sha256, headers: o.headers.map(([k, v]) => [k.toLowerCase(), k.toLowerCase() === "etag" ? "<etag>" : v]).sort() });
for (let i = 0; i < requests.length; i++) {
  const q = requests[i];
  const mine = await observe(await serve(new Request("https://site.example" + q.path, { method: q.method ?? "GET", redirect: "manual", headers: q.headers ?? {} })));
  ok(norm(mine) === norm(theirs[i]), `${q.method ?? "GET"} ${q.path}${q.headers ? " " + JSON.stringify(q.headers) : ""}: the same answer${norm(mine) === norm(theirs[i]) ? "" : `\n    mine:   ${norm(mine)}\n    theirs: ${norm(theirs[i])}`}`);
}
// (a host placeholder: the rule for https://:sub.site.example/*)
{
  const r = await serve(new Request("https://docs.site.example/a.txt"));
  ok(r.headers.get("X-Host") === "docs", "a host placeholder in _headers: matched and substituted");
}
// (If-None-Match: the ETag a response gave answers 304, strong or weak)
{
  const e = (await serve(new Request("https://site.example/a.txt"))).headers.get("ETag")!;
  ok((await serve(new Request("https://site.example/a.txt", { headers: { "If-None-Match": e } }))).status === 304, "If-None-Match with the ETag: 304");
  ok((await serve(new Request("https://site.example/a.txt", { headers: { "If-None-Match": "W/" + e } }))).status === 304, "…and with its weak form");
}

// ---- confinement, the self-hosted side's own
const outside = join(run, "outside");
mkdirSync(outside, { recursive: true });
writeFileSync(join(outside, "secret.txt"), "secret");
symlinkSync(join(outside, "secret.txt"), join(root, "link.txt"));
mkdirSync(join(root, "real"), { recursive: true });
symlinkSync(outside, join(root, "real", "dirlink"));
// (a symlink in the manifest, as if planted after the build: the request still finds nothing)
const planted = new PortableAssets(root, { ...manifest, "/link.txt": { sha256: "0".repeat(64), size: 6 }, "/real/dirlink/secret.txt": { sha256: "1".repeat(64), size: 6 } });
for (const p of ["/link.txt", "/real/dirlink/secret.txt"]) {
  const r = await planted.fetch(new Request("https://site.example" + p));
  ok(r.status === 404 && !(await r.text()).includes("secret"), `${p}: a symlink, even one the manifest names, is never followed (404)`);
}
let threw = false;
try {
  await buildAssetManifest(root);
} catch {
  threw = true;
}
ok(threw, "the build refuses an assets tree with a symlink in it");
for (const [p, why] of [["/a.txt", "an ordinary file"], ["/docs/page.html", "a nested file"]] as const) ok(resolveConfined(root, p) === join(root, ...p.slice(1).split("/")), `resolveConfined: ${why} resolves under the root`);
for (const p of ["/../outside/secret.txt", "/docs/../../outside/secret.txt", "/./a.txt", "//a.txt", "/a.txt/", "a.txt", "/a.txt\0", "/a\\b", "/%2e%2e/a.txt", "/docs/", "/link.txt", "/real/dirlink/secret.txt", "/missing"])
  ok(resolveConfined(root, p) === null, `resolveConfined refuses ${JSON.stringify(p)}`);
// (the root's prefix as a sibling directory: never a string-prefix match)
mkdirSync(root + "x", { recursive: true });
writeFileSync(join(root + "x", "a.txt"), "sibling");
ok(resolveConfined(root, "/../assetsx/a.txt") === null, "a sibling directory sharing the root's prefix is outside");
// (a ".." component is refused even when the path it makes stays inside the root: the parts check itself, which the
// prefix check above can't stand in for)
for (const p of ["/docs/../a.txt", `/../${basename(root)}/a.txt`, "/docs/.."]) ok(resolveConfined(root, p) === null, `resolveConfined refuses ${JSON.stringify(p)}, a ".." inside the root`);

// ---- the handler canonicalizes as Cloudflare's asset worker does, and every path that reaches the file system goes
// through the confined resolver: followed to the end, //a.txt and /%2fa.txt are /a.txt's own bytes, and an encoded ../
// never reaches a file outside the root
{
  const follow = async (path: string) => {
    let url = new URL("https://site.example" + path);
    for (let hop = 0; hop < 6; hop++) {
      const r = await assets.fetch(new Request(url));
      if (r.status !== 307) return { status: r.status, path: url.pathname, body: Buffer.from(await r.arrayBuffer()).toString("latin1") };
      url = new URL(r.headers.get("location")!, url);
    }
    return { status: 0, path: url.pathname, body: "" };
  };
  for (const p of ["//a.txt", "/%2fa.txt"]) {
    const end = await follow(p);
    ok(end.status === 200 && end.path === "/a.txt" && end.body === "plain text\n", `${p}: followed to the end, /a.txt's own bytes (${end.status} at ${end.path})`);
  }
  for (const p of ["/%2e%2e%2foutside%2fsecret.txt", "/..%2f..%2foutside/secret.txt", "/docs/..%2f..%2f..%2foutside%2fsecret.txt", "/%2e%2e/%2e%2e/outside/secret.txt", "/docs/%2e%2e%2f%2e%2e%2fassetsx%2fa.txt"]) {
    const end = await follow(p);
    ok(!end.body.includes("secret") && !end.body.includes("sibling"), `${p}: never a file outside the root (${end.status} at ${end.path})`);
  }
}

// ---- bodies stream
{
  const r = await assets.fetch(new Request("https://site.example/big.bin"));
  const reader = r.body!.getReader();
  const first = await reader.read();
  ok(!first.done && first.value!.byteLength < 3 * 1024 * 1024, `a 3 MiB asset streams in chunks (first ${first.value?.byteLength} bytes)`);
  await reader.cancel();
}

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
