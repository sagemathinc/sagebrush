// The sagebrush-agent releases the agents host must always serve, so a pinned one (the desktop app's,
// app/engine/agent-bundle.mjs) never vanishes: each reviewed release's SHA-256, read from web/agents/release-sha256.json
// (the one list the app's pin and the connect page are checked against), less the retired ones.
import { readFileSync } from 'node:fs';

// Reviewed releases that can't be published again, each with its reason: they stay in release-sha256.json (their pages
// and pins were reviewed against them) but aren't required on the host.
export const RETIRED_RELEASES = Object.freeze({
  // (deleted from the host on Dec 7 2026 by a publish whose tree lacked it; it has no tag, and npm pack of its release
  //  commit, abb4a3f, gives other bytes, so its reviewed tarball can't be made again)
  '0.7.1': 'no tag, and its release commit does not rebuild byte-identical',
});

/** The reviewed releases from `file` (web/agents/release-sha256.json) as a Map of version to SHA-256, in its order:
 *  a JSON object of version to digest, each key once, every one well formed, or the publish stops (a list it can't
 *  read whole is never taken as a shorter one). */
export function readReleases(file) {
  const text = readFileSync(file, 'utf8');
  let value;
  try { value = JSON.parse(text); } catch { throw new Error('Preview agents: web/agents/release-sha256.json is not JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Preview agents: web/agents/release-sha256.json is not one object');
  const entries = Object.entries(value);
  const releases = new Map();
  for (const [v, h] of entries) {
    if (!/^\d+\.\d+\.\d+$/.test(v) || typeof h !== 'string' || !/^[0-9a-f]{64}$/.test(h)) throw new Error('Preview agents: an entry that is not one version and its SHA-256');
    releases.set(v, h);
  }
  if (!releases.size) throw new Error('Preview agents: the reviewed release list is empty');
  for (const v of Object.keys(RETIRED_RELEASES)) if (!releases.has(v)) throw new Error(`Preview agents: retired release ${v} is not a reviewed one`);
  // (exactly its canonical form, two-space JSON, one version per line: JSON.parse keeps the last of a repeated key, also
  //  one spelled with escapes, so any version written twice, in any spelling, makes the text differ and is refused)
  if (text !== JSON.stringify(value, null, 2) + '\n') throw new Error('Preview agents: web/agents/release-sha256.json is not in its canonical form (a version written twice, an escaped key, or other spacing)');
  return releases;
}

/** The agents host's release check's input: the reviewed releases and the retired ones. */
export const agentsReleases = (file) => ({ sha256: readReleases(file), retired: new Set(Object.keys(RETIRED_RELEASES)) });
