import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

// lib/_matlab_fn/files_images.py: image files and the functions around them. Every expected number follows from a rule: the
// functions' pages (round(255*A), the luminance weights, zero-based numbers in a file), or the formats' specifications,
// from which the files read here are put together, byte by byte.

const CLI = join(__dirname, "..", "src", "cli.js");

async function run(code: string, files: Record<string, Buffer> = {}, read: string[] = []): Promise<{ out: string; files: Buffer[] }> {
  const cwd = mkdtempSync(join(tmpdir(), "matlab-images-"));
  try {
    for (const [name, b] of Object.entries(files)) writeFileSync(join(cwd, name), b);
    const p = spawn(process.execPath, [CLI, "--matlab", "-c", code], { cwd, stdio: ["ignore", "pipe", "pipe"], timeout: 120000 });
    let out = "", err = "";
    p.stdout.setEncoding("utf8").on("data", (s: string) => (out += s));
    p.stderr.setEncoding("utf8").on("data", (s: string) => (err += s));
    const status = await new Promise((done, fail) => p.on("close", done).on("error", fail));
    assert.equal(status, 0, out + err);
    return { out, files: read.map((f) => readFileSync(join(cwd, f))) };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
const lines = async (code: string, files: Record<string, Buffer> = {}) => (await run(code, files)).out.trimEnd().split("\n");

const chunk = (tag: string, body: Buffer) => {
  const t = Buffer.concat([Buffer.from(tag, "latin1"), body]);
  const b = Buffer.alloc(8 + t.length);
  b.writeUInt32BE(body.length, 0);
  t.copy(b, 4);
  b.writeUInt32BE(crc32(t) >>> 0, 4 + t.length);
  return b;
};
/** a PNG file of these scanlines, each with its filter byte */
const png = (w: number, h: number, depth: number, color: number, rows: number[][], lace = 0, extra: Buffer[] = []) => {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([depth, color, 0, 0, lace], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), ...extra, chunk("IDAT", deflateSync(Buffer.from(rows.flat()))), chunk("IEND", Buffer.alloc(0))]);
};

