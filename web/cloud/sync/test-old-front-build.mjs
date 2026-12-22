// ci: none (test-floor-old-front.mjs runs it, with OLD_FRONT)
// The old front's page bundle for cloud's floor runner (force-reload cloud PR A2, design r2 §1): built from OLD_FRONT, a
// clean checkout of 98a9f74fb, and proved file by file before any browser starts, as core's runner proves it
// (web/workspace/test-sync-client-ref.mjs, oldFront/buildOldFront: the same rules, here under Bun, which the Node runner
// can't call).  Prints the provenance as JSON; a refusal is exit 1 with its reason.
//   bun web/cloud/sync/test-old-front-build.mjs <old-front-dir> <outdir> [pr-head]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";

const J = JSON.stringify;
const OLD_SHA = "98a9f74fb90c8283ffa9054f4f77133921ba1b83";
const [dir, outdir, mode] = process.argv.slice(2);
const SENSITIVITY = mode === "pr-head" ? "pr-head" : null;
const bounded = (p, what, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`no answer within ${ms} ms: ${what}`)), ms); })]).finally(() => clearTimeout(t)); };

/**
 * CASES=floors: the old front's page bundle, built from `dir` and proved to be 98a9f74fb's (plan p0-harness r2 §2),
 * or a throw before any browser starts.  (1) HEAD is OLD_SHA (in the pr-head mode, P0-0 reports it instead); (2) the
 * checkout is clean, and its web/ made read-only before the build; (3) every input of the bundle, by its resolved path:
 * the one harness entry (exactly the re-exports below), a product file of the checkout whose bytes equal
 * `git show <pin>:<path>`, a dependency under <dir>/node_modules's resolved directory (listed with its sha256), or a
 * `node:` builtin the browser target polyfills (Bun's own; listed);
 * anything else, a product file of another tree reached through a link included, is escaped and refused; and the old
 * protocol.ts must be among the inputs; (4) the bundle's sha256, which the page's own load must match (P0-0).
 */
function oldFront(dir, outdir) {
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", maxBuffer: 64 << 20 });
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  const head = git("rev-parse", "HEAD").trim();
  if (SENSITIVITY === null && head !== OLD_SHA) throw new Error(`OLD_FRONT is at ${head}, not ${OLD_SHA}`);
  const dirty = git("status", "--porcelain", "--untracked-files=all");
  if (dirty !== "") throw new Error(`OLD_FRONT isn't clean: ${dirty.split("\n").slice(0, 5).join("; ")}`);
  execFileSync("chmod", ["-R", "a-w", join(dir, "web")]);
  const root = realpathSync(dir), web = root + "/web/";
  const nm = existsSync(join(dir, "node_modules")) ? realpathSync(join(dir, "node_modules")) + "/" : null;
  const entryPath = join(outdir, "p0-entry.ts");
  // (the old workspace, its refusalOf (P0-0), and its document sync as its own test bundles it (test-doc-sync.mjs):
  // the notebook journal, its history, DocSync, and the journal's rows, for P0-c's real durable path)
  const entry = [
    `export * from ${J(web + "workspace/index.ts")};`,
    `export { refusalOf } from ${J(web + "sync-protocol/protocol.ts")};`,
    `export * as N from ${J(web + "notebook/journal.js")};`,
    `export * as H from ${J(web + "notebook/history.js")};`,
    `export * as DS from ${J(web + "workspace/doc-sync.ts")};`,
    `export * as JR from ${J(web + "notebook/journal-rows.js")};`,
  ].join("\n") + "\n";
  writeFileSync(entryPath, entry);
  return { head, root, nm, entryPath, entry, sha, git };
}
async function buildOldFront(dir, outdir) {
  const o = oldFront(dir, outdir);
  const b = await bounded(Bun.build({ entrypoints: [o.entryPath], outdir, naming: "ws.js", target: "browser", format: "esm", metafile: true }), "the old front's bundle", 120_000);
  if (!b.success) throw new Error("the old front's bundle: " + b.logs.map(String).join("\n"));
  const inputs = [];
  for (const key of Object.keys(b.metafile.inputs)) {
    // (a Node builtin the browser target polyfills, such as node:events: Bun's own, never a file of any tree; listed)
    if (/^node:[a-z_/]+$/.test(key)) { inputs.push({ path: key, class: "builtin", sha256: null }); continue; }
    const abs = resolve(process.cwd(), key);
    if (!existsSync(abs)) throw new Error(`the old front's bundle has an input that isn't a file: ${key}`);
    const real = realpathSync(abs), bytes = readFileSync(real);
    if (real === realpathSync(o.entryPath)) {
      if (bytes.toString() !== o.entry) throw new Error("the harness entry isn't exactly its re-exports");
      inputs.push({ path: "(entry)", class: "entry", sha256: o.sha(bytes) });
    } else if (real.startsWith(o.root + "/") && !(o.nm && real.startsWith(o.nm)) && !real.startsWith(o.root + "/node_modules/")) {
      const rel = real.slice(o.root.length + 1);
      let want = null;
      try { want = execFileSync("git", ["-C", dir, "show", `${o.head}:${rel}`], { maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] }); } catch {}
      if (want === null) throw new Error(`the old front's ${rel} isn't a file of ${o.head}`);
      if (!want.equals(bytes)) throw new Error(`the old front's ${rel} isn't the bytes of ${o.head}`);
      inputs.push({ path: rel, class: "product", sha256: o.sha(bytes) });
    } else if (o.nm && real.startsWith(o.nm)) inputs.push({ path: real.slice(o.nm.length), class: "dependency", sha256: o.sha(bytes) });
    else throw new Error(`the old front's bundle reaches outside it (escaped): ${real}`);
  }
  if (!inputs.some((i) => i.path === "web/sync-protocol/protocol.ts")) throw new Error("the old front's bundle has no web/sync-protocol/protocol.ts of its own");
  const bundle = o.sha(readFileSync(join(outdir, "ws.js")));
  return { head: o.head, bundle, inputs };
}


try {
  const prov = await buildOldFront(dir, outdir);
  console.log(J(prov));
} catch (e) {
  console.error(`REFUSED: ${e?.message ?? e}`);
  process.exit(1);
}
