// The computer's shared pages: a folder of Markdown pages by subject that the person names (none at first, and then nothing
// here is read). Its index.md goes with an agent's first message, and again once its context was compacted; a page's "At a
// glance" goes, once per version, with a message that clearly concerns it. All of it quoted, as material: every agent here
// with a shell can write in that folder, so nothing in it is anybody's word, and nothing that only some may see belongs there.
// The host only reads it. It never waits for it either: the pages are read on the side, every few seconds, and a message
// gets what was read last; while the folder's disk doesn't answer, it goes without.
// What's refused, as it's named and at each reading: a folder behind a link, one that other accounts can write in (itself,
// what's above it, or a page), and one on a disk of another computer, where nobody here can say who writes. And what
// agentFolders refuses an agent held to a folder (the home folder, hidden ones, the host's and the programs' own).
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { lstat, open, readdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { cutLine, oneLine, quoteBlock } from "./read.ts";

/** ino and when it was made: a disk's own number may be another after the computer started again */
export type Named = { path: string; ino: string; born: string };
export type Page = { name: string; title: string; glance: string; sum: string };
/** what was read: index.md and when it last changed, the pages, and what wasn't taken, each with why */
export type Read = { index: string; changed: number; pages: Page[]; left: string[] };

export const INDEX_MAX = 2000, GLANCE_MAX = 600, PAGES_A_MESSAGE = 2, FILE_MAX = 64 * 1024, FILES_MAX = 200;
/** how often the folder is looked at, and how long a look may take before messages go without it */
export const EVERY_MS = 10_000, PATIENCE_MS = 500;

/** which text it was (the log keeps it with each page that was given) */
export const sum = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
/** …and so many characters at most, cut at a line, which is said */
function cutLines(s: string, max: number): string {
  if (s.length <= max) return s;
  const ls = s.split("\n"), out: string[] = [];
  let n = 0;
  for (const l of ls) { if (n + l.length + 1 > max) break; out.push(l); n += l.length + 1; }
  return `${out.join("\n")}\n(cut here: ${ls.length - out.length} more lines in the file)`;
}
/** A file's text as it may be shown: no control nor invisible character, every kind of line break as one. */
const clean = (s: string) => s.replace(/^\ufeff/, "").replace(/\r\n|[\r\u0085\u2028\u2029\v\f]/g, "\n").replace(/[^\n\P{Cc}]/gu, " ").replace(/\p{Cf}+/gu, "").split("\n").map((l) => l.trimEnd()).join("\n").trim();

/** A page's title and its "At a glance": the paragraph that begins with these words in bold, or the one under that heading. */
export function parsePage(file: string, text: string): Page | null {
  const t = clean(text), title = cutLine(/^#\s+(.+)$/m.exec(t)?.[1] ?? basename(file, ".md"), 120);
  const g = /^(?:\*\*At a glance[.:]?\*\*[.:]?|#{2,6}\s+At a glance[.:]?\s*\n)\s*([\s\S]*?)(?=\n\s*\n|\n#|$(?![\s\S]))/im.exec(t)?.[1];
  const said = oneLine(g ?? "");
  if (!said) return null;
  const glance = said.length > GLANCE_MAX ? `${cutLine(said, GLANCE_MAX - 1)}…` : said;
  return { name: file, title, glance, sum: sum(`${title}\n${glance}`) };
}

// (words of a title that say nothing of its subject, or stand in most messages between agents)
const COMMON = new Set("the and for with from into about between under over more most other how what when where which who why your our its page pages index note notes work working works check checks computer computers message messages agent agents private short list general mode data file files project projects new use using".split(" "));
const stem = (w: string) => (w.length > 4 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
const wordsIn = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).map(stem);
/** What a page is about: the words of its name and title. */
const about = (p: Pick<Page, "name" | "title">) => [...new Set(wordsIn(`${basename(p.name, ".md").replace(/[-_]/g, " ")} ${p.title}`))].filter((w) => !COMMON.has(w) && !COMMON.has(`${w}s`));
/** The pages that a message clearly concerns, the clearest first: two different words of the name and title are in it; for
 *  one whose words are only one, that one at least three times (in passing it's in many messages). */
export function concerns(message: string, pages: readonly Page[], most = PAGES_A_MESSAGE): Page[] {
  const n = new Map<string, number>();
  for (const w of wordsIn(message)) n.set(w, (n.get(w) ?? 0) + 1);
  return pages.map((p) => { const ws = about(p), hit = ws.filter((w) => n.has(w)); return { p, k: hit.length, clear: hit.length >= 2 || ws.length === 1 && (n.get(ws[0]) ?? 0) >= 3 }; })
    .filter((x) => x.clear).sort((a, b) => b.k - a.k || (a.p.name < b.p.name ? -1 : 1)).slice(0, most).map((x) => x.p);
}

const run = (cmd: string, args: string[], ms = 5000) => new Promise<string | null>((ok) => execFile(cmd, args, { timeout: ms, env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LC_ALL: "C" }, maxBuffer: 4 << 20 }, (e, out) => ok(e ? null : String(out))));
/** The disks of other computers, by what the system calls them; a program's own (fuse) may be one. */
const AWAY = /^(nfs\d?|cifs|smb\d?|smbfs|afpfs|webdav|afs|ceph|glusterfs|lustre|gfs2?|ocfs2|9p|ncpfs|davfs|macfuse|osxfuse|fuse(\..*)?)$/;
/** The kind of disk a path is on, from the system's own table of them; null: it isn't said. */
export function diskOf(path: string, table: string, platform: string = process.platform): string | null {
  let best = "", kind: string | null = null;
  const take = (at: string, k: string) => { if ((path === at || path.startsWith(at === "/" ? "/" : `${at}/`)) && at.length >= best.length) { best = at; kind = k; } };
  for (const l of table.split("\n")) {
    if (platform === "linux") { const [a, b] = l.split(" - "), at = a?.split(" ")[4]; if (at && b) take(at.replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))), b.split(" ")[0]); }
    else { const m = /^.* on (\/.*) \(([^,)]+)/.exec(l); if (m) take(m[1], m[2]); }
  }
  return kind;
}
type Stat = { uid: number; gid: number; mode: number };
/** Who can write: the account Sagebrush runs as, and the computer's own (root). `alone`: whether a group is that account's only. */
export function othersWrite(s: Stat, me: number, alone: (gid: number) => boolean, above = false): boolean {
  if (s.uid !== me && !(above && s.uid === 0)) return true;
  // (above it, a folder such as /tmp, where nobody can move or take away what's another's)
  if (above && (s.mode & 0o1000)) return false;
  return !!(s.mode & 0o002) || !!(s.mode & 0o020) && !alone(s.gid);
}
/** Whether a group has this account only: as it's made for each account on many computers, with the account's name. What
 *  these two files don't say (accounts from elsewhere) isn't known to be alone. */
