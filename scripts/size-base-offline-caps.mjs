#!/usr/bin/env node
// node scripts/size-base-offline-caps.mjs HEAD_FILE [BASE_FILE]
//
// The size gate builds the base (and a track's master side) to measure it. That build runs the base's own
// web/build.ts, which refuses an offline catalog over the base's OFFLINE_CAPS (web/offline-inventory.mts). A PR that
// raises a cap the base is already over (a fix-forward for a red master) could then never be measured: the base's
// build throws before it writes the site. The caps are the head's policy, so the base is built under the head's
// OFFLINE_CAPS. The head's own checks job still enforces the head's caps on the head, so nothing is loosened there.
//
// Replaces BASE_FILE's `export const OFFLINE_CAPS = Object.freeze({ ... });` literal with HEAD_FILE's. Does nothing
// (exit 0) when either file or either literal is missing. Prints what it did.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const [head, base = "web/offline-inventory.mts"] = process.argv.slice(2);
const literal = /export const OFFLINE_CAPS = Object\.freeze\(\{[^}]*\}\);/;
if (!head || !existsSync(head) || !existsSync(base)) {
  console.log(`size-base offline caps: ${!head || !existsSync(head) ? "no head file" : "no base file"}; left as is`);
  process.exit(0);
}
const want = readFileSync(head, "utf8").match(literal);
const text = readFileSync(base, "utf8");
if (!want || !literal.test(text)) {
  console.log("size-base offline caps: no OFFLINE_CAPS literal on one side; left as is");
  process.exit(0);
}
const had = text.match(literal)[0];
if (had === want[0]) {
  console.log("size-base offline caps: the base's caps equal the head's");
} else {
  writeFileSync(base, text.replace(literal, () => want[0]));
  console.log(`size-base offline caps: the base is built under the head's caps\n  base: ${had.replace(/\s+/g, " ")}\n  head: ${want[0].replace(/\s+/g, " ")}`);
}
