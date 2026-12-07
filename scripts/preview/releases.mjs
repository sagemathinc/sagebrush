// The sagebrush-agent releases the agents host must always serve, so a pinned one (the desktop app's,
// app/engine/agent-bundle.mjs) never vanishes: each reviewed release's SHA-256, read from web/agents/test-agents-site.mjs
// RELEASE_SHA256 (the one list the app's pin and the connect page are checked against), less the retired ones.
import { readFileSync } from 'node:fs';

// Reviewed releases that can't be published again, each with its reason: they stay in RELEASE_SHA256 (their pages and
// pins were reviewed against them) but aren't required on the host.
export const RETIRED_RELEASES = Object.freeze({
  // (deleted from the host on Dec 7 2026 by a publish whose tree lacked it; it has no tag, and npm pack of its release
  //  commit, abb4a3f, gives other bytes, so its reviewed tarball can't be made again)
  '0.7.1': 'no tag, and its release commit does not rebuild byte-identical',
});

/** RELEASE_SHA256 from `file` as a Map of version to SHA-256, in its order: every line of the object an entry, a
 *  comment or blank, or the publish stops (a list it can't read whole is never taken as a shorter one). */
export function readReleases(file) {
  const text = readFileSync(file, 'utf8');
  const start = text.indexOf('\nconst RELEASE_SHA256 = {\n');
  if (start < 0 || text.indexOf('\nconst RELEASE_SHA256 = {\n', start + 1) >= 0) throw new Error('Preview agents: not one RELEASE_SHA256 in web/agents/test-agents-site.mjs');
  const end = text.indexOf('\n};\n', start);
  if (end < 0) throw new Error('Preview agents: RELEASE_SHA256 has no end');
  const releases = new Map();
  for (const line of text.slice(start + '\nconst RELEASE_SHA256 = {\n'.length, end).split('\n')) {
    if (/^\s*(\/\/.*)?$/.test(line)) continue;
    const m = /^ {2}"(\d+\.\d+\.\d+)": "([0-9a-f]{64})",?$/.exec(line);
    if (!m || releases.has(m[1])) throw new Error('Preview agents: a RELEASE_SHA256 line that is not one version and its SHA-256');
    releases.set(m[1], m[2]);
  }
  if (!releases.size) throw new Error('Preview agents: RELEASE_SHA256 is empty');
  for (const v of Object.keys(RETIRED_RELEASES)) if (!releases.has(v)) throw new Error(`Preview agents: retired release ${v} is not a reviewed one`);
  return releases;
}

/** The agents host's release check's input: the reviewed releases and the retired ones. */
export const agentsReleases = (file) => ({ sha256: readReleases(file), retired: new Set(Object.keys(RETIRED_RELEASES)) });
