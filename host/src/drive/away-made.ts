// Folders that a program makes again (node_modules, a Python environment, cargo's target): whether all that lies in one is what that program put
// there, as it put it there. Only then may one be left out of a copy or cleaned; else it's stored like everything else. This only looks.
//   - node_modules, package by package: it has to be on the installer's own list, in that version and with a sum, so it can be fetched again. Then by
//     times: each of a file's two against its own kind, of its package's package.json, of the middle of the package's files, and of the installer's
//     record. A folder in a package counts by its time too: a file taken out of it leaves nothing else. And the project's own lock file has to name it
//     in that version: one installed by hand is on the installer's list alone. (An older file in a package, or a second time that's later, is a change too. A copy of the whole project renews all second times, and the
//     first ones still tell.) What starts a command is a link, or a file of the one form that the others have.
//   - Python: each file against the sum in its package's RECORD. It's read for that. What has no sum has the time when the environment was made.
//   - target: by the names that cargo makes. It has no record, and each build changes it.
// What can't be told counts as changed: a node_modules without such a list (yarn's, bun's) isn't clean.
// Not seen, and to be said where it matters (so the question says: "Changes you made inside node_modules yourself aren't kept"): a change within the
// minute after the install; a file taken out of a package's top folder before the installer made a node_modules in it; any change by hand once the project was copied without its times (cp -r), as nothing on the disk shows it any more; one in a package's file with its first date set back, once a copy
// of the project has renewed the second; what lies in a tool's cache (.cache, .vite: they're named in `caches`, and with `all` one of those isn't clean); and whether the lock file is
// committed as it lies there: that's the caller's to look at.
import { createHash } from "node:crypto";
import { closeSync, constants, lstatSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, type Dirent, type Stats } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { under } from "../files/place.ts";

const GRACE_MS = 60_000, NAMED = 20;
/** clean: nothing in it is anybody's but that program's. changed: another content than it had, or later than the rest. added: nothing of that program's.
 *  record: what it would be held against isn't there. unread: it can't be read */
export type MadeWhy = "changed" | "added" | "record" | "unread";
export type Made = { clean: boolean; names: { path: string; why: MadeWhy }[]; total: number; files: number; /** a tool's caches in it that aren't empty: whether something of somebody's own is there can't be told, so the question names them */ caches: string[] };
export type MadeOptions = {
  /** nobody is asked (the switch): a tool's cache isn't clean either, as nobody can say that nothing of theirs is in it */
  all?: boolean;
  /** node_modules: the project's lock file. Without it: the nearest at or above its folder, not above a git repository's top. None: not clean */ lock?: string;
  /** node_modules: where it lay by the lock file, if it was moved since */ was?: string;
  signal?: AbortSignal;
  /** tests only */ grace?: number;
};

const begin = (): Made & { no(path: string, why: MadeWhy): void } => { const m = { clean: true, names: [] as Made["names"], total: 0, files: 0, caches: [] as string[], no(path: string, why: MadeWhy) { m.clean = false; m.total++; if (m.names.length < NAMED) m.names.push({ path: path || ".", why }); } }; return m; };
const end = ({ no: _, ...m }: ReturnType<typeof begin>): Made => m;
const list = (d: string) => readdirSync(d, { withFileTypes: true });
/** Every few thousand files the others get their turn, and a stop is heard */
const turns = (o: MadeOptions) => { let n = 0; return async () => { if (++n % 2000) return; o.signal?.throwIfAborted(); await new Promise((r) => setImmediate(r)); }; };

/** the installers' own files right in node_modules, and what tools keep there and make again by themselves */
const RECORDS = [".modules.yaml", ".package-lock.json"], OWN = new Set([...RECORDS, ".yarn-integrity", ".yarn-state.yml", ".pnpm-workspace-state.json", ".pnpm-workspace-state-v1.json"]), CACHES = new Set([".cache", ".vite", ".vite-temp"]);

