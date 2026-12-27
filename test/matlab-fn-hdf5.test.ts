import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

// lib/_matlab_fn/files_hdf5.py (h5read, h5write, ...), files_hdf5lib.py (H5F, H5D, ...) and lib/_matlab_hdf5.py, the format
const CLI = __dirname + "/../src/cli.js";
const run = (code: string[], files: Record<string, Buffer> = {}, check?: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), "h5-"));
  try {
    for (const [n, b] of Object.entries(files)) writeFileSync(join(dir, n), b);
    const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: code.join("\n") + "\n", encoding: "utf8", timeout: 120000, cwd: dir });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    check?.(dir);
    return r.stdout.replace(/^\s*\n/gm, "");
  } finally {
    rmSync(dir, { recursive: true });
  }
};
// the message of the error that a statement ends with
const fails = (s: string) => `try, ${s}, disp('no error'), catch e, disp(e.message), end`;

// the same data written by libhdf5 (through h5py 3.16), in the oldest format and in that of HDF5 1.10
const FILES: Record<string, string> = {
  old: [
    "eNrtW09ME00Uf7O7rS3+YVGUIgbqRRsTUxQ+RWMiRFESFVQwejGx0i1trEAK5ENNFBM1NSbGgwdjPBrjscaTBxMSPXDwwFFvnr98KkcP3xfdmXnTdsdu6+enUeT9DrzO29",
    "/Mm5l9M7vz3nKzb/+BlXXr64AjFAILbCjHJ0TfTm9ZXT+DkqHMo3xsKD0T1yKob8D2dd7Q8d5ezv6kQdlpt6SMAWEpoq+35yiXpzR/mzO8vEmU45MTQp4fSzpc5qZGheLP",
    "9JjQJx1nXPBlERLZTIIT4vxC3MnF04lsStgJSltM2ZUeyAypCKC9Zdp6UWXT9XfOtMMAsqs21gsJvWHKhpbDUVFmpqxniOsMJtJTqVTWAaM4bqlPOqlsYtJxe1eyw+FyJ4",
    "fTTq5ju9SHcOWZhjkdUE1zuurOf1xRg/0D+3kfurXxqv71afx2lAst3vsW2SBlVyuWUT8bqW5f7U6Fpuq8KMr55uq8kOKb1XldSu6ozlOz+XZ9dR7f7xiEv9jvGmvMf6Fe",
    "yrWaXu/+Sx9eUCu/0XiGj933PjzdrmlX5ul2I8hT47V87G714el2e5C3WuPpdk94H29FXrjG+AkEAoFAIBB+FqYfDJ8BM7XjWDgD8ByO9/97/x+hY/2tl3f1rgV2EfLZD8",
    "86pXJjMDgVdN+B3sHumfbV56Ry62nz0uaTYMVZ//Ynt15I5XDHofqxvWD9za7dyDTvkcqW4I1ut7oxArePTDesEsqrdxZi0TAE2ljw6UOrRepeX0ty3SO28a/YmpzUdbaH",
    "wRiHkesb1t21IOuk+Nlsdq/7pzsMU+L0Bd3uOWJm1ggE+HtXoa10RmBlZXVgUWULz1uqbMoX9OeRDvIPAoFAIPyeYBDQ4pEyYMYY88QvSvGZtKBuch+SPISTSZbasqEUk5",
    "zIyDgpL69hMq45fUHy+LN2C8hYGStruyHahvGTKDSFoOkKlMU1DRnXLMYf2QhGXlq1EXX90PkwATQZk/kIQ1axi1VDcKBncIj/Gjw8cJJL/lLiP57rtrfl4hvaIvOPiKA2",
    "41zYISjeU/DcT9DGn8fxR7Ue5Bf5esH5cK/bmn9Un4/Hi2Q+Kufj9Hh8rXzc/DYomxXCUoOej1Nh9VPa9u7kSmc6Ue9/+6/l8V8bLY//IctzNfr3Uesfpvm+W/9+NA7uGz",
    "jMygak+q3W4TL8rfYzPQ9ilvE4Xtw8n8lmnC/yKj3JBO533nbSidGk52lXT2uBQCAQCAQCgUAgEAiE741acblYpzceQFhakN9ns+L9L2C8S8WJCnEpX7fSXFXDt+YNGqL1",
    "xZxaXQDqVHjMP480h5E8/Qvo/C/tV/StzbdB5Vv0dbgC/5OK+10jxGAkkRkV/Ao5VsEzKvuhLiVmxFdX/HOrFfifG8z12Eb3bp7FHK9fvkvtG7wP6nurwFesDwbefcdE/2",
    "/Clv3Xwyu78hPs3i99Xz8DJBwKeg==",
  ].join(""),
  new: [
    "eNrtWdtLVEEY/+bcOru5rq6WmqYrGNmDKGliEenWZsKaYoY+RNDqrrq4XlpdXLXLRmWF0AWKoAs9dHkuDLpQFPjUHxAIQYFBYBTlm9B15szMds5iJCTUwvx298x+v5kzO9",
    "/lzHfOt2cavPUO+xq7rOvA8YOhpJjKFYzPvH30YXODd48EsYwMgIl8SvtYt10CBKClAW7Q8BRjtXQiy4PDQ70SY5yEUfoGAsER2UJFov1DxxVKkV8oXEG/lyWWtnPc02gs",
    "Af8EKgGQJIRU1scGQ7IspwHKsOGxdF5Q8TrllSsLAEkyWTIyepDx0sh4Y5zuAlAkkMkg2f4MsclOw38Dff4t1HsavIDS7TbGvWLrdFyKnar3eLcDSqyc+TebHpm0yjhusE",
    "jbLFKrReqxSIctc16wSLeZ5DKO8fS1XxJ+wwOw2xALB+Ct7ANUjY2PYwFCAeKpXz4bCgWCIGUh6t3YKKzYwlQypsl0FwGNGzfk6JBzlIQBcbOduFFGD9hiCrntRv+h3yKz",
    "hS+SbSFzG/DWDahGIlFJ7YCYC+s9rXuhtbG5HatnVvClbj0fbkFK4H5Hy8gf4yIbUB6zQwbWkzva0F+i+s8w/d184ruQcsh7l399SbZAiNrCFBdmWyzkpr4tHl+4OclSje",
    "Qy5yQOlmwcxARSMOLjm/2uZVvC7ME38eYdDT6WwEZ6Bs6plmwVCAYHr2qU+t5S6aLrvUESV8kaSrdZUyM9r8cf7srNY/uoi4RzsnJpbeRKVvFOilNctz/Uv+gGR3Jfcnwk",
    "txTxWnyow2/82Vc1t87UFbvWeQDkruoWWwjgKexp+nblq8GhpsIjm3euAjQGp8OfHlVRsljTohrW+SNsiVe4eilZtl8eX98OSjlq2nhvcpqSnZU+50AtKB/QiYlQ3lZK5m",
    "sTdfh0qRvO7o5lphvksfOfS902UIuQNnVLyafczIkA4e6g4velWRHKVVXYQBqE7pMFqy8qEA52DeP1PzdUs0F00FCHaBh/LqkqMcAC2xQQ+3CZ9O3a0dyIgF1FiQspkSWN",
    "mwfdZEiF384kbdQ87qbP9IXCoWBiHO/3BPyWmxLe3+PvD5hdFHOCgICAgICAgICAgICAgIDAMkM21QMU9hy/YCqiLqUQl+l2JgrUdhXs5BHeXJTNLbY+86diIc7R7T1Eqm",
    "CLV+HSqoi1ZMgmOnaMwmKlSYlZgFuXVEI2XbrsTLYwr8DwVtYB5QCtwpitWsCsmvi/6klqR2J0run17y3MKpzDA2OspKjlYkJHqj8c8g85oJxUIcuDkXJSVayZn4yKS1tA",
    "QEDg71ADT/mfND8BhC8BBw==",
  ].join(""),
};

