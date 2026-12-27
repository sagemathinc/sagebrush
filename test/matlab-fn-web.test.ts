import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/system_web.py and system_uri.py: web addresses read from a folder's snapshot, never the network.
const CLI = join(__dirname, "..", "src", "cli.js");
const work = mkdtempSync(join(tmpdir(), "matlab-web-"));
process.on("exit", () => rmSync(work, { recursive: true, force: true }));

const PINNED: [string, string, Buffer, number?][] = [
  ["/rec?id=7&tag=x+y", "application/json", Buffer.from('{"id":7,"names":["Ann","Bo"],"ok":true}')],
  ["/text", "text/plain; charset=ISO-8859-1", Buffer.from([0x63, 0x61, 0x66, 0xe9])],
  ["/utf", "text/html", Buffer.from("<p>é</p>")],
  ["/bin", "application/octet-stream", Buffer.from([0, 200, 255])],
  ["/t.csv", "text/csv", Buffer.from("a,b\n1,2\n")],
  ["/pic", "image/png", Buffer.from([137, 80])],
  ["/doc", "application/xml", Buffer.from("<a/>")],
  ["/gone", "text/html", Buffer.from("no"), 404],
  ["/list?v=1,2,3", "text/plain", Buffer.from("csv")],
  ["/list?v=1&v=2", "text/plain", Buffer.from("repeating")],
  ["/when?at=2031-04-05", "text/plain", Buffer.from("day")],
];

function folder(): string {
  const dir = mkdtempSync(join(work, "f-"));
  const entries: Record<string, unknown> = {};
  for (const [path, type, body, status] of PINNED) {
    const sha = createHash("sha256").update(body).digest("hex");
    const url = "https://example.org" + path;
    const blobs = join(dir, ".sagebrush-data", "blobs", "sha256", sha.slice(0, 2));
    mkdirSync(blobs, { recursive: true });
    writeFileSync(join(blobs, sha), body);
    entries["GET " + url] = { endpoint: "import", url, method: "GET", status: status ?? 200, fetched_at: "2026-11-01T00:00:00Z", sha256: sha, size: body.length,
      content_type: type, via: "import", source: "example.org", terms: "test-terms", recorded_by: "fixture" };
  }
  writeFileSync(join(dir, ".sagebrush-data", "snapshot.json"), JSON.stringify({ format: "sagebrush-data", version: 1, revision: 1, entries }));
  return dir;
}

const run = (lines: string[], cwd = work) => new Promise<string>((resolve, reject) => {
  const p = spawn(process.execPath, [CLI, "--matlab"], { cwd });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(out + err))));
  p.stdin.end(lines.join("\n") + "\n");
});
const fails = (code: string) => `try, ${code}; disp('no error'), catch e, disp(e.message), end`;

test("webread: the content type decides the class; options; queries", async () => {
  const out = await run([
    "b = 'https://example.org';",
    "r = webread([b '/rec'], 'id', 7, \"tag\", \"x y\"); disp(r.id), disp(r.names{2}), disp(class(r.ok))",
    "t = webread([b '/text']); disp(double(t))",
    "t = webread([b '/utf']); disp(double(t(4))), disp(size(t))",
    "x = webread([b '/bin']); disp(class(x)), disp(size(x)), disp(x')",
    "disp(class(webread([b '/doc'])))",
    "disp(webread([b '/rec?id=7'], 'tag', 'x y', weboptions(ContentType='text')))",
    "disp(size(webread([b '/utf'], weboptions(ContentType='raw'))))",
    "disp(webread([b '/pic'], weboptions(ContentType=\"binary\"))')",
    "disp(webread([b '/list'], 'v', [1 2 3]))",
    "disp(webread([b '/list'], 'v', int8([1; 2]), weboptions(ArrayFormat='repeating')))",
    "disp(webread([b '/when'], 'at', datetime(2031, 4, 5, 'Format', 'yyyy-MM-dd')))",
    "disp(webread([b '/t.csv'], weboptions(ContentReader=@(f) [fileread(f) f(end-3:end)])))",
    "disp(webread(matlab.net.URI([b '/list'], 'v', [1 2 3])))",
  ], folder());
  assert.equal(out, "     7\nBo\nlogical\n    99    97   102   233\n   233\n     1     8\nuint8\n     3     1\n     0   200   255\nchar\n"
    + '{"id":7,"names":["Ann","Bo"],"ok":true}\n     8     1\n   137    80\ncsv\nrepeating\nday\na,b\n1,2\n.csv\ncsv\n');
});

