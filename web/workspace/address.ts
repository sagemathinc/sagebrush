// An agent's file addresses in the page: one parse, resolve and format for every tool, onto the Files section's
// registered locations (locations.ts). The address itself is the host's (host/src/address.ts: parse, format, the
// Cloud place reserved, ~ for a place's home folder), imported, not copied, so a page and a host never read an
// address two ways. What the page adds is where an address points here:
//
//   browser:/notes.md        "This browser" (the workspace in this browser): its place is "browser", reserved like
//                            the Cloud place by the host's parser too (no host is named it; browser:~ is refused)
//   cloud:/My files/x.tex    a Cloud volume: the location whose place is the Cloud place at dir "/My files", path "/x.tex"
//                            (the longest dir that prefixes the path wins)
//   lite:~/x.py              a machine, by its place name. Where the location's top is the machine's home folder (its
//                            `home`), that's "/x.py" there, and so is lite:/home/u/x.py; what's outside that folder it
//                            can't reach, which is said. Else "~/…" is passed to that location as it is
//
// A location says its place on itself (FileLocation.place). Two locations claiming the same place name and dir are both
// registered (both drawn in Files), and neither is reachable by address until one is renamed: resolve says so, and an
// address never means two places.
import { AddressError, BROWSER_PLACE, CLOUD_PLACE, format, homeRelative, isHomePath, link, normPath, parse, tryParse, type Address } from "../../host/src/address";
import { locations, type FileLocation } from "./locations";

export { AddressError, BROWSER_PLACE, CLOUD_PLACE, format, isHomePath, link, parse, placeOf, tryParse, type Address } from "../../host/src/address";

/** Where an address points among the registered locations: the location, the path in it, and the address as shown. */
export type Resolved = { loc: FileLocation; path: string; a: Address; shown: string };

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
/** `a` as shown: only where it reads back as this one. A name ending ":10" (from a link's %3A10) would be read as line 10
 *  of another file: refused, as addressOf leaves such a name unaddressed. */
function shownAs(a: Address): string {
  const shown = format(a), back = tryParse(shown);
  if (!back || back.path !== a.path || JSON.stringify(back.lines) !== JSON.stringify(a.lines)) throw new AddressError(`"${link(a)}": its name ends like a line reference (":10"), so no address written out could name it without meaning a line of another file: the person can rename it`);
  return shown;
}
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
    // (an Address object is written out and read again: the same checks and normalising as text)
    a = parse(input && typeof input === "object" && "place" in (input as object) ? format(input as Address) : input);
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
  // (a place whose top is its home folder: from there, whichever way it's written)
  const own = named.find((x) => !x.dir && x.loc.home)?.loc;
  if (own) {
    const home = isHomePath(a.path) ? "" : own.home!.now();
    if (home === null) throw new AddressError(`"${format(a)}": ${a.place}'s home folder isn't known here yet: write ${a.place}:~/… for a file in it`);
    const at = home === "/" ? `~${a.path === "/" ? "" : a.path}` : homeRelative(a.path, home);
    if (!isHomePath(at)) throw new AddressError(`"${format(a)}" is outside ${a.place}'s home folder (${home}), and only what's in that folder can be reached here`);
    return { loc: own, path: at.slice(1) || "/", a, shown: shownAs({ ...a, path: at }) };
  }
  if (isHomePath(a.path)) {
    if (a.place === BROWSER_PLACE) throw new AddressError(`"${a.place}:${a.path}": this browser has no home folder: write ${BROWSER_PLACE}:/…`);
    // (a machine's ~ is its own business: passed through to the one location of that name)
    const x = named.find((y) => !y.dir);
    if (!x) throw new AddressError(`"${a.place}:${a.path}": ${a.place} has no home folder`);
    return { loc: x.loc, path: a.path, a, shown: format(a) };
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
  const path = best.dir ? a.path.slice(best.dir.length) || "/" : a.path;
  return { loc: best.loc, path, a, shown: shownAs(a) };
}

/** A location's path as an address, as shown (the reverse of resolve). Null if the location has no usable place, the
 *  path isn't one of its absolute paths (a Trash path, say), or the address wouldn't read back as that path (a name
 *  ending ":10" reads as a line reference). */
export function addressOf(loc: FileLocation, path: string): string | null {
  if (!loc.place) return null;
  const d = dirOf(loc);
  const p = normPath(path);
  if (d === null || p === null) return null;
  const full = d ? (p === "/" ? d : d + p) : loc.home ? `~${p === "/" ? "" : p}` : p;
  let s: string;
  try { s = format({ place: loc.place.name, path: full }); } catch { return null; }
  try { const back = parse(s); return back.place === loc.place.name && back.path === full && !back.lines ? s : null; } catch { return null; }
}