for (const [name, data] of Object.entries(FILES)) test(`HDF5: a file of libhdf5, ${name} format, is read, changed and read again`, () => {
  const out = run([
    "disp(isequal(h5read('f.h5', '/t'), int16(3 * reshape(0:34, 7, 5))))",
    "disp(h5read('f.h5', '/t', [2 1], [2 3], [4 2]))",
    "p = h5read('f.h5', '/pts'); disp(p.id'), disp(p.side'), disp(p.xy), disp(class(p.id))",
    "m = h5read('f.h5', '/mode'); disp(strjoin(m', ','))",
    "r = h5read('f.h5', '/runs'); disp(r{1}'), disp(class(r{2}))",
    "disp(h5read('f.h5', '/who')')",
    "h = h5read('f.h5', '/alias'); disp(h'), disp(class(h))",
    "t = h5read('f.h5', '/to'); disp(t{1}')",
    "disp(h5readatt('f.h5', '/deep/er', 'gain')), disp(h5readatt('f.h5', '/deep/er', 'by'))",
    `h5write('f.h5', '/t', int16(-ones(7, 2)), [1 ${name === "old" ? 5 : 4}], [7 2])`,
    "h5create('f.h5', '/deep/new', [2 2]), h5write('f.h5', '/deep/new', magic(2))",
    "h5writeatt('f.h5', '/t', 'n', 11)",
    "a = h5read('f.h5', '/t'); disp(size(a)), disp(a(3, :)), disp(h5read('f.h5', '/deep/new')), disp(h5readatt('f.h5', '/t', 'n'))",
    "f = H5F.open('f.h5'); d = H5D.open(f, 'mode'); disp(H5D.read(d)')",
    "disp(H5T.enum_nameof(H5D.get_type(d), 5)), disp(H5D.read(H5D.open(f, 'to'))(1) > 0)",
  ], { "f.h5": inflateSync(Buffer.from(data, "base64")) });
  // (the new file's dataset can't grow)
  const grown = "     7     6\n     6    27    48    69    -1    -1\n", kept = "     7     5\n     6    27    48    -1    -1\n";
  assert.equal(name === "old" ? out : out.replace(kept, grown), [
    "   1",
    "    3   45   87",
    "   15   57   99",
    "   4   9",
    "    \"left\"    \"up\"",
    "    1.5000    3.0000",
    "    2.0000   -4.0000",
    "uint16",
    "SLOW,FAST,FAST",
    "   7   8",
    "int32",
    "    \"Ada\"    \"Émilie\"",
    "    0.5000   -1.2500",
    "single",
    "    0.5000   -1.2500",
    "     0     2",
    "     1     3",
    "hand",
    "     7     6",
    "     6    27    48    69    -1    -1",
    "     1     3",
    "     4     2",
    "    11",
    "   2   5   5",
    "FAST",
    "   1",
  ].join("\n") + "\n");
});

