// (from the sb-host prototype, tag landing-spec-2026-12-20 = ce8d52e, src/address.ts; unchanged below this line)
// Addresses: one name per file, everywhere (notes/files-namespace-spec.md). KEEP IDENTICAL: the page has its own copy of
// this file (made from this one); a change here is made there too, and the reverse, so the host and the page always
// read an address the same way.
//
//   canonical:  place:~/path           lite:~/paper.tex: under the host's home folder (DECIDED, William, Dec 19), so an
//                                      address survives moving the host to a machine with another home path
//               place:/abs/path        lite:/etc/hosts, cloud:/papers/rh.tex: anywhere else (no escaping: spaces stay)
//               place:~/path:42        a line (either form)
//               place:/abs/path:10-20  lines
//   link:       sb://place/~/path#L10-L20, sb://place/abs/path#L10-L20   (percent-encoded; only where a URL is needed;
//               accepted by parse too). A first folder literally named "~" is written %7E there.
//
// The place is the first segment only ("lite:/a:b.txt" is the file "/a:b.txt" on lite). Place names are lowercase
// [a-z0-9-], at least 2 characters (so a Windows drive, "C:/x", is never a place). "cloud" is the Cloud drive's,
// reserved: no host may be named that, and it has no home folder (cloud:~ is refused); "browser" (a page's own files) is
// reserved the same way. A path is absolute, or "~" or
// "~/…" (the place's home folder: only its host knows where that is, resolveHome), normalised ("." and ".." resolved,
// ".." above the root or above ~ refused), with no control characters. A trailing ":N" or ":N-M" is always a line
// reference. Both forms are read everywhere; what's shown or copied is format(a, home): "~/…" for a path under home, an
// old absolute one too ("lite:/home/wstein/x" is "lite:~/x" when lite's home is /home/wstein).

/** `path`: absolute ("/…"), or the place's home folder ("~") or under it ("~/…"). */
export type Address = { place: string; path: string; lines?: [number, number] };

export class AddressError extends Error {}

const PLACE_RE = /^[a-z0-9-]{2,63}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;
const MAX_PATH = 4096;

/** A place's name: lowercase [a-z0-9-], 2 to 63 characters ("cloud" included: it is the Cloud drive's). */
export const isPlace = (s: unknown): s is string => typeof s === "string" && PLACE_RE.test(s);
/** The Cloud drive's place name. (Spelled once, here: scripts/check-no-server-imports.mjs lists this line as the word
 *  used as data, not a path into web/cloud/.) */
export const CLOUD_PLACE = "cloud";
/** A browser page's own files' place name (its workspace): reserved as the Cloud drive's is, so a page and a host never
 *  read "browser:" two ways. */
export const BROWSER_PLACE = "browser";
/** A name a host may have as its place: a place name that isn't the Cloud drive's or a browser page's. */
export const isHostPlace = (s: unknown): s is string => isPlace(s) && s !== CLOUD_PLACE && s !== BROWSER_PLACE;

/** A host's place name from its name ("Lite.local" → "lite-local"; "cloud", "browser", too short or empty →
 *  "host-<name>" or "host"). */
