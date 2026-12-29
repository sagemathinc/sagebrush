// Pictures for the open models in this browser (open-model.ts, pi-harness.ts): what a model that sees pictures is sent,
// and what one that can't is told.
//   - The person's: this browser's attachments their message shows (workspace/message-pictures.ts), each drawn afresh and
//     made smaller (workspace/model-picture.ts), after their words. A model taking a chat over gets the last few
//     messages' too.
//   - Its own: a picture or a notebook's saved plots it reads (file-tools.ts), and the plots a run of Python shows or
//     saves (py-tools.ts), with that tool's answer.
//   - Every request holds the pictures of this turn and of the RECENT turns before it, REQUEST_MAX at most (the newest);
//     an older one is a line of words, so a long chat doesn't pay for all of them again and again.
//   - The transcript kept with the chat has no picture in it, only which it was: an attachment is read again from its
//     file, and so is one a tool read or saved, by the chat's own tools (so only where it may read now); any other of a
//     tool's is had again while this page is open (`held`). A file that has changed since isn't the picture shown then:
//     that one, and one that can't be had, is a line of words.
//   - A model taking a chat over is given a picture as old as it is, and only as it was: the turn keeps what its message
//     showed (open-model.ts, omPictures). One whose model is said to see pictures only later gets the recent ones then.
// No DOM but for a drawn SVG.
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { SVG_MAX_BYTES } from "../../image-size";
import { fromBase64, imageType } from "../../workspace/image-store";
import { PICTURES_DATA_MAX, PICTURES_MAX } from "../../workspace/message-picture-limits";
import type * as Message from "../../workspace/message-pictures";
import type { MessagePictures } from "../../workspace/message-pictures";
import { modelPicture, PICTURE_DATA_MAX, PICTURE_SIDE } from "../../workspace/model-picture";

/** A picture in Pi's transcript (its image block), which it is (`id`), and its file's address, if it has one (`plot`: which of
 *  a notebook's saved plots). `old`: the turns there were since it was shown, when this message was sent (a takeover's);
 *  `now`: an earlier message's whose file may have changed since. */
export type Pic = { type: "image"; mimeType: string; data: string; id?: string; at?: string; plot?: number; old?: number; now?: true; /** no request that had it was answered: the model hasn't seen it (newestPictures) */ unseen?: true };
/** The turns before this one whose pictures are sent again. */
export const RECENT = 3;
/** The most pictures in one request, and their base64 characters together; over either, the oldest go
 *  (one message brings half of it at most, so what was just sent stays). */
export const REQUEST_MAX = 2 * PICTURES_MAX, REQUEST_DATA = 2 * PICTURES_DATA_MAX;
/** The most pictures one tool call gives. */
export const CALL_MAX = 4;

// ---- those at hand in this page, by id: the ones not asked for the longest go first
const HELD_MAX = 48 << 20;
const held = new Map<string, { mimeType: string; data: string }>();
let size = 0, made = 0;
function hold(id: string, p: { mimeType: string; data: string }) {
  size += p.data.length - (held.get(id)?.data.length ?? 0);
  held.delete(id); held.set(id, { mimeType: p.mimeType, data: p.data });
  for (const [k, x] of held) { if (size <= HELD_MAX || k === id) break; size -= x.data.length; held.delete(k); }
}
/** A page just opened has none (a test's reload). */
export const forgetHeld = () => { held.clear(); size = 0; };

// ---- the person's
/** What reads a message's pictures (workspace/message-pictures.ts): the page's own, handed to openModels, as it brings the
 *  Markdown reader, which the page has already and this chunk shouldn't have again. None: a message's pictures stay words. */
export type MessageReader = Pick<typeof Message, "attachmentsNamed" | "messagePictures" | "readNamed" | "leftNote">;
let reader: MessageReader | null = null;
export const readsWith = (r?: MessageReader) => { reader = r ?? null; };
const attachmentsNamed = (text: string) => reader?.attachmentsNamed(text) ?? [];
export const leftNote = (left: MessagePictures["left"]) => reader?.leftNote(left) ?? "";
/** Reads a file of this browser's: its bytes, and their sha256. */
export type ReadFile = (path: string) => Promise<{ bytes: Uint8Array; sha256: string }>;
const idOf = (path: string, sha: string) => `${path} ${sha}`;
/** An earlier message: its text, the turns since (1: the last one), and what its pictures were then (by id; undefined: not
 *  known, another agent's turn or a chat of before that was kept). */
