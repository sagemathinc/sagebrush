// A picture an agent drew (Codex's own): what a host (host/src/agents/drawn.ts) and the page (web/agents/page/linux.ts) keep
// one by. Judged by its bytes alone, within the bounds that pictures are shown in, and no larger than an attached file.
import { imageSizeOf, PixelBudget } from "../image-size";
import { imageType } from "./image-store";

/** The most one may be: as a file that a person attaches (web/agents/attach.ts FILE_BYTES_MAX). */
export const DRAWN_MAX = 8_000_000;
/** Pictures drawn in one turn that are kept and shown, at most: each is a file that stays. */
export const MAX_DRAWN = 50;
export const tooMany = `drawn, but only ${MAX_DRAWN} of a turn's pictures are shown`;
const MB = (n: number) => `${(n / 1e6).toFixed(1)} MB`;
export const tooLarge = (bytes: number) => `drawn, but too large to show here: ${MB(bytes)}, over ${MB(DRAWN_MAX)}`;

/** The name's ending it is to have and its size in pixels; or why it can't be shown, in words for the person. */
export function drawnIn(u: Uint8Array): { ext: string; w: number; h: number } | { why: string } {
  if (!u.length) return { why: "drawn, but the picture didn't come with it" };
  if (u.length > DRAWN_MAX) return { why: tooLarge(u.length) };
  const type = imageType(u), px = type && imageSizeOf(type.mime, u);
  if (!type || !px) return { why: "drawn, but it isn't a picture that can be shown here" };
  if (new PixelBudget(Infinity).take(px) !== null) return { why: `drawn, but too large to show here: ${px.w} × ${px.h} pixels` };
  return { ext: type.ext, ...px };
}
