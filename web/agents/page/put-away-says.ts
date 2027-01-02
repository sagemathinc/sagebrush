// A folder put away (host/docs/drive.md, "Put away"): what the computer found and how far it is, in words. Nothing is asked or sent here.
// Names of files and folders are anybody's text: whoever shows these puts them in as text alone.
import { sizeText } from "../../workspace/files-tree";

export type Named = { why: string; n: number; paths: string[] };
/** host/src/drive/away-look.ts */
export interface Look {
  id: string; folder: string; files: number; folders: number; links: number; bytes: number; stops: Named[]; asks: Named[];
  again: { path: string; files: number; bytes: number }[]; againMore: number; out: { n: number; paths: string[] };
  /** what the copy needs in Cloud and what's free there: only so right now, and no part of what the person says yes to */
  needs?: number; free?: number | null; measured?: Measured;
}
/** What folders took on that computer. put: without reading everything back, which is `read`. Absent: too little was moved to say anything of it */
export interface Measured { put?: Took; back?: Took; read?: Took }
export interface Took {
  /** the last one, and its day */ bytes: number; ms: number; at: number;
  /** the middle of the last five, in bytes a second */ usual?: number;
  /** what held it back; "brake": our own, so it says nothing of what the computer can do */ limit?: string;
}
/** Whether what a computer measured is shown. Not yet: its first numbers can be of a line that was gone, or a computer that slept. */
export const speed = { shown: false };
const fit = (t: Took | undefined): t is Took => speed.shown && !!t && t.bytes > 0 && t.ms > 0 && t.limit !== "brake";
/** The minutes for so many bytes, by what is usual there. */
const minutes = (t: Took, bytes: number) => bytes / (t.usual && t.usual > 0 ? t.usual : (t.bytes / t.ms) * 1000) / 60;
/** host/src/drive/away.ts. "saved": it's held for good and the second copy has it; `compared`: when it was. `second`, of one in the Trash: the second
 *  copy has it. `keeps`, `show`: that computer can go on saving it as a folder of its own, and can show it in its files */
export interface Run {
  run: string; kind: "away" | "back"; folder: string; state: string; step?: string; done?: number; of?: number; at: number;
  waits?: string; why?: string; words?: string; who?: string[]; names?: string[]; namesTotal?: number; where?: string; compared?: number; /** what the person left out of the copy */ left?: { path: string; files: number; bytes: number }[]; /** when the second copy's word, that it has read every piece, was last found right (older programs: that it has them) */ second?: number | boolean; /** bytes that came back as a trial, were opened and compared */ fetched?: number; /** everything was read back, and compared with the folder */ read?: boolean; keeps?: boolean; show?: boolean; gently?: boolean;
}
/** How a saved folder stands in its place this moment (away.still). Not asked, or not answered: unsure */
export type Still = "here" | "changed" | "unsure" | "gone";
export interface AwayFolder { folder: string; name: string; computer: string; here: boolean; files: number; bytes: number; at: number; version: string; state: string }

export const count = (n: number, what: string): string => `${n.toLocaleString("en")} ${what}${n === 1 ? "" : "s"}`;
export function at(ms: number, now = Date.now()): string {
  const d = new Date(ms), today = d.toDateString() === new Date(now).toDateString();
  return d.toLocaleString("en-US", { ...(today ? {} : { month: "long", day: "numeric" }), hour: "numeric", minute: "2-digit" });
}