export type Earlier = { text: string; old: number; shown?: string[] };
/** The pictures of the person's message `now` (eight at most), after those of the ones before it (`before`: the newest
 *  first), as many as a request holds, each file once; `left`: the message's own that can't be sent, each with why; `ids`: what its files are now; `changed`: the
 *  addresses of the earlier ones left out, their files not what they were. `has`: those the transcript has already (by id). */
export async function picturesIn(now: string, before: Earlier[], read: ReadFile, has = new Set<string>()): Promise<{ pics: Pic[]; left: MessagePictures["left"]; ids: string[]; changed: string[] }> {
  let pics: Pic[] = [];
  const ids: string[] = [], changed = new Set<string>();
  let left: MessagePictures["left"] = [];
  for (const m of [{ text: now, old: 0, shown: undefined }, ...before] as Earlier[]) {
    if (pics.length >= REQUEST_MAX) break;
    const its: Pic[] = [], other = new Set<string>(), sha = new Map<string, string>(), had = (p: string) => pics.some((x) => x.at === `browser:${p}`);
    const got = await reader?.messagePictures(m.text, async (p) => {
      const same = (id: string) => { if (m.shown && !m.shown.includes(id)) { if (m.shown.some((x) => x.startsWith(`${p} `))) changed.add(`browser:${p}`); else other.add(p); throw new Error("changed"); } };
      const f = await read(p).catch((e) => { same(""); throw e; }), id = idOf(p, f.sha256);
      if (!m.old) ids.push(id);
      same(id); sha.set(p, f.sha256);
      return f.bytes;
    }, modelPicture);
    if (!m.old && got) left = got.left;
    for (const x of got?.left ?? []) if (other.has(x.name)) changed.add(`browser:${x.name}`);
    for (const p of got?.pictures ?? []) {
      if (pics.length + its.length >= REQUEST_MAX || had(p.name)) continue;
      const id = idOf(p.name, sha.get(p.name) ?? "");
      if (m.old && has.has(id)) continue;
      hold(id, p);
      its.push({ type: "image", mimeType: p.mimeType, data: p.data, id, at: `browser:${p.name}`, ...(m.old ? { old: m.old, ...(m.shown ? {} : { now: true as const }) } : {}) });
    }
    // (the oldest first, as in a transcript: what must be left out of a request is what's first)
    pics = [...its, ...pics];
  }
  return { pics, left, ids: [...new Set(ids)], changed: [...changed].filter((a) => !pics.some((x) => x.at === a)) };
}
/** What the pictures a message names are now, for a model that isn't given them (by id; one that can't be read: left out). */
export async function idsIn(text: string, read: ReadFile): Promise<string[]> {
  const out: string[] = [];
  for (const x of attachmentsNamed(text).filter((x) => x.sure).slice(0, PICTURES_MAX)) await reader!.readNamed(x, read).then((f) => out.push(idOf(f.name, f.got.sha256)), () => {});
  return out;
}
/** Those of `ids` that `text` names. */
export const idsOf = (text: string, ids: string[]): string[] => { const names = attachmentsNamed(text).flatMap((x) => [x.name, x.raw ?? x.name]); return ids.filter((id) => names.some((n) => id.startsWith(`${n} `))); };
/** What a model taking a chat over is told of earlier pictures it isn't given. */
export const changedNote = (at: string[]) => (at.length ? `\n\n[Sagebrush: not shown to you, as the file has changed or gone since it was in an earlier message: ${at.slice(0, PICTURES_MAX).join(", ")}${at.length > PICTURES_MAX ? ", …" : ""}.]` : "");
/** The files' names of the pictures a message shows (those it names as pictures). */
export const picturesNamed = (text: string): string[] => attachmentsNamed(text).filter((x) => x.sure).map((x) => (x.raw ?? x.name).split("/").pop()!);
/** What a model that can't see is told after a message with pictures. */
export const blindNote = (names: string[]) => `\n\n[Sagebrush: the person's message shows ${names.length === 1 ? "a picture" : `${names.length} pictures`} (${names.slice(0, PICTURES_MAX).join(", ")}${names.length > PICTURES_MAX ? ", …" : ""}). You can't see pictures: say so to the person if it matters, and never describe or guess what ${names.length === 1 ? "it shows" : "they show"}.]`;
/** What the person is told of those that can't be sent: the files' names by why, each reason once. */
export function leftLine(name: string, left: MessagePictures["left"]): string {
  const by = new Map<string, string[]>();
  for (const x of left) by.set(x.why, [...(by.get(x.why) ?? []), `\`${x.name.split("/").pop()!.replace(/`/g, "'")}\``]);
  return `_Not shown to ${name}: ${[...by].map(([why, n]) => `${n.slice(0, 8).join(", ")}${n.length > 8 ? ` and ${n.length - 8} more` : ""} (${why})`).join("; ")}._`;
}
/** A message's content for Pi: its words, then each picture after its address. */
export const withPictures = (text: string, pics: Pic[]) => [{ type: "text" as const, text }, ...pics.flatMap((p) => [{ type: "text" as const, text: `\n[Sagebrush: the picture ${p.at}${p.old ? ", from an earlier message" : ""}${p.now ? ", as its file is now (it may have changed since)" : ""}:]` }, p])];

