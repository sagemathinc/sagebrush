// The pictures a person's message shows, sent with it to Claude or Codex in the browser (agent-frame-host.ts; the frame,
// web/cloud/linux/src/frame-client.js, gives them to the agent as images, each labelled with its path as the message has
// it). No DOM here.
//
// Which pictures: only this browser's own attachments (/Attachments/<folder>/<name>), and only those the message itself
// names, as the composer writes them (Image: `/Attachments/…`, File: `browser:/Attachments/…`) or as Markdown's image or
// an <img> tag. Never a web address, and never another folder's file: anything else in the message stays words.
import { IMAGE_NAME } from "./image-store";
import { PICTURE_DATA_MAX, type ModelPicture } from "./model-picture";

/** A picture as it goes to the frame: its path as the message names it, and a PNG's or JPEG's base64. */
export type Picture = { name: string; mimeType: "image/png" | "image/jpeg"; data: string };
/** A message's pictures: those read, and those that aren't sent, each with why (the end of a sentence). */
export type MessagePictures = { pictures: Picture[]; left: { name: string; why: string }[] };

// (the port's limits, the frame's the same: frame-client.js)
export const PICTURES_MAX = 8;
export const PICTURES_DATA_MAX = 8 << 20;
/** An attachment's path: a chat's (notebook's, board's) folder and a name, neither hidden, with no control or invisible
 *  characters (it is said to the agent). */
export const PICTURE_NAME = /^\/Attachments\/[A-Za-z0-9_-]{1,64}\/(?!\.)[^/\\\p{C}\p{Zl}\p{Zp}]{1,200}$/u;

/** The attachments `text` shows as pictures, in order, each once. */
export function picturesNamed(text: string): string[] {
  const out = new Set<string>();
  let looked = 0;
  for (const m of text.matchAll(/(?:browser:)?\/Attachments\//g)) {
    // (each one looked at costs little, and a message has few: a long paste full of them isn't gone through)
    if (++looked > 500) break;
    const before = text.slice(Math.max(0, m.index - 1000), m.index), rest = text.slice(m.index, m.index + 700), q = before.at(-1)!;
    let raw: string | undefined, coded = true;
    if (q === "`") { raw = /^[^`\n]+(?=`)/.exec(rest)?.[0]; coded = false; if (raw && !IMAGE_NAME.test(raw)) raw = undefined; }
    else if ((q === '"' || q === "'") && /<img\b[^<>]*\ssrc\s?=\s?$/i.test(before.slice(0, -1))) { const end = rest.indexOf(q); raw = end > 0 ? rest.slice(0, end).replaceAll("&amp;", "&") : undefined; }
    else if (/!\[[^\]\n]*\]\(<$/.test(before)) raw = /^[^<>\n]+(?=>)/.exec(rest)?.[0];
    else if (/!\[[^\]\n]*\]\($/.test(before)) raw = /^(?:[^\s()<>]|\([^\s()<>]*\))+/.exec(rest)?.[0];
    if (!raw) continue;
    // (as a link has it: %20 for a space)
    if (coded) try { raw = decodeURIComponent(raw); } catch { continue; }
    const name = raw.replace(/^browser:/, "");
    if (PICTURE_NAME.test(name)) out.add(name);
  }
  return [...out];
}

/** Those pictures read (`read`: a file's bytes in this browser) and made ready (`ready`: model-picture.ts modelPicture);
 *  null for a message that shows none. Never fails: what can't be read or sent is said in `left`. */
export function messagePictures(text: string, read: (path: string) => Promise<Uint8Array>, ready: (u: Uint8Array, o: { max: number }) => Promise<ModelPicture | { why: string }>): Promise<MessagePictures> | null {
  const names = picturesNamed(text);
  if (!names.length) return null;
  const take = names.slice(0, PICTURES_MAX), max = Math.min(PICTURE_DATA_MAX, Math.floor(PICTURES_DATA_MAX / take.length));
  return (async () => {
    const pictures: Picture[] = [], left: MessagePictures["left"] = [];
    for (const name of take) {
      const p = await read(name).then((u) => ready(u, { max }), () => ({ why: "it couldn't be read: is it still there?" })).catch(() => ({ why: "it couldn't be read" }));
      if ("why" in p) left.push({ name, why: p.why }); else pictures.push({ name, mimeType: p.mimeType, data: p.data });
    }
    for (const name of names.slice(PICTURES_MAX)) left.push({ name, why: `a message brings at most ${PICTURES_MAX}` });
    return { pictures, left };
  })();
}

const isPicture = (p: unknown): p is Picture => {
  const x = p as Picture;
  // (base64 whole, its first bytes the type it says)
  return !!p && typeof p === "object" && typeof x.name === "string" && PICTURE_NAME.test(x.name) && (x.mimeType === "image/png" || x.mimeType === "image/jpeg") &&
    typeof x.data === "string" && x.data.length <= PICTURE_DATA_MAX && x.data.length % 4 === 0 && x.data.startsWith(x.mimeType === "image/png" ? "iVBORw0KGgo" : "/9j/") && /^[A-Za-z0-9+/]+={0,2}$/.test(x.data);
};
/** What the port may carry of a message's pictures, each rebuilt from its checked fields: what isn't one, or is over a
 *  limit, left out and said. The frame refuses a whole turn for one bad picture, so this is as strict as it is. */
export function cleanPictures(m: MessagePictures): MessagePictures {
  const pictures: Picture[] = [], left = [...m.left], seen = new Set<string>();
  let size = 0;
  for (const p of m.pictures) {
    const name = typeof p?.name === "string" && PICTURE_NAME.test(p.name) ? p.name : null;
    if (!isPicture(p) || seen.has(p.name)) { if (name && !seen.has(name)) left.push({ name, why: "it isn't a picture this page may send" }); continue; }
    if (pictures.length >= PICTURES_MAX || size + p.data.length > PICTURES_DATA_MAX) { left.push({ name: p.name, why: "this message's pictures are too large together" }); continue; }
    seen.add(p.name); size += p.data.length;
    pictures.push({ name: p.name, mimeType: p.mimeType, data: p.data });
  }
  return { pictures, left };
}

const some = <T>(a: T[], f: (x: T) => string, sep: string) => a.slice(0, PICTURES_MAX).map(f).join(sep) + (a.length > PICTURES_MAX ? `${sep}and ${a.length - PICTURES_MAX} more` : "");
/** What the agent is told of the pictures that don't come with the message, after the person's words ("" for none). */
export const leftNote = (left: MessagePictures["left"]) => (left.length ? `\n\n[Sagebrush: not shown to you with this message: ${some(left, (x) => `${x.name} (${x.why})`, "; ")}. Say so to the person if it matters.]` : "");
/** What it is told when the frame is an older one that takes no pictures: where to look at them itself. */
export const olderNote = (p: Picture[]) => (p.length ? `\n\n[Sagebrush: this message's pictures didn't come with it. Look at each with the read tool: ${some(p, (x) => `browser:${x.name}`, ", ")}]` : "");