type Npm = Map<string, { version: string; inner: boolean }>;
const text = (p: string) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
/** What an npm list has below `at` that could be fetched again, with a sum: by the package's place there. null: no such list */
function npmOf(t: string, at: string): Npm | null {
  try {
    const all = (JSON.parse(t) as { packages: Record<string, { version?: unknown; resolved?: unknown; integrity?: unknown; inBundle?: unknown; link?: unknown }> }).packages, l: Npm = new Map();
    for (const [p, x] of Object.entries(all)) if (p.startsWith(`${at}/`) && !x.link && typeof x.version === "string" && (x.inBundle === true || (typeof x.integrity === "string" && typeof x.resolved === "string" && /^https?:/.test(x.resolved)))) l.set(p.slice(at.length + 1), { version: x.version, inner: x.inBundle === true });
    return l;
  } catch { return null; }
}
/** The same for a list of pnpm's: by name@version */
function pnpmOf(t: string): Set<string> | null {
  const from = t.search(/^packages:\s*$/m); if (from < 0) return null;
  const part = t.slice(from + 9).replace(/\r/g, "").split(/^\S/m)[0], l = new Set<string>();
  for (const m of part.matchAll(/^ {2}(?:'([^'\n]+)'|"([^"\n]+)"|([^\s'"][^\n]*?)):\n {4}resolution: \{([^}\n]*)\}/gm)) if (/(^|[\s,])integrity: /.test(m[4]) && !/tarball: ['"]?file:/.test(m[4])) l.add((m[1] ?? m[2] ?? m[3]).replace(/^\//, "").replace(/\(.*$/, ""));
  return l;
}
/** The project's lock file of one of these names */
function lockOf(home: string, names: string[]): string | null {
  const is = (p: string) => { try { return lstatSync(p).isFile(); } catch { return false; } };
  for (let d = resolve(home); ; d = dirname(d)) {
    for (const n of names) if (is(join(d, n))) return join(d, n);
    let top = false; try { lstatSync(join(d, ".git")); top = true; } catch {}
    if (top || dirname(d) === d) return null;
  }
}
/** What the installer has on its own list, and what the project's lock file has, for a node_modules */
function listsOf(dir: string, o: MadeOptions): { npm: Npm | null; pnpm: Set<string> | null; npmLock: Npm | null; pnpmLock: Set<string> | null } {
  const was = resolve(o.was ?? dir), home = dirname(was), npm = npmOf(text(join(dir, ".package-lock.json")), "node_modules"), pnpm = pnpmOf(text(join(dir, ".pnpm/lock.yaml")));
  const of = (names: string[]) => (o.lock === undefined ? lockOf(home, names) : names.includes(basename(o.lock)) ? resolve(o.lock) : null), a = npm && of(["npm-shrinkwrap.json", "package-lock.json"]), b = pnpm && of(["pnpm-lock.yaml"]);
  return { npm, pnpm, npmLock: a ? npmOf(text(a), relative(dirname(a), was)) : null, pnpmLock: b ? pnpmOf(text(b)) : null };
}
/** pnpm's own start of a command: what differs from one to the next left out, and what it starts. null: no such file */
function starts(path: string): { form: string; to: string[] } | null {
  let t: string; try { if (lstatSync(path).size > 65_536) return null; t = readFileSync(path, "utf8"); } catch { return null; }
  if (!/^#!\/bin\/sh\n/.test(t) || !/\bbasedir=/.test(t)) return null;
  const to = [...t.matchAll(/^\s*exec .*?\$basedir\w*"?\/'?"?([^'"\n]+)['"]/gm)].map((m) => m[1]).filter((x) => x !== "node" && x !== "node.exe");
  // (paths: what's in single quotes, in NODE_PATH, and in the last line; and the program that it's started with)
  const form = t.replace(/'[^'\n]*'/g, (q) => (/[/]/.test(q) && !/^'s,/.test(q) ? "'P'" : q)).replace(/NODE_PATH="[^"\n]*"/g, "NODE_PATH=P").replace(/^# cmd-shim-target=.*$/m, "#T").replace(/^(\s*exec )[\w.-]+( .*)$/gm, "$1X$2").replace(/"\$basedir\/[\w./@+-]+"/g, "B").replace(/command -v [\w.-]+/g, "command -v X");
  return { form, to };
}
type F = { rel: string; /** its two times; the second is null where it says nothing */ m: number; c: number | null; /** no second name in a store */ one: boolean };
const middle = (l: number[]) => (l.length ? [...l].sort((a, b) => a - b)[(l.length - 1) >> 1] : null);

/** `dir`: a node_modules */
export async function nodeMade(dir: string, o: MadeOptions = {}): Promise<Made> {
  const m = begin(), grace = o.grace ?? GRACE_MS, turn = turns(o), home = dirname(dir), { npm, pnpm, npmLock, pnpmLock } = listsOf(dir, o);
  const later = (a: number | null, b: number | null) => a !== null && b !== null && a > b + grace;
  const record = RECORDS.flatMap((n) => { try { const s = lstatSync(join(dir, n)); return s.isFile() ? [s] : []; } catch { return []; } });
  // (two installers' records: the earlier one)
  const whole = record.length ? { m: Math.min(...record.map((s) => s.mtimeMs)), c: Math.min(...record.map((s) => s.ctimeMs)) } : null;
  if (!whole || !(npm && npmLock || pnpm && pnpmLock)) m.no("", "record");
  type Pack = { rel: string; files: F[]; links: string[]; /** its folders, itself first, and when something last came or went right in each */ dirs: { rel: string; m: number }[] };
  const stack: { rel: string; /** none: right in a node_modules, or in an installer's own folder */ of: Pack | null; modules: boolean; scope?: boolean; store?: boolean }[] = [{ rel: "", of: null, modules: true }], packs: Pack[] = [], bins: F[] = [];
  const out = (p: string) => { try { return !under(resolve(dirname(join(dir, p)), readlinkSync(join(dir, p))), home); } catch { return true; } };
  while (stack.length) {
    const { rel, of, modules, scope, store } = stack.pop()!; let l: Dirent[];
    try { l = list(join(dir, rel)); if (of) of.dirs.push({ rel, m: lstatSync(join(dir, rel)).mtimeMs }); } catch { m.no(rel, "unread"); continue; }
    for (const e of l) {
      const p = rel ? `${rel}/${e.name}` : e.name, abs = join(dir, p);
      await turn();
      // (one that leads out of the project isn't an installer's: somebody linked a folder of their own in)
      if (e.isSymbolicLink()) { if (of) of.links.push(p); else if (out(p)) m.no(p, "added"); continue; }
      if (e.isDirectory()) {
        if (of) stack.push({ rel: p, of, modules: false });
        // (nobody is asked: what a tool keeps can't be told from a file of somebody's own)
        else if (modules && !scope && !store && CACHES.has(e.name)) { let any = true; try { any = list(abs).length > 0; } catch {} if (any) { m.caches.push(p); if (o.all) m.no(p, "added"); } }
        // (.pnpm/NAME@1.0.0/node_modules/NAME)
        else if (modules && !scope && e.name === ".pnpm") stack.push({ rel: p, of: null, modules: false, store: true });
        else if (store) stack.push({ rel: p, of: null, modules: e.name === "node_modules", store: e.name !== "node_modules" });
        else if (modules && !scope && e.name === ".bin") stack.push({ rel: p, of: null, modules: false });
        else if (modules && !scope && e.name.startsWith("@")) stack.push({ rel: p, of: null, modules: true, scope: true });
        else if (modules && !e.name.startsWith(".")) { const x: Pack = { rel: p, files: [], links: [], dirs: [] }; packs.push(x); stack.push({ rel: p, of: x, modules: false }); }
        else m.no(p, "added");
        continue;
      }
      m.files++;
      if (!e.isFile()) { m.no(p, "added"); continue; }
      let s: Stats; try { s = lstatSync(abs); } catch { m.no(p, "unread"); continue; }
      // (only in pnpm's folder is a second name the store's: linking there moves a file's second time)
      const one = s.nlink === 1 || !p.startsWith(".pnpm/"), f: F = { rel: p, m: s.mtimeMs, c: one ? s.ctimeMs : null, one };
      if (of) of.files.push(f);
      else if (basename(rel) === ".bin") bins.push(f);
      else if (!((OWN.has(e.name) && modules && !scope) || p === ".pnpm/lock.yaml")) m.no(p, "added");
    }
  }
  /** Whether the installer has this very package, at this place, on its list */
  const listed = (rel: string, inOne: string | null): boolean => {
    let is: { name?: unknown; version?: unknown }; try { is = JSON.parse(readFileSync(join(dir, rel, "package.json"), "utf8")); } catch { return false; }
    const x = npm?.get(rel);
    if (x) return is.version === x.version && npmLock?.get(rel)?.version === x.version && (!x.inner || inOne !== null || /\/node_modules\//.test(rel));
    const q = /^\.pnpm\/([^/]+)\/node_modules\/((?:@[^/]+\/)?[^/@.][^/]*)(\/node_modules\/.+)?$/.exec(rel);
    if (!pnpm || !q) return false;
    const as = `${q[2].replace("/", "+")}@`, version = q[1].startsWith(as) ? q[1].slice(as.length).split(/[_(]/)[0] : "";
    if (!version || !pnpm.has(`${q[2]}@${version}`) || !pnpmLock?.has(`${q[2]}@${version}`)) return false;
    if (!q[3]) return is.name === q[2] && is.version === version;
    // (one that a package brings with it, and says so)
    try { const by = JSON.parse(readFileSync(join(dir, inOne!, "package.json"), "utf8")) as { bundledDependencies?: unknown; bundleDependencies?: unknown }, b = by.bundledDependencies ?? by.bundleDependencies; return b === true || (Array.isArray(b) && b.length > 0); } catch { return false; }
  };
  for (const x of packs) {
    // (a node_modules right in a package has packages of its own, each with its own time)
    const inner = new Map<string, Pack>(), mine: Pack = { rel: x.rel, files: [], links: [], dirs: [] };
    for (const f of x.files) {
      const at = innermost(f.rel, x.rel);
      if (f.rel.startsWith(`${at}/node_modules/.bin/`)) { bins.push(f); continue; }
      let k = at === x.rel ? mine : inner.get(at); if (!k) inner.set(at, (k = { rel: at, files: [], links: [], dirs: [] }));
      k.files.push(f);
    }
    // (a node_modules in it is the installer's, which puts packages there later too: what's in that is known by name)
    for (const g of x.dirs) { const at = innermost(`${g.rel}/x`, x.rel), k = at === x.rel ? mine : inner.get(at); if (k && !/^\/node_modules(\/(@[^/]+|\.bin))?$/.test(g.rel.slice(at.length))) k.dirs.push(g); }
    // (packages have no links in them: only what's installed right in its node_modules may be one)
    for (const p of x.links) { const at = innermost(`${p}/x`, x.rel), own = at === p ? innermost(dirname(p), x.rel) : at, r = p.slice(own.length + 1); if (!/^node_modules\/((@[^/]+\/)?[^/.@][^/]*|\.bin\/[^/]+)$/.test(r) || out(p)) m.no(p, "added"); }
    for (const k of [mine, ...inner.values()]) {
      const own = k.files.find((f) => f.rel === `${k.rel}/package.json`);
      if (!own || !listed(k.rel, k === mine ? null : x.rel)) { m.no(k.rel, "added"); continue; }
      const mid = middle(k.files.map((f) => f.m))!, midC = middle(k.files.flatMap((f) => (f.c === null ? [] : [f.c])));
      // (a file that's earlier than its package was brought from elsewhere with its own date. In pnpm's store the same file may have come with an earlier package:
      // there each is held against the package's folder, made at the install. A change in place leaves that as it was, and one by another way has no second name)
      const made = k.dirs.find((g) => g.rel === k.rel)?.m ?? null;
      for (const f of k.files) if (later(f.m, own.m) || (f.one ? later(f.m, mid) : made === null || later(f.m, made)) || later(f.c, own.c) || later(f.c, midC) || (f.one && (later(own.m, f.m) || later(mid, f.m)))) m.no(f.rel, "changed");
      if (whole && (later(own.m, whole.m) || later(mid, whole.m) || later(own.c, whole.c) || later(midC, whole.c))) m.no(k.rel, "changed");
      else {
        // (something came or went in it since: held against the record, the middle of its files' second times, and in pnpm's folder against the one it lies in, made with it.
        //  A node_modules that the installer made in it later moves its time too)
        let nest: number | null = null; try { nest = lstatSync(join(dir, k.rel, "node_modules")).birthtimeMs || null; } catch {}
        let up: number | null = null; if (k === mine && k.rel.startsWith(".pnpm/")) try { up = lstatSync(dirname(join(dir, k.rel))).mtimeMs; } catch {}
        for (const g of k.dirs) if ((whole && later(g.m, whole.m)) || (later(g.m, midC) && !(g.rel === k.rel && nest !== null && !later(g.m, nest))) || (g.rel === k.rel && later(g.m, up))) m.no(g.rel, "changed");
      }
    }
  }
  // (what starts a command is a link, or a file of pnpm's: they're all of one form, so one that has no like isn't told from somebody's own)
  const forms = bins.map((f) => starts(join(dir, f.rel))), many = new Map<string, number>(); for (const f of forms) if (f) many.set(f.form, (many.get(f.form) ?? 0) + 1);
  bins.forEach((f, i) => {
    const s = forms[i], here = dirname(join(dir, f.rel));
    if (!s || !pnpm || (many.get(s.form) ?? 0) < 2 || !s.to.length || s.to.some((t) => !under(resolve(here, t), home))) m.no(f.rel, "added");
    else if (whole && (later(f.m, whole.m) || later(f.c, whole.c))) m.no(f.rel, "changed");
  });
  return end(m);
}
/** The package that a file in the package `of` belongs to: `of`, or one in a chain of node_modules that lie right in each other's packages. (Some packages
 *  carry a node_modules further down, for their own tests: those are files like any other) */
function innermost(file: string, of: string): string {
  let at = of;
  for (;;) {
    const l = file.slice(at.length + 1).split("/");
    if (l[0] !== "node_modules" || l.length < 3 || l[1].startsWith(".")) return at;
    const n = l[1].startsWith("@") ? 3 : 2;
    if (l.length <= n) return at;
    at = `${at}/${l.slice(0, n).join("/")}`;
  }
}

/** what makes an environment, beside its packages */
const VENV = new Set(["pyvenv.cfg", ".gitignore", ".lock", "CACHEDIR.TAG"]), STARTS = /^(activate(\.\w+)?|Activate\.ps1|deactivate\.bat|activate_this\.py|pydoc\.bat)$/;
function sumOf(path: string): string {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)), h = createHash("sha256"), b = Buffer.alloc(1 << 20);
  try { for (;;) { const k = readSync(fd, b, 0, b.length, null); if (k <= 0) break; h.update(b.subarray(0, k)); } } finally { closeSync(fd); }
  return h.digest("base64url");
}
const LINKS = /^bin\/(python[\d.]*|𝜋thon)$/u;
/** One line of RECORD: path, sum, size; a path with a comma or a quote in it is quoted */
const recordLine = (l: string): [string, string] | null => { const q = /^"((?:[^"]|"")*)",([^,]*),/.exec(l), p = q ? null : /^([^,"]+),([^,]*),/.exec(l); return q ? [q[1].replace(/""/g, '"'), q[2]] : p ? [p[1], p[2]] : null; };

