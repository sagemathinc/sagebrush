// ci: checks.3 order=16
// The census of SignerGate's bindings (signer-session-gate-d1.md §7 G1): the site's SignerGate entrypoint grants
// nothing by itself, but a call to it is how the signer origin reaches the site, so in this repository exactly one
// configuration binds it, web/cloud/keys/cloudflare.config.ts, as the keys Worker's SITE service binding. Every
// tracked file is read: one that names SignerGate as a binding's target (an exportName or entrypoint, in a config's
// TypeScript, a wrangler file's TOML or JSON, or anything else), or a Cloudflare config or wrangler file that names
// SignerGate at all, other than that one, fails here, named. The tests' own Miniflare harnesses (web/**/test-*.mjs, and
// the share harness they import) bind it to test it and are listed by path, so a new one is a reviewed change here too.
// And the census itself, on fixtures.
//
//   node scripts/test-signer-gate-census.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SELF = "scripts/test-signer-gate-census.mjs";
/** The one configuration that may bind SignerGate, and the binding it must have, exactly. */
const BINDER = "web/cloud/keys/cloudflare.config.ts";
const BINDING = 'SITE: bindings.worker({ worker: dev ? "sagebrush-site-dev" : "sagebrush-site", exportName: "SignerGate" }),';
/** The test harnesses that bind it in Miniflare, to test it (never deployed). */
const TEST_BINDERS = ["web/cloud/share/signer-harness.mjs", "web/cloud/keys/test-keys.mjs"];
// (SignerGate as a binding's target, however the key is written: exportName or entrypoint, quoted or not, : or =)
const TARGET = /["']?(?:exportName|export_name|entrypoint)["']?\s*[:=]\s*["'`]SignerGate["'`]/;
const CONFIG = /(^|\/)(cloudflare\.config\.[cm]?[jt]s|wrangler\.(toml|json|jsonc))$/;

let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};

/** `text` without its whole-line comments (// and #). */
const uncommented = (text) => text.split("\n").filter((l) => !/^\s*(\/\/|#)/.test(l)).join("\n");

/** The files that bind SignerGate other than BINDER (and the listed test harnesses), with why; and whether BINDER binds it as it must. */
export function census(files) {
  const bad = [];
  let binder = null;
  for (const { path, text } of files) {
    if (path === SELF) continue;
    if (path === BINDER) {
      binder = text;
      continue;
    }
    if (TEST_BINDERS.includes(path)) continue;
    if (TARGET.test(text)) bad.push(`${path}: binds SignerGate`);
    // (a config may say why in a comment; in its code, the name alone is a binding by another spelling)
    else if (CONFIG.test(path) && uncommented(text).includes("SignerGate")) bad.push(`${path}: a Cloudflare config naming SignerGate`);
  }
  // (the binding once, and SignerGate named nowhere else in it but in comments)
  const code = binder === null ? "" : uncommented(binder.split(BINDING).join(""));
  const binderOk = binder !== null && binder.split(BINDING).length === 2 && !code.includes("SignerGate");
  return { bad, binderOk };
}

// ---- the census itself, on fixtures
{
  const keys = { path: BINDER, text: `// (SignerGate's binding)\nexport default {\n        ${BINDING}\n};\n` };
  ok(census([keys]).binderOk && census([keys]).bad.length === 0, "fixture: the keys config alone binds it: clean");
  ok(!census([]).binderOk, "fixture: no keys config: its binding is missing");
  ok(!census([{ path: BINDER, text: "export default {};" }]).binderOk, "fixture: a keys config without the binding: missing");
  ok(!census([{ path: BINDER, text: `${BINDING}\n${BINDING}\n` }]).binderOk, "fixture: the binding twice in the keys config: refused");
  ok(!census([{ path: BINDER, text: `${BINDING}\nOTHER: bindings.worker({ worker: "x", exportName: "SignerGate" }),\n` }]).binderOk, "fixture: a second SignerGate binding in the keys config: refused");
  for (const [what, f] of [
    ["another config's TypeScript binding", { path: "web/cloud/files/cloudflare.config.ts", text: 'X: bindings.worker({ worker: "sagebrush-site", exportName: "SignerGate" })' }],
    ["another config naming it by a constant", { path: "web/cloud/support/cloudflare.config.ts", text: 'const E = "SignerGate";\nX: bindings.worker({ worker: "sagebrush-site", exportName: E })' }],
    ["a wrangler.toml service binding", { path: "web/x/wrangler.toml", text: '[[services]]\nbinding = "SITE"\nservice = "sagebrush-site"\nentrypoint = "SignerGate"\n' }],
    ["a wrangler.jsonc service binding", { path: "web/x/wrangler.jsonc", text: '{ "services": [{ "binding": "SITE", "service": "sagebrush-site", "entrypoint": "SignerGate" }] }' }],
    ["a script outside the configs", { path: "web/cloud/other/worker.ts", text: "env.X = { exportName: 'SignerGate' };" }],
  ]) ok(census([keys, f]).bad.length === 1, `fixture: ${what}: found`);
  ok(census([keys, { path: "web/cloud/site/src/index.ts", text: 'export { SignerGate } from "../../keys/signer-gate.ts";' }]).bad.length === 0, "fixture: exporting it (the site's entries) is not binding it");
  ok(census([keys, { path: "web/cloud/site/cloudflare.config.ts", text: "// (SignerGate serves the signer origin)\nSIGNER_ORIGIN: bindings.text(x)," }]).bad.length === 0, "fixture: a config's comment naming it is not binding it");
}

// ---- the repository
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
const files = [];
for (const path of tracked) {
  if (!/\.(m?[jt]s|c[jt]s|tsx|jsx|toml|jsonc?|ya?ml)$/.test(path)) continue;
  let text;
  try { text = readFileSync(join(root, path), "utf8"); } catch { continue; }
  if (text.includes("SignerGate")) files.push({ path, text });
}
const r = census(files);
for (const b of r.bad) console.log("  ", b);
ok(r.bad.length === 0, `only ${BINDER} binds SignerGate (and the listed test harnesses)`);
ok(r.binderOk, `${BINDER} binds it exactly once, as: ${BINDING}`);
for (const t of TEST_BINDERS) ok(files.some((f) => f.path === t && TARGET.test(f.text)), `the listed test harness ${t} still binds it (else drop it from the list)`);
// (and the site exports it from both entries, so the binding has its target in either mode)
for (const e of ["web/cloud/site/src/prod.ts", "web/cloud/site/src/dev.ts"]) ok(/\nexport \{ SignerGate \} from "\.\/index\.ts";\n/.test(readFileSync(join(root, e), "utf8")), `${e} exports SignerGate`);
ok(/\nexport \{ SignerGate \} from "\.\.\/\.\.\/keys\/signer-gate\.ts";\n/.test(readFileSync(join(root, "web/cloud/site/src/index.ts"), "utf8")), "web/cloud/site/src/index.ts exports SignerGate (web/cloud/keys/signer-gate.ts)");

console.log(`${count - failures}/${count} SignerGate census checks passed`);
process.exit(failures ? 1 : 0);
