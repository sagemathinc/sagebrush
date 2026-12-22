import test from "node:test";
import assert from "node:assert/strict";
import { node, numeric } from "./conformance-numeric-run";

test("scipy long corpus: CI must pass the full-tier selection", () => {
  if (process.env.CI === "true") {
    assert.ok(["true", "false"].includes(process.env.SAGEBRUSH_FULL_TIER ?? ""),
      "CI must set SAGEBRUSH_FULL_TIER from needs.changes.outputs.full");
  }
});

test("scipy long corpus expected-pass ratchet", {
  skip: process.env.SAGEBRUSH_FULL_TIER !== "true",
  timeout: 300_000,
}, t => {
  t.diagnostic(node([numeric, "scipy-long"]).split("\n").at(-1)!);
});
