// A host folder's own entries, told from anything else in it, so uninstall never names someone's own files for deleting,
// and install never makes a folder that holds other things a host's.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { VERSION_RE, layout, linkVersion } from "./upgrade.ts";

// (a file being written when its host was killed: state-file.ts, admin.ts, upgrade.ts, service.ts)
const TMP = /^\.[a-z-]+(\.json)?\.[0-9a-f]{12}\.tmp$|^[a-z-]+\.(json|sig|lock)\.tmp-[0-9a-f]{8}$/;
const files = (...names: string[]) => { const s = new Set(names); return (n: string) => s.has(n); };
/** Written by the host itself, at the top of its folder. */
const TOP_FILES = /^(config\.json|upgrade-note\.json|upgrade-pending\.json|host-keys\.json|sessions\.json|accounts\.json|open-models\.json|pool-[A-Za-z0-9_-]+\.json)$/;
/** Its folders, and what of theirs is the host's. */
const FOLDERS: Record<string, (name: string, path: string) => boolean> = {
  versions: (n) => VERSION_RE.test(n),
  bin: (n) => /^(current|previous)(\.tmp-[0-9a-f]+)?$/.test(n),
  state: (n) => files("admin.json", "loopback-port.json", "relay-token", "failed-versions.json", "release-keys.json", "release-keys.sig", "install.lock")(n) || /^admin-[0-9a-f]{8}\.sock$/.test(n),
  chats: (n, p) => (/^[a-z2-7]{16}$/.test(n) && existsSync(join(p, "meta.json"))) || n === ".removed",
  memory: files("notes", "changes.json", "undone.json"),
  messages: files("agents.json", "rates.json"),
  agents: (n) => /^(claude|codex)-\d|^\.install-/.test(n),
  logs: files("host.log"),
};
const list = (p: string) => { try { return readdirSync(p); } catch { return []; } };
const isFolder = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
/** What in `dir` is the host's (paths; a folder of its own once, unless something else is in it), and what isn't. */
export function ownEntries(dir: string): { own: string[]; other: string[] } {
  const own: string[] = [], other: string[] = [];
  for (const n of list(dir).sort()) {
    const p = join(dir, n), mine = Object.hasOwn(FOLDERS, n) && isFolder(p) ? FOLDERS[n] : null;
    if (!mine) { (TOP_FILES.test(n) || TMP.test(n) ? own : other).push(p); continue; }
    const inside = list(p).sort().map((c) => join(p, c)), theirs = inside.filter((c) => !mine(basename(c), c) && !TMP.test(basename(c)));
    if (!theirs.length) own.push(p); else { own.push(...inside.filter((c) => !theirs.includes(c))); other.push(...theirs); }
  }
  return { own, other };
}
/** Has a host run from `dir`, or been installed in it? */
export function isHostFolder(dir: string): boolean {
  if (linkVersion(layout(dir).current)) return true;
  // (its keys: made at its first start)
  try { const k = JSON.parse(readFileSync(join(dir, "host-keys.json"), "utf8")); return !!k && typeof k === "object" && "v" in k; } catch { return false; }
}
// (what a file system, or a file manager, puts in any folder)
const NOTHING = /^(lost\+found|\.DS_Store|\.directory)$/;
/** Why `dir` can't become a host's folder, or null: / and the home folder and what holds it never can, nor a folder with
 *  other things in it that isn't a host's already. (`real`: the folder with each symlink followed) */
export function folderProblem(dir: string, real: string, home = homedir()): string | null {
  let realHome = home;
  try { realHome = realpathSync(home); } catch {}
  for (const from of new Set([home, realHome])) for (let h = from; ; h = dirname(h)) {
    if (real === h || dir === h) return `${dir} can't be the host's folder: it holds ${h === from ? "your home folder's own files" : "more than the host"}. Give the host a folder of its own (--dir ${join(home, ".sagebrush-host")} is the usual one)`;
    if (dirname(h) === h) break;
  }
  if (isHostFolder(dir)) return null;
  const other = ownEntries(dir).other.map((p) => p.slice(dir.length + 1)).filter((n) => !NOTHING.test(n));
  return other.length ? `${dir} isn't empty, and isn't a sagebrush-host's folder (it has ${other.slice(0, 3).join(", ")}${other.length > 3 ? ", …" : ""}). Give the host a new or empty folder of its own (--dir)` : null;
}
