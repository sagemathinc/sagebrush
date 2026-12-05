// The release a build serves (plan force-reload r7.2 §1; cloud PR A census r3 §5, a reviewer's construction): every
// step fails closed, and build-release.sh calls each.
//   derive(repoDir, commit)               -> n: the commit's release, from master's first-parent line (below)
//   registry(repoDir, commit, frozenText, { floor })
//                                         -> the registry a build of commit bundles (the Worker's only, never client JS):
//                                            the frozen list (n1..n63, as committed), then {n, core} for every
//                                            first-parent commit from the anchor to commit, so every release a deploy
//                                            ever served stays registered (the sync server refuses an unregistered one,
//                                            protocol.ts releaseRefusal); pruned below the compat floor C (floor), which
//                                            the server refuses anyway, keeping C..commit, and refused if commit's own n
//                                            is below C
//   append(buildIdText, n, core)          -> the text with the fixed RELEASE line appended: exactly one BUILD and no
//                                            RELEASE before it
//   verify(buildIdText, n, core)          -> exactly one RELEASE, exactly the fixed line for {n, core}
//   node web/cloud/deploy/release-id.mjs derive <repo> <commit>      (prints n)
//   node web/cloud/deploy/release-id.mjs registry <repo> <commit> <web/cloud/sync/releases.json> <floor C>   (rewrites it)
//   node web/cloud/deploy/release-id.mjs append <web/cloud/site/src/build-id.ts> <n> <commit>
//   node web/cloud/deploy/release-id.mjs verify <web/cloud/site/src/build-id.ts> <n> <commit>
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const SHA = /^[0-9a-f]{40}$/;
const fail = (why) => { throw new Error(why); };
export const releaseLine = (n, core) => `export const RELEASE = {"n":${n},"core":"${core}"};`;

// The release n of a sagebrush commit M (since the cloud moved into sagebrush, Nov 30 2026): the frozen registry
// (web/cloud/sync/releases.json) ends at n63, the last cloud release; from ANCHOR, master's first commit with the hosted
// service in it, n(M) = ANCHOR_N + the number of commits on master's first-parent line in ANCHOR..M, so n(ANCHOR) = 64
// and each later master commit one more.  master moves only through the merge queue and is never rewritten (its
// ruleset), so n is strictly increasing along it and the same for DEV and PROD.  Every step fails closed: a shallow
// clone (which would miscount), M not a commit, ANCHOR not on M's first-parent line.
export const ANCHOR = "e27cb7314b7eb10f225c9402b6be5d572aa5c0b1";
export const ANCHOR_N = 64;
export function derive(dir, m, { anchor = ANCHOR, anchorN = ANCHOR_N } = {}) {
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
  if (!SHA.test(m ?? "")) fail(`not a commit: ${JSON.stringify(m)}`);
  if (git("rev-parse", "--is-shallow-repository") !== "false") fail("the clone is shallow: its first-parent count would be wrong (fetch with depth 0)");
  try { git("cat-file", "-e", `${m}^{commit}`); } catch { fail(`${m} isn't in the clone`); }
  const line = git("rev-list", "--first-parent", m).split("\n");
  const at = line.indexOf(anchor);
  if (at < 0) fail(`${anchor.slice(0, 12)} isn't on ${m.slice(0, 12)}'s first-parent line: not a master commit after the move`);
  return anchorN + at;
}

// (the frozen registry: the cloud repository's releases, ending at the last one, n63; its sha256 as committed)
export const FROZEN_SHA256 = "58646fde50b66c79055821b2f8a846d6cc6573292b0fa4ea1248b43ef6e72031";
export function registry(dir, m, frozenText, { floor, anchor = ANCHOR, anchorN = ANCHOR_N, frozenSha = FROZEN_SHA256 } = {}) {
  if (!Number.isSafeInteger(floor) || floor < 0) fail(`the compat floor C isn't a natural number: ${JSON.stringify(floor)}`);
  if (createHash("sha256").update(frozenText).digest("hex") !== frozenSha) fail("web/cloud/sync/releases.json isn't the frozen registry (its sha256 changed)");
  const frozen = JSON.parse(frozenText);
  if (!Array.isArray(frozen) || frozen.length !== anchorN - 1 || frozen.some((e, i) => e?.n !== i + 1)) fail(`the frozen registry isn't n1..n${anchorN - 1}`);
  const n = derive(dir, m, { anchor, anchorN });
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
  const line = git("rev-list", "--first-parent", "--reverse", `${anchor}^..${m}`).split("\n");
  if (line[0] !== anchor || line.length !== n - anchorN + 1) fail(`master's first-parent line from ${anchor.slice(0, 12)} to ${m.slice(0, 12)} isn't ${n - anchorN + 1} commits`);
  const seen = new Set(frozen.map((e) => e.core));
  const derived = line.map((core, i) => {
    if (seen.has(core)) fail(`core ${core.slice(0, 12)} is registered twice`);
    seen.add(core);
    return { n: anchorN + i, core };
  });
  if (n < floor) fail(`n${n} is below the compat floor C ${floor}: never built`);
  // (below C the server refuses a release whatever the registry says: kept from C on, the served n always among them)
  const kept = [...frozen, ...derived].filter((e) => e.n >= floor);
  if (kept.at(-1)?.n !== n || kept.at(-1)?.core !== m) fail("the pruned registry doesn't end at this commit's own release");
  // (the committed file's own layout: one entry a line)
  return "[\n" + kept.map((e) => `  {"n": ${e.n}, "core": "${e.core}"}`).join(",\n") + "\n]\n";
}

const count = (text, re) => (text.match(re) ?? []).length;
export function append(buildIdText, n, core) {
  if (!(Number.isSafeInteger(n) && n >= 1) || !SHA.test(core ?? "")) fail(`not a release: ${JSON.stringify({ n, core })}`);
  if (count(buildIdText, /^export const BUILD = /gm) !== 1) fail("build-id.ts doesn't have exactly one BUILD");
  if (count(buildIdText, /RELEASE/g) !== 0) fail("build-id.ts already has a RELEASE");
  return buildIdText + (buildIdText.endsWith("\n") ? "" : "\n") + releaseLine(n, core) + "\n";
}
export function verify(buildIdText, n, core) {
  if (count(buildIdText, /RELEASE/g) !== 1) fail("build-id.ts doesn't have exactly one RELEASE");
  if (!buildIdText.split("\n").includes(releaseLine(n, core))) fail("build-id.ts's RELEASE isn't exactly the one appended");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, path, a, b] = process.argv.slice(2);
  try {
    if (cmd === "derive") console.log(derive(path, a));
    else if (cmd === "registry") writeFileSync(b, registry(path, a, readFileSync(b, "utf8"), { floor: /^\d+$/.test(process.argv[6] ?? "") ? Number(process.argv[6]) : NaN }));
    else if (cmd === "append") writeFileSync(path, append(readFileSync(path, "utf8"), Number(a), b));
    else if (cmd === "verify") { verify(readFileSync(path, "utf8"), Number(a), b); console.log(`served release: n ${a}, core ${b}`); }
    else fail("usage: release-id.mjs derive <repo> <commit> | registry <repo> <commit> <releases.json> <floor C> | append|verify <build-id.ts> <n> <commit>");
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