test("h5create, h5write, h5read: sizes, classes, parts, growing", () => {
  assert.equal(run([
    "h5create('a.h5', '/row', [1 3]), h5write('a.h5', '/row', [NaN -Inf 2]), disp(h5read('a.h5', '/row'))",
    "h5create('a.h5', '/col', 3), h5write('a.h5', '/col', [7 8 9]), disp(h5read('a.h5', '/col'))",
    "h5create('a.h5', '/one', 1), h5write('a.h5', '/one', 6), disp(h5read('a.h5', '/one'))",
    "for c = {'double' 'single' 'int8' 'uint8' 'int16' 'uint16' 'int32' 'uint32' 'int64' 'uint64'}",
    "  h5create('a.h5', ['/c/' c{1}], [2 2 2], 'Datatype', c{1}), h5write('a.h5', ['/c/' c{1}], cast(reshape(1:8, 2, 2, 2), c{1}))",
    "  x = h5read('a.h5', ['/c/' c{1}]); disp([class(x) ' ' num2str(isequal(double(x), reshape(1:8, 2, 2, 2)))])",
    "end",
    "h5create('a.h5', '/u', [1 4], 'Datatype', 'uint8'), h5write('a.h5', '/u', [300 -3 2.9 Inf]), disp(h5read('a.h5', '/u'))",
    "h5create('a.h5', '/g', [2 Inf], 'ChunkSize', [2 2], 'Deflate', 2, 'Shuffle', true, 'Fletcher32', true, 'FillValue', 5)",
    "h5write('a.h5', '/g', [1; 2], [1 4], [2 1]), disp(h5read('a.h5', '/g'))",
    "h5create('a.h5', '/s', [2 2], 'Datatype', 'string'), h5write('a.h5', '/s', [\"a\" \"\"; \"\u00fc\" \"long text\"]), disp(h5read('a.h5', '/s'))",
    "B = reshape(1:90000, 300, 300); h5create('a.h5', '/B', [300 300], 'ChunkSize', [7 11], 'Deflate', 1), h5write('a.h5', '/B', B)",
    "disp(isequal(h5read('a.h5', '/B'), B)), disp(isequal(h5read('a.h5', '/B', [5 9], [12 Inf], [20 3]), B(5:20:225, 9:3:end)))",
  ]), [
    "   NaN  -Inf     2",
    "     7",
    "     8",
    "     9",
    "     6",
    "double 1",
    "single 1",
    "int8 1",
    "uint8 1",
    "int16 1",
    "uint16 1",
    "int32 1",
    "uint32 1",
    "int64 1",
    "uint64 1",
    "   255     0     2   255",
    "     5     5     5     1",
    "     5     5     5     2",
    "    \"a\"    \"\"         ",
    "    \"ü\"    \"long text\"",
    "   1",
    "   1",
  ].join("\n") + "\n");
});