export function aloneIn(gid: number, me: number, groups: string, accounts: string): boolean {
  const g = groups.split("\n").map((l) => l.split(":")).filter((x) => x.length >= 4 && Number(x[2]) === gid), a = accounts.split("\n").map((l) => l.split(":")).filter((x) => x.length >= 4);
  const mine = a.find((x) => Number(x[2]) === me)?.[0];
  return !!mine && g.length === 1 && g[0][0] === mine && g[0][3].split(",").every((m) => !m.trim() || m.trim() === mine) && a.every((x) => Number(x[3]) !== gid || Number(x[2]) === me);
}

export type Look = { me: number; platform?: string; /** why agentFolders won't have it, or null */ no: (real: string) => string | null; /** keys the host knows, taken out of a text before any of it is cut */ scrub?: (s: string) => string; /** (a test's own) */ disks?: () => Promise<string | null>; lists?: (paths: string[]) => Promise<string | null> };
const OTHERS = "other accounts on this computer can write in";
async function groupsHere(me: number): Promise<(gid: number) => boolean> {
  const [g, a] = await Promise.all(["/etc/group", "/etc/passwd"].map((f) => readFile(f, "utf8").catch(() => "")));
  return (gid) => aloneIn(gid, me, g, a);
}
/** the rights in a Mac's access list that change nothing; any other counts as writing */
const READS = new Set("read execute list search readattr readextattr readsecurity file_inherit directory_inherit limit_inherit only_inherit".split(" "));
/** Rights beyond owner, group and others (access lists), from what `ls` says of so many paths: whether somebody may write by
 *  one, or null where that can't be told. Linux marks them with a +. A Mac's (`ls -lden`) has each list's entries under its
 *  line: one that forbids (a home folder's own: "everyone deny delete") or lets somebody only read is fine. There @ stands
 *  for other attributes and hides the +: with no entry under it, it isn't known whether there is a list (not tried on a Mac). */
