// The pictures a person's message shows, sent with it to Claude or Codex in the browser (agent-frame-host.ts; the frame,
// web/cloud/linux/src/frame-client.js, gives them to the agent as images, each labelled with its path as the message has
// it). No DOM here.
//
// Which pictures: only this browser's own attachments (/Attachments/<folder>/<name>), and only those the message itself
// names, as the composer writes them (Image: `/Attachments/…`, File: `browser:/Attachments/…`) or as Markdown's image or
// an <img> tag. Never a web address, and never another folder's file: anything else in the message stays words.
import type { Token } from "marked";
import { newLexer } from "../markdown-lexer";
import { masked } from "../markdown-scan";
import { ATTR, decodeEntities, TAG } from "../safe-markup";
import { IMAGE_NAME, imageType } from "./image-store";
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

/** What the composer writes before an attached file's address, at the start of a line (web/agents/attach.ts). */
const FILE_LINE = /(?:^|\n)[ \t]*File: $/;
/** The most files read only to see whether they are pictures: those attached as files, their names not a picture's. */
const FILES_LOOKED = 100;

/** The attachments `text` shows, in order, each once: read as the chat draws the message (markdown.ts, the same lexer), so
 *  an address is what Markdown or HTML makes of it. `sure`: it's shown as a picture, or named as one; else it's a file
 *  attached under another name, a picture if its bytes are. `raw`: a picture's address as it's written, where that says
 *  another file than it does as a link ("%20"): the composer writes a file's own name, so if there is one of that name, it's that. */
export function attachmentsNamed(text: string): { name: string; sure: boolean; raw?: string }[] {
  // (by what's written: "a%20b.png" and "a b.png" may be two files)
  const out = new Map<string, { name: string; sure: boolean; raw?: string }>();
  if (!text.includes("/Attachments/")) return [];
  const add = (address: string, sure = true, raw?: string) => { const name = address.replace(/^browser:/, ""), k = raw ?? name; if (PICTURE_NAME.test(name)) out.set(k, { name, sure: sure || !!out.get(k)?.sure, ...(raw ? { raw } : {}) }); };
  // (as a link has it: %20 for a space)
  const link = (href: string) => {
    const written = decodeEntities(href).trim(), raw = written.replace(/^browser:/, "");
    let as = written;
    try { as = decodeURIComponent(written); } catch {} // ("95% CI.png": no link's code)
    const name = as.replace(/^browser:/, ""), own = name !== raw && PICTURE_NAME.test(raw);
    if (own && !PICTURE_NAME.test(name)) add(raw);
    else add(as, true, own ? raw : undefined);
  };
  const math = masked(text, { texParens: true }), written = (s: string) => (math ? math.written(s) : s);
  const read = (list: Token[]) => {
    let before = "";
    for (const t of list) {
      const x = t as Token & { href?: string; text?: string; tokens?: Token[]; items?: Token[]; header?: { tokens: Token[] }[]; rows?: { tokens: Token[] }[][] };
      if (t.type === "image") link(written(x.href ?? ""));
      else if (t.type === "codespan") { const at = written(x.text ?? ""), sure = IMAGE_NAME.test(at); if (sure || FILE_LINE.test(before)) add(at, sure); }
      else if (t.type === "html") images(written(t.raw ?? "")).forEach(link);
      if (t.type !== "code" && t.type !== "codespan") for (const k of [x.tokens, x.items, ...(x.header ?? []).map((c) => c.tokens), ...(x.rows ?? []).flat().map((c) => c.tokens)]) if (k) read(k);
      before = t.raw ?? "";
    }
  };
  // (text nested too deep for the lexer: none of its pictures, as the chat draws none)
  try { read(newLexer({ gfm: true }).lex(math?.text ?? text)); } catch {}
  return [...out.values()];
}
/** The file an attachment is (its path), and what `read` gives of it. */
export async function readNamed<T>(x: { name: string; raw?: string }, read: (path: string) => Promise<T>): Promise<{ name: string; got: T }> {
  if (x.raw) try { return { name: x.raw, got: await read(x.raw) }; } catch {}
  return { name: x.name, got: await read(x.name) };
}
/** The addresses of HTML's images, the first src of each. */
const images = (html: string): string[] => [...html.matchAll(TAG)].flatMap((m) => {
  if (m[0].startsWith("<!--") || m[1] === "/" || m[2].toLowerCase() !== "img") return [];
  const v = [...(m[3] ?? "").matchAll(ATTR)].find((a) => a[1].toLowerCase() === "src")?.[2];
  return v ? [/^["']/.test(v) ? v.slice(1, -1) : v] : [];
});

/** Those pictures read (`read`: a file's bytes in this browser) and made ready (`ready`: model-picture.ts modelPicture);
 *  null for a message that shows none. Never fails: what can't be read or sent is said in `left`. */
export function messagePictures(text: string, read: (path: string) => Promise<Uint8Array>, ready: (u: Uint8Array, o: { max: number }) => Promise<ModelPicture | { why: string }>): Promise<MessagePictures> | null {
  const all = attachmentsNamed(text);
  if (!all.length) return null;
  return (async () => {
    const names: { name: string; raw?: string }[] = [], pictures: Picture[] = [], left: MessagePictures["left"] = [];
    let looked = 0;
    for (const x of all) if (x.sure || (++looked <= FILES_LOOKED && (await read(x.name).then(imageType, () => null)))) names.push(x);
    const take = names.slice(0, PICTURES_MAX), max = Math.min(PICTURE_DATA_MAX, Math.floor(PICTURES_DATA_MAX / take.length));
    for (const x of take) {
      let name = x.raw ?? x.name;
      const p = await readNamed(x, read).then((f) => { name = f.name; return ready(f.got, { max }); }, () => ({ why: "it couldn't be read: is it still there?" })).catch(() => ({ why: "it couldn't be read" }));
      // (one file, written two ways)
      if (pictures.some((x) => x.name === name)) continue;
      if ("why" in p) left.push({ name, why: p.why }); else pictures.push({ name, mimeType: p.mimeType, data: p.data });
    }
    for (const x of names.slice(PICTURES_MAX)) left.push({ name: x.raw ?? x.name, why: `a message brings at most ${PICTURES_MAX}` });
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
/** The same in short, for a message with room for no more. */
export const SHORT_NOTE = "\n\n[Sagebrush: a picture of this message wasn't shown to you.]";