test("h5writeatt, h5readatt, h5disp, h5info", () => {
  assert.equal(run([
    "h5create('b.h5', '/lab/x', [4 6], 'ChunkSize', [2 3], 'Deflate', 7, 'Datatype', 'int32')",
    "h5writeatt('b.h5', '/', 'title', 'Tide'), h5writeatt('b.h5', '/lab/x', 'cal', single([1.5; 2])), h5writeatt('b.h5', '/lab', 'k', [\"p\" \"q\"])",
    "h5writeatt('b.h5', '/', 'title', 'Low tide')",
    "disp(h5readatt('b.h5', '/', 'title')), disp(class(h5readatt('b.h5', '/lab/x', 'cal'))), disp(h5readatt('b.h5', '/lab', 'k'))",
    "h5disp('b.h5'), h5disp('b.h5', '/lab', 'min')",
    "i = h5info('b.h5'); disp(i.Groups.Name), disp(i.Groups.Datasets.ChunkSize), disp(i.Attributes.Value), disp(i.Groups.Datasets.Datatype.Type)",
  ]), [
    "Low tide",
    "single",
    "    \"p\"",
    "    \"q\"",
    "HDF5 b.h5 ",
    "Group '/' ",
    "    Attributes:",
    "        'title':  'Low tide'",
    "    Group '/lab' ",
    "        Attributes:",
    "            'k':  2x1 H5T_STRING",
    "        Dataset 'x' ",
    "            Size:  4x6",
    "            MaxSize:  4x6",
    "            Datatype:   H5T_STD_I32LE (int32)",
    "            ChunkSize:  2x3",
    "            Filters:  deflate(7)",
    "            FillValue:  0",
    "            Attributes:",
    "                'cal':  1.500000 2.000000 ",
    "HDF5 b.h5 ",
    "Group '/lab' ",
    "    Dataset 'x' ",
    "/lab",
    "     2     3",
    "Low tide",
    "H5T_STD_I32LE",
  ].join("\n") + "\n");
});

test("the low-level functions: selections, types, links, references", () => {
  assert.equal(run([
    "p = 'H5P_DEFAULT'; all = 'H5S_ALL'; ml = 'H5ML_DEFAULT';",
    "f = H5F.create('c.h5', 'H5F_ACC_TRUNC', p, p); s = H5S.create_simple(2, [4 5], []);",
    "d = H5D.create(f, 'd', 'H5T_IEEE_F64BE', s, p); H5D.write(d, ml, all, all, p, reshape(1:20, 5, 4));",
    "H5S.select_hyperslab(s, 'H5S_SELECT_SET', [0 0], [], [], [2 2]); H5S.select_hyperslab(s, 'H5S_SELECT_XOR', [1 1], [], [], [2 2]);",
    "disp(H5S.get_select_npoints(s)), disp(H5D.read(d, ml, H5S.create_simple(1, 6, []), s, p)')",
    "H5S.select_elements(s, 'H5S_SELECT_SET', [3 0; 4 1]); disp(H5D.read(d, 'H5T_NATIVE_INT', H5S.create_simple(1, 2, []), s, p)')",
    "H5D.write(d, ml, H5S.create_simple(1, 2, []), s, p, [-1 -2]); x = H5D.read(d); disp(x)",
    "t = H5T.create('H5T_COMPOUND', 10); H5T.insert(t, 'n', 0, 'H5T_STD_U16BE'); H5T.insert(t, 'v', 2, 'H5T_NATIVE_DOUBLE');",
    "c = H5D.create(f, 'c', t, H5S.create_simple(1, 2, []), p); q.n = uint16([3 4]); q.v = [0.5 0.25]; H5D.write(c, ml, all, all, p, q);",
    "y = H5D.read(c); disp([double(y.n) y.v])",
    "g = H5G.create(f, 'g', p, p, p); H5L.create_hard(f, 'd', g, 'same', p, p); H5L.create_soft('/nowhere', g, 'lost', p, p);",
    "[~, w] = H5O.visit(f, 'H5_INDEX_NAME', 'H5_ITER_INC', @(id, n, w) deal(0, [w n ';']), ''); disp(w), disp(H5O.get_info(d).rc)",
    "[st, k] = H5L.iterate(g, 'H5_INDEX_NAME', 'H5_ITER_DEC', 0, @(id, n, w) deal(n(1) == 's', w), 0); disp([st k])",
    "r = H5R.create(f, 'g/same', 'H5R_OBJECT', -1); disp(H5I.get_name(H5R.dereference(f, 'H5R_OBJECT', r)))",
    "L = H5P.create('H5P_LINK_CREATE'); H5P.set_create_intermediate_group(L, 1); H5G.create(f, 'u/v/w', L, p, p); disp(H5L.exists(f, 'u/v', p))",
    "H5L.delete(f, 'd', p); disp(H5O.get_info(d).rc), disp(H5L.exists(f, 'd', p))",
    "H5F.close(f); disp(H5I.is_valid(f)), disp(size(h5read('c.h5', '/g/same')))",
  ]), [
    "     6",
    "     1     2     6     8    12    13",
    "   20    2",
    "     1     6    11    16",
    "    -2     7    12    17",
    "     3     8    13    18",
    "     4     9    14    19",
    "     5    10    15    -1",
    "    3.0000    0.5000",
    "    4.0000    0.2500",
    ".;c;d;g;",
    "     2",
    "     1     1",
    "/d",
    "     1",
    "     1",
    "     0",
    "     0",
    "     5     4",
  ].join("\n") + "\n");
});

