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
//     file, one of a tool's is had again while this page is open (`held`); one that can't be is a line of words.
// No DOM but for a drawn SVG.
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { fromBase64, imageType } from "../../workspace/image-store";
import { attachmentsNamed, messagePictures, PICTURES_DATA_MAX, PICTURES_MAX, type MessagePictures } from "../../workspace/message-pictures";
import { modelPicture, PICTURE_DATA_MAX, PICTURE_SIDE } from "../../workspace/model-picture";

/** A picture in Pi's transcript (its image block), which it is (`id`), and its file's address, if it has one. */
export type Pic = { type: "image"; mimeType: string; data: string; id?: string; at?: string };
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
/** Reads a file of this browser's: its bytes, and their sha256. */
export type ReadFile = (path: string) => Promise<{ bytes: Uint8Array; sha256: string }>;
const idOf = (path: string, sha: string) => `${path} ${sha}`;
/** The pictures of the person's message `now`, then those of the ones before it (the newest first), eight in all, each
 *  file once; `left`: the message's own that can't be sent, each with why. */
export async function picturesIn(now: string, before: string[], read: ReadFile): Promise<{ pics: Pic[]; left: MessagePictures["left"] }> {
  const pics: Pic[] = [], sha = new Map<string, string>();
  let left: MessagePictures["left"] = [];
  for (const text of [now, ...before]) {
    const got = pics.length < PICTURES_MAX ? await messagePictures(text, async (p) => { const f = await read(p); sha.set(p, f.sha256); return f.bytes; }, modelPicture) : null;
    if (text === now && got) left = got.left;
    for (const p of got?.pictures ?? []) {
      if (pics.length >= PICTURES_MAX || pics.some((x) => x.at === `browser:${p.name}`)) continue;
      const id = idOf(p.name, sha.get(p.name) ?? "");
      hold(id, p);
      pics.push({ type: "image", mimeType: p.mimeType, data: p.data, id, at: `browser:${p.name}` });
    }
  }
  return { pics, left };
}
/** The files' names of the pictures a message shows (those it names as pictures). */
export const picturesNamed = (text: string): string[] => attachmentsNamed(text).filter((x) => x.sure).map((x) => x.name.split("/").pop()!);
/** What a model that can't see is told after a message with pictures. */
export const blindNote = (names: string[]) => `\n\n[Sagebrush: the person's message shows ${names.length === 1 ? "a picture" : `${names.length} pictures`} (${names.slice(0, PICTURES_MAX).join(", ")}${names.length > PICTURES_MAX ? ", …" : ""}). You can't see pictures: say so to the person if it matters, and never describe or guess what ${names.length === 1 ? "it shows" : "they show"}.]`;
/** What the person is told of those that can't be sent: the files' names by why, each reason once. */
export function leftLine(name: string, left: MessagePictures["left"]): string {
  const by = new Map<string, string[]>();
  for (const x of left) by.set(x.why, [...(by.get(x.why) ?? []), `\`${x.name.split("/").pop()!.replace(/`/g, "'")}\``]);
  return `_Not shown to ${name}: ${[...by].map(([why, n]) => `${n.slice(0, 8).join(", ")}${n.length > 8 ? ` and ${n.length - 8} more` : ""} (${why})`).join("; ")}._`;
}
/** A message's content for Pi: its words, then each picture after its address. */
export const withPictures = (text: string, pics: Pic[]) => [{ type: "text" as const, text }, ...pics.flatMap((p) => [{ type: "text" as const, text: `\n[Sagebrush: the picture ${p.at}:]` }, p])];

