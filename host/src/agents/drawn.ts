// A picture an agent drew, kept beside those the person attaches to a chat (Attachments, in the home folder), so it's shown
// where it was made, on every device, for as long as they are. Its bytes come from the agent's program itself, and never go
// into the chat's log: that has the file's path and the picture's size. No file that a program names is opened.
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DRAWN_MAX, drawnIn, tooLarge } from "../../../web/workspace/drawn.ts";

/** Where it is (`path`, as a message names an attached file), and its size in pixels. */
export type Drawn = { path: string; w: number; h: number };

/** The picture in `data` (base64), kept in `dir`; or why it isn't, in words for the person. */
export function keepDrawn(dir: string, data: unknown): Drawn | { why: string } {
  const text = typeof data === "string" ? data : "", size = Math.floor((text.length * 3) / 4);
  if (size > DRAWN_MAX + 4) return { why: tooLarge(size) };
  const u = Buffer.from(text, "base64"), is = drawnIn(u);
  if ("why" in is) return is;
  const name = `drawn-${randomBytes(6).toString("hex")}.${is.ext}`, file = join(dir, name);
  let made = false;
  try { mkdirSync(dir, { recursive: true }); writeFileSync(file, "", { flag: "wx" }); made = true; writeFileSync(file, u); }
  catch (e) { if (made) rmSync(file, { force: true }); return { why: `drawn, but it couldn't be kept here (${(e as NodeJS.ErrnoException).code ?? "an error"})` }; }
  return { path: `Attachments/${name}`, w: is.w, h: is.h };
}
