// Why a keeper didn't start, for the host's log and for the person: what is wrong, and what to do about it.
import { accessSync, constants } from "node:fs";

/** `what` couldn't be done: its folder written, the keeper's program run, a unit of its own had (systemd-run); or it did
 *  nothing in the time it had. `code`: the system's word for why; `said`: the program's own. */
export type NoStart = { what: "folder" | "keeper" | "unit" | "late" | "other"; code?: string; path?: string; said?: string };

/** So many starts that fail in a row, and the turn ends. */
export const TRIES = 3;

/** Its journal couldn't be begun: nothing of it is there. */
export class CantBegin extends Error { constructor(readonly why: NoStart, e: unknown) { super(String((e as Error)?.message ?? e)); } }

const plain = (s: string, n = 160) => s.replace(/[\x00-\x1f\x7f]+/g, " ").trim().slice(0, n);
const codeOf = (e: unknown) => { const c = (e as NodeJS.ErrnoException | undefined)?.code; return typeof c === "string" && /^E[A-Z0-9]{2,20}$/.test(c) ? c : undefined; };

/** Something threw while its folder was made or written (`path`). */
export const noFolder = (path: string, e: unknown): NoStart => { const code = codeOf(e); return code ? { what: "folder", code, path } : { what: "other", said: plain((e as Error)?.message ?? String(e)) }; };
/** The keeper's program, or what gives it a unit, didn't start (`e`), or ended before it had begun (`exit`, `said`: its error output). */
export function noProgram(keeper: string, unit: boolean, x: { e?: unknown; exit?: string; said?: string }): NoStart {
  // (a unit whose program can't be run says so in words of its own: looked at here, whichever way it was started)
  try { accessSync(keeper, constants.X_OK); } catch (e) { return { what: "keeper", code: codeOf(e) ?? "ENOENT", path: keeper }; }
  const code = codeOf(x.e), said = plain(x.said || (x.e ? (x.e as Error).message ?? String(x.e) : "") || (x.exit ? `it ended with ${x.exit}` : ""));
  return { what: unit ? "unit" : "keeper", ...(code ? { code } : {}), ...(unit ? {} : { path: keeper }), ...(said ? { said } : {}) };
}

const FULL = new Set(["ENOSPC", "EDQUOT"]), BUSY = new Set(["EAGAIN", "ENOMEM", "EMFILE", "ENFILE"]);
/** For the host's log: one line. */
export function noStartLog(x: NoStart, n: number): string {
  const why = [x.code, x.path, x.said].filter(Boolean).join(", ");
  const what = { folder: "its folder can't be written", keeper: "the keeper's program didn't start", unit: "systemd-run didn't start it (without a unit of its own it would end with the host's service, so it isn't started that way)", late: "its keeper didn't begin in time", other: "it couldn't be prepared" }[x.what];
  return `couldn't be started (${n} of ${TRIES}): ${what}${why ? `: ${why}` : ""}`;
}
/** For the person, in the chat: what is wrong, and what to do. (The page has "Try again" beside it, and keeps the message) */
export function noStartWords(program: string, x: NoStart): string {
  const c = x.code ?? "", path = x.path && x.path.length > 110 ? `…${x.path.slice(-109)}` : x.path;
  const why = FULL.has(c) ? "this host's disk is full. Make some room on it, then try again."
    : BUSY.has(c) ? "its computer has no room for another program just now. End something there, or wait a little, then try again."
    : x.what === "folder" ? `this host can't write to ${path} (${c}). Give it the right to, then try again.`
    : x.what === "keeper" && c === "ENOENT" ? `a file of this host is missing (${path}). Restart the host, then try again.`
    : x.what === "keeper" && (c === "EACCES" || c === "EPERM") ? `this host isn't allowed to run ${path}. Allow it to, then try again.`
    : x.what === "keeper" && c ? `this host can't run ${path} (${c}). Install the host again, then try again.`
    : x.what === "unit" ? `systemd on its computer didn't start it${x.said ? ` (${x.said.slice(0, 100)})` : ""}. Try again; if it stays like this, restart that computer.`
    : x.what === "late" ? "it didn't begin in time. Its computer may be very busy: try again in a little while."
    : `${x.said ? x.said.slice(0, 120) : "its keeper didn't start"}. Try again; if it stays like this, restart the host.`;
  return `Couldn't start ${program}: ${why}`.slice(0, 300);
}