/** Why a folder can't be put away. What this page doesn't know stops it all the same. */
const STOPS: Record<string, string> = {
  place: "This folder can't be closed itself. Choose a folder inside it.",
  synced: "Another program keeps this folder the same on your devices, such as iCloud or Dropbox. Moving it would delete it there too.",
  unsaid: "It can't be told whether another program, such as Dropbox, keeps this folder the same on your devices. If one does, moving it would delete it there too.",
  fixed: "This folder can't be moved by you.",
  unreadable: "Some of it can't be read:",
  owner: "Some of it belongs to another user:",
  rights: "Some files run with special rights, which a copy can't keep:",
  special: "Some entries aren't files, and a copy can't hold them:",
  name: "Some names can't be saved as they are:",
  disk: "Another disk is mounted in it:",
  tied: "A Git repository in it shares its parts with a folder elsewhere:",
  tracked: "A Git repository in a folder above has files of this folder, or can't be asked. With this folder closed, \"git add -A\" there would delete them for everybody who uses that repository.",
  deep: "Some folders lie too deep:",
  many: "It has too many files for one copy.",
  list: "Its list of files is too long for one copy.",
  changing: "Something changed while it was looked at:",
  link: "There's a link in its path, so it isn't certain which folder is meant.",
  network: "It's on a network drive, not on a disk of its computer.",
  kind: "It can't be told what kind of disk it's on.",
  extras: "Some files have tags, access lists or the like, which a copy can't keep, or it can't be told whether they do:",
};
export const stopSays = (w: Named): string => STOPS[w.why] ?? "Something in it can't be closed:";
/** What needs a yes of its own; null: this page doesn't know it, so nobody can say yes to it here. */
export const askSays = (w: Named): string | null => (w.why === "hard" ? `${count(w.n, "file")} ${w.n === 1 ? "has" : "have"} a second name (a hard link). They come back as separate files with the same contents, and need more room then.`
  : w.why === "group" ? `${w.n === 1 ? "1 entry belongs" : `${w.n.toLocaleString("en")} entries belong`} to another group than the files you make. ${w.n === 1 ? "It comes" : "They come"} back in your own group, so others who share ${w.n === 1 ? "it" : "them"} now may not be able to then.` : null);
export const sizeSays = (l: Look): string => `${count(l.files, "file")}, ${sizeText(l.bytes)}.`;
export const outSays = (n: number): string => `${count(n, "link")} ${n === 1 ? "leads" : "lead"} out of the folder or ${n === 1 ? "says" : "say"} its full path. ${n === 1 ? "It comes" : "They come"} back unchanged, and may lead nowhere then.`;
export const roomSays = (l: Look): string => (l.needs === undefined ? "" : l.free === undefined || l.free === null ? `It needs ${sizeText(l.needs)} in Cloud. How much is free there couldn't be told.`
  : l.free < l.needs ? `It needs ${sizeText(l.needs)} in Cloud, and only ${sizeText(l.free)} is free.` : `It needs ${sizeText(l.needs)} in Cloud; ${sizeText(l.free)} is free.`);
export const fits = (l: Look): boolean => l.needs === undefined || l.free === undefined || l.free === null || l.free >= l.needs;
export const WHAT = "Everything in it is saved in Cloud and checked. Until then the folder stays where it is.";
export const READ = "Read everything back first";
/** What that costs, by what was measured there alone. */
export const readSays = (t: Took | undefined, name: string, bytes: number): string => (!fit(t) ? `How long that takes hasn't been measured on ${name} yet.` : `It takes ${long(minutes(t, bytes))} more, by what was measured on ${name}: ${at(t.at)}.`);
export const AGAIN = "A tool can usually make these again. They're saved too, unless you leave them out:";
/** Asked before the yes: only the person knows it of every program there is. A yes ends it. */
export const SAME = "Is this folder kept the same on other devices by another program?", SAME_NO = "No", SAME_YES = "Yes, or I don't know";
export const SAME_ENDS = "Then it can't be closed: it would go there too.";
/** How long it takes, by what was measured on that computer alone. */
export function tookSays(what: "put" | "back", t: Took | undefined, name: string, bytes: number): string {
  const does = what === "put" ? "close" : "open";
  if (!fit(t)) return `How long it takes to ${does} hasn't been measured on ${name} yet.`;
  const of = (b: number) => long(minutes(t, b));
  return `100 GB takes ${of(100 * 2 ** 30)} to ${does}, and this folder ${of(bytes)}, by what was measured on ${name}: ${at(t.at)}.`;
}
/** A number of minutes, as said */
const long = (m: number): string => (m < 1 ? "less than a minute" : m < 90 ? `about ${count(Math.round(m), "minute")}` : m < 2880 ? `about ${count(Math.round(m / 60), "hour")}` : `about ${count(Math.round(m / 1440), "day")}`);
export const LEFT = "What you leave out isn't in the copy.";

