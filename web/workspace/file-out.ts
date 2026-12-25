// A file of this browser's workspace as it leaves it for another place (the Files tree's Copy and Move to a computer or
// Cloud): the bytes Download writes, never the workspace's own record. A notebook as its .ipynb (nbformat 4), its
// pictures kept as files embedded; a board as its .board.json, its pictures in it; a data file's bytes as they are.
import { Images } from "../board/images";
import { boardFileText, notebookFileText } from "./file-bytes";
import { boardPictureFiles } from "./board-pictures";
import { embedAttachments, imageFolder } from "./image-store";
import { WorkspaceError, type Workspace } from "./api";

const enc = new TextEncoder();

/** `missing`: how many of its pictures aren't in it (their files gone, or not readable now). */
export async function bytesOut(ws: Workspace, path: string): Promise<{ bytes: Uint8Array; missing: number }> {
  const { entry, content } = await ws.read(path);
  if (entry.kind === "notebook") {
    const doc = content as any;
    // (nbformat has no place for a code cell's attachments: never left behind unsaid)
    if ((doc?.cells ?? []).some((c: any) => c?.attachments && c.type !== "markdown" && c.type !== "raw" && Object.keys(c.attachments).length)) throw new WorkspaceError("invalid", `${path}: a code cell has attachments, which an .ipynb can't hold`);
    // (only the files of this notebook's own folder, by its entry's ref; one that can't be read is left out, and
    //  counted, so a copy says so and a move isn't made)
    const got = await embedAttachments(doc, entry.ref ? imageFolder("nb", entry.ref) : null, async (p) => {
      const f = await ws.read(p).catch(() => null);
      return f?.content instanceof Uint8Array ? f.content : null;
    });
    return { bytes: enc.encode(notebookFileText(got.doc)), missing: got.missing.length };
  }
  if (entry.kind === "board") {
    const images = new Images(boardPictureFiles(ws as any, entry.ref));
    let missing = 0;
    try {
      const text = await boardFileText(content as any, { inline: async (d) => { const out = await images.inline(d); missing = Object.values(out.images ?? {}).filter((v) => !v.src).length; return out; } });
      return { bytes: enc.encode(text), missing };
    } finally { images.dispose(); }
  }
  if (content instanceof Uint8Array) return { bytes: content, missing: 0 };
  if (typeof content === "string") return { bytes: enc.encode(content), missing: 0 };
  throw new WorkspaceError("invalid", `${path} isn't a file`);
}
