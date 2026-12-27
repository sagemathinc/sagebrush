import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

// lib/_matlab_fn/files_tiff.py and _tiff_files.py: the Tiff object. The files read here are put together from TIFF 6.0 and
// the BigTIFF description, byte by byte; what is written is compared with the image it came from, or byte by byte.

const CLI = join(__dirname, "..", "src", "cli.js");

async function run(code: string, files: Record<string, Buffer> = {}, read: string[] = []): Promise<{ out: string[]; err: string; files: Buffer[] }> {
  const cwd = mkdtempSync(join(tmpdir(), "matlab-tiff-"));
  try {
    for (const [name, b] of Object.entries(files)) writeFileSync(join(cwd, name), b);
    const p = spawn(process.execPath, [CLI, "--matlab", "-c", code], { cwd, stdio: ["ignore", "pipe", "pipe"], timeout: 120000 });
    let out = "", err = "";
    p.stdout.setEncoding("utf8").on("data", (s: string) => (out += s));
    p.stderr.setEncoding("utf8").on("data", (s: string) => (err += s));
    const status = await new Promise((done, fail) => p.on("close", done).on("error", fail));
    assert.equal(status, 0, out + err);
    return { out: out.trimEnd().split("\n"), err, files: read.map((f) => (existsSync(join(cwd, f)) ? readFileSync(join(cwd, f)) : Buffer.alloc(0))) };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
const lines = async (code: string, files: Record<string, Buffer> = {}) => (await run(code, files)).out;

type Tag = [tag: number, type: 1 | 2 | 3 | 4 | 5, values: number[]];
/** a file of these directories, each with its strips or tiles (their tags 273 and 279, or 324 and 325, are added) */
function tiff(dirs: { tags: Tag[]; data: number[][] }[], big = false, wide = false): Buffer {
  const n16 = (x: number) => { const b = Buffer.alloc(2); if (big) b.writeUInt16BE(x); else b.writeUInt16LE(x); return b; };
  const n32 = (x: number) => { const b = Buffer.alloc(4); if (big) b.writeUInt32BE(x); else b.writeUInt32LE(x); return b; };
  const n64 = (x: number) => (big ? Buffer.concat([n32(0), n32(x)]) : Buffer.concat([n32(x), n32(0)]));
  const ptr = wide ? n64 : n32, slot = wide ? 8 : 4;
  let file = Buffer.concat([Buffer.from(big ? "MM" : "II"), n16(wide ? 43 : 42), ...(wide ? [n16(8), n16(0)] : []), ptr(0)]);
  let link = wide ? 8 : 4;
  for (const { tags, data } of dirs) {
    const at: number[] = [];
    for (const d of data) { at.push(file.length); file = Buffer.concat([file, Buffer.from(d), Buffer.alloc(d.length % 2)]); }
    const [a, b] = tags.some((t) => t[0] === 322) ? [324, 325] : [273, 279];
    const all = ([...tags, [a, 4, at], [b, 4, data.map((d) => d.length)]] as Tag[]).sort((x, y) => x[0] - y[0]);
    const here = file.length, head = (wide ? 8 : 2) + all.length * (wide ? 20 : 12) + slot;
    const entries: Buffer[] = [];
    let extra = Buffer.alloc(0);
    for (const [tag, type, v] of all) {
      const body = Buffer.concat(v.map((x) => (type < 3 ? Buffer.from([x]) : type === 3 ? n16(x) : n32(x))));
      const count = type === 5 ? v.length / 2 : v.length;
      let field = Buffer.concat([body, Buffer.alloc(Math.max(0, slot - body.length))]);
      if (body.length > slot) { field = ptr(here + head + extra.length); extra = Buffer.concat([extra, body, Buffer.alloc(body.length % 2)]); }
      entries.push(Buffer.concat([n16(tag), n16(type), ptr(count), field]));
    }
    ptr(here).copy(file, link);
    link = here + head - slot;
    file = Buffer.concat([file, wide ? n64(all.length) : n16(all.length), ...entries, ptr(0), extra]);
  }
  return file;
}
const size = (h: number, w: number, bits: number, photo: number, spp = 1, how = 1): Tag[] =>
  [[256, 4, [w]], [257, 4, [h]], [258, 3, Array(spp).fill(bits)], [259, 3, [how]], [262, 3, [photo]], [277, 3, [spp]]];
/** 9-bit codes, the first in the high bits */
const codes = (...c: number[]) => {
  const bits = c.map((x) => x.toString(2).padStart(9, "0")).join("");
  return bits.match(/.{1,8}/g)!.map((s) => parseInt(s.padEnd(8, "0"), 2));
};
const TAGS = "s = struct('ImageLength', size(A, 1), 'ImageWidth', size(A, 2), 'Photometric', 1, 'BitsPerSample', 8);";

// (each test starts a Sagebrush of its own: two at a time)
describe("Tiff", { concurrency: 2 }, () => {
  test("files of either byte order, TIFF and BigTIFF: samples, strips, planes, tiles, tags", async () => {
    const show = (f: string) => `t = Tiff('${f}'); a = read(t); disp([class(a) ' ' mat2str(double(a(:, :, end)))]); close(t);`;
    const wide = (e: boolean): Buffer => tiff([{ tags: [...size(3, 2, 16, 1), [278, 3, [2]], [282, 5, [289, 4]], [305, 2, [72, 105, 0]]], data: [e ? [1, 2, 0, 3, 0, 4, 0, 5] : [2, 1, 3, 0, 4, 0, 5, 0], e ? [0, 6, 0, 7] : [6, 0, 7, 0]] }], e);
    const planes = tiff([{ tags: [...size(1, 2, 8, 2, 3), [284, 3, [2]]], data: [[1, 2], [3, 4], [5, 6]] }], true, true);
    const tile = (k: number) => Array.from({ length: 256 }, (_, i) => (i % 16) + 16 * k);
    const tiles = tiff([{ tags: [...size(17, 18, 8, 1), [322, 3, [16]], [323, 3, [16]]], data: [0, 1, 2, 3].map(tile) }]);
    assert.deepEqual(await lines(`
      ${show("b.tif")} ${show("l.tif")} ${show("p.tif")}
      t = Tiff('b.tif'); disp(mat2str([numberOfStrips(t), getTag(t, 'RowsPerStrip'), getTag(t, 282), computeStrip(t, 2), computeStrip(t, 99), computeStrip(t, -5)])); disp([getTag(t, "Software") '|']); disp(mat2str(double(readEncodedStrip(t, 2)))); close(t);
      t = Tiff('p.tif'); disp(mat2str([numberOfStrips(t), computeStrip(t, 1, 3)])); disp(mat2str(double(readEncodedStrip(t, 2)))); close(t);
      t = Tiff('t.tif'); a = read(t); disp(mat2str([size(a), a(1, 1), a(16, 18), a(17, 16), a(17, 17), numberOfTiles(t), isTiled(t), computeTile(t, [17 1]), computeTile(t, [99 99])])); disp(mat2str(double(readEncodedTile(t, 4)))); close(t);`,
    { "b.tif": wide(true), "l.tif": wide(false), "p.tif": planes, "t.tif": tiles }),
    ["uint16 [258 3;4 5;6 7]", "uint16 [258 3;4 5;6 7]", "uint8 [5 6]", "[2 2 72.25 1 2 1]", "Hi|", "[6 7]", "[3 3]", "[3 4]", "[17 18 0 17 47 48 4 1 3 4]", "[48 49]"]);
  });

  test("LZW, PackBits, Deflate and differences, as TIFF 6.0 describes them", async () => {
    // (section 13: 7 7 7 8 8 7 7 6 6; section 9: a literal run of 3, then 4 times 9; section 14: the first sample, then differences)
    const lzw = tiff([{ tags: size(1, 9, 8, 1, 1, 5), data: [codes(256, 7, 258, 8, 8, 258, 6, 6, 257)] }]);
    const pack = tiff([{ tags: size(1, 7, 8, 1, 1, 32773), data: [[2, 1, 2, 3, 253, 9]] }]);
    const diff = tiff([{ tags: [...size(1, 3, 8, 2, 3, 8), [317, 3, [2]]], data: [[...deflateSync(Buffer.from([10, 20, 30, 1, 255, 0, 250, 2, 3]))]] }]);
    const { out, files } = await run(`
      t = Tiff('l.tif'); disp(mat2str(double(read(t)))); t.close(); t = Tiff('p.tif'); disp(mat2str(double(read(t)))); t.close();
      t = Tiff('d.tif'); a = double(read(t)); disp(mat2str(squeeze(a)')); t.close();
      A = uint8([7 7 7 8 8 7 7 6 6]); ${TAGS} s.Compression = Tiff.Compression.LZW; t = Tiff('o.tif', 'w'); setTag(t, s); write(t, A); close(t);`,
    { "l.tif": lzw, "p.tif": pack, "d.tif": diff }, ["o.tif"]);
    assert.deepEqual(out, ["[7 7 7 8 8 7 7 6 6]", "[1 2 3 9 9 9 9]", "[10 11 5;20 19 21;30 30 33]"]);
    const want = codes(256, 7, 258, 8, 8, 258, 6, 6, 257);
    assert.deepEqual([...files[0].subarray(8, 8 + want.length)], want);
  });

  test("written and read back: every class, compression and layout; LZW through its widths and full tables", async () => {
    const { out } = await run(`
      G = mod((0:40)'*37 + (0:28)*91, 251); ok = true;
      c = {'uint8' 8 1; 'int8' 8 2; 'uint16' 16 1; 'int16' 16 2; 'uint32' 32 1; 'int32' 32 2; 'single' 32 3; 'double' 64 3; 'logical' 1 1};
      for how = [1 5 8 32773 32946], for k = 1:9, for tiled = [false true]
        if k == 9, A = G > 99; else, A = cast(G - 100*(c{k, 3} > 1), c{k, 1}); end
        ${TAGS} s.BitsPerSample = c{k, 2}; s.SampleFormat = c{k, 3}; s.Compression = how;
        if tiled, s.TileWidth = 16; s.TileLength = 32; else, s.RowsPerStrip = 7; end
        m = 'w'; if tiled, m = 'w8'; end
        t = Tiff('a.tif', m); setTag(t, s); write(t, A); close(t); t = Tiff('a.tif'); B = read(t); ok = ok && isequal(A, B) && strcmp(class(A), class(B)); close(t);
      end, end, end, disp(ok)
      C = uint8(cat(3, G, 250 - G, mod(G*7, 256))); ok = true;
      for how = [1 5], for plane = 1:2
        t = Tiff('a.tif', 'w'); setTag(t, struct('ImageLength', 41, 'ImageWidth', 29, 'Photometric', Tiff.Photometric.RGB, 'BitsPerSample', 8, 'SamplesPerPixel', 3, 'PlanarConfiguration', plane, 'RowsPerStrip', 9, 'Compression', how));
        write(t, C); close(t); t = Tiff('a.tif'); ok = ok && isequal(read(t), C); close(t); if plane == 1 && how == 1, ok = ok && isequal(imread('a.tif'), C); end
      end, end, disp(ok)
      k = 0:9999; A = uint8(reshape(mod(floor(k.*(k + 7)/13), 256), 100, 100));
      ${TAGS} s.Compression = 5; t = Tiff('a.tif', 'w'); setTag(t, s); write(t, A); close(t); t = Tiff('a.tif'); disp(isequal(read(t), A)); close(t);`);
    assert.deepEqual(out, ["   1", "   1", "   1"]);
  });

  test("YCbCr: the data units of TIFF 6.0, section 21, and three outputs", async () => {
    // (2-by-2 subsampling: four luminances by rows, then Cb and Cr)
    const y = tiff([{ tags: [...size(2, 3, 8, 6, 3), [530, 3, [2, 2]]], data: [[1, 2, 4, 5, 50, 60, 3, 0, 6, 0, 51, 61]] }]);
    const { out, files } = await run(`
      t = Tiff('y.tif'); [Y, Cb, Cr] = read(t); disp(mat2str([Y; Cb 0; Cr 0])); disp(mat2str(getTag(t, 'YCbCrSubSampling'))); try, read(t), catch e, disp(contains(e.message, 'not supported')), end, close(t);
      t = Tiff('o.tif', 'w'); setTag(t, struct('ImageLength', 2, 'ImageWidth', 3, 'YCbCrSubSampling', [2 2], 'Photometric', 6, 'BitsPerSample', 8, 'SamplesPerPixel', 3)); write(t, Y, Cb, Cr); close(t);`,
    { "y.tif": y }, ["o.tif"]);
    assert.deepEqual(out, ["[1 2 3;4 5 6;50 51 0;60 61 0]", "[2 2]", "   1"]);
    assert.deepEqual([...files[0].subarray(8, 20)], [1, 2, 4, 5, 50, 60, 3, 0, 6, 0, 51, 61]);
  });

  test("directories: written, counted, rewritten, appended, and subdirectories", async () => {
    assert.deepEqual(await lines(`
      A = uint8([1 2; 3 4]); ${TAGS} n = [];
      t = Tiff('a.tif', 'w'); for k = 1:3, setTag(t, s); write(t, A*k); if k < 3, writeDirectory(t); n(end + 1) = currentDirectory(t); end, end, close(t); disp(n)
      t = Tiff('a.tif', 'a'); setTag(t, s); write(t, A*9); close(t);
      t = Tiff('a.tif', 'r+'); n = currentDirectory(t); while ~lastDirectory(t), nextDirectory(t); n = [n currentDirectory(t) sum(read(t), 'all')]; end, disp(n)
      setDirectory(t, 2); setTag(t, 'Artist', 'somebody with a long name'); setTag(t, 'XResolution', 1/3); rewriteDirectory(t); writeEncodedStrip(t, 1, uint8([5 5; 5 5])); close(t);
      t = Tiff('a.tif'); try, getTag(t, 'Artist'), catch e, disp(e.message), end, setDirectory(t, 2); disp(getTag(t, 'Artist')); disp(getTag(t, 'XResolution') == 1/3); disp(sum(read(t), 'all')); setDirectory(t, 4); disp(sum(read(t), 'all'));
      try, nextDirectory(t), catch e, disp(e.message), end, try, setDirectory(t, 5), catch e, disp(e.message), end, close(t);
      t = Tiff('b.tif', 'w'); s.SubIFD = 2; setTag(t, s); write(t, A); s = rmfield(s, 'SubIFD'); for k = 2:4, writeDirectory(t); setTag(t, s); write(t, A*k); end, close(t);
      t = Tiff('b.tif'); p = getTag(t, 'SubIFD'); disp(class(p)); for q = p, setSubDirectory(t, q); disp(sum(read(t), 'all')); end, setDirectory(t, 2); disp(sum(read(t), 'all')); disp(lastDirectory(t)); close(t);`),
    ["     1     2", "     1     2    20     3    30     4    90", "getTag: the current directory has no tag Artist.", "somebody with a long name", "   1", "    20", "    90",
      "nextDirectory: the current directory is the file's last.", "setDirectory: the file has no directory 5: it has 4.", "uint64", "    20", "    30", "    40", "   1"]);
  });

  test("tags: each kind of value, defaults, and what is refused", async () => {
    assert.deepEqual(await lines(`
      A = uint8([0 1; 2 3]); ${TAGS} t = Tiff('a.tif', 'w'); s.Photometric = Tiff.Photometric.Palette; map = zeros(256, 3); map(2, :) = [1 0 0.2]; s.ColorMap = map; setTag(t, s);
      setTag(t, Tiff.TagID.PageNumber, [3 7]); setTag(t, 'ICCProfile', uint8([9 8 7])); setTag(t, 'ModelTiepointTag', [1 2 3 4 5 6; 7 8 9 10 11 12.5]); setTag(t, "GeoKeyDirectoryTag", [1 1 0 1; 1024 0 1 2]); setTag(t, 'DateTime', 'now'); setTag(t, 'ExtraSamples', 0); setTag(t, 'Make', '');
      write(t, A); close(t); t = Tiff('a.tif');
      m = getTag(t, 'ColorMap'); disp(mat2str([size(m), m(2, :)])); disp(mat2str(getTag(t, 'PageNumber'))); v = getTag(t, 'ICCProfile'); disp([class(v) mat2str(double(v))]); disp(mat2str(getTag(t, 'ModelTiepointTag'))); disp(mat2str(getTag(t, 'GeoKeyDirectoryTag'))); disp(length(getTag(t, 'DateTime'))); disp(size(getTag(t, 'Make')));
      disp([getTag(t, 'Orientation'), getTag(t, 'Compression'), getTag(t, 'StripByteCounts'), getTag(t, 'StripOffsets')]);
      [q, a] = readRGBAImage(t); disp(squeeze(q(1, 2, :))'); disp(a);
      try, setTag(t, 'Make', 'x'), catch e, disp(e.message), end, close(t);
      t = Tiff('b.tif', 'w'); f = {{'Nonsense', 1}, {9999, 1}, {'StripOffsets', 5}, {'TileWidth', 20}, {'Photometric', 99}, {'BitsPerSample', 12}, {'ImageWidth', 2.5}, {'ColorMap', map}, {'Compression', Tiff.Compression.JPEG}, {'Software', 5}, {'PageNumber', 1}};
      for k = 1:numel(f), try, setTag(t, f{k}{:}); disp('set'), catch e, disp(e.message), end, end
      try, write(t, A), catch e, disp(e.message), end, setTag(t, struct('ImageLength', 2, 'ImageWidth', 2, 'Photometric', 1)); try, write(t, A), catch e, disp(e.message), end, setTag(t, 'BitsPerSample', 8); try, write(t, uint8([1 2 3])), catch e, disp(e.message), end
      write(t, A); try, setTag(t, 'ImageWidth', 3), catch e, disp(e.message), end, setTag(t, 'ImageWidth', 2); close(t);`),
    ["[256 3 1 0 0.2]", "[3 7]", "uint8[9 8 7]", "[1 2 3 4 5 6;7 8 9 10 11 12.5]", "[1 1 0 1;1024 0 1 2]", "    19", "     0     0", "     1     1     4     8", "   255     0    51", "   255   255", "   255   255",
      "setTag: the file is open for reading only.",
      "setTag: 'Nonsense' is not the name of a tag that the Tiff object knows.", "setTag: 9999 is not the number of a tag that the Tiff object knows.", "setTag: StripOffsets is read-only.",
      "setTag: TileWidth must be a multiple of 16.", "setTag: 99 is not a value of Photometric: Tiff.Photometric lists them.", "setTag: BitsPerSample must be 1, 8, 16, 32 or 64.",
      "setTag: the value of ImageWidth must be a whole number from 0 to 4294967295.", "setTag: ColorMap is for images whose Photometric is Palette; set that first.",
      "setTag: this compression (scheme 7) is not supported in Sagebrush.", "setTag: the value of Software must be text.", "setTag: the value of PageNumber must be 2 numbers.",
      "write: the tag ImageLength must be set first.", "write: with these values of BitsPerSample and SampleFormat the image data must be real, and of class logical.",
      "write: the tags describe an image of 2-by-2-by-1, and the data is 1-by-3-by-1.", "setTag: ImageWidth can't change: the image data is written already."]);
  });

  // ("The BigTIFF File Format": every value outside its entry, directory and strip begins at a multiple of 8)
  test("BigTIFF: what is written begins at multiples of 8; a structure of tags is set as a whole or not at all", async () => {
    const { out, files: [big, small] } = await run(`
      A = uint8([1 2 3; 4 5 6; 7 8 9]); ${TAGS} s.RowsPerStrip = 1; s.Artist = 'abcdefghij'; s.Software = 'sagebrush 1'; s.XResolution = 72;
      for m = ["w8" "w"], f = m + ".tif"; t = Tiff(f, m); setTag(t, s); write(t, A); writeDirectory(t); setTag(t, s); setTag(t, 'Make', 'some maker x'); write(t, A + 1); close(t);
      t = Tiff(f, 'r+'); try, setTag(t, struct('Artist', 'nobody', 'ImageWidth', 9)), catch e, disp(e.message), end, disp(getTag(t, 'Artist')); setTag(t, 'Artist', 'abcdefghijkl'); rewriteDirectory(t); close(t);
      t = Tiff(f); disp([getTag(t, 'Artist') getTag(t, 'Software')]); disp(isequal(read(t), A)); nextDirectory(t); disp([getTag(t, 'Artist') getTag(t, 'Make')]); disp(isequal(read(t), A + 1)); close(t); end`, {}, ["w8.tif", "w.tif"]);
    const each = ["setTag: ImageWidth can't change: the image data is written already.", "abcdefghij", "abcdefghijklsagebrush 1", "   1", "abcdefghijsome maker x", "   1"];
    assert.deepEqual(out, [...each, ...each]);
    const n = (b: Buffer, at: number, wide: boolean) => (wide ? Number(b.readBigUInt64LE(at)) : b.readUInt32LE(at));
    const places = (b: Buffer, wide: boolean) => {
      const found: number[] = [], slot = wide ? 8 : 4, sizes = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4, 0, 0, 8, 8, 8];
      for (let at = n(b, wide ? 8 : 4, wide); at;) {
        const count = wide ? n(b, at, true) : b.readUInt16LE(at), first = at + (wide ? 8 : 2), step = wide ? 20 : 12;
        found.push(at);
        for (let e = first; e < first + count * step; e += step) {
          const bytes = sizes[b.readUInt16LE(e + 2)]! * n(b, e + 4, wide), v = e + 4 + slot, where = bytes > slot ? n(b, v, wide) : v;
          if (bytes > slot) found.push(where);
          if (b.readUInt16LE(e) === 273) for (let i = 0; i < n(b, e + 4, wide); i++) found.push(b.readUInt16LE(e + 2) === 16 ? n(b, where + 8 * i, true) : b.readUInt32LE(where + 4 * i));
        }
        at = n(b, first + count * step, wide);
      }
      return found;
    };
    const wide = places(big!, true), narrow = places(small!, false);
    assert.ok(wide.length > 12 && narrow.length > 12);
    assert.deepEqual([wide.filter((x) => x % 8), narrow.filter((x) => x % 2)], [[], []]);
  });

  test("strips and tiles written by themselves: filled with zeros, cut with a warning, and again only without compression", async () => {
    const { out, err } = await run(`
      A = uint8([1 2; 3 4; 5 6; 7 8; 9 10]); ${TAGS} s.RowsPerStrip = 2;
      t = Tiff('a.tif', 'w'); setTag(t, s); writeEncodedStrip(t, 1, uint8([1 1])); try, read(t), catch e, disp(e.message), end, writeEncodedStrip(t, 2, uint8([2 2; 3 3; 4 4])); writeEncodedStrip(t, 3, uint8([5 5; 6 6])); disp(mat2str(double(read(t)))); writeEncodedStrip(t, 2, uint8([8 8; 9 9])); close(t);
      t = Tiff('a.tif'); disp(mat2str(double(read(t)))); [q, a] = readRGBAStrip(t, 5); disp(mat2str([size(q), double(q(:))'])); try, writeEncodedStrip(t, 1, A), catch e, disp(e.message), end, close(t);
      s = rmfield(s, 'RowsPerStrip'); s.TileWidth = 16; s.TileLength = 16; s.Compression = 8; t = Tiff('b.tif', 'w'); setTag(t, s); writeEncodedTile(t, 1, 5*ones(4, 16, 'uint8')); disp(mat2str(double(read(t))));
      try, writeEncodedTile(t, 1, ones(16, 'uint8')), catch e, disp(e.message), end, try, writeEncodedStrip(t, 1, A), catch e, disp(e.message), end, try, writeEncodedTile(t, 2, A), catch e, disp(e.message), end, close(t);`);
    assert.deepEqual(out, ["Tiff: strip 2 has no data yet.", "[1 1;0 0;2 2;3 3;5 5]", "[1 1;0 0;8 8;9 9;5 5]", "[1 2 3 5 5 5 5 5 5]", "writeEncodedStrip: the file is open for reading only.", "[5 5;5 5;5 5;5 5;0 0]",
      "Tiff: image data that is there already can be written again only when it is not compressed.", "writeEncodedStrip: the image is stored in tiles.", "writeEncodedTile: the image has 1 tiles."]);
    assert.equal(err.match(/Warning/g)?.length, 1);
  });

  test("the object is a handle, its constants are Tiff's, and an unclosed file is written at the end", async () => {
    const { out, files } = await run(`
      A = uint8([1 2; 3 4]); ${TAGS} t = Tiff('a.tif', 'w'); u = t; u.setTag(s); disp(t.getTag('ImageWidth')); disp([t == u, isequal(t, u), isvalid(t)]); disp(class(t)); disp(size(t)); c = {t}; write(c{1}, A); close(u);
      try, read(t), catch e, disp(e.message), end, try, read(5), catch e, disp(e.identifier), end, delete(t); disp(isvalid(u));
      disp([Tiff.Compression.PackBits, Tiff.TagID.SubIFD, t.Orientation.LeftBottom]); x = Tiff.SampleFormat; disp(x.IEEEFP); v = Tiff.getVersion(); disp(v(1:22)); w = {Tiff.getVersion}; disp(isequal(v, w{1})); disp(numel(fieldnames(Tiff.TagID)));
      try, Tiff.getTagNames(), catch e, disp(contains(e.message, 'not supported')), end
      try, Tiff('none.tif'), catch e, disp(e.message), end, try, Tiff('a.tif', 'x'), catch e, disp(e.message), end, fclose(fopen('e.tif', 'w')); try, Tiff('e.tif'), catch e, disp(e.message), end
      close all; f = @close; disp(func2str(f)); t = Tiff('b.tif', 'w'); setTag(t, s); write(t, A);`, {}, ["a.tif", "b.tif"]);
    assert.deepEqual(out, ["     2", "   1   1   1", "Tiff", "     1     1", "read: the Tiff object is closed.", "MATLAB:UndefinedFunction", "   0", "       32773         330           8", "     3", "LIBTIFF, Version 4.7.1", "   1", "    72", "   1",
      "Tiff: there is no file 'none.tif'.", "Tiff: the mode must be 'r', 'w', 'w8', 'a' or 'r+'.", "Tiff: 'e.tif' is not a TIFF file.", "close"]);
    // (8 bytes, 4 samples, and a directory of 6 entries: 2 + 6*12 + 4)
    assert.equal(files[0].length, 90);
    assert.ok(files[0].equals(files[1]));
    // (little-endian, version 42; the four samples; then the directory, that the header points to)
    assert.deepEqual([...files[0].subarray(0, 12)], [0x49, 0x49, 42, 0, 12, 0, 0, 0, 1, 2, 3, 4]);
  });

  test("damaged files are refused", async () => {
    const good = tiff([{ tags: [...size(4, 4, 8, 1), [278, 3, [2]]], data: [[1, 2, 3, 4, 5, 6, 7, 8], [9, 10, 11, 12, 13, 14, 15, 16]] }]);
    const loop = Buffer.from(good);
    const at = loop.readUInt32LE(4);
    loop.writeUInt32LE(at, at + 2 + 12 * loop.readUInt16LE(at));
    const short = tiff([{ tags: size(4, 4, 8, 1), data: [[1, 2, 3]] }]);
    const out = await lines(`for f = ["cut.tif" "far.tif" "short.tif" "loop.tif"], try, t = Tiff(f); setDirectory(t, 1); read(t); disp('read'), catch e, disp(e.message), end, end`,
      { "cut.tif": good.subarray(0, good.length - 60), "far.tif": Buffer.from([0x49, 0x49, 42, 0, 255, 255, 0, 0]), "short.tif": short, "loop.tif": loop });
    assert.deepEqual(out, Array(4).fill("The TIFF file is damaged or ends too early."));
  });
});
