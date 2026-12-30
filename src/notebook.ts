// `sagebrush notebook [DIR]`: the notebook of sagebrush.space on this
// computer.  A local web server shows the same page; Python runs natively
// here (a Node worker thread per open notebook, src/notebook-session.ts), with
// this computer's files, and each notebook is an .ipynb file in DIR.
//
//   sagebrush notebook [DIR] [--port N] [--no-browser]
//
// Like Jupyter, the server listens on 127.0.0.1 only and needs a random token
// (in the URL it prints and opens; then a cookie); it answers only requests
// for its own host name (no DNS rebinding) and serves files under DIR only.
import * as http from "http";
import { readFileSync, existsSync, readdirSync, statSync, mkdirSync, realpathSync, lstatSync, openSync, readSync, closeSync } from "fs";
import { moveNoReplace, MoveError, isLink } from "./fs-move";
import { writeReplacing } from "./fs-write";
import { join, resolve, relative, dirname, basename, sep } from "path";
import { createHash, randomBytes } from "crypto";
import { parentPort, workerData } from "worker_threads";
import { nativeSessions, processPort, workerPort, type WorkerHandle } from "./session-port";
import { spawn } from "child_process";

// ---- the page's files: embedded in the bundle (scripts/build-cli.mjs), or
// web/dist when running from a checkout
// (every script the page loads: web/test-cli-assets.mjs checks the list
// against the page)
const ASSETS = ["index.html", "sagebrush-app.js", "sagebrush-console.js", "sagebrush-math.js", "sagebrush-myst.js", "sagebrush-plotly.js", "sagebrush-viewer3d.js", "sagebrush-viewer3d-xr.js", "sagebrush-mdeditor.js", "sagebrush-graphview.js", "sagebrush-history.js", "sagebrush-gradescope.js", "sagebrush-code.js", "sagebrush-analyze.js", "sagebrush-remote.js", "sagebrush-export.js", "sagebrush-export-worker.js", "docs-index.json", "THIRD-PARTY-NOTICES.txt"];
function asset(name: string): Buffer | null {
  const embedded = (globalThis as any).__SAGEBRUSH_WEB__;
  if (embedded) return embedded[name] !== undefined ? Buffer.from(embedded[name], "base64") : null;
  for (const dir of [join(__dirname, "..", "..", "web", "dist"), join(__dirname, "..", "web", "dist")]) {
    const p = join(dir, name);
    if (existsSync(p) && statSync(p).isFile()) return readFileSync(p);
  }
  return null;
}
// ---- the page's sidecar (#18145, scripts/cli-sidecar.mjs): the LaTeX editor's modules and the examples gallery's
// files, in one file beside the bundle (page-sidecar.bin); the bundle embeds the manifest (served name -> sha256, kind,
// type, and its parts: [offset, length, sha256] in that file), built by scripts/build-cli.mjs. A name is served only if
// it is exactly one of the manifest's, and only with bytes whose sha256 is the manifest's, each part's checked too: a
// file missing, changed or cut short is a 404, and said on stderr. The file is found beside this bundle's real path
// (never the working directory), as sagebrush-latex.cjs is (src/cli.ts loadLatex). A build without it (a checkout's tsc,
// the sandbox's executable) serves none of it, and the page says the editor and the examples are coming there.
type SideEntry = { sha256: string; kind: "module" | "page" | "data"; type: string; parts: [number, number, string][] };
const SIDE: { file: string; files: Record<string, SideEntry> } | null = (globalThis as any).__SAGEBRUSH_WEB_SIDE__ ?? null;
let sidePath: string | null | undefined;
function sideFile(): string | null {
  if (sidePath !== undefined) return sidePath;
  sidePath = null;
  if (!SIDE || !/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(SIDE.file)) return null;
  // (in the executable that Bun makes it is one of its parts, scripts/bun-parts.cjs)
  const inside = (globalThis as any).__SAGEBRUSH_PARTS__;
  if (typeof inside === "string") return (sidePath = existsSync(join(inside, SIDE.file)) ? join(inside, SIDE.file) : null);
  const dirs: string[] = [];
  try { const at = dirname(realpathSync(workerData?.sagebrushCli?.entry ?? require.main?.filename ?? process.argv[1])); dirs.push(at, join(at, "..", "dist")); } catch {}
  if (typeof __dirname === "string") dirs.push(__dirname);
  for (const d of dirs) {
    const p = join(d, SIDE.file);
    try { if (statSync(p).isFile()) return (sidePath = realpathSync(p)); } catch {}
  }
  return null;
}
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const PART_MAX = 64 << 20;
let sideBytes: Buffer | undefined;
/** A sidecar file by its served name: its manifest entry and its bytes, checked; null if it isn't one, or isn't right. */
// (each part read at its offset and checked by its sha256; a LaTeX preview is two, the preview as committed and the
//  stylesheet its one marker names by sha256 (scripts/cli-sidecar.mjs joinPreview), put together here; and the whole
//  checked by the entry's sha256)
function sideRead(name: string): { entry: SideEntry; bytes: Buffer } | null {
  if (!SIDE || !Object.hasOwn(SIDE.files, name)) return null;
  const entry = SIDE.files[name], file = sideFile();
  const parts = entry.parts;
  if (!file || !/^[0-9a-f]{64}$/.test(entry.sha256) || !Array.isArray(parts) || parts.length < 1 || parts.length > 2) return null;
  if (!parts.every((p) => Array.isArray(p) && Number.isSafeInteger(p[0]) && p[0] >= 0 && Number.isSafeInteger(p[1]) && p[1] >= 0 && p[1] <= PART_MAX && /^[0-9a-f]{64}$/.test(p[2]))) return null;
  const say = (why: string) => { process.stderr.write(`sagebrush notebook: ${name}: ${why} in ${file}; not served\n`); return null; };
  const read: Buffer[] = [];
  // (the executable's part can be read whole only, not opened: once, and kept)
  const inside = typeof (globalThis as any).__SAGEBRUSH_PARTS__ === "string";
  let fd = -1;
  try { if (inside) sideBytes ??= readFileSync(file); else fd = openSync(file, "r"); } catch { return say("its file can't be read"); }
  try {
    for (const [off, len, h] of parts) {
      const b = Buffer.alloc(len);
      let n = 0;
      try { n = inside ? sideBytes!.copy(b, 0, off, off + len) : readSync(fd, b, 0, len, off); } catch { n = -1; }
      if (n !== len) return say("its part is cut short");
      if (sha(b) !== h) return say("its part isn't the one this build made");
      read.push(b);
    }
  } finally { if (fd >= 0) closeSync(fd); }
  let bytes = read[0];
  if (read.length === 2) {
    const mark = Buffer.from(`<style data-sagebrush-shared="katex" data-sha256="${parts[1][2]}"></style>`), at = read[0].indexOf(mark);
    if (at < 0 || read[0].indexOf(mark, at + 1) >= 0) return say("its parts don't make it");
    bytes = Buffer.concat([read[0].subarray(0, at), Buffer.from("<style>"), read[1], Buffer.from("</style>"), read[0].subarray(at + mark.length)]);
  }
  if (sha(bytes) !== entry.sha256) return say("it isn't the one this build made");
  return { entry, bytes };
}
/** Whether this page can have the LaTeX editor and the examples: the sidecar is here, and has them (a bundle made
 *  before web/dist had them has an empty manifest), each read and checked once. */