/** `dir`: an environment, with pyvenv.cfg in it */
export async function pythonMade(dir: string, o: MadeOptions = {}): Promise<Made> {
  const m = begin(), turn = turns(o), files: string[] = [], links: string[] = [], stack = [""];
  try { if (!lstatSync(join(dir, "pyvenv.cfg")).isFile()) throw 0; } catch { m.no("", "record"); return end(m); }
  while (stack.length) {
    const rel = stack.pop()!; let l: Dirent[]; try { l = list(join(dir, rel)); } catch { m.no(rel, "unread"); continue; }
    for (const e of l) { const p = rel ? `${rel}/${e.name}` : e.name; await turn(); if (e.isDirectory()) stack.push(p); else if (e.isFile()) files.push(p); else if (e.isSymbolicLink()) links.push(p); else m.no(p, "added"); }
  }
  const sums = new Map<string, string>(), there = new Set(files);
  for (const p of files) if (/(^|\/)[^/]+\.dist-info\/RECORD$/.test(p)) {
    const base = dirname(dirname(p)); let t: string; try { t = readFileSync(join(dir, p), "utf8"); } catch { m.no(p, "unread"); continue; }
    sums.set(p, "own");
    // (installed from a folder or a file of the person's, not from an index: its packages' maker writes that down)
    if (there.has(`${dirname(p)}/direct_url.json`)) m.no(dirname(p), "added");
    for (const l of t.split(/\r?\n/)) if (l) { const r = recordLine(l), at = r && join(base, r[0]); if (at && !at.startsWith("..") && !at.startsWith("/") && r![1]) sums.set(at, r![1]); }
  }
  // (these have no sums. They're made in one moment with the environment: one with another time isn't as it was made)
  const loose = files.filter((p) => !sums.has(p) && (VENV.has(p) || (/^(bin|Scripts)\/[^/]+$/.test(p) && STARTS.test(basename(p))))), base = [...loose.filter((p) => p.includes("/")), ...links.filter((p) => LINKS.test(p))];
  { const at = [...new Set([...loose, ...base])].flatMap((p) => { try { const s = lstatSync(join(dir, p)); return [{ p, m: s.mtimeMs, c: s.ctimeMs }]; } catch { m.no(p, "unread"); return []; } }), mm = middle(at.map((x) => x.m)), mc = middle(at.map((x) => x.c)), grace = o.grace ?? GRACE_MS;
    if (!base.length) m.no("pyvenv.cfg", "record");
    for (const x of at) if (Math.abs(x.m - mm!) > grace || Math.abs(x.c - mc!) > grace) m.no(x.p, "changed"); }
  for (const p of files) {
    await turn(); m.files++;
    const s = sums.get(p), n = basename(p);
    if (s === "own" || VENV.has(p) || (/^(bin|Scripts)\/[^/]+$/.test(p) && STARTS.test(n) && !s)) continue;
    // (Python writes these by itself, beside the source that they're of)
    const c = /^(.*)\/__pycache__\/([^/]+?)\.[\w-]+?(\.opt-\d)?\.pyc$/.exec(p);
    if (c && there.has(`${c[1]}/${c[2]}.py`)) continue;
    if (!s) { m.no(p, "added"); continue; }
    if (!s.startsWith("sha256=")) { m.no(p, "record"); continue; }
    try { if (sumOf(join(dir, p)) !== s.slice(7).replace(/=+$/, "")) m.no(p, "changed"); } catch { m.no(p, "unread"); }
  }
  for (const p of links) if (!(p === "lib64" || LINKS.test(p))) m.no(p, "added");
  return end(m);
}

