// An agent's file addresses in the page: one parse, resolve and format for every tool, onto the Files section's
// registered locations (locations.ts). The address itself is the host's (host/src/address.ts: parse, format, the
// Cloud place reserved, ~ for a place's home folder), imported, not copied, so a page and a host never read an
// address two ways. What the page adds is where an address points here:
//
//   browser:/notes.md        "This browser" (the workspace in this browser): its place is "browser", reserved like
//                            the Cloud place by the host's parser too (no host is named it; browser:~ is refused)
//   cloud:/My files/x.tex    a Cloud volume: the location whose place is the Cloud place at dir "/My files", path "/x.tex"
//                            (the longest dir that prefixes the path wins)
//   lite:~/x.py              a machine, by its place name: what Files shows of it is its home folder (FileLocation.homes),
//                            so this is the location's /x.py; lite:/home/me/x.py is the same file, one path for it here
//                            and one address (the first) once the machine has said where its home folder is
//                            (resolveSoon asks); lite:/etc/hosts isn't in it, and is refused, said so
//
// A location says its place on itself (FileLocation.place). Two locations claiming the same place name and dir are both
// registered (both drawn in Files), and neither is reachable by address until one is renamed: resolve says so, and an
// address never means two places.
import { AddressError, BROWSER_PLACE, CLOUD_PLACE, format, homeRelative, isHomePath, link, normPath, parse, tryParse, type Address } from "../../host/src/address";
import { locations, type FileLocation } from "./locations";

export { AddressError, BROWSER_PLACE, CLOUD_PLACE, format, isHomePath, link, parse, placeOf, tryParse, type Address } from "../../host/src/address";

/** Which of a home folder's paths (FileLocation.homes) `path` is, or is under; null: none of them. */
export const homeOf = (path: string, homes: readonly string[]): string | null => homes.find((h) => h === "/" || under(path, h)) ?? null;

/** A machine's path as its home folder has it: "~/…" under that folder, else as it is. Where home is "/", every path is. */
export const fromHome = (path: string, home: string | null): string => (home === "/" && !isHomePath(path) ? "~" + (path === "/" ? "" : path) : homeRelative(path, home));

/** A machine's file by its whole path, before the machine has said where its home folder is (`loc`: that machine). */
export class HomeUnknown extends AddressError { constructor(message: string, readonly loc: FileLocation) { super(message); } }
/** `code` of a machine's refusal while its home folder is another one than the page has its paths from. */
export const HOME_MOVED = "home_moved";
/** A machine's file outside its home folder, which is all that Files shows of it. */
export class OutsideHome extends AddressError {}
const unsaid = (given: string, loc: FileLocation) => new HomeUnknown(`"${given}": ${loc.label} ${loc.status() === "online" ? "hasn't said" : "isn't connected, and hasn't said"} where its home folder is, which is all that Files shows of it`, loc);
const outside = (given: string, loc: FileLocation) => new OutsideHome(`${given} is outside the home folder of ${loc.label}, which is all that Files shows of it`);

/** Where an address points among the registered locations: the location, the path in it, and the address as shown. */
export type Resolved = { loc: FileLocation; path: string; a: Address; shown: string; /** given by its whole path on a machine: that, and the home folder it was read by */ by?: { given: string; home: string } };

/** The dir a location's place covers: "" for the whole place, null unless it's a clean absolute path as it is ("/a/b":
 *  never "/a/.", "//a" or "/b/../a", which normalising would move, or "/." which it would widen to the whole place);
 *  then the location isn't reachable by address. */
export const dirOf = (loc: FileLocation): string | null => {
  const d = loc.place?.dir;
  if (d === undefined || d === "/") return "";
  if (typeof d !== "string" || normPath(d) !== d) return null;
  return d;
};
/** A name as said in an error or an answer: quoted, so a blank or odd one is seen, and on one line (JSON leaves U+0085,
 *  U+2028 and U+2029, which break a line too, as they are). */