test("webread, webwrite: what is refused, in words", async () => {
  const out = (await run([
    "b = 'https://example.org';",
    fails("webread([b '/other'])"),
    fails("webread([b '/gone'])"),
    fails("webread([b '/t.csv'])"),
    fails("webread([b '/pic'])"),
    fails("webread([b '/text'], weboptions(RequestMethod='post'))"),
    fails("webread([b '/text'], weboptions(Username='u', Password='SECRET1'))"),
    fails("webread([b '/text'], weboptions(HeaderFields={'A', 'b'}))"),
    fails("webread('ftp://example.org/a')"),
    fails("webread([b '/list'], 'v')"),
    fails("webread([b '/list'], 'v', [1 2; 3 4])"),
    fails("webread([b '/list'], 'v', 1i)"),
    fails("webread([b '/list'], 'v', NaN)"),
    fails("webread([b '/list'], 'v', true)"),
    fails("webread([b '/list'], 'v', 1/3)"),
    fails("[a, m] = webread([b '/text'])"),
    fails("webwrite(b, 'a', 1)"),
    fails("webread()"),
  ], folder())).trimEnd().split("\n");
  const want = [/network is not supported.*not-pinned/, /HTTP status 404/, /'table' is not supported/, /'image' is not supported/, /only GET/, /Username/, /HeaderFields/,
    /must start with http/, /needs a value/, /matrices are not supported/, /must be real/, /doesn't convert/, /logical values/, /doesn't convert/, /Too many output/,
    /can't be sent/, /Not enough input/];
  assert.equal(out.length, want.length, out.join("\n"));
  want.forEach((w, i) => assert.match(out[i], w));
  assert.doesNotMatch(out.join("\n"), /SECRET1/);
});

test("websave: the bytes as they are, the full name; nothing is written for a failure", async () => {
  const dir = folder();
  const out = await run([
    "f = websave('got.dat', 'https://example.org/bin', weboptions(ContentType='json')); disp(class(f)), disp(strcmp(f, fullfile(pwd, 'got.dat')))",
    fails("websave('none.dat', 'https://example.org/gone')"),
    "disp(exist('none.dat', 'file'))",
    fails("websave('no/folder/x', 'https://example.org/bin')"),
  ], dir);
  assert.match(out, /^char\n   1\nwebsave: .*404.*\n     0\nwebsave: can't write the file /);
  assert.deepEqual([...readFileSync(join(dir, "got.dat"))], [0, 200, 255]);
});

test("urlread: pinned addresses, files, and the status output", async () => {
  const dir = folder();
  writeFileSync(join(dir, "a b.txt"), "zwei Wörter");
  const out = await run([
    "b = 'https://example.org';",
    "disp(urlread([b '/rec'], 'Get', {'id', 7, 'tag', 'x y'}, 'Timeout', 3))",
    "[s, ok] = urlread([b '/text']); disp(double(s(4))), disp(ok)",
    "[s, ok] = urlread([b '/gone']); disp(size(s)), disp(ok)",
    "disp(urlread(['file://' strrep(pwd, ' ', '%20') '/a%20b.txt']))",
    "[s, ok] = urlread('file:///no/such/file'); disp(ok)",
    fails("[s, ok] = urlread([b '/other'])"),
    fails("urlread(b, 'Post', {'a', 'b'})"),
    fails("urlread([b '/gone'])"),
    fails("urlread(b, 'Get', {'a'})"),
  ], dir);
  assert.match(out, /^\{"id":7.*\}\n   233\n     1\n     0     0\n     0\nzwei Wörter\n     0\nurlread: .*network is not supported.*\nurlread: .*only GET.*\nurlread: .*404.*\nurlread: the option Get.*\n$/);
});

test("weboptions: values, checks, copies and display", async () => {
  const out = await run([
    "o = weboptions; p = o; p.Timeout = Inf; disp(o.Timeout), disp(p.Timeout), disp(isequal(o, weboptions)), disp(isequal(o, p))",
    "o = weboptions('timeout', single(2.5), \"KeyName\", \"k\", 'KeyValue', 9); disp(o.Timeout), disp(o.KeyName), disp(o.KeyValue), disp(isempty(o.ContentReader))",
    ...["'Timeout', 0", "'Timeout', [1 2]", "'Timeout', NaN", "'Timeout', 3000", "'ContentType', 'jso'", "'ArrayFormat', 5", "'NoSuch', 1", "'Timeout'", "'HeaderFields', {'a'}", "'ContentReader', 'x'"].map((a) => fails(`weboptions(${a})`)),
    fails("o.NoSuch"),
    "o = weboptions(Password='hunter')",
  ]);
  assert.match(out, /^     5\n   Inf\n   1\n   0\n    2\.5000\nk\n     9\n   1\n/);
  assert.doesNotMatch(out, /no error|hunter/);
  assert.match(out, /\n  weboptions with properties:\n\n            CharacterEncoding: 'auto'\n[^]*\n                     Password: '\*{8}'\n[^]*\n                 HeaderFields: \[\]\n          CertificateFilename: 'default'\n/);
});

test("matlab.net.URI and QueryParameter: parts, encoding (RFC 3986), array formats", async () => {
  const out = await run([
    "u = matlab.net.URI('http://us%er@h.example:81/a b/c;d@e?q=1+2%26#x y');",
    "disp(string(u)), disp(u.Scheme), disp(u.Port), disp(class(u.Port)), disp(u.Query.Value), disp(u.Fragment), disp(numel(u.Path)), disp(u.Absolute)",
    "disp(char(matlab.net.URI('http://h/a%20b', 'literal'))), disp(char(matlab.net.URI('http://h/a%20b')))",
    "disp(char(matlab.net.URI('//h', 'n', 'literal'))), disp(char(matlab.net.URI('//h', 'n', 'v', 'literal')))",
    "q = matlab.net.QueryParameter('a', 1, 'b', 'é~'); disp(char(matlab.net.URI('//h?z=0', q, 'c', {3}, matlab.net.ArrayFormat.php)))",
    "for f = {matlab.net.ArrayFormat.csv, matlab.net.ArrayFormat.json, matlab.net.ArrayFormat.repeating, matlab.net.ArrayFormat.php}, disp(string(matlab.net.QueryParameter('p', [4 0.5 -6], f{1}))), end",
    "s.k = 'v w'; s.m = []; disp(string(matlab.net.QueryParameter(s)))",
    "u = matlab.net.URI; u.Path = 'x/y/'; disp(u.EncodedPath), u.Host = 'h'; disp(string(u)), u.Path = []; disp(string(u)), disp(isequal(u, matlab.net.URI('//h')))",
    // (a value that is refused changes nothing)
    "u = matlab.net.URI('http://me@h:8/p');", fails("u.EncodedAuthority = 'h:x'"), "disp(string(u)), u.EncodedAuthority = 'k:9'; disp(string(u)), u.EncodedAuthority = []; disp(string(u)), u = matlab.net.URI('//h');",
    fails("u.Port = 70000"), fails("u.Fragment"), fails("matlab.net.URI('http://[::1]/')"), fails("matlab.net.QueryParameter('a=%zz')"), fails("disp(q == q)"), fails("matlab.net.nothing(1)"),
  ]);
  assert.equal(out, "http://us%25er@h.example:81/a%20b/c;d@e?q=1+2%26#x%20y\nhttp\n   81\nuint16\n1 2&\nx y\n     3\n   1\n"
    + "http://h/a%20b\nhttp://h/a%2520b\n//h?n=literal\n//h?n=v\n//h?z=0&a=1&b=%C3%A9~&c[]=3\n"
    + "p=4,0.5,-6\np=[4,0.5,-6]\np=4&p=0.5&p=-6\np[]=4&p[]=0.5&p[]=-6\nk=v+w&m=\nx/y/\n//h/x/y/\n//h\n   1\n"
    + "The port of a URI must be a whole number from 0 to 65535.\nhttp://me@h:8/p\nhttp://k:9/p\nhttp:/p\n"
    + "The port of a URI must be a whole number from 0 to 65535.\nReading the property Fragment of a URI that has none is not supported in Sagebrush: its value isn't documented.\n"
    + "An IPv6 address as a URI's host is not supported in Sagebrush.\nmatlab.net.QueryParameter: a '%' without two hexadecimal digits after it in a query is not supported in Sagebrush.\n"
    + "Operator 'eq' on matlab.net.QueryParameter values is not supported in Sagebrush.\nUnrecognized function or variable 'matlab.net.nothing'.\n");
});
