// Folders that a program keeps the same on other devices (Dropbox, Nextcloud, Syncthing and others): what is taken out of one here is deleted
// there too, for everybody it is shared with. So such a folder isn't put away, nor one that it's in or that has it (away-look.ts), and none is
// named when the disk gets full (short-room.ts). Known by what those programs write in their own settings, by what
// they leave in the folder, and else by the name they give it. No list of them is whole: the person is asked too.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { under } from "../files/place.ts";

/** What they leave right in the folder: Dropbox's cache and record, Nextcloud's and ownCloud's journal and log, Syncthing's marker and old
 *  versions, Resilio Sync's own folder, MEGA's rules and
 *  what it took away, Google Drive's files on their way, Synology Drive's own folder. */
const MARK = /^(\.dropbox(\.cache)?|\.sync_.+\.db|\._sync_.+\.db|\.csync_journal\.db|\.(own|next)cloudsync\.log|\.stfolder|\.stversions|\.sync|\.megaignore|\.debris|\.tmp\.drive(download|upload)|\.SynologyWorkingDirectory)$/;
/** The same names in the home folder itself are where Dropbox and Resilio Sync keep their settings, whatever folder they look after. */
const SETTINGS = /^\.(dropbox|sync)$/;
/** A name they give it, as a word of its own: "Dropbox (Personal)", "Example Dropbox", "OneDrive - School", "MEGAsync". */
const NAME = /(^|[^a-z])(dropbox|onedrive|google ?drive|googledrive|nextcloud|owncloud|megasync|mega ?drive|syncthing|resilio( sync)?|icloud( ?drive)?|pcloud ?drive|proton ?drive|box sync|insync|seafile|yandex\.?disk|synology ?drive|kdrive|tresorit|koofr|jottacloud)($|[^a-z])/i;
/** Names that are also common words: enough not to suggest such a folder right in the home folder, and too little to refuse one that the person chose. */
const PERHAPS = /^(sync|mega|box|cloud|shared?)$/i;

/** By its name, and the names right in it. `perhaps`: a name that only may be one counts too. */
export const syncedBy = (name: string, inside: string[], perhaps = false): boolean => NAME.test(name) || (perhaps && PERHAPS.test(name)) || inside.some((n) => MARK.test(n));
/** The home folder itself, by the names right in it. */
export const homeSynced = (inside: string[]): boolean => syncedBy("", inside.filter((n) => !SETTINGS.test(n)));

/** Where those programs write down which folders they look after, from a home folder; and how each says it.
 *  (Others keep it where only they can read it: they are known by marks and names alone.) */
