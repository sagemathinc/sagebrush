// The release a build serves (plan force-reload r7.2 §1; cloud PR A census r3 §5, a reviewer's construction): every
// step fails closed, and build-release.sh calls each.
//   select(registryText, core)            -> n: core.lock listed EXACTLY once in a well-formed registry, n >= 1
//   append(buildIdText, n, core)          -> the text with the fixed RELEASE line appended: exactly one BUILD and no
//                                            RELEASE before it
//   verify(buildIdText, n, core)          -> exactly one RELEASE, exactly the fixed line for {n, core}
//   node web/cloud/deploy/release-id.mjs select <web/cloud/sync/releases.json> <core-sha>      (prints n)
//   node web/cloud/deploy/release-id.mjs append <web/cloud/site/src/build-id.ts> <n> <core-sha>
//   node web/cloud/deploy/release-id.mjs verify <web/cloud/site/src/build-id.ts> <n> <core-sha>
import { readFileSync, writeFileSync } from "node:fs";
import { shapeOf } from "../sync/check-releases.mjs";

const SHA = /^[0-9a-f]{40}$/;
const fail = (why) => { throw new Error(why); };
export const releaseLine = (n, core) => `export const RELEASE = {"n":${n},"core":"${core}"};`;

export function select(registryText, core) {
  if (!SHA.test(core ?? "")) fail(`core.lock isn't a 40-hex sha: ${JSON.stringify(core)}`);
  let list;
  try { list = JSON.parse(registryText); } catch { fail("web/cloud/sync/releases.json isn't JSON"); }
  const why = shapeOf(list);
  if (why.length) fail("web/cloud/sync/releases.json: " + why.join("; "));
  const hits = list.filter((e) => e.core === core);
  if (hits.length !== 1) fail(`core.lock ${core} is listed ${hits.length} times in web/cloud/sync/releases.json, not once`);
  const n = hits[0].n;
  if (!(Number.isSafeInteger(n) && n >= 1)) fail(`its n (${n}) is not a release ordinal >= 1`);
  return n;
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
    if (cmd === "select") console.log(select(readFileSync(path, "utf8"), a));
    else if (cmd === "append") writeFileSync(path, append(readFileSync(path, "utf8"), Number(a), b));
    else if (cmd === "verify") { verify(readFileSync(path, "utf8"), Number(a), b); console.log(`served release: n ${a}, core ${b}`); }
    else fail("usage: release-id.mjs select|append|verify …");
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