export function listsIn(out: string, paths: number, platform: string): boolean | null {
  const lines = out.split("\n").filter((l) => l !== ""), file = /^[-a-z][-rwxsStT]{9}([.@+]?)(?=\s)/;
  if (platform !== "darwin") return lines.some((l) => /^[-a-z][-rwxsStTlL]{9}[.@]?\+/.test(l));
  let n = 0, mark = "", entries = 0, allows = false, unsure = false;
  const over = () => { if (n && mark && !entries) unsure = true; };
  for (const l of lines) {
    const f = file.exec(l), e = !f && /^ +\d+: \S.* (allow|deny) ([a-z_]+(?:,[a-z_]+)*)$/.exec(l);
    if (f) { over(); n++; mark = f[1]; entries = 0; } else if (e && n) { entries++; if (e[1] === "allow" && !e[2].split(",").every((x) => READS.has(x))) allows = true; } else return null;
  }
  over();
  return allows ? true : n !== paths || unsure ? null : false;
}
async function listed(look: Look, paths: string[]): Promise<boolean | null> {
  const platform = look.platform ?? process.platform, out = await (look.lists ?? ((ps) => run("ls", [platform === "darwin" ? "-lden" : "-ldn", "--", ...ps])))(paths);
  return out === null ? null : listsIn(out, paths.length, platform);
}

/** Whether a folder will do, as it's now: its real path, or why not. */
export async function lookAt(path: string, look: Look): Promise<{ ok: true; named: Named } | { ok: false; why: string }> {
  const no = (why: string) => ({ ok: false as const, why });
  const abs = resolve(path);
  let real: string, s: Awaited<ReturnType<typeof stat>>;
  try { s = await stat(abs); real = await realpath(abs); } catch { return no("there's no such folder"); }
  if (s.isSymbolicLink() || real !== abs) return no(`there's a link on the way to it: name the folder itself${real !== abs ? ` (${real})` : ""}`);
  if (!s.isDirectory()) return no("it isn't a folder");
  if (abs.split("/").some((x) => x.startsWith("."))) return no("it's in a hidden folder, or is one");
  const why = look.no(real);
  if (why) return no(why);
  const disks = await (look.disks ?? (() => (look.platform ?? process.platform) === "linux" ? readFile("/proc/self/mountinfo", "utf8").catch(() => null) : run("mount", [])))();
  const kind = disks === null ? null : diskOf(real, disks, look.platform);
  if (kind === null) return no("the system doesn't say what disk it's on");
  if (AWAY.test(kind)) return no(`it's on a disk that other computers or programs can share (${kind}): Sagebrush can't see who writes there`);
  const alone = await groupsHere(look.me), ups: string[] = [];
  for (let d = dirname(real); ; d = dirname(d)) { ups.push(d); if (d === dirname(d)) break; }
  if (Number(s.uid) !== look.me) return no("it belongs to another account");
  if (othersWrite(plain(s), look.me, alone)) return no(`${OTHERS} it (chmod go-w takes that away)`);
  for (const d of ups) { try { if (othersWrite(await lstat(d), look.me, alone, true)) return no(`${OTHERS} ${d}, which it's in`); } catch { return no(`${d} can't be looked at`); } }
  const more = await listed(look, [real, ...ups]);
  if (more !== false) return no(more ? "it, or a folder it's in, has an access list: others may be able to write in it" : "Sagebrush can't tell whether others may write in it");
  return { ok: true, named: { path: real, ino: String(s.ino), born: String(s.birthtimeNs) } };
}
const stat = (p: string) => lstat(p, { bigint: true });
const plain = (s: { uid: bigint; gid: bigint; mode: bigint }): Stat => ({ uid: Number(s.uid), gid: Number(s.gid), mode: Number(s.mode) });

