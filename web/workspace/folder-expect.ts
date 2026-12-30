// The comparison shared by the Files tree and fs.trash. Paths are relative to the folder, sorted as
// UTF-16 code units. A directory has size -1 and no version (renaming changes its timestamps).
// A link has size -2 and its own version. Its target may no longer resolve in the Trash.
import { sha256Hex } from "./sha256-hex";

export type FolderRow = [path: string, size: number, version: string];
export type FolderExpect = { files: number; sum: string };

/** Takes ownership of the rows. Only the count and digest go across the connection. */
export async function folderExpect(rows: FolderRow[]): Promise<FolderExpect> {
  rows.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const files = rows.reduce((n, [, size]) => n + Number(size >= 0), 0);
  return { files, sum: await sha256Hex(new TextEncoder().encode(JSON.stringify(rows))) };
}