// ---- a tool's
const DATA_URL = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+=*)$/;
/** What a picture a tool read or saved is known by: its file's sha256 (and which of a notebook's plots). */
export const fileId = (sha256: string, plot = 0) => `file ${sha256} ${plot}`;
export const shaOf = async (u: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", u as BufferSource)), (x) => x.toString(16).padStart(2, "0")).join("");
/** A tool's pictures (PNG or JPEG data URLs) as Pi's image blocks. `at`: the address it was read by; `kept`: those of
 *  them that are a file's, by their place. */
export function toolPictures(urls: string[], at?: string, kept: ({ at: string; id: string; plot?: number } | null)[] = []): Pic[] {
  return urls.flatMap((u, i) => {
    const m = DATA_URL.exec(u);
    if (!m) return [];
    const k = kept[i], id = k?.id ?? `tool ${Date.now().toString(36)}-${++made}`, its = k?.at ?? at;
    hold(id, { mimeType: m[1], data: m[2] });
    return [{ type: "image" as const, mimeType: m[1], data: m[2], id, ...(its ? { at: its } : {}), ...(k?.plot ? { plot: k.plot } : {}) }];
  });
}
/** A plot as a model is given it (a data URL), from a display's PNG (base64) or SVG (its text), or a file's bytes; or why not. */
export async function plotPicture(p: { png?: string; svg?: string; bytes?: Uint8Array }, signal?: AbortSignal): Promise<string | { why: string }> {
  try {
    const u = p.bytes ?? (p.png !== undefined ? fromBase64(p.png.replace(/\s+/g, ""), 32 << 20) : await drawnSvg(p.svg ?? ""));
    if (!u) return { why: "it's damaged" };
    const got = await modelPicture(u, { max: PICTURE_DATA_MAX, signal });
    return "why" in got ? got : `data:${got.mimeType};base64,${got.data}`;
  } catch { return { why: "it can't be drawn" }; }
}
/** An SVG drawn as a PNG on white (in an <img>: no script of it runs, and nothing it names is fetched). */
async function drawnSvg(svg: string): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })), img = new Image();
  try {
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth || 640, h0 = img.naturalHeight || 480, k = Math.min(2, PICTURE_SIDE / Math.max(w0, h0));
    const cv = new OffscreenCanvas(Math.max(1, Math.round(w0 * k)), Math.max(1, Math.round(h0 * k))), g = cv.getContext("2d")!;
    g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(img, 0, 0, cv.width, cv.height);
    return new Uint8Array(await (await cv.convertToBlob({ type: "image/png" })).arrayBuffer());
  } finally { URL.revokeObjectURL(url); }
}
/** A file as a picture a model can be shown (by its bytes; an SVG by its name too), for plotPicture; null: it's none. */
export function plotOf(name: string, u: Uint8Array): { bytes: Uint8Array } | { svg: string } | null {
  if (imageType(u)) return { bytes: u };
  return /\.svg$/i.test(name) && u.length <= SVG_MAX_BYTES ? { svg: new TextDecoder().decode(u) } : null;
}

