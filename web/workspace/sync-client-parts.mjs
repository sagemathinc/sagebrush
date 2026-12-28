// The sync client's cases (sync-client-cases.js) in parts side by side, for both of their runners
// (test-sync-client-ref.mjs, ../cloud/sync/test-workspace-sync-client.mjs): one page after another they take half an hour,
// nearly all of it waiting.  Each part is a process of its own, with its own server, front, Chrome and time limit.
//   PART=1/8 runs one part alone, ONLY=caseA,caseB those cases.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The parts of a whole run */
export const PARTS = 8;
/** The part this process is, "" for a whole run (or with ONLY) */
export const PART = process.env.PART ?? "";
if (PART && !(/^[1-9]\/[1-9]$/.test(PART) && Number(PART[2]) === PARTS && Number(PART[0]) <= PARTS)) throw new Error(`PART=${PART}: 1/${PARTS} to ${PARTS}/${PARTS}`);

// What the slow cases take in seconds (Dec 26 2026, against the reference server), any other about one.  They only even the
// parts out: a wrong or missing one makes a part longer, nothing else.
const SECONDS = { offThenOnManyRead: 101, offThenOnMany: 98, firstTrashPlaces: 70, manyMismatches: 55, overtakenOffline2: 42, overtakenOffline: 41, sealedRefusedSaidMany: 40, overtakenOffline3: 40, overtakenThree: 40, sealedRefusedEach: 35, editInReusedFolder: 32, sealedRebuildInFlight: 31, sealedRefusedEachNew: 29, sealedRebuild: 28, editInRemovedFolder: 28, noCopyPlaces: 27, sealedOnlySealed: 27, noRoomForBoth: 27, sealedRefusedTwice: 26, sealedRebuildChain: 26, firstTrashFolder: 22, pace: 22, readoptedFolder: 20, offThenOnWays: 20, overtakenTrash: 17, keysOverPlainTrashValidate: 16, keysOverPlainTrashSweep: 16, keysOverPlainTrashPass: 16, keysOverPlainTrashClose: 16, keysOverPlainTrashPlace: 16, keysOverPlainTrash: 16, keysOverPlainTrashOff: 16, keysOverPlainWaiting: 15, noRoomSleeps: 14, sealedTooLarge: 14, overtakenAway: 13, readoptedWhose: 13, sealedOneCopy: 12, sealedPullHalt: 12, s5Flood: 12, sealedRebuildReleased: 12, overtakenModel: 11, docKeyExact: 10, readoptedModel: 10, sealedNothingAfterRefused: 10, sealedAgainRoom: 10, sealedInReusedFolder: 10, noCopyKept: 8, sealedResetWaiting: 8, sealedNothingDecided: 8, sealedRebuildBadRelease: 8, sealedRebuildBehind: 7, sealedRebuildVersions: 7, noCopyName: 7, idleDiscovery: 7, sealedBytesGone: 7, replayCapped: 7, sealedRebuildLess: 7, sealedNoCopyFull: 7, s5Reasons: 7, rebuildOldDriver: 6, sealedRebuildPlainBefore: 6, sealedRefusedEdit: 6, sealedRefusedMoved: 6, readoptedTrash: 6, releaseHistory: 6, s5Tabs: 6, sealedRebuildReload: 6, sealedAgainBefore: 6, sealedRebuildArrived: 6, noCopyFull: 5, sealedRebuildInvalid: 5, offThenOnOne: 5, sealedBlobs: 5, sealedStaleAfterLost: 5, awaySecond: 5, releaseSweep: 5, sealedOtherAnswers: 5, sealedRefusedSaid: 5, keysOverPlain: 5, awayFirst: 5, s5Rows: 5, s5Verified: 5, docKeyEpoch: 4, keysOverPlainPutBack: 4, syncedWhenRead: 4, releaseRoom: 4, sealedFollowsNewest: 4, readoptedPurged: 4, sealedRebuildHalt: 4, sealedRefusedHeld: 4, closedAgain: 4, offMoveClose: 4, releaseRace: 4, sealedPutAnswers: 4, offMovePlace: 4, offMoveValidate: 3, wakesBounded: 3, releaseRetry: 3, sealedMoveUnread: 3, sealedRebuildRoot: 3, aheadDownload: 3, syncedWhileOn: 3, rebuildWhilePulling: 3, sealedEchoOther: 3, sealedGoesOnFromAll: 3, keysOverPlainOlder: 3, offMovePass: 3, offMoveSweep: 3, t14Ladder: 3, s5Takeover: 3, sealedEchoFirst: 3, sealedPull: 3, releaseHistoryView: 3, keysOverPlain413: 3, closedMiddle: 3, releaseCurrent: 3, closedLast: 3, downloadWaitKept: 3 };
const takes = (n) => (Object.hasOwn(SECONDS, n) ? SECONDS[n] : 1);

/** Every case's name, as the page's list has them */
export const CASE_NAMES = [...readFileSync(join(dirname(fileURLToPath(import.meta.url)), "sync-client-cases.js"), "utf8").matchAll(/^const CASES = \{([^}]*)\}/gm)].flatMap((m) => m[1].split(",").map((n) => n.trim())).filter(Boolean);
/**
 * The other parts' cases, to be skipped by name: one that this list missed runs in every part, never in none.  `not`: cases
 * the runner leaves out itself.  `first`: the seconds part 1 has to do besides.
 */
export function othersOf(not = [], first = 0) {
  if (!PART) return [];
  // (the longest first, each to the part with the least so far)
  const sums = Array(PARTS).fill(0), others = [];
  sums[0] = first;
  for (const n of CASE_NAMES.filter((n) => !not.includes(n)).sort((a, b) => takes(b) - takes(a))) {
    const k = sums.indexOf(Math.min(...sums));
    sums[k] += takes(n);
    if (k + 1 !== Number(PART[0])) others.push(n);
  }
  return others;
}

/**
 * Every part of `file` (this runner), side by side.  Each one's output is printed whole when it ends; a part that fails
 * doesn't stop the others.  `okLine`: what a part that passed says, its count of checks the first group.  Each part's
 * match, or null if any failed.
 */
export async function runParts(file, okLine) {
  const kids = new Set();
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { for (const k of kids) k.kill(sig); });
  const ended = await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((ok) => {
    const part = `${i + 1}/${PARTS}`, out = [], t0 = Date.now(), { CDP_PORT: _port, ...env } = process.env;
    const k = spawn(process.execPath, [file], { env: { ...env, PART: part }, stdio: ["ignore", "pipe", "pipe"] });
    kids.add(k);
    for (const s of [k.stdout, k.stderr]) s.on("data", (d) => out.push(d));
    k.on("error", (e) => { kids.delete(k); console.error(`FAIL: part ${part} didn't start: ${e.message}`); ok(null); });
    k.on("close", (code, signal) => {
      kids.delete(k);
      const text = Buffer.concat(out).toString(), said = okLine.exec(text);
      console.log(`---- part ${part}, ${Math.round((Date.now() - t0) / 1000)} s\n${text}`);
      if (code !== 0 || !said) console.error(`FAIL: part ${part} ended with ${signal ?? code}`);
      ok(code === 0 ? said : null);
    });
  })));
  return ended.includes(null) ? null : ended;
}
