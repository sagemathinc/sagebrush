// ci: checks.3 order=134 test
// The Agents page's package notices: complete in the package's notices file, out of the engine worker's copy
// (scripts/agents-notices.mjs, scripts/build-cli.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { withoutPlotlyNotice } from "./plotly-notices.mjs";
import { AGENTS_NOTICES, agentsOnly, withoutAgentsNotices } from "./agents-notices.mjs";
import { PACKS_NOTICES, withoutPacksNotices } from "./packs-notices.mjs";
const root = fileURLToPath(new URL("..", import.meta.url));
const full = readFileSync(join(root, "packages/sagebrush/THIRD-PARTY-NOTICES.txt"), "utf8");
const deps = JSON.parse(readFileSync(join(root, "web/js-dependencies.json"), "utf8")).packages;
const line = (d) => `\n${d.name} ${d.version}: ${d.license} (in `;

test("the Agents page's packages are listed in the package's notices, in their own section, last", () => {
  const agents = deps.filter(agentsOnly);
  const at = full.indexOf("\n" + AGENTS_NOTICES);
  if (!agents.length) return assert.equal(at, -1);
  assert.ok(at > 0 && full.indexOf("\n" + AGENTS_NOTICES, at + 1) < 0, "the section, once");
  assert.ok(full.slice(at).startsWith(`\n${AGENTS_NOTICES} (${agents.length}) ==\n`));
  for (const d of agents) assert.ok(full.indexOf(line(d)) > at, `${d.name}: in the Agents page's section`);
  for (const d of deps.filter((d) => !agentsOnly(d))) {
    const i = full.indexOf(line(d));
    assert.ok(i > 0 && i < at, `${d.name}: in the notebook page's section`);
  }
});

test("the engine worker's copy leaves out the Agents page's packages and keeps the rest", () => {
  const worker = withoutAgentsNotices(withoutPlotlyNotice(full, root));
  assert.ok(!worker.includes(AGENTS_NOTICES));
  for (const d of deps.filter(agentsOnly)) assert.ok(!worker.includes(`${d.name} ${d.version}`), d.name);
  for (const d of deps.filter((d) => !agentsOnly(d))) assert.ok(worker.includes(line(d)), d.name);
  assert.ok(worker.includes("== KaTeX's fonts (SIL Open Font License 1.1) =="));
  assert.ok(worker.endsWith("\n") && !worker.endsWith("\n\n"));
});

test("withoutAgentsNotices: no section leaves the text as it is; a second section, or another section after it, fails", () => {
  assert.equal(withoutAgentsNotices("a\n== B ==\nb\n"), "a\n== B ==\nb\n");
  assert.equal(withoutAgentsNotices(`a\n\n${AGENTS_NOTICES} (1) ==\n\nx 1: MIT\n`), "a\n");
  assert.throws(() => withoutAgentsNotices(`a\n${AGENTS_NOTICES} (1) ==\n${AGENTS_NOTICES} (1) ==\n`), /at most once/);
  assert.throws(() => withoutAgentsNotices(`a\n${AGENTS_NOTICES} (1) ==\nx\n== Other ==\ny\n`), /must be last, but == Other == follows it/);
  assert.ok(agentsOnly({ in: ["the Agents page's open models (agents/open-models.js)"] }));
  assert.ok(!agentsOnly({ in: ["the Agents page's open models (agents/open-models.js)", "the notebook page"] }));
  assert.ok(!agentsOnly({ in: [] }));
});

test("the engine worker's copy leaves out the packs' section, and only that", () => {
  const without = withoutPacksNotices(full), at = full.indexOf(`\n${PACKS_NOTICES}\n`) + 1;
  assert.ok(at > 0 && !without.includes(PACKS_NOTICES));
  assert.ok(without.startsWith(full.slice(0, at)) && full.endsWith(without.slice(at)) && /^(### |== )/.test(without.slice(at)));
  assert.equal(withoutPacksNotices("a\n"), "a\n");
  assert.equal(withoutPacksNotices(`a\n${PACKS_NOTICES}\n\nx: y\n### B\nb\n`), "a\n### B\nb\n");
  assert.throws(() => withoutPacksNotices(`a\n${PACKS_NOTICES}\nx\n`), /must follow/);
  assert.throws(() => withoutPacksNotices(`a\n${PACKS_NOTICES}\nx\n${PACKS_NOTICES}\nx\n### B\n`), /at most once/);
});
