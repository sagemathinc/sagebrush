// The unfinished-restore markers: <parent>/<name>.RESTORE-INCOMPLETE beside a data directory, and RESTORE-INCOMPLETE
// inside it (and inside the restore's staging tree, which becomes it).  While either exists, serve, admin, init and
// backup refuse, and check fails: the directory may be missing, or hold a restored site whose last step didn't run.
// The message says which, and gives the exact commands that finish or clear it.
import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const INNER = "RESTORE-INCOMPLETE";
export const outerMarker = (dir: string) => join(dirname(resolve(dir)), `${basename(resolve(dir))}.${INNER}`);
export const stagingPrefix = (dir: string) => `.${basename(resolve(dir))}.restore-`;

/** The markers that exist for this data directory */
export function restoreMarkers(dir: string): string[] {
  const out: string[] = [];
  if (existsSync(outerMarker(dir))) out.push(outerMarker(dir));
  if (existsSync(join(resolve(dir), INNER))) out.push(join(resolve(dir), INNER));
  return out;
}

/** An unfinished restore's staging trees beside the directory */
function stagings(dir: string): string[] {
  const parent = dirname(resolve(dir));
  return existsSync(parent) ? readdirSync(parent).filter((n) => n.startsWith(stagingPrefix(dir))).map((n) => join(parent, n)) : [];
}

/** What an unfinished restore left: its markers and staging trees */
export function restoreLeftovers(dir: string): string[] {
  return [...restoreMarkers(dir), ...stagings(dir)];
}

const q = (p: string) => `'${p.replace(/'/g, `'\\''`)}'`;

/**
 * The message for a directory an unfinished restore left, with the commands to run, one per line, each starting
 * "  rm ".  Promoted (the restored tree is the directory: it holds the inner marker, or a config with no staging left
 * beside it): the site is complete (every step before promotion, sessions ended and keys rotated included, had
 * finished), so the commands remove the markers and the next step is check.  Not promoted: the directory was never
 * made, so the commands remove staging and the outer marker, and the next step is the same restore again.
 */
export function unfinishedMessage(dir: string): string {
  const d = resolve(dir);
  const st = stagings(d);
  const promoted = existsSync(join(d, INNER)) || (st.length === 0 && existsSync(join(d, "config.json")));
  const cmds = promoted
    ? [...(existsSync(join(d, INNER)) ? [`rm -f -- ${q(join(d, INNER))}`] : []), ...st.map((s) => `rm -rf -- ${q(s)}`), ...(existsSync(outerMarker(d)) ? [`rm -f -- ${q(outerMarker(d))}`] : [])]
    : [...st.map((s) => `rm -rf -- ${q(s)}`), ...(existsSync(outerMarker(d)) ? [`rm -f -- ${q(outerMarker(d))}`] : [])];
  return promoted
    ? `a restore into ${d} was interrupted after the restored site was put in place: the site is complete (its sessions ended and its keys new), only its markers remain. To finish it, run:\n${cmds.map((c) => "  " + c).join("\n")}\nThen check it: sagebrush-server check --data ${d}`
    : `a restore into ${d} was interrupted before the restored site was put in place: ${d} holds nothing from it. To clear what it left, run:\n${cmds.map((c) => "  " + c).join("\n")}\nThen run the same restore command again.`;
}
