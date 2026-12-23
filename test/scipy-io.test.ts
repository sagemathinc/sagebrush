import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cases = join(__dirname, "..", "..", "test");
const fixtures = join(cases, "fixtures", "scipy-io");
const cli = join(__dirname, "..", "src", "cli.js");

test("scipy.io guide, docstrings, file bytes and errors against SciPy 1.18.1", () => {
  const cwd = mkdtempSync(join(tmpdir(), "scipy-io-"));
  try {
    cpSync(fixtures, cwd, { recursive: true });
    const got = execFileSync(process.execPath, [cli, join(cases, "scipy_io_cases.py")], { cwd, encoding: "utf8" });
    const expected = readFileSync(join(cases, "scipy_io_cases.expected"), "utf8");
    const rows = got.split("\n> ");
    const pins = expected.split("\n> ");
    // scipy#17641. Keep the recording of SciPy intact. mat_dtype=True keeps an
    // imaginary part here, as SciPy itself does for a Level 4 file.
    const dropped = "array([[1.]])\n[('ComplexWarning', 'Casting complex values to real discards the imaginary part')]";
    const at = pins.findIndex((p) => p.includes(dropped));
    assert.notEqual(at, -1);
    pins[at] = pins[at].replace(dropped, () => "array([[1.+2.j]])\n[]");
    assert.equal(rows.length, pins.length);
    for (let i = 0; i < rows.length; ++i) assert.equal(rows[i], pins[i], pins[i].split("\n")[0]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("sparse arrays and unsupported file formats give named refusals", () => {
  const out = execFileSync(process.execPath, [cli, "-c", `
import scipy.io as sio
from io import StringIO
def refusal(feature, fn):
    try:
        fn()
    except NotImplementedError as e:
        assert feature in str(e), str(e)
    else:
        raise AssertionError(feature)

refusal("scipy.sparse", lambda: sio.loadmat("sparse.mat"))
refusal("scipy.sparse", lambda: sio.mmread(StringIO("%%MatrixMarket matrix coordinate real general\\n1 1 1\\n1 1 5\\n"), spmatrix=False))
refusal("mmap", lambda: sio.wavfile.read("stereo.wav", mmap=True))
for name in ("netcdf_file", "FortranFile", "hb_read", "readsav"):
    refusal(name, lambda: getattr(sio, name)("unsupported"))
print("ok")
`], { cwd: fixtures, encoding: "utf8" });
  assert.equal(out, "ok\n");
});

test("only compressed MAT v5 initializes pako", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const entry = require.resolve("pako/lib/deflate");
  const messages: any[] = [];
  const session = notebookSession((m: any) => messages.push(m), { captureStreams: true });
  await session.ready;
  assert.equal(require.cache[entry], undefined);
  let id = 0;
  const run = async (code: string) => {
    await session.handle({ id: ++id, code });
    return messages.filter((m) => m.id === id && m.stream).map((m) => m.text).join("");
  };
  assert.equal(await run("import scipy\nprint(scipy.__name__)"), "scipy\n");
  assert.equal(require.cache[entry], undefined);
  assert.equal(await run(`
from io import BytesIO
import scipy.io as sio, numpy as np
data = {"A": np.arange(4.)}
sio.savemat(BytesIO(), data, format="4", do_compression=True)
sio.savemat(BytesIO(), data)
sio.savemat(BytesIO(), {}, do_compression=True)
print("ok")
`), "ok\n");
  assert.equal(require.cache[entry], undefined);
  // SciPy 1.18.1, excluding only the dated MAT header.
  const got = await run("f = BytesIO()\nsio.savemat(f, data, do_compression=True)\nprint(f.getvalue()[128:].hex())");
  assert.equal(got, "0f00000030000000789ce36360600800623620e680d220c00ae53302310b9866647004d29c40acc0800e3ed843190e108ac30100529102a8\n");
  assert.ok(require.cache[entry]);
});

test("MAT records that require structured dtypes cannot silently change class on resave", () => {
  const out = execFileSync(process.execPath, [cli, "-c", `
import numpy as np
import scipy.io as sio

def record(fn):
    try:
        fn()
    except NotImplementedError as e:
        assert "structured dtypes" in str(e), str(e)
    else:
        raise AssertionError("expected a structured dtype refusal")

for key, shape, kind in sio.whosmat("records.mat"):
    record(lambda: sio.loadmat("records.mat", variable_names=key))
    record(lambda: sio.loadmat("records.mat", variable_names=key, struct_as_record=True))
    assert sio.loadmat("records.mat", variable_names=key, struct_as_record=False)[key].shape == shape
record(lambda: np.array([(1,)], [("a", "i4")]))
record(lambda: np.dtype([("a", "i4")], align=True))
record(lambda: np.zeros(1, {"names": ["a"], "formats": ["i4"]}))
record(lambda: np.zeros(1, "i4,f8"))
# (more formats than names is a valid record in NumPy: the extra formats are ignored)
record(lambda: np.dtype({"names": ["a"], "formats": ["f8", "i4"]}))
# (np.rec and np.recarray are names Sagebrush lacks: the facade's AttributeError, so feature probes still work)
assert not hasattr(np, "rec") and getattr(np, "recarray", None) is None
print("ok")
`], { cwd: fixtures, encoding: "utf8" });
  assert.equal(out, "ok\n");
});

test("MAT v5 cells and structs whose dimensions the file's data cannot hold are refused before allocating", () => {
  const out = execFileSync(process.execPath, [cli, "-c", `
import io, struct, time
import numpy as np
import scipy.io as sio

def saved(obj):
    f = io.BytesIO()
    sio.savemat(f, {"x": obj})
    return bytearray(f.getvalue())

def huge(b):
    # the first variable's dimensions: header (128), miMATRIX tag (8), array flags (16), dimensions tag (8)
    struct.pack_into("<ii", b, 128 + 8 + 16 + 8, 2**31 - 1, 2**31 - 1)
    return io.BytesIO(bytes(b))

# Two records with two fields take exactly four empty miMATRIX tags.
# With one missing, truncation must precede even the record dtype refusal.
def records(n):
    b = saved({"a": 1., "b": 2.})[:192]  # through the field-name table
    struct.pack_into("<ii", b, 160, 1, 2)
    b += struct.pack("<II", 14, 0) * n
    struct.pack_into("<I", b, 132, len(b) - 136)
    return io.BytesIO(bytes(b))

print(sio.loadmat(records(4), struct_as_record=False)["x"].shape)
try:
    sio.loadmat(records(3))
except sio.MatReadError as e:
    print(str(e))

for name, obj in (("cell", np.array([[1.0]], dtype=object)), ("struct", {"a": 1.0})):
    for record in (True, False):
        t = time.time()
        try:
            sio.loadmat(huge(saved(obj)), struct_as_record=record)
            print(name, record, "loaded")
        except sio.MatReadError as e:
            print(name, record, "MatReadError", str(e), time.time() - t < 1)
`], { encoding: "utf8" });
  assert.equal(out, [
    "(1, 2)",
    "Mat file appears to be truncated",
    "cell True MatReadError Mat file appears to be truncated True",
    "cell False MatReadError Mat file appears to be truncated True",
    "struct True MatReadError Mat file appears to be truncated True",
    "struct False MatReadError Mat file appears to be truncated True",
    "",
  ].join("\n"));
});

test("a MAT v5 struct array with no fields and header dimensions larger than the file can describe is refused at once", () => {
  const out = execFileSync(process.execPath, [cli, "-c", `
import io, struct, time
import scipy.io as sio

def element(tag, data):
    return struct.pack("<II", tag, len(data)) + data + b"\\0" * (-len(data) % 8)

def fieldless(rows, cols):
    # miMATRIX: array flags (mxSTRUCT), dimensions, name "x", field name length 32, an empty field-name list
    body = element(6, struct.pack("<II", 2, 0)) + element(5, struct.pack("<ii", rows, cols)) + element(1, b"x")
    body += struct.pack("<HHi", 5, 4, 32) + struct.pack("<II", 1, 0)
    head = b"MATLAB 5.0 MAT-file".ljust(116, b" ") + b"\\0" * 8 + struct.pack("<H", 0x0100) + b"IM"
    return io.BytesIO(head + element(14, body))

# The file is 200 bytes, including its header. Test both sides of 8 * len(file).
for rows, cols in ((1, 5), (1, 1600), (1, 1601), (60000, 60000), (2**31 - 1, 2**31 - 1)):
    for record in (True, False):
        t = time.time()
        try:
            print(rows, cols, record, sio.loadmat(fieldless(rows, cols), struct_as_record=record)["x"].shape)
        except sio.MatReadError as e:
            print(rows, cols, record, "MatReadError", time.time() - t < 1)
`], { encoding: "utf8" });
  assert.equal(out, [
    "1 5 True (1, 5)",
    "1 5 False (1, 5)",
    "1 1600 True (1, 1600)",
    "1 1600 False (1, 1600)",
    "1 1601 True MatReadError True",
    "1 1601 False MatReadError True",
    "60000 60000 True MatReadError True",
    "60000 60000 False MatReadError True",
    "2147483647 2147483647 True MatReadError True",
    "2147483647 2147483647 False MatReadError True",
    "",
  ].join("\n"));
});
