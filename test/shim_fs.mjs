// (node --import this: os and open() of a program run by the CLI are then the web build's, web/shims/fs.ts: its files in
// memory, or with SHIM_PAGE=1 those under /w a page's, kept by a small page of files with an identity and a revision, as
// web/test-term-fs.mjs's; with SHIM_WRITABLE=/some/tree only what is below that may be changed, and each path a change is
// asked for is printed, "may PATH". The runtime's own reads, its library's modules, stay node's)
import Module, { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../web/shims/fs.ts"), "utf8")
  .replace(/^import \{ (sha256Hex|gitBlobSha1) \} from .*$/gm, (_, n) => `const ${n} = (_d: Uint8Array): string => "";`)
  .replace(/^import \{ listingEpoch \} from .*$/m, "const listingEpoch = { n: 0 };");
const d = mkdtempSync(join(tmpdir(), "shim-fs-"));
let shim;
try {
  writeFileSync(join(d, "fs.mts"), src);
  shim = await import(join(d, "fs.mts"));
} finally {
  rmSync(d, { recursive: true, force: true });
}
shim.mkdirSync("/tmp", { recursive: true });
shim.__hooks.write = (fd, text) => (fd === 2 ? process.stderr : process.stdout).write(text);

const tree = process.env.SHIM_WRITABLE;
if (tree) shim.setWritable((p) => (process.stdout.write(`may ${p}\n`), p === tree || p.startsWith(tree + "/") || "refused"));

if (process.env.SHIM_PAGE) {
  const files = new Map(), folders = new Set(["/", "/w"]);
  let next = 1;
  const err = (code, m) => { throw Object.assign(new Error(m), { code }); };
  const add = (p, bytes) => (files.set(p, { fid: "f" + next++, rev: 1, bytes }), files.get(p));
  const parent = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
  const byFid = (fid) => [...files.values()].find((x) => x.fid === fid) ?? err("EBADF", "the file was removed");
  shim.mediate({
    request({ op, args: a }, { body } = {}) {
      const f = files.get(a.path);
      if (op === "stat") return f ? { json: { kind: "file", size: f.bytes.length, mtime: 1, fid: f.fid, rev: f.rev } } : folders.has(a.path) ? { json: { kind: "folder", size: 0, mtime: 1, fid: "d:" + a.path, rev: 0 } } : err("ENOENT", a.path);
      if (op === "list") return { json: [...files.keys(), ...folders].filter((k) => k !== a.path && parent(k) === a.path).map((k) => k.slice(a.path.length + (a.path === "/" ? 0 : 1))) };
      if (op === "open") return f ? { json: { fid: f.fid, rev: f.rev, size: f.bytes.length } } : err("ENOENT", a.path);
      if (op === "openw") {
        if (f && a.excl) err("EEXIST", a.path);
        if (!f && !a.create) err("ENOENT", a.path);
        const g = f ?? add(a.path, new Uint8Array(0));
        if (a.trunc && f) (g.bytes = new Uint8Array(0)), g.rev++;
        return { json: { fid: g.fid, rev: g.rev } };
      }
      if (op === "read") return { bytes: (a.fid === undefined ? f ?? err("ENOENT", a.path) : byFid(a.fid)).bytes.slice(a.pos ?? 0, (a.pos ?? 0) + (a.max ?? 2 ** 31)) };
      if (op === "write") {
        const g = a.fid === undefined ? f ?? add(a.path, new Uint8Array(0)) : byFid(a.fid);
        if (a.mode === "at" && g.rev !== a.rev) err("ESTALE", a.path);
        const at = a.mode === "replace" ? 0 : a.mode === "append" ? g.bytes.length : a.pos;
        const out = new Uint8Array(a.mode === "replace" ? body.length : Math.max(g.bytes.length, at + body.length));
        if (a.mode !== "replace") out.set(g.bytes);
        out.set(body, at);
        (g.bytes = out), g.rev++;
        return { json: { fid: g.fid, rev: g.rev, size: out.length } };
      }
      if (op === "remove") {
        for (const s of [files, folders]) for (const k of [...s.keys()]) if (k === a.path || (a.recursive && k.startsWith(a.path + "/"))) s.delete(k);
        return { json: true };
      }
      if (op === "rename") {
        for (const [k, v] of [...files]) if (k === a.from || k.startsWith(a.from + "/")) files.delete(k), files.set(a.to + k.slice(a.from.length), v);
        for (const k of [...folders]) if (k === a.from || k.startsWith(a.from + "/")) folders.delete(k), folders.add(a.to + k.slice(a.from.length));
        return { json: true };
      }
      if (op === "mkdir") {
        for (let p = a.path; a.recursive && p !== "/"; p = parent(p)) folders.add(p);
        return folders.add(a.path), { json: true };
      }
      if (op === "access") return { json: true };
      return err("EINVAL", op);
    },
  }, () => { throw new Error("stopped"); });
}

const web = createRequire(import.meta.url)("node:path") && { ...shim.default, ...shim };
const load = Module._load;
Module._load = function (request, parent, ...rest) {
  return request === "fs" && /[\\/]dist[\\/]src[\\/]runtime[\\/](modules|file-once)\.js$/.test(parent?.filename ?? "") ? web : load.call(this, request, parent, ...rest);
};
