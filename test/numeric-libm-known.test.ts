import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// KNOWN libm-rounding: complex ** complex takes its phase from atan2, sin and cos, whose last bit can differ from
// glibc's in rare inputs: the replay of audit B109 #3 found these 7 rows in 74,831, accepted by ruling as the other
// libm last bits are; the glibc-kernel port (as for log, #2656) would remove them. Pinned, Sagebrush's bits beside
// CPython 3.14.10's, so that any change to them is seen.
const ROWS: [string, string, string][] = [
  // [input, Sagebrush's real.hex() imag.hex(), CPython's]
  ["complex(-2, 1.5) ** (-2+1j)", "-0x1.fdcc2e54b326fp-8 0x1.5bc5eda220aa2p-7", "-0x1.fdcc2e54b326dp-8 0x1.5bc5eda220aa2p-7"],
  ["complex(-2, 1.5) ** (2-1j)", "-0x1.67675c66d3c65p+5 -0x1.ea5af63bbd2cdp+5", "-0x1.67675c66d3c64p+5 -0x1.ea5af63bbd2cdp+5"],
  ["complex(1.5, -1) ** (1+0.5j)", "0x1.2865ed71b52a8p+1 -0x1.661c80d1e6fcep-1", "0x1.2865ed71b52a8p+1 -0x1.661c80d1e6fcfp-1"],
  ["complex(1.5, 1) ** (-1+0.5j)", "0x1.953e48668da88p-2 -0x1.e99e820034dc7p-4", "0x1.953e48668da88p-2 -0x1.e99e820034dc9p-4"],
  ["complex(-2.1, 2.1) ** (-1+0.5j)", "-0x1.959a6ddd00ca9p-6 -0x1.9c519d627a5adp-4", "-0x1.959a6ddd00caap-6 -0x1.9c519d627a5adp-4"],
  ["complex(-2.1, -2.1) ** (1+0.5j)", "-0x1.26e0c12d5683ep+1 -0x1.2bc29f0516f50p+3", "-0x1.26e0c12d5683fp+1 -0x1.2bc29f0516f50p+3"],
  [
    "complex(float.fromhex('0x1.cf4e0e1401c84p+1'), float.fromhex('-0x1.118d57d267344p+0')) ** complex(float.fromhex('-0x1.4759f098b88bcp+1'), float.fromhex('0x1.77fb67b8b9f34p+0'))",
    "-0x1.774aa3712c591p-5 0x1.70ec986871a18p-6",
    "-0x1.774aa3712c58fp-5 0x1.70ec986871a17p-6",
  ],
];

test("KNOWN libm-rounding: complex power's phase, last bits (B109 #3's 7 remaining rows)", () => {
  const src = ROWS.map(([e]) => `z = ${e}\nprint(z.real.hex(), z.imag.hex())`).join("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(got, ROWS.map(([, ours]) => ours));
});
