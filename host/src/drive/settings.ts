// A home folder's own settings: sign-ins, keys, and what other programs start from and trust. They are neither saved to
// the cloud (walk.ts, save.ts) nor written by putting a copy back: one rule, wherever a home folder is reached from.
import { readdirSync } from "node:fs";
import { under } from "../files/place.ts";

/** Whether `real` is among a home folder's settings: in or at a name right in it that starts with a dot, or the folder
 *  where the system keeps them (AppData, Library). As the disk reads the name: some leave out characters that can't be
 *  seen, or dots and spaces at its end, or have a second, short name for it. */
export function settings(real: string, homes: string[], platform: string = process.platform): boolean {
  const parts = (p: string) => p.split(platform === "win32" ? /[/\\]/ : "/").filter(Boolean);
  return homes.some((h) => {
    if (!under(real, h)) return false;
    const n = (parts(real)[parts(h).length] ?? "").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "").toLowerCase();
    return n.startsWith(".") || (platform === "darwin" && n === "library") || (platform === "win32" && (n.replace(/[. ]+$/, "") === "appdata" || /~\d/.test(n)));
  });
}

/** Whether a folder isn't there yet, or has nothing in it. */
export const nothingIn = (folder: string): boolean => { try { return readdirSync(folder).length === 0; } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT"; } };