export const quoted = (s: string) => JSON.stringify(String(s)).replace(/[\u007f-\u009f\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
/** Whether `path` is `dir` or under it. */
const under = (path: string, dir: string) => !dir || path === dir || path.startsWith(dir + "/");
const placeKey = (name: string, dir: string) => `${name}\u0000${dir}`;

/** The locations reachable by address, with their normalised dirs, and why the others aren't: a dir that isn't a clean
 *  path, or two locations claiming one place (both left out until one is renamed, so an address never means two). */
export function addressable(locs: FileLocation[]): { ok: { loc: FileLocation; dir: string }[]; clashes: { name: string; dir: string; labels: string[] }[] } {
  const by = new Map<string, { loc: FileLocation; dir: string }[]>();
  for (const loc of locs) {
    if (!loc.place || typeof loc.place.name !== "string") continue;
    const dir = dirOf(loc);
    if (dir === null) continue;
    const k = placeKey(loc.place.name, dir);
    by.set(k, [...(by.get(k) ?? []), { loc, dir }]);
  }
  const ok: { loc: FileLocation; dir: string }[] = [], clashes: { name: string; dir: string; labels: string[] }[] = [];
  for (const xs of by.values()) {
    if (xs.length === 1) ok.push(xs[0]);
    else clashes.push({ name: xs[0].loc.place!.name, dir: xs[0].dir, labels: xs.map((x) => x.loc.label) });
  }
  return { ok, clashes };
}

/** The place names an agent can use now, each once (this browser's, the Cloud place, the machines'). */
export function placeNames(locs: FileLocation[] = locations()): string[] {
  return [...new Set(addressable(locs).ok.map((x) => x.loc.place!.name))];
}

/** An address (either form, or an Address) resolved to its location and path. Throws AddressError, saying why and what
 *  there is instead, for a bare path, an unknown place, a home folder where the place has none, a path that isn't in
 *  any of the place's folders, or a folder two locations claim. */
export function resolve(input: unknown, locs: FileLocation[] = locations()): Resolved {
  let a: Address;
  try {
    // (an Address object is written out and read again: the same checks and normalising as text. As a link,
    //  which says every name whole: "/x:1" written plainly is line 1 of /x)
    a = parse(input && typeof input === "object" && "place" in (input as object) ? link(input as Address) : input);
  } catch (e) {
    if (typeof input === "string" && /bare path/.test((e as Error).message)) {
      const s = input.trim();
      throw new AddressError(`"${s}" is a bare path: give its place, e.g. ${BROWSER_PLACE}:${s.startsWith("/") ? s : "/" + s}. Places: ${placeNames(locs).join(", ") || "(none)"}.`);
    }
    throw e instanceof AddressError ? e : new AddressError((e as Error).message);
  }
  const { ok, clashes } = addressable(locs);
  const named = ok.filter((x) => x.loc.place!.name === a.place);
  const clashed = clashes.filter((c) => c.name === a.place);
  // (a folder two locations claim: said, with what to do; each name quoted, so a blank one shows)
  const clashWords = (c: { dir: string; labels: string[] }) => a.place === CLOUD_PLACE
    ? `two volumes are named ${quoted(c.dir.slice(1))} (${c.labels.map(quoted).join(", ")}): rename one`
    : `two places cover ${a.place}:${c.dir || "/"} (${c.labels.map(quoted).join(", ")}): rename one`;
  // (Cloud volumes drawn in Files whose names can't be part of an address: said, so the person can rename one)
  const hidden = a.place === CLOUD_PLACE ? locs.filter((l) => l.kind === CLOUD_PLACE && (!l.place || dirOf(l) === null)).map((l) => quoted(l.label)) : [];
  const hiddenWords = hidden.length ? `; volumes whose names can't be part of an address aren't reachable by address: ${hidden.join(", ")} (rename one to reach it)` : "";
  if (!named.length) {
    if (clashed.length) throw new AddressError(`"${format(a)}": ${clashWords(clashed[0])}`);
    throw new AddressError(`no place named ${a.place}; places are: ${placeNames(locs).join(", ") || "(none)"}${hiddenWords}`);
  }
  if (isHomePath(a.path)) {
    if (a.place === BROWSER_PLACE) throw new AddressError(`"${a.place}:${a.path}": this browser has no home folder: write ${BROWSER_PLACE}:/…`);
    const x = named.find((y) => !y.dir);
    if (!x) throw new AddressError(`"${a.place}:${a.path}": ${a.place} has no home folder`);
    // (a location whose top is that folder; one that doesn't say so has the path as it is)
    return { loc: x.loc, path: x.loc.homes ? a.path.slice(1) || "/" : a.path, a, shown: readBack(a) };
  }
  // (the longest dir prefixing the path wins; its dir is stripped; a clashing folder that would cover it is said)
  let best: { loc: FileLocation; dir: string } | null = null;
  for (const x of named) if (under(a.path, x.dir) && (best === null || x.dir.length > best.dir.length)) best = x;
  const clash = clashed.filter((c) => under(a.path, c.dir)).sort((p, q) => q.dir.length - p.dir.length)[0];
  if (clash && (!best || clash.dir.length > best.dir.length)) throw new AddressError(`"${format(a)}": ${clashWords(clash)}`);
  if (!best) {
    const dirs = named.map((x) => x.dir).filter(Boolean);
    throw new AddressError(`"${format(a)}" isn't in any of ${a.place}'s folders${dirs.length ? ` (${dirs.map((d) => `${a.place}:${d}`).join(", ")})` : ""}${hiddenWords}`);
  }
  let path = best.dir ? a.path.slice(best.dir.length) || "/" : a.path, by: Resolved["by"];
  if (best.loc.homes) {
    const homes = best.loc.homes(), home = homeOf(a.path, homes);
    if (!homes.length) throw unsaid(format(a), best.loc);
    if (home === null) throw outside(format(a), best.loc);
    by = { given: format(a), home };
    path = home === "/" ? a.path : a.path.slice(home.length) || "/";
    a = { ...a, path: path === "/" ? "~" : "~" + path };
  }
  return { loc: best.loc, path, a, shown: readBack(a), ...(by ? { by } : {}) };
}
/** `a` as shown, which must read back as this one: a name ending ":10" (from a link's %3A10) would be read as line 10 of
 *  another file. Refused, as addressOf leaves such a name unaddressed. */
function readBack(a: Address): string {
  const shown = format(a), back = tryParse(shown);
  if (!back || back.path !== a.path || JSON.stringify(back.lines) !== JSON.stringify(a.lines)) throw new AddressError(`"${link(a)}": its name ends like a line reference (":10"), so no address written out could name it without meaning a line of another file: the person can rename it`);
  return shown;
}
/** resolve, the machine asked where its home folder is if that's what it takes (HomeUnknown still: it can't say now). */
export async function resolveSoon(input: unknown, locs: FileLocation[] = locations()): Promise<Resolved> {
  try { return resolve(input, locs); } catch (e) {
    if (!(e instanceof HomeUnknown)) throw e;
    await e.loc.homesSoon?.();
    return resolve(input, locs);
  }
}
/** What `asked` of `r`'s file came to, unless `r` was given by its whole path and its machine, which may have been connected
 *  again only to answer, has another home folder now: the file at that path of it is another one, so this one is refused. */
export async function ofSameHome<T>(r: Resolved, asked: Promise<T>): Promise<T> {
  try { return await asked; } finally {
    const homes = r.by ? (await r.loc.homesSoon?.()) ?? [] : [];
    if (r.by && !homes.includes(r.by.home)) throw homes.length ? outside(r.by.given, r.loc) : unsaid(r.by.given, r.loc);
  }
}
/** Whether an address names a file of a place here, as far as is known now. */
export function names(input: unknown, locs: FileLocation[] = locations()): boolean {
  try { resolve(input, locs); return true; } catch (e) { return e instanceof HomeUnknown; }
}

/** A location's path as an address, as shown (the reverse of resolve). Null if the location has no usable place, the
 *  path isn't one of its absolute paths (a Trash path, say), or the address wouldn't read back as that path (a name
 *  ending ":10" reads as a line reference). */
export function addressOf(loc: FileLocation, path: string): string | null {
  if (!loc.place) return null;
  const d = dirOf(loc);
  const p = normPath(path);
  if (d === null || p === null) return null;
  // (a location whose top is its place's home folder: "~/…", as that place's own agents read it)
  const full = loc.homes ? (p === "/" ? "~" : "~" + p) : d ? (p === "/" ? d : d + p) : p;
  let s: string;
  try { s = format({ place: loc.place.name, path: full }); } catch { return null; }
  try { const back = parse(s); return back.place === loc.place.name && back.path === full && !back.lines ? s : null; } catch { return null; }
}
