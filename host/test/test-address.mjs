// Addresses (host/src/address.ts): parse, format, link, placeOf, normPath. Both forms, line references, round trips,
// spaces, colons in names, Windows drives, control characters, "..", bare and relative paths.
//   bun host/test/test-address.mjs
// ci: checks.1 order=54 runner=bun
import { AddressError, absPath, BROWSER_PLACE as B, CLOUD_PLACE as C, format, isHostPlace, isPlace, link, normPath, parse, placeOf, resolveHome, tryParse } from "../src/address.ts";
let failures = 0, n = 0;
const ok = (c, m, d) => { n++; console.log((c ? "ok   " : "FAIL ") + m + (d !== undefined ? "  " + JSON.stringify(d).slice(0, 300) : "")); if (!c) failures++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const is = (s, want, m) => { let got; try { got = parse(s); } catch (e) { got = "ERR " + e.message; } ok(eq(got, want), m ?? `parse ${JSON.stringify(s)}`, got); };
const bad = (s, re, m) => { let e = null; try { parse(s); } catch (x) { e = x; } ok(e instanceof AddressError && (!re || re.test(e.message)), m ?? `refused ${JSON.stringify(s)}`, e?.message ?? "accepted"); };

// the canonical form
is("lite:/home/wstein/x.py", { place: "lite", path: "/home/wstein/x.py" });
is(`${C}:/papers/rh.tex`, { place: C, path: "/papers/rh.tex" });
is("lite:/x.py:42", { place: "lite", path: "/x.py", lines: [42, 42] });
is("lite:/x.py:10-20", { place: "lite", path: "/x.py", lines: [10, 20] });
is("lite:/", { place: "lite", path: "/" });
is("  lite:/a  ", { place: "lite", path: "/a" }, "surrounding whitespace trimmed");
is("lite:/my files/a b.txt", { place: "lite", path: "/my files/a b.txt" }, "spaces stay as they are");
is("lite:/a:b.txt", { place: "lite", path: "/a:b.txt" }, "a colon in a name: the place is the first segment only");
is("lite:/a:b:c/d:e.txt:7", { place: "lite", path: "/a:b:c/d:e.txt", lines: [7, 7] }, "colons in names, and a line");
is("lite:/x:y:3-4", { place: "lite", path: "/x:y", lines: [3, 4] });
is("my-host2:/a", { place: "my-host2", path: "/a" }, "digits and - in a place");
is("lite:/a/./b//c/../d/", { place: "lite", path: "/a/b/d" }, "normalised: . // .. trailing /");
is("lite:/a/..", { place: "lite", path: "/" });
is("lite:/ünï/çødé €.md", { place: "lite", path: "/ünï/çødé €.md" }, "unicode stays");
is("lite:/a%20b", { place: "lite", path: "/a%20b" }, "no decoding in the canonical form");
is("lite:/a#b", { place: "lite", path: "/a#b" }, "# is just a character in the canonical form");
// the link form
is("sb://lite/home/wstein/x.py", { place: "lite", path: "/home/wstein/x.py" });
is("sb://lite/home/wstein/x.py#L10-L20", { place: "lite", path: "/home/wstein/x.py", lines: [10, 20] });
is("sb://lite/x.py#L42", { place: "lite", path: "/x.py", lines: [42, 42] });
is("sb://lite/x.py#L10-20", { place: "lite", path: "/x.py", lines: [10, 20] }, "#L10-20 too");
is("sb://lite/my%20files/a%3Ab.txt", { place: "lite", path: "/my files/a:b.txt" }, "percent-decoded");
is("sb://lite/a%23b%3F", { place: "lite", path: "/a#b?" }, "an encoded # and ? are the name's");
is("sb://lite", { place: "lite", path: "/" }, "no path: the root");
is(`sb://${C}/`, { place: C, path: "/" });
is("SB://lite/x", { place: "lite", path: "/x" }, "the scheme in any case");
// refused
bad("/home/wstein/x.py", /bare path/, "a bare absolute path");
bad("x.py", /bare path/, "a bare relative name");
bad("./x.py", /bare path/);
bad("~/x.py", /bare path/);
bad("../x", /bare path/);
bad("", /empty/);
bad("   ");
bad(42);
bad(null);
bad("C:/x", /Windows/, "C:/x: a Windows drive is never a place");
bad("c:/x", /Windows/, "c:/x too");
bad("C:\\x\\y", /Windows/, "C:\\x\\y too");
bad("Lite:/x", /place name/, "upper case isn't a place");
bad("li_te:/x", /place name/);
bad("l:/x", /Windows|place/, "a one-letter place");
bad(":/x", /no place/);
bad("lite:x.py", /absolute/, "a relative path after the place");
bad("lite:", /absolute/);
is("lite:~/x", { place: "lite", path: "~/x" }, "lite:~/x: under the home folder (address-home.mjs has the rest)");
bad("lite:/../etc/passwd", /above the root/, ".. above the root");
bad("lite:/a/../../b", /above the root/);
bad("lite:/a\u0000b", /control/, "NUL");
bad("lite:/a\nb", /control/, "a newline");
bad("lite:/a\tb", /control/, "a tab");
bad("lite:/a\u001bb", /control/, "ESC");
bad("lite:/a\u0085b", /control/, "a C1 control");
bad("lite:/x.py:0", /line/, "line 0");
bad("lite:/x.py:20-10", /line/, "a backwards range");
bad("sb://lite/x#L0", /line/);
bad("sb://lite/x#foo", /line reference/, "a fragment that isn't lines");
bad("sb://lite/%E0%A4%A", /percent/, "bad percent-encoding");
bad("sb://lite/a%00b", /control/, "an encoded NUL");
bad("sb://lite/a%0Ab", /control/, "an encoded newline");
bad("sb://lite/../x", /above the root/);
bad("sb://lite/a/%2E%2E/%2E%2E/x", /above the root/, "encoded .. above the root");
bad("sb://C/x", /Windows/);
bad("sb:///x", /no place/);
bad("lite:/" + "a".repeat(5000), /long/);
ok(tryParse("/x") === null && eq(tryParse("lite:/x"), { place: "lite", path: "/x" }), "tryParse: null or the address");

// format and link
ok(format({ place: "lite", path: "/a b/c.py" }) === "lite:/a b/c.py", "format: spaces as they are");
ok(format({ place: "lite", path: "/x.py", lines: [42, 42] }) === "lite:/x.py:42", "format: one line");
ok(format({ place: "lite", path: "/x.py", lines: [10, 20] }) === "lite:/x.py:10-20", "format: a range");
ok(format({ place: "lite", path: "/a/./b/../c/" }) === "lite:/a/c", "format normalises");
ok(link({ place: "lite", path: "/my files/a:b#c?.txt", lines: [10, 20] }) === "sb://lite/my%20files/a%3Ab%23c%3F.txt#L10-L20", "link: percent-encoded, #L10-L20", link({ place: "lite", path: "/my files/a:b#c?.txt", lines: [10, 20] }));
ok(link({ place: "lite", path: "/x", lines: [3, 3] }) === "sb://lite/x#L3", "link: one line");
ok(link({ place: C, path: "/" }) === `sb://${C}/`, "link: the root");
for (const [a, re] of [[{ place: "C", path: "/x" }, /place/], [{ place: "lite", path: "x" }, /absolute/], [{ place: "lite", path: "/../x" }, /absolute/], [{ place: "lite", path: "/a\nb" }, /absolute/], [{ place: "lite", path: "/x", lines: [5, 2] }, /line/]]) {
  let e = null; try { format(a); } catch (x) { e = x; } ok(e instanceof AddressError && re.test(e.message), `format refuses ${JSON.stringify(a)}`, e?.message);
}

// round trips: canonical → parse → format, and → link → parse, for awkward names
const names = ["/home/wstein/x.py", "/", "/a b/c d.txt", "/a:b.txt", "/a:b/c:d", "/x:12abc", "/%41", "/a#b", "/a?b", "/a&b=c", "/a+b", "/ü/€/漢字.md", "/.hidden/.x", "/a'b\"c", "/a\\b", "/~/x", "/-x", "/@x"];
for (const path of names) for (const lines of [undefined, [1, 1], [3, 9]]) {
  const a = { place: "lite", path, ...(lines ? { lines } : {}) };
  const f = format(a), l = link(a);
  let p1, p2; try { p1 = parse(f); } catch (e) { p1 = e.message; } try { p2 = parse(l); } catch (e) { p2 = e.message; }
  ok(eq(p1, a) && eq(p2, a) && format(p1) === f && link(p2) === l, `round trip ${JSON.stringify(path)}${lines ? " " + lines.join("-") : ""}`, [f, l, p1, p2]);
}
// a name ending in a space: the written form is trimmed (text around it), the link form keeps it
ok(eq(parse(link({ place: "lite", path: "/a b " })), { place: "lite", path: "/a b " }) && eq(parse("lite:/a b "), { place: "lite", path: "/a b" }), "a name ending in a space: kept by the link form, trimmed from the written form");
// a name ending in :digits is read as a line reference in the canonical form (the link form keeps it as a name)
ok(eq(parse(link({ place: "lite", path: "/x:12" })), { place: "lite", path: "/x:12" }) && eq(parse("lite:/x:12"), { place: "lite", path: "/x", lines: [12, 12] }), "a name ending :12: a line in the canonical form, the name in the link form");

// places
ok(isPlace("lite") && isPlace(C) && isPlace("a1") && !isPlace("a") && !isPlace("Lite") && !isPlace("a_b") && !isPlace("a".repeat(64)) && !isPlace(""), "isPlace");
ok(isHostPlace("lite") && !isHostPlace(C), "cloud is reserved: no host's place");
ok(placeOf("Lite") === "lite" && placeOf("lite.local") === "lite-local" && placeOf(C) === `host-${C}` && placeOf("x") === "host-x" && placeOf("") === "host" && placeOf("My Mac_Book!") === "my-mac-book" && placeOf("--a--") === "host-a", "placeOf: a host's name made a place name", ["Lite", "lite.local", C, "x", "", "My Mac_Book!", "--a--"].map(placeOf));
ok(isHostPlace(placeOf("Cloud")) && isHostPlace(placeOf("é")), "placeOf always gives a host's place name");
ok(B === "browser" && !isHostPlace(B) && placeOf("Browser") === `host-${B}` && isHostPlace(placeOf(B)) && tryParse(B + ":~") === null && tryParse(B + ":~/x") === null && tryParse(B + ":/x")?.place === B, "a browser page's place name is reserved as the Cloud drive's is: no host's, no home folder", [placeOf("Browser")]);
// (a browser page has no home folder: its address is never written ~/… under a home given, which parse would refuse)
{ const a = { place: B, path: "/home/u/x.md" }; const f = format(a, "/home/u"), l = link(a, "/home/u"); ok(f === "browser:/home/u/x.md" && tryParse(f)?.path === a.path && tryParse(l)?.path === a.path, "format and link of a browser address under a home given: absolute, and each reads back", [f, l]); }
// normPath
ok(normPath("/a/../b") === "/b" && normPath("a") === null && normPath("/..") === null && normPath("/a\u0000") === null && normPath("/") === "/" && normPath("//a//") === "/a", "normPath");

// boundaries (a mutation sweep, Dec 20)
ok(normPath("/" + "a".repeat(4095)) === "/" + "a".repeat(4095) && normPath("/" + "a".repeat(4096)) === null, "normPath: a path of exactly 4096 characters is accepted, one more is refused");
{ let e = null; try { resolveHome({ place: "lite", path: "~/x.py" }, null); } catch (x) { e = x; } ok(e instanceof AddressError && /home folder isn't known/.test(e.message), "resolveHome: under ~ with the home unknown, refused saying why", e?.message); }
ok(JSON.stringify(resolveHome({ place: "lite", path: "~/x.py" }, "/home/w")) === '{"place":"lite","path":"/home/w/x.py"}' && JSON.stringify(resolveHome({ place: "lite", path: "/etc/x" }, null)) === '{"place":"lite","path":"/etc/x"}', "resolveHome: ~ resolved with a known home; an absolute path needs none");

// (review #9: a link this module makes always reads back, however much the path's characters encode to)
{
  const a = { place: "lite", path: "/" + ("漢".repeat(50) + "/").repeat(10) + "z" }, b = { place: "lite", path: "~/" + ("界".repeat(53) + "/").repeat(9) + "x" };
  for (const x of [a, b]) { let got; try { got = parse(link(x)); } catch (e) { got = "ERR " + e.message; } ok(eq(got, x), `link round trip of a long non-ASCII path (${link(x).length} characters)`, got); }
}
// (review #10: ~/.. never resolves above the home folder)
ok(absPath("~/..", "/home") === null && absPath("~/../etc", "/home/w") === null && absPath("~/a/../b", "/home/w") === "/home/w/b" && absPath("~", "/home/w") === "/home/w", "absPath: .. never above ~ (as normAddrPath reads it)");
{ let e = null; try { resolveHome({ place: "lite", path: "~/.." }, "/home"); } catch (x) { e = x; } ok(e instanceof AddressError && /above the home folder/.test(e.message), "resolveHome: ~/.. refused, never the root", e?.message); }
// (review #15: the reserved place's name pinned on its own, not only through the constant)
const RESERVED_PLACE = "cloud";
ok(C === RESERVED_PLACE && !isHostPlace(RESERVED_PLACE) && tryParse(RESERVED_PLACE + ":~") === null && tryParse(RESERVED_PLACE + ":/x")?.place === RESERVED_PLACE, "the Cloud drive's place name is reserved: no host's, no home folder");

console.log(`\n${n - failures}/${n} passed`);
process.exit(failures ? 1 : 0);
