// ci: web-runner order=611 runner=bun
// The page's agent addresses (address.ts) onto the Files section's locations (locations.ts): browser:/… is this
// browser's; a Cloud volume's place is the Cloud place at its folder (the longest folder prefixing the path wins); a
// machine's ~ passes through; a bare path, an unknown place, a home folder where there's none are refused, saying why;
// two locations claiming one place are both registered and neither reachable; the parser is the host's own (never a second copy).
//   bun web/workspace/test-page-address.mjs
import { addressOf, BROWSER_PLACE, parse, placeNames, placeOf, resolve } from "./address.ts";
import { addressableName } from "../cloud-volume/location.ts";
import { locations, registerLocation } from "./locations.ts";
import * as host from "../../host/src/address.ts";

let fails = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); } else console.log("ok   " + what); };
const throws = (f, re, what) => { try { f(); ok(false, what, "no error"); } catch (e) { ok(re.test(e.message), what, e.message); } };

const CLOUD = host.CLOUD_PLACE;
const loc = (id, place) => ({ id, label: id, kind: "machine", caps: {}, place, writable: () => true, status: () => "online", onChange: () => () => {}, list: async () => [], read: async () => ({ bytes: new Uint8Array(), version: "1", sha256: "" }), versions: async () => [], writeIfUnchanged: async () => ({ missing: true }), create: async () => ({}), rename: async () => ({}), trash: async () => ({}), mkdir: async () => ({}), unlink: async () => {} });
const B = loc("browser", { name: BROWSER_PLACE });
const C1 = loc("cloud:v1", { name: CLOUD, dir: "/My files" });
const C2 = loc("cloud:v2", { name: CLOUD, dir: "/My files/Shared" });
const M = loc("machine:m1", { name: "lite" });
const all = [B, C1, C2, M];

// ---- the parser is the host's
ok(parse === host.parse, "parse is the host's own function (no second copy)");
ok(placeOf === host.placeOf && BROWSER_PLACE === host.BROWSER_PLACE && placeOf("Browser") === "host-browser" && placeOf("Lite.local") === "lite-local" && placeOf(CLOUD) === "host-" + CLOUD && !host.isHostPlace(BROWSER_PLACE), "a machine's place: the host's own rule, which reserves browser as it does the Cloud place (page and host agree)", [placeOf("Browser"), placeOf(CLOUD)]);

