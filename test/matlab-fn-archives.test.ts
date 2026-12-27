import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, gunzipSync, gzipSync, inflateRawSync } from "node:zlib";

// zip, unzip, tar, untar, gzip and gunzip (lib/_matlab_fn/files_archives.py).  What they write is read here with Node's
// zlib and the formats' own layouts (APPNOTE.TXT, tar(5)), and what they read is built here or by other programs.
const CLI = join(__dirname, "..", "src", "cli.js");

function inFolder(f: (dir: string, m: (...lines: string[]) => string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "archives-"));
  try {
    f(dir, (...lines) => {
      const r = spawnSync(process.execPath, [CLI, "--matlab"], { cwd: dir, input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return r.stdout + r.stderr;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const says = (code: string) => `try, ${code}, disp('no error'), catch e, disp(e.message), end`;

/** a stored entry's ZIP file, laid out by hand (APPNOTE 4.3.7, 4.3.12, 4.3.16) */
function zipOf(name: string, text: string, mode = 0o100644): Buffer {
  const n = Buffer.from(name), d = Buffer.from(text), crc = crc32(d);
  const common = Buffer.alloc(26); // from "version needed" to "extra field length"
  common.writeUInt16LE(20, 0); common.writeUInt16LE((4 << 11) | (5 << 5) | 3, 6); common.writeUInt16LE((21 << 9) | (2 << 5) | 3, 8);
  common.writeUInt32LE(crc, 10); common.writeUInt32LE(d.length, 14); common.writeUInt32LE(d.length, 18); common.writeUInt16LE(n.length, 22);
  const local = Buffer.concat([Buffer.from("PK\x03\x04"), common, n, d]);
  const tail = Buffer.alloc(14); tail.writeUInt32LE((mode << 16) >>> 0, 6);
  const central = Buffer.concat([Buffer.from("PK\x01\x02"), Buffer.from([20, 3]), common, tail, n]);
  const end = Buffer.alloc(18); end.writeUInt16LE(1, 4); end.writeUInt16LE(1, 6); end.writeUInt32LE(central.length, 8); end.writeUInt32LE(local.length, 12);
  return Buffer.concat([local, central, Buffer.from("PK\x05\x06"), end]);
}
function tarOf(name: string, text: string, kind = "0"): Buffer {
  const h = Buffer.alloc(512), d = Buffer.alloc(Math.ceil(text.length / 512) * 512);
  h.write(name, 0); h.write("0000640\0", 100); h.write(text.length.toString(8).padStart(11, "0"), 124); h.write("7000000000", 136);
  h.write("        ", 148); h.write(kind, 156); h.write("ustar\x0000", 257); d.write(text);
  h.write([...h].reduce((a, b) => a + b, 0).toString(8).padStart(6, "0") + "\0 ", 148);
  return Buffer.concat([h, d, Buffer.alloc(1024)]);
}

test("zip: what it writes, names from patterns, folders, rootfolder and full paths, and unzip back", () => inFolder((dir, m) => {
  mkdirSync(join(dir, "s", "t"), { recursive: true });
  writeFileSync(join(dir, "k.txt"), "k".repeat(700)); writeFileSync(join(dir, "s", "t", "u.txt"), "u"); writeFileSync(join(dir, "s", "v.dat"), "");
  chmodSync(join(dir, "k.txt"), 0o640); utimesSync(join(dir, "k.txt"), 1.1e9, 1.1e9);
  assert.equal(m(
    "a = zip('a', {'k.txt', 's'}); disp(size(a)); fprintf('%s\\n', a{:})",
    "b = zip('b.v1', [\"*.txt\" \"*.none\"]); disp(b), disp(isfile('b.v1.zip'))",
    "c = zip('c', '*.*', 's'); disp(c)",
    "d = zip('d', [pwd '/s/t/u.txt']); disp(d)",
    "f = unzip('a', 'out'); fprintf('%s\\n', f{:}); g = unzip('a.zip', [pwd '/full']); disp(strcmp(g{1}, [pwd '/full/k.txt']))",
    "h = zip('all', '*'); disp(any(strcmp(h, 'all.zip'))); h = zip('all', '*'); disp(any(strcmp(h, 'all.zip')))",
  ), "     1     3\nk.txt\ns/t/u.txt\ns/v.dat\n    {'k.txt'}\n   1\n    {'v.dat'}\n    {'u.txt'}\nout/k.txt\nout/s/t/u.txt\nout/s/v.dat\n   1\n   0\n   0\n");
  const z = readFileSync(join(dir, "a.zip"));
  assert.deepEqual([z.toString("latin1", 0, 4), z.readUInt16LE(8), z.readUInt32LE(14), z.readUInt32LE(22), z.toString("latin1", 30, 35)], ["PK\x03\x04", 8, crc32("k".repeat(700)), 700, "k.txt"]);
  assert.equal(inflateRawSync(z.subarray(35, 35 + z.readUInt32LE(18))).toString(), "k".repeat(700));
  assert.equal(z.readUInt16LE(z.length - 12), 3);
  const st = statSync(join(dir, "out", "k.txt"));
  assert.deepEqual([st.mode & 0o777, st.mtimeMs, readFileSync(join(dir, "out", "k.txt"), "utf8")], [0o640, 1.1e12, "k".repeat(700)]);
}));

test("zip with a password: both ways, a file encrypted by Info-ZIP, wrong and missing passwords", () => inFolder((dir, m) => {
  writeFileSync(join(dir, "p.txt"), "plain words");
  // (Info-ZIP 3.0: zip -P abc info.zip s.txt, the file's text "secret text\n")
  writeFileSync(join(dir, "info.zip"), Buffer.from("UEsDBAoACQAAALWdml3aiUmbGAAAAAwAAAAFABwAcy50eHRVVAkAA2YZMGtmGTBrdXgLAAEE6QMAAATqAwAAWn5BBMQamvvSyal8Ih+j975Dzkv9Xe7dUEsHCNqJSZsYAAAADAAAAFBLAQIeAwoACQAAALWdml3aiUmbGAAAAAwAAAAFABgAAAAAAAEAAAC0gQAAAABzLnR4dFVUBQADZhkwa3V4CwABBOkDAAAE6gMAAFBLBQYAAAAAAQABAEsAAABnAAAAAAA=", "base64"));
  assert.equal(m(
    'zip("p", "p.txt", Password="Lock 12", EncryptionMethod="zipcrypto"); f = unzip(\'p\', \'o\', \'Password\', \'Lock 12\'); disp(fileread(f{1}))',
    says("unzip('p', 'w', Password='lock 12')"), "disp(isfile('w/p.txt'))", says("unzip('p', 'w')"),
    "f = unzip('info', 'i', Password='abc'); disp(double(fileread(f{1})))",
    says("zip('q', 'p.txt', Password='x')"), says("zip('q', 'p.txt', Password='x', EncryptionMethod='aes-256')"), "disp(isfile('q.zip'))",
  ), "plain words\nunzip: the password doesn't match the one of 'p.txt', or the file is damaged.\n   0\n"
    + "unzip: 'p.txt' is encrypted: a password is needed; nothing was extracted.\n   115   101    99   114   101   116    32   116   101   120   116    10\n"
    + "zip: Password and EncryptionMethod go together; without one of them this is not supported in Sagebrush.\n"
    + "zip: aes-256 is not supported in Sagebrush, as in MATLAB on Linux: the method there is \"zipcrypto\", which is a weak encryption.\n   0\n");
  const z = readFileSync(join(dir, "p.zip"));
  assert.equal(z.readUInt16LE(6) & 1, 1);
  assert.ok(!z.includes("plain words"));
}));

test("unzip and untar: nothing is written outside the output folder, links are refused, a read-only file stays", () => inFolder((dir, m) => {
  const w = (n: string, b: Buffer) => writeFileSync(join(dir, n), b);
  w("up.zip", zipOf("../bad.txt", "x")); w("root.zip", zipOf("/bad.txt", "x")); w("ln.zip", zipOf("l", "/etc", 0o120777)); w("ok.zip", zipOf("./e/f.txt", "text"));
  w("up.tar", tarOf("e/../../bad.txt", "x")); w("ln.tar", tarOf("l", "", "2")); w("ok.tar", tarOf("./e/g.txt", "tar text"));
  const broken = zipOf("f.txt", "text"); broken[36] ^= 1; w("broken.zip", broken); w("cut.tar", tarOf("f.txt", "x".repeat(600)).subarray(0, 900));
  mkdirSync(join(dir, "in", "ro", "e"), { recursive: true }); w("in/ro/e/f.txt", Buffer.from("mine")); chmodSync(join(dir, "in", "ro", "e", "f.txt"), 0o444);
  const outside = "would be written outside the output folder; nothing was extracted.\n", link = "is a link or a special file, which is not supported in Sagebrush; nothing was extracted.\n";
  assert.equal(m(
    ...["unzip('up', 'in/a')", "unzip('root', 'in/a')", "unzip('ln', 'in/a')", "untar('up.tar', 'in/b')", "untar('ln.tar', 'in/b')", "unzip('broken', 'in/c')", "untar('cut.tar', 'in/b')"].map(says),
    "disp([isfolder('in/a') isfolder('in/b') isfile('in/bad.txt') isfile('in/c/f.txt')])",
    "f = unzip('ok', 'in/d'); disp(f), f = untar('ok', 'in/d'); disp(f)", "f = unzip('ok', 'in/ro'); disp(size(f))",
  ), `unzip: the archive's entry '../bad.txt' ${outside}unzip: the archive's entry '/bad.txt' ${outside}unzip: the entry 'l' ${link}`
    + `untar: the archive's entry 'e/../../bad.txt' ${outside}untar: the entry 'l' ${link}`
    + "unzip: 'broken.zip' is not a valid ZIP file (the data of 'f.txt' is damaged).\nuntar: 'cut.tar' is not a valid tar file (it is cut short).\n   0   0   0   0\n"
    + "    {'in/d/e/f.txt'}\n    {'in/d/e/g.txt'}\n     1     0\nWarning: unzip: 'in/ro/e/f.txt' is read-only and was not replaced.\n");
  assert.equal(readFileSync(join(dir, "in", "ro", "e", "f.txt"), "utf8"), "mine");
  const st = statSync(join(dir, "in", "d", "e", "g.txt"));
  assert.deepEqual([st.mode & 0o777, st.mtimeMs], [0o640, 0o7000000000 * 1000]);
}));

test("tar: its headers, long and non-ASCII names, .tgz and .gz, and untar's search for an extension", () => inFolder((dir, m) => {
  const long = "l".repeat(130), split = "d".repeat(60) + "/" + "e".repeat(70);
  mkdirSync(join(dir, "d".repeat(60)));
  for (const n of [long, split, "ü.txt", "z.txt"]) writeFileSync(join(dir, n), "of " + n);
  assert.equal(m(
    `n = tar('z', {'z.txt', 'ü.txt', '${long}', '${split}'}); disp(size(n)); f = untar('z', 'o'); disp(isequal(strcat('o/', n), f))`,
    "tar('y.tgz', 'z.txt'); tar('y2.tar.gz', 'z.txt'); disp(untar('y', 'p')), disp(untar('y2', 'p'))",
    "tar('y.tar', 'z.txt');", says("untar('y')"), says("untar('none')"),
  ), "     1     4\n   1\n    {'p/z.txt'}\n    {'p/z.txt'}\nuntar: 'y' could be any of y.tgz, y.tar: give the extension.\nuntar: the tar file 'none' was not found.\n");
  for (const n of [long, split, "ü.txt", "z.txt"]) assert.equal(readFileSync(join(dir, "o", n), "utf8"), "of " + n);
  const t = readFileSync(join(dir, "z.tar"));
  assert.deepEqual([t.length % 10240, t.toString("latin1", 0, 6), t.toString("latin1", 257, 265), t.toString("latin1", 512, 520)], [0, "z.txt\0", "ustar\x0000", "of z.txt"]);
  assert.equal(parseInt(t.toString("latin1", 148, 154), 8), [...t.subarray(0, 512)].reduce((a, b, i) => a + (i >= 148 && i < 156 ? 32 : b), 0));
  assert.equal(gunzipSync(readFileSync(join(dir, "y.tgz"))).toString("latin1", 512, 520), "of z.txt");
}));

test("gzip and gunzip: beside the file, in folders, into an output folder, and what is refused", () => inFolder((dir, m) => {
  mkdirSync(join(dir, "s", "t"), { recursive: true });
  writeFileSync(join(dir, "a.txt"), "aaa"); writeFileSync(join(dir, "s", "b.txt"), "b"); writeFileSync(join(dir, "s", "t", "c.txt"), "");
  writeFileSync(join(dir, "two.gz"), Buffer.concat([gzipSync("first,"), gzipSync("second")])); writeFileSync(join(dir, "no.gz"), "text");
  assert.equal(m(
    "g = gzip({'a.txt', 's'}); fprintf('%s\\n', g{:})", "disp(gzip('a.*t', 'o'))", "delete('s/b.txt')", "g = gunzip('s'); fprintf('%s\\n', g{:})",
    "disp(gunzip('o/*.gz')), disp(gunzip([pwd '/o/a.txt.gz'], 'q')), disp(isfile('o/a.txt.gz'))", "gunzip('two.gz'); disp(fileread('two'))",
    ...["gunzip('no.gz')", "gunzip('a.txt')", "gzip('s/b.txt', 'o')", "gzip('nothing*')", "gzip(3)", "unzip('http://localhost/a.zip')", "gzip('a.txt', 'o', 'p')", "gunzip()"].map(says),
  ), "a.txt.gz\ns/b.txt.gz\ns/t/c.txt.gz\n    {'o/a.txt.gz'}\ns/b.txt\ns/t/c.txt\n    {'o/a.txt'}\n    {'q/a.txt'}\n   1\nfirst,second\n"
    + "gunzip: 'no.gz' is not a valid gzip file.\ngunzip: 'a.txt' doesn't end in .gz. The name of its contents isn't documented, so this is not supported in Sagebrush.\n"
    + "gzip: 's/b.txt' is in a folder of its own. Its place in an output folder isn't documented, so this is not supported in Sagebrush: leave the output folder out, or give the file's full path.\n"
    + "gzip: no files were found.\ngzip: the file name must be a character vector or a string scalar.\nunzip: Sagebrush does not download files: 'http://localhost/a.zip' must be a file here.\n"
    + "gzip: too many input arguments.\nNot enough input arguments.\n");
  assert.equal(gunzipSync(readFileSync(join(dir, "a.txt.gz"))).toString(), "aaa");
  assert.ok(existsSync(join(dir, "a.txt")) && !existsSync(join(dir, "no")));
}));

test("no file that was given is written over: gzip, gunzip, zip, unzip and tar", () => inFolder((dir, m) => {
  const w = (n: string, b: Buffer | string) => writeFileSync(join(dir, n), b), text = (n: string) => readFileSync(join(dir, n)).toString("latin1");
  const over = (fn: string, f: string) => `${fn}: '${f}' is one of the files given, and would be written over. Nothing was written.\n`;
  symlinkSync(".", join(dir, "l"));
  w("log.txt", "new"); w("log.txt.gz", gzipSync("old")); w("b", "B"); w("b.gz", gzipSync("older")); w("b.gz.gz", gzipSync(gzipSync("oldest")));
  mkdirSync(join(dir, "q")); w("q/a.zip", "inner"); w("q/a.tar", "inner"); w("a.zip", zipOf("./a.zip", "x")); w("a.tar", tarOf("a.tar", "x"));
  const before = ["log.txt.gz", "b", "b.gz", "a.zip", "a.tar"].map(text);
  assert.equal(m(
    ...["gzip('log.txt*')", "gzip({'log.txt', 'l/log.txt.gz'})", "gzip({'log.txt', [pwd '/log.txt.gz']})", "gzip({'l/log.txt', 'log.txt.gz'})", "gunzip('b*.gz')", "gunzip('b*.gz', '.')"].map(says),
    "disp(isfile('log.txt.gz.gz'))", ...["unzip('a')", "unzip('a.zip', 'l')", "untar('a')"].map(says),
  ), over("gzip", "log.txt.gz").repeat(3) + over("gzip", "l/log.txt.gz") + over("gunzip", "b.gz") + over("gunzip", "./b.gz") + "   0\n"
    + over("unzip", "a.zip") + over("unzip", "l/a.zip") + over("untar", "a.tar"));
  assert.deepEqual(["log.txt.gz", "b", "b.gz", "a.zip", "a.tar"].map(text), before);
  // (nor by a link to the file itself; a link's own place may be taken, as the file it leads to stays)
  symlinkSync("log.txt.gz", join(dir, "backup.gz")); symlinkSync("b.gz", join(dir, "c.gz")); symlinkSync("a.zip", join(dir, "la.zip")); symlinkSync("a.tar", join(dir, "la.tar"));
  mkdirSync(join(dir, "k")); symlinkSync("../b.gz", join(dir, "k/b"));
  assert.equal(m(...["gzip({'log.txt', 'backup.gz'})", "gunzip({'b.gz.gz', 'c.gz'})", "unzip('la.zip')", "untar('la.tar')"].map(says),
    "disp(isfile('backup.gz.gz')), gunzip('b.gz', 'k'); disp(fileread('k/b'))", "z = zip('a.zip', {'l*.zip', 'b'}); disp(z)", says("tar('a.tar', {'la.tar', 'b'})")),
    over("gzip", "log.txt.gz") + over("gunzip", "b.gz") + over("unzip", "a.zip") + over("untar", "a.tar") + "   0\nolder\n    {'b'}\ntar: 'la.tar' is the archive itself.\n");
  assert.deepEqual(["log.txt.gz", "b", "b.gz", "a.tar"].map(text), [0, 1, 2, 4].map((k) => before[k]));
  // (the archive isn't one of its files by another name of its folder either; one file by two names is compressed once)
  assert.equal(m("z = zip('o', 'b'); z = zip('o', {'l/o.z*', 'b'}); disp(z)", says("zip('o.zip', 'l/o.zip')"), "disp(gzip({'log.txt', './log.txt'}))"),
    "    {'b'}\nzip: 'l/o.zip' is the archive itself.\n    {'log.txt.gz'}\n");
  // (two files of one name: neither may be lost)
  const one = zipOf("f.txt", "first"), n = one.length - 22 - 51, two = Buffer.concat([one.subarray(0, n), one.subarray(n, n + 51), one.subarray(n, n + 51), one.subarray(n + 51)]);
  two.writeUInt16LE(2, two.length - 14); two.writeUInt16LE(2, two.length - 12); two.writeUInt32LE(102, two.length - 10); w("two.zip", two);
  assert.equal(m(says("unzip('two', 'new')"), "disp(isfolder('new'))"), "unzip: the archive has two files with the name 'f.txt', which is not supported in Sagebrush; nothing was extracted.\n   0\n");
}));

test("ZIP64 fields, with the sizes from which they are used lowered: written, and read back", () => inFolder((dir) => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m, _matlab_fn.files_archives as f",
    "for n in 'ab': open(n, 'w').write(n * 500)",
    "f._ZIP64_AT[:] = [100, 1]",
    "names = m.Cell([m.Char('a'), m.Char('b')], (1, 2))",
    "f.zip_(0, m.Char('z'), names); f.unzip_(0, m.Char('z'), m.Char('o'))",
    "print(open('o/a').read() == 'a' * 500, open('o/b').read() == 'b' * 500, open('z.zip', 'rb').read().count(b'PK\\x06\\x06'))",
  ].join("\n")], { cwd: dir, encoding: "utf8", timeout: 120000 });
  assert.equal(r.stdout + r.stderr, "True True 1\n");
}));