export function placeOf(hostName: string): string {
  let s = String(hostName ?? "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63).replace(/-+$/, "");
  if (s === CLOUD_PLACE || s === BROWSER_PLACE || s.length < 2) s = `host${s ? "-" + s : ""}`;
  return s;
}

/** An absolute path, normalised: "." and empty segments dropped, ".." resolved; null if it isn't absolute, goes above
 *  the root, is too long, or has a control character. */
export function normPath(p: unknown): string | null {
  if (typeof p !== "string" || !p.startsWith("/") || p.length > MAX_PATH || CONTROL_RE.test(p)) return null;
  const out: string[] = [];
  for (const seg of p.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") { if (!out.length) return null; out.pop(); continue; }
    out.push(seg);
  }
  return "/" + out.join("/");
}

/** A path under the home folder, as written: "~" or "~/…". */
export const isHomePath = (p: unknown): boolean => typeof p === "string" && (p === "~" || p.startsWith("~/"));
/** An address's path, normalised: an absolute one (normPath), or "~" / "~/a/b" (".." never above ~); null if neither. */
export function normAddrPath(p: unknown): string | null {
  if (typeof p !== "string" || !isHomePath(p)) return normPath(p);
  const n = normPath(p.slice(1) || "/");
  return n === null ? null : n === "/" ? "~" : "~" + n;
}
/** The absolute path of `path` on a host whose home folder is `home`: "~/…" made absolute; an absolute one as it is.
 *  Null if it's under ~ and the home isn't known. */
export function absPath(path: string, home: string | null | undefined): string | null {
  if (!isHomePath(path)) return path;
  const h = home ? normPath(home) : null;
  if (!h) return null;
  // (".." never above ~, as normAddrPath reads it: "~/.." is no path, not the home's parent)
  const rel = normAddrPath(path);
  if (rel === null) return null;
  return rel === "~" ? h : normPath(h + rel.slice(1));
}
/** A path as written for a host whose home folder is `home`: "~/…" under it, absolute elsewhere. */
export function homeRelative(path: string, home: string | null | undefined): string {
  const h = home ? normPath(home) : null;
  if (!h || h === "/" || isHomePath(path)) return path;
  return path === h ? "~" : path.startsWith(h + "/") ? "~" + path.slice(h.length) : path;
}
/** The address with an absolute path (its home folder's, for "~/…"): what the place's files are asked for by. Throws
 *  AddressError if it's under ~ and the home isn't known. */
export function resolveHome(a: Address, home: string | null | undefined): Address {
  if (isHomePath(a.path) && normAddrPath(a.path) === null) throw new AddressError(`${a.place}:${a.path}: the path goes above the home folder`);
  const path = absPath(a.path, home);
  if (path === null) throw new AddressError(`${a.place}:${a.path}: ${a.place}'s home folder isn't known here yet`);
  return path === a.path ? a : { ...a, path };
}

const lineNo = (s: string) => { const n = Number(s); return Number.isSafeInteger(n) && n >= 1 ? n : null; };
function linesOf(a: string, b: string | undefined): [number, number] {
  const x = lineNo(a), y = b === undefined ? x : lineNo(b);
  if (x === null || y === null || y < x) throw new AddressError(`not a line range: ${a}${b !== undefined ? "-" + b : ""}`);
  return [x, y];
}
function checkPlace(place: string, raw: string) {
  if (!place) throw new AddressError(`"${raw}" has no place: write place:/path (e.g. lite:~/x.py, lite:/etc/hosts or cloud:/notes.md)`);
  if (!isPlace(place)) {
    if (/^[A-Za-z]$/.test(place)) throw new AddressError(`"${raw}" looks like a Windows drive, not a place: write place:/path (e.g. lite:~/x.py, lite:/etc/hosts or cloud:/notes.md)`);
    throw new AddressError(`"${place}" isn't a place name (lowercase letters, digits and -, at least 2 characters)`);
  }
}

function checkHome(place: string, raw: string) {
  if (place === CLOUD_PLACE) throw new AddressError(`"${raw}": Cloud has no home folder: write cloud:/… (e.g. cloud:/notes.md)`);
  if (place === BROWSER_PLACE) throw new AddressError(`"${raw}": this browser has no home folder: write ${BROWSER_PLACE}:/… (e.g. ${BROWSER_PLACE}:/notes.md)`);
}

/** An address, either form, read: {place, path, lines?}. Throws AddressError, saying why, if it isn't one. */
export function parse(s: unknown): Address {
  if (typeof s !== "string") throw new AddressError("an address is text: place:/path");
  const raw = s.trim();
  if (!raw) throw new AddressError("an empty address: write place:/path");
  // (a link may percent-encode each character of the path as up to 12 characters; the decoded path is held to
  //  MAX_PATH below, so a link this module made always reads back)
  if (raw.length > (/^sb:\/\//i.test(raw) ? 12 * MAX_PATH : MAX_PATH) + 100) throw new AddressError("that address is too long");
  if (CONTROL_RE.test(raw)) throw new AddressError("an address can't have control characters");
  if (/^sb:\/\//i.test(raw)) {
    const rest = raw.slice(5), hash = rest.indexOf("#");
    const body = hash >= 0 ? rest.slice(0, hash) : rest, frag = hash >= 0 ? rest.slice(hash + 1) : "";
    const slash = body.indexOf("/");
    const place = slash >= 0 ? body.slice(0, slash) : body;
    // (sb://lite/~/x: under the home folder; a first folder literally named "~" is %7E)
    const enc = slash >= 0 ? body.slice(slash) : "/", home = enc === "/~" || enc.startsWith("/~/");
    let path: string;
    try { path = decodeURIComponent(home ? enc.slice(2) || "/" : enc); } catch { throw new AddressError(`"${raw}" isn't percent-encoded properly`); }
    checkPlace(place, raw);
    if (home) checkHome(place, raw);
    let norm = normPath(path);
    if (norm !== null && home) norm = norm === "/" ? "~" : "~" + norm;
    if (norm === null) throw new AddressError(CONTROL_RE.test(path) ? "an address can't have control characters" : `"${raw}": the path goes above ${home ? "the home folder" : "the root"}`);
    if (!frag) return { place, path: norm };
    const m = /^L(\d+)(?:-L?(\d+))?$/.exec(frag);
    if (!m) throw new AddressError(`"#${frag}" isn't a line reference (#L42 or #L10-L20)`);
    return { place, path: norm, lines: linesOf(m[1], m[2]) };
  }
  const colon = raw.indexOf(":");
  if (raw.startsWith("/") || raw.startsWith("~") || raw.startsWith(".") || colon < 0) throw new AddressError(`"${raw}" is a bare path: an address needs its place, place:/path (e.g. lite:~/x.py, lite:/etc/hosts or cloud:/notes.md)`);
  const place = raw.slice(0, colon);
  checkPlace(place, raw);
  let rest = raw.slice(colon + 1);
  const home = rest === "~" || rest.startsWith("~/") || /^~:\d+(?:-\d+)?$/.test(rest);
  if (!rest.startsWith("/") && !home) throw new AddressError(`"${raw}": the path must be absolute, ${place}:/…, or under the home folder, ${place}:~/…`);
  if (home) checkHome(place, raw);
  let lines: [number, number] | undefined;
  const m = /:(\d+)(?:-(\d+))?$/.exec(rest);
  if (m) { lines = linesOf(m[1], m[2]); rest = rest.slice(0, m.index); }
  const norm = normAddrPath(rest);
  if (norm === null) throw new AddressError(`"${raw}": the path goes above ${home ? "the home folder" : "the root"}`);
  return lines ? { place, path: norm, lines } : { place, path: norm };
}

/** parse, or null. */
export function tryParse(s: unknown): Address | null { try { return parse(s); } catch { return null; } }

function checked(a: Address, home?: string | null): Address {
  if (!a || !isPlace(a.place)) throw new AddressError(`"${a?.place}" isn't a place name`);
  let path = normAddrPath(a.path);
  if (path === null) throw new AddressError(`"${a.path}" isn't an absolute path (or one under ~)`);
  if (isHomePath(path)) checkHome(a.place, `${a.place}:${path}`);
  // (Cloud and a browser page have no home folder: their paths are never written ~/…, which neither reads)
  else if (a.place !== CLOUD_PLACE && a.place !== BROWSER_PLACE) path = homeRelative(path, home);
  if (a.lines) linesOf(String(a.lines[0]), String(a.lines[1]));
  return { place: a.place, path, ...(a.lines ? { lines: [a.lines[0], a.lines[1]] as [number, number] } : {}) };
}

/** The canonical written form: place:/path, place:/path:42, place:/path:10-20; with the place's home folder (`home`, a
 *  host's), place:~/path for a path under it. */
export function format(a: Address, home?: string | null): string {
  const c = checked(a, home);
  return `${c.place}:${c.path}${c.lines ? `:${c.lines[0]}${c.lines[1] !== c.lines[0] ? `-${c.lines[1]}` : ""}` : ""}`;
}

/** The link form: sb://place/path#L10-L20, each path segment percent-encoded; sb://place/~/path under the home folder
 *  (`home`, as format), a first folder literally named "~" written %7E. */
export function link(a: Address, home?: string | null): string {
  const c = checked(a, home);
  const enc = (p: string) => p.split("/").map((x) => encodeURIComponent(x)).join("/");
  const path = isHomePath(c.path) ? "/~" + enc(c.path.slice(1)) : c.path === "/" ? "/" : enc(c.path).replace(/^\/~(?=\/|$)/, "/%7E");
  return `sb://${c.place}${path}${c.lines ? `#L${c.lines[0]}${c.lines[1] !== c.lines[0] ? `-L${c.lines[1]}` : ""}` : ""}`;
}