// ---- resolve
let r = resolve("browser:/notes.md", all);
ok(r.loc === B && r.path === "/notes.md" && r.shown === "browser:/notes.md", "browser:/notes.md is this browser's /notes.md", { path: r.path, shown: r.shown });
r = resolve(`${CLOUD}:/My files/x.tex`, all);
ok(r.loc === C1 && r.path === "/x.tex", "a Cloud address: the volume whose folder prefixes it, the folder stripped", r.path);
r = resolve(`${CLOUD}:/My files/Shared/y.md`, all);
ok(r.loc === C2 && r.path === "/y.md", "…the LONGEST folder prefix wins (a volume inside another's folder)", { id: r.loc.id, path: r.path });
r = resolve(`${CLOUD}:/My files`, all);
ok(r.loc === C1 && r.path === "/", "…the volume's own folder is its root", r.path);
throws(() => resolve(`${CLOUD}:/My filesX/z`, all), /isn't in any of/, "a path that only shares a folder's letters (/My filesX) isn't in that volume");
r = resolve("lite:~/x.py", all);
ok(r.loc === M && r.path === "~/x.py", "a machine's ~/… passes through to that machine", r.path);
r = resolve("lite:/etc/hosts:3-5", all);
ok(r.loc === M && r.path === "/etc/hosts" && r.a.lines?.[0] === 3 && r.a.lines?.[1] === 5, "a line range is kept on the address, not in the path", r.a);
r = resolve("sb://browser/a%20b.md", all);
ok(r.loc === B && r.path === "/a b.md", "the link form resolves too", r.path);
throws(() => resolve("/notes.md", all), /bare path.*browser:\/notes\.md/, "a bare path: refused, with the address to write instead");
throws(() => resolve("nope:/x", all), /no place named nope; places are: browser, /, "an unknown place: refused, listing the places");
throws(() => resolve("browser:~/x", all), /no home folder/, "this browser has no home folder");
throws(() => resolve(`${CLOUD}:~/x`, all), /no home folder/, "nor does Cloud (the host's own rule)");
throws(() => resolve("browser:/a/../../x", all), /above the root/, "a path above the root is refused");
throws(() => resolve(`${CLOUD}:/Elsewhere/x`, all), /isn't in any of/, "a Cloud path outside every volume: refused, naming the volumes' folders");
ok(JSON.stringify(placeNames(all)) === JSON.stringify(["browser", CLOUD, "lite"]), "placeNames: each place once", placeNames(all));
ok(addressOf(C1, "/x.tex") === `${CLOUD}:/My files/x.tex` && addressOf(B, "/") === "browser:/" && addressOf(C2, "/") === `${CLOUD}:/My files/Shared`, "addressOf is resolve's reverse", [addressOf(C1, "/x.tex"), addressOf(C2, "/")]);
for (const a of ["browser:/n.md", `${CLOUD}:/My files/Shared/q.txt`, "lite:/etc/hosts"]) { const x = resolve(a, all); ok(addressOf(x.loc, x.path) === a, `round trip: ${a}`); }

// ---- a machine whose location's top is its home folder: "~/…" and an absolute path name the one file, from there
{
  let home = null;
  const H = { ...loc("machine:h", { name: "box" }), home: { now: () => home, ask: async () => home } };
  const at = (a) => { const x = resolve(a, [B, H]); return [x.path, x.shown]; };
  ok(at("box:~/x.txt").join() === "/x.txt,box:~/x.txt" && at("box:~").join() === "/,box:~" && at("sb://box/~/a%20b#L3").join() === "/a b,box:~/a b:3", "a machine's ~ is its location's top, its home folder known or not", at("box:~/x.txt"));
  throws(() => resolve("box:/home/u/x.txt", [H]), /home folder isn't known here yet: write box:~/, "an absolute path before the home folder is known: said, never taken from the top");
  home = "/home/u";
  ok(at("box:/home/u/x.txt").join() === "/x.txt,box:~/x.txt" && at("box:/home/u/home/u/x.txt:7").join() === "/home/u/x.txt,box:~/home/u/x.txt:7" && at("box:/home/u").join() === "/,box:~", "an absolute path in the home folder: the file at that path, not one so named inside the folder", at("box:/home/u/x.txt"));
  throws(() => resolve("box:/etc/hosts", [H]), /outside box's home folder \(\/home\/u\)/, "one outside it: refused, saying so");
  throws(() => resolve("box:/home/u2/x", [H]), /outside box's home folder/, "…and one in a folder whose name only begins so");
  throws(() => resolve("sb://box/~/x%3A10", [H]), /ends like a line reference/, "a name ending \":10\" there: refused as elsewhere");
  ok(addressOf(H, "/x.txt") === "box:~/x.txt" && addressOf(H, "/") === "box:~" && addressOf(H, "/x:10") === null && ["/x.txt", "/home/u/x.txt", "/"].every((p) => at(addressOf(H, p))[0] === p), "addressOf: under ~, and resolve's reverse", addressOf(H, "/x.txt"));
  home = "/";
  ok(at("box:/x.txt").join() === "/x.txt,box:~/x.txt" && at("box:/").join() === "/,box:~", "a home folder that's the root: the same path, one address", at("box:/x.txt"));
}

// ---- what no address reaches: an invalid dir, a shared place; every location still registered
{
  const BAD = loc("cloud:bad", { name: CLOUD, dir: "../x" });
  throws(() => resolve(`${CLOUD}:/Elsewhere/secret.txt`, [B, C1, BAD]), /isn't in any of/, "a volume with an invalid folder (\"../x\") never covers the whole Cloud place");
  ok(!placeNames([B, BAD]).includes(CLOUD) && addressOf(BAD, "/x") === null, "…it isn't reachable at all: not a place, no address");
  ok(addressableName("Research") && !addressableName("a/b") && !addressableName("..") && !addressableName(".") && !addressableName("  ") && !addressableName("x\u0001y"), "a Cloud volume gets a place only for a clean folder name (no \"/\", not . or .., not blank, no control characters)");
  const HID = { ...loc("cloud:ab", undefined), kind: CLOUD, label: "a/b" };
  throws(() => resolve(`${CLOUD}:/a/b/x`, [B, loc("cloud:a", { name: CLOUD, dir: "/a" }), HID].filter((l) => l.id !== "cloud:a")), /can't be part of an address.*a\/b/, "…and resolve says which volumes no address reaches, and why");
  const R1 = { ...loc("cloud:r1", { name: CLOUD, dir: "/Research" }), label: "Research" }, R2 = { ...loc("cloud:r2", { name: CLOUD, dir: "/Research" }), label: "Research" };
  const off = [registerLocation(R1), registerLocation(R2)];
  ok(locations().some((l) => l.id === "cloud:r1") && locations().some((l) => l.id === "cloud:r2"), "two volumes with one name are both registered (both drawn in Files)");
  throws(() => resolve(`${CLOUD}:/Research/notes.md`, [B, R1, R2]), /two volumes are named "Research" \("Research", "Research"\): rename one/, "…neither is reachable by address, and resolve names the clash");
  ok(!placeNames([R1, R2]).includes(CLOUD), "…nor listed as a place");
  for (const f of off) f();
  const N1 = loc("cloud:n1", { name: CLOUD, dir: "/a//b" }), N2 = loc("cloud:n2", { name: CLOUD, dir: "/a/b" }), N3 = loc("cloud:n3", { name: CLOUD, dir: "/a/b/." }), N4 = loc("cloud:n4", { name: CLOUD, dir: "/y/../a/b" });
  r = resolve(`${CLOUD}:/a/b/x`, [N1, N2, N3, N4]);
  ok(r.loc === N2 && r.path === "/x", "a folder that isn't clean as it is (\"/a//b\", \"/a/b/.\", \"/y/../a/b\") isn't reachable, and never doubles up with the clean one", r.loc.id);
  const DOT = loc("cloud:dot", { name: CLOUD, dir: "/." });
  throws(() => resolve(`${CLOUD}:/Anything/y`, [B, DOT]), /no place named/, "a folder \"/.\" never widens to the whole Cloud place");
  const L1 = { ...loc("m:a", { name: "lab", dir: "/a/b" }), label: "lab one" }, L2 = { ...loc("m:b", { name: "lab", dir: "/a/b" }), label: "" };
  throws(() => resolve("lab:/a/b/x", [L1, L2]), /two places cover lab:\/a\/b \("lab one", ""\): rename one/, "a machine place's clash says which folder two places cover, each name quoted (a blank one shows)");
  const BL = { ...loc("cloud:blank", undefined), kind: CLOUD, label: " " };
  throws(() => resolve(`${CLOUD}:/x`, [B, C1, BL]), /aren't reachable by address: " "/, "an unaddressable volume's name is quoted, so a blank one shows");
  r = resolve({ place: "browser", path: "/a/../b.md" }, [B]);
  ok(r.path === "/b.md" && r.shown === "browser:/b.md", "an Address object is normalised as text is", r);
  throws(() => resolve({ place: "BAD", path: "x" }, [B]), /isn't a place name|absolute/, "…and checked as text is");
  ok(addressOf(B, "/Attachments/c/data:10") === null && addressOf(B, "/Attachments/c/data:3-4") === null && addressOf(B, "/a:b.txt") === "browser:/a:b.txt", "addressOf a name ending :N or :N-M is null (it would read as a line range); other colons are fine", addressOf(B, "/a:b.txt"));
  // (a link naming a file whose name ends ":10" (%3A10): refused, never shown as an address meaning line 10 of another)
  throws(() => resolve("sb://browser/data%3A10", [B]), /ends like a line reference/, "a link to a name ending \":10\" is refused: its address would read as line 10 of \"data\"");
  r = resolve("sb://browser/data%3Ax", [B]);
  ok(r.shown === "browser:/data:x" && r.path === "/data:x", "…another colon in a link's name is fine", r.shown);
  ok(addressOf(C1, "trash:abc") === null && addressOf(C1, "Trash/x") === null, "addressOf a path that isn't absolute (a Trash path) is null, never the volume's root");
}

console.log(`\n${checks - fails}/${checks} passed`);
if (fails) process.exit(1);