// (each test starts a Sagebrush of its own: two at a time)
describe("images", { concurrency: 2 }, () => {
  test("images written and read back: each format with each class it holds", async () => {
    const out = await lines(`
      A = uint8(mod((0:6)'*37 + (0:10)*91, 256)); C = cat(3, A, 255 - A, bitxor(A, 85)); L = mod(A, 3) == 1; W = uint16(A)*257 - uint16(3)*uint16(L);
      ok = @(B, A) isequal(B, A) && strcmp(class(B), class(A));
      for f = ["a.png" "a.bmp" "a.tif" "a.pgm" "a.pnm" "a.gif"], imwrite(A, f); disp(ok(imread(f), A)); end
      for f = ["c.png" "c.bmp" "c.tiff" "c.ppm" "c.pnm"], imwrite(C, f); disp(ok(imread(f), C)); end
      for f = ["l.png" "l.bmp" "l.tif" "l.pbm"], imwrite(L, f); disp(ok(imread(f), L)); end
      for f = ["w.png" "w.tif" "w.pgm"], imwrite(W, f); disp(ok(imread(f), W)); end
      for f = ["p.pbm" "p.pgm" "p.ppm"], X = {L, W, C}; X = X{f == ["p.pbm" "p.pgm" "p.ppm"]}; imwrite(X, f, 'Encoding', 'ASCII'); disp(ok(imread(f), X)); end
      for c = ["none" "packbits" "deflate"], imwrite(C, 'z.tif', 'Compression', c, 'RowsPerStrip', 3); disp(ok(imread('z.tif'), C)); end
      imwrite(A, 'noext', 'png'); disp(ok(imread('noext'), A)); imwrite(A, 'q.png'); disp(ok(imread('q', 'png'), A));`);
    assert.deepEqual(out, Array(6 + 5 + 4 + 3 + 3 + 3 + 2).fill("   1"));
  });

  test("imwrite: doubles are round(255*A), saturated; numbers into a map count from 1, or from 0 in uint8", async () => {
    assert.deepEqual(await lines(`
      imwrite([0 0.2 0.5 1 1.5 -1 NaN Inf], 'a.png'); disp(mat2str(imread('a.png')));
      imwrite([0 0.5 1], 'b.png', 'BitDepth', 16); x = imread('b.png'); disp(class(x)); disp(mat2str(double(x)));
      map = [0 0 0; 1 0 0.2; 0 1 1];
      imwrite([1 2; 3 1], map, 'x.png'); [X, m, t] = imread('x.png'); disp(mat2str(double(X))); disp(isequal(m, map)); disp(size(t));
      imwrite(uint8([1 2; 0 1]), map, 'x.png', 'BitDepth', 2); X = imread('x.png'); disp(mat2str(double(X)));
      imwrite([1 2; 3 1], map, 'x.gif'); [X, m] = imread('x.gif'); disp(mat2str(double(X))); disp(isequal(m(1:3, :), map));
      imwrite([1 2; 3 1], map, 'x.tif'); [X, m] = imread('x.tif'); disp(mat2str(double(X))); disp(isequal(m(1:3, :), map));`),
    ["[0 51 128 255 255 0 0 255]", "uint16", "[0 32768 65535]", "[0 1;2 0]", "   1", "     0     0", "[1 2;0 1]", "[0 1;2 0]", "   1", "[0 1;2 0]", "   1"]);
  });

  test("imwrite: the bytes of a BMP, a PGM and a PBM file", async () => {
    const { files } = await run("imwrite(cat(3, uint8([1 2]), uint8([3 4]), uint8([5 6])), 'a.bmp'); imwrite(uint16([258 3]), 'a.pgm'); imwrite([true false true], 'a.pbm');", {}, ["a.bmp", "a.pgm", "a.pbm"]);
    // (blue, green, red; the row filled up to 8 bytes)
    assert.deepEqual([...files[0].subarray(54)], [5, 3, 1, 6, 4, 2, 0, 0]);
    assert.deepEqual([files[0].readUInt32LE(2), files[0].readUInt32LE(10), files[0].readInt32LE(18), files[0].readInt32LE(22), files[0].readUInt16LE(28)], [62, 54, 2, 1, 24]);
    assert.deepEqual([...files[1]], [...Buffer.from("P5\n2 1\n65535\n"), 1, 2, 0, 3]);
    // (1 is black there)
    assert.deepEqual([...files[2]], [...Buffer.from("P4\n3 1\n"), 0b01000000]);
  });

  test("imread: PNG's five filters, Adam7 and an alpha channel", async () => {
    // (rows of three gray pixels; None, Sub, Up, Average and Paeth of the row before)
    const f = png(3, 5, 8, 0, [[0, 10, 20, 40], [1, 7, 5, 250], [2, 3, 0, 9], [3, 6, 1, 2], [4, 1, 2, 3]]);
    // None: 10 20 40. Sub: 7 12 6. Up: 10 12 15. Average: 6+5, 1+(11+12)>>1, 2+(12+15)>>1 = 11 12 15.
    // Paeth: 1+11 = 12; a, b, c = 12, 12, 11 gives a: 14; 14, 15, 12: p = 17, so b: 18.
    // Adam7, 5 by 5 pixels of value 10*row + column: each pass's own rows
    const at: [number, number, number, number][] = [[0, 0, 8, 8], [0, 4, 8, 8], [4, 0, 8, 4], [0, 2, 4, 4], [2, 0, 4, 2], [0, 1, 2, 2], [1, 0, 2, 1]];
    const rows: number[][] = [];
    for (const [r0, c0, dr, dc] of at) for (let r = r0; r < 5; r += dr) {
      const row = [0];
      for (let c = c0; c < 5; c += dc) row.push(10 * r + c);
      if (row.length > 1) rows.push(row);
    }
    const rgba = png(3, 1, 8, 6, [[0, 100, 0, 200, 255, 100, 0, 200, 0, 100, 0, 200, 51]]);
    assert.deepEqual(await lines(`
      disp(mat2str(double(imread('f.png')))); disp(isequal(imread('lace.png'), uint8((0:4)*10)' + uint8(0:4)));
      [A, ~, t] = imread('a.png'); disp(mat2str(double(squeeze(A)))); disp(mat2str(double(t)));
      disp(mat2str(double(squeeze(imread('a.png'))))); disp(mat2str(double(squeeze(imread('a.png', 'BackgroundColor', [1 1 0])))));`,
    { "f.png": f, "lace.png": png(5, 5, 8, 0, rows, 1), "a.png": rgba }),
    // (an alpha of 51 is 1/5: 100/5 + 4*0/5 = 20, 200/5 = 40; on [255 255 0]: 20 + 204, 204, 40)
    ["[10 20 40;7 12 6;10 12 15;11 12 15;12 14 18]", "   1", "[100 0 200;100 0 200;100 0 200]", "[255 0 51]", "[100 0 200;0 0 0;20 0 40]", "[100 0 200;255 255 0;224 204 40]"]);
  });

  test("imread: plain PGM and PPM, a BMP from the top, and TIFF's orientation, white-is-zero and byte order", async () => {
    const bmp = Buffer.alloc(54 + 16);
    bmp.write("BM", 0, "latin1");
    bmp.writeUInt32LE(54, 10);
    bmp.writeUInt32LE(40, 14);
    bmp.writeInt32LE(2, 18);
    bmp.writeInt32LE(-2, 22);
    bmp.writeUInt16LE(1, 26);
    bmp.writeUInt16LE(24, 28);
    bmp.set([3, 2, 1, 6, 5, 4, 0, 0, 9, 8, 7, 12, 11, 10], 54);
    const tif = (tags: [number, number, number][], data: number[]) => {
      const all = [...tags, [273, 4, 8], [279, 4, data.length]] as [number, number, number][];
      all.sort((a, b) => a[0] - b[0]);
      const b = Buffer.alloc(8 + data.length + (data.length % 2) + 6 + 12 * all.length);
      const dir = 8 + data.length + (data.length % 2);
      b.write("MM\0*", 0, "latin1");
      b.writeUInt32BE(dir, 4);
      b.set(data, 8);
      b.writeUInt16BE(all.length, dir);
      all.forEach(([tag, type, v], i) => {
        const p = dir + 2 + 12 * i;
        b.writeUInt16BE(tag, p);
        b.writeUInt16BE(type, p + 2);
        b.writeUInt32BE(1, p + 4);
        if (type === 3) b.writeUInt16BE(v, p + 8);
        else b.writeUInt32BE(v, p + 8);
      });
      return b;
    };
    const gray = (bits: number, photo: number, turn: number): [number, number, number][] =>
      [[256, 3, 3], [257, 3, 2], [258, 3, bits], [259, 3, 1], [262, 3, photo], [274, 3, turn], [277, 3, 1], [278, 3, 2]];
    const files: Record<string, Buffer> = {
      "a.pgm": Buffer.from("P2 # a comment\n3 1\n255\n0 7\n255\n"),
      "a.ppm": Buffer.from("P3\n1 1\n65535\n1 2 65535\n"),
      "a.pbm": Buffer.from("P1\n4 1\n0110\n"),
      "a.bmp": bmp,
      "w.tif": tif(gray(8, 0, 1), [0, 1, 2, 3, 4, 255]),
      "s.tif": tif(gray(16, 1, 1), [1, 0, 0, 2, 0, 3, 0, 4, 0, 5, 0, 6]),
    };
    for (let k = 1; k <= 8; k++) files[`o${k}.tif`] = tif(gray(8, 1, k), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(await lines(`
      disp(mat2str(imread('a.pgm'))); x = imread('a.ppm'); disp(class(x)); disp(mat2str(double(x(:)'))); disp(mat2str(imread('a.pbm')));
      x = imread('a.bmp'); disp(mat2str(double(x(:, :, 1)))); disp(mat2str(imread('w.tif'))); disp(mat2str(double(imread('s.tif'))));
      for k = 1:8, disp(mat2str(double(imread("o" + k + ".tif", AutoOrient=true)))); end
      disp(mat2str(double(imread('o6.tif')))); i = imfinfo('o6.tif'); disp([i.Width i.AutoOrientedWidth i.Orientation]);`, files),
    ["[0 7 255]", "uint16", "[1 2 65535]", "[true false false true]", "[1 4;7 10]", "[255 254 253;252 251 0]", "[256 2 3;4 5 6]",
      // (1: as it is, 2: mirrored, 3: half a turn, 4: upside down, 5: transposed, 6: a quarter clockwise, 7: across the other diagonal, 8: a quarter back)
      "[1 2 3;4 5 6]", "[3 2 1;6 5 4]", "[6 5 4;3 2 1]", "[4 5 6;1 2 3]", "[1 4;2 5;3 6]", "[4 1;5 2;6 3]", "[6 3;5 2;4 1]", "[3 6;2 5;1 4]",
      "[1 2 3;4 5 6]", "     3     2     6"]);
  });

  test("GIF: another program's codes, and frames, delays and loops of our own", async () => {
    // (3 by 1 pixels of numbers 0 1 1, worked out by hand: codes of 3 bits, clear = 4, 0, 1, 1, then of 4 bits, end = 5)
    const bits = [[4, 3], [0, 3], [1, 3], [1, 3], [5, 4]];
    let acc = 0, n = 0;
    for (const [c, w] of bits) { acc |= c << n; n += w; }
    const gif = Buffer.from([...Buffer.from("GIF87a"), 3, 0, 1, 0, 0x81, 0, 0, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0x2c, 0, 0, 0, 0, 3, 0, 1, 0, 0, 2, 2, acc & 255, acc >> 8, 0, 0x3b]);
    const r = await run(`
      [X, map] = imread('a.gif'); disp(mat2str(double(X))); disp(size(map)); disp(map(2, :));
      big = uint8(mod((1:150).^2' + (1:170).^3, 256)); imwrite(big, 'b.gif'); disp(isequal(imread('b.gif'), big));
      imwrite([1 2 3], hsv(3), 'c.gif', 'LoopCount', Inf, 'DelayTime', 0.25); imwrite([3 2 1], hsv(3), 'c.gif', 'WriteMode', 'append');
      x = imread('c.gif', 'Frames', 'all'); disp(size(x)); disp(squeeze(double(x))'); disp(mat2str(double(imread('c.gif', 2)))); i = imfinfo('c.gif'); disp([i.DelayTime]);
      imwrite(reshape(uint8(1:6), 1, 2, 1, 3), 'd.gif'); disp(numel(imfinfo('d.gif'))); disp(mat2str(imread('d.gif', 3)));`, { "a.gif": gif }, ["c.gif", "d.gif"]);
    assert.deepEqual(r.out.trimEnd().split("\n"), ["[0 1 1]", "     4     3", "     1     0     0", "   1", "     1     3     1     2", "     0     1     2", "     2     1     0", "[2 1 0]", "    25    50", "     3", "[5 6]"]);
    assert.ok(r.files[0].includes(Buffer.from("NETSCAPE2.0\x03\x01\0\0\0", "latin1")));
    assert.ok(!r.files[1].includes("NETSCAPE"));
  });

  test("TIFF: several images, a part of one, and an odd run of PackBits", async () => {
    assert.deepEqual(await lines(`
      A = uint8(mod(magic(20), 7) > 4) * uint8(9); A(3, :) = 1:20; A(4, 1:2) = 8;
      imwrite(A, 'a.tif', 'Description', 'one'); imwrite(A' > 3, 'a.tif', 'WriteMode', 'append'); imwrite(uint8(ones(2, 400)), 'a.tif', 'WriteMode', 'append');
      disp(numel(imfinfo('a.tif'))); disp(isequal(imread('a.tif'), A)); disp(isequal(imread('a.tif', 2), A' > 3)); disp(isequal(imread('a.tif', 'Index', 3), ones(2, 400)));
      disp(isequal(imread('a.tif', 'PixelRegion', {[3 5], [2 4 20]}), A(3:5, 2:4:20)));`),
    ["     3", "   1", "   1", "   1", "   1"]);
  });

  test("imfinfo: the fields its page names", async () => {
    assert.deepEqual(await lines(`
      imwrite(zeros(3, 5, 3), 'a.png'); i = imfinfo('a.png'); disp(strjoin(fieldnames(i)', ' ')); disp(i.Filename); disp(i.Format); disp(i.ColorType);
      disp([i.Width i.Height i.BitDepth]); f = fopen('a.png'); n = numel(fread(f)); fclose(f); disp(i.FileSize == n);
      imwrite(uint16(1), 'b.pgm'); i = imfinfo('b.pgm'); disp(i.BitDepth); disp(i.ColorType); disp(isfield(i, 'FormatVersion'));`),
    ["Filename FileModDate FileSize Format FormatVersion Width Height BitDepth ColorType AutoOrientedWidth AutoOrientedHeight", "a.png", "png", "truecolor", "     5     3    24", "   1", "    16", "grayscale", "   0"]);
  });

  test("im2double and im2gray: classes, sizes and exact ends", async () => {
    assert.deepEqual(await lines(`
      disp(isequal(im2double(uint8(0:255)), (0:255)/255)); disp(im2double(uint16([0 13107 65535])) == [0 0.2 1]); disp(im2double(int16([-32768 32767])));
      disp(class(im2double(single(0.5)))); disp(im2double(true)); disp(im2double([-3 NaN Inf])); disp(mat2str(im2double(uint16([0 65535]), "indexed"))); disp(size(im2double(uint8(zeros(0, 3)))));
      g = im2gray(cat(3, uint8([255 0 0 200]), uint8([0 255 0 200]), uint8([0 0 255 200]))); disp(class(g)); disp(g);
      disp(im2gray(cat(3, 1, 0, 0)) == 0.298936021293775); disp(mat2str(im2gray(uint16([1 2; 3 4])))); disp(class(im2gray(single(ones(1, 1, 3)))));`),
    ["   1", "   1   1   1", "     0     1", "double", "     1", "    -3   NaN   Inf", "[1 65536]", "     0     3", "uint8", "    76   150    29   200", "   1", "[1 2;3 4]", "single"]);
  });

  test("imtile: rows first, borders, blanks, colors and mixed classes", async () => {
    assert.deepEqual(await lines(`
      disp(mat2str(imtile({1, 2, 3, 4}))); disp(mat2str(imtile(cat(3, [1 2], [3 4], [5 6]), 'GridSize', [2 NaN])));
      disp(mat2str(imtile({[1 2], [3 4]}, 'GridSize', [NaN 1], 'BorderSize', [0 1]))); disp(mat2str(imtile({1, 2, 3, 4, 5}, 'GridSize', [1 2], 'Frames', [5 2])));
      disp(mat2str(imtile({1, 2, 3}, 'GridSize', [1 NaN], 'Frames', [true false true])));
      T = imtile({uint8(7), []}, 'GridSize', [1 2], 'BackgroundColor', [1 0.5 0]); disp(class(T)); disp(mat2str(double(squeeze(T))));
      disp(mat2str(imtile({uint8(51), 1}, 'GridSize', [1 2]))); disp(size(imtile(zeros(2, 3, 3, 2), 'GridSize', [1 2])));
      imwrite(uint8(5), 'a.png'); imwrite(uint8(6), 'b.png'); disp(mat2str(imtile(["a.png" "b.png"], 'GridSize', [1 2])));`),
    ["[1 2;3 4]", "[1 2 3 4;5 6 0 0]", "[0 1 2 0;0 3 4 0]", "[5 2]", "[1 3]", "uint8", "[7 7 7;255 128 0]", "[0.2 1]", "     2     6     3", "[5 6]"]);
  });

  test("imresize: the nearest pixel", async () => {
    assert.deepEqual(await lines(`
      A = uint8([1 2 3; 4 5 6; 7 8 9]); disp(imresize(A, 1/3, 'nearest')); disp(mat2str(imresize([1 2 3], [1 5], 'nearest'))); disp(mat2str(imresize([1 2; 3 4], [NaN 4], 'box')));
      disp(mat2str(imresize([true false], 'OutputSize', [1 4], 'Method', 'nearest'))); disp(size(imresize(ones(2, 3, 3), 2, 'nearest'))); disp(isequal(imresize(A, 1), A));`),
    ["   5", "[1 1 2 3 3]", "[1 1 2 2;1 1 2 2;3 3 4 4;3 3 4 4]", "[true true false false]", "     4     6     3", "   1"]);
  });

  test("images: what isn't there is refused, and nothing is written then", async () => {
    const calls = ["imread('no.png')", "imread('https://example.org/a.png')", "imread('j.jpg')", "imread('cut.png')", "imwrite(1, 'a.jpg')", "imwrite([], 'a.png')", "imwrite(1i, 'a.png')", "imwrite(int8(1), 'a.png')",
      "imwrite(uint16(1), 'a.bmp')", "imwrite(ones(1, 1, 3), 'a.gif')", "imwrite(3, [0 0 0; 1 1 1], 'a.png')", "imwrite(uint8(2), [0 0 0; 1 1 1], 'a.bmp')", "imwrite(1, [0 0 2], 'a.png')", "imwrite(1, 'a.png', 'Gamma', 2)",
      "imwrite(single(1), 'a.tif')", "imwrite(ones(2), 'a.png', 'Alpha', 1)", "imwrite(1, 'a.png', 'BitDepth', 4)", "imwrite(sparse(1), 'a.png')", "imwrite(1, 'a.tif', 'WriteMode', 'append')", "im2gray(true)", "im2gray(ones(2, 2, 2))",
      "im2double(int32(1))", "im2double('a')", "im2double(true, 'indexed')", "imresize([1 2], [1 1], 'nearest')", "imresize([1 2], 2)", "imtile({1, 2})", "imtile({1, [1 2]}, 'GridSize', [1 2])", "imtile({1, 2}, 'GridSize', [1 1])"];
    const cut = png(1, 1, 8, 0, [[0, 1]]).subarray(0, 50);
    const out = (await run(calls.map((c) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`).join("\n") + "\ndisp(sum(isfile([\"a.png\" \"a.bmp\" \"a.gif\" \"a.tif\" \"a.jpg\"])))",
      { "j.jpg": Buffer.from([255, 216, 255, 224]), "cut.png": cut })).out.trimEnd().split("\n");
    assert.equal(out.length, calls.length + 1);
    out.slice(0, -1).forEach((m, i) => assert.match(m, /^im(read|write|2gray|2double|resize|tile): .*\.$|^The PNG file is damaged/, calls[i] + ": " + m));
    assert.equal(out[calls.length].trim(), "0");
  });
});