// ---- a tool's
/** A tool's pictures (PNG or JPEG data URLs) as Pi's image blocks. `at`: the address it was read by. */
export function toolPictures(urls: string[], at?: string): Pic[] {
  return urls.flatMap((u) => {
    const m = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+=*)$/.exec(u);
    if (!m) return [];
    const id = `tool ${Date.now().toString(36)}-${++made}`;
    hold(id, { mimeType: m[1], data: m[2] });
    return [{ type: "image" as const, mimeType: m[1], data: m[2], id, ...(at ? { at } : {}) }];
  });
}
/** A plot as a model is given it (a data URL), from a display's PNG (base64) or SVG (its text), or a file's bytes; or why not. */
export async function plotPicture(p: { png?: string; svg?: string; bytes?: Uint8Array }, signal?: AbortSignal): Promise<string | { why: string }> {
  try {
    const u = p.bytes ?? (p.png !== undefined ? fromBase64(p.png.replace(/\s+/g, ""), 32 << 20)! : await drawnSvg(p.svg ?? ""));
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
/** Whether a file a run saved is a picture a model can be shown. */
export const isPlot = (u: Uint8Array) => !!imageType(u);

// ---- the transcript
type Block = { type?: string; id?: string; at?: string; data?: string };
const blocks = (m: AgentMessage): Block[] => { const c = (m as { content?: unknown }).content; return Array.isArray(c) ? c : []; };
const isPic = (b: Block): b is Pic => b?.type === "image";
const swap = (m: AgentMessage, f: (p: Pic) => unknown): AgentMessage => (blocks(m).some(isPic) ? { ...m, content: blocks(m).map((b) => (isPic(b) ? f(b) : b)) } as AgentMessage : m);
/** What stands for a picture that isn't sent again. */
const words = (p: Pic) => ({ type: "text", text: `[Sagebrush: a picture you were shown here isn't sent again.${p.at ? ` It was ${p.at}: read it, if you can reach it, to see it again.` : ""}]` });
/** The transcript as it's kept with the chat: which picture each was, none of their bytes. */
export const withoutPictures = (s: AgentMessage[]): AgentMessage[] => s.map((m0) => {
  const m = swap(m0, (p) => ({ ...p, data: "" })), d = (m as { details?: { images?: unknown[] } }).details;
  return d?.images?.length ? { ...m, details: { ...d, images: [] } } as AgentMessage : m;
});
/** A kept transcript for the chat's next turn: the last RECENT turns' pictures back in it (an attachment only if its file is
 *  as it was), the others in words. `starts`: whether a message begins a turn. */
export async function recalled(s: AgentMessage[], starts: (m: AgentMessage) => boolean, read: ReadFile): Promise<AgentMessage[]> {
  if (!s.some((m) => blocks(m).some(isPic))) return s;
  const from = s.flatMap((m, i) => (starts(m) ? [i] : [])).at(-RECENT) ?? 0;
  for (const p of s.slice(from).flatMap(blocks).filter(isPic)) {
    const path = p.id?.startsWith("/Attachments/") && p.at?.startsWith("browser:/") ? p.at.slice("browser:".length) : null;
    if (!path || held.has(p.id!)) continue;
    const got = await read(path).then(async (f) => (idOf(path, f.sha256) === p.id ? modelPicture(f.bytes) : null)).catch(() => null);
    if (got && !("why" in got)) hold(p.id!, got);
  }
  return s.map((m, i) => swap(m, (p) => { const h = i >= from && p.id ? held.get(p.id) : null; return h ? { ...p, ...h } : words(p); }));
}
/** What each request of a run is given of its transcript: its newest pictures, REQUEST_MAX at most. As it begins,
 *  no more are left out than must be; later in it a few go at once, and stay out: what's before them is the same from one
 *  request to the next, as a provider's cache needs it. */
export function newestPictures(): (s: AgentMessage[]) => AgentMessage[] {
  // (how many are out, counted from the start: a run's transcript only grows, and one file may be in it more than once)
  let out = 0, begun = false;
  return (s) => {
    const all = s.flatMap(blocks).filter(isPic);
    let n = all.length - out, data = all.slice(out).reduce((a, p) => a + p.data.length, 0);
    const most = begun ? REQUEST_MAX - CALL_MAX : REQUEST_MAX, weight = begun ? REQUEST_DATA * 0.75 : REQUEST_DATA;
    begun = true;
    if (n > REQUEST_MAX || data > REQUEST_DATA) while (n > 1 && (n > most || data > weight)) { data -= all[out++].data.length; n--; }
    let i = 0;
    return out ? s.map((m) => swap(m, (p) => (i++ < out ? words(p) : p))) : s;
  };
}