const SIDE_NEEDS = ["sagebrush-latex.js", "sagebrush-examples-panel.js", "examples/index.json"];
let sideOk: boolean | undefined;
const sideHere = () => (sideOk ??= !!SIDE && !!sideFile() && SIDE_NEEDS.every((n) => sideRead(n) !== null));
// (a generated example page: data, never code: sandboxed (an origin of its own, no scripts), only inline styles and
//  data: images and fonts (a LaTeX preview's KaTeX fonts are data: URIs); framed only by this server's pages (the security review's
//  rule). Its KaTeX paths are the rule as agreed for the site too; here the gate above refuses a sandboxed page's every
//  request, so each page is self-contained (scripts/cli-sidecar.mjs))
const examplePageCsp = (host: string) => `sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline' http://${host}/katex/katex.min.css; font-src data: http://${host}/katex/fonts/; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`;

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", json: "application/json", svg: "image/svg+xml", png: "image/png", txt: "text/plain; charset=utf-8",
};
const typeOf = (name: string) => TYPES[name.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** `v` as JSON that is safe inside an inline <script>: no "<", ">" or "&" (so no "</script>" or "<!--" in it),
 * and no U+2028 or U+2029, each written \uXXXX, which JSON and JavaScript read as the same characters. */
export const htmlJson = (v: unknown) => JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

// ---- the worker thread: one notebook's Python
export function notebookWorker(data: { dir: string }) {
  const { notebookSession } = require("./notebook-session");
  const port = parentPort!;
  const session = notebookSession((m: any) => port.postMessage(m), {
    captureStreams: true,
    // (the limits `sagebrush notebook` was started with; a page's init
    // message, the browser worker's, is ignored here)
    limits: workerData?.sagebrushLimits ?? null,
    // (live data with this computer's network: seaborn's example datasets, src/live-data-node.ts)
    liveData: (req: any) => require("./live-data-node").nodeLiveData(req.op, req.params),
    init: (R: any) => {
      // the notebook's directory (a virtual working directory: worker
      // threads cannot chdir), and on sys.path, as in Jupyter
      R.importModule("os").chdir(data.dir);
      R.importModule("sys").path.push((R.loader.folder = data.dir));
    },
  });
  port.on("message", (m: any) => m?.init === undefined && session.handle(m));
  const { R } = require("./compile");
  port.postMessage({ ready: true, version: (globalThis as any).__SAGEBRUSH_VERSION__, interrupt: null, $intr: R.INTR.buffer });
}

/** How long a session whose page went away waits for it (SAGEBRUSH_NOTEBOOK_AWAY_MS: the tests'). */
const AWAY_MS = Number(process.env.SAGEBRUSH_NOTEBOOK_AWAY_MS) || 30000;

interface Session { worker: WorkerHandle; clients: Set<http.ServerResponse>; backlog: string[]; timer: any }

export async function runNotebookServer(args: string[]) {
  // (--pair paired this computer with a page of sagebrush.space; hosts do that now)
  if (args.includes("--pair")) {
    process.stderr.write("sagebrush notebook --pair is gone: your own computers are hosts now; add one at https://sagebrush.space/agents/\n");
    process.exitCode = 1;
    return;
  }
  let dir = process.cwd(), port = 8888, browser = true;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--port") port = Number(args[++i]);
    else if (a.startsWith("--port=")) port = Number(a.slice(7));
    else if (a === "--no-browser") browser = false;
    else if (a === "-h" || a === "--help") {
      process.stdout.write("usage: sagebrush notebook [DIR] [--port N] [--no-browser]\n\nThe Sagebrush notebook in your browser, running Python on this computer.\nNotebooks are the .ipynb files in DIR (default: the current directory).\n");
      return;
    } else dir = resolve(a);
  }
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`not a directory: ${dir}`);
  if (!asset("index.html")) throw new Error("this build of sagebrush has no notebook page (build it with `bun web/build.ts`, then `node scripts/build-cli.mjs`)");
  const token = randomBytes(24).toString("hex");
  const sessions = new Map<string, Session>();
  // (sessions that ended without their page's asking, each with why, and what no page has read of it: none is begun again,
  //  a page that asks for one is told so, web/index.html RemoteWorker)
  const ended = new Map<string, { why: string; unread: string[] }>();
  const entry = require.main?.filename ?? process.argv[1];

  // a path under dir, or null: lexically, and really. The deepest part of it that exists, its symbolic links followed,
  // must be under DIR's real path too, so a link in DIR to elsewhere (a folder or a file, or one that points nowhere,
  // through which a write would make a file elsewhere) is no way out, for reads, writes, listings and a session's folder
  // alike (the correctness review's LOCAL-RENAME-1, found on the rename, holds for every route: the coordinator)
  const rdir = (() => { try { return realpathSync(dir); } catch { return dir; } })();
  const under = (p: string, root: string) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
  const inside = (rel: string | null): string | null => {
    if (rel === null) return null;
    const p = resolve(dir, rel.replace(/^\/+/, ""));
    if (!under(p, dir)) return null;
    for (let q = p; ; ) {
      let there = true;
      try { lstatSync(q); } catch { there = false; }
      if (there) {
        let real: string;
        try { real = realpathSync(q); } catch { return null; }
        return under(real, rdir) ? p : null;
      }
      const up = dirname(q);
      if (up === q) return null;
      q = up;
    }
  };

  const startSession = (sid: string, nbDir: string): Session => {
    const s: Session = { worker: null!, clients: new Set(), backlog: [], timer: null };
    const say = (m: unknown) => {
      const line = `data: ${JSON.stringify(m)}\n\n`;
      if (s.clients.size) for (const c of s.clients) c.write(line);
      else s.backlog.push(line);
    };
    // (each on the native engine in a process of its own: an engine is one session's, for as long as its process is)
    s.worker = (nativeSessions() ? processPort(nbDir, entry) : workerPort(nbDir, entry)).start(say, (why) => {
      // (its Python is gone, and its variables: said, and its page's stream ended; never begun again by itself)
      if (sessions.get(sid) !== s) return;
      endedSession(sid, `Python ended (${why}): its variables are gone.`);
    });
    sessions.set(sid, s);
    return s;
  };
  const endedSession = (sid: string, why: string) => {
    const s = sessions.get(sid);
    if (!s) return;
    ended.set(sid, { why, unread: s.clients.size ? [] : s.backlog.splice(0) });
    for (const c of s.clients) c.write(`data: ${JSON.stringify({ ended: why })}\n\n`);
    endSession(sid);
  };
  const endSession = (sid: string) => {
    const s = sessions.get(sid);
    if (!s) return;
    sessions.delete(sid);
    s.worker.terminate();
    for (const c of s.clients) c.end();
  };

  const body = (req: http.IncomingMessage) => new Promise<Buffer>((res, rej) => {
    const parts: Buffer[] = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", () => res(Buffer.concat(parts)));
    req.on("error", rej);
  });

  const listing = (rel: string, abs: string) => {
    const entries = readdirSync(abs, { withFileTypes: true })
      .filter((e) => !e.name.startsWith("."))
      .sort((a, b) => (Number(b.isDirectory()) - Number(a.isDirectory())) || a.name.localeCompare(b.name));
    const link = (p: string) => encodeURIComponent(p).replace(/%2F/g, "/");
    const rows = entries.map((e) => {
      const p = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) return `<li class="d"><a href="/tree/${link(p)}">${esc(e.name)}/</a></li>`;
      if (/\.ipynb$/i.test(e.name)) return `<li class="n"><a href="/nb/${link(p)}">${esc(e.name)}</a></li>`;
      return `<li class="f">${esc(e.name)}</li>`;
    });
    const up = rel ? `<li class="d"><a href="/tree/${link(dirname(rel) === "." ? "" : dirname(rel))}">../</a></li>` : "";
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${esc(rel || basename(dir))} · Sagebrush</title><style>
body{font:15px/1.5 system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:820px;margin:28px auto;padding:0 18px;color:#222;background:#fafaf8}
@media (prefers-color-scheme:dark){body{color:#ddd;background:#16181c}a{color:#8cb4ff}}
h1{font-size:22px;margin:0 0 4px}h1 span{color:#4a7c3a}.p{color:#777;font-size:13px;margin-bottom:16px;word-break:break-all}
ul{list-style:none;padding:0;margin:0;border-top:1px solid #8883}li{padding:6px 4px;border-bottom:1px solid #8883}
li.d a{font-weight:600}li.f{color:#888}button{font:inherit;padding:5px 12px;border-radius:6px;border:1px solid #8886;background:#4a7c3a;color:#fff;cursor:pointer}
</style></head><body><h1><span>Sagebrush</span> notebooks</h1><div class="p">${esc(join(dir, rel))}</div>
<p><button id="new">New notebook</button></p><ul>${up}${rows.join("") || '<li class="f">No notebooks here yet.</li>'}</ul>
<script>document.getElementById("new").onclick=async()=>{let n=prompt("Name of the new notebook","Untitled.ipynb");if(!n)return;if(!/\\.ipynb$/i.test(n))n+=".ipynb";
const p=${htmlJson(rel)}?${htmlJson(rel)}+"/"+n:n;location.href="/nb/"+encodeURIComponent(p).replace(/%2F/g,"/");};</script></body></html>`;
  };

  const server = http.createServer(async (req, res) => {
    try {
      // (its own host and port only; and a browser's request only from its own pages: another page, on another
      // port of this computer too (the cookie is for the host, whatever the port), never reaches it)
      const host = req.headers.host ?? "";
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) { res.writeHead(403).end("forbidden host"); return; }
      // (a link to a page of it may be followed from anywhere: the URL with the token is opened from a terminal,
      // which may be another site's page; it shows the page, which no other page can read)
      const origin = req.headers.origin, site = req.headers["sec-fetch-site"];
      // (the path, decoded once: what these checks look at is what the routes below are given.  An encoded slash
      // or backslash, a malformed escape, or a dot segment left after decoding is no path of this server's)
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (/%(2f|5c)/i.test(url.pathname)) { res.writeHead(400, { "Content-Type": "text/plain" }).end("bad path\n"); return; }
      let path: string;
      try { path = decodeURIComponent(url.pathname); } catch { res.writeHead(400, { "Content-Type": "text/plain" }).end("bad path\n"); return; }
      if (/(^|\/)\.\.?(\/|$)/.test(path) || path.includes("\\")) { res.writeHead(400, { "Content-Type": "text/plain" }).end("bad path\n"); return; }
      // (only a top-level navigation to one of its pages, never to its API, nor in another page's frame)
      const opened = (req.method === "GET" || req.method === "HEAD") && req.headers["sec-fetch-mode"] === "navigate" && req.headers["sec-fetch-dest"] === "document" && !/(^|\/)api(\/|$)/i.test(path);
      if ((origin !== undefined && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) || (!opened && site !== undefined && site !== "same-origin" && site !== "none")) {
        res.writeHead(403, { "Content-Type": "text/plain" }).end("forbidden: not this server's own page\n");
        return;
      }
      const cookie = /(?:^|;\s*)sagebrush_token=([0-9a-f]+)/.exec(req.headers.cookie ?? "")?.[1];
      if (url.searchParams.get("token") === token) {
        // trade the token in the URL for a cookie, and drop it from the address bar
        res.writeHead(302, { "Set-Cookie": `sagebrush_token=${token}; Path=/; HttpOnly; SameSite=Strict`, Location: url.pathname });
        res.end();
        return;
      }
      if (cookie !== token) { res.writeHead(403, { "Content-Type": "text/plain" }).end("Open the URL with the token that `sagebrush notebook` printed.\n"); return; }
      // (`path`, decoded above; its routes' patterns match any character, U+2028 and U+2029 too: the "s" flag)
      const method = req.method ?? "GET";

      // the API
      if (/^\/(?:nb\/.+?\.ipynb\/)?api\/file$/is.test(path)) {
        const p = inside(url.searchParams.get("path"));
        if (!p) { res.writeHead(400).end("bad path"); return; }
        if (method === "GET") {
          // (a notebook not saved yet: no content, which its page reads as a new one; not an error the browser reports)
          if (!existsSync(p)) { res.writeHead(204, { "Cache-Control": "no-store" }).end(); return; }
          if (!statSync(p).isFile()) { res.writeHead(400).end("not a file"); return; }
          // read before the headers: a read error still gets a response
          const data = readFileSync(p);
          res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(data);
        } else if (method === "PUT") {
          const data = await body(req);
          // (checked again now that the body is here: a link in the path changed while it came is seen, the correctness review's
          // LOCAL-CONTAIN-2; and written in the folder's real path, as checked, not through the path as given)
          const q = inside(url.searchParams.get("path"));
          if (!q) { res.writeHead(400).end("bad path"); return; }
          mkdirSync(dirname(q), { recursive: true });
          let folder: string;
          try { folder = realpathSync(dirname(q)); } catch { res.writeHead(400).end("bad path"); return; }
          if (!under(folder, rdir)) { res.writeHead(400).end("bad path"); return; }
          // (whole or not at all: a fresh temporary file made exclusively, every byte written and flushed, then renamed
          // over the notebook; a failure leaves it as it was: src/fs-write.ts, the correctness review's LOCAL-CONTAIN-1 and 3)
          try { writeReplacing(folder, basename(q), data); } catch (e: any) { res.writeHead(500).end(String(e?.message ?? e)); return; }
          res.writeHead(200).end("ok");
        } else res.writeHead(405).end();
        return;
      }
      // a notebook renamed, as its page's title is edited (William's B2): POST api/rename?path=OLD&to=NEW, both .ipynb
      // in the same folder, that folder really inside DIR (its real path: no symbolic link out, the correctness review's LOCAL-RENAME-1),
      // the notebook itself no symbolic link. Never over another file and never losing one: fs-move.ts (a taken name is
      // 409, also one made meanwhile; a save of OLD by another program during the move is left as it is). A notebook not
      // saved yet has nothing to move: the new name is only checked free. Answers {path} (relative to DIR) and whether
      // it moved.
      // (every refusal is {code, message}: "exists" a taken name, which a page may try again with another; "kept" the
      // file left at its staging name, `stage` (another program made both names meanwhile: never try again, say it;
      // the correctness review's LOCAL-RENAME-3 recovery); "bad", "failed")
      if (/^\/(?:nb\/.+?\.ipynb\/)?api\/rename$/is.test(path)) {
        const refuse = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
          res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify({ code, message, ...extra }));
        if (method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return; }
        const from = inside(url.searchParams.get("path")), to = inside(url.searchParams.get("to"));
        if (!from || !to || !/\.ipynb$/i.test(from) || !/\.ipynb$/i.test(to) || dirname(from) !== dirname(to) || basename(to).length > 255) return void refuse(400, "bad", "bad path");
        const real = (p: string) => { try { return realpathSync(p); } catch { return null; } };
        const rdir = real(dir), rfolder = real(dirname(from));
        if (!rdir || !rfolder || !(rfolder === rdir || rfolder.startsWith(rdir.endsWith(sep) ? rdir : rdir + sep))) return void refuse(400, "bad", "bad path: its folder isn't inside the directory");
        if (isLink(from)) return void refuse(400, "bad", "bad path: a symbolic link isn't renamed here");
        const answer = (moved: boolean) => res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify({ path: relative(dir, to), moved }));
        if (from === to) return void answer(false);
        if (existsSync(to) || isLink(to)) return void refuse(409, "exists", "a file of that name is there");
        if (!existsSync(from)) return void answer(false);
        try { moveNoReplace(from, to); } catch (e: any) {
          const code = e instanceof MoveError ? e.code : "failed";
          if (code === "missing") return void answer(false);
          if (code === "kept") return void refuse(409, "kept", String(e.message), { stage: relative(dir, e.stage) });
          return void refuse(code === "exists" ? 409 : 500, code, String(e?.message ?? e));
        }
        return void answer(true);
      }
      const m = /^\/(?:nb\/.*\/)?api\/session\/([\w-]+)\/(events|send|interrupt|stop)$/s.exec(path);
      if (m) {
        const [, sid, what] = m;
        if (what === "events") {
          if (method !== "GET") { res.writeHead(405, { Allow: "GET" }).end(); return; }
          // the notebook's directory: from the page's address (…/nb/<path>/api/…)
          const nb = /^\/nb\/(.*)\/api\//s.exec(path)?.[1] ?? "";
          const last = ended.get(sid);
          if (last) {
            res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" }).end(last.unread.splice(0).join("") + `data: ${JSON.stringify({ ended: last.why })}\n\n`);
            return;
          }
          const s = sessions.get(sid) ?? startSession(sid, dirname(inside(nb) ?? join(dir, "x")));
          clearTimeout(s.timer);
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
          res.write(": sagebrush\n\n");
          for (const line of s.backlog.splice(0)) res.write(line);
          s.clients.add(res);
          req.on("close", () => {
            s.clients.delete(res);
            // a page that went away (and did not come back): stop its Python; one that comes back later is told
            if (!s.clients.size) s.timer = setTimeout(() => endedSession(sid, "Python was stopped, as this page was away for more than 30 seconds: its variables are gone."), AWAY_MS);
          });
          return;
        }
        if (method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return; }
        const s = sessions.get(sid);
        const last = ended.get(sid);
        if (last) { res.writeHead(410, { "Content-Type": "text/plain; charset=utf-8" }).end(last.why); return; }
        if (!s) { res.writeHead(404).end("no such session"); return; }
        if (what === "send") s.worker.post(JSON.parse((await body(req)).toString("utf8")));
        else if (what === "interrupt") {
          const { upTo } = JSON.parse((await body(req)).toString("utf8"));
          s.worker.interrupt(Number(upTo));
        } else endSession(sid);
        res.writeHead(200).end("ok");
        return;
      }
      // a directory
      if (path === "/" || path.startsWith("/tree")) {
        const rel = path.replace(/^\/tree\/?/, "").replace(/\/+$/, "");
        const p = inside(rel);
        if (!p || !existsSync(p) || !statSync(p).isDirectory()) { res.writeHead(404).end("no such directory"); return; }
        res.writeHead(200, { "Content-Type": TYPES.html, "Cache-Control": "no-store" }).end(listing(rel, p));
        return;
      }
      // a notebook: the page, told where its file is (its scripts load relative
      // to /nb/<path>/, so they are served under any /nb/ prefix)
      const nbm = /^\/nb\/(.+?\.ipynb)(\/.*)?$/is.exec(path);
      if (nbm && !nbm[2]) {
        // …/nb/a.ipynb -> …/nb/a.ipynb/ (relative URLs then resolve beneath it)
        res.writeHead(302, { Location: "/nb/" + encodeURIComponent(nbm[1]).replace(/%2F/g, "/") + "/" }).end();
        return;
      }
      const rest = nbm ? nbm[2].slice(1) : path.slice(1);
      if (nbm && rest === "") {
        if (!inside(nbm[1])) { res.writeHead(400).end("bad path"); return; }
        // (extras: the LaTeX editor and the examples gallery, where this build's sidecar is here)
        const local = { path: nbm[1], name: basename(nbm[1]), dir: relative(dir, dirname(inside(nbm[1])!)), extras: sideHere() };
        // (without the site's web app manifest: this page is no app to install, and a browser fetches a manifest
        // without its cookie, so it would only be refused)
        const page = asset("index.html")!.toString("utf8").replace("<head>", `<head><script>window.__SAGEBRUSH_LOCAL__=${htmlJson(local)};</script>`)
          .replace(/<link rel="manifest"[^>]*>\n?/, "");
        res.writeHead(200, { "Content-Type": TYPES.html, "Cache-Control": "no-store" }).end(page);
        return;
      }
      // (the sidecar's names, exactly: GET and HEAD only; each with its type, never sniffed)
      if (SIDE && Object.hasOwn(SIDE.files, rest)) {
        // (GET and HEAD only; anything else is no file of this server's: 404, the security review's rule)
        if (method !== "GET" && method !== "HEAD") { res.writeHead(404).end("not found"); return; }
        const r = sideRead(rest);
        if (!r) { res.writeHead(404).end("not found"); return; }
        const h: Record<string, string> = { "Content-Type": r.entry.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache" };
        if (r.entry.kind === "page") Object.assign(h, { "Content-Security-Policy": examplePageCsp(host), "X-Frame-Options": "SAMEORIGIN" });
        else if (r.entry.kind === "data") h["Content-Security-Policy"] = "sandbox; default-src 'none'";
        res.writeHead(200, h).end(method === "HEAD" ? undefined : r.bytes);
        return;
      }
      if (ASSETS.includes(rest) || /^katex\/[\w.\-\/]+$/.test(rest)) {
        const data = asset(rest);
        if (data) { res.writeHead(200, { "Content-Type": typeOf(rest), "Cache-Control": "no-cache" }).end(data); return; }
      }
      res.writeHead(404).end("not found");
    } catch (e: any) {
      if (!res.headersSent) res.writeHead(500).end(String(e?.message ?? e));
    }
  });

  // the first free port from the one asked for
  for (let tries = 0; ; tries++) {
    const ok = await new Promise<boolean>((res, rej) => {
      server.once("error", (e: any) => (e.code === "EADDRINUSE" && tries < 50 ? res(false) : rej(e)));
      server.listen(port, "127.0.0.1", () => res(true));
    });
    if (ok) break;
    port++;
  }
  const url = `http://127.0.0.1:${port}/?token=${token}`;
  process.stdout.write(`Sagebrush notebook: serving ${dir}\n  ${url}\n(Ctrl-C stops it)\n`);
  if (browser) openBrowser(url);
  process.on("SIGINT", () => { for (const sid of [...sessions.keys()]) endSession(sid); process.exit(0); });
}

function openBrowser(url: string) {
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try {
    const p = spawn(cmd as string, args as string[], { stdio: "ignore", detached: true });
    p.on("error", () => {});
    p.unref();
  } catch {
    // no browser here: the URL was printed
  }
}

export const isNotebookWorker = () => !!workerData?.sagebrushNotebook;
