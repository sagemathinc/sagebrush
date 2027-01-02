// What a host says of its version and its updates (its host.status, host/src/release/admin.ts), read for the page and put
// in plain words. Nothing here asks a host anything: page/host-update.ts does.
// - All of it is a host's own words, so nothing is taken as it comes: a version is a version, a number a number, and a
//   text is cut to a length, on one line, with no control or direction characters. What's kept is shown as text only.
// - The host's own reasons are for its log and its command line. The page says what it means for the person, and has the
//   host's words in the line's title.

/** A text of a host's: one line, not endless. */
export function plain(s: unknown, max = 200): string {
  if (typeof s !== "string") return "";
  const t = s.slice(0, max * 4).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim(), c = [...t];
  return c.length > max ? `${c.slice(0, max - 1).join("").trimEnd()}…` : t;
}
const VERSION = /^(\d{1,6})\.(\d{1,6})\.(\d{1,15})(?:-([A-Za-z0-9.]{1,30}))?$/;
export const versionOf = (x: unknown): string | null => (typeof x === "string" && VERSION.test(x) ? x : null);
/** <0, 0, >0 as a is older than, the same as, newer than b (as the host's own compareVersions has it). */
export function compare(a: string, b: string): number {
  const x = VERSION.exec(a), y = VERSION.exec(b);
  if (!x || !y) return NaN;
  for (let i = 1; i <= 3; i++) { const d = Number(x[i]) - Number(y[i]); if (d) return Math.sign(d); }
  if (!x[4] !== !y[4]) return x[4] ? -1 : 1;
  return x[4] === y[4] ? 0 : x[4]! < y[4]! ? -1 : 1;
}
export const count = (x: unknown): number | undefined => (Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) < 100_000 ? (x as number) : undefined);
const isMap = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** What its updater last said of itself. */
export type UpdaterState =
  | { is: "idle" | "checking" | "current" | "none" }
  | { is: "downloading" | "skipped"; version: string }
  | { is: "trouble" | "other"; words: string };
export type HostStatus = {
  version: string; updater: UpdaterState;
  /** a newer version, downloaded and checked there */
  ready?: string;
  service: boolean; installed: boolean;
  /** the folder it's in there */
  dir?: string;
  /** the turns running there now (a host from before it said so: none) */
  turns?: number;
  /** notebooks there that hold variables, and terminals open there: a restart loses the ones and ends the others */
  notebooks?: number;
  terminals?: number;
  /** `paused`: no turn begins there (they still do while only notebooks hold the update up) */
  draining?: { to: string; now: boolean; waiting: number; paused: boolean };
  /** the last update there, for a day after it */
  note?: { back: boolean; from?: string; to: string; why: string };
  /** while it waits to update, it keeps the messages it's sent and begins on them after, and so go the turns "now" stops
   *  (a host from before that, or one going back to an older version: takes none) */
  keeps?: true;
  /** another computer asks to run as this host, and is kept out while this one runs */
  twice?: true;
};

function updaterOf(status: unknown, url: boolean): UpdaterState {
  const s = plain(status, 400), v = (re: RegExp) => versionOf(re.exec(s)?.[1]);
  if (!url || /^no update/.test(s)) return { is: "none" };
  if (s === "idle" || s === "checking") return { is: s };
  const down = v(/^downloading (\S+)$/), skipped = v(/^up to date \((\S+) was rolled back here/);
  if (down) return { is: "downloading", version: down };
  if (skipped) return { is: "skipped", version: skipped };
  if (/^(up to date|ready )/.test(s)) return { is: "current" };
  if (s.startsWith("error")) return { is: "trouble", words: s.slice(5).trim() };
  return { is: "other", words: s };
}
/** A host.status answer, or its notification; null: not one this page can read. */
export function readStatus(x: unknown): HostStatus | null {
  if (!isMap(x)) return null;
  const version = versionOf(x.version), ready = versionOf(x.ready), d = isMap(x.draining) ? x.draining : null, n = isMap(x.note) ? x.note : null;
  if (!version) return null;
  const to = versionOf(d?.to), noteTo = versionOf(n?.to), from = versionOf(n?.from), turns = count(x.turns), notebooks = count(x.notebooks), terminals = count(x.terminals);
  return {
    version, updater: updaterOf(x.status, x.url === true), service: x.service === true, installed: x.installed === true,
    ...(ready && compare(ready, version) > 0 ? { ready } : {}),
    ...(folderOf(x.dir) ? { dir: folderOf(x.dir) } : {}),
    ...(turns === undefined ? {} : { turns }),
    ...(notebooks ? { notebooks } : {}),
    ...(terminals ? { terminals } : {}),
    ...(x.keeps === true ? { keeps: true as const } : {}),
    ...(x.twice === true ? { twice: true as const } : {}),
    ...(to ? { draining: { to, now: d!.when === "now", waiting: count(d!.waiting) ?? 0, paused: d!.paused !== false } } : {}),
    ...(n && noteTo && (n.kind === "rolled-back" || n.kind === "failed") ? { note: { back: n.kind === "rolled-back", ...(from ? { from } : {}), to: noteTo, why: whyOf(n.text) } } : {}),
  };
}
/** A folder's whole path, as it is or not at all: it goes in a line the person runs. */
const folderOf = (x: unknown): string | undefined => (typeof x === "string" && x.length < 400 && /^\/[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]*$/u.test(x) ? x : undefined);
const some = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
export const turnsWords = (n: number) => some(n, "running turn");
const list = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0] ?? "");
/** What a restart now would cut short there, in words: what there is, and what becomes of it; null: nothing. */
export function losses(n: { turns?: number; notebooks?: number; terminals?: number }): { there: string; now: string } | null {
  const t = n.turns ?? 0, b = n.notebooks ?? 0, m = n.terminals ?? 0;
  if (!t && !b && !m) return null;
  return {
    there: list([...(t ? [turnsWords(t)] : []), ...(b ? [some(b, "notebook with variables", "notebooks with variables")] : []), ...(m ? [some(m, "open terminal")] : [])]),
    now: list([...(t ? [`stops ${turnsWords(t)}`] : []), ...(b ? [`loses ${some(b, "notebook's", "notebooks'")} variables`] : []), ...(m ? [`ends ${some(m, "terminal")}`] : [])]),
  };
}
/** Why a version didn't start, out of the host's note of it (upgrade.ts startupCheck); "" when it couldn't tell. */
const whyOf = (text: unknown) => plain(/ failed: (.+); rolled back to /.exec(plain(text, 1000))?.[1], 160).replace(/\.$/, "");

