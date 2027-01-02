// What a sign-out takes that is only in this browser and isn't sent or saved: text typed in files and notebooks, and messages,
// answers, posts and notes for the person's computers. Read where each kind is kept, on any page, for the question before it
// (../account.ts). What is another account's stays for that account (sign-out.ts): told is that there is some, and nothing more of it.
import { accountHash } from "../../sync-protocol/protocol";
import { gatherPresence } from "../../shell/presence";
import { accountsSeen, hiddenLongOf } from "../signed-in";
import { within } from "../../board/idb-open";
import { asideHere } from "./aside";
import { readSent } from "./sent-record";
import { texTyped } from "./tex-typed";
import { BOARD_DRAFTS, DRAFT_LOCK, DRAFT_OF, DRAFT_SETTLED, DRAFTS_KEY, draftOwner, draftTag, FILE_KEPT_PREFIX, HOST_ANSWERS, HOST_DRAFT, HOST_EARLY, HOST_NEW, HOST_SENT, HOSTS_KEY, isHostChat, isNewHostChat, NOTE_DRAFTS, ownerNow, typedHiddenLong, typedIn, UNSAVED_PREFIX } from "./sign-out";

/** A file or notebook with such text: its name, the folder it's in and the computer, where known. */
export type Typed = { name: string; folder: string; on: string; /** its place and path, where known */ at?: string };
export type Going = { files: Typed[]; messages: number; sent: number; answers: number; posts: number; notes: number;
  /** the whiteboards open elsewhere whose last words may not be saved */ boards: string[]; /** there is some of another account's, which stays */ others: boolean };

const said = (v: unknown) => typeof v === "string" && !!v.trim();
/** A record as it's kept; one that is there and can't be understood throws, as a storage that can't be read does. */
const record = (s: Storage, k: string, list: boolean): any => {
  const t = s.getItem(k), v = t === null ? null : JSON.parse(t);
  if (v === null) return list ? [] : {};
  if (typeof v !== "object" || Array.isArray(v) !== list) throw new Error(`${k} can't be read`);
  return v;
};

/** null: it can't be told. `asks`: My files asks about what is open of it elsewhere itself, so only the computers' whiteboards
 *  are named here, each with something typed in an open note. Else every whiteboard another page has open. `whole`: its files that may be open are named as well; else they're left out, for one that is let go of
 *  becomes a copy, and this is asked again after that. */