test("HDF5: a file is closed when no variable holds an identifier of it", () => {
  assert.equal(run([
    "f = H5F.create('v.h5'); g = H5G.create(f, 'g', 'H5P_DEFAULT', 'H5P_DEFAULT', 'H5P_DEFAULT'); H5F.close(f)",
    "disp(H5I.get_name(g)), clear g f",
    "h5create('v.h5', '/x', 2), delete('v.h5'), h5create('v.h5', '/y', 2), i = h5info('v.h5'); disp(numel(i.Datasets)), disp(i.Datasets.Name)",
  ]), "/g\n     1\ny\n");
});

test("HDF5: what is refused, and leaves no file behind", () => {
  const out = run([
    "h5create('e.h5', '/r', [2 3])",
    fails("h5create('n.h5', 'r', 3)"), fails("h5create('n.h5', '/r', [2 Inf])"), fails("h5create('n.h5', '/r', 3, 'ChunkSize', 4)"),
    fails("h5create('e.h5', '/r', 3)"), fails("h5write('e.h5', '/r', [1 2 3])"), fails("h5write('e.h5', '/r', ones(2, 3) * 1i)"),
    fails("h5read('e.h5', '/r', [1 1], [3 1])"), fails("h5read('e.h5', '/q')"), fails("h5readatt('e.h5', '/r', 'q')"),
    fails("h5read('https://example.org/a.h5', '/r')"), fails("h5read('cut.h5', '/t')"), fails("h5read('text.h5', '/t')"),
    fails("H5D.read(4)"), fails("H5T.set_size(H5T.copy(H5D.get_type(H5D.open(H5F.open('e.h5'), 'r'))), 0)"), fails("H5S.create_simple(2, 3, [])"), fails("H5F.mount(1)"),
    fails("H5S.close(H5T.copy('H5T_NATIVE_INT'))"),
  ], { "cut.h5": inflateSync(Buffer.from(FILES.new, "base64")).subarray(0, 700), "text.h5": Buffer.from("no data\n") },
  dir => assert.equal(existsSync(join(dir, "n.h5")), false));
  assert.equal(out, [
    "h5create: a location in an HDF5 file is a full path that starts with '/', not 'r'.",
    "h5create: a dataset with an unlimited dimension needs a ChunkSize.",
    "h5create: ChunkSize must not be larger than the dataset.",
    "h5create: the dataset '/r' already exists.",
    "h5write: the data is 1x3, and the part of the dataset to write 2x3.",
    "The data is complex, which HDF5 has no type for: write its real and imaginary parts.",
    "h5read: start, count and stride go beyond the dataset, whose size is 2x3.",
    "The object '/q' is not in the file 'e.h5'.",
    "h5readatt: '/r' has no attribute 'q'.",
    "Reading or writing HDF5 files over the network is not supported in Sagebrush: download the file first.",
    "h5read: the file is damaged, or not as the HDF5 format describes (the file is cut short)",
    "h5read: text.h5 is not an HDF5 file",
    "The argument must be an HDF5 identifier (dataset), not double.",
    "H5T.set_size: the size must be positive.",
    "The dimensions must have as many elements as the rank.",
    "This HDF5 function is not available in Sagebrush: it is about a part of the library or of the format that Sagebrush doesn't have.",
    "The HDF5 identifier is a datatype, where a dataspace is needed.",
  ].join("\n") + "\n");
});

// the answers below are libhdf5's for the same calls (2.0.0, called from outside through h5py), unless a line says otherwise
const X3 = "h5create('a.h5', '/x', 3, 'Datatype', 'int32'), h5write('a.h5', '/x', int32([1 2 3]))";
const P = "'H5P_DEFAULT'";
const TRUNC = (n: string) => `H5F.create('${n}', 'H5F_ACC_TRUNC', ${P}, ${P})`;

test("HDF5: a file that is open is not created anew, whatever name leads to it, and keeps its data and identifiers", () => {
  const open = "H5F.create: the file 'a.h5' is open, so it can't be created anew: close its identifiers first\n";
  assert.equal(run([X3, "f = H5F.open('a.h5', 'H5F_ACC_RDWR'); x = H5D.open(f, '/x');", fails(TRUNC("a.h5")), fails(TRUNC("./a.h5")),
    "H5F.close(f)", fails(TRUNC("a.h5")), "disp(H5D.read(x)'), H5D.close(x), clear f, f = " + TRUNC("a.h5") + "; disp(H5L.exists(f, 'x', 'H5P_DEFAULT'))",
    "clear f, h5create('a.h5', '/y', 2), f = H5F.open('a.h5'); y = H5D.open(f, 'y'); delete('a.h5'), h5create('a.h5', '/z', 1), disp(H5D.read(y)')"]),
    open + open.replace("'a.h5'", "'./a.h5'") + open + "   1   2   3\n     0\n     0     0\n");
});

