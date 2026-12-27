import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

// netCDF files (lib/_matlab_fn/files_netcdf*.py). What the files hold was also read back with the netCDF C library and
// with HDF5; LIB below is a file that the C library (4.9.3) wrote.
const CLI = __dirname + "/../src/cli.js";
const matlab = (lines: string[], files: Record<string, Uint8Array> = {}, after?: (dir: string) => void, before?: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), "nc-"));
  try {
    before?.(dir);
    for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
    const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    after?.(dir);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const message = (code: string) => `try, ${code}, catch e, disp(e.message), end`;

// a big-endian variable in compressed chunks with checksums, more attributes than an object header takes, a group, strings
const LIB = gunzipSync(Buffer.from([
  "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",
  "LJBUByt7v4PV8fsfZlUdH9Z/A6i50uzEMgAA",
].join(""), "base64"));

test("netCDF: a classic file is, byte for byte, what its format's specification says", () => {
  matlab([
    "nccreate('a.nc', 'v', 'Dimensions', {'x', 3}, 'Datatype', 'int16', 'Format', 'classic')",
    "ncwrite('a.nc', 'v', [258 -2 7])",
    "ncwriteatt('a.nc', 'v', 'u', 'mm')",
  ], {}, (dir) => {
    const b = readFileSync(join(dir, "a.nc"));
    // magic, no records; a dimension x = 3; no global attributes; a variable v(x) with u = "mm", NC_SHORT, 8 bytes, its offset
    const head = "43444601" + "00000000" + "0000000a00000001" + "0000000178000000" + "00000003" + "0000000000000000"
      + "0000000b00000001" + "0000000176000000" + "0000000100000000" + "0000000c00000001" + "0000000175000000" + "00000002" + "000000026d6d0000"
      + "00000003" + "00000008";
    assert.equal(b.subarray(0, head.length / 2).toString("hex"), head);
    const at = b.readUInt32BE(head.length / 2);
    assert.equal(b.subarray(at, at + 6).toString("hex"), "0102fffe0007");
  });
});

test("netCDF: parts, strides, growth, scaling and fill values, the same in each format", () => {
  const one = "[11 12 NaN 20;NaN 13.5 NaN 21;14 9 NaN 22]\n[NaN 21;14 22]\nsingle\n  -Inf\n     5     1\n   114   101   101   102     0\n   1\n   1\n";
  assert.equal(matlab([
    "for m = {'classic', '64bit', 'netcdf4_classic', 'netcdf4'}",
    "  f = [m{1} '.nc']; fill = {}; if startsWith(m{1}, 'net'), fill = {'FillValue', -99}; end",
    "  nccreate(f, 't', 'Dimensions', {'lon', 3, 'time', Inf}, 'Datatype', 'int16', 'Format', m{1}, fill{:})",
    "  ncwriteatt(f, 't', 'scale_factor', 0.5); ncwriteatt(f, 't', 'add_offset', 10); if isempty(fill), ncwriteatt(f, 't', '_FillValue', int16(-99)), end",
    "  ncwrite(f, 't', [11 12; NaN 13.5; 14 9]); ncwrite(f, 't', [20; 21; 22], [1 4])",
    "  disp(mat2str(ncread(f, 't')))",
    "  disp(mat2str(ncread(f, 't', [2 1], [2 Inf], [1 3])))",
    "  nccreate(f, 's', 'Datatype', 'single'); ncwrite(f, 's', -Inf); x = ncread(f, 's'); disp(class(x)); disp(x)",
    "  nccreate(f, 'c', 'Dimensions', {'n', 5}, 'Datatype', 'char'); ncwrite(f, 'c', 'reef'); x = ncread(f, 'c'); disp(size(x)); disp(double(x'))",
    "  nccreate(f, 'cube', 'Dimensions', {'lon', 3, 'n', 5, 'k', 2}); q = reshape(1:30, 3, 5, 2) / 7; ncwrite(f, 'cube', q)",
    "  disp(isequal(ncread(f, 'cube'), q)); disp(isequal(ncread(f, 'cube', [2 1 2], [1 Inf 1], [1 2 1]), q(2, 1:2:5, 2)))",
    "end",
  ]), one.repeat(4));
});

test("netCDF: integers and singles come back in their class, attributes too", () => {
  assert.equal(matlab([
    "t = {'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64', 'single', 'double'};",
    "for k = 1:10",
    "  nccreate('a.nc', t{k}, 'Dimensions', {'x', 2}, 'Datatype', t{k}, 'Format', 'netcdf4'); ncwrite('a.nc', t{k}, [3 100])",
    "  ncwriteatt('a.nc', t{k}, 'r', cast([5 6], t{k})); x = ncread('a.nc', t{k}); y = ncreadatt('a.nc', t{k}, 'r');",
    "  if ~strcmp(class(x), t{k}) || ~strcmp(class(y), t{k}) || ~isequal(double(x'), [3 100]) || ~isequal(double(y), [5 6]), disp(t{k}), end",
    "end",
    "ncwriteatt('a.nc', '/', 'title', 'Brisa'); disp(ncreadatt('a.nc', '/', 'title'))",
  ]), "Brisa\n");
});

test("netCDF: ncdisp", () => {
  const out = matlab([
    "nccreate('a.nc', 't', 'Dimensions', {'lon', 3, 'time', Inf}, 'Datatype', 'int16', 'Format', 'classic')",
    "ncwriteatt('a.nc', 't', 'units', 'mm'); ncwriteatt('a.nc', '/', 'title', 'Brisa'); ncwrite('a.nc', 't', ones(3, 2))",
    "ncdisp('a.nc')",
  ]).split("\n").map((s) => s.trim()).filter((s) => s && !s.includes("a.nc"));
  assert.deepEqual(out, ["Source:", "Format:", "classic", "Global Attributes:", "title = 'Brisa'", "Dimensions:", "lon  = 3", "time = 2     (UNLIMITED)",
    "Variables:", "t", "Size:       3x2", "Dimensions: lon,time", "Datatype:   int16", "Attributes:", "units = 'mm'"]);
});

test("netCDF: groups, strings, chunks, compression and checksums in a netCDF-4 file", () => {
  assert.equal(matlab([
    "x = single(reshape(1:35, 5, 7) / 4);",
    "nccreate('b.nc', '/g/p', 'Dimensions', {'r', 5, 'c', 7}, 'Datatype', 'single', 'DeflateLevel', 4, 'Shuffle', true, 'ChunkSize', [2 3], 'FillValue', -1)",
    "ncwrite('b.nc', '/g/p', x); disp(isequal(ncread('b.nc', '/g/p'), x)); disp(ncread('b.nc', '/g/p', [2 3], [2 2]))",
    "nccreate('b.nc', 's', 'Dimensions', {'k', 3}, 'Datatype', 'string'); ncwrite('b.nc', 's', [\"ab\" \"\" \"çd\"]); s = ncread('b.nc', 's'); disp(strjoin(s, '|'))",
    "n = netcdf.open('b.nc', 'WRITE'); g = netcdf.inqGrps(n); v = netcdf.inqVarID(g, 'p');",
    "[a, b] = netcdf.inqVarChunking(g, v); disp(a); disp(b); [s, d, l] = netcdf.inqVarDeflate(g, v); disp([s d l]); disp(netcdf.inqGrpNameFull(g))",
    "w = netcdf.defVar(n, 'q', 'NC_BYTE', netcdf.inqDimID(n, 'k')); netcdf.defVarFletcher32(n, w, 'FLETCHER32'); netcdf.endDef(n)",
    "netcdf.putVar(n, w, 1, 2, int8([-5 6])); disp(netcdf.getVar(n, w)'); netcdf.close(n); disp(ncread('b.nc', 'q')')",
  ]), "   1\n    3.0000    4.2500\n    3.2500    4.5000\nab||çd\nchunked\n     2     3\n     1     1     4\n/g\n   -127     -5      6\n   -127     -5      6\n");
});

test("netCDF: a file of the C library is read, and changed without losing the rest", () => {
  const show = [
    "x = ncread('lib.nc', 'm'); disp(class(x)); disp(mat2str(double(x))); s = ncread('lib.nc', '/g/w'); disp(strjoin(s, '|'))",
    "n = netcdf.open('lib.nc'); [~, ~, ~, k] = netcdf.inqVar(n, 0); t = 0; for j = 0:10, t = t + double(netcdf.getAtt(n, 0, sprintf('a%d', j))); end, disp([k t]); netcdf.close(n)",
  ];
  assert.equal(matlab([...show, "ncwrite('lib.nc', 'm', int32([1; 2; 3]), [1 5]); ncwriteatt('lib.nc', '/', 'note', 'x')", ...show], { "lib.nc": LIB }),
    "int32\n[-40 -7 26 59;-29 4 37 70;-18 15 48 81]\nuno||três\n    11   308\nint32\n[-40 -7 26 59 1;-29 4 37 70 2;-18 15 48 81 3]\nuno||três\n    11   308\n");
});

test("netCDF: define mode, abort and the inquiries", () => {
  assert.equal(matlab([
    "nccreate('h.nc', 'v', 'Dimensions', {'x', 4}, 'Format', 'netcdf4')",
    "n = netcdf.open('h.nc', 'WRITE'); netcdf.putVar(n, 0, [1 2 3 4]); netcdf.defVar(n, 'q', 'int', 0); netcdf.putAtt(n, 0, 'zz', 'ab'); netcdf.abort(n)",
    "n = netcdf.open('h.nc', 'WRITE'); [a, b, c, d] = netcdf.inq(n); disp([a b c d]); disp(netcdf.getVar(n, 0)')",
    "netcdf.putAtt(n, 0, 'b', 'abc'); netcdf.endDef(n); netcdf.putAtt(n, 0, 'b', 'xyz')",
    message("netcdf.endDef(n)"),
    "netcdf.renameVar(n, 0, 'vel'); netcdf.renameDim(n, 0, 'row'); netcdf.close(n); disp(ncreadatt('h.nc', 'vel', 'b'))",
    "nccreate('k.nc', 'v', 'Dimensions', {'x', 4}, 'Format', 'classic'); n = netcdf.open('k.nc', 'WRITE');",
    message("netcdf.putAtt(n, 0, 'u', 'mm')"),
    "netcdf.reDef(n); netcdf.putAtt(n, 0, 'u', 'mm')", message("netcdf.getVar(n, 0)"),
    "netcdf.endDef(n); [u, t, d, k] = netcdf.inqVar(n, 0); disp(u); disp([t d k]); netcdf.close(n)",
    message("netcdf.close(n)"),
  ]), "     1     1     0    -1\n     1     2     3     4\nNetCDF: Operation not allowed in data mode (NC_ENOTINDEFINE)\nxyz\n"
    + "NetCDF: Operation not allowed in data mode (NC_ENOTINDEFINE)\nNetCDF: Operation not allowed in define mode (NC_EINDEFINE)\nv\n     6     0     1\nNetCDF: Not a valid ID (NC_EBADID)\n");
});

test("netCDF: what is wrong or can't be done says so, and leaves the file as it was", () => {
  assert.equal(matlab([
    "f = 'e.nc'; nccreate(f, 'v', 'Dimensions', {'x', 4}, 'Datatype', 'int8', 'Format', 'classic'); ncwrite(f, 'v', [1 2 3 4])",
    ...["ncread('none.nc', 'v')", "ncread(f, 'v', [1 1], [1 1])", "ncread(f, 'v', 3, 4)", "ncwrite(f, 'v', [1 2 3 200])", "ncwrite(f, 'v', 1.5)",
      "ncwrite(f, 'v', 1:5)", "ncreadatt(f, 'v', 'u')", "nccreate(f, 'v')", "nccreate(f, 's', 'Datatype', 'string')",
      "nccreate(f, 's', 'Dimensions', {'z', 2}, 'DeflateLevel', 3)", "ncread('https://a.invalid/x.nc', 'v')", "ncread(f)", "netcdf.defDim(65536, 'x', 2)"].map(message),
    "disp(ncread(f, 'v')')",
  ]), [
    "Could not open file 'none.nc': no such file.",
    "ncread: start must have one element for each of the 1 dimensions of 'v'.",
    "NetCDF: Start+count exceeds dimension bound (NC_EEDGE)",
    "NetCDF: Numeric conversion not representable (NC_ERANGE)",
    "ncwrite: 'v' has the type int8, and the data aren't all whole numbers; round them first.",
    "NetCDF: Start+count exceeds dimension bound (NC_EEDGE)",
    "ncreadatt: could not find the attribute 'u' of 'v'.",
    "NetCDF: String match to name in use (NC_ENAMEINUSE)",
    "NetCDF: Not a valid data type or _FillValue type mismatch (NC_EBADTYPE)",
    "nccreate: DeflateLevel is available only for files with the format netcdf4 or netcdf4_classic, not classic.",
    "Sagebrush does not read netCDF data over the network: 'https://a.invalid/x.nc' must be a file.",
    "Not enough input arguments.",
    "netcdf.defDim is not supported in Sagebrush yet. nccreate creates dimensions, with its Dimensions option.",
    "   1   2   3   4",
    "",
  ].join("\n"));
});

test("netCDF: a file that is cut off or has a wrong checksum is refused", () => {
  const bad = Buffer.from(LIB);
  const at = bad.indexOf(Buffer.from([0x78, 0x5e])); // the first chunk's deflate stream
  assert.ok(at > 0);
  bad[at + 6]! ^= 0x55;
  const out = matlab([message("x = ncread('bad.nc', 'm')"), message("x = ncread('cut.nc', 'm')"), message("x = ncread('not.nc', 'm')")],
    { "bad.nc": bad, "cut.nc": LIB.subarray(0, 900), "not.nc": Buffer.from("plain text") });
  assert.equal(out.trim().split("\n").length, 3, out);
  assert.doesNotMatch(out, /x =|Traceback/);
});

// what the library does below is netCDF-C 4.10.1's answer to the same calls, made from outside
const CDF = (name: string) => `nccreate('${name}', 'v', 'Dimensions', {'t', Inf}, 'Format', 'classic'), ncwrite('${name}', 'v', [7 8])`;
let classic: Uint8Array | undefined;
const made = () => (classic ??= (() => { let b!: Uint8Array; matlab([CDF("t.nc")], {}, (d) => { b = readFileSync(join(d, "t.nc")); }); return b; })());

test("netCDF: a classic file that is written anew leaves the files beside it alone, and its links and permissions", () => {
  matlab(["ncwriteatt('t.nc', 'v', 'units', 'abc'), ncwriteatt('l.nc', 'v', 'units', 'abc'), ncwriteatt('h1.nc', 'v', 'units', 'abc'), nccreate('l2.nc', 'w', 'Dimensions', {'t'})",
    "disp(ncreadatt('sub/f.nc', 'v', 'units')), disp(ncread('h2.nc', 'v')')", message("nccreate('new.nc', 'v', 'Dimensions', {'x', 2}, 'Format', 'classic', 'ChunkSize', 2)")],
  { "t.nc.sagebrush-new": Buffer.from("keep") }, (d) => {
    assert.equal(readFileSync(join(d, "t.nc.sagebrush-new"), "utf8"), "keep");
    assert.deepEqual(readdirSync(d).sort(), ["h1.nc", "h2.nc", "l.nc", "l2.nc", "new.nc", "sub", "t.nc", "t.nc.sagebrush-new"]);
    assert.deepEqual(readdirSync(join(d, "sub")), ["f.nc"]);
    for (const n of ["l.nc", "l2.nc", "new.nc"]) assert.ok(lstatSync(join(d, n)).isSymbolicLink(), n);
    assert.ok(readFileSync(join(d, "sub/f.nc")).includes("units"));
    assert.equal(statSync(join(d, "sub/f.nc")).mode & 0o777, 0o640);
    assert.equal(statSync(join(d, "h1.nc")).ino, statSync(join(d, "h2.nc")).ino);
    assert.deepEqual(readFileSync(join(d, "h1.nc")), readFileSync(join(d, "t.nc")));
  }, (d) => {
    mkdirSync(join(d, "sub"));
    for (const n of ["t.nc", "sub/f.nc", "h1.nc"]) writeFileSync(join(d, n), made());
    chmodSync(join(d, "sub/f.nc"), 0o640);
    symlinkSync("sub/f.nc", join(d, "l.nc"));
    symlinkSync("l.nc", join(d, "l2.nc"));
    symlinkSync("sub/none.nc", join(d, "new.nc"));
    linkSync(join(d, "h1.nc"), join(d, "h2.nc"));
  });
});

test("netCDF: a file that another took the place of is not touched", () => {
  matlab(["w = netcdf.open('t.nc', 'WRITE'); netcdf.reDef(w), netcdf.putAtt(w, 0, 'units', 'abc'), delete('t.nc'), f = fopen('t.nc', 'w'); fprintf(f, 'mine'); fclose(f);",
    message("netcdf.close(w)")], { "t.nc": made() }, (d) => {
    assert.equal(readFileSync(join(d, "t.nc"), "utf8"), "mine");
    assert.deepEqual(readdirSync(d), ["t.nc"]);
  });
});

test("netCDF: an empty string stays one beside a fill value, and what was never written is the fill value", () => {
  const show = (v: string) => `disp(strjoin("[" + ncread('s.nc', '${v}') + "]", ''))`;
  assert.equal(matlab([
    "nccreate('s.nc', 's', 'Dimensions', {'x', 3}, 'Datatype', 'string', 'Format', 'netcdf4', 'FillValue', \"missing\"), ncwrite('s.nc', 's', [\"\" \"a\"])", show("s"),
    "ncwriteatt('s.nc', 's', 'more', 1)", show("s"), "ncwrite('s.nc', 's', \"\", 3)", show("s"),
    "nccreate('s.nc', 'c', 'Dimensions', {'t', Inf}, 'Datatype', 'string', 'FillValue', \"missing\", 'ChunkSize', 2), ncwrite('s.nc', 'c', \"\", 1), ncwrite('s.nc', 'c', \"b\", 4)", show("c"),
    "nccreate('s.nc', 'd', 'Dimensions', {'x'}, 'Datatype', 'string'), ncwrite('s.nc', 'd', \"b\", 2)", show("d"),
  ]), "[][a][missing]\n[][a][missing]\n[][a][]\n[][missing][missing][b]\n[][b][]\n");
});

test("netCDF-4: a group and a dimension can't share a name, and the format's own names are refused", () => {
  const used = "NetCDF: String match to name in use (NC_ENAMEINUSE)\n";
  assert.equal(matlab([
    "nccreate('g.nc', 'a', 'Dimensions', {'x', 3}, 'Format', 'netcdf4'), ncwrite('g.nc', 'a', [1 2 3])", message("nccreate('g.nc', '/x/b', 'Dimensions', {'y', 3})"),
    "nccreate('g.nc', '/k/x', 'Dimensions', {'y', 3})", message("nccreate('g.nc', 'z', 'Dimensions', {'k', 3})"), "nccreate('g.nc', '/k/x2/b', 'Dimensions', {'x'})",
    "w = netcdf.open('g.nc', 'WRITE');", message("netcdf.renameDim(w, 0, 'k')"), message("netcdf.defGrp(w, 'x')"), "netcdf.putAtt(w, 0, 'ok', 'v')", message("netcdf.renameAtt(w, 0, 'ok', 'CLASS')"), "netcdf.close(w)",
    ...["NAME", "CLASS", "DIMENSION_LIST", "_NCProperties"].map((n) => message(`ncwriteatt('g.nc', 'a', '${n}', 'q')`)), message("ncwriteatt('g.nc', '/', 'NAME', 'q')"),
    "ncwriteatt('g.nc', 'a', 'name', 'q'), disp([ncreadatt('g.nc', 'a', 'name') ncreadatt('g.nc', 'a', 'ok')]), disp(ncread('g.nc', 'a')'), i = ncinfo_('g.nc');",
    "ncwriteatt('t.nc', 'v', 'NAME', 'classic'), disp(ncreadatt('t.nc', 'v', 'NAME'))", message("nccreate('g.nc', '_nc4_non_coord_x')"),
  ].map((l) => l.replace(", i = ncinfo_('g.nc');", "")), { "t.nc": made() }), used.repeat(10) + "qv\n     1     2     3\nclassic\n"
    + "Sagebrush does not write variables whose names begin with '_nc4_non_coord_' to netCDF-4 files, which use it for themselves.\n");
});

test("netCDF: a file open for reading and for writing", () => {
  const busy = (n: string, how: string) => `Could not open file '${n}' for writing: it is open for ${how} already. Close it with netcdf.close first.\n`;
  assert.equal(matlab([
    "r = netcdf.open('t.nc'); w = netcdf.open('./t.nc', 'WRITE'); netcdf.putVar(w, 0, 2, 1, 9), [~, n] = netcdf.inqDim(r, 0); disp(n)",
    "netcdf.sync(w), netcdf.sync(r), [~, n] = netcdf.inqDim(r, 0); disp(n), disp(netcdf.getVar(r, 0)')",
    // the header outgrows its place: the reader keeps what it had until it asks
    "netcdf.reDef(w), netcdf.putAtt(w, 0, 'long', repmat('x', 1, 5000)), netcdf.endDef(w), netcdf.putVar(w, 0, 3, 1, 10), disp(netcdf.getVar(r, 0)'), netcdf.sync(r), disp(netcdf.getVar(r, 0)'), disp(numel(netcdf.getAtt(r, 0, 'long')))",
    message("ncwrite('t.nc', 'v', 1)"), message("netcdf.open('t.nc', 'WRITE')"), message("netcdf.create('t.nc', 'CLOBBER')"), "netcdf.close(w), netcdf.close(r), disp(ncread('t.nc', 'v')')",
    "nccreate('f.nc', 'v', 'Dimensions', {'x', 2, 't', Inf}, 'Format', 'netcdf4', 'DeflateLevel', 5), ncwrite('f.nc', 'v', [1; 2]), w = netcdf.open('f.nc', 'WRITE'); r = netcdf.open('f.nc');",
    "netcdf.putVar(w, 0, [0 1], [2 1], [3 4]), disp(mat2str(netcdf.getVar(r, 0))), netcdf.putVar(w, 0, [0 0], [2 1], [5 6]), disp(mat2str(ncread('f.nc', 'v'))), disp(mat2str(netcdf.getVar(r, 0)))",
    message("h5read('f.nc', '/v')"), "netcdf.close(w)", message("ncwrite('f.nc', 'v', [0; 0])"), "disp(h5read('f.nc', '/v')), netcdf.close(r), f = H5F.open('f.nc');",
    message("ncwrite('f.nc', 'v', [0; 0])"), "disp(mat2str(ncread('f.nc', 'v'))), H5F.close(f), ncwrite('f.nc', 'v', [0; 0]), disp(mat2str(ncread('f.nc', 'v')))",
  ], { "t.nc": made() }),
    "     2\n     3\n     7     8     9\n     7     8     9\n     7     8     9    10\n        5000\n" + busy("t.nc", "writing") + busy("t.nc", "writing") + "Could not create the file 't.nc': it is open. Close it first.\n     7     8     9    10\n"
    + "[1 3;2 4]\n[5 3;6 4]\n[5 3;6 4]\nh5read: the file 'f.nc' is open as a netCDF file: close it with netcdf.close first\n" + busy("f.nc", "reading") + "     5     3\n     6     4\n"
    + "Could not open file 'f.nc' for writing: it is open as an HDF5 file. Close its identifiers first.\n[5 3;6 4]\n[0 3;0 4]\n");
});