const ENDS = /\.(exe|rlib|so|dylib|dll|a|lib|wasm|rmeta|pdb)$/, HASHED = /^(lib)?[\w.-]+-[0-9a-f]{16}(\.[\w.-]+)?$/, SESSION = /^[\w.-]+-[0-9a-z]{12,14}$/, TRIPLE = /^[a-z0-9_.]+(-[a-z0-9_.]+){1,4}$/;
/** `dir`: a target folder of cargo's */
export async function cargoMade(dir: string, o: MadeOptions = {}): Promise<Made> {
  const m = begin(), turn = turns(o), ls = (rel: string): Dirent[] => { try { return list(join(dir, rel)); } catch { m.no(rel, "unread"); return []; } };
  const count = async (rel: string) => { const s = [rel]; while (s.length) { const d = s.pop()!; for (const e of ls(d)) { await turn(); if (e.isDirectory()) s.push(`${d}/${e.name}`); else m.files++; } } };
  try { if (!readFileSync(join(dir, "CACHEDIR.TAG"), "utf8").includes("cargo")) throw 0; } catch { m.no("", "record"); return end(m); }
  /** debug, release, or a profile of the person's own: known by what cargo keeps in each */
  const profile = async (rel: string) => {
    const made = new Set<string>(), rest: string[] = [];
    for (const e of ls(rel)) {
      const p = `${rel}/${e.name}`; await turn();
      if (e.isDirectory() && [".fingerprint", "incremental", "build"].includes(e.name)) { for (const x of ls(p)) if (x.isDirectory() && (e.name === "incremental" ? SESSION : HASHED).test(x.name)) await count(`${p}/${x.name}`); else m.no(`${p}/${x.name}`, "added"); }
      else if (e.isDirectory() && (e.name === "deps" || e.name === "examples")) { const l = ls(p), all = new Set(l.map((x) => x.name)); for (const x of l) {
        await turn(); m.files++; const q = `${p}/${x.name}`, stem = x.name.replace(ENDS, "").replace(/\.d$/, "");
        // (a library that other languages load has no number in its name there: known by the list of its sources beside it, and that by it)
        const plain = e.name === "deps" && (x.name.endsWith(".d") ? [...all].some((n) => ENDS.test(n) && n.replace(ENDS, "").replace(/^lib/, "") === stem) : ENDS.test(x.name) && all.has(`${stem.replace(/^lib/, "")}.d`));
        if (!x.isFile() || !(HASHED.test(x.name) || plain)) { if (e.name === "examples" && x.isFile()) rest.push(q); else m.no(q, "added"); continue; }
        try { const s = lstatSync(join(dir, q)); if (s.nlink > 1) made.add(`${s.dev} ${s.ino}`); } catch { m.no(q, "unread"); }
      } }
      else if (e.isFile()) { m.files++; if (!/^\.cargo-(build-|artifact-)?lock$/.test(e.name)) rest.push(p); }
      else m.no(p, "added");
    }
    // (what was built lies here by a second name of the file in deps, with the list of its sources beside it)
    const same = (p: string) => { try { const s = lstatSync(join(dir, p)); return s.nlink > 1 && made.has(`${s.dev} ${s.ino}`); } catch { return false; } };
    const built = new Set(rest.filter(same)), stems = new Set([...built].map((p) => p.replace(ENDS, "")));
    for (const p of rest) if (!built.has(p) && !(p.endsWith(".d") && stems.has(p.slice(0, -2)))) m.no(p, "added");
  };
  const top = async (rel: string, deep: boolean) => {
    for (const e of ls(rel)) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory() && !ls(p).length) continue;
      if (e.isDirectory() && ls(p).some((x) => x.name === ".fingerprint" && x.isDirectory())) await profile(p);
      else if (e.isDirectory() && !deep && TRIPLE.test(e.name)) await top(p, true);
      else if (e.isFile() && !deep && ["CACHEDIR.TAG", ".rustc_info.json", ".future-incompat-report.json"].includes(e.name)) m.files++;
      else if (e.isFile() && deep && e.name === "CACHEDIR.TAG") m.files++;
      else m.no(p, "added");
    }
  };
  await top("", false);
  return end(m);
}