test("HDF5: opening a file again shares it: no identifier is closed, and its access mode is one", () => {
  const no = (who: string) => `${who}: the file 'a.h5' is already open for reading only, so it can't be opened for writing: close its identifiers first\n`;
  assert.equal(run([X3, "f = H5F.open('a.h5'); x = H5D.open(f, '/x'); h5read('a.h5', '/x'); g = H5F.open('a.h5'); h5info('a.h5'); disp([H5I.is_valid(f) H5I.is_valid(x)]), disp(H5D.read(x)')",
    fails("H5F.open('a.h5', 'H5F_ACC_RDWR')"), fails("h5write('a.h5', '/x', int32([4 5 6]))"), fails("h5writeatt('a.h5', '/x', 'u', 1)"), "disp(H5D.read(x)')",
    "clear f g x, f = H5F.open('a.h5', 'H5F_ACC_RDWR'); g = H5F.open('a.h5'); disp([H5F.get_intent(f) H5F.get_intent(g)]), h5write('a.h5', '/x', int32([4 5 6])), disp(H5D.read(H5D.open(g, 'x'))')",
    "clear f g, f = H5F.open('a.h5'); disp(H5F.get_intent(f))"]),
    "     1     1\n   1   2   3\n" + no("H5F.open") + no("h5write") + no("h5writeatt") + "   1   2   3\n     1     1\n   4   5   6\n     0\n");
});

test("HDF5: an identifier counts as open as long as a variable leads to it, and in a function that is running", () => {
  const no = "h5write: the file 'a.h5' is already open for reading only, so it can't be opened for writing: close its identifiers first\n";
  const write = fails("h5write('a.h5', '/x', int32([7 8 9]))");
  assert.equal(run([X3, "f = H5F.open('a.h5'); s.q = {H5D.open(f, 'x')}; clear f", write, "g = @() H5D.read(s.q{1}); clear s", write, "disp(g()'), clear g", write,
    "leak('a.h5'), h5write('a.h5', '/x', int32([1 1 1])), inside('a.h5')",
    "function leak(n)", "f = H5F.open(n);", "end", "function inside(n)", "leak(n)", write, "end"]),
    no + no + "   1   2   3\nno error\n" + no);
});

test("HDF5: identifiers of one attribute share its value", () => {
  assert.equal(run([X3, "h5writeatt('a.h5', '/x', 'n', 3), f = H5F.open('a.h5', 'H5F_ACC_RDWR'); x = H5D.open(f, 'x'); a = H5A.open(x, 'n'); b = H5A.open(x, 'n');",
    "H5A.write(a, 'H5ML_DEFAULT', 42), disp([H5A.read(a) H5A.read(b) h5readatt('a.h5', '/x', 'n')]), h5writeatt('a.h5', '/x', 'n', 5), disp([H5A.read(a) H5A.read(b)])",
    "H5A.delete(x, 'n'), disp(H5A.read(b))", fails("H5A.write(b, 'H5ML_DEFAULT', 1)"),
    "c = H5A.create(x, 'n', 'H5T_NATIVE_DOUBLE', H5S.create('H5S_SCALAR'), 'H5P_DEFAULT'); disp([H5A.read(b) H5A.read(c)])"]),
    "    42    42    42\n     5     5\n     5\nH5A.write: the attribute was deleted.\n     5     0\n");
});

