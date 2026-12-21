// An agent's file addresses in the page: one parse, resolve and format for every tool, onto the Files section's
// registered locations (locations.ts). The address itself is the host's (host/src/address.ts: parse, format, the
// Cloud place reserved, ~ for a place's home folder), imported, not copied, so a page and a host never read an
// address two ways. What the page adds is where an address points here:
//
//   browser:/notes.md        "This browser" (the workspace in this browser): its place is "browser", reserved like
//                            the Cloud place; it has no home folder (browser:~ is refused)
//   cloud:/My files/x.tex    a Cloud volume: the location whose place is the Cloud place at dir "/My files", path "/x.tex"
//                            (the longest dir that prefixes the path wins)
//   lite:~/x.py, lite:/etc   a machine, by its place name; "~/…" passed to that location as it is (its home is its own)
//
// A location says its place on itself (FileLocation.place); registerLocation refuses a second location with the same
// place name and dir, so an address never means two places.
import { AddressError, format, isHomePath, normPath, parse, placeOf, type Address } from "../../host/src/address";
import { locations, type FileLocation } from "./locations";

export { AddressError, CLOUD_PLACE, format, isHomePath, link, parse, placeOf, tryParse, type Address } from "../../host/src/address";

/** "This browser"'s place name: reserved, as the Cloud place is (no machine is named it). */
export const BROWSER_PLACE = "browser";
/** A machine's place name from its name: the host's rule, with "browser" reserved too. */
export const machinePlace = (name: string) => { const p = placeOf(name); return p === BROWSER_PLACE ? `host-${p}` : p; };

/** Where an address points among the registered locations: the location, the path in it, and the address as shown. */
export type Resolved = { loc: FileLocation; path: string; a: Address; shown: string };

/** The dir a location's place covers, normalised ("" for the whole place). */
const dirOf = (loc: FileLocation): string => {
  const d = loc.place?.dir;
  if (!d || d === "/") return "";
  return normPath(d) ?? "";
};
/** Whether `path` is `dir` or under it. */
const under = (path: string, dir: string) => !dir || path === dir || path.startsWith(dir + "/");

/** The place names an agent can use now, each once (this browser's, the Cloud place, the machines'). */
export function placeNames(locs: FileLocation[] = locations()): string[] {
  return [...new Set(locs.map((l) => l.place?.name).filter((n): n is string => !!n))];
}

/** An address (either form, or an Address) resolved to its location and path. Throws AddressError, saying why and what
 *  there is instead, for a bare path, an unknown place, a home folder where the place has none, or a Cloud path that
 *  isn't in any volume. */
export function resolve(input: unknown, locs: FileLocation[] = locations()): Resolved {
  let a: Address;
  if (input && typeof input === "object" && "place" in (input as object)) a = input as Address;
  else {
    try { a = parse(input); } catch (e) {
      const names = placeNames(locs);
      if (typeof input === "string" && /bare path/.test((e as Error).message)) {
        const s = input.trim();
        throw new AddressError(`"${s}" is a bare path: give its place, e.g. ${BROWSER_PLACE}:${s.startsWith("/") ? s : "/" + s}. Places: ${names.join(", ") || "(none)"}.`);
      }
      throw e;
    }
  }
  const named = locs.filter((l) => l.place?.name === a.place);
  if (!named.length) throw new AddressError(`no place named ${a.place}; places are: ${placeNames(locs).join(", ") || "(none)"}`);
  if (isHomePath(a.path)) {
    if (a.place === BROWSER_PLACE) throw new AddressError(`"${a.place}:${a.path}": this browser has no home folder: write ${BROWSER_PLACE}:/…`);
    // (a machine's ~ is its own business: passed through to the one location of that name)
    const loc = named.find((l) => !dirOf(l));
    if (!loc) throw new AddressError(`"${a.place}:${a.path}": ${a.place} has no home folder`);
    return { loc, path: a.path, a, shown: format(a) };
  }
  // (the longest dir prefixing the path wins; its dir is stripped)
  let best: FileLocation | null = null, bestDir = "";
  for (const l of named) {
    const d = dirOf(l);
    if (under(a.path, d) && (best === null || d.length > bestDir.length)) { best = l; bestDir = d; }
  }
  if (!best) {
    const dirs = named.map(dirOf).filter(Boolean);
    throw new AddressError(`"${format(a)}" isn't in any of ${a.place}'s folders${dirs.length ? ` (${dirs.map((d) => `${a.place}:${d}`).join(", ")})` : ""}`);
  }
  const path = bestDir ? a.path.slice(bestDir.length) || "/" : a.path;
  return { loc: best, path, a, shown: format(a) };
}

/** A location's path as an address, as shown (the reverse of resolve). Null if the location has no place. */
export function addressOf(loc: FileLocation, path: string): string | null {
  if (!loc.place) return null;
  const d = dirOf(loc);
  const p = normPath(path) ?? "/";
  return format({ place: loc.place.name, path: d ? (p === "/" ? d : d + p) : p });
}
