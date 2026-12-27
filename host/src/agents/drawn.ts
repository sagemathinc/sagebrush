// A picture an agent drew, kept beside those the person attaches to a chat (Attachments, in the home folder), so it's shown
// where it was made, on every device, for as long as they are. Its bytes come from the agent's program itself, and never go
// into the chat's log: that has the file's path and the picture's size. No file that a program names is opened.
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { imageSizeOf, PixelBudget } from "../../../web/image-size.ts";
import { imageType } from "../../../web/workspace/image-store.ts";

/** The most a picture may be: as for one a person attaches (web/agents/attach.ts FILE_BYTES_MAX), which a page reads. */
export const PICTURE_MAX = 8_000_000;
/** Where it is (`path`, as a message names an attached file), and its size in pixels. */
export type Drawn = { path: string; w: number; h: number };
const MB = (n: number) => `${(n / 1e6).toFixed(1)} MB`;

/** The picture in `data` (base64), kept in `dir`; or why it isn't, in words for the person. */
export function keepDrawn(dir: string, data: unknown): Drawn | { why: string } {
  if (typeof data !== "string" || !data.trim()) return { why: "drawn, but the picture didn't come with it" };
  const size = Math.floor((data.length * 3) / 4);
  if (size > PICTURE_MAX + 4) return { why: `drawn, but at ${MB(size)} it's too large to show here (at most ${MB(PICTURE_MAX)})` };
  const u = Buffer.from(data, "base64"), type = imageType(u), px = type && imageSizeOf(type.mime, u);
  if (!type || !px) return { why: "drawn, but not as a picture that can be shown here" };
  if (u.length > PICTURE_MAX || new PixelBudget(Infinity).take(px) !== null) return { why: `drawn, but at ${px.w} × ${px.h} pixels, ${MB(u.length)}, it's too large to show here` };
  const name = `drawn-${randomBytes(6).toString("hex")}.${type.ext}`, file = join(dir, name);
  let made = false;
  try { mkdirSync(dir, { recursive: true }); writeFileSync(file, "", { flag: "wx" }); made = true; writeFileSync(file, u); }
  catch (e) { if (made) rmSync(file, { force: true }); return { why: `drawn, but it couldn't be kept here (${(e as NodeJS.ErrnoException).code ?? "an error"})` }; }
  return { path: `Attachments/${name}`, ...px };
}