test("HDF5: an object without a link has the count 0 and no name, and one with another link that name", () => {
  const show = (v: string) => `s = H5O.get_info(${v}); disp(sprintf('%d [%s]', s.rc, H5I.get_name(${v})))`;
  assert.equal(run([X3, `p = ${P}; f = H5F.open('a.h5', 'H5F_ACC_RDWR'); x = H5D.open(f, 'x'); H5L.delete(f, 'x', p)`, show("x"), "disp(H5D.read(x)')",
    "h5create('a.h5', '/x', 1)", show("x"), "H5O.link(x, f, 'y', p, p)", show("x"),
    "H5L.create_hard(f, 'y', f, 'z', p, p), H5L.delete(f, 'y', p)", show("x"),
    "H5L.create_soft('/z', f, 'soft', p, p), t = H5D.open(f, 'soft');", show("t"), "H5L.delete(f, 'soft', p)", show("t"),
    // a group that goes takes its links to others with it, when its last identifier is closed
    "g = H5G.create(f, 'g', p, p, p); H5L.create_hard(f, 'z', g, 'k', p, p), H5L.delete(f, 'g', p)", show("g"), show("x"), "H5G.close(g)", show("x"),
    // a named datatype is counted by the datasets that have it, which keep it
    "q = H5T.copy('H5T_STD_I16LE'); H5T.commit(f, 'q', q), d = H5D.create(f, 'd', q, H5S.create_simple(1, 2, []), p);", show("q"),
    "H5L.delete(f, 'q', p), H5D.write(d, 'H5ML_DEFAULT', 'H5S_ALL', 'H5S_ALL', p, int16([8 9]))", show("q"), "clear f x t g q d, disp(h5read('a.h5', '/d')'), disp(h5read('a.h5', '/z')')"]),
    "0 []\n   1   2   3\n0 []\n1 [/y]\n1 [/z]\n1 [/soft]\n1 [/z]\n0 []\n2 [/z]\n1 [/z]\n2 [/q]\n1 []\n   8   9\n   1   2   3\n");
});

test("HDF5: when a dataset's data get their place in the file", () => {
  const make = (n: string, time: string, chunk: string) =>
    `q = H5P.create('H5P_DATASET_CREATE'); ${chunk && `H5P.set_chunk(q, ${chunk}), `}H5P.set_alloc_time(q, 'H5D_ALLOC_TIME_${time}'), d = H5D.create(f, '${n}', 'H5T_IEEE_F64LE', H5S.create_simple(1, 9, 20), q);`;
  const show = "disp([H5D.get_space_status(d) H5D.get_storage_size(d)])";
  const two = `s = H5D.get_space(d); H5S.select_hyperslab(s, 'H5S_SELECT_SET', 0, 8, 2, 1), H5D.write(d, 'H5ML_DEFAULT', H5S.create_simple(1, 2, []), s, ${P}, [1 2]), ${show}`;
  assert.equal(run([`f = ${TRUNC("a.h5")}; q = H5P.create('H5P_DATASET_CREATE'); H5P.set_alloc_time(q, 'H5D_ALLOC_TIME_EARLY'), H5P.set_fill_value(q, 'H5T_NATIVE_INT', int32(7))`,
    "d = H5D.create(f, 'e', 'H5T_STD_I32LE', H5S.create_simple(1, 3, []), q);", show, "disp(H5D.read(d)')",
    make("c", "EARLY", "3"), show, "H5D.set_extent(d, 14),", show, make("i", "INCR", "3"), show, two, "disp(H5D.read(d)')",
    `s = H5D.get_space(d); H5S.select_elements(s, 'H5S_SELECT_SET', [8 0]), d = H5D.create(f, 'p', 'H5T_IEEE_F64LE', s, q); H5D.write(d, 'H5ML_DEFAULT', H5S.create_simple(1, 2, []), s, ${P}, [1 2]), ${show}`.replace("'p', 'H5T_IEEE_F64LE', s, q", "'p', 'H5T_IEEE_F64LE', H5S.create_simple(1, 9, 20), q"),
    make("l", "LATE", "3"), show, two, "clear f d s, h5create('a.h5', '/w', 9, 'ChunkSize', 3), h5write('a.h5', '/w', [1 2], 1, 2, 8), f = H5F.open('a.h5'); d = H5D.open(f, 'w');", show]),
    "     2    12\n   7   7   7\n     2    72\n     2   120\n     0     0\n     1    48\n     1     0     0     0     0     0     0     0     2\n     1    48\n     0     0\n     2    72\n     1    48\n");
});

