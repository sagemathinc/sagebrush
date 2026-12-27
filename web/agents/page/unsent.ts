// What the person wrote for this browser's computers and hasn't sent or saved there: one list, for the notice that shows it
// while nobody is signed in, and for the question before it's all taken out of this browser (signed-out.ts).
// - It is read where each kind is kept, as it is now: what goes from there (another account's sign-in, a sign-out) is gone
//   from here too, and nothing of it has a second copy.
// - Notes and posts are the tab's own (sessionStorage): those begun in another tab aren't known here.
import { readSent } from "../../workspace/hostlink/sent-record";
import { BOARD_DRAFTS, HOST_NEW, NOTE_DRAFTS } from "../../workspace/hostlink/sign-out";
import { unsentOnHosts } from "./drafts";
import { filesUnsaved } from "./kept-files";
import { answersKept } from "./questions";

const inTab = (k: string): [string, unknown][] => { try { const v = JSON.parse(sessionStorage.getItem(k) ?? "{}"); return v && typeof v === "object" ? Object.entries(v) : []; } catch { return []; } };
const newWaiting = () => { try { const v = JSON.parse(localStorage.getItem(HOST_NEW) ?? "[]"); return Array.isArray(v) ? v.reduce((n, x) => n + (typeof x?.waits === "number" ? 1 + (Array.isArray(x.later) ? x.later.length : 0) : 0), 0) : 0; } catch { return 0; } };
const said = (v: unknown) => typeof v === "string" && !!v.trim();
/** `<chat>` or `<chat>/<question>`, and the person's words for it, to be copied; "": there's nothing of theirs in it. */
export const wordsFor = (key: string): string => (key.includes("/") ? answersKept().get(key) : unsentOnHosts().get(key)) ?? "";

/** All of it in words, each thing named; "": nothing. */
export function unsentSaid(): string {
  const drafts = unsentOnHosts(), n = (k: number, one: string, more: string) => (k ? [k === 1 ? one : `${k} ${more}`] : []);
  // (one that comes back to its chat's box as it got no answer is that draft, once)
  const its = readSent().filter((x) => !x.done && !x.taken && !drafts.get(x.chat)?.includes(x.text)), sent = its.filter((x) => x.held === undefined).length;
  // (and those that wait for their host, a new chat's first one too)
  const waits = its.length - sent + newWaiting();
  // (a new post's title and text are one; an edited one is its thread's and its own)
  const posts = new Set(inTab(BOARD_DRAFTS).filter(([k, v]) => /(^|\/)(text|title)$/.test(k) && said(v)).map(([k]) => k.slice(0, k.lastIndexOf("/")))).size;
  const notes = inTab(NOTE_DRAFTS).filter(([, v]) => !!v && typeof v === "object" && ["description", "body"].some((f) => said((v as Record<string, unknown>)[f]))).length;
  const files = filesUnsaved(), shown = files.slice(0, 10), rest = files.length - shown.length;
  const all = [...n(drafts.size, "a message", "messages"), ...n(waits, "a message waiting for its host", "messages waiting for their host"), ...n(sent, "a sent message with no answer yet", "sent messages with no answer yet"), ...n(answersKept().size, "an answer", "answers"), ...n(posts, "a post", "posts"), ...n(notes, "a note", "notes"),
    ...(files.length ? [`your changes to ${list([...shown, ...n(rest, "1 more file", "more files")])}`] : [])];
  return all.length ? list(all) : "";
}
const list = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