/** A failed check, in plain words. */
export function troubleWords(words: string): string {
  const is = (re: RegExp) => re.test(words);
  if (is(/\bexpired\b/)) return "The newest release is past its date, so Sagebrush refused it.";
  if (is(/isn't signed|signature|release key|recovery key|key statement|recovery|valid for too long|valid time span/)) return "The newest release isn't signed the way that computer requires, so Sagebrush refused it.";
  if (is(/\bchannel\b/)) return "The releases it looks at are for another channel than its own.";
  if (is(/has no build for/)) return "The newest release has no program for that kind of machine.";
  if (is(/is already here/)) return "The newest release has the number of one that's there already, with other contents, so Sagebrush refused it.";
  if (is(/EACCES|EPERM|EROFS|ENOSPC|EDQUOT|permission denied|read-only|no space|disk is full/i)) return "That computer couldn't keep the download: its disk is full, or Sagebrush's folder can't be written.";
  if (is(/sha256|\bbytes\b/)) return "The download wasn't what its release says, so Sagebrush threw it away.";
  if (is(/HTTP \d|connect|time[d-]? ?out|too long|stall|network|resolve|refused|fetch|socket|certificate|ECONN|ENOTFOUND/i)) return "That computer couldn't download it.";
  return "Its last look for a new version failed.";
}

/** The version, quietly: one line, and a second one when there's more to say. `ready`: that version can be installed from
 *  here; `check`: looking for a newer one makes sense; `hand`: it's updated on that computer, never from here. */
export type VersionWords = { text: string; detail?: string; words?: string; ready?: string; check?: boolean; hand?: boolean };
export function versionWords(s: HostStatus): VersionWords {
  const w = updateWords(s);
  return s.twice ? { ...w, detail: [TWICE, w.detail].filter(Boolean).join(" ") } : w;
}
/** (the one that was there first stays, so it may be the other that's the person's own) */
const TWICE = "Another computer is trying to run as this one, and is kept out while this one runs. Stop one of the two. If you don't know the other one, revoke this computer's relay token and give yours a new one.";
function updateWords(s: HostStatus): VersionWords {
  const v = s.version, u = s.updater;
  if (!s.service) return { text: `${v}, doesn't update itself`, detail: "It was started by hand, so nothing would start it again after an update.", hand: true };
  if (!s.installed) return { text: `${v}, doesn't update itself`, detail: "Its program isn't where its installer puts it, so it can't replace it.", hand: true };
  if (u.is === "none" && !s.ready) return { text: `${v}, doesn't update itself`, detail: "It wasn't told where its updates come from.", hand: true };
  // (what became of the last one is said whatever has come since)
  const back = s.note ? wentBack(s.note) : u.is === "skipped" ? `${u.version} didn't start there, so it isn't installed. The one after it will be offered.` : undefined;
  const said = back ? { detail: back } : {};
  // (one that's ready is there to install, whatever became of the look for another since)
  if (s.ready) return { text: `${v} · ${s.ready} is ready`, ready: s.ready, check: false, ...said };
  switch (u.is) {
    case "idle": return { text: `${v}, hasn't looked for updates yet`, check: true, ...said };
    case "checking": return { text: `${v}, looking for updates…`, ...said };
    case "downloading": return { text: `${v}, downloading ${u.version}…`, ...said };
    case "trouble": return { text: `${v}, couldn't get updates`, detail: [`${troubleWords(u.words)} It keeps running ${v}, and looks again every hour.`, back].filter(Boolean).join(" "), words: u.words, check: true };
    case "other": return { text: v, ...(u.words ? { words: u.words } : {}), check: true, ...said };
    default: return { text: `${v}, up to date`, check: true, ...said };
  }
}
/** What became of an update that didn't come up. */
export function wentBack(n: NonNullable<HostStatus["note"]>): string {
  if (!n.back) return `${n.to} didn't start as it should there, and the version before it was no longer there to go back to.`;
  return `${n.to} didn't start there${n.why ? ` (${n.why})` : ""}, so Sagebrush went back to ${n.from ?? "the version before it"}.`;
}
