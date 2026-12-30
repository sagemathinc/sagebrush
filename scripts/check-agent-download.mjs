// Daily production check, separate from CI. Only downloads files, never runs them.
//   node scripts/check-agent-download.mjs [https://dev.sagebrush.space/agents/connect/]
import { createHash } from "node:crypto";
import { AGENT, agentUrl } from "../app/engine/agent-bundle.mjs";
import { agentsReleases } from "./preview/releases.mjs";

const page = process.argv[2] ?? "https://sagebrush.space/agents/connect/";
const { sha256, retired } = agentsReleases(new URL("../web/agents/release-sha256.json", import.meta.url));
function fail(message) {
  console.error("FAIL", message);
  process.exitCode = 1;
}

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (response.status !== 200) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status}`);
  }
  return response;
}

async function check(url, expected) {
  try {
    const hash = createHash("sha256");
    for await (const chunk of (await get(url)).body) hash.update(chunk);
    const actual = hash.digest("hex");
    if (actual !== expected) throw new Error(`sha256 ${actual}, expected ${expected}`);
    console.log("ok", url, actual);
  } catch (err) {
    fail(`${url} ${err.message}`);
  }
}

// Check both mirrors even if the page fails. A pin on the page or in the app always counts.
function pin(version, digest, source) {
  if (sha256.get(version) !== digest) fail(`${source} disagrees with release-sha256.json for ${version}`);
  if (!sha256.has(version)) sha256.set(version, digest);
  retired.delete(version);
}
pin(AGENT.version, AGENT.sha256, "desktop app");
try {
  const html = await (await get(page)).text();
  const [, url, version] = /<code>npx -y (https:\/\/[^\s<]+\/sagebrush-agent-(\d+\.\d+\.\d+)\.tgz)<\/code>/.exec(html) ?? [];
  const digest = /sha256 of that file is <code>([a-f0-9]{64})<\/code>/.exec(html)?.[1];
  if (!url || !digest) throw new Error("missing sagebrush-agent command or sha256");
  pin(version, digest, page);
  const github = `https://github.com/sagemathinc/sagebrush-agent/releases/download/v${version}/sagebrush-agent-${version}.tgz`;
  if (url !== github) fail(`${page} should name ${github}`);
  await check(github, digest);
} catch (err) {
  fail(`${page} ${err.message}`);
}

for (const [version, digest] of sha256) {
  if (retired.has(version)) continue;
  await Promise.all([
    check(`https://agents.sagebrush.cloud/agents/sagebrush-agent-${version}.tgz`, digest),
    check(agentUrl(version), digest),
  ]);
}
