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
