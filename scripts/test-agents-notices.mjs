// ci: checks.3 order=134 test
// The Agents page's package notices: complete in the package's notices file, in a section of their own
// (scripts/agents-notices.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { AGENTS_NOTICES, agentsOnly } from "./agents-notices.mjs";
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

test("agentsOnly: the packages only the Agents page's own chunks contain", () => {
  assert.ok(agentsOnly({ in: ["the Agents page's open models (agents/open-models.js)"] }));
  assert.ok(!agentsOnly({ in: ["the Agents page's open models (agents/open-models.js)", "the notebook page"] }));
  assert.ok(!agentsOnly({ in: [] }));
});
