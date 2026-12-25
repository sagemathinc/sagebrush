// ci: web-sync.10 order=15 test
// node --test web/cloud/sync/test-reservations.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { buildEntry } from "./test-harness.mjs";

test("account.ts has no duplicate module bindings", () => {
  // A name both imported and declared at the top level is a SyntaxError in standard ESM, though a bundler can
  // quietly keep only one of them (that is how checkpoint holds ran on the upload window). Read the source as written.
  const source = readFileSync(new URL("./account.ts", import.meta.url), "utf8");
  const imported = new Set();
  for (const [, what] of source.matchAll(/^import\s+(?!type\b)([\s\S]*?)\s+from\s+["'][^"']+["'];?$/gm)) {
    const named = what.match(/\{([\s\S]*)\}/)?.[1] ?? "";
    for (const part of named.split(",").map((x) => x.trim()).filter(Boolean)) {
      if (/^type\s/.test(part)) continue;
      imported.add(part.split(/\s+as\s+/).pop().trim());
    }
    const dflt = what.replace(/\{[\s\S]*\}/, "").replace(/,/g, " ").trim().split(/\s+/)[0];
    if (dflt && dflt !== "*") imported.add(dflt);
  }
  assert.ok(imported.has("MAX_CK_HOLDS"), "the import scan found checkpoint.ts's imports");
  const declared = [...source.matchAll(/^(?:export\s+)?(?:const|let|var|class|(?:async\s+)?function\*?)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  assert.deepEqual(declared.filter((name) => imported.has(name)), [], "names both imported and declared at the top level");
});

test("deployed checkpoint and upload reservation windows (r9 §6.4, §5.4)", async (t) => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "cloudflare:workers") return { shortCircuit: true, url: "data:text/javascript,export class DurableObject {}" };
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const { SyncAccount } = await import("data:text/javascript;base64," + Buffer.from(buildEntry("account.ts")).toString("base64"));

  // A new upload with room in the account. Run the bundled deadline calculations with test mode off.
  const now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  const noop = () => {};
  const account = Object.assign(Object.create(SyncAccount.prototype), {
    env: {}, ctx: { storage: { transactionSync: (f) => f() } }, sql: { exec: noop },
    exists: () => true, encrypted: () => false, bound: noop, held: noop, admit: noop, room: noop,
    limits: () => ({ sync: { enabled: true }, max_file_bytes: 100 }), fits: () => true,
    one: () => ({ n: 0 }), get: () => "a".repeat(64), addUsed: noop, wakeBy: noop,
  });
  const hash = "b".repeat(64);
  const upload = await account.reserve({ account: "a", sha256: hash, ct_sha256: hash, size: 1 });
  assert.ok(upload.ok, JSON.stringify(upload.error));
  assert.deepEqual({ checkpoint: account.reserveMs(), upload: upload.ok.expires - now }, { checkpoint: 60_000, upload: 3600_000 });
});