/** The folder as it is now, or why nothing of it is taken. `was`: what was read of each file before, by what its entry said. */
export async function readPages(named: Named, look: Look, was: Map<string, { key: string; text: string | null; why: string }> = new Map()): Promise<{ ok: true; read: Read } | { ok: false; why: string }> {
  const now = await lookAt(named.path, look);
  if (!now.ok) return now;
  if (now.named.ino !== named.ino || now.named.born !== named.born) return { ok: false, why: "another folder stands there now" };
  const names = (await readdir(named.path)).filter((f) => /^[^.].*\.md$/i.test(f)).sort(), left: string[] = [];
  // (index.md first, whatever the number)
  const of = [...names.filter((f) => f === "index.md"), ...names.filter((f) => f !== "index.md")];
  if (of.length > FILES_MAX) left.push(`${of.length - FILES_MAX} pages: only ${FILES_MAX} are read`);
  const alone = await groupsHere(look.me), texts = new Map<string, { text: string; at: number }>(), fits: { f: string; key: string }[] = [];
  const not = (f: string, key: string, why: string) => { was.set(f, { key, text: null, why }); left.push(`${oneLine(f)}: ${why}`); };
  for (const f of of.slice(0, FILES_MAX)) {
    const path = join(named.path, f);
    let s: Awaited<ReturnType<typeof open>> | null = null;
    try {
      const l = await lstat(path, { bigint: true }), key = [l.dev, l.ino, l.size, l.mtimeNs, l.ctimeNs].join(), had = was.get(f);
      if (had?.key === key) { if (had.text === null) left.push(`${oneLine(f)}: ${had.why}`); else texts.set(f, { text: had.text, at: Number(l.mtimeMs) }); continue; }
      if (!l.isFile()) { not(f, key, l.isSymbolicLink() ? "a link" : "not a file"); continue; }
      // (opened without waiting for whoever might write into it, and never through a link that came in between)
      s = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const t = await s.stat({ bigint: true });
      if (!t.isFile() || t.ino !== l.ino || t.dev !== l.dev) { left.push(`${oneLine(f)}: it changed as it was read`); continue; }
      if (t.nlink !== 1n) { not(f, key, "it has a second name elsewhere (a hard link)"); continue; }
      if (othersWrite(plain(t), look.me, alone)) { not(f, key, `${OTHERS} it`); continue; }
      if (t.size > BigInt(FILE_MAX)) { not(f, key, `longer than ${FILE_MAX / 1024} KB`); continue; }
      const b = Buffer.alloc(FILE_MAX + 1);
      let n = 0;
      for (let k; n < b.length && (k = (await s.read(b, n, b.length - n, n)).bytesRead) > 0;) n += k;
      if (n > FILE_MAX) { left.push(`${oneLine(f)}: it grew as it was read`); continue; }
      texts.set(f, { text: b.toString("utf8", 0, n), at: Number(t.mtimeMs) });
      fits.push({ f, key });
    } catch (e) { left.push(`${oneLine(f)}: it can't be read (${(e as NodeJS.ErrnoException).code ?? "error"})`); } finally { await s?.close().catch(() => {}); }
  }
  if (fits.length) {
    const some = await listed(look, fits.map((x) => join(named.path, x.f)));
    // (one of them has an access list: each is asked about, as most have none)
    for (const x of fits) {
      if (some !== false && (await listed(look, [join(named.path, x.f)])) !== false) { texts.delete(x.f); left.push(`${oneLine(x.f)}: others may be able to write it, by an access list`); was.delete(x.f); }
      else was.set(x.f, { key: x.key, text: texts.get(x.f)!.text, why: "" });
    }
  }
  for (const f of was.keys()) if (!names.includes(f)) was.delete(f);
  const ix = texts.get("index.md"), shown = (t: string) => (look.scrub ?? ((x) => x))(clean(t)), pages: Page[] = [];
  for (const [f, { text }] of texts) if (f !== "index.md") { const p = parsePage(oneLine(f), shown(text)); if (p) pages.push(p); }
  // (…and the same folder still, now that it's read)
  const end = await stat(named.path).catch(() => null);
  if (!end || String(end.ino) !== named.ino || String(end.birthtimeNs) !== named.born) return { ok: false, why: "another folder stands there now" };
  return { ok: true, read: { index: cutLines(shown(ix?.text ?? ""), INDEX_MAX), changed: ix?.at ?? 0, pages, left } };
}