// ---- the transcript
type Block = { type?: string; id?: string; at?: string; data?: string };
const blocks = (m: AgentMessage): Block[] => { const c = (m as { content?: unknown }).content; return Array.isArray(c) ? c : []; };
const isPic = (b: Block): b is Pic => b?.type === "image";
const swap = (m: AgentMessage, f: (p: Pic) => unknown): AgentMessage => (blocks(m).some(isPic) ? { ...m, content: blocks(m).map((b) => (isPic(b) ? f(b) : b)) } as AgentMessage : m);
/** What stands for a picture that isn't sent again. */
const words = (p: Pic) => ({ type: "text", text: p.unseen ? `[Sagebrush: a picture that was not shown to you: no room for it in the request, or no answer came. Never guess what it shows.${p.at ? ` It is ${p.at}${p.plot ? `, its saved plot ${p.plot}` : ""}: read it${p.plot ? ` with plot: ${p.plot}` : ""} again, a few at a time, to see it.` : ""}]` : `[Sagebrush: a picture you were shown here isn't sent again.${p.at ? ` It was ${p.at}${p.plot ? `, its saved plot ${p.plot}` : ""}: read it${p.plot ? ` with plot: ${p.plot}` : ""}, if you can reach it, to see it again.` : ""}]` });
/** The transcript as it's kept with the chat: which picture each was, none of their bytes. */
export const withoutPictures = (s: AgentMessage[]): AgentMessage[] => s.map((m0) => {
  const m = swap(m0, (p) => ({ ...p, data: "" })), d = (m as { details?: { images?: unknown[] } }).details;
  return d?.images?.length ? { ...m, details: { ...d, images: [] } } as AgentMessage : m;
});
// (what a message with pictures told a model that couldn't see them (blindNote), and what read told it of one)
const BLIND = /\n\n\[Sagebrush: the person's message shows (?:a picture|\d+ pictures) \([^\n]*?\)\. You can't see pictures: say so to the person if it matters, and never describe or guess what (?:it shows|they show)\.\]/g;
export const BLIND_READ = "You can't see pictures here, so you know only this about it: never describe what it shows.";
/** A kept transcript of a model said to see pictures only since: no longer told that it can't (picturesIn brings the recent ones). */
export const unblinded = (s: AgentMessage[]): AgentMessage[] => s.map((m) => {
  const c = (m as { content?: unknown }).content;
  const now = (t: string) => t.replace(BLIND, "\n\n[Sagebrush: You weren't shown this message's pictures when it came.]").replace(BLIND_READ, "You couldn't see pictures then: read it again to see it.");
  return (typeof c === "string" ? { ...m, content: now(c) } : Array.isArray(c) ? { ...m, content: c.map((b) => (typeof b?.text === "string" ? { ...b, text: now(b.text) } : b)) } : m) as AgentMessage;
});
/** The pictures a transcript has, by id. */
export const idsHeld = (s: AgentMessage[]): Set<string> => new Set(s.flatMap(blocks).filter(isPic).flatMap((p) => (p.id ? [p.id] : [])));
/** Reads a tool's picture again from its file, if that's as it was (file-tools.ts picture): a data URL, or null. */
export type ReadAgain = (p: { at: string; id: string; plot?: number }) => Promise<string | null>;
/** How long a chat's next turn waits at most for the files of a tool's pictures (ms): they may be on another machine. */
const AGAIN_MS = 8000;
/** A kept transcript for the chat's next turn: the last RECENT turns' pictures back in it (a file's only if it's
 *  as it was), the others in words. `starts`: whether a message begins a turn. */
