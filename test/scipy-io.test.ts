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
    assert.equal(rows.length, pins.length);
    for (let i = 0; i < rows.length; ++i) assert.equal(rows[i], pins[i], pins[i].split("\n")[0]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("record structs, sparse arrays and unsupported file formats give named refusals", () => {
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

for squeeze in (False, True):
    refusal("structured dtypes", lambda: sio.loadmat("octave_struct.mat", squeeze_me=squeeze))
refusal("structured dtypes", lambda: sio.loadmat("teststruct.mat", struct_as_record=True))
refusal("scipy.sparse", lambda: sio.loadmat("sparse.mat"))
refusal("scipy.sparse", lambda: sio.mmread(StringIO("%%MatrixMarket matrix coordinate real general\\n1 1 1\\n1 1 5\\n"), spmatrix=False))
refusal("mmap", lambda: sio.wavfile.read("stereo.wav", mmap=True))
for name in ("netcdf_file", "FortranFile", "hb_read", "readsav"):
    refusal(name, lambda: getattr(sio, name)("unsupported"))
print("ok")
`], { cwd: fixtures, encoding: "utf8" });
  assert.equal(out, "ok\n");
});
