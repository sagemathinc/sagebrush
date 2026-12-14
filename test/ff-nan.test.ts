import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// GF(p) and Z/nZ: a NaN float or RDF element (bare, symbolic, in a matrix or a polynomial) is int()'s ValueError,
// as Sage's integer conversion gives it; it was a TypeError (issue #5390). See test/ff_nan_cases.sage.
const TEST = __dirname + "/../../test/";
test("GF(p) and Z/nZ refuse a float or RDF NaN with ValueError, an RR NaN and infinities with TypeError", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "ff_nan_cases.sage"], { encoding: "utf8", timeout: 120000 });
  const V = "ValueError: cannot convert float NaN to integer";
  const F7 = "an element of Finite Field of size 7";
  assert.deepEqual(out.trim().split("\n"), [
    `GF(7)(SR(RDF('NaN'))) !! ${V}`,
    `GF(7)(RDF('NaN')) !! ${V}`,
    `GF(7)(float('nan')) !! ${V}`,
    `GF(7)(-float('nan')) !! ${V}`,
    `GF(2)(RDF('NaN')) !! ${V}`,
    `Integers(8)(SR(RDF('NaN'))) !! ${V}`,
    `Integers(8)(float('nan')) !! ${V}`,
    `Mod(float('nan'), 7) !! ${V}`,
    `matrix(GF(7), [[float('nan')]]) !! ${V}`,
    `GF(7)['x']([RDF('NaN')]) !! ${V}`,
    `GF(7)(RR('NaN')) !! TypeError: unable to convert NaN to ${F7}`,
    `GF(7)(SR(RR('NaN'))) !! TypeError: unable to convert NaN to ${F7}`,
    `GF(7)(RealField(100)('NaN')) !! TypeError: unable to convert NaN to ${F7}`,
    `GF(7)(float('inf')) !! TypeError: unable to convert inf to ${F7}`,
    `GF(7)(SR(RDF('-inf'))) !! TypeError: unable to convert -infinity to ${F7}`,
    "GF(7)(RDF(3)) -> 3",
    "GF(7)(SR(RDF(3))) -> 3",
    "GF(7)(float(2.5)) !! TypeError: cannot convert non-integral float to integer",
    "GF(7)(RefusingFloat(3.0)) !! ValueError: integer conversion unavailable",
    `GF(7)(RealNumber('nan')) !! ${V}`,
    `GF(7)(np.float32('nan')) !! TypeError: unable to convert np.float32(nan) to ${F7}`,
    "Integers(8)(np.float32('nan')) !! TypeError: unable to convert np.float32(nan) to an element of Ring of integers modulo 8",
    `GF(7)(np.float64('nan')) !! ${V}`,
    "GF(7)(np.float32(3)) -> 3",
    `GF(7)(Float32Subclass('nan')) !! TypeError: unable to convert np.float32(nan) to ${F7}`,
    "GF(2)(Float32Subclass('nan')) !! TypeError: unable to convert np.float32(nan) to an element of Finite Field of size 2",
    "Integers(8)(Float32Subclass('nan')) !! TypeError: unable to convert np.float32(nan) to an element of Ring of integers modulo 8",
  ]);
});