export async function recalled(s: AgentMessage[], starts: (m: AgentMessage) => boolean, read: ReadFile, again?: ReadAgain, ms = AGAIN_MS): Promise<AgentMessage[]> {
  if (!s.some((m) => blocks(m).some(isPic))) return s;
  // (how many turns ago each message was, this one's not counted)
  let ago = 1;
  const age = new Array<number>(s.length);
  for (let i = s.length - 1; i >= 0; i--) { age[i] = ago; if (starts(s[i])) ago++; }
  const recent = (i: number, p: Pic) => age[i] + (p.old ?? 0) <= RECENT;
  const wanted = s.flatMap((m, i) => blocks(m).filter(isPic).filter((p) => recent(i, p)));
  let late: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<null>((r) => { late = setTimeout(() => r(null), ms); });
  await Promise.all([...new Map(wanted.filter((p) => p.id?.startsWith("file ") && p.at && !held.has(p.id)).map((p) => [p.id!, p])).values()].map(async (p) => {
    const m = DATA_URL.exec((again && await Promise.race([again({ at: p.at!, id: p.id!, plot: p.plot }).catch(() => null), over])) || "");
    if (m) hold(p.id!, { mimeType: m[1], data: m[2] });
  }));
  clearTimeout(late);
  for (const p of wanted) {
    const path = p.id?.startsWith("/Attachments/") && p.at?.startsWith("browser:/") ? p.at.slice("browser:".length) : null;
    if (!path || held.has(p.id!)) continue;
    const got = await read(path).then(async (f) => (idOf(path, f.sha256) === p.id ? modelPicture(f.bytes) : null)).catch(() => null);
    if (got && !("why" in got)) hold(p.id!, got);
  }
  return s.map((m, i) => swap(m, (p) => { const h = recent(i, p) && p.id ? held.get(p.id) : null; return h ? { ...p, ...h } : words(p); }));
}
/** Whether this is something the model said or called: a reply that failed, came back empty, or is only thinking (which
 *  isn't kept for it as an answer), is no sign that it has seen what its request had. */
function replied(m: AgentMessage): boolean {
  const x = m as { role?: string; stopReason?: string };
  return x.role === "assistant" && x.stopReason !== "error" && x.stopReason !== "aborted" && (blocks(m) as { type?: string; text?: string }[]).some((b) => b.type === "toolCall" || (b.type === "text" && !!b.text?.trim()));
}
/** What each request of a run is given of its transcript: its newest pictures without a gap, REQUEST_MAX at most (one too
 *  heavy ends it: a smaller one before it stays out too). As it begins, no more are left out than must be; later in it a few
 *  go at once, and stay out (one it hasn't seen only where it doesn't fit): what's before them is the same from one request to
 *  the next, as a provider's cache needs it. In the place of each it's said whether the model has seen it: only once a request
 *  that had it was answered. `sees`: whether the requests have pictures at all. `over`: the run has ended, with this. */
export function newestPictures(sees = true): ((s: AgentMessage[]) => AgentMessage[]) & { over(s: AgentMessage[]): void } {
  // (which are out: one file may be in it more than once)
  const out = new WeakSet<Pic>(); let begun = false;
  // (the pictures of the request before, and the last reply there was then)
  let had: Pic[] = [], was: AgentMessage | undefined;
  const lastOf = (s: AgentMessage[]) => s.findLast((m) => (m as { role?: string }).role === "assistant");
  /** What's known since the request before: its pictures are seen if it was answered; what came after the model's last real reply isn't. */
  const over = (s: AgentMessage[]): Set<Pic> => {
    const last = lastOf(s), fresh = new Set(s.slice(s.findLastIndex(replied) + 1).flatMap(blocks).filter(isPic));
    if (last && last !== was && replied(last)) for (const p of had) delete p.unseen;
    for (const p of fresh) p.unseen = true;
    had = []; was = last;
    return fresh;
  };
  return Object.assign((s: AgentMessage[]) => {
    const all = s.flatMap(blocks).filter(isPic), fresh = over(s), left = all.filter((p) => !out.has(p));
    let n = left.length, data = left.reduce((a, p) => a + p.data.length, 0), i = 0;
    const most = begun ? REQUEST_MAX - CALL_MAX : REQUEST_MAX, weight = begun ? REQUEST_DATA * 0.75 : REQUEST_DATA;
    begun = true;
    if (n > REQUEST_MAX || data > REQUEST_DATA) while (n > 1 && (n > REQUEST_MAX || data > REQUEST_DATA || ((n > most || data > weight) && !fresh.has(left[i])))) { const p = left[i++]; out.add(p); data -= p.data.length; n--; }
    if (sees) had = left.slice(i);
    return left.length < all.length || i ? s.map((m) => swap(m, (p) => (out.has(p) ? words(p) : p))) : s;
  }, { over: (s: AgentMessage[]) => void over(s) });
}