const STEPS: Record<string, string> = {
  save: "Saving it in Cloud", read: "Fetching from the copy, to check it", compare: "Comparing the copy with the folder", hold: "Making sure the copy stays", aside: "Setting the folder aside",
  again: "Comparing once more", trash: "Moving the folder to the Trash", remove: "Removing the folder here", ask: "Asking for the copy", fetch: "Fetching the files", links: "Making its links",
};
const WHY: Record<string, string> = {
  changed: "Something in it changed.", busy: "Something is still working in it.", stops: "Something in it can't be closed.", asks: "Something in it needs your yes first.", room: "There isn't enough room in Cloud.",
  disk: "There isn't enough room on this disk.", differs: "The copy wasn't the same as the folder.", unread: "The copy couldn't be read.", names: "Some names differ only in capitals or accents, and can't stand side by side on this disk. Nothing was written over.",
  taken: "There's something in that folder already.", offline: "Cloud couldn't be reached.", late: "It couldn't begin within a day of your yes. It has to be asked again.", unmoved: "The folder couldn't be moved, so it wasn't removed either.", site: "Cloud can't hold folders this way yet. It's saved as before.", ended: "Cloud gives no access to it now.", stop: "You stopped it.",
};
/** What it waits for. `keys`: the page's way to the browsers and the recovery code helps */
export function waitSays(waits: string | undefined): { text: string; keys: boolean } {
  switch (waits) {
    case "browser": return { text: "It waits for one of your account's browsers. Open this page there once, to finish.", keys: false };
    case "code": return { text: "It waits until you have a recovery code and have saved it.", keys: true };
    case "keys": return { text: "It waits until the change to your browsers or recovery code is finished.", keys: true };
    case "copy": return { text: `Saved in Cloud. ${DONT_MOVE} Our second copy isn't there yet.`, keys: false };
    default: return { text: "It waits. Look at that computer to see what for.", keys: false };
  }
}
export const SEEING = "How far is it?";
/** On an agent's request, where nothing asks each moment whether the folder may go: that's said only where it is asked. */
export const SAVED_ASK = "Saved in Cloud and checked. Before you move the folder, look here whether you can:";
export const TRASH_WAITS = "Don't empty the Trash yet: our second copy isn't there yet.";
/** "It's still here, keep saving it", as that computer answered. */
export const keptSays = (r: { saved?: boolean } | null | undefined, compared: number | undefined): string => (r?.saved ? "This folder goes on being saved here."
  : `Nothing saves this folder here now.${compared ? ` Cloud has this folder as it was on ${new Date(compared).toLocaleString("en-US", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}.` : ""} If you turn on saving for it, that begins a new copy, and this one stays.`);
/** Only where it was done */
const READ_BACK = " Everything was fetched and compared with the folder.";
/** What was checked, and no more than the computer said of it */
const checkedSays = (r: Run): string => (r.read ? READ_BACK : r.fetched ? " Every file here had the same contents as in the copy's list." : "") + (typeof r.second === "number" ? " Our second copy has read every piece." : "") + (!r.read && r.fetched ? ` We fetched ${sizeText(r.fetched)} as a trial, and they opened.` : "");
export const MOVE = "You can move this folder to the Trash.";
export const DONT_MOVE = "Don't move it yet.";
/** While it's saved: what this page is still wanted for */
export const KEEP_OPEN = "Keep this page open until it's done: it opens the copy once, with what your account keeps.";
export const NOT_TRIED = "Your recovery code wasn't tried.";
/** The account keeps another password than the computer saved with: that is a fault, and no waiting mends it. */
export const CANT = "Your account can't open this copy: it keeps another password for it than the computer used. The folder stays where it is. Begin again, and if it says so once more, write to help@sagemath.com.";
/** …while the run still waits there */
export const CANT_YET = CANT.replace("Begin again", "Stop this and begin again");
/** What isn't in the copy: beside every word that the folder may go, or is gone. */
export const leftSays = (r: Run): string[] => (r.left?.length ? [`You left out, so it isn't in the copy: ${r.left.slice(0, 5).map((l) => `${l.path} (${count(l.files, "file")}, ${sizeText(l.bytes)})`).join(", ")}${r.left.length > 5 ? `, and ${(r.left.length - 5).toLocaleString("en")} more` : ""}.`] : []);
/** How far it is, or what became of it. Only what the computer said: a state this page doesn't know is said to be unknown. */
export function runSays(r: Run, still: Still = "unsure"): string[] {
  const why = r.why === "password" ? [CANT] : r.why ? [WHY[r.why] ?? "It can't be told why."] : [], second = r.second ? [] : [TRASH_WAITS];
  switch (r.state) {
    case "running": return [`${STEPS[r.step ?? ""] ?? "Working"}…${r.of ? ` ${Math.min(99, Math.floor((100 * (r.done ?? 0)) / r.of))}%` : ""}`, ...(r.kind === "away" && ["save", "read", "compare"].includes(r.step ?? "") ? [KEEP_OPEN] : [])];
    case "waits": return [waitSays(r.waits).text];
    // (only as that computer says so this moment: one of the two sentences, never both)
    case "saved": return still === "gone" ? ["The folder isn't in its place any more. Its copy in Cloud stays.", ...leftSays(r)] : still === "changed" ? [`Changes since ${r.compared ? at(r.compared) : "it was checked"} aren't saved. ${DONT_MOVE}`]
      : [`Saved in Cloud and checked${r.compared ? `: ${at(r.compared)}` : ""}.${checkedSays(r)} Later changes aren't in it. ${NOT_TRIED}`, still === "here" ? MOVE : `${DONT_MOVE} It couldn't be confirmed just now that the copy stays. It's asked again by itself.`, ...leftSays(r)];
    case "trashed": return [`The folder is in the Trash.${r.compared ? ` The copy was checked before: ${at(r.compared)}.` : ""}${checkedSays(r)} Later changes aren't in it.`, ...leftSays(r), ...second];
    case "removed": return ["The folder isn't on its computer any more. You can open it again from Cloud.", ...leftSays(r)];
    case "back": return ["The folder is here again. The copy in Cloud stays."];
    case "stays": return r.why === "password" && r.kind === "away" ? why : [r.kind === "back" ? "It wasn't opened." : "The folder is still in its place, all of it.", ...why];
    case "stopped": return ["It stopped before it was done.", ...why];
    default: return ["It can't be told how far this got. Look at the folder on that computer before you do anything with it.", ...why];
  }
}
/** The steps whose `done` and `of` are bytes. */
const BYTES = new Set(["save", "read", "compare", "again", "fetch"]);
/** How fast it goes and how long this step still takes, from what this computer said of it itself: "" until there are some seconds to go by, or
 *  while nothing moves. */
export function pace(): (r: Run, now: number) => string {
  let step = "", seen: { at: number; done: number }[] = [];
  return (r, now) => {
    if (r.state !== "running" || !BYTES.has(r.step ?? "") || r.done === undefined || !r.of) { step = ""; seen = []; return ""; }
    if (step !== r.step || r.done < (seen.at(-1)?.done ?? 0)) { step = r.step!; seen = []; }
    seen.push({ at: now, done: r.done });
    // (the last half minute: what came before says little of a line that got slower)
    while (seen.length > 2 && now - seen[1].at >= 30_000) seen.shift();
    const s = (now - seen[0].at) / 1000, rate = (r.done - seen[0].done) / s;
    if (!(s >= 5) || !(rate > 0)) return "";
    const left = (r.of - r.done) / rate / 60;
    return `${sizeText(r.done)} of ${sizeText(r.of)}, ${sizeText(rate)} a second now. This step takes ${long(left)} more at that speed.`;
  };
}
export const over = (r: Run): boolean => r.state !== "running" && r.state !== "waits";
