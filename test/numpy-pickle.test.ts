import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Pickles that can't be read say why (numpy-tests/test_pickle.py compares the ones that can with NumPy itself): what
// NumPy 2.5.1 wrote of kinds of array that aren't here, and what an earlier Sagebrush wrote of an array or a dtype,
// which was the name of its class and none of its values.
const CLI = __dirname + "/../src/cli.js";
const run = (code: string) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" }).trim().split("\n");

test("a pickle of what isn't here yet, or of no values, is refused in words", () => {
  const rows: [string, string, RegExp][] = [
    ["S", "gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwGFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAFMycQyJiIdxDVJxDihLA1gBAAAAfHEPTk5OSwJLAUsAdHEQYoloA1gCAAAAYWJxEWgFhnESUnETdHEUYi4=", /^NotImplementedError.*bytes arrays/],
    ["M", "gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwGFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAE04cQyJiIdxDVJxDihLBFgBAAAAPHEPTk5OSv////9K/////0sATihoA1gBAAAARHEQaAWGcRFScRJLAUsBSwF0cROGcRR0cRViiWgDWAgAAABWRwAAAAAAAHEWaAWGcRdScRh0cRliLg==", /^NotImplementedError.*datetime64/],
    ["rec", "gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwGFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAFY0cQyJiIdxDVJxDihLA1gBAAAAfHEPTlgBAAAAYXEQhXERfXESaBBoC1gCAAAAaTRxE4mIh3EUUnEVKEsDWAEAAAA8cRZOTk5K/////0r/////SwB0cRdiSwCGcRhzSwRLAUsQdHEZYoloA1gEAAAAAAAAAHEaaAWGcRtScRx0cR1iLg==", /^NotImplementedError.*(void|structured)/],
    ["ma", "gAJjbnVtcHkubWEuY29yZQpfbWFyZWNvbnN0cnVjdApxAChjbnVtcHkubWEKTWFza2VkQXJyYXkKcQFjbnVtcHkKbmRhcnJheQpxAksAhXEDWAEAAABicQR0cQVScQYoSwFLAoVxB2NudW1weQpkdHlwZQpxCFgCAAAAaThxCYmIh3EKUnELKEsDWAEAAAA8cQxOTk5K/////0r/////SwB0cQ1iiWNfY29kZWNzCmVuY29kZQpxDlgQAAAAAQAAAAAAAAACAAAAAAAAAHEPWAYAAABsYXRpbjFxEIZxEVJxEmgOWAIAAAAAAXETaBCGcRRScRVOdHEWYi4=", /^ModuleNotFoundError: this pickle needs numpy.ma.core._mareconstruct, which is not in Sagebrush yet/],
    ["e", "gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwGFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAGYycQyJiIdxDVJxDihLA1gBAAAAPHEPTk5OSv////9K/////0sAdHEQYoloA1gCAAAAAD5xEWgFhnESUnETdHEUYi4=", /^NotImplementedError.*float16/],
    ["i8", "gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwKFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAGk4cQyJiIdxDVJxDihLA1gBAAAAPHEPTk5OSv////9K/////0sAdHEQYoloA1gYAAAAAQAAAAAAAEDDu8O/w7/Dv8O/w7/Dv8O/cRFoBYZxElJxE3RxFGIu", /^NotImplementedError: u?int64 values beyond 2\*\*53/],
    ["u8", "gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwGFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAHU4cQyJiIdxDVJxDihLA1gBAAAAPHEPTk5OSv////9K/////0sAdHEQYoloA1gQAAAAw7/Dv8O/w7/Dv8O/w7/Dv3ERaAWGcRJScRN0cRRiLg==", /^NotImplementedError: u?int64 values beyond 2\*\*53/],
    ["metadata i4 4", "gASVoQAAAAAAAACMFm51bXB5Ll9jb3JlLm11bHRpYXJyYXmUjAxfcmVjb25zdHJ1Y3SUk5SMBW51bXB5lIwHbmRhcnJheZSTlEsAhZRDAWKUh5RSlChLAUsChZRoA4wFZHR5cGWUk5SMAmk0lImIh5RSlChLBIwBPJROTk5K/////0r/////SwB9lIwFdW5pdHOUjAJrZ5RzdJRiiUMIAgAAAAMAAACUdJRiLg==", /^NotImplementedError: this pickle's dtype has metadata, \{'units': 'kg'\}, which is not in Sagebrush yet/],
    ["metadata >f8 4", "gASVqQAAAAAAAACMFm51bXB5Ll9jb3JlLm11bHRpYXJyYXmUjAxfcmVjb25zdHJ1Y3SUk5SMBW51bXB5lIwHbmRhcnJheZSTlEsAhZRDAWKUh5RSlChLAUsChZRoA4wFZHR5cGWUk5SMAmY4lImIh5RSlChLBIwBPpROTk5K/////0r/////SwB9lIwFdW5pdHOUjAJrZ5RzdJRiiUMQQAAAAAAAAABACAAAAAAAAJR0lGIu", /^NotImplementedError: this pickle's dtype has metadata, \{'units': 'kg'\}, which is not in Sagebrush yet/],
    ["metadata U3 4", "gASVqwAAAAAAAACMFm51bXB5Ll9jb3JlLm11bHRpYXJyYXmUjAxfcmVjb25zdHJ1Y3SUk5SMBW51bXB5lIwHbmRhcnJheZSTlEsAhZRDAWKUh5RSlChLAUsChZRoA4wFZHR5cGWUk5SMAlUzlImIh5RSlChLBIwBPJROTk5LDEsESwh9lIwFdW5pdHOUjAJrZ5RzdJRiiUMYYQAAAAAAAAAAAAAAYgAAAGMAAAAAAAAAlHSUYi4=", /^NotImplementedError: this pickle's dtype has metadata, \{'units': 'kg'\}, which is not in Sagebrush yet/],
    ["metadata i4 5", "gAWVjAAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWCAAAAAAAAAACAAAAAwAAAJSMBW51bXB5lIwFZHR5cGWUk5SMAmk0lImIh5RSlChLBIwBPJROTk5K/////0r/////SwB9lIwFdW5pdHOUjAJrZ5RzdJRiSwKFlIwBQ5R0lFKULg==", /^NotImplementedError: this pickle's dtype has metadata, \{'units': 'kg'\}, which is not in Sagebrush yet/],
    ["metadata >f8 5", "gAWVlAAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWEAAAAAAAAABAAAAAAAAAAEAIAAAAAAAAlIwFbnVtcHmUjAVkdHlwZZSTlIwCZjiUiYiHlFKUKEsEjAE+lE5OTkr/////Sv////9LAH2UjAV1bml0c5SMAmtnlHN0lGJLAoWUjAFDlHSUUpQu", /^NotImplementedError: this pickle's dtype has metadata, \{'units': 'kg'\}, which is not in Sagebrush yet/],
    ["metadata U3 5", "gAWVlgAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWGAAAAAAAAABhAAAAAAAAAAAAAABiAAAAYwAAAAAAAACUjAVudW1weZSMBWR0eXBllJOUjAJVM5SJiIeUUpQoSwSMATyUTk5OSwxLBEsIfZSMBXVuaXRzlIwCa2eUc3SUYksChZSMAUOUdJRSlC4=", /^NotImplementedError: this pickle's dtype has metadata, \{'units': 'kg'\}, which is not in Sagebrush yet/],
    ["our old array", "gAJjbnVtcHkKbmRhcnJheQpxACmBcQEu", /^UnpicklingError: .*array.s class: its values aren.t in it/],
    ["our old dtype", "gAJjbnVtcHkuZHR5cGVzCkZsb2F0NjREVHlwZQpxACmBcQEu", /^UnpicklingError: .*dtype.s class/],
  ];
  const got = run([
    "import base64, pickle",
    `for b in ${JSON.stringify(rows.map((r) => r[1]))}:`,
    "    try: print('read', repr(pickle.loads(base64.b64decode(b))))",
    "    except Exception as e: print(f'{type(e).__name__}: {e}'.replace('\\n', ' '))",
  ].join("\n"));
  assert.equal(got.length, rows.length);
  for (const [i, [name, , words]] of rows.entries()) assert.match(got[i], words, name);
});

// (NumPy gives back a plain np.float64 here, its class and unit lost without a word)
test("an instance of a class made from np.float64 comes back whole", () => {
  assert.deepEqual(run([
    "import copy, pickle, numpy as np",
    "class Metres(np.float64): pass",
    "x = Metres(2.5); x.unit = 'm'",
    "for y in [pickle.loads(pickle.dumps(x, p)) for p in range(6)] + [copy.copy(x), copy.deepcopy(x)]: print(type(y).__name__, float(y), y.unit)",
  ].join("\n")), Array(8).fill("Metres 2.5 m"));
});

// (NumPy has opened the file by then: what was in it is gone)
test("an object that can't be pickled leaves an older .npz as it was", () => {
  assert.deepEqual(run([
    "import tempfile, numpy as np",
    "with tempfile.TemporaryDirectory() as t:",
    "    np.savez(t + '/o.npz', a=np.arange(3))",
    "    try: np.savez(t + '/o.npz', a=np.zeros(2), o=np.array([lambda: 1], dtype=object))",
    "    except Exception as e: print('refused')",
    "    print(np.load(t + '/o.npz')['a'])",
  ].join("\n")), ["refused", "[0 1 2]"]);
});
