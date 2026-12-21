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
// A location says its place on itself (FileLocation.place). Two locations claiming the same place name and dir are both
// registered (both drawn in Files), and neither is reachable by address until one is renamed: resolve says so, and an
// address never means two places.
import { AddressError, CLOUD_PLACE, format, isHomePath, normPath, parse, placeOf, type Address } from "../../host/src/address";
import { locations, type FileLocation } from "./locations";

export { AddressError, CLOUD_PLACE, format, isHomePath, link, parse, placeOf, tryParse, type Address } from "../../host/src/address";

/** "This browser"'s place name: reserved, as the Cloud place is (no machine is named it). */
export const BROWSER_PLACE = "browser";
/** A machine's place name from its name: the host's rule, with "browser" reserved too. */
export const machinePlace = (name: string) => { const p = placeOf(name); return p === BROWSER_PLACE ? `host-${p}` : p; };

/** Where an address points among the registered locations: the location, the path in it, and the address as shown. */
export type Resolved = { loc: FileLocation; path: string; a: Address; shown: string };

/** The dir a location's place covers, normalised: "" for the whole place, null if it isn't a clean absolute path (then
 *  the location isn't reachable by address: an invalid dir never widens to the whole place). */
export const dirOf = (loc: FileLocation): string | null => {
  const d = loc.place?.dir;
  if (d === undefined || d === "/") return "";
  if (typeof d !== "string") return null;
  const n = normPath(d);
  return n === null ? null : n === "/" ? "" : n;
};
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
  // (a folder two locations claim: said, with what to do)
  const clashWords = (c: { dir: string; labels: string[] }) => `two ${a.place === CLOUD_PLACE ? "volumes" : "places"} are named ${c.dir ? c.dir.slice(1) : a.place} (${c.labels.join(", ")}): rename one`;
  // (Cloud volumes drawn in Files whose names can't be part of an address: said, so the person can rename one)
  const hidden = a.place === CLOUD_PLACE ? locs.filter((l) => l.kind === CLOUD_PLACE && (!l.place || dirOf(l) === null)).map((l) => l.label) : [];
  const hiddenWords = hidden.length ? `; volumes whose names can't be part of an address aren't reachable by address: ${hidden.join(", ")} (rename one to reach it)` : "";
  if (!named.length) {
    if (clashed.length) throw new AddressError(`"${format(a)}": ${clashWords(clashed[0])}`);
    throw new AddressError(`no place named ${a.place}; places are: ${placeNames(locs).join(", ") || "(none)"}${hiddenWords}`);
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
  return { loc: best.loc, path, a, shown: format(a) };
}

/** A location's path as an address, as shown (the reverse of resolve). Null if the location has no usable place, or the
 *  path isn't one of its absolute paths (a Trash path, say). */
export function addressOf(loc: FileLocation, path: string): string | null {
  if (!loc.place) return null;
  const d = dirOf(loc);
  const p = normPath(path);
  if (d === null || p === null) return null;
  return format({ place: loc.place.name, path: d ? (p === "/" ? d : d + p) : p });
}
