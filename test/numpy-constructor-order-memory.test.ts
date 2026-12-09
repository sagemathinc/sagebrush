import test from "node:test";
import assert from "node:assert/strict";

// np.zeros, ones, empty and full in Fortran order make one data buffer, as NumPy's do (#6829's review: full made
// the C array and then its F copy, twice the memory). A spy adds up the bytes of every typed buffer the runtime
// allocates (each typed-array class replaced, in this process, before the runtime loads; views of an existing
// buffer are not counted), around each 100 x 100 float64 constructor: 80,000 bytes of data, and at most a little
// more for the scalars and the shape. A fill that broadcasts too (round 2: full made its F copy of the C array).
const counter = { bytes: 0 };
for (const name of ["Float64Array", "Float32Array", "Int8Array", "Int16Array", "Int32Array", "Uint8Array", "Uint16Array", "Uint32Array", "BigInt64Array", "BigUint64Array"]) {
  const Base = (globalThis as any)[name];
  const Counted = class extends Base {
    constructor(...args: any[]) {
      super(...args);
      const a = args[0];
      if (!(a instanceof ArrayBuffer) && !(typeof SharedArrayBuffer !== "undefined" && a instanceof SharedArrayBuffer)) counter.bytes += (this as any).byteLength;
    }
  };
  Object.defineProperty(Counted, "name", { value: name });
  (globalThis as any)[name] = Counted;
}

test("np.zeros, ones, empty and full with order='F' allocate one data buffer", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 0;
  const run = async (code: string) => {
    const n = ++id;
    await s.handle({ id: n, code });
    return msgs.filter((m) => m.id === n && (m.stream || m.error)).map((m) => m.text ?? JSON.stringify(m)).join("");
  };
  await run("import numpy as np\nnp.full((3, 3), 7.0, order='F'); np.zeros((3, 3), order='F')\nv = np.arange(100.0)\nnp.full((3, 100), v, order='F')");
  for (const call of ["np.zeros((100, 100), order='F')", "np.ones((100, 100), order='F')", "np.empty((100, 100), order='F')",
    "np.full((100, 100), 7.0, order='F')", "np.full((100, 100), 7.0)", "np.full((100, 100), v, order='F')",
    "np.full((100, 100), v)"]) {
    await run(`A = None`);
    const before = counter.bytes;
    await run(`A = ${call}`);
    const made = counter.bytes - before;
    assert.equal(await run("print(A.flags.f_contiguous or A.flags.c_contiguous, A.flags.owndata, A.nbytes)"), "True True 80000\n", call);
    assert.ok(made >= 80_000 && made < 100_000, `${call}: ${made} bytes allocated`);
  }
});