test("HDF5: '.' in a path is where one is; a null dataspace is not simple; a dataset's datatype can't be changed", () => {
  const locked = "The datatype can't be changed: it is locked, a predefined one, or that of a dataset, an attribute or the file. Change a copy made with H5T.copy.\n";
  const itself = (who: string, n: string) => `${who}: the name '${n}' already exists: a last '.' is the group itself\n`;
  assert.equal(run(["h5create('a.h5', '/./x', 2), h5write('a.h5', '/./x', [1 2]), h5create('a.h5', '/g/././y', 1), i = h5info('a.h5'); disp([i.Datasets.Name ' ' i.Groups.Name ' ' i.Groups.Datasets.Name])",
    fails("h5create('a.h5', '/n/.', 2)"),
    `f = H5F.open('a.h5', 'H5F_ACC_RDWR'); s = H5S.create_simple(1, 2, []); d = H5D.create(f, '/./z', 'H5T_STD_I32LE', s, ${P}); disp(H5I.get_name(d))`, fails(`H5D.create(f, 'n/.', 'H5T_STD_I32LE', s, ${P})`),
    `disp([H5L.exists(f, './g', ${P}) H5L.exists(f, 'g/.', ${P}) H5L.exists(f, '/', ${P})])`, fails(`H5L.delete(f, 'g/.', ${P})`),
    "disp([H5S.is_simple(H5S.create('H5S_NULL')) H5S.is_simple(H5S.create('H5S_SCALAR')) H5S.is_simple(H5S.create('H5S_SIMPLE')) H5S.is_simple(s)]), H5S.set_extent_none(s), disp(H5S.is_simple(s))",
    "t = H5D.get_type(d);", fails("H5T.set_order(t, 'H5T_ORDER_BE')"), fails("H5T.set_size(t, 2)"),
    "h5writeatt('a.h5', '/x', 'a', 1), t = H5A.get_type(H5A.open(H5D.open(f, 'x'), 'a'));", fails("H5T.set_order(t, 'H5T_ORDER_BE')"), "t = H5T.copy(t); H5T.set_order(t, 'H5T_ORDER_BE'), disp(H5T.get_order(t))"]),
    "x /g y\n" + itself("h5create", "/n/.") + "/z\n" + itself("H5D.create", "n/.") + "     1     0     1\nThere is no link 'g/.'.\n     0     1     1     1\n     0\n" + locked + locked + locked + "     1\n");
});

test("HDF5: H5I.get_file_id gives the identifier of the opening an object came from", () => {
  assert.equal(run([X3, "f = H5F.open('a.h5'); g = H5F.open('a.h5'); x = H5D.open(f, 'x'); i = H5I.get_file_id(x); disp([i.identifier == f.identifier, H5I.get_ref(i), H5I.get_ref(f), H5I.get_ref(g)])",
    "H5F.close(i), disp([H5I.is_valid(f) H5I.get_ref(f)]), clear i, i = H5I.get_file_id(f); disp(H5I.get_ref(f)), clear i, disp(H5I.get_ref(f))",
    "H5F.close(f), disp(H5I.is_valid(f)), i = H5I.get_file_id(x); j = H5I.get_file_id(x); disp([i.identifier == j.identifier, i.identifier == g.identifier, H5I.get_ref(j)]), disp(H5D.read(x)')"]),
    "     1     2     2     1\n     1     1\n     2\n     1\n     0\n     1     0     2\n   1   2   3\n");
});

test("HDF5: an object with attributes has the Attribute Info message, which other programs take their number from", () => {
  // (with no creation order; the heap and the index are none, as the attributes are in the header)
  const none = Buffer.concat([Buffer.from([0x15, 18, 0, 0, 0, 0]), Buffer.alloc(16, 0xff)]);
  const count = (b: Buffer, m: Buffer) => { let n = 0; for (let at = b.indexOf(m); at >= 0; at = b.indexOf(m, at + 1)) n++; return n; };
  run([
    "h5create('n.h5', '/lab/x', [2 2]); h5create('n.h5', '/lab/y', [2 2]);",
    "h5writeatt('n.h5', '/', 'a', 1); h5writeatt('n.h5', '/', 'b', 1); h5writeatt('n.h5', '/lab', 'c', 1); h5writeatt('n.h5', '/lab/x', 'd', 1);",
  ], {}, (dir) => assert.equal(count(readFileSync(join(dir, "n.h5")), none), 3));
  // a file of libhdf5 (through h5py 3.16) that tracks the order in which attributes are made: b, a
  const file = inflateSync(Buffer.from("eNrr9HBx4+WS4mLm4GCAgf9Q8B7KN4DSxqZyff4eLkFMPFuYlMAizOha0AEXEwMjSF5UhoEFpJ4Jp0oeZYiBTAw8IKVJDAJAB0Hc5AAUZICYAwQghYwIhYkYCplgjuJiQAE6wqcCAIRQQXg=", "base64"));
  // (the number of the next one: it doesn't go back when attributes are deleted)
  const info = (next: number) => Buffer.concat([Buffer.from([0, 3, next, 0]), Buffer.alloc(24, 0xff)]);
  assert.equal(count(file, info(2)), 1);
  assert.equal(run([
    "h5writeatt('t.h5', '/', 'new', 3); i = h5info('t.h5'); disp({i.Attributes.Name})",
    "f = H5F.open('t.h5', 'H5F_ACC_RDWR', 'H5P_DEFAULT'); H5A.delete(f, 'new'); H5A.delete(f, 'a'); H5A.delete(f, 'b'); clear f, h5writeatt('t.h5', '/', 'again', 4)",
  ], { "t.h5": file }, (dir) => assert.ok(readFileSync(join(dir, "t.h5")).includes(info(4)))), "    {'a'}    {'b'}    {'new'}\n");
});
