// A picture as a model is given it: a PNG, JPEG, GIF or WebP file (by its bytes, never its name; web/workspace/image-store.ts
// imageType) drawn in this page and written again as a PNG or JPEG, at most PICTURE_SIDE on its longest side and under
// a size in base64. Used by the agents' `read` tool (web/agents/om/file-tools.ts) and for the pictures of a message
// sent to an agent in the browser (message-pictures.ts). What a model gets is always this page's own drawing: pixels
// only, so a photo's metadata (where it was taken) and anything hidden after the picture's data stay here.
//
// The file is untrusted (an agent can write one, or a web page can give it): its size in pixels is read from its header
// first (pictureSize), and one over PICTURE_PIXELS, or whose size can't be read, is never decoded (a few kB of PNG can
// ask for gigabytes of memory). One picture is decoded at a time, however many are asked for at once.
import { imageType, toBase64 } from "./image-store";

/** The longest side a model is given (what Claude scales to itself). */
export const PICTURE_SIDE = 1568;
/** The most pixels a picture may have to be decoded here (a 48-megapixel photo fits). */
export const PICTURE_PIXELS = 50_000_000;
/** A picture's most, in base64 characters: the frame port's own limit (agent-frame-host.ts, frame-client.js). */
export const PICTURE_DATA_MAX = 2 << 20;

export type Size = { w: number; h: number };
/** A picture ready for a model. `from`: the file's own size in pixels; `w`, `h`: what's sent. */
export type ModelPicture = { mimeType: "image/png" | "image/jpeg"; data: string; w: number; h: number; from: Size };
/** The file's type in words ("PNG"), by its bytes; null for a file that isn't a picture. */
export function pictureType(u: Uint8Array): string | null {
  const t = imageType(u);
  return t && { png: "PNG", jpg: "JPEG", gif: "GIF", webp: "WebP" }[t.ext];
}

/** The size a raster file's header gives, without decoding it; null if it has none that can be read. For a GIF, the
 *  larger of its screen and its first frame (browsers make room for a frame larger than the screen). */
export function pictureSize(u: Uint8Array): Size | null {
  const type = imageType(u)?.ext, v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  const size = (w: number, h: number): Size | null => (w > 0 && h > 0 ? { w, h } : null);
  try {
    if (type === "png") return v.getUint32(12) === 0x49484452 ? size(v.getUint32(16), v.getUint32(20)) : null;
    if (type === "gif") {
      let w = v.getUint16(6, true), h = v.getUint16(8, true), i = 13 + (u[10] & 0x80 ? 3 << ((u[10] & 7) + 1) : 0);
      // (its extensions, each a chain of blocks, up to the first frame)
      while (v.getUint8(i) === 0x21) { i += 2; while (v.getUint8(i)) i += 1 + u[i]; i++; }
      if (u[i] !== 0x2c) return null;
      w = Math.max(w, v.getUint16(i + 1, true) + v.getUint16(i + 5, true)); h = Math.max(h, v.getUint16(i + 3, true) + v.getUint16(i + 7, true));
      return size(w, h);
    }
    if (type === "webp") {
      const kind = v.getUint32(12), u24 = (i: number) => v.getUint16(i, true) | (v.getUint8(i + 2) << 16);
      if (kind === 0x56503820) return u24(23) === 0x2a019d ? size(v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff) : null; // "VP8 "
      if (kind === 0x5650384c) { const b = v.getUint32(21, true); return u[20] === 0x2f ? size((b & 0x3fff) + 1, ((b >>> 14) & 0x3fff) + 1) : null; } // "VP8L"
      return kind === 0x56503858 ? size(u24(24) + 1, u24(27) + 1) : null; // "VP8X"
    }
    if (type === "jpg") for (let i = 2; v.getUint8(i) === 0xff; ) {
      const m = v.getUint8(i + 1);
      if (m === 0xff) { i++; continue; } // (a fill byte)
      if (m === 0xd9 || m === 0xda) return null; // (the picture's data, or its end, before its size)
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { i += 2; continue; } // (a marker with no length)
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return size(v.getUint16(i + 7), v.getUint16(i + 5));
      i += 2 + v.getUint16(i + 2);
    }
  } catch {} // (cut off before its size)
  return null;
}

// (one at a time: each decoded picture can hold 200 MB)
let line: Promise<unknown> = Promise.resolve();
/** The file as a model is given it, at most `max` characters of base64; or why not, as the end of a sentence. */
export function modelPicture(u: Uint8Array, o: { max?: number; signal?: AbortSignal } = {}): Promise<ModelPicture | { why: string }> {
  const next = line.then(() => draw(u, Math.min(o.max ?? PICTURE_DATA_MAX, PICTURE_DATA_MAX), o.signal));
  // (one that fails is its own failure: the next is drawn all the same)
  line = next.catch(() => {});
  return next;
}
async function draw(u: Uint8Array, max: number, signal?: AbortSignal): Promise<ModelPicture | { why: string }> {
  if (!u?.length) return { why: "it's empty or damaged" };
  const type = imageType(u);
  if (!type) return { why: "it isn't a PNG, JPEG, GIF or WebP picture" };
  const s = pictureSize(u), many = (x: Size) => ({ why: `it has too many pixels to open here (${x.w} × ${x.h}; at most ${PICTURE_PIXELS / 1e6} million)` });
  if (!s) return { why: "it's damaged (its size can't be read)" };
  if (s.w * s.h > PICTURE_PIXELS) return many(s);
  if (signal?.aborted) return { why: "the turn ended first" };
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") return { why: "this browser can't draw pictures here" };
  let b: ImageBitmap | null = null;
  try {
    b = await createImageBitmap(new Blob([u as BlobPart], { type: type.mime }));
    if (b.width * b.height > PICTURE_PIXELS) return many({ w: b.width, h: b.height });
    // (a photo stays a JPEG; anything else a PNG if that fits, else a JPEG on white, smaller until it fits)
    for (const side of [PICTURE_SIDE, 1120, 800, 480]) {
      const k = Math.min(1, side / Math.max(b.width, b.height)), w = Math.max(1, Math.round(b.width * k)), h = Math.max(1, Math.round(b.height * k));
      const cv = new OffscreenCanvas(w, h), g = cv.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.drawImage(b, 0, 0, w, h);
      for (const mimeType of type.ext === "jpg" || side !== PICTURE_SIDE ? (["image/jpeg"] as const) : (["image/png", "image/jpeg"] as const)) {
        if (mimeType === "image/jpeg") { g.globalCompositeOperation = "destination-over"; g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); }
        const out = await cv.convertToBlob({ type: mimeType, quality: 0.88 });
        if (out.type === mimeType && Math.ceil(out.size / 3) * 4 <= max) return { mimeType, data: toBase64(new Uint8Array(await out.arrayBuffer())), w, h, from: { w: b.width, h: b.height } };
      }
    }
    return { why: "it's too large to send, even made smaller" };
  } catch { return { why: "it can't be drawn (a damaged file)" }; }
  finally { b?.close(); }
}