const xml = (s: string) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, d, x, n) => (d || x ? String.fromCodePoint(d ? Number(d) : parseInt(x, 16)) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[n] ?? all));
/** a value of a Qt program's settings file: quoted where it has to be, letters beyond ASCII as \x and their number */
const qt = (s: string) => s.replace(/^"(.*)"$/, "$1").replace(/\\(?:x([0-9a-f]{1,4})|(["\\]))/gi, (_, x, c) => (x ? String.fromCharCode(parseInt(x, 16)) : c));
/** The folders that one such file names; it throws where the file doesn't say what's expected: that isn't a no. (beside: a file in the same folder; null: there's none) */
type Says = (text: string, beside: (name: string) => string | null) => string[];
const doubt = (what: string): never => { throw new Error(what); };
const dropbox: Says = (t) => Object.values(JSON.parse(t) as Record<string, { path: string }>).map((x) => x.path);
/** (what's in `defaults` is the pattern for new folders, whose path is mostly "~": no folder of anybody's) */
const syncthing: Says = (t) => {
  if (!/<\/configuration>\s*$/.test(t)) doubt("cut off");
  const s = t.replace(/<!--[\s\S]*?-->/g, "").replace(/<defaults(\s[^>]*)?>[\s\S]*?<\/defaults>/g, "");
  const all = [...s.matchAll(/<folder((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>/g)].map((m) => /\spath\s*=\s*(?:"([^"]+)"|'([^']+)')/.exec(m[1]) ?? doubt("no path"));
  if (all.length !== (s.match(/<folder[\s>/]/g) ?? []).length) doubt("another form");
  return all.map((m) => xml(m[1] ?? m[2]));
};
const nextcloud: Says = (t) => {
  const lines = t.split(/\r?\n/).filter((l) => l.trim()), said = new Map<string, string[]>();
  if (!/^\s*[[;#]|=/.test(lines.at(-1) ?? "")) doubt("cut off");
  // (0\Folders\1\localPath=…, 0\Folders\1\targetPath=…: every folder has a path here)
  for (const l of lines) { const m = /^(.*\\\w*Folders\w*\\[^\\=]+)\\([^\\=]+?)\s*=\s*(.*?)\s*$/i.exec(l); if (m) said.set(m[1], [...(said.get(m[1]) ?? []), ...(/^localPath$/i.test(m[2]) ? [qt(m[3]) || doubt("no path")] : [])]); }
  return [...said.values()].flatMap((l) => (l.length ? l : doubt("a folder with no path")));
};
/** (with no such line it's ~/OneDrive) */
const onedrive: Says = (t) => {
  const l = t.split(/\r?\n/).filter((x) => /^\s*sync_dir\b/.test(x)).map((x) => /^\s*sync_dir\s*=\s*"([^"\\]+)"\s*(#.*)?$/.exec(x)?.[1] ?? doubt("another form"));
  return l.length ? l : ["~/OneDrive"];
};
/** (a profile's two roots, one of them mostly on another computer; with `path` lines, only those parts of them) */
const unison: Says = (profile, beside) => {
  // (roots and paths may stand in files that it takes in, by name or by name and .prf; with "?" one may be missing)
  const whole = (t: string, deep: number): string => t.replace(/^[ \t]*(include|source)(\??)[ \t]+(.*?)[ \t\r]*$/gm, (_, how, may, name) => {
    if (deep > 9 || !name || /[\\/]/.test(name)) return doubt("one that's elsewhere");
    const l = [beside(name), how === "include" ? beside(`${name}.prf`) : null].filter((x) => x !== null);
    return l.length || may ? l.map((x) => whole(x, deep + 1)).join("\n") : doubt("one that isn't there");
  }), t = whole(profile, 0);
  const of = (k: string) => [...t.matchAll(new RegExp(`^[ \\t]*${k}[ \\t]*=[ \\t]*(.*?)[ \\t\\r]*$`, "gm"))].map((m) => m[1]);
  const parts = of("path"), roots = of("root").map((r) => r.replace(/^file:(\/\/)?(?=\/[^/])/, ""));
  const here = roots.filter((r) => !/^(\w+:)?\/\//.test(r));
  // (it needs two: with only one elsewhere, this computer's is given when it's started)
  if (roots.length && !here.length) doubt("no root here");
  return here.flatMap((r) => (parts.length ? parts.map((p) => join(r, p)) : [r]));
};
const annex: Says = (t) => t.split(/\r?\n/).filter((l) => l.trim());
/** (our own sync program's: one file for each volume, by the folder's path. One whose folder is half pulled is there too) */
const sbCloud: Says = (t) => {
  const all: unknown = JSON.parse(t);
  if (!all || typeof all !== "object" || Array.isArray(all) || Object.values(all).some((x) => !x || typeof (x as { base?: unknown }).base !== "string")) doubt("another form");
  return Object.keys(all as object);
};
/** by the folder it's in: right in a home folder, where settings are, and where a program's state is */
const HOME: [string, Says][] = [
  [".dropbox/info.json", dropbox], [".unison/*.prf", unison], [".sb-cloud/*.json", sbCloud],
  ["Library/Application Support/Syncthing/config.xml", syncthing], ["Library/Application Support/Unison/*.prf", unison],
  ["Library/Preferences/Nextcloud/nextcloud.cfg", nextcloud], ["Library/Containers/com.nextcloud.desktopclient/Data/Library/Preferences/Nextcloud/nextcloud.cfg", nextcloud], ["Library/Preferences/ownCloud/owncloud.cfg", nextcloud],
];
const CONFIG: [string, Says][] = [["syncthing/config.xml", syncthing], ["Nextcloud/nextcloud.cfg", nextcloud], ["ownCloud/owncloud.cfg", nextcloud], ["onedrive/config", onedrive], ["git-annex/autostart", annex]];
const STATE: [string, Says][] = [["syncthing/config.xml", syncthing]];
const missing = (e: unknown) => ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "");
const names = (d: string): string[] => { try { return readdirSync(d); } catch (e) { if (missing(e)) return []; throw e; } };
/** Every place where one of those files may be: in the homes, where the person's own setting of XDG's folders says, and in what Flatpak and Snap
 *  give each program as its own home. */
function* places(homes: string[], env: Record<string, string | undefined>): Generator<[file: string, says: Says, homes: string[], or?: string]> {
  const inFolder = function* (dir: string, l: [string, Says][], h: string[]): Generator<[string, Says, string[]]> {
    for (const [at, says] of l) if (at.includes("*")) { const d = join(dir, dirname(at)); for (const n of names(d)) if (n.endsWith(basename(at).slice(1))) yield [join(d, n), says, h]; } else yield [join(dir, at), says, h];
  };
  const config = function* (dir: string, h: string[]): Generator<[string, Says, string[], string?]> {
    yield* inFolder(dir, CONFIG, h);
    // (OneDrive's program has a folder like this for each further account or library, by whatever name; with no settings in it, the system's count)
    for (const n of names(dir)) if (["refresh_token", "items.sqlite3"].some((x) => existsSync(join(dir, n, x)))) yield [join(dir, n, "config"), onedrive, h, "/etc/onedrive/config"];
  };
  for (const home of homes) {
    const own = [[home, home], ...names(join(home, ".var/app")).map((n) => [join(home, ".var/app", n), home]), ...names(join(home, "snap")).flatMap((n) => ["current", "common"].map((v) => [join(home, "snap", n, v), home]))];
    for (const [d, h] of own) {
      const of = d === h ? [h] : [h, d];
      yield* inFolder(d, HOME, of); yield* config(join(d, ".config"), of); yield* inFolder(join(d, ".local/state"), STATE, of);
      if (d !== h) yield* config(join(d, "config"), of);
    }
  }
  if (env.XDG_CONFIG_HOME && isAbsolute(env.XDG_CONFIG_HOME)) yield* config(env.XDG_CONFIG_HOME, homes);
  if (env.XDG_STATE_HOME && isAbsolute(env.XDG_STATE_HOME)) yield* inFolder(env.XDG_STATE_HOME, STATE, homes);
  if (env.UNISON && isAbsolute(env.UNISON)) yield* inFolder(env.UNISON, [["*.prf", unison]], homes);
}
/** The folders that those programs say they look after, in these homes, as real paths; null: one of their files is there, and doesn't say (it
 *  can't be read, or isn't what's expected). None of it is kept or told to anybody. */
export function syncedFolders(homes: string[], env: Record<string, string | undefined> = process.env): string[] | null {
  const out: string[] = [];
  const text = (p: string) => { const s = statSync(p); if (!s.isFile() || s.size > 8 << 20) doubt("not a file of settings"); return readFileSync(p, "utf8"); };
  const read = (p: string, or?: string): string | null => { try { return text(p); } catch (e) { if (!missing(e)) throw e; return or === undefined ? null : read(or) ?? ""; } };
  try {
    for (const [file, says, of, or] of places(homes, env)) {
      const t = read(file, or);
      if (t !== null) for (const f of says(t, (n) => read(join(dirname(file), n)))) for (const to of f === "~" || f.startsWith("~/") ? of.map((h) => join(h, f.slice(1))) : [f]) {
        if (!isAbsolute(to)) return null;
        try { out.push(realpathSync(to)); } catch { out.push(resolve(to)); }
      }
    }
  } catch { return null; }
  return out;
}

/** Whether `real` is such a folder, lies in one, up to the disk's top, or has one in it that its program says it looks after; the home folder
 *  itself doesn't count by its name. "unsaid": none was seen, but a program's settings don't say which are its. */
export function inSynced(real: string, homes: string[]): false | "synced" | "unsaid" {
  const told = syncedFolders(homes);
  if (told?.some((f) => under(real, f) || under(f, real))) return "synced";
  // (a Mac has every such program's folders there, by whatever name, and iCloud's)
  if (homes.some((h) => ["CloudStorage", "Mobile Documents"].some((d) => under(real, join(h, "Library", d))))) return "synced";
  for (let d = real; ; d = dirname(d)) {
    let inside: string[] = [];
    try { inside = readdirSync(d); } catch {}
    const home = homes.some((h) => under(d, h) && under(h, d));
    if (home ? homeSynced(inside) : syncedBy(basename(d), inside)) return "synced";
    if (dirname(d) === d) return told ? false : "unsaid";
  }
}