export async function goingHere(asks = true, whole = true): Promise<Going | null> {
  const host = (p: unknown) => typeof p === "string" && p.startsWith("machine:"), files = new Map<string, Typed>();
  const shown = gatherPresence(() => []).then((r) => r.procs.filter((x) => x.kind === "board" && (!asks || x.state === "typing")).map((x) => x.path?.split("/").pop()?.replace(/\.board\.json$/i, "") || x.name.replace(/\.board\.json$/i, "")), () => []);
  let others = false, held: Set<string> | null = null;
  // (no answer, or none of these here: as if each page were closed, so its file is named)
  if (!whole) try { held = new Set(((await within(navigator.locks.query(), 1000, null))?.held ?? []).map((l) => l.name ?? "")); } catch {}
  try {
    // (this browser's files and computers may still be the last account's, a moment after another one signed in)
    const owner = ownerNow(), now = accountsSeen().who, notTheirs = owner !== null && (await accountHash(owner)) !== now;
    /** whether what says it is of account `of` ("": it doesn't say) is the person's here */
    const its = (of: unknown) => { const says = typeof of === "string" && !!of; if (notTheirs && !says) throw new Error("whose is it?"); const yes = !says || (!notTheirs && of === owner); if (!yes) others = true; return yes; };
    const hosts: { id?: unknown; name?: unknown }[] = record(localStorage, HOSTS_KEY, true);
    for (const [s, prefix] of [[localStorage, FILE_KEPT_PREFIX], [sessionStorage, UNSAVED_PREFIX]] as const) for (const k of Object.keys(s)) {
      if (!k.startsWith(prefix)) continue;
      const t = typedIn(k, prefix, s), id = typeof t.id === "string" ? t.id : "", at = typeof t.at === "number" ? t.at : Infinity, path = String(t.path ?? "");
      // (one past its 30 days is offered to nobody any more: agents/page/kept-files.ts)
      if (!t.read || !(host(t.place) || host(t.from) || t.of) || (typeof t.of === "string" && t.of ? hiddenLongOf(at, t.of) : typedHiddenLong(at))) continue;
      // (in its file since, or let go of)
      const tag = draftTag(id, FILE_KEPT_PREFIX + JSON.stringify([t.place, t.path, id]));
      if (id && Number(localStorage.getItem(DRAFT_SETTLED + tag) ?? 0) >= at) continue;
      if (t.of ? t.of !== now : !its("")) { others = true; continue; }
      if (!whole && t.place === "browser" && (held?.has(DRAFT_LOCK + tag) || held?.has(DRAFT_LOCK + id))) continue;
      const on = host(t.place) ? hosts.find((h) => `machine:${h?.id}` === t.place)?.name : "", named = typeof t.name === "string" && t.name, file = JSON.stringify([t.place, t.path]);
      files.set(file, { name: named || path.split("/").pop() || "a file", folder: named || !path.startsWith("/") ? "" : path.slice(0, path.lastIndexOf("/")) || "/", on: typeof on === "string" ? on : "" });
    }
    // ---- typed in the computers' .tex files: the LaTeX editor keeps it by itself
    const ids = hosts.flatMap((h) => (typeof h?.id === "string" ? [h.id] : []));
    for (const d of await texTyped(ids, [...(now ? [now] : []), ""])) if (d.of || its("")) {
      const on = hosts.find((h) => h?.id === d.id)?.name;
      files.set(JSON.stringify([`machine:${d.id}`, d.path]), { name: d.path.split("/").pop() || "a file", folder: d.path.slice(0, d.path.lastIndexOf("/")) || "/", on: typeof on === "string" ? on : "" });
    }
    // ---- set aside, and not put back yet
    const aside = asideHere(), waits = aside.filter((x) => x.of === owner && !notTheirs);
    if (aside.length > waits.length) others = true;
    for (const x of waits) if (x.what === "file") {
      const [place, path] = JSON.parse(x.name.slice(FILE_KEPT_PREFIX.length)), on = hosts.find((h) => `machine:${h?.id}` === place)?.name;
      files.set(JSON.stringify([place, path]), { name: x.v.name || String(path).split("/").pop() || "a file", folder: x.v.name ? "" : String(path).slice(0, String(path).lastIndexOf("/")), on: typeof on === "string" ? on : "" });
    }
    const apart = (what: string) => waits.filter((x) => x.what === what).length;
    // ---- for the computers' chats (this browser's own chats keep their drafts)
    const ofHost = (id: unknown) => typeof id === "string" && (isHostChat(id) || isNewHostChat(id)), drafts = new Map<string, string>();
    const d = record(localStorage, DRAFTS_KEY, false);
    for (const [id, text] of Object.entries(d)) if (!id.startsWith(DRAFT_OF) && ofHost(id) && said(text) && its(draftOwner(d, id))) drafts.set(id, text as string);
    // (words for a chat that isn't made yet are each a message)
    let n = 0;
    for (const e of record(localStorage, HOST_EARLY, true)) if (said(e?.text) && (!e.chat || ofHost(e.chat)) && its(e.of)) drafts.set(e.chat || `new ${n++}`, e.text);
    const all: any[] = record(localStorage, HOST_SENT, true), still = (x: any) => !x?.done && !x?.taken && said(x?.text);
    if (all.some((x) => still(x) && (notTheirs || (!!x.of && x.of !== owner)))) others = true;
    // (one that came back to its chat's box is the draft there, once)
    const sent = notTheirs ? [] : readSent().filter((x) => still(x) && (x.doubt !== undefined || x.held !== undefined || !drafts.get(x.chat)?.includes(x.text)));
    const known = new Set(all.map((x) => x?.id));
    for (const x of [...record(localStorage, HOST_NEW, true), ...record(sessionStorage, HOST_DRAFT, true)]) if (said(x?.sent?.text) && !known.has(x.sent.id) && its("")) { known.add(x.sent.id); drafts.set(`sent ${x.sent.id}`, x.sent.text); }
    const answers = Object.values(record(localStorage, HOST_ANSWERS, false)).filter((k: any) => (said(k?.text) || k?.picks?.length > 0) && !(k.sent?.went && !k.sent.lost) && its(k.of)).length;
    // ---- this tab's own (a new post's title and text are one)
    const posts = new Set(Object.entries(record(sessionStorage, BOARD_DRAFTS, false)).filter(([k, v]) => /(^|\/)(text|title)$/.test(k) && said(v) && its("")).map(([k]) => k.slice(0, k.lastIndexOf("/")))).size;
    const notes = Object.values(record(sessionStorage, NOTE_DRAFTS, false)).filter((v: any) => ["description", "body"].some((f) => said(v?.[f])) && its("")).length;
    return { files: [...files].map(([at, f]) => ({ ...f, at })).sort((a, b) => a.name.localeCompare(b.name) || a.folder.localeCompare(b.folder)), messages: drafts.size, sent: sent.length, answers, posts: posts + apart("post"), notes: notes + apart("note"), boards: [...new Set(await shown)].sort(), others };
  } catch { return null; }
}
