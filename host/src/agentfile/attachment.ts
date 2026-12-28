// One name per file, in the archive and again when its paths are flattened onto the new host.
import { bytesCut } from "../files/place.ts";
import { NAME_BYTES } from "./format.ts";

/** Leave room for the number and extension before shortening the stem, including on a disk where case doesn't count. */
export function attachmentName(raw: string, used: Set<string>, taken?: (name: string) => boolean): string {
  const name = raw.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, "").replace(/[\\/:*?"<>|`&]+/g, "-").replace(/[ .]+$/g, ""), dot = name.lastIndexOf(".");
  const stem = (dot <= 0 ? name : name.slice(0, dot)).replace(/^[.\-~ ]+/, "") || "file", ext = dot <= 0 ? "" : name.slice(dot);
  for (let i = 1; ; i++) {
    const tail = (i === 1 ? "" : ` (${i})`) + ext;
    const base = bytesCut(stem, NAME_BYTES - Buffer.byteLength(tail)).replace(/[ .]+$/g, "");
    // (an extension too long even by itself)
    const free = base ? base + tail : bytesCut("file" + tail, NAME_BYTES).replace(/[ .]+$/g, "");
    const key = free.normalize("NFC").toLowerCase();
    if (!used.has(key) && !taken?.(free)) { used.add(key); return free; }
  }
}
